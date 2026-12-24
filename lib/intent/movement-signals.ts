// lib/intent/movement-signals.ts
//
// REAL ESTATE LIFE & MOVEMENT SIGNALS — contract C9 (wave 147, lane 147B; owner rulings 3 + 4, 2026-10-31).
//
//   person / property → source → evidence → observed_at → confidence (verified | reported | inferred | unknown)
//     → event_relevance → next_appropriate_action (research | offer_help | wait | human) → outcome
//
// THE NEEDLE IN THE HAYSTACK, LAWFULLY. A single keyword is never a move. A family that will list in nine months leaves small,
// independent traces — a seller net-proceeds calculation in their portal, a street-use permit for a dumpster, a public "can anyone
// recommend an agent?" post, a new job in another metro on their licensed profile. Each trace is recorded here as ONE typed C9
// record that says how we know it (the epistemic class is enforced in the TYPE: an inferred record cannot carry a verification
// reference, and its label can never read as a fact), the source's license / consent / outreach posture is stamped AT THE RECORD,
// and then the traces are COMBINED (scoreMovementCombination — corroboration across independent source kinds, recency decay, a
// single source capped, the score explaining itself line by line). The manager / arbiter chooses what to do
// (decideMovementNextAction — an expert, structured prompt over a CLOSED menu the policy computed; AI explains, deterministic
// services calculate and gate) and the outcome closes the loop (recordMovementOutcome → movementSourceWeights).
//
// SURVIVORS (LAW 1 / LAW 2 — this module composes, it does not re-implement):
//   sources        lib/intent/movement-source-registry.ts (composed from INTENT_SIGNAL_SOURCES, SOURCE_MAP, the first-party tables)
//   the responder  lib/ai-isa/followup-arbiter.ts respondToLifeChangeSignal (READ ONLY here — lane 147G owns it), routeToAgent
//   the bus        lib/kernel/manager-signals.ts publishManagerSignal → `online_intent_detected` (Data Steward → AI ISA, HANDLED by the
//                  ONE life-change responder — lib/kernel/signal-registry.ts); no new signal_type is minted
//   party (C2)     lib/contact-promotion/lead-domain-boundary.ts canonicalPartyFor
//   evidence       lib/kernel/action-ledger.ts withActionLedger (intent.movement_signal.record / .decide / .outcome)
//   model          lib/ai/models.ts generateObjectRouted (features `followup_arbitration`, `behavioral_pattern_detect` — booked)
//   who sees raw   lib/auth/lead-visibility.ts LEAD_DESK_USER_TYPES (and m892's RLS: public.is_lead_visible_role())
//   protected      lib/lead-governance/protected-class-signals.ts protectedClassReasonFor (the ONE classifier)
//   policy window  lib/ai-isa/followup-policy.ts loadFollowupPolicy (sphere.lifeEventWindowDays — no window invented here)
//
// PRIVACY, AT THE RECORD (not the reader): no intimate inference from private behavior (a divorce / probate can only be a public
// record or the person's own disclosure — an inferred one is REFUSED, and m892 refuses it again in the database); a third party's
// claim about a named person's intimate life is refused; a source whose terms forbid automated capture refuses an automated
// record; a source not permitted on standard terms refuses entirely. Protected proxies are STORED (ruling 2: research is
// purpose-controlled, never dropped) and flagged `targeting_prohibited` — movementAudienceEligible refuses them for any audience.
//
// WAVE 148 (lane 148F — owner rulings 5, 6, 17; contracts C19, C20):
//   C19  a public-record record (permit / violation / probate / transfer / street-use) is only as good as the DATASET it came from:
//        recordMovementSignal asks lib/intent/dataset-verification.ts for the dataset's ceiling, and an unverified, stale or drifted
//        dataset can never raise a record above `unknown` (an intimate topic is refused outright — m892 never stores it as unknown).
//   C20  a life-event record carries its chronology — `life_event` (the canonical spelling of lib/enrichment/life-event-vocabulary.ts
//        LIFE_EVENT_VOCAB), `event_at`, `observed_at`, `sequence` and `supersedes` (m919) — so a second observation of the same
//        event never reads as a second event, and a relocation supersedes the job change that led to it.
//   R17  a life-event signal NEVER just goes to a person: the menu may offer help for an intimate topic too (the arbiter warms
//        engagement without naming the event, under the tenant's explicit autonomy), and the policy's own fallback is never "human".
//
// NOT server-only: simulator-driven (scripts/movement-signals-guard.ts) like the kernel modules it composes.

import type { IntentKind } from "@/lib/enrichment/intent-signal-sources"
import type { ObservedIntentSignal } from "@/lib/enrichment/intent-signal-sources"
import type { LifeChangeKind, LifeChangeSignal } from "@/lib/ai-isa/followup-arbiter"
import { canonicalPartyFor } from "@/lib/contact-promotion/lead-domain-boundary"
import { protectedClassReasonFor, protectedClassSegmentationIn } from "@/lib/lead-governance/protected-class-signals"
// WAVE 158 (158B): THE one public-statement reader (pure; its only import is a type) — the evidence classifier reads every
// statement through it, never a second reader.
import { readPublicStatement, type PublicStatement } from "@/lib/acquisition-plays/public-statement"
import type { PermitPropertySignal } from "@/lib/external/permit-signals"
import type { TopicIdea, intakeTopicIdeas } from "@/lib/content-intel/topic-intake"
import { LEAD_DESK_USER_TYPES } from "@/lib/auth/lead-visibility"
import { canonicalLifeEventType, normalizeLifeEvent, LIFE_EVENT_TYPES, LIFE_EVENT_VOCAB, type LifeEventType } from "@/lib/enrichment/life-event-vocabulary"
import {
  CONTEXT_RELEVANCE, COST_CLASSES, EPISTEMIC_RANK, INTIMATE_RELEVANCE, MOVEMENT_RELEVANCE, NEIGHBOURLY_HELPERS, RESEARCH_STRATEGIES,
  movementSource, movementSourceKeyForIntentSource, sourceAuthorizationProblem, sourceNeverAuthorizable, sourceVisibilityAtCapture, SOURCE_AUTHORIZATION_REQUIRED,
  type SourceAuthorization, type SourceAuthorizationActor,
  type EpistemicClass, type MovementRelevance, type MovementSourceKind, type NeighbourlyHelper, type ResearchStrategy,
} from "@/lib/intent/movement-source-registry"

import {
  KNOWN_DEADLINE_KINDS, buildMovingMoment, movementHoldoutArm, readinessPlays, statedTimelineWindow,
  type KnownDeadlineKind, type MeasuredPlayHistory, type MovingMoment, type MovingMomentFacts, type ReadinessPlay, type ReadinessPlays,
} from "@/lib/intent/moving-moments"
import {
  OPPORTUNITY_COMBINATION_BRIEF, OPPORTUNITY_INTENT, opportunityKindsForTopic, opportunityMenu, opportunityTag, readOpportunities, stageAtLeast,
  type OpportunityMenu, type OpportunityObservation, type OpportunityReading,
} from "@/lib/intent/opportunity-discovery"

export * from "@/lib/intent/movement-source-registry"

type Svc = { from: (t: string) => any }
const DAY_MS = 86_400_000

// ── C9: the record ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export const MOVEMENT_NEXT_ACTIONS = Object.freeze(["research", "offer_help", "wait", "human"] as const)
export type MovementNextAction = (typeof MOVEMENT_NEXT_ACTIONS)[number]

export const MOVEMENT_OUTCOMES = Object.freeze(["listed", "purchased", "moved", "appointment", "engaged", "declined", "no_change", "false_positive", "opted_out"] as const)
export type MovementOutcome = (typeof MOVEMENT_OUTCOMES)[number]
const MOVEMENT_POSITIVE_OUTCOMES: ReadonlySet<MovementOutcome> = new Set(["listed", "purchased", "moved", "appointment", "engaged"])

export type MovementSide = "buyer" | "seller" | "both" | "unknown"

export type MovementSubject =
  | { type: "contact"; id: string }
  | { type: "lead"; id: string }
  | { type: "raw_lead"; id: string }
  | { type: "property"; addressKey: string; address: string }
  | { type: "territory"; territoryKey: string }

/** How the subject was tied to the evidence. A name-only match never rides automated outreach (it may be a different person). */
export type IdentityMatch = "record_key" | "verified_match" | "name_only" | "none"

/** Authoritative records only — the issuer (court / recorder / permit office / MLS) or our own system-of-record row. */
export type VerifiedReferenceKind = "court_record" | "recorder_record" | "permit_record" | "open_data_record" | "mls_record" | "first_party_row"
export type ReportedReferenceKind = "public_post" | "provider_field" | "person_message" | "news" | "vendor_compiled_record"

interface EvidenceBase {
  /** One plain sentence — what was observed. Never an inference dressed as an observation. */
  summary: string
  /** Field / filter names the evidence rests on (run through the ONE protected-class classifier). */
  fields?: readonly string[]
}

/**
 * THE EPISTEMIC RULE, IN THE TYPE. Each class carries only what it may carry:
 *   verified — an authoritative reference (issuer / system of record) with its id and when it was retrieved;
 *   reported — who reported it (the person themselves, a third party, a provider) and where;
 *   inferred — the observations it rests on (ids) and the method — and NO reference field at all (`reference?: never`), so an
 *              inference can never be passed off with a verification attached;
 *   unknown  — why it is unknown.
 */
export type MovementEvidence =
  | (EvidenceBase & { confidence: "verified"; reference: { kind: VerifiedReferenceKind; id: string; url?: string | null; retrievedAt: string }; reportedBy?: never; basis?: never })
  | (EvidenceBase & { confidence: "reported"; reportedBy: "self" | "third_party" | "provider"; reference: { kind: ReportedReferenceKind; id: string; url?: string | null; retrievedAt: string; quote?: string | null }; basis?: never })
  | (EvidenceBase & { confidence: "inferred"; basis: readonly string[]; method: string; reference?: never; reportedBy?: never })
  | (EvidenceBase & { confidence: "unknown"; reason: string; reference?: never; reportedBy?: never; basis?: never })

export interface MovementSignalInput {
  brokerageId: string
  subject: MovementSubject
  sourceKey: string
  evidence: MovementEvidence
  /** When the source observed the event (ISO). */
  observedAt: string
  eventRelevance: MovementRelevance
  intents?: readonly IntentKind[]
  side?: MovementSide
  identity: IdentityMatch
  capturedBy: "automation" | "staff" | "person"
  /** The adapter's own protected-proxy reading (marriage, a household change); the builder ORs the classifier and the source's flag. */
  protectedProxy?: boolean
  propertyAddress?: string | null
  /** C19: the market-registry dataset (`host/datasetId`) a public-record record came from — its verification caps the record. */
  datasetKey?: string | null
  /** C20: the canonical life event this record is about (any spelling — canonicalised by the builder). */
  lifeEvent?: string | null
  /** C20: when the event HAPPENED, by the evidence (a filing / publication date) — observedAt stays when the source observed it. */
  eventAt?: string | null
  /** C37 (wave 150, 150JNAD, m970): a known date this record DOCUMENTS (a lease end the person stated, a planned list date). A
   *  stated date beats any inferred range in the decision-window forecaster (lib/intent/moving-moments.ts). */
  knownDeadline?: { kind: KnownDeadlineKind; at: string } | null
  /** C37 (m970): the timeline bucket the person THEMSELVES stated in this evidence (a public post in their own voice). */
  statedTimeline?: string | null
}

export type MovementOutreach = "none" | "email_mail_only" | "consent_gated" | "address_correction_only"

export interface MovementSignalRecord extends Required<Pick<MovementSignalInput, "brokerageId" | "subject" | "sourceKey" | "evidence" | "observedAt" | "eventRelevance" | "identity" | "capturedBy">> {
  sourceKind: MovementSourceKind
  intents: readonly IntentKind[]
  side: MovementSide
  confidence: EpistemicClass
  protectedProxy: boolean
  /** Always true for a protected proxy or an intimate event: never an audience, never steering, never eligibility. */
  targetingProhibited: boolean
  sensitivity: "intimate_service_topic" | "protected_proxy" | "behaviour" | "property_fact" | "market_context"
  dataRights: { collection: string; storage: string; terms: string; costClass: string; status: string }
  outreach: MovementOutreach
  propertyAddress: string | null
  /** C19: the dataset a public-record record came from (null for every other source). */
  datasetKey: string | null
  /** C20: the canonical life event and when it happened (null for a non-life-event record). */
  lifeEvent: LifeEventType | null
  eventAt: string | null
  /** C37 (m970): null when the evidence documents no date / no stated bucket. */
  knownDeadline: { kind: KnownDeadlineKind; at: string } | null
  statedTimeline: string | null
  idempotencyKey: string
  /** WAVE 158 (158B): set only when the C19 ceiling capped the evidence to `unknown` — the reference it came from, kept for the
   *  envelope's provenance (never for confidence: a capped record still reads `unknown`). */
  provenanceReference?: { kind: string; id: string; url: string | null; retrievedAt: string } | null
  /** Chosen by the manager / arbiter (decideMovementNextAction) — never by the source. */
  nextAction: null
  outcome: null
}

export type MovementRefusalCode =
  | "missing_tenant" | "unknown_source" | "source_not_permitted" | "source_waiting_external" | "manual_capture_only"
  | "above_source_ceiling" | "intimate_inference" | "third_party_intimate" | "anonymous_first_party" | "relevance_not_offered_by_source"
  | "bad_observed_at" | "bad_evidence" | "bad_subject" | "dataset_unverified" | "chronology_unread"

export type MovementBuild = { ok: true; record: MovementSignalRecord } | { ok: false; code: MovementRefusalCode; reason: string }

/** PURE. FNV-1a digest (a stable key component — the value itself never rides a key). */
export function movementDigest(value: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < value.length; i++) { h ^= value.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, "0")
}

function subjectKey(s: MovementSubject): string {
  if (s.type === "property") return `property:${s.addressKey}`
  if (s.type === "territory") return `territory:${s.territoryKey}`
  return `${s.type}:${s.id}`
}

const evidenceIdentity = (e: MovementEvidence): string =>
  e.confidence === "verified" || e.confidence === "reported" ? `${e.reference.kind}:${e.reference.id}`
    : e.confidence === "inferred" ? `basis:${[...e.basis].sort().join(",")}` : `unknown:${e.reason}`

/**
 * PURE. Input → a C9 record, or the reason it may not exist. Source license, consent and outreach rules are enforced HERE (at the
 * record — a reader never has to remember them). Never throws.
 */
function buildMovementSignal(input: MovementSignalInput): MovementBuild {
  const no = (code: MovementRefusalCode, reason: string): MovementBuild => ({ ok: false, code, reason })
  if (!input || !input.brokerageId) return no("missing_tenant", "no verified tenant")
  const src = movementSource(input.sourceKey)
  if (!src) return no("unknown_source", `"${input.sourceKey}" is not in the movement source registry`)
  if (src.licence.collection === "not_permitted") return no("source_not_permitted", `${src.key}: ${src.licence.terms}`)
  if (src.status === "waiting_external" || src.licence.collection === "contract_required") return no("source_waiting_external", `${src.key} needs a license / processing agreement first (WAITING_EXTERNAL)`)
  if (src.licence.collection === "manual_only" && input.capturedBy === "automation") return no("manual_capture_only", `${src.key}: automated capture is not permitted — a person records what they lawfully saw (${src.licence.terms})`)
  if (!(MOVEMENT_RELEVANCE as readonly string[]).includes(input.eventRelevance) || !src.relevance.includes(input.eventRelevance)) return no("relevance_not_offered_by_source", `${src.key} does not bear on ${String(input.eventRelevance)}`)
  const e = input.evidence
  if (!e || typeof e.summary !== "string" || e.summary.trim().length < 5) return no("bad_evidence", "evidence needs a one-sentence summary")
  if (e.confidence === "verified" && (!e.reference?.id || !e.reference.retrievedAt)) return no("bad_evidence", "a verified record names its authoritative reference and when it was retrieved")
  if (e.confidence === "reported" && (!e.reference?.id || !e.reportedBy)) return no("bad_evidence", "a reported record names who reported it and where")
  if (e.confidence === "inferred" && (!Array.isArray(e.basis) || e.basis.length === 0 || !e.method)) return no("bad_evidence", "an inference names the observations it rests on and its method")
  if (e.confidence === "inferred" && (e as { reference?: unknown }).reference !== undefined) return no("bad_evidence", "an inference may not carry a verification reference")
  if (EPISTEMIC_RANK[e.confidence] > EPISTEMIC_RANK[src.maxConfidence]) return no("above_source_ceiling", `${src.key} can be at most "${src.maxConfidence}" — "${e.confidence}" would overstate what the source knows`)
  // ── privacy: no intimate inference, no gossip ──
  if (INTIMATE_RELEVANCE.has(input.eventRelevance)) {
    if (e.confidence === "inferred" || e.confidence === "unknown") return no("intimate_inference", `${input.eventRelevance} is never inferred — only a public record or the person's own disclosure establishes it`)
    // A third party's POST about a named person's intimate life is gossip, never evidence; a PUBLISHED notice (a court notice, an
    // obituary — reference kind news / court_record) is a public record and stays name-only until a person confirms the identity.
    if (e.confidence === "reported" && e.reportedBy === "third_party" && e.reference.kind === "public_post") return no("third_party_intimate", `a third party's post about a named person's ${input.eventRelevance} is not evidence`)
    if (src.kind === "first_party_behaviour" && !(e.confidence === "reported" && e.reportedBy === "self")) return no("intimate_inference", `${input.eventRelevance} is never read from behavior on our surfaces — only from the person's own words`)
  }
  const observed = Date.parse(input.observedAt)
  if (!Number.isFinite(observed) || observed > Date.now() + DAY_MS) return no("bad_observed_at", "observed_at must be a real time, not in the future")
  // ── subject + consent ──
  const s = input.subject
  if (!s || !s.type) return no("bad_subject", "no subject")
  if ((s.type === "contact" || s.type === "lead" || s.type === "raw_lead") && !s.id) return no("bad_subject", "a person subject needs its id")
  if (s.type === "property" && !s.addressKey) return no("bad_subject", "a property subject needs its normalized address key")
  if (s.type === "territory" && !s.territoryKey) return no("bad_subject", "a territory subject needs its key")
  if (s.type === "territory" && !CONTEXT_RELEVANCE.has(input.eventRelevance)) return no("bad_subject", "only market / community context is recorded against a territory")
  if (src.kind === "first_party_behaviour" && input.identity !== "record_key") return no("anonymous_first_party", "first-party behavior is recorded only for a person identified by their own action")
  // ── protected proxies: STORED, flagged, never targeted ──
  const classified = (e.fields ?? []).some((f) => protectedClassReasonFor(f) !== null)
  const protectedProxy = !!(input.protectedProxy || classified || (src.protectedProxy && (input.eventRelevance === "life_stage" || INTIMATE_RELEVANCE.has(input.eventRelevance))))
  const intimate = INTIMATE_RELEVANCE.has(input.eventRelevance)
  const sensitivity: MovementSignalRecord["sensitivity"] = intimate ? "intimate_service_topic" : protectedProxy ? "protected_proxy"
    : CONTEXT_RELEVANCE.has(input.eventRelevance) ? "market_context" : src.kind === "property_public_record" ? "property_fact" : "behaviour"
  // ── outreach, at the record ──
  const outreach: MovementOutreach =
    s.type === "raw_lead" || s.type === "property" || s.type === "territory" ? "none"
      : src.licence.outreach === "none_automated" ? "none"
      : src.licence.outreach === "address_correction_only" ? "address_correction_only"
      : s.type === "lead" ? "email_mail_only" : "consent_gated"
  const day = new Date(observed).toISOString().slice(0, 10)
  const idempotencyKey = `movement:${input.brokerageId}:${subjectKey(s)}:${src.key}:${input.eventRelevance}:${movementDigest(`${evidenceIdentity(e)}|${day}`)}`
  // C20: a life event rides its canonical spelling and its own event time (an event time in the future is not a fact).
  const lifeEvent = input.lifeEvent ? canonicalLifeEventType(input.lifeEvent) : null
  if (input.lifeEvent && !lifeEvent) return no("bad_evidence", `"${String(input.lifeEvent)}" is not in LIFE_EVENT_VOCAB (never guessed onto a nearby event)`)
  const eventAtMs = input.eventAt ? Date.parse(input.eventAt) : NaN
  const eventAt = Number.isFinite(eventAtMs) && eventAtMs <= Date.now() + DAY_MS ? new Date(eventAtMs).toISOString() : null
  // C37: a documented date is only a date when its kind is in THE vocabulary and it parses; a stated bucket only from the person.
  const kd = input.knownDeadline ?? null
  if (kd && (!(KNOWN_DEADLINE_KINDS as readonly string[]).includes(kd.kind) || !Number.isFinite(Date.parse(kd.at)))) return no("bad_evidence", `a known deadline needs a kind from KNOWN_DEADLINE_KINDS and a real date ("${String(kd?.kind)}")`)
  if (kd && !(e.confidence === "verified" || (e.confidence === "reported" && e.reportedBy === "self"))) return no("bad_evidence", "a known date is only a record's own fact (verified) or the person's own words (reported by self) — never an inference")
  const statedTimeline = input.statedTimeline && statedTimelineWindow(input.statedTimeline) !== null && e.confidence === "reported" && e.reportedBy === "self" ? input.statedTimeline : null
  return {
    ok: true,
    record: {
      brokerageId: input.brokerageId, subject: s, sourceKey: src.key, sourceKind: src.kind, evidence: e, observedAt: new Date(observed).toISOString(),
      eventRelevance: input.eventRelevance, intents: [...(input.intents ?? src.intents)], side: input.side ?? "unknown", identity: input.identity,
      capturedBy: input.capturedBy, confidence: e.confidence, protectedProxy, targetingProhibited: protectedProxy || intimate || input.eventRelevance === "life_stage",
      sensitivity, dataRights: { collection: src.licence.collection, storage: src.licence.storage, terms: src.licence.terms, costClass: src.costClass, status: src.status },
      outreach, propertyAddress: input.propertyAddress ?? (s.type === "property" ? s.address : null),
      datasetKey: input.datasetKey ?? null, lifeEvent, eventAt, knownDeadline: kd ? { kind: kd.kind, at: new Date(Date.parse(kd.at)).toISOString() } : null, statedTimeline, idempotencyKey, nextAction: null, outcome: null,
    },
  }
}

/** PURE. The label a human reads. An inference NEVER reads as a fact: no "verified", no "confirmed", always "not a fact". */
function movementEvidenceLabel(e: MovementEvidence): string {
  switch (e.confidence) {
    case "verified": return `Verified — ${e.reference.kind.replace(/_/g, " ")} ${e.reference.id}`
    case "reported": return `Reported by ${e.reportedBy === "self" ? "the person themselves" : e.reportedBy === "provider" ? "a data provider" : "a third party"} — not independently checked`
    case "inferred": return `Inferred from ${e.basis.length} observation${e.basis.length === 1 ? "" : "s"} (${e.method}) — an inference, not a fact`
    default: return `Unknown — ${e.reason}`
  }
}


// ── adapters: the survivors' shapes → C9 (pure) ──────────────────────────────────────────────────────────────────────────────

const PROVIDER_REFERENCE_KIND: Readonly<Record<string, ReportedReferenceKind>> = Object.freeze({ batchdata: "vendor_compiled_record", osint: "public_post" })

/** A 145F provider fact (intentSignalsFromContact) → C9. Modeled indicators are `inferred`; vendor-reported fields `reported`. */
export function movementSignalFromIntentFact(
  fact: ObservedIntentSignal,
  a: { brokerageId: string; subject: { type: "contact" | "lead"; id: string }; writtenAt: string },
): MovementBuild {
  const key = movementSourceKeyForIntentSource(fact.key)
  const src = key ? movementSource(key) : undefined
  if (!key || !src) return { ok: false, code: "unknown_source", reason: `${fact.key} is not a movement source (MOVEMENT_EXCLUDED_INTENT_SOURCES)` }
  const relevance = src.relevance[0]
  const field = fact.field
  const evidence: MovementEvidence = src.maxConfidence === "inferred"
    ? { confidence: "inferred", basis: [`${fact.provider}:${fact.key}`], method: `${fact.provider} modeled indicator "${field}"`, summary: `${fact.provider} recorded "${field}" for this person`, fields: [field] }
    : src.maxConfidence === "verified"
      ? { confidence: "verified", reference: { kind: "first_party_row", id: `${fact.key}:${String(fact.value).slice(0, 40)}`, retrievedAt: fact.observedAt ?? a.writtenAt }, summary: `our own record: ${field}`, fields: [field] }
      : { confidence: "reported", reportedBy: "provider", reference: { kind: PROVIDER_REFERENCE_KIND[fact.provider] ?? "provider_field", id: `${fact.provider}:${fact.key}:${movementDigest(String(fact.value))}`, retrievedAt: fact.observedAt ?? a.writtenAt }, summary: `${fact.provider} reports "${field}" for this person`, fields: [field] }
  return buildMovementSignal({
    brokerageId: a.brokerageId, subject: a.subject, sourceKey: key, evidence, observedAt: fact.observedAt ?? a.writtenAt,
    eventRelevance: relevance, intents: fact.intents, identity: "verified_match", capturedBy: "automation",
  })
}

/** A 146D first-party change (search / portal start or resumption) → C9 (verified: the person's own rows). */
export function movementSignalFromFirstPartyChange(a: {
  brokerageId: string; party: { type: "contact" | "lead"; id: string }; family: "search" | "portal"; tables: readonly string[]; latestAt: string; change: "started" | "resumed"
}): MovementBuild {
  const sourceKey = a.family === "portal" ? "fp_portal_resumed" : a.tables.includes("saved_properties") ? "fp_saved_homes" : a.tables.includes("property_views") ? "fp_repeat_property_views" : "fp_site_sessions"
  return buildMovementSignal({
    brokerageId: a.brokerageId, subject: a.party, sourceKey, eventRelevance: "property_event", identity: "record_key", capturedBy: "automation", observedAt: a.latestAt,
    evidence: { confidence: "verified", reference: { kind: "first_party_row", id: `${a.tables.join("+")}:${a.latestAt}`, retrievedAt: a.latestAt }, summary: `${a.family} engagement ${a.change} on our own surfaces (${a.tables.join(", ")})` },
  })
}

/** calculator_type → its registry row (first-party consented behavior). */
export const CALCULATOR_MOVEMENT_SOURCE: Readonly<Record<string, string>> = Object.freeze({
  seller_net: "fp_calc_seller_net", moving_cost: "fp_calc_moving_cost", neighborhood_compare: "fp_calc_neighborhood_compare",
  mortgage_comparison: "fp_calc_mortgage_comparison", investment_analyzer: "fp_calc_investment",
})

/** A calculator_history row → C9 (verified first-party action). */
export function movementSignalFromCalculatorRow(brokerageId: string, row: { id: string; contact_id?: string | null; lead_id?: string | null; calculator_type?: string | null; created_at?: string | null }): MovementBuild {
  const key = CALCULATOR_MOVEMENT_SOURCE[String(row.calculator_type ?? "")]
  if (!key) return { ok: false, code: "unknown_source", reason: `calculator ${String(row.calculator_type)} is not a movement source` }
  const subject = row.contact_id ? { type: "contact" as const, id: row.contact_id } : row.lead_id ? { type: "lead" as const, id: row.lead_id } : null
  if (!subject) return { ok: false, code: "anonymous_first_party", reason: "a calculator row with no person" }
  const src = movementSource(key)!
  const at = row.created_at ?? new Date().toISOString()
  return buildMovementSignal({
    brokerageId, subject, sourceKey: key, eventRelevance: src.relevance[0], identity: "record_key", capturedBy: "automation", observedAt: at,
    evidence: { confidence: "verified", reference: { kind: "first_party_row", id: `calculator_history:${row.id}`, retrievedAt: at }, summary: `ran the ${String(row.calculator_type).replace(/_/g, " ")} calculator in their portal` },
  })
}

// WAVE 149 (lane 149H, owner ruling 18) — three first-party families that were written and never read as movement evidence. Each
// adapter is weak or moderate alone on purpose; lib/intent/opportunity-discovery.ts never lets one observation raise anything.

/** A tenant article read by a contact (blog_post_views) → C9. INFERRED: the tracking call is unauthenticated, and reading is
 *  interest, not a plan. The decision is read from the POST's own topic (category + title), tagged `opportunity:<kind>`. */
export function movementSignalFromContentView(brokerageId: string, row: { id: string; viewer_contact_id?: string | null; viewed_at?: string | null; topic?: string | null }): MovementBuild {
  if (!row.viewer_contact_id) return { ok: false, code: "anonymous_first_party", reason: "an anonymous view is never a person" }
  const kinds = opportunityKindsForTopic(row.topic)
  if (kinds.length === 0) return { ok: false, code: "relevance_not_offered_by_source", reason: "the article is not about a home decision" }
  const at = row.viewed_at ?? new Date().toISOString()
  return buildMovementSignal({
    brokerageId, subject: { type: "contact", id: row.viewer_contact_id }, sourceKey: "fp_content_engagement",
    eventRelevance: kinds.length === 1 && kinds[0] === "move" ? "relocation" : "property_event", intents: [...new Set(kinds.map((k) => OPPORTUNITY_INTENT[k]))],
    identity: "record_key", capturedBy: "automation", observedAt: at,
    evidence: { confidence: "inferred", basis: [`blog_post_views:${row.id}`], method: "read the tenant's own article on a home-decision topic (the topic is the post's, never the person's)", summary: `read the tenant's article on ${kinds.join(" / ")}`, fields: kinds.map(opportunityTag) },
  })
}

/** A signed-in homeowner opened their home dashboard (client_portal_activity portal_module_viewed, module seller_home) → C9 (verified). */
export function movementSignalFromHomeDashboardView(brokerageId: string, row: { id: string; contact_id?: string | null; created_at?: string | null }): MovementBuild {
  if (!row.contact_id) return { ok: false, code: "anonymous_first_party", reason: "a portal view with no person" }
  const at = row.created_at ?? new Date().toISOString()
  return buildMovementSignal({
    brokerageId, subject: { type: "contact", id: row.contact_id }, sourceKey: "fp_home_dashboard_view", eventRelevance: "property_event", identity: "record_key", capturedBy: "automation", observedAt: at, side: "seller",
    evidence: { confidence: "verified", reference: { kind: "first_party_row", id: `client_portal_activity:${row.id}`, retrievedAt: at }, summary: "opened their home dashboard (home value, equity, market activity) in their own portal" },
  })
}

/** "Repeated" means at least this many stated changes — a definition, not a schedule. */
export const CRITERIA_REPEAT_MIN = 2

/** A buyer's REPEATED stated criteria changes (buyer_criteria_changes, provenance 'said') → ONE C9 record (verified: their own rows). */
export function movementSignalFromCriteriaRevisions(brokerageId: string, contactId: string, rows: ReadonlyArray<{ id: string; field?: string | null; provenance?: string | null; status?: string | null; created_at?: string | null }>): MovementBuild {
  if (!contactId) return { ok: false, code: "anonymous_first_party", reason: "criteria changes with no buyer" }
  const said = rows.filter((r) => r.provenance === "said" && r.status !== "rejected" && typeof r.created_at === "string")
  if (said.length < CRITERIA_REPEAT_MIN) return { ok: false, code: "bad_evidence", reason: `${said.length} stated change(s) — one change is never a pattern (needs ${CRITERIA_REPEAT_MIN})` }
  const at = said.map((r) => r.created_at as string).sort().pop() as string
  const fields = [...new Set(said.map((r) => String(r.field ?? "criteria")))].sort()
  return buildMovementSignal({
    brokerageId, subject: { type: "contact", id: contactId }, sourceKey: "fp_criteria_revisions", eventRelevance: "property_event", intents: ["home_purchase"], side: "buyer",
    identity: "record_key", capturedBy: "automation", observedAt: at,
    evidence: { confidence: "verified", reference: { kind: "first_party_row", id: `buyer_criteria_changes:${movementDigest(said.map((r) => r.id).sort().join(","))}`, retrievedAt: at }, summary: `revised their home search ${said.length} times (${fields.join(", ")})` },
  })
}

/**
 * Every life event of THE one vocabulary (lib/enrichment/life-event-vocabulary.ts — CLAUDE.md §6) → ONE relevance. WAVE 147 (lane
 * 147Z): keyed on the canonical spellings only. WAVE 148 (lane 148F, C20): no longer restated here at all — DERIVED from
 * LIFE_EVENT_VOCAB's `movementRelevance` / `protectedProxy` (the typed `rel` below makes a vocabulary relevance that is not a C9
 * MovementRelevance a COMPILE error), so the map and this table can never disagree. Financial distress is a property event
 * (pre-foreclosure is a recorded notice); bankruptcy is not a movement signal (null).
 */
export const LIFE_EVENT_RELEVANCE: Readonly<Record<LifeEventType, { relevance: MovementRelevance; protectedProxy: boolean } | null>> = Object.freeze(
  Object.fromEntries(LIFE_EVENT_TYPES.map((t) => {
    const rel: MovementRelevance | null = LIFE_EVENT_VOCAB[t].movementRelevance
    return [t, rel ? { relevance: rel, protectedProxy: LIFE_EVENT_VOCAB[t].protectedProxy } : null]
  })) as Record<LifeEventType, { relevance: MovementRelevance; protectedProxy: boolean } | null>,
)

/** A contacts.life_events element (OSINT / web-mention writer) → C9. A web mention is a NAME-ONLY identity until a person confirms. */
export function movementSignalFromLifeEvent(
  a: { brokerageId: string; contactId: string; event: { event?: string; type?: string; details?: string; source?: string; url?: string | null; publishedDate?: string | null; date?: string | null } ; detectedAt: string },
): MovementBuild {
  const raw = String(a.event.type ?? a.event.event ?? "").toLowerCase()
  const canon = canonicalLifeEventType(raw)
  const token = canon ?? raw
  const map = canon ? LIFE_EVENT_RELEVANCE[canon] : null
  if (!map) return { ok: false, code: "relevance_not_offered_by_source", reason: `life event "${token}" is not a movement signal` }
  // C20 (wave 148): the vocabulary's ONE reading of a stored element — event_at from the evidence's own date keys, observed_at
  // from when we detected it. The C9 observation is when the page was PUBLISHED (unchanged), the event time rides `eventAt`.
  const n = normalizeLifeEvent(a.event, { observedAt: a.detectedAt })
  const eventAt = n.ok ? n.record.event_at : null
  const at = a.event.publishedDate ?? a.event.date ?? a.detectedAt
  const ref = a.event.url ?? a.event.source ?? `life_events:${token}`
  return buildMovementSignal({
    brokerageId: a.brokerageId, subject: { type: "contact", id: a.contactId }, sourceKey: "pp_web_mention_life_event", eventRelevance: map.relevance,
    identity: "name_only", capturedBy: "automation", observedAt: at, protectedProxy: map.protectedProxy, lifeEvent: canon, eventAt,
    evidence: { confidence: "reported", reportedBy: "third_party", reference: { kind: "news", id: ref, url: a.event.url ?? null, retrievedAt: a.detectedAt }, summary: `a published public page mentions this name with "${token.replace(/_/g, " ")}"` },
  })
}

/** A motivated_seller_signals row (permit / violation / quickList) → C9. Issuer open data is verified; a vendor compilation reported. */
export function movementSignalFromSellerSignalRow(brokerageId: string, row: { id: string; lead_id?: string | null; contact_id?: string | null; signal_type?: string | null; signal_strength?: string | null; detected_via?: string | null; detected_at?: string | null; signal_details?: Record<string, unknown> | null }): MovementBuild {
  const type = String(row.signal_type ?? "")
  const via = String(row.detected_via ?? "")
  const subject = row.contact_id ? { type: "contact" as const, id: row.contact_id } : row.lead_id ? { type: "lead" as const, id: row.lead_id } : null
  if (!subject) return { ok: false, code: "bad_subject", reason: "a seller-signal row with no person" }
  const issuer = via === "socrata" || via === "arcgis"
  // WAVE 153 (lane 153K — convergence row 89): the public-record property facts lib/intent/public-record-facts.ts files — an ACRIS
  // deed recorded at an owned address, a street-use (dumpster) permit at one. Their own registry sources; the source's EVENT date
  // (recorded / issued) is the observation, not the day the sweep filed it (ACRIS publishes weeks late). A dumpster reads as a
  // possible move (relocation) and is never read as a renovation or a move-out alone (side unknown).
  if (issuer && (type === "deed_recorded" || type === "street_use_permit")) {
    const d = row.signal_details ?? {}
    const eventAt = typeof d.event_at === "string" && Number.isFinite(Date.parse(d.event_at)) ? d.event_at : (row.detected_at ?? new Date().toISOString())
    const deed = type === "deed_recorded"
    const datasetKey = typeof d.dataset_host === "string" && typeof d.dataset_id === "string" ? `${d.dataset_host}/${d.dataset_id}` : null
    return buildMovementSignal({
      brokerageId, subject, sourceKey: deed ? "pr_property_transfer_open_data" : "pr_street_use_permit", eventRelevance: deed ? "property_event" : "relocation",
      identity: "verified_match", capturedBy: "automation", observedAt: eventAt, intents: deed ? ["home_sale", "home_purchase"] : ["moving"], side: "unknown",
      evidence: { confidence: "verified", reference: { kind: "permit_record", id: String(d.dedupe_key ?? d.record_id ?? row.id), url: typeof d.source_url === "string" ? d.source_url : null, retrievedAt: row.detected_at ?? eventAt }, summary: deed ? "a deed was recorded at the address (NYC ACRIS open data)" : "a street-use container permit was issued at the address (city open data) — a renovation or a move, never read as either alone" },
      propertyAddress: typeof d.address === "string" ? d.address : null, datasetKey,
    })
  }
  const at = row.detected_at ?? new Date().toISOString()
  const sourceKey = issuer ? (type === "code_violation" ? "pr_code_violation" : "pr_permit_activity") : "pr_batchdata_quicklist"
  const inherited = /inherit|probate|estate/.test(type)
  const relevance: MovementRelevance = inherited && !issuer ? "probate_estate" : "property_event"
  const details = row.signal_details ?? {}
  const address = typeof details.address === "string" ? details.address : typeof details.property_address === "string" ? details.property_address : null
  const evidence: MovementEvidence = issuer
    ? { confidence: "verified", reference: { kind: "permit_record", id: String(details.permit_id ?? details.dedupe_key ?? row.id), url: typeof details.source_url === "string" ? details.source_url : null, retrievedAt: at }, summary: `${type.replace(/_/g, " ")} on the owner's address (${via} open data)` }
    : { confidence: "reported", reportedBy: "provider", reference: { kind: "vendor_compiled_record", id: `motivated_seller_signals:${row.id}`, retrievedAt: at }, summary: `${via || "vendor"} lists this property under "${type.replace(/_/g, " ")}"` }
  // C19: the issuer's dataset rides the record (the permit sweep stamps dataset_host / dataset_id on every row it files since 2026-08)
  // so the persistence chokepoint can cap it by the dataset's verification; a row that names no dataset is never verified.
  const datasetKey = issuer && typeof details.dataset_host === "string" && typeof details.dataset_id === "string" ? `${details.dataset_host}/${details.dataset_id}` : null
  // WAVE 158 (158B, W158-03): a PERMIT on a person is the renovation reading ("renovated — send the property-prep guide"), NEVER
  // "you are moving / selling": side unknown, intent the registry's own (no home_sale), and the identity is a verified match ONLY
  // when the row's stated person link meets the threshold (lib/external/permit-signals.ts personPropertyLinkFor) — a row that
  // states none (filed before wave 158) or one below it is identity `none`, which never rides automated outreach.
  if (issuer && sourceKey === "pr_permit_activity") {
    const link = details.person_link as { confidence?: unknown; threshold?: unknown } | undefined
    const linked = !!link && typeof link.confidence === "number" && typeof link.threshold === "number" && link.confidence >= link.threshold
    return buildMovementSignal({ brokerageId, subject, sourceKey, eventRelevance: "property_event", identity: linked ? "verified_match" : "none", capturedBy: "automation", observedAt: at, evidence, intents: ["property_engagement"], side: "unknown", propertyAddress: address, datasetKey })
  }
  return buildMovementSignal({ brokerageId, subject, sourceKey, eventRelevance: relevance, identity: "verified_match", capturedBy: "automation", observedAt: at, evidence, intents: ["home_sale"], side: "seller", propertyAddress: address, datasetKey })
}

// ── the AI classifier for public text (posts, announcements) — an expert, structured prompt; the model never sets the class ─────

export const MOVEMENT_CLASSIFIER_SYSTEM = [
  "ROLE: You are the behavioral-intent researcher on a real-estate brokerage's AI team. You read ONE piece of public text (a post, a comment, a news item) and say whether it bears on a residential move — nothing else.",
  "BUSINESS CONTEXT: Brokerages want to be the helpful neighbour who notices first — the 'can anyone recommend a realtor?' post, 'we're moving to Denver in the spring', 'starting my new job in Austin next month' — and to offer help without pressure. Most public text is not about a move; saying so is the most common correct answer.",
  "FACTS YOU MAY RELY ON: only the text supplied and the territory named. Do not invent a person, a timeline, a reason, a price or a place. Do not guess who the author is beyond what the text says.",
  "THE DECISION YOU OWN: relevant yes/no; the event_relevance from the closed list; whether the text is ABOUT ITS AUTHOR ('author'), about someone else ('third_party') or unclear; the side (buyer / seller / both / unknown); a timeline BUCKET only if the text states one ('1-3', '3-6', '6-12' months, else 'unknown' — never 30/60/90 days); a stated_date ONLY when the author names a specific date or month for their own move, lease end or listing ('our lease is up June 30', 'we list in March') — as an ISO date (YYYY-MM-DD, the first of the month when only a month is named), else null, never a guess from a season or 'soon'; and ONE verbatim quote (copied exactly from the text, at most 200 characters) that supports your reading (when stated_date is set the quote must contain the words that name it).",
  "YOU DO NOT DECIDE how certain the platform is: the platform assigns verified / reported / inferred itself from the source and your quote. You never decide what anyone does next.",
  "PRIVACY BOUNDARY: a divorce, a death, an illness, a pregnancy or a household change about a THIRD PARTY is never relevant — answer relevant=false. Never reason from race, color, religion, sex, disability, familial status, national origin, marital status or age, and never mention them. A school mentioned in the text is about a place, never a guess that the author has children.",
  "ESCALATION: if the text describes distress, danger, a legal dispute or a complaint, set needs_person=true and keep the reading minimal.",
  "OUTPUT CONTRACT — JSON only: {relevant: boolean, event_relevance: one of divorce|probate_estate|relocation|seeking_agent|life_stage|property_event|market_event|community_change|null, about: 'author'|'third_party'|'unclear', side: 'buyer'|'seller'|'both'|'unknown', timeline_bucket: '1-3'|'3-6'|'6-12'|'unknown', stated_date: 'YYYY-MM-DD'|null, quote: string|null, needs_person: boolean, note: string (one sentence, plain words)}.",
].join("\n")

export interface MovementTextClassification {
  relevant: boolean
  eventRelevance: MovementRelevance | null
  about: "author" | "third_party" | "unclear"
  side: MovementSide
  timelineBucket: "1-3" | "3-6" | "6-12" | "unknown"
  /** WAVE 151 (151E — convergence row 28): a date the AUTHOR named for their own move / lease end / listing (ISO day), or null.
   *  Only ever set beside an author-voiced verbatim quote; the platform re-checks it is a real, not-yet-passed date. */
  statedDate: string | null
  quote: string | null
  needsPerson: boolean
  note: string
  source: "ai" | "refused"
  refusedWhy?: string
}

/** A stated date further out than this is not a plan the text can carry (a sanity bound on the reading, labelled, not a window). */
const STATED_DATE_MAX_DAYS_AHEAD = 730

/** PURE (151E, row 28). The classifier's date → an ISO day the forecaster may use, or null: it must parse, lie after the post and
 *  inside the sanity bound, and the author must have spoken for themselves with a quote. Never a guess. Module-private: the proof
 *  drives it through movementSignalFromPublicPost. */
function statedDateFromReading(r: Pick<MovementTextClassification, "about" | "quote" | "statedDate">, postedAt: string): string | null {
  if (r.about !== "author" || !r.quote || !r.statedDate) return null
  const at = Date.parse(r.statedDate), posted = Date.parse(postedAt)
  if (!Number.isFinite(at) || !Number.isFinite(posted)) return null
  if (at < posted || at > posted + STATED_DATE_MAX_DAYS_AHEAD * DAY_MS) return null
  return new Date(at).toISOString()
}

export type MovementClassify = (a: { brokerageId: string; system: string; prompt: string }) => Promise<Record<string, unknown>>

async function defaultClassify(a: { brokerageId: string; system: string; prompt: string }): Promise<Record<string, unknown>> {
  const [{ generateObjectRouted }, { z }] = await Promise.all([import("@/lib/ai/models"), import("zod")])
  const schema = z.object({
    relevant: z.boolean(), event_relevance: z.string().nullable(), about: z.string(), side: z.string(),
    timeline_bucket: z.string(), stated_date: z.string().nullable().optional(), quote: z.string().nullable(), needs_person: z.boolean(), note: z.string(),
  })
  const { object } = await generateObjectRouted({ feature: "behavioral_pattern_detect", brokerageId: a.brokerageId, manager: "data_steward", system: a.system, prompt: a.prompt, schema, temperature: 0, maxTokens: 300 })
  return object as Record<string, unknown>
}

/**
 * Public text → a validated reading. The DETERMINISTIC validator refuses an off-list relevance, a quote that is not a verbatim
 * substring of the text (no invented evidence), and any intimate reading about a third party. Never throws.
 */
export async function classifyPublicMovementText(
  a: { brokerageId: string; text: string; territory?: string | null; sourceKey: string },
  deps: { classify?: MovementClassify } = {},
): Promise<MovementTextClassification> {
  const refused = (why: string): MovementTextClassification => ({ relevant: false, eventRelevance: null, about: "unclear", side: "unknown", timelineBucket: "unknown", statedDate: null, quote: null, needsPerson: false, note: why, source: "refused", refusedWhy: why })
  const text = String(a.text ?? "").slice(0, 4000)
  if (text.trim().length < 8) return refused("no text to read")
  let raw: Record<string, unknown>
  try {
    raw = await (deps.classify ?? defaultClassify)({ brokerageId: a.brokerageId, system: MOVEMENT_CLASSIFIER_SYSTEM, prompt: JSON.stringify({ source: a.sourceKey, territory: a.territory ?? null, text }) })
  } catch (e) {
    return refused(`the model was unavailable (${e instanceof Error ? e.message : String(e)})`)
  }
  const rel = raw.event_relevance === null || raw.event_relevance === undefined ? null : String(raw.event_relevance)
  if (rel !== null && !(MOVEMENT_RELEVANCE as readonly string[]).includes(rel)) return refused(`"${rel}" is not a movement relevance`)
  const about = raw.about === "author" || raw.about === "third_party" ? raw.about : "unclear"
  const quote = typeof raw.quote === "string" && raw.quote.trim() ? raw.quote.trim().slice(0, 200) : null
  if (raw.relevant === true && (!quote || !text.includes(quote))) return refused("the quote is not a verbatim part of the text — no invented evidence")
  if (raw.relevant === true && rel && INTIMATE_RELEVANCE.has(rel as MovementRelevance) && about !== "author") return refused("an intimate life event about someone other than the author is never a signal")
  const side = raw.side === "buyer" || raw.side === "seller" || raw.side === "both" ? raw.side : "unknown"
  const tb = raw.timeline_bucket === "1-3" || raw.timeline_bucket === "3-6" || raw.timeline_bucket === "6-12" ? raw.timeline_bucket : "unknown"
  // 151E (row 28): a stated date is kept only as an ISO day the author named for themselves; the forecaster re-checks it against the post's date.
  const statedDate = typeof raw.stated_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.stated_date) && about === "author" && !!quote ? raw.stated_date : null
  return { relevant: raw.relevant === true && rel !== null, eventRelevance: rel as MovementRelevance | null, about, side, timelineBucket: tb, statedDate, quote, needsPerson: raw.needs_person === true, note: String(raw.note ?? "").slice(0, 300), source: "ai" }
}

/**
 * PURE. A public post the acquisition lanes stored + its reading → C9. The class is the PLATFORM's: `reported` (self) only when the
 * model's verbatim quote shows the author speaking for themselves; otherwise an `inferred` keyword-level reading.
 */
/**
 * 151L (lane 150Z row 28, the PRODUCER half — lane 151E built the classifier half): the ingress's own stated-date hint
 * (raw_scraped_leads.evidence.stated_date, written verbatim by lib/lead-pipeline/raw-record-types.ts buildRawDataEnvelope)
 * becomes the deadline only when the classifier confirms the text is ABOUT ITS AUTHOR, the kind is a KNOWN_DEADLINE_KINDS
 * word, the quote is present, and the date sits after the post and within the same two-year bound the classifier's own
 * date is held to. The classifier's date wins when both exist (it read the text the row carries).
 */
function statedDateFromHint(r: Pick<MovementTextClassification, "about">, h: { kind: string; at: string; quote: string } | null | undefined, postedAt: string): { kind: KnownDeadlineKind; at: string } | null {
  if (r.about !== "author" || !h || typeof h !== "object" || typeof h.at !== "string" || typeof h.quote !== "string" || !h.quote.trim()) return null
  if (!(KNOWN_DEADLINE_KINDS as readonly string[]).includes(h.kind)) return null
  const at = Date.parse(h.at), posted = Date.parse(postedAt)
  if (!Number.isFinite(at) || !Number.isFinite(posted)) return null
  if (at < posted || at > posted + STATED_DATE_MAX_DAYS_AHEAD * DAY_MS) return null
  return { kind: h.kind as KnownDeadlineKind, at: new Date(at).toISOString() }
}

export function movementSignalFromPublicPost(a: {
  brokerageId: string; subject: MovementSubject; sourceKey: string; postId: string; url?: string | null; postedAt: string; retrievedAt: string; reading: MovementTextClassification; keywordBasis?: readonly string[]
  /** The C35 envelope's stated-date hint (raw_scraped_leads.evidence.stated_date) — read by statedDateFromHint under the author rule. */
  statedDate?: { kind: string; at: string; quote: string } | null
}): MovementBuild {
  const r = a.reading
  if (!r.relevant || !r.eventRelevance) return { ok: false, code: "bad_evidence", reason: `not a movement post (${r.refusedWhy ?? r.note})` }
  const evidence: MovementEvidence = r.about === "author" && r.quote
    ? { confidence: "reported", reportedBy: "self", reference: { kind: "public_post", id: a.postId, url: a.url ?? null, retrievedAt: a.retrievedAt, quote: r.quote }, summary: `the author posted publicly: "${r.quote}"` }
    : { confidence: "inferred", basis: [a.postId, ...(a.keywordBasis ?? [])], method: "public-post reading without an author-voiced quote", summary: `a public post reads as ${r.eventRelevance.replace(/_/g, " ")}` }
  return buildMovementSignal({
    brokerageId: a.brokerageId, subject: a.subject, sourceKey: a.sourceKey, evidence, observedAt: a.postedAt, eventRelevance: r.eventRelevance,
    side: r.side, identity: a.subject.type === "raw_lead" ? "record_key" : "verified_match", capturedBy: "automation",
    // C37 (150JNAD): the classifier's stated bucket was dropped on the floor — a writer with no reader. It rides the record only
    // when the author spoke for themselves (buildMovementSignal re-checks), and the forecaster reads it as THEIR timeline.
    statedTimeline: r.about === "author" && r.quote && r.timelineBucket !== "unknown" ? r.timelineBucket : null,
    // 151E (row 28 — the honest half without a producer field): a date the author named in their own words, with the verbatim quote
    // already on the reference, becomes a KNOWN DEADLINE (relocation → relocation_start; a seller → planned_list_date; else other_stated).
    knownDeadline: ((at) => (at ? { kind: (r.eventRelevance === "relocation" ? "relocation_start" : r.side === "seller" ? "planned_list_date" : "other_stated") as KnownDeadlineKind, at } : null))(statedDateFromReading(r, a.postedAt))
      ?? statedDateFromHint(r, a.statedDate, a.postedAt),
  })
}

// ── COMBINATION — scored combinations, never a single keyword; the score explains itself (requirement 4) ──────────────────────

/** Prior points per source strength tier — PRIORS, labelled as such; outcomes re-weight them (movementSourceWeights). */
const STRENGTH_POINTS = Object.freeze({ strong: 40, moderate: 25, weak: 12, context: 6 })
const CONFIDENCE_FACTOR: Readonly<Record<EpistemicClass, number>> = Object.freeze({ verified: 1, reported: 0.75, inferred: 0.4, unknown: 0 })
const IDENTITY_FACTOR: Readonly<Record<IdentityMatch, number>> = Object.freeze({ record_key: 1, verified_match: 1, name_only: 0.4, none: 0.6 })
/** One source kind alone stays under the "warm" line … */
export const SINGLE_KIND_CAP = 44
/** … inferences alone stay "watch" … */
export const INFERRED_ONLY_CAP = 40
/** … and market / community context adds at most this much, and never scores alone. */
const CONTEXT_CAP = 10
const CORROBORATION_BONUS = 8
export const MOVEMENT_BANDS = Object.freeze([{ band: "act", min: 65 }, { band: "warm", min: 45 }, { band: "watch", min: 20 }, { band: "none", min: 0 }] as const)
export type MovementBand = (typeof MOVEMENT_BANDS)[number]["band"]

/** The fields a stored row / a built record share (the scorer reads either). */
interface ScorableMovement {
  id: string
  sourceKey: string
  eventRelevance: MovementRelevance
  confidence: EpistemicClass
  identity: IdentityMatch
  observedAt: string
  evidence?: MovementEvidence | null
  protectedProxy?: boolean
}

export interface MovementContribution {
  id: string
  sourceKey: string
  sourceKind: MovementSourceKind | "unregistered"
  relevance: MovementRelevance
  confidence: EpistemicClass
  points: number
  /** The contribution after every factor; 0 when superseded by a stronger record of the same source + relevance. */
  value: number
  superseded: boolean
  reason: string
}

export interface MovementCombination {
  score: number
  band: MovementBand
  dominantRelevance: MovementRelevance | null
  independentKinds: MovementSourceKind[]
  corroborated: boolean
  contributions: MovementContribution[]
  caps: string[]
  explanation: string
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** PURE. The combination for ONE subject's records (+ the territory's context rows). Deterministic; `now` injectable. */
function scoreMovementCombination(records: readonly ScorableMovement[], opts: { now?: Date; weights?: Readonly<Record<string, number>> } = {}): MovementCombination {
  const now = opts.now ?? new Date()
  const contributions: MovementContribution[] = []
  for (const r of records) {
    const src = movementSource(r.sourceKey)
    const points = src ? STRENGTH_POINTS[src.strength] : 0
    const ageDays = Math.max(0, (now.getTime() - Date.parse(r.observedAt)) / DAY_MS)
    const halfLife = src?.halfLifeDays ?? 30
    const recency = Number.isFinite(ageDays) ? Math.pow(0.5, ageDays / halfLife) : 0
    const learned = opts.weights?.[r.sourceKey] ?? 1
    const value = points * CONFIDENCE_FACTOR[r.confidence] * IDENTITY_FACTOR[r.identity] * recency * learned
    const label = r.evidence ? movementEvidenceLabel(r.evidence) : r.confidence
    contributions.push({
      id: r.id, sourceKey: r.sourceKey, sourceKind: src?.kind ?? "unregistered", relevance: r.eventRelevance, confidence: r.confidence, points, value: round1(value), superseded: false,
      reason: `${label} — ${r.sourceKey} → ${r.eventRelevance}: ${points} prior pts × ${r.confidence} ${CONFIDENCE_FACTOR[r.confidence]} × identity ${r.identity} ${IDENTITY_FACTOR[r.identity]} × recency ${round1(recency)} (${Math.round(ageDays)}d, half-life ${halfLife}d)${learned !== 1 ? ` × learned ${round1(learned)}` : ""} = ${round1(value)}`,
    })
  }
  // A repeated trace from the SAME source for the SAME relevance never stacks — only its strongest record counts.
  const best = new Map<string, MovementContribution>()
  for (const c of contributions) {
    const k = `${c.sourceKey}|${c.relevance}`
    const cur = best.get(k)
    if (!cur || c.value > cur.value) { if (cur) cur.superseded = true; best.set(k, c) } else c.superseded = true
  }
  const live = contributions.filter((c) => !c.superseded && c.value > 0)
  const personal = live.filter((c) => !CONTEXT_RELEVANCE.has(c.relevance))
  const context = live.filter((c) => CONTEXT_RELEVANCE.has(c.relevance))
  const caps: string[] = []
  const byRel = new Map<MovementRelevance, number>()
  for (const c of personal) byRel.set(c.relevance, (byRel.get(c.relevance) ?? 0) + c.value)
  const dominantRelevance = [...byRel.entries()].sort((a, b) => b[1] - a[1] || MOVEMENT_RELEVANCE.indexOf(a[0]) - MOVEMENT_RELEVANCE.indexOf(b[0]))[0]?.[0] ?? null
  const kinds = [...new Set(personal.map((c) => c.sourceKind).filter((k): k is MovementSourceKind => k !== "unregistered"))]
  let score = personal.reduce((s, c) => s + c.value, 0)
  if (kinds.length > 1) { const bonus = CORROBORATION_BONUS * Math.min(2, kinds.length - 1); score += bonus; caps.push(`+${bonus} corroboration: ${kinds.length} independent source kinds (${kinds.join(", ")})`) }
  // The person's OWN deliberate act or words (a strong first-party source, identified by their own row) stands alone; anything
  // else from one source kind is capped — a single keyword, a single scrape, a single provider flag is never a move.
  const selfDeclared = personal.some((c) => { const s = movementSource(c.sourceKey); return s?.kind === "first_party_behaviour" && s.strength === "strong" && EPISTEMIC_RANK[c.confidence] >= EPISTEMIC_RANK.reported })
  if (kinds.length <= 1 && !selfDeclared && score > SINGLE_KIND_CAP) { caps.push(`capped at ${SINGLE_KIND_CAP}: one source kind only — a single source is never a move`); score = SINGLE_KIND_CAP }
  if (personal.length > 0 && !personal.some((c) => EPISTEMIC_RANK[c.confidence] >= EPISTEMIC_RANK.reported) && score > INFERRED_ONLY_CAP) { caps.push(`capped at ${INFERRED_ONLY_CAP}: inferences only — nothing verified or reported`); score = INFERRED_ONLY_CAP }
  if (context.length > 0) {
    if (personal.length === 0) caps.push("market / community context alone never scores — it only modifies a person's own evidence")
    else { const add = Math.min(CONTEXT_CAP, context.reduce((s, c) => s + c.value, 0)); score += add; caps.push(`+${round1(add)} context (market / community, capped at ${CONTEXT_CAP})`) }
  }
  score = Math.max(0, Math.min(100, Math.round(score)))
  const band = (MOVEMENT_BANDS.find((b) => score >= b.min) ?? MOVEMENT_BANDS[MOVEMENT_BANDS.length - 1]).band
  const lines = live.sort((a, b) => b.value - a.value).map((c) => c.reason)
  const explanation = live.length === 0
    ? "No movement evidence inside the window."
    : `Score ${score} (${band})${dominantRelevance ? ` for ${dominantRelevance.replace(/_/g, " ")}` : ""}: ${kinds.length} independent source kind${kinds.length === 1 ? "" : "s"}. ${lines.join(" | ")}${caps.length ? ` | ${caps.join(" | ")}` : ""}`
  return { score, band, dominantRelevance, independentKinds: kinds, corroborated: kinds.length > 1, contributions, caps, explanation }
}

// ── LEARNING — outcomes re-weight the sources (requirement 8) ────────────────────────────────────────────────────────────────

/** A source's weight moves only once it has this many closed outcomes (a statistical floor, not a business rule). */
export const LEARNING_MIN_SAMPLE = 20
const LEARNING_WEIGHT_BOUNDS = Object.freeze({ min: 0.5, max: 1.5 })

interface MovementSourceLearning { n: number; positives: number; precision: number; weight: number }

/** PURE. Closed outcomes → per-source weights (Laplace-smoothed precision relative to the tenant's own baseline, bounded). */
function movementSourceWeights(rows: ReadonlyArray<{ source_key: string; outcome: string | null }>): Record<string, MovementSourceLearning> {
  const closed = rows.filter((r) => r.outcome && (MOVEMENT_OUTCOMES as readonly string[]).includes(r.outcome))
  const pos = (o: string | null) => MOVEMENT_POSITIVE_OUTCOMES.has(o as MovementOutcome)
  const base = (closed.filter((r) => pos(r.outcome)).length + 1) / (closed.length + 2)
  const by = new Map<string, { n: number; p: number }>()
  for (const r of closed) { const e = by.get(r.source_key) ?? { n: 0, p: 0 }; e.n++; if (pos(r.outcome)) e.p++; by.set(r.source_key, e) }
  const out: Record<string, MovementSourceLearning> = {}
  for (const [k, e] of by) {
    const precision = (e.p + 1) / (e.n + 2)
    const weight = e.n >= LEARNING_MIN_SAMPLE ? Math.min(LEARNING_WEIGHT_BOUNDS.max, Math.max(LEARNING_WEIGHT_BOUNDS.min, precision / base)) : 1
    out[k] = { n: e.n, positives: e.p, precision: round1(precision * 100) / 100, weight: Math.round(weight * 100) / 100 }
  }
  return out
}

const weightsOf = (l: Record<string, MovementSourceLearning>): Record<string, number> => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v.weight]))

// ── THE DECISION — the manager / arbiter chooses; the source never does (requirement 6) ──────────────────────────────────────

// "sphere" (wave 159, lane CV — owner §3): a sphere member the Sphere Manager owns, NOT a lifetime customer (no completed business).
type MovementSubjectClass = "raw_lead" | "lead" | "contact" | "lifetime" | "sphere" | "property" | "territory"

interface MovementAllowed { allowed: MovementNextAction[]; why: Partial<Record<MovementNextAction, string>>; helpers: NeighbourlyHelper[]; research: ResearchStrategy[] }

/** PURE. The CLOSED menu the policy permits for this subject and this evidence — the model only ever chooses inside it. */
function allowedMovementActions(
  combo: MovementCombination,
  records: readonly (ScorableMovement & { outreach?: MovementOutreach })[],
  ctx: { subjectClass: MovementSubjectClass },
): MovementAllowed {
  const why: MovementAllowed["why"] = { wait: "always permitted — waiting for corroboration is a legitimate answer" }
  const allowed: MovementNextAction[] = ["wait"]
  const dom = combo.dominantRelevance
  if (ctx.subjectClass === "territory" || !dom) return { allowed, why, helpers: [], research: [] }
  const decisive = records.filter((r) => r.eventRelevance === dom)
  const research = [...RESEARCH_STRATEGIES]
    .filter((s) => s.corroborates.includes(dom) && s.costClass !== "contract_required")
    .sort((a, b) => COST_CLASSES.indexOf(a.costClass) - COST_CLASSES.indexOf(b.costClass))
  if (research.length > 0) { allowed.push("research"); why.research = `cheapest first: ${research.map((s) => `${s.key} (${s.costClass})`).join(", ")}` }
  allowed.push("human"); why.human = INTIMATE_RELEVANCE.has(dom) ? `${dom} is sensitive — a person may take it (escalation), but it is never ONLY a person's: the arbiter may warm engagement without naming it (ruling 17)` : "a person may always take it"
  const person = ctx.subjectClass === "lead" || ctx.subjectClass === "contact" || ctx.subjectClass === "lifetime" || ctx.subjectClass === "sphere"
  const reachable = decisive.some((r) => r.outreach && r.outreach !== "none" && r.outreach !== "address_correction_only")
  const strongEnough = combo.band === "warm" || combo.band === "act"
  const solid = decisive.some((r) => EPISTEMIC_RANK[r.confidence] >= EPISTEMIC_RANK.reported && (r.identity === "record_key" || r.identity === "verified_match"))
  const sensitive = INTIMATE_RELEVANCE.has(dom) || decisive.some((r) => r.protectedProxy && dom === "life_stage")
  const blocks: string[] = []
  if (!person) blocks.push(`a ${ctx.subjectClass} has consented to nothing`)
  if (!reachable) blocks.push("no decisive record permits outreach (source terms / subject class)")
  if (!strongEnough) blocks.push(`the combination is only "${combo.band}"`)
  if (!solid) blocks.push("no verified / reported evidence with a confirmed identity")
  // WAVE 148 (lane 148F, owner ruling 17) — REVERSES wave 147's "never answered by an automated offer": a sensitive topic may be
  // handed to the arbiter too, which warms engagement WITHOUT naming the event (quiet monitoring is its own default, automated help
  // needs the tenant's explicit autonomy, and every draft is screened). A name-only identity is never enough for a sensitive topic.
  if (sensitive && decisive.some((r) => r.identity === "name_only") && !decisive.some((r) => r.identity === "record_key" || r.identity === "verified_match")) blocks.push(`${dom} rests on a name-only match — it may be someone else`)
  if (blocks.length === 0) { allowed.push("offer_help"); why.offer_help = sensitive ? `a corroborated, reachable person at a sensitive moment — the arbiter decides how to warm engagement WITHOUT naming the event (quiet monitoring, helpful education, appropriate outreach or a person), under consent / DNC / TCPA / frequency and the tenant's autonomy` : "a warm, corroborated, reachable person — the arbiter chooses the experience under consent / DNC / TCPA / frequency" }
  else why.offer_help = `not offered: ${blocks.join("; ")}`
  const maxConf = decisive.reduce((m, r) => Math.max(m, EPISTEMIC_RANK[r.confidence]), 0)
  const helpers = NEIGHBOURLY_HELPERS.filter((h) => h.requires.relevance.includes(dom) && maxConf >= EPISTEMIC_RANK[h.requires.minConfidence] && (!h.requires.personIdentified || (person && solid)) && !h.requires.requestedByPerson)
  return { allowed, why, helpers, research }
}

export const MOVEMENT_DECISION_SYSTEM = [
  "ROLE: You are the movement-signal judgment of a real-estate brokerage's AI team (the AI ISA for leads and contacts, the Sphere of Influence manager for past clients, the Data Steward for unidentified records). You decide the ONE next appropriate step for ONE person or property after early signs that they may be starting to move.",
  "BUSINESS CONTEXT: The brokerage wants to be the helpful neighbour who notices first and offers help without pressure. Being early is worthless if it feels like surveillance: a person who senses they are being watched is lost for good. Waiting for one more independent sign is often the best answer.",
  "FACTS YOU MAY RELY ON: only the supplied evidence keys — the combination score and band, each contribution's source, epistemic class, age and reason, the subject class, the allowed actions with their reasons, the eligible neighbourly helpers and the research strategies (cheapest first). An 'inferred' contribution is a guess, never a fact; 'reported' is unchecked. Do not invent a person, a reason for a move, a timeline, a price or a fact not supplied.",
  "THE DECISION YOU OWN: choose exactly one action from `allowed` — RESEARCH (corroborate with the cheapest strategy that can close the gap; free and first-party before paid), OFFER_HELP (hand to the follow-up arbiter, which picks the experience and channel under consent, do-not-contact, quiet hours and frequency — you never write the message), WAIT (hold until new evidence arrives; no timer), or HUMAN (a person handles it). Name the helper keys (from `helpers`) and research keys (from `research`) that fit.",
  "PRIVACY AND COMPLIANCE BOUNDARY: divorce, probate / a death, financial hardship and household or life-stage changes are a person's own business. They are NEVER the subject of a message, never a segment, never an audience — and (owner ruling 17) they are never simply handed to a person and forgotten either: when OFFER_HELP is allowed for such a moment, the follow-up arbiter decides how to warm engagement without mentioning the event (quiet monitoring, helpful education, appropriate outreach, or a person) — it is about them and how they feel right now. Never reason from race, color, religion, sex, disability, familial status, national origin, marital status or age. Fair-housing copy rules apply to public marketing, not to this internal decision — but no decision may steer, exclude or target anyone by a protected trait.",
  "ESCALATION RULE: choose HUMAN when the evidence is contradictory or name-only, or when anything suggests distress, danger, a dispute or a complaint — a person with judgment, not a reflex. A sensitive topic with corroborated, confirmed evidence is not by itself a reason for HUMAN: OFFER_HELP hands it to the arbiter's empathetic branch, WAIT keeps watching quietly. When unsure between OFFER_HELP and WAIT, choose WAIT.",
  // WAVE 149 (lane 149H, owner ruling 18): the same model reads the per-decision opportunity reading — no second model call.
  OPPORTUNITY_COMBINATION_BRIEF,
  "OUTPUT CONTRACT — JSON only: {action: one of the allowed actions, rationale: 1-3 plain sentences a broker would accept, helper_keys: string[], research_keys: string[], evidence: string[] (contribution ids you relied on), confidence: number 0..1}.",
].join("\n")

export type MovementDecide = (a: { brokerageId: string; system: string; prompt: string }) => Promise<Record<string, unknown>>

export interface MovementDecision {
  action: MovementNextAction
  rationale: string
  helperKeys: string[]
  researchKeys: string[]
  evidence: string[]
  confidence: number
  source: "ai" | "deterministic"
  fallbackReason: string | null
  allowed: MovementNextAction[]
}

async function defaultDecide(a: { brokerageId: string; system: string; prompt: string }): Promise<Record<string, unknown>> {
  const [{ generateObjectRouted }, { z }] = await Promise.all([import("@/lib/ai/models"), import("zod")])
  const schema = z.object({ action: z.string(), rationale: z.string(), helper_keys: z.array(z.string()), research_keys: z.array(z.string()), evidence: z.array(z.string()), confidence: z.number() })
  const { object } = await generateObjectRouted({ feature: "followup_arbitration", brokerageId: a.brokerageId, manager: "ai_isa", system: a.system, prompt: a.prompt, schema, temperature: 0.2, maxTokens: 400 })
  return object as Record<string, unknown>
}

/** PURE. The policy's own answer when the model is unavailable or refused — the most conservative permitted step. */
function deterministicMovementAction(combo: MovementCombination, allowed: MovementAllowed): MovementNextAction {
  // WAVE 148 (ruling 17): the policy's own fallback is NEVER "human" for a life event (was: an intimate topic → human). An intimate
  // topic follows the same conservative ladder; offer_help only hands it to the arbiter, whose own default is quiet monitoring.
  if (allowed.allowed.includes("offer_help") && combo.band === "act") return "offer_help"
  if (allowed.allowed.includes("research") && combo.band !== "none") return "research"
  return "wait"
}

/** The model chooses INSIDE the closed menu; anything it cannot or may not answer falls to the policy's answer, with the reason. */
async function decideMovementNextAction(
  a: { brokerageId: string; subjectClass: MovementSubjectClass; combination: MovementCombination; allowed: MovementAllowed; opportunity?: OpportunityReading | null },
  deps: { decide?: MovementDecide } = {},
): Promise<MovementDecision> {
  const { combination: combo, allowed } = a
  const fallback = (why: string): MovementDecision => {
    const action = deterministicMovementAction(combo, allowed)
    return { action, rationale: `The policy's conservative step: ${allowed.why[action] ?? action}. (${why})`, helperKeys: action === "offer_help" || action === "human" ? allowed.helpers.map((h) => h.key) : [], researchKeys: action === "research" ? allowed.research.slice(0, 2).map((s) => s.key) : [], evidence: combo.contributions.filter((c) => !c.superseded && c.value > 0).map((c) => c.id), confidence: 1, source: "deterministic", fallbackReason: why, allowed: allowed.allowed }
  }
  if (allowed.allowed.length === 1) return fallback("only one step is permitted")
  const supplied = new Set(combo.contributions.map((c) => c.id))
  let raw: Record<string, unknown>
  try {
    raw = await (deps.decide ?? defaultDecide)({
      brokerageId: a.brokerageId, system: MOVEMENT_DECISION_SYSTEM,
      prompt: JSON.stringify({
        subject_class: a.subjectClass,
        combination: { score: combo.score, band: combo.band, dominant_relevance: combo.dominantRelevance, independent_kinds: combo.independentKinds, caps: combo.caps },
        contributions: combo.contributions.filter((c) => !c.superseded && c.value > 0).map((c) => ({ id: c.id, source: c.sourceKey, kind: c.sourceKind, relevance: c.relevance, class: c.confidence, value: c.value, reason: c.reason })),
        allowed: allowed.allowed.map((x) => ({ action: x, why: allowed.why[x] ?? "" })),
        not_allowed: (MOVEMENT_NEXT_ACTIONS.filter((x) => !allowed.allowed.includes(x))).map((x) => ({ action: x, why: allowed.why[x] ?? "not permitted" })),
        helpers: allowed.helpers.map((h) => ({ key: h.key, title: h.title, offer: h.offer, never: h.never })),
        research: allowed.research.map((s) => ({ key: s.key, cost_class: s.costClass, what: s.what })),
        // WAVE 149 (149H): the per-decision reading (kinds of evidence only — never a source name, an event or a person).
        opportunity: a.opportunity ? { primary: a.opportunity.primary ? { kind: a.opportunity.primary.kind, stage: a.opportunity.primary.stage } : null, readings: a.opportunity.assessments.map((x) => x.reason), sensitive: a.opportunity.sensitive } : null,
      }),
    })
  } catch (e) {
    return fallback(`the model was unavailable (${e instanceof Error ? e.message : String(e)})`)
  }
  const action = String(raw.action ?? "").toLowerCase() as MovementNextAction
  if (!allowed.allowed.includes(action)) return fallback(`the model chose "${String(raw.action)}", which is not permitted here`)
  const rationale = typeof raw.rationale === "string" ? raw.rationale.trim() : ""
  if (rationale.length < 10) return fallback("the model gave no rationale")
  const evidence = Array.isArray(raw.evidence) ? [...new Set((raw.evidence as unknown[]).filter((x): x is string => typeof x === "string" && supplied.has(x)))] : []
  if (evidence.length === 0) return fallback("the model cited no evidence the platform supplied")
  const helperKeys = Array.isArray(raw.helper_keys) ? (raw.helper_keys as unknown[]).filter((x): x is string => typeof x === "string" && allowed.helpers.some((h) => h.key === x)) : []
  const researchKeys = Array.isArray(raw.research_keys) ? (raw.research_keys as unknown[]).filter((x): x is string => typeof x === "string" && allowed.research.some((s) => s.key === x)) : []
  const confidence = typeof raw.confidence === "number" && Number.isFinite(raw.confidence) ? Math.min(1, Math.max(0, raw.confidence)) : 0
  return { action, rationale: rationale.slice(0, 600), helperKeys, researchKeys, evidence, confidence, source: "ai", fallbackReason: null, allowed: allowed.allowed }
}

// ── the arbiter's spellings (no new vocabulary — lib/ai-isa/followup-arbiter.ts LIFE_CHANGE_SIGNAL_KINDS) ────────────────────────

/** PURE. A movement reading → the responder's existing signal_reactivations spelling (`responderType` — NOT a bus signal type) + kind, and the bus payload the AI ISA's handler maps back to
 *  the same kind (intentFactSignalType). Context relevance maps to null — market / community never route alone. */
function lifeChangeTypeFor(r: { relevance: MovementRelevance; side?: MovementSide; intents?: readonly IntentKind[]; verified?: boolean }):
  { responderType: string; kind: LifeChangeKind; bus: { sensitivity: "life_event" | "behaviour"; intents: IntentKind[] } } | null {
  switch (r.relevance) {
    case "divorce": return { responderType: r.verified ? "divorce_filing" : "life_event", kind: "life_event", bus: { sensitivity: "life_event", intents: ["life_event"] } }
    case "probate_estate": return { responderType: r.verified ? "probate_filing" : "life_event", kind: "life_event", bus: { sensitivity: "life_event", intents: ["life_event"] } }
    case "life_stage": return { responderType: "life_event", kind: "life_event", bus: { sensitivity: "life_event", intents: ["life_event"] } }
    case "relocation": return { responderType: "moving_intent", kind: "moving", bus: { sensitivity: "behaviour", intents: ["moving"] } }
    case "seeking_agent":
      if (r.side === "seller") return { responderType: "home_sale_interest", kind: "home_sale", bus: { sensitivity: "behaviour", intents: ["home_sale"] } }
      if (r.side === "buyer") return { responderType: "buying_intent", kind: "buying", bus: { sensitivity: "behaviour", intents: ["home_purchase"] } }
      return { responderType: "moving_intent", kind: "moving", bus: { sensitivity: "behaviour", intents: ["moving"] } }
    case "property_event": {
      const first = (r.intents ?? [])[0]
      if (first === "home_purchase") return { responderType: "buying_intent", kind: "buying", bus: { sensitivity: "behaviour", intents: ["home_purchase"] } }
      if (first === "refinance") return { responderType: "refinance_opportunity", kind: "refinance", bus: { sensitivity: "behaviour", intents: ["refinance"] } }
      if (first === "moving") return { responderType: "moving_intent", kind: "moving", bus: { sensitivity: "behaviour", intents: ["moving"] } }
      if (first === "home_sale") return { responderType: "home_sale_interest", kind: "home_sale", bus: { sensitivity: "behaviour", intents: ["home_sale"] } }
      return { responderType: "property_engagement", kind: "engagement", bus: { sensitivity: "behaviour", intents: ["property_engagement"] } }
    }
    default: return null
  }
}

// ── persistence + routing (m892 movement_signals) ────────────────────────────────────────────────────────────────────────────

interface MovementRow {
  id: string; brokerage_id: string; subject_type: string; contact_id: string | null; lead_id: string | null; raw_lead_id: string | null
  property_address_key: string | null; territory_key: string | null; source_key: string; source_kind: string; confidence: EpistemicClass
  identity_match: IdentityMatch; event_relevance: MovementRelevance; intents: string[]; side: MovementSide; evidence: MovementEvidence
  observed_at: string; outreach: MovementOutreach; protected_proxy: boolean; next_action: MovementNextAction | null; outcome: MovementOutcome | null
  /** C20 (m919) — present on life-event rows only. */
  life_event?: LifeEventType | null; event_at?: string | null; sequence?: number | null; supersedes?: string | null
  /** C37 (m970). */
  known_deadline_kind?: KnownDeadlineKind | null; known_deadline_at?: string | null; stated_timeline?: string | null
  data_rights?: { collection?: string } | null
  decision?: Record<string, unknown> | null
}

/** PURE. The m892 row for a built record (exact column names — scripts/movement-signals-guard.ts checks them against the migration). */
function movementRowFor(r: MovementSignalRecord): Record<string, unknown> {
  const s = r.subject
  return {
    brokerage_id: r.brokerageId, subject_type: s.type,
    contact_id: s.type === "contact" ? s.id : null, lead_id: s.type === "lead" ? s.id : null, raw_lead_id: s.type === "raw_lead" ? s.id : null,
    property_address_key: s.type === "property" ? s.addressKey : null, property_address: r.propertyAddress, territory_key: s.type === "territory" ? s.territoryKey : null,
    source_key: r.sourceKey, source_kind: r.sourceKind, confidence: r.confidence, identity_match: r.identity, event_relevance: r.eventRelevance,
    intents: [...r.intents], side: r.side, evidence: r.evidence, observed_at: r.observedAt, captured_by: r.capturedBy, sensitivity: r.sensitivity,
    // WAVE 158 (158B): the typed envelope (scope, identity confidence, capture, permitted use, consent, geography, freshness,
    // false-match risk, provenance, corrective controls) rides the record's own data_rights jsonb — no new column.
    protected_proxy: r.protectedProxy, targeting_prohibited: r.targetingProhibited, data_rights: { ...r.dataRights, signal_scope: signalScopeOfSubject(s.type), envelope: signalEnvelopeFor(r) }, outreach: r.outreach, idempotency_key: r.idempotencyKey,
    // C20 (m919): the chronology columns ride LIFE-EVENT rows only (sequence / supersedes are set at persistence, from the
    // subject's earlier rows) — a non-life row names no m919 column at all.
    ...(r.lifeEvent ? { life_event: r.lifeEvent, event_at: r.eventAt } : {}),
    // C37 (m970): named only when the evidence documents them — an ordinary row names no m970 column.
    ...(r.knownDeadline ? { known_deadline_kind: r.knownDeadline.kind, known_deadline_at: r.knownDeadline.at } : {}),
    ...(r.statedTimeline ? { stated_timeline: r.statedTimeline } : {}),
  }
}

const scorable = (row: MovementRow): ScorableMovement & { outreach: MovementOutreach } => ({
  id: row.id, sourceKey: row.source_key, eventRelevance: row.event_relevance, confidence: row.confidence, identity: row.identity_match,
  observedAt: row.observed_at, evidence: row.evidence, protectedProxy: row.protected_proxy, outreach: row.outreach,
})

/** PURE. A stored row → the opportunity reader's observation (lib/intent/opportunity-discovery.ts). */
const observationOf = (row: MovementRow): OpportunityObservation => ({
  id: row.id, sourceKey: row.source_key, relevance: row.event_relevance, confidence: row.confidence, identity: row.identity_match, observedAt: row.observed_at,
  intents: row.intents ?? null, fields: (row.evidence as { fields?: readonly string[] } | null)?.fields ?? null, lifeEvent: row.life_event ?? null, protectedProxy: row.protected_proxy,
  // C37 (150JNAD): the record's own side / outreach / rights / documented date — the moment reads these, never contact_type.
  side: row.side ?? null, outreach: row.outreach ?? null, rights: row.data_rights?.collection ?? null,
  knownDeadline: row.known_deadline_kind && row.known_deadline_at ? { kind: row.known_deadline_kind, at: row.known_deadline_at } : null,
})

/** PURE. Research already planned for these rows (their decision's research_keys at decided_at) — the reuse half of rule 7. */
const priorResearchOf = (rows: readonly MovementRow[]): Array<{ key: string; at: string }> =>
  rows.flatMap((r) => {
    const d = r as MovementRow & { decision?: { research_keys?: unknown } | null; decided_at?: string | null }
    const keys = Array.isArray(d.decision?.research_keys) ? (d.decision.research_keys as unknown[]).filter((k): k is string => typeof k === "string") : []
    return d.decided_at ? keys.map((key) => ({ key, at: d.decided_at as string })) : []
  })

/** The ledger WHY of a movement action (the m693 vocabulary — no new code, no CHECK owed). */
function movementReasonCode(rel: MovementRelevance | null): "SELLER_FOLLOWUP_INTENT_INCREASE" | "BUYER_PROPERTY_MATCH" | "NURTURE_TOUCH" | "NO_ACTION_NEEDED" {
  if (!rel || CONTEXT_RELEVANCE.has(rel)) return "NO_ACTION_NEEDED"
  if (rel === "property_event" || rel === "relocation" || rel === "probate_estate" || rel === "divorce") return "SELLER_FOLLOWUP_INTENT_INCREASE"
  if (rel === "seeking_agent") return "BUYER_PROPERTY_MATCH"
  return "NURTURE_TOUCH"
}

/** C19: the registry rows whose evidence comes from a market-registry DATASET (survivor kind public_record) — capped by its verification. */
const DATASET_BACKED_SOURCES: ReadonlySet<string> = new Set(["pr_permit_activity", "pr_code_violation", "pr_probate_open_data", "pr_property_transfer_open_data", "pr_street_use_permit"])

/** PURE (C20). Where a new life-event row sits in the subject's history: the same event (canonical type + event day, an undated side
 *  matching) keeps the earlier row's sequence and supersedes nothing; a new event takes max+1 and supersedes the latest earlier row
 *  of the same event or of one its LIFE_EVENT_VOCAB entry lists in `supersedes`. */
function movementChronology(
  prior: ReadonlyArray<{ id: string; life_event: string | null; event_at: string | null; observed_at: string; sequence: number | null }>,
  next: { lifeEvent: LifeEventType; eventAt: string | null; observedAt: string },
): { sequence: number; supersedes: string | null } {
  const day = (iso: string | null) => (iso ? iso.slice(0, 10) : null)
  const at = (r: { event_at: string | null; observed_at: string }) => Date.parse(r.event_at ?? r.observed_at) || 0
  const rows = prior.map((p) => ({ ...p, type: canonicalLifeEventType(p.life_event) })).filter((p): p is typeof p & { type: LifeEventType } => !!p.type)
  const same = rows.find((p) => p.type === next.lifeEvent && (day(p.event_at) === null || day(next.eventAt) === null || day(p.event_at) === day(next.eventAt)))
  if (same && typeof same.sequence === "number") return { sequence: same.sequence, supersedes: null }
  const maxSeq = rows.reduce((m, p) => Math.max(m, typeof p.sequence === "number" ? p.sequence : 0), 0)
  const entry = LIFE_EVENT_VOCAB[next.lifeEvent]
  const nextAt = Date.parse(next.eventAt ?? next.observedAt) || 0
  const replaced = rows.filter((p) => (p.type === next.lifeEvent || entry.supersedes.includes(p.type)) && at(p) <= nextAt).sort((a, b) => at(b) - at(a))[0]
  return { sequence: maxSeq + 1, supersedes: replaced ? replaced.id : null }
}

export interface MovementDeps {
  ledger?: typeof import("@/lib/kernel/action-ledger").withActionLedger
  publish?: typeof import("@/lib/kernel/manager-signals").publishManagerSignal
  respond?: typeof import("@/lib/ai-isa/followup-arbiter").respondToLifeChangeSignal
  routeToAgent?: typeof import("@/lib/ai-isa/followup-arbiter").routeToAgent
  notifyAdmins?: (p: { brokerageId: string; title: string; body: string; entityType: string; entityId: string | null }) => Promise<number>
  decide?: MovementDecide
  /** The tenant's life-event window (default: loadFollowupPolicy sphere.lifeEventWindowDays). */
  windowDays?: number
  now?: Date
}

async function windowDaysFor(svc: Svc, brokerageId: string, deps: MovementDeps): Promise<number> {
  if (typeof deps.windowDays === "number") return deps.windowDays
  const { loadFollowupPolicy } = await import("@/lib/ai-isa/followup-policy")
  return (await loadFollowupPolicy(svc as never, brokerageId)).policy.sphere.lifeEventWindowDays
}

export type MovementRecordResult =
  | { status: "recorded"; id: string; evaluation: MovementEvaluation | null }
  | { status: "replayed"; id: string | null }
  | { status: "refused"; code: string; reason: string }

/**
 * ONE C9 record → m892, behind ONE consumed-once ledger event (`intent.movement_signal.record`), then the subject is re-evaluated
 * (the manager's decision). `route: false` records only (a survivor door that already routed the fact). Never throws.
 */
export async function recordMovementSignal(svc: Svc, input: MovementSignalInput | MovementSignalRecord, deps: MovementDeps & { route?: boolean } = {}): Promise<MovementRecordResult> {
  try {
    // A pre-built record (the watcher's, with its change key) is RE-VALIDATED — the record-time rules hold on every path, never
    // only on the builder's; only its idempotency key is kept.
    const fields: MovementSignalInput = "idempotencyKey" in input
      ? { brokerageId: input.brokerageId, subject: input.subject, sourceKey: input.sourceKey, evidence: input.evidence, observedAt: input.observedAt, eventRelevance: input.eventRelevance, intents: input.intents, side: input.side, identity: input.identity, capturedBy: input.capturedBy, protectedProxy: input.protectedProxy, propertyAddress: input.propertyAddress, datasetKey: input.datasetKey ?? null, lifeEvent: input.lifeEvent ?? null, eventAt: input.eventAt ?? null, knownDeadline: input.knownDeadline ?? null, statedTimeline: input.statedTimeline ?? null }
      : input
    let built = buildMovementSignal(fields)
    if (!built.ok) return { status: "refused", code: built.code, reason: built.reason }
    // ── C19: THE DATASET CEILING (wave 148, lane 148F — owner ruling 6). A public-record record is only as good as its dataset: an
    //    unverified / stale / drifted dataset (lib/intent/dataset-verification.ts, the code contract + its latest m918 observation)
    //    never raises a record above `unknown`. An intimate topic is REFUSED instead (m892 never stores a divorce / estate as unknown).
    const nowAt = deps.now ?? new Date()
    // An unreadable m918 log keeps the dated CODE contract (it never upgrades anything) — and the record's ledger row SAYS so, so an
    // unread drift overlay never renders as "checked and fine".
    let datasetCeilingNote: { dataset_key: string | null; status: string; blind_spot: string } | null = null
    // WAVE 158 (158B): a capped record loses its CONFIDENCE, never its PROVENANCE — the envelope keeps where it came from, so a
    // dispute / correction / revoked source can still find and withdraw it (withdrawEvidenceDerivedSignals).
    let cappedReference: MovementSignalRecord["provenanceReference"] = null
    if (DATASET_BACKED_SOURCES.has(built.record.sourceKey) && (built.record.confidence === "verified" || built.record.confidence === "reported")) {
      const { datasetCeilingWithObservations } = await import("@/lib/intent/dataset-verification")
      const ceiling = await datasetCeilingWithObservations(svc, built.record.datasetKey, nowAt)
      if (ceiling.blindSpot) datasetCeilingNote = { dataset_key: built.record.datasetKey ?? null, status: ceiling.status, blind_spot: ceiling.blindSpot.slice(0, 300) }
      if (ceiling.ceiling !== "verified") {
        if (INTIMATE_RELEVANCE.has(built.record.eventRelevance)) return { status: "refused", code: "dataset_unverified", reason: `${built.record.datasetKey ?? "no dataset named"} is ${ceiling.status} in the market registry — an intimate topic is never stored on unverified evidence (${ceiling.reason})` }
        const ev = built.record.evidence
        if (ev.confidence === "verified" || ev.confidence === "reported") cappedReference = { kind: ev.reference.kind, id: ev.reference.id, url: ev.reference.url ?? null, retrievedAt: ev.reference.retrievedAt }
        built = buildMovementSignal({ ...fields, evidence: { confidence: "unknown", reason: `capped at unknown: dataset ${built.record.datasetKey ?? "(none named)"} is ${ceiling.status} in the market registry (C19) — ${ceiling.reason}`.slice(0, 600), summary: ev.summary, ...(ev.fields ? { fields: ev.fields } : {}) } })
        if (!built.ok) return { status: "refused", code: built.code, reason: built.reason }
      }
    }
    const keyed: MovementSignalRecord = "idempotencyKey" in input ? { ...built.record, idempotencyKey: input.idempotencyKey } : built.record
    const r: MovementSignalRecord = cappedReference ? { ...keyed, provenanceReference: cappedReference } : keyed
    // ── C20: THE CHRONOLOGY (m919). A life-event record takes its place in the subject's life-event history: the same event observed
    //    again keeps its sequence (another observation, never a second event); a new event continues the sequence and SUPERSEDES the
    //    latest earlier row of the same event or of an event its vocabulary entry supersedes. An unreadable history refuses (the next
    //    tick retries) — a sequence is never guessed.
    let chronology: { sequence: number; supersedes: string | null } | null = null
    if (r.lifeEvent) {
      const col = r.subject.type === "contact" ? "contact_id" : r.subject.type === "lead" ? "lead_id" : r.subject.type === "raw_lead" ? "raw_lead_id" : null
      const subjectId = r.subject.type === "contact" || r.subject.type === "lead" || r.subject.type === "raw_lead" ? r.subject.id : null
      if (col && subjectId) {
        const { data: prior, error: pErr } = await svc.from("movement_signals").select("id, life_event, event_at, observed_at, sequence").eq("brokerage_id", r.brokerageId).eq(col, subjectId).not("life_event", "is", null).limit(200)
        if (pErr) return { status: "refused", code: "chronology_unread", reason: `the subject's life-event history could not be read (${pErr.message}) — not recorded, the next tick retries` }
        chronology = movementChronology((prior ?? []) as Array<{ id: string; life_event: string | null; event_at: string | null; observed_at: string; sequence: number | null }>, { lifeEvent: r.lifeEvent, eventAt: r.eventAt, observedAt: r.observedAt })
      }
    }
    const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger
    let id: string | null = null
    // Set inside the ledger's callbacks (run / replay) — typed wide so the closure assignments are not narrowed away.
    let status = "replayed" as "recorded" | "replayed" | "refused"
    let reason = ""
    await ledger<"recorded" | "replayed" | "refused">(
      {
        brokerageId: r.brokerageId, action: "intent.movement_signal.record", actor: { type: "manager", managerKey: "data_steward" },
        subject: r.subject.type === "property" ? { type: "property", ref: r.subject.addressKey } : r.subject.type === "territory" ? { type: "territory", ref: r.subject.territoryKey } : { type: r.subject.type, id: r.subject.id },
        idempotencyKey: r.idempotencyKey, reasonCode: movementReasonCode(r.eventRelevance), systemSource: "movement_signals",
        reasonDetail: `${r.sourceKey} → ${r.eventRelevance} (${r.confidence}, identity ${r.identity})`.slice(0, 500),
        detail: { source_key: r.sourceKey, source_kind: r.sourceKind, confidence: r.confidence, event_relevance: r.eventRelevance, outreach: r.outreach, sensitivity: r.sensitivity, targeting_prohibited: r.targetingProhibited, data_rights: r.dataRights, ...(datasetCeilingNote ? { dataset_ceiling: datasetCeilingNote } : {}) },
      },
      async () => {
        const { data, error } = await svc.from("movement_signals").insert({ ...movementRowFor(r), ...(chronology ? { sequence: chronology.sequence, supersedes: chronology.supersedes } : {}) }).select("id").single()
        if (error) {
          if (String((error as { code?: string }).code) === "23505") return (status = "replayed")
          reason = `movement_signals insert refused: ${error.message}`
          return (status = "refused")
        }
        id = (data as { id: string }).id
        return (status = "recorded")
      },
      { settle: (s) => ({ status: s === "recorded" ? "executed" : s === "refused" ? "failed" : "skipped", outcome: s, error: s === "refused" ? reason : null }),
        // WAVE 147 (147Z — census II.2): a REFUSED claim recorded nothing — a refusal with its reason, never "replayed".
        replay: (claim) => (claim.kind === "refused" ? ((reason = `the action ledger refused the record: ${claim.error}`), (status = "refused")) : (status = "replayed")) },
      { client: svc as never },
    )
    if (status === "refused") return { status: "refused", code: "persist_refused", reason }
    if (status === "replayed" || !id) return { status: "replayed", id }
    const evaluation = deps.route === false || r.subject.type === "territory" ? null : await evaluateMovementSubject(svc, { brokerageId: r.brokerageId, subject: r.subject }, deps)
    return { status: "recorded", id, evaluation }
  } catch (e) {
    return { status: "refused", code: "threw", reason: e instanceof Error ? e.message : String(e) }
  }
}

export interface MovementEvaluation {
  status: "decided" | "replayed" | "refused" | "nothing_to_decide"
  reason: string
  combination?: MovementCombination
  decision?: MovementDecision
  routed?: { via: "bus" | "responder" | "agent_task" | "admins" | "none"; ok: boolean; detail?: string }
}

/** Resolve the subject class, tenant-pinned (C2: a converted lead is answered as its contact). */
async function subjectClassFor(svc: Svc, brokerageId: string, s: MovementSubject): Promise<{ ok: true; cls: MovementSubjectClass; contactId: string | null; leadId: string | null; agentId: string | null; zip: string | null } | { ok: false; reason: string }> {
  if (s.type === "property") return { ok: true, cls: "property", contactId: null, leadId: null, agentId: null, zip: null }
  if (s.type === "territory") return { ok: true, cls: "territory", contactId: null, leadId: null, agentId: null, zip: null }
  if (s.type === "raw_lead") return { ok: true, cls: "raw_lead", contactId: null, leadId: null, agentId: null, zip: null }
  let contactId: string | null = s.type === "contact" ? s.id : null
  const leadId: string | null = s.type === "lead" ? s.id : null
  if (s.type === "lead") {
    const { data, error } = await svc.from("leads").select("id, contact_id, is_active").eq("id", s.id).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `lead read refused: ${error.message}` }
    if (!data) return { ok: false, reason: "lead not in this brokerage" }
    const party = canonicalPartyFor(data as { id?: string | null; contact_id?: string | null })
    if (party.type === "contact") contactId = party.id
    else if ((data as { is_active?: boolean | null }).is_active === false) return { ok: false, reason: "inactive lead — out of every domain" }
    else return { ok: true, cls: "lead", contactId: null, leadId, agentId: null, zip: null }
  }
  const { data, error } = await svc.from("contacts").select("id, contact_type, tags, agent_id, zip_code").eq("id", contactId).eq("brokerage_id", brokerageId).is("deleted_at", null).maybeSingle()
  if (error) return { ok: false, reason: `contact read refused: ${error.message}` }
  if (!data) return { ok: false, reason: "contact not in this brokerage" }
  const c = data as { contact_type?: string | null; tags?: string[] | null; agent_id?: string | null; zip_code?: string | null }
  const { isLifetimeRelationshipType, isSphereManaged } = await import("@/lib/contact-types")
  // The TYPE alone makes a lifetime customer; a sphere tag makes a sphere member — same owner, never the same claim (lane CV).
  const cls: MovementSubjectClass = isLifetimeRelationshipType(c.contact_type ?? null, c.tags ?? null) ? "lifetime" : isSphereManaged(c.contact_type ?? null, c.tags ?? null) ? "sphere" : "contact"
  return { ok: true, cls, contactId, leadId, agentId: c.agent_id ?? null, zip: c.zip_code ? String(c.zip_code).slice(0, 5) : null }
}

/** Read the subject's open movement rows inside the window (+ its territory's context) and the tenant's learned weights. */
async function loadSubjectEvidence(svc: Svc, brokerageId: string, s: MovementSubject, zip: string | null, contactId: string | null, sinceIso: string):
  Promise<{ ok: true; rows: MovementRow[]; weights: Record<string, number>; blind: string[] } | { ok: false; reason: string }> {
  const blind: string[] = []
  let q = svc.from("movement_signals").select("*").eq("brokerage_id", brokerageId).is("outcome", null).gte("observed_at", sinceIso)
  // C2: a converted lead is answered as its contact — and the traces recorded against the lead before conversion still count.
  if (contactId && s.type === "lead") q = q.or(`contact_id.eq.${contactId},lead_id.eq.${s.id}`)
  else if (contactId) q = q.eq("contact_id", contactId)
  else if (s.type === "lead") q = q.eq("lead_id", s.id)
  else if (s.type === "raw_lead") q = q.eq("raw_lead_id", s.id)
  else if (s.type === "property") q = q.eq("property_address_key", s.addressKey)
  else if (s.type === "territory") q = q.eq("territory_key", s.territoryKey)
  const { data, error } = await q.order("observed_at", { ascending: false }).limit(200)
  if (error) return { ok: false, reason: `movement_signals read refused: ${error.message}` }
  const rows = [...((data ?? []) as MovementRow[])]
  if (zip) {
    const { data: ctx, error: cErr } = await svc.from("movement_signals").select("*").eq("brokerage_id", brokerageId).eq("territory_key", `zip:${zip}`).gte("observed_at", sinceIso).limit(50)
    if (cErr) blind.push(`territory context not read (${cErr.message})`)
    else rows.push(...((ctx ?? []) as MovementRow[]))
  }
  const { data: closed, error: wErr } = await svc.from("movement_signals").select("source_key, outcome").eq("brokerage_id", brokerageId).not("outcome", "is", null).limit(2000)
  if (wErr) blind.push(`learned weights not read (${wErr.message}) — priors used`)
  const weights = wErr ? {} : weightsOf(movementSourceWeights((closed ?? []) as Array<{ source_key: string; outcome: string | null }>))
  return { ok: true, rows, weights, blind }
}

// ── C37: the facts beside the C9 records (wave 150, lane 150JNAD) ───────────────────────────────────────────────────────────────

/** A held-out subject's next action (watched, not contacted on movement evidence). A MovementNextAction, never a ledger action name. */
const HOLDOUT_NEXT_ACTION: MovementNextAction = "wait"
const NEGATIVE_OUTCOMES: ReadonlySet<string> = new Set(["declined", "false_positive", "opted_out", "no_change"])
const PLANNED_LISTING_STATUSES: ReadonlySet<string> = new Set(["draft", "listing_signed", "coming_soon"])
const PULLED_LISTING_STATUSES: ReadonlySet<string> = new Set(["withdrawn", "cancelled", "expired"])
const IN_CONTRACT_STATUSES: ReadonlySet<string> = new Set(["pending", "under_contract", "clear_to_close"])
const STAMP_BASIS: Readonly<Record<string, "person_stated" | "staff_entered">> = Object.freeze({ staff: "staff_entered", contact: "person_stated", ai_tool: "person_stated" })

/**
 * The C37 facts for ONE contact, every read pinned to the tenant: the person's own timeline (contacts.timeline + WHO recorded it),
 * the recorded tenure (home_owner_status — the renter segment), the equity SIGN (never the number), a planned MLS go-live date and a
 * pulled listing (listings), a contract closing date and a just-closed purchase (transactions), the financing STATUS
 * (buyer_financial_profiles — never an amount), and NEGATIVE evidence (this subject's movement rows closed declined / false positive
 * / opted out / no change). NEVER contacts.contact_type (owner ruling R2). A refused read is named in `unread`, never "no".
 */
/** WAVE 151 (151E): a remembered BARRIER the person stated (lib/kernel/conversation-memory.ts BARRIER_RULES values) → the C37 barrier key. */
const MEMORY_BARRIER_KEY: Readonly<Record<string, KnownBarrierKey>> = Object.freeze({ must_sell_first: "must_sell_first", financing: "financing_not_ready", lease: "lease_term", cost: "other_stated", timing: "timing_uncertain" })
type KnownBarrierKey = NonNullable<MovingMomentFacts["barriers"]>[number]["key"]

/** The outcomes that count as an earlier play LANDING with the person (first-party, reconciled or marked by a person). */
const PLAY_LANDED_OUTCOMES: ReadonlySet<string> = new Set(["engaged", "appointment", "listed", "purchased", "moved"])
/**
 * WAVE 159 (ZD2, RA03 learning): THIS person's measured outcomes of the plays earlier rows recommended — the movement ledger's own
 * closed rows (movement_signals.outcome; the play is the row's moment.recommended.play), tenant- and contact-pinned. A refused read
 * returns the error, never an empty history (an empty history would read as "nothing measured" and look checked).
 * @proofSeam scripts/wave159-zd2-guard.ts (wave 159 round Z) drives readMeasuredPlayHistory directly on fixture inputs; its production caller is in this file.
 */
export async function readMeasuredPlayHistory(svc: Svc, brokerageId: string, contactId: string): Promise<{ ok: true; history: MeasuredPlayHistory; closed: number } | { ok: false; error: string }> {
  const { data, error } = await svc.from("movement_signals").select("id, outcome, moment").eq("brokerage_id", brokerageId).eq("contact_id", contactId).not("outcome", "is", null).limit(200)
  if (error) return { ok: false, error: error.message }
  const history: MeasuredPlayHistory = {}
  let closed = 0
  for (const r of (data ?? []) as Array<{ outcome: string | null; moment: { recommended?: { play?: string } | null } | null }>) {
    const play = r.moment?.recommended?.play
    if (!play || !["invite", "explain", "match", "clarify"].includes(play) || !r.outcome) continue
    const t = history[play as ReadinessPlay] ?? { landed: 0, unanswered: 0 }
    if (PLAY_LANDED_OUTCOMES.has(r.outcome)) t.landed++
    else if (r.outcome === "no_change") t.unanswered++
    else continue
    history[play as ReadinessPlay] = t
    closed++
  }
  return { ok: true, history, closed }
}

async function loadMomentFacts(svc: Svc, brokerageId: string, contactId: string, rows: readonly MovementRow[], sinceIso: string, now: Date): Promise<MovingMomentFacts> {
  const unread: string[] = []
  // 151E: the evidence window is the forecaster's staleness window too (the tenant's own life-event window — nothing invented here);
  // the cohort is the side the records themselves carry + the person's zip prefix.
  const windowDays = Math.max(1, Math.round((now.getTime() - Date.parse(sinceIso)) / DAY_MS))
  const sides = new Set(rows.filter((r) => r.subject_type !== "territory").map((r) => r.side).filter((s): s is MovementSide => s === "buyer" || s === "seller"))
  const facts: MovingMomentFacts = { subjectIsPerson: true, knownDeadlines: [], negative: [], unread, staleAfterDays: windowDays, cohort: { side: sides.size === 1 ? [...sides][0] : "any", territory: null } }
  const memoryNegatives: Array<NonNullable<MovingMomentFacts["negative"]>[number]> = []
  const { data: c, error: cErr } = await svc.from("contacts").select("id, timeline, equity_estimate, home_owner_status, contact_persona, enrichment_profile, updated_at, zip_code, metadata").eq("id", contactId).eq("brokerage_id", brokerageId).maybeSingle()
  if (cErr) unread.push(`contact facts unread (${cErr.message})`)
  else if (!c) return { subjectIsPerson: false, unread: ["contact not in this brokerage"] }
  else {
    const row = c as { timeline?: string | null; equity_estimate?: number | string | null; home_owner_status?: string | null; enrichment_profile?: Record<string, unknown> | null; updated_at?: string | null; zip_code?: string | null; metadata?: Record<string, unknown> | null }
    if (row.timeline && statedTimelineWindow(row.timeline) !== null) {
      const fp = row.enrichment_profile && typeof row.enrichment_profile === "object" ? (row.enrichment_profile as Record<string, unknown>).field_provenance : null
      const st = fp && typeof fp === "object" ? ((fp as Record<string, unknown>).timeline as Record<string, unknown> | undefined) : undefined
      const basis = st && typeof st.source === "string" ? STAMP_BASIS[st.source] ?? "unstamped" : "unstamped"
      facts.statedTimeline = { value: row.timeline, basis, at: st && typeof st.retrievedAt === "string" ? st.retrievedAt : null }
    }
    const eq = row.equity_estimate === null || row.equity_estimate === undefined ? NaN : Number(row.equity_estimate)
    facts.equity = Number.isFinite(eq) ? (eq > 0 ? "positive" : "none") : "unknown"
    facts.tenure = row.home_owner_status === "renter" ? "renter" : row.home_owner_status === "owner" ? "owner" : null
    // WAVE 159 (ZD2, RA03): the person's SITUATION (contacts.contact_persona) with WHO recorded it — shapes the kind of help, never
    // whether to reach out (consent and the evidence decide that).
    const personaValue = (c as { contact_persona?: string | null }).contact_persona
    if (typeof personaValue === "string" && personaValue && personaValue !== "other") {
      const fpp = row.enrichment_profile && typeof row.enrichment_profile === "object" ? (row.enrichment_profile as Record<string, unknown>).field_provenance : null
      const sp = fpp && typeof fpp === "object" ? ((fpp as Record<string, unknown>).contact_persona as Record<string, unknown> | undefined) : undefined
      facts.persona = { value: personaValue, basis: sp && typeof sp.source === "string" ? STAMP_BASIS[sp.source] ?? "unstamped" : "unstamped" }
    }
    facts.cohort = { side: facts.cohort?.side ?? "any", territory: row.zip_code ? String(row.zip_code).slice(0, 5) : null }
    // 151E (rule 7): what the person SAID, remembered on the ONE memory ledger (lib/kernel/conversation-memory.ts — first-person
    // statements only; current, unexpired facts). A chosen path "stay put" is a PERSON-STATED negative that outranks enrichment; a
    // stated barrier is a readiness CONDITION; a remembered timeline stands in when the record column holds none. Never contact_type.
    try {
      const spine = row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>).context_spine : null
      if (spine) {
        const { currentMemoryFacts } = await import("@/lib/kernel/conversation-memory")
        const memoryBarriers: Array<NonNullable<MovingMomentFacts["barriers"]>[number]> = []
        for (const f of currentMemoryFacts(spine, now)) {
          if (f.key === "scenario_choice" && f.value === "stay_put") memoryNegatives.push({ key: "stated_staying_put", why: "they told us they are staying put", at: f.observedAt, source: `conversation_memory:${f.source}`, basis: "person_stated" })
          if (f.key === "scenario_choice" && f.value === "sell_first") facts.mustSellFirst = true
          if (f.key === "barrier" && MEMORY_BARRIER_KEY[f.value]) { memoryBarriers.push({ key: MEMORY_BARRIER_KEY[f.value], basis: "person_stated", at: f.observedAt }); if (f.value === "must_sell_first") facts.mustSellFirst = true }
          if (f.key === "timeline" && !facts.statedTimeline && statedTimelineWindow(f.value) !== null) facts.statedTimeline = { value: f.value, basis: "person_stated", at: f.observedAt }
        }
        if (memoryBarriers.length) facts.barriers = [...(facts.barriers ?? []), ...memoryBarriers]
      }
    } catch (e) {
      unread.push(`remembered statements unread (${e instanceof Error ? e.message : String(e)})`)
    }
  }
  // The person's own bucket from a public post in their voice (m970 stated_timeline) when the record holds none.
  if (!facts.statedTimeline) {
    const own = rows.filter((r) => r.stated_timeline && statedTimelineWindow(r.stated_timeline) !== null).sort((a, b) => (a.observed_at < b.observed_at ? 1 : -1))[0]
    if (own?.stated_timeline) facts.statedTimeline = { value: own.stated_timeline, basis: "person_stated", at: own.observed_at }
  }
  const deadlines: Array<NonNullable<MovingMomentFacts["knownDeadlines"]>[number]> = []
  const negative: Array<NonNullable<MovingMomentFacts["negative"]>[number]> = []
  const { data: ls, error: lErr } = await svc.from("listings").select("id, status, go_live_date, stage_updated_at, updated_at").eq("brokerage_id", brokerageId).eq("seller_contact_id", contactId).is("deleted_at", null).limit(20)
  if (lErr) unread.push(`listings unread (${lErr.message})`)
  for (const l of (lErr ? [] : ls ?? []) as Array<{ id: string; status: string | null; go_live_date: string | null; stage_updated_at: string | null; updated_at: string | null }>) {
    if (l.status && PLANNED_LISTING_STATUSES.has(l.status) && l.go_live_date) deadlines.push({ kind: "planned_list_date", at: l.go_live_date, source: "first_party_row", ref: `listings:${l.id}` })
    const at = l.stage_updated_at ?? l.updated_at
    if (l.status && PULLED_LISTING_STATUSES.has(l.status) && at && at >= sinceIso) negative.push({ key: "listing_pulled", why: `their listing was ${l.status}`, at, source: `listings:${l.id}` })
  }
  const { data: tx, error: tErr } = await svc.from("transactions").select("id, status, contract_closing_date, actual_close_date").eq("brokerage_id", brokerageId).eq("buyer_contact_id", contactId).limit(20)
  if (tErr) unread.push(`transactions unread (${tErr.message})`)
  for (const t of (tErr ? [] : tx ?? []) as Array<{ id: string; status: string | null; contract_closing_date: string | null; actual_close_date: string | null }>) {
    if (t.status && IN_CONTRACT_STATUSES.has(t.status) && t.contract_closing_date) deadlines.push({ kind: "closing_date", at: t.contract_closing_date, source: "document", ref: `transactions:${t.id}` })
    if (t.status === "closed" && t.actual_close_date && t.actual_close_date >= sinceIso.slice(0, 10)) negative.push({ key: "just_purchased", why: "they just closed on a purchase", at: t.actual_close_date, source: `transactions:${t.id}` })
  }
  const { data: fin, error: fErr } = await svc.from("buyer_financial_profiles").select("is_cash_buyer, pre_approval_issued_date, pre_approval_expires_at, verified").eq("brokerage_id", brokerageId).eq("contact_id", contactId).limit(5)
  if (fErr) { unread.push(`financing status unread (${fErr.message})`); facts.financing = "unknown" }
  else {
    const fins = (fin ?? []) as Array<{ is_cash_buyer: boolean | null; pre_approval_issued_date: string | null; pre_approval_expires_at: string | null }>
    facts.financing = fins.length === 0 ? "unknown"
      : fins.some((f) => f.is_cash_buyer === true) ? "cash"
        : fins.some((f) => f.pre_approval_issued_date && (!f.pre_approval_expires_at || Date.parse(f.pre_approval_expires_at) > now.getTime())) ? "pre_approved"
          : fins.some((f) => f.pre_approval_issued_date) ? "expired" : "unknown"
  }
  const { data: closed, error: nErr } = await svc.from("movement_signals").select("id, outcome, outcome_at").eq("brokerage_id", brokerageId).eq("contact_id", contactId).not("outcome", "is", null).gte("outcome_at", sinceIso).limit(50)
  if (nErr) unread.push(`closed movement outcomes unread (${nErr.message}) — negative evidence not read`)
  for (const r of (nErr ? [] : closed ?? []) as Array<{ id: string; outcome: string | null; outcome_at: string | null }>) {
    if (r.outcome && NEGATIVE_OUTCOMES.has(r.outcome) && r.outcome_at) negative.push({ key: r.outcome, why: `an earlier sign closed as ${r.outcome.replace(/_/g, " ")}`, at: r.outcome_at, source: `movement_signals:${r.id}` })
  }
  return { ...facts, knownDeadlines: deadlines, negative: [...negative, ...memoryNegatives], unread }
}

/** PURE. The holdout arm a prior decision stamped on these rows (decision.holdout) — the hook reads it, it never re-draws it. */
const stampedHoldout = (rows: readonly MovementRow[]): boolean => rows.some((r) => (r.decision as { holdout?: { arm?: string } } | null | undefined)?.holdout?.arm === "holdout")

/** PURE. The moment's ledger / snapshot summary (levels and reasons only — no source names, no vendor values).
 *  WAVE 151 (151E): carries the five DIMENSIONS, each with its own evidence class, basis and source timestamps, and the forecaster
 *  CONTRACT (state / verdict / opposing / timestamps / calibration) — stored on m970's `moment` jsonb, never a second table. */
const momentSummary = (m: MovingMoment, plays: ReadinessPlays | null) => ({
  window: m.decision_window.window, window_basis: m.decision_window.basis, uncertainty: m.decision_window.uncertainty, why: m.decision_window.why.slice(0, 300),
  buyer: m.buyer_readiness.level, seller: m.seller_readiness.level, investor: m.investor_strategy.stage, investor_exit: m.investor_strategy.exit,
  desire: m.desire_to_move.level, expects: m.expects_to_move.level, ability: m.ability_to_act.level, barriers: m.barrier.map((b) => b.key),
  known_deadline: m.known_deadline ? { kind: m.known_deadline.kind, at: m.known_deadline.at, source: m.known_deadline.source } : null,
  identity: m.identity_confidence, source_confidence: m.source_confidence, rights: m.rights, last_observed: m.last_observed,
  negative: m.negative_evidence.map((n) => n.key), outreach: m.outreach_permission, segments: m.segments,
  vendor_scores: m.vendor_scores.map((v) => ({ provider: v.provider, field: v.field, unit: v.unit })), probability: m.probability, unread: m.unread,
  plays: plays ? plays.options.filter((p) => p.status !== "not_eligible").map((p) => p.play) : [],
  // WAVE 159 (ZD2, RA03): the one play the context points to, its artifact, cadence and them-first why (no brief words stored).
  recommended: plays?.recommended ? { play: plays.recommended.play, artifact: plays.recommended.artifact, cadence: plays.recommended.cadence, handoff: plays.recommended.handoff, why: plays.recommended.why.slice(0, 8), fell_back_from: plays.recommended.fellBackFrom, evidence: plays.recommended.evidence ?? null } : null,
  dimensions: Object.fromEntries(Object.values(m.dimensions).map((d) => [d.dimension, { level: d.level, evidence_class: d.evidenceClass, basis: d.basis, why: d.why.slice(0, 200), source_timestamps: d.sourceTimestamps.slice(0, 10), evidence_ids: d.evidenceIds.slice(0, 20) }])),
  forecast: {
    state: m.forecast.state, verdict: m.forecast.verdict, evidence_classes: m.forecast.evidenceClasses, opposing: m.forecast.opposing.slice(0, 10),
    source_timestamps: m.forecast.sourceTimestamps, calibration: m.forecast.calibration, why: m.forecast.why.slice(0, 300),
  },
})

/** The C37 moment + C38 plays + holdout arm for a decided subject (null for a property / territory / raw lead — nobody to predict). */
async function momentFor(
  svc: Svc,
  a: { brokerageId: string; cls: { cls: MovementSubjectClass; contactId: string | null; leadId: string | null }; rows: readonly MovementRow[]; since: string; now: Date; opportunity: OpportunityReading },
): Promise<{ moment: MovingMoment; plays: ReadinessPlays; holdout: import("@/lib/kernel/experiments").ExperimentAssignment | null } | null> {
  const person = a.cls.contactId ?? a.cls.leadId
  if (!person) return null
  const facts: MovingMomentFacts = a.cls.contactId ? await loadMomentFacts(svc, a.brokerageId, a.cls.contactId, a.rows, a.since, a.now) : { subjectIsPerson: true, unread: ["a lead with no contact yet — contact facts (timeline, tenure, listings, financing) not read"] }
  const { loadDecisionWindowCalibration } = await import("@/lib/analytics/ai-prediction-outcomes")
  const cal = await loadDecisionWindowCalibration(svc as never, a.brokerageId)
  facts.calibration = cal.ok ? cal.calibration : null
  if (!cal.ok) facts.unread = [...(facts.unread ?? []), `calibration unread (${cal.error})`]
  const moment = buildMovingMoment(a.opportunity, a.rows.map(observationOf), facts, { now: a.now })
  const { loadExperimentPolicy, learnedWeightsFor } = await import("@/lib/kernel/experiments")
  const policy = await loadExperimentPolicy(svc, a.brokerageId)
  const holdout = movementHoldoutArm(a.brokerageId, person, policy)
  // RA03 LEARNING: the person's measured outcomes of earlier plays (a lead with no contact has none on the ledger — inferred), and
  // THIS brokerage's bounded learned weights (none when the policy is unreadable, killed or learning is disabled — said).
  const measured = a.cls.contactId ? await readMeasuredPlayHistory(svc, a.brokerageId, a.cls.contactId) : null
  if (measured && !measured.ok) moment.unread.push(`measured play outcomes unread (${measured.error}) — the play is inferred`)
  const learned = learnedWeightsFor(policy, "readiness_play")
  if (learned.why) moment.unread.push(learned.why)
  // WAVE 159 (lane AL — RA03, THE FEEDBACK LINK): the plays are weighed over the SAME menu the arbiter's turn reads
  // (readinessMenuFor — one menu, below). It was `null` here, so every outward play read "not eligible (no menu)" and the play
  // STAMPED on the rows was always watch / stay quiet: an outcome recorded on those rows (recordMovementOutcome) could never credit
  // the play the arbiter actually briefed (readMeasuredPlayHistory and the tenant learner skip quiet plays) — the loop never closed.
  const plays = readinessPlays(moment, readinessMenuFor(a.rows, a.opportunity), a.opportunity, { holdout: holdout?.arm === "holdout", persona: facts.persona ?? null, measured: measured?.ok ? measured.history : null, learned: learned.weights })
  return { moment, plays, holdout }
}

/**
 * THE ONE readiness-play menu over a subject's evidence (wave 159, lane AL — RA03): the closed engagement modes the plays may ride,
 * from the per-decision reading — outreach permitted only when a record that RAISED the reading permits it. Used by the decision
 * (momentFor, which stamps the play outcome learning credits) and by the arbiter's hook (movementSignalsForArbiter), so the play a
 * person is briefed with and the play their outcome is credited to are the same play.
 */
function readinessMenuFor(rows: readonly MovementRow[], reading: OpportunityReading, o: { autonomy?: "autonomous" | "supervised" | "unknown"; paidResearchAffordable?: boolean | null } = {}): OpportunityMenu {
  const primaryIds = new Set(reading.primary?.evidenceIds ?? [])
  return opportunityMenu(reading, {
    personIdentified: true,
    outreachPermitted: rows.some((r) => primaryIds.has(r.id) && r.outreach !== "none" && r.outreach !== "address_correction_only"),
    autonomy: o.autonomy ?? "unknown", paidResearchAffordable: o.paidResearchAffordable ?? null,
    priorResearch: priorResearchOf(rows),
  })
}

/**
 * THE MANAGER'S TURN for one subject: evidence → combination → closed menu → decision (AI inside the menu) → act → stamp the rows.
 * One ledger event per (subject, evidence set) — the same evidence is never decided twice; NEW evidence is a new decision. Never throws.
 */
async function evaluateMovementSubject(svc: Svc, a: { brokerageId: string; subject: MovementSubject }, deps: MovementDeps = {}): Promise<MovementEvaluation> {
  const now = deps.now ?? new Date()
  try {
    const cls = await subjectClassFor(svc, a.brokerageId, a.subject)
    if (!cls.ok) return { status: "refused", reason: cls.reason }
    const windowDays = await windowDaysFor(svc, a.brokerageId, deps)
    const since = new Date(now.getTime() - windowDays * DAY_MS).toISOString()
    const ev = await loadSubjectEvidence(svc, a.brokerageId, a.subject, cls.zip, cls.contactId, since)
    if (!ev.ok) return { status: "refused", reason: ev.reason }
    const own = ev.rows.filter((r) => r.subject_type !== "territory")
    if (own.length === 0) return { status: "nothing_to_decide", reason: "no open movement evidence inside the window" }
    const combination = scoreMovementCombination(ev.rows.map(scorable), { now, weights: ev.weights })
    const allowed = allowedMovementActions(combination, ev.rows.map(scorable), { subjectClass: cls.cls })
    const opportunity = readOpportunities(ev.rows.map(observationOf), { now })
    // C37 / C38 (wave 150, 150JNAD): the moment, its plays and the subject's independent holdout arm — computed over the SAME rows.
    const mm = await momentFor(svc, { brokerageId: a.brokerageId, cls, rows: ev.rows, since, now, opportunity })
    const ids = own.map((r) => r.id).sort()
    const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger
    const manager = cls.cls === "lifetime" || cls.cls === "sphere" ? "sphere_of_influence" : cls.cls === "lead" || cls.cls === "contact" ? "ai_isa" : "data_steward"
    const subjectRef = cls.contactId ? { type: "contact", id: cls.contactId } : a.subject.type === "property" ? { type: "property", ref: a.subject.addressKey } : a.subject.type === "territory" ? { type: "territory", ref: a.subject.territoryKey } : { type: a.subject.type, id: a.subject.id }
    let out: MovementEvaluation = { status: "replayed", reason: "this evidence set was already decided — not decided twice", combination }
    await ledger<MovementEvaluation>(
      {
        brokerageId: a.brokerageId, action: "intent.movement_signal.decide", actor: { type: "manager", managerKey: manager }, subject: subjectRef,
        idempotencyKey: `movement_decide:${a.brokerageId}:${subjectKey(a.subject)}:${movementDigest(ids.join(","))}`, reasonCode: movementReasonCode(combination.dominantRelevance),
        reasonDetail: combination.explanation.slice(0, 500), systemSource: "movement_signals", policyKey: "followup_policy",
        detail: { score: combination.score, band: combination.band, dominant: combination.dominantRelevance, kinds: combination.independentKinds, caps: combination.caps, allowed: allowed.allowed, why: allowed.why, evidence_ids: ids, blind_spots: ev.blind, opportunity: opportunity.primary ? { kind: opportunity.primary.kind, stage: opportunity.primary.stage } : null, ...(mm ? { moment: momentSummary(mm.moment, mm.plays) } : {}), ...(mm?.holdout ? { experiment: { key: mm.holdout.key, arm: mm.holdout.arm } } : {}) },
      },
      async () => {
        const decided = await decideMovementNextAction({ brokerageId: a.brokerageId, subjectClass: cls.cls, combination, allowed, opportunity }, { decide: deps.decide })
        // 150AD: an INDEPENDENT HOLDOUT subject is watched, never handed to outreach on movement evidence (a person who told us
        // themselves is never held out — readinessPlays). `human` (escalation) stays: a measurement never blocks a person's judgment.
        const decision: MovementDecision = mm?.plays.holdout && decided.action === "offer_help"
          ? { ...decided, action: HOLDOUT_NEXT_ACTION, rationale: `${decided.rationale} (Held: an independent holdout for outcome learning — watched, not contacted on this evidence.)`.slice(0, 600), helperKeys: [] }
          : decided
        const routed = await actOnMovementDecision(svc, { brokerageId: a.brokerageId, cls, combination, decision, rows: own, now }, deps)
        const { data: upd, error: uErr } = await svc.from("movement_signals")
          .update({ next_action: decision.action, decided_by: manager, decided_at: now.toISOString(), updated_at: now.toISOString(), decision: { source: decision.source, rationale: decision.rationale, helper_keys: decision.helperKeys, research_keys: decision.researchKeys, evidence: decision.evidence, confidence: decision.confidence, fallback_reason: decision.fallbackReason, score: combination.score, band: combination.band, explanation: combination.explanation.slice(0, 2000), routed, ...(mm?.holdout ? { holdout: { key: mm.holdout.key, arm: mm.holdout.arm, reason: mm.holdout.reason } } : {}) },
            // C37 (m970): the subject's moment at this decision — the per-subject snapshot outcome learning reads back.
            ...(mm ? { decision_window: mm.moment.decision_window.window, moment: momentSummary(mm.moment, mm.plays) } : {}) })
          .eq("brokerage_id", a.brokerageId).in("id", ids).select("id")
        const stamped = uErr ? 0 : (upd ?? []).length
        if (stamped !== ids.length) console.warn(`[movement-signals] decision stamped ${stamped} of ${ids.length} rows${uErr ? ` (${uErr.message})` : ""}`)
        // 150N: a PLACED window is a forecast — frozen once in THE prediction ledger (ai_predictions), graded by the outcome later.
        if (mm && mm.moment.decision_window.window !== "unknown" && (cls.contactId || cls.leadId)) {
          const { freezeDecisionWindowForecast } = await import("@/lib/analytics/ai-prediction-outcomes")
          const f = await freezeDecisionWindowForecast(svc as never, { brokerageId: a.brokerageId, entityType: cls.contactId ? "contact" : "lead", entityId: (cls.contactId ?? cls.leadId) as string, moment: mm.moment, holdoutArm: mm.holdout?.arm ?? null, evidenceIds: ids, now, cohort: { side: mm.moment.segments.includes("seller") && !mm.moment.segments.includes("buyer") ? "seller" : mm.moment.segments.includes("buyer") && !mm.moment.segments.includes("seller") ? "buyer" : "any", territory: cls.zip } })
          if (!f.captured && !/unchanged/.test(f.reason)) console.warn(`[movement-signals] decision-window forecast not frozen: ${f.reason}`)
        }
        return (out = { status: "decided", reason: `${decision.action} (${decision.source})${stamped !== ids.length ? ` — ${stamped}/${ids.length} rows stamped` : ""}`, combination, decision, routed })
      },
      { settle: (r) => ({ status: r.routed?.ok === false ? "failed" : "executed", outcome: r.decision?.action ?? r.status, error: r.routed?.ok === false ? r.routed.detail ?? "route refused" : null }),
        // WAVE 147 (147Z — census II.2): a REFUSED claim decided nothing — a refusal with its reason, never "already decided".
        replay: (claim) => (claim.kind === "refused" ? (out = { status: "refused", reason: `the action ledger refused the decision: ${claim.error}`, combination }) : out) },
      { client: svc as never },
    )
    return out
  } catch (e) {
    return { status: "refused", reason: `threw: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** Carry the decision out through the EXISTING doors — the bus / the ONE responder / the agent's task / the admins. */
async function actOnMovementDecision(
  svc: Svc,
  a: { brokerageId: string; cls: { cls: MovementSubjectClass; contactId: string | null; leadId: string | null; agentId: string | null }; combination: MovementCombination; decision: MovementDecision; rows: MovementRow[]; now: Date },
  deps: MovementDeps,
): Promise<NonNullable<MovementEvaluation["routed"]>> {
  const dom = a.combination.dominantRelevance
  const decisive = a.rows.filter((r) => r.event_relevance === dom)
  const lead = decisive[0]
  if (a.decision.action === "research" || a.decision.action === "wait" || !dom || !lead) return { via: "none", ok: true, detail: a.decision.action }
  if (a.decision.action === "offer_help") {
    const t = lifeChangeTypeFor({ relevance: dom, side: lead.side, intents: lead.intents as IntentKind[], verified: decisive.some((r) => r.confidence === "verified") })
    if (!t) return { via: "none", ok: false, detail: `${dom} has no responder spelling (context never routes alone)` }
    if (a.cls.contactId) {
      const publish = deps.publish ?? (await import("@/lib/kernel/manager-signals")).publishManagerSignal
      const r = await publish({
        brokerageId: a.brokerageId, fromManager: "data_steward", toManager: "ai_isa", signalType: "online_intent_detected", dedupe: false,
        message: `Early movement signs (${dom.replace(/_/g, " ")}, score ${a.combination.score}) — the manager chose to offer help; the arbiter picks how.`,
        entityType: "contact", entityId: a.cls.contactId, contactId: a.cls.contactId,
        payload: { key: `movement:${dom}`, provider: "movement_signals", field: lead.source_key, intents: t.bus.intents, sensitivity: t.bus.sensitivity, movement_signal_ids: decisive.map((r) => r.id), score: a.combination.score, band: a.combination.band, helper_keys: a.decision.helperKeys },
      }, svc as never)
      return { via: "bus", ok: r.ok, detail: r.ok ? "online_intent_detected → the ONE life-change responder" : r.reason }
    }
    if (a.cls.leadId) {
      const respond = deps.respond ?? (await import("@/lib/ai-isa/followup-arbiter")).respondToLifeChangeSignal
      const r = await respond(svc as never, { brokerageId: a.brokerageId, subject: { type: "lead", id: a.cls.leadId }, signalType: t.responderType, strength: a.combination.score, source: `movement:${lead.source_key}`, now: a.now, detail: { movement_signal_ids: decisive.map((x) => x.id), band: a.combination.band } })
      return { via: "responder", ok: r.action !== "refused", detail: `${r.action}: ${r.reason}` }
    }
    return { via: "none", ok: false, detail: "offer_help needs a lead or contact" }
  }
  // HUMAN — a person, never an automated message. The words the person reads are redacted for intimate topics.
  const body = `${agentFacingMovementSummary({ eventRelevance: dom, evidence: lead.evidence, confidence: lead.confidence })} ${a.decision.rationale}`.slice(0, 880)
  if (a.cls.contactId && a.cls.agentId) {
    const route = deps.routeToAgent ?? (await import("@/lib/ai-isa/followup-arbiter")).routeToAgent
    const ok = await route(svc as never, { brokerageId: a.brokerageId, contactId: a.cls.contactId, agentId: a.cls.agentId, now: a.now, title: "A neighbourly moment to check in", description: body })
    return { via: "agent_task", ok, detail: ok ? "followup_moment_due task for the contact's agent" : "the agent task was refused" }
  }
  const notify = deps.notifyAdmins ?? (async (p) => (await import("@/lib/notifications/brokerage-admins")).notifyBrokerageAdmins(svc as never, p.brokerageId, { type: "movement_signal_review", title: p.title, body: p.body, entityType: p.entityType, entityId: p.entityId }))
  const n = await notify({ brokerageId: a.brokerageId, title: "Early movement signs need a person", body, entityType: a.cls.contactId ? "contact" : a.cls.leadId ? "lead" : "movement_signal", entityId: a.cls.contactId ?? a.cls.leadId ?? lead.id })
  return { via: "admins", ok: n > 0, detail: `${n} lead-desk admin(s) told` }
}

// ── OUTCOMES — close the loop (requirement 8) ────────────────────────────────────────────────────────────────────────────────

export type MovementOutcomeResult = { status: "recorded" | "replayed" | "refused"; reason: string }

/**
 * One outcome on one movement record, ledgered once (`intent.movement_signal.outcome`). The tenant is the caller's verified one.
 * EXPORTED (wave 147, lane 147Z — lane 147I U1 / lane 147B "Still open" 4): the human disposition door
 * (app/actions/movement-signals.ts markMovementSignalOutcomeAction — a lead-desk seat marks false_positive / declined) is its
 * product caller beside the automatic reconciler below.
 */
export async function recordMovementOutcome(
  svc: Svc,
  a: { brokerageId: string; signalId: string; outcome: MovementOutcome; evidence: Record<string, unknown>; actor: { type: "user"; userId: string } | { type: "manager"; managerKey: string }; now?: Date },
  deps: Pick<MovementDeps, "ledger"> = {},
): Promise<MovementOutcomeResult> {
  if (!a.brokerageId || !a.signalId) return { status: "refused", reason: "missing tenant or signal" }
  if (!(MOVEMENT_OUTCOMES as readonly string[]).includes(a.outcome)) return { status: "refused", reason: `"${a.outcome}" is not a movement outcome` }
  try {
    const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger
    const now = a.now ?? new Date()
    let out: MovementOutcomeResult = { status: "replayed", reason: "this outcome was already recorded" }
    await ledger<MovementOutcomeResult>(
      {
        brokerageId: a.brokerageId, action: "intent.movement_signal.outcome", actor: a.actor.type === "user" ? { type: "user", userId: a.actor.userId } : { type: "manager", managerKey: a.actor.managerKey },
        subject: { type: "movement_signal", id: a.signalId }, idempotencyKey: `movement_outcome:${a.brokerageId}:${a.signalId}`, reasonCode: "NO_ACTION_NEEDED",
        reasonDetail: `outcome ${a.outcome}`, systemSource: "movement_signals", detail: { outcome: a.outcome, evidence: a.evidence },
      },
      async () => {
        const { data, error } = await svc.from("movement_signals").update({ outcome: a.outcome, outcome_at: now.toISOString(), outcome_evidence: a.evidence, updated_at: now.toISOString() })
          .eq("id", a.signalId).eq("brokerage_id", a.brokerageId).is("outcome", null).select("id, contact_id, lead_id")
        if (error) return (out = { status: "refused", reason: `update refused: ${error.message}` })
        // An UPDATE that matches nothing RESOLVES (CLAUDE.md §3) — count it.
        if ((data ?? []).length === 0) return (out = { status: "refused", reason: "no open movement record with that id in this brokerage" })
        // 150N / 150AD: the outcome GRADES the subject's frozen decision-window forecasts (a confirmed move by the days it took; an
        // appointment is recorded but never validates a forecast — appointments are not closings). A grading refusal is said.
        const row = (data as Array<{ contact_id?: string | null; lead_id?: string | null }>)[0]
        const entity = row?.contact_id ? { type: "contact" as const, id: row.contact_id } : row?.lead_id ? { type: "lead" as const, id: row.lead_id } : null
        let graded = ""
        if (entity) {
          const { gradeDecisionWindowForecasts } = await import("@/lib/analytics/ai-prediction-outcomes")
          const g = await gradeDecisionWindowForecasts(svc as never, { brokerageId: a.brokerageId, entityType: entity.type, entityId: entity.id, outcome: a.outcome, outcomeAt: now.toISOString(), signalId: a.signalId })
          graded = g.error ? `; forecast grading refused: ${g.error}` : g.graded > 0 ? `; ${g.graded} forecast(s) graded` : ""
        }
        return (out = { status: "recorded", reason: `${a.outcome} recorded${graded}` })
      },
      { settle: (r) => ({ status: r.status === "recorded" ? "executed" : "failed", outcome: r.status, error: r.status === "refused" ? r.reason : null }),
        // WAVE 147 (147Z — census II.2): a REFUSED claim recorded no outcome — said as a refusal, never "already recorded".
        replay: (claim) => (claim.kind === "refused" ? (out = { status: "refused", reason: `the action ledger refused the outcome: ${claim.error}` }) : out) },
      { client: svc as never },
    )
    return out
  } catch (e) {
    return { status: "refused", reason: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * The outcome sweep: open movement records are closed by what actually happened — a listing for the person (listed), a
 * transaction (purchased), an opt-out (opted_out) — or, once the tenant's window has passed with nothing, no_change. Each close is
 * one ledgered outcome. Tenant-pinned; never throws; refused reads are counted and named.
 */
export async function reconcileMovementOutcomes(svc: Svc, brokerageId: string, deps: MovementDeps = {}): Promise<{ closed: Record<string, number>; scanned: number; errors: string[] }> {
  const out = { closed: {} as Record<string, number>, scanned: 0, errors: [] as string[] }
  try {
    const now = deps.now ?? new Date()
    const windowDays = await windowDaysFor(svc, brokerageId, deps)
    const { data, error } = await svc.from("movement_signals").select("id, contact_id, observed_at, event_relevance").eq("brokerage_id", brokerageId).is("outcome", null).not("contact_id", "is", null).limit(500)
    if (error) return { ...out, errors: [`movement_signals read refused: ${error.message}`] }
    const rows = (data ?? []) as Array<{ id: string; contact_id: string; observed_at: string }>
    out.scanned = rows.length
    const ids = [...new Set(rows.map((r) => r.contact_id))]
    if (ids.length === 0) return out
    const first = (m: Map<string, string>, k: string, at: string) => { const cur = m.get(k); if (!cur || at < cur) m.set(k, at) }
    const listed = new Map<string, string>(), bought = new Map<string, string>(), optedOut = new Map<string, string>()
    const { data: ls, error: lErr } = await svc.from("listings").select("seller_contact_id, contact_id, created_at").eq("brokerage_id", brokerageId).in("seller_contact_id", ids)
    if (lErr) out.errors.push(`listings read refused: ${lErr.message}`)
    for (const l of (lErr ? [] : ls ?? []) as Array<{ seller_contact_id: string | null; created_at: string | null }>) if (l.seller_contact_id && l.created_at) first(listed, l.seller_contact_id, l.created_at)
    const { data: tx, error: tErr } = await svc.from("transactions").select("buyer_contact_id, created_at, status").eq("brokerage_id", brokerageId).in("buyer_contact_id", ids)
    if (tErr) out.errors.push(`transactions read refused: ${tErr.message}`)
    for (const t of (tErr ? [] : tx ?? []) as Array<{ buyer_contact_id: string | null; created_at: string | null; status: string | null }>) if (t.buyer_contact_id && t.created_at && t.status !== "lost") first(bought, t.buyer_contact_id, t.created_at)
    const { data: cs, error: cErr } = await svc.from("contacts").select("id, opted_out_at").eq("brokerage_id", brokerageId).in("id", ids)
    if (cErr) out.errors.push(`contacts read refused: ${cErr.message}`)
    for (const c of (cErr ? [] : cs ?? []) as Array<{ id: string; opted_out_at: string | null }>) if (c.opted_out_at) optedOut.set(c.id, c.opted_out_at)
    for (const r of rows) {
      const after = (m: Map<string, string>) => { const at = m.get(r.contact_id); return at && at >= r.observed_at ? at : null }
      const lapsed = Date.parse(r.observed_at) < now.getTime() - windowDays * DAY_MS
      const verdict: { outcome: MovementOutcome; evidence: Record<string, unknown> } | null =
        after(optedOut) ? { outcome: "opted_out", evidence: { opted_out_at: after(optedOut) } }
          : after(listed) ? { outcome: "listed", evidence: { listing_created_at: after(listed) } }
          : after(bought) ? { outcome: "purchased", evidence: { transaction_created_at: after(bought) } }
          : lapsed ? { outcome: "no_change", evidence: { window_days: windowDays } } : null
      if (!verdict) continue
      const res = await recordMovementOutcome(svc, { brokerageId, signalId: r.id, outcome: verdict.outcome, evidence: verdict.evidence, actor: { type: "manager", managerKey: "data_steward" }, now }, deps)
      if (res.status === "recorded") out.closed[verdict.outcome] = (out.closed[verdict.outcome] ?? 0) + 1
      else if (res.status === "refused") out.errors.push(`${r.id}: ${res.reason}`)
    }
  } catch (e) {
    out.errors.push(`sweep threw: ${e instanceof Error ? e.message : String(e)}`)
  }
  return out
}

// ── THE ARBITER'S HOOK — lib/ai-isa/followup-arbiter.ts loadLifeChangeSignals calls this (one-line wiring, lane 147G) ───────────

/**
 * WAVE 149 (lane 149H, owner ruling 18): THE SIGNAL MENU the arbiter consumes — the per-decision opportunity reading and the closed
 * menu over the five engagement modes (quiet_monitoring / research / helpful_education / appropriate_outreach / human), each with
 * its status and why. Lane 149C owns how the arbiter times what it picks; this is the input shape.
 */
export interface ArbiterOpportunityContext { reading: OpportunityReading; menu: OpportunityMenu; moment?: MovingMoment | null; plays?: ReadinessPlays | null }
export interface ArbiterMovementContext { signals: LifeChangeSignal[]; helpers: NeighbourlyHelper[]; explanation: string | null; blindSpot: string | null; opportunity?: ArbiterOpportunityContext | null }

/**
 * The movement evidence for ONE contact, combined, in the arbiter's own shape: at most one LifeChangeSignal for the dominant
 * relevance (its existing spelling, strength = the combination score), plus the neighbourly helpers the evidence supports and the
 * combination's own explanation. A refused read is a published blind spot, never a failed evaluation. Never throws.
 * WIRED (wave 147, lane 147Z): lib/ai-isa/followup-arbiter.ts MOVEMENT_SIGNAL_CONSUMER calls this with the arbiter's own window
 * (`sinceIso`, = followup_policy.sphere.lifeEventWindowDays); `windowDays` stays for direct callers. THE EPISTEMIC GATE (lane G's
 * seam contract + C9): the dominant relevance becomes a LifeChangeSignal only when at least one VERIFIED or REPORTED record
 * carries it — an inferred-only combination is evidence for research, never a life change the follow-up acts on.
 */
export async function movementSignalsForArbiter(
  svc: Svc,
  a: { brokerageId: string; contactId: string; now: Date; windowDays?: number; sinceIso?: string; autonomy?: "autonomous" | "supervised" | "unknown"; paidResearchAffordable?: boolean | null },
): Promise<ArbiterMovementContext> {
  const empty = (blindSpot: string | null): ArbiterMovementContext => ({ signals: [], helpers: [], explanation: null, blindSpot, opportunity: null })
  try {
    if (!a.brokerageId || !a.contactId) return empty("movement: no tenant or contact")
    const sinceMs = a.sinceIso ? Date.parse(a.sinceIso) : typeof a.windowDays === "number" ? a.now.getTime() - a.windowDays * DAY_MS : NaN
    if (!Number.isFinite(sinceMs)) return empty("movement: no window (sinceIso or windowDays) — nothing read")
    const since = new Date(sinceMs).toISOString()
    const { data: c, error: cErr } = await svc.from("contacts").select("id, zip_code").eq("id", a.contactId).eq("brokerage_id", a.brokerageId).maybeSingle()
    if (cErr) return empty(`movement: contact not read (${cErr.message})`)
    if (!c) return empty("movement: contact not in this brokerage")
    const ev = await loadSubjectEvidence(svc, a.brokerageId, { type: "contact", id: a.contactId }, (c as { zip_code?: string | null }).zip_code ? String((c as { zip_code: string }).zip_code).slice(0, 5) : null, a.contactId, since)
    if (!ev.ok) return empty(`movement: ${ev.reason}`)
    if (ev.rows.length === 0) return { ...empty(ev.blind.length ? `movement: ${ev.blind.join("; ")}` : null) }
    const combo = scoreMovementCombination(ev.rows.map(scorable), { now: a.now, weights: ev.weights })
    const allowed = allowedMovementActions(combo, ev.rows.map(scorable), { subjectClass: "contact" })
    const dom = combo.dominantRelevance
    const decisive = ev.rows.filter((r) => r.event_relevance === dom)
    // The epistemic gate: an inference (alone) never reads as a life change — the arbiter acts only on what a record verifies or reports.
    const grounded = decisive.filter((r) => r.confidence === "verified" || r.confidence === "reported")
    // WAVE 149 (149H, ruling 18): A SINGLE OBSERVATION NEVER RAISES INTENT. The life change reaches the arbiter only when the
    // per-decision reading is at least `emerging` (two independent sources, one grounded) or the person said so (`stated`);
    // otherwise the menu below is quiet monitoring / research and the blind spot says why.
    const reading = readOpportunities(ev.rows.map(observationOf), { now: a.now })
    const raised = !!reading.primary && stageAtLeast(reading.primary.stage, "emerging")
    const primaryIds = new Set(reading.primary?.evidenceIds ?? [])
    const menu = readinessMenuFor(ev.rows, reading, { autonomy: a.autonomy, paidResearchAffordable: a.paidResearchAffordable })
    // WAVE 158 (158B): the life change is NAMED by the evidence that raised the decision — never by whichever grounded row came first
    // (a permit on the same person reads "renovated", property_engagement, and must not rename a raised sell decision).
    const namer = grounded.find((r) => primaryIds.has(r.id)) ?? grounded[0]
    const t = raised && dom && combo.band !== "none" && grounded.length > 0 ? lifeChangeTypeFor({ relevance: dom, side: namer?.side, intents: namer?.intents as IntentKind[], verified: grounded.some((r) => r.confidence === "verified") }) : null
    const newest = grounded.reduce((m, r) => Math.max(m, Date.parse(r.observed_at) || 0), 0)
    // WAVE 148 (148F, ruling 17): the signal says HOW GOOD its evidence is — the arbiter's life-event branch offers automated, event-
    // agnostic help only on grounded evidence with a confirmed identity (never a name-only match), and names the canonical event so
    // the draft screen knows exactly which words may never appear.
    const identityConfirmed = grounded.some((r) => r.identity_match === "record_key" || r.identity_match === "verified_match")
    const lifeEvent = grounded.map((r) => canonicalLifeEventType(r.life_event ?? null)).find((x): x is LifeEventType => !!x) ?? null
    const signals: LifeChangeSignal[] = t ? [{ type: t.responderType, kind: t.kind, strength: combo.score, daysAgo: newest ? Math.max(0, Math.floor((a.now.getTime() - newest) / DAY_MS)) : 0, evidence: { grounded: true, identityConfirmed, lifeEvent, source: "movement_signals" } }] : []
    const blind = [
      ...ev.blind,
      ...(dom && combo.band !== "none" && grounded.length === 0 ? [`the ${dom.replace(/_/g, " ")} evidence is inferred only — research, not a life change`] : []),
      ...(!raised && reading.primary && grounded.length > 0 ? [`the reading is only "${reading.primary.stage.replace(/_/g, " ")}" — a single observation never raises intent (quiet monitoring / research)`] : []),
    ]
    // C37 / C38 (wave 150, 150JNAD): the moment over the same rows, the plays the menu leaves open, the holdout a decision stamped
    // (never re-drawn here). Calibration is not read per arbitration — the moment publishes no probability on this path.
    const facts = await loadMomentFacts(svc, a.brokerageId, a.contactId, ev.rows, since, a.now)
    const moment = buildMovingMoment(reading, ev.rows.map(observationOf), facts, { now: a.now })
    // RA03 LEARNING (wave 159, ZD2): this person's measured outcomes of earlier plays come first; an unreadable ledger is said, and
    // the choice is then labelled inferred.
    const measured = await readMeasuredPlayHistory(svc, a.brokerageId, a.contactId)
    if (!measured.ok) blind.push(`measured play outcomes unread (${measured.error}) — the play is inferred`)
    // QL (wave 159): THIS brokerage's bounded learned weights beside the person's own record (none on an unreadable / killed policy).
    const { loadExperimentPolicy, learnedWeightsFor } = await import("@/lib/kernel/experiments")
    const learned = learnedWeightsFor(await loadExperimentPolicy(svc, a.brokerageId), "readiness_play")
    if (learned.why) blind.push(`bounded learning: ${learned.why}`)
    const plays = readinessPlays(moment, menu, reading, { holdout: stampedHoldout(ev.rows), persona: facts.persona ?? null, measured: measured.ok ? measured.history : null, learned: learned.weights })
    if (moment.unread.length) blind.push(`moment: ${moment.unread.join("; ")}`)
    return { signals, helpers: signals.length > 0 ? allowed.helpers : [], explanation: combo.explanation, blindSpot: blind.length ? `movement: ${blind.join("; ")}` : null, opportunity: { reading, menu, moment, plays } }
  } catch (e) {
    return empty(`movement: ${(e as Error)?.message ?? String(e)}`)
  }
}

// ── WAVE 151 (lane 151E): EXISTING-CONTACT CHANGE DETECTION → THE ARBITER REASSESSES THE SAME CONTACT ────────────────────────
//
// THE ENTRY POINT lane 151D's plays (and any first-party door) use when an EXISTING Contact changes: a saved-home preference
// shift, a valuation / equity request, a search-criteria change, repeated engagement with education, a seller-appointment request,
// or a date / timeline the person told us. ONE existing path, no new record type: the change is ONE C9 record on the SAME contact
// (recordMovementSignal) → the movement manager's decision (evaluateMovementSubject — the moment, the window, the plays) → on
// offer_help the bus line online_intent_detected → the ONE life-change responder (lib/ai-isa/followup-arbiter.ts
// respondToLifeChangeSignal) → the ISA's governed engagement (arbitrateAndRecordExperience reads the moment + plays through
// movementSignalsForArbiter and chooses research / education / valuation facts / an authorized channel / a person / wait).
//   · NEVER a new Lead or a raw lead: the subject is `{ type: "contact" }` and nothing here writes leads / raw_scraped_leads.
//   · NEVER a provider bill: every door is a first-party fact (free_first_party); research is the manager's later, gated step.
//   · DEDUP is the record's idempotency key (one change observed twice is one record → `replayed`).
//   · A person's OWN WORDS (a stated date, a timeline) are `reported` by self with the verbatim quote — VERIFIED INTENT evidence.

export const EXISTING_CONTACT_CHANGE_KINDS = Object.freeze(["saved_home_shift", "saved_home_activity", "valuation_request", "criteria_change", "education_engagement", "seller_appointment_request", "stated_date", "stated_timeline"] as const)
export type ExistingContactChangeKind = (typeof EXISTING_CONTACT_CHANGE_KINDS)[number]

/** The documented doors — change kind → the C9 source that carries it and how it reaches the arbiter. Read by the proof; production
 *  reads it through reassessExistingContact below. */
export const EXISTING_CONTACT_CHANGE_DOORS: Readonly<Record<ExistingContactChangeKind, { sourceKey: string; relevance: MovementRelevance; side: MovementSide; what: string; via: string }>> = Object.freeze({
  saved_home_shift: { sourceKey: "fp_saved_homes", relevance: "property_event", side: "buyer", what: "the person changed what they save (a new area, price band or home type) in their own portal / site search", via: "recordMovementSignal → evaluateMovementSubject → online_intent_detected → respondToLifeChangeSignal → arbitrateAndRecordExperience" },
  saved_home_activity: { sourceKey: "fp_saved_homes", relevance: "property_event", side: "buyer", what: "the person saved several homes on the tenant's own surfaces inside the window with no stated baseline to shift from (or inside what they told us) — activity, a verified first-party fact the manager weighs lightly (lane 151D's second-window radar)", via: "the same path" },
  valuation_request: { sourceKey: "fp_valuation_request", relevance: "property_event", side: "seller", what: "the homeowner asked what their home is worth / for an equity look on the tenant's own tool", via: "the same path; the listing concierge's home_value_seller_intent handler stays the CMA half" },
  criteria_change: { sourceKey: "fp_criteria_revisions", relevance: "property_event", side: "buyer", what: "the buyer revised their stated search criteria again (repeated — one change is never a pattern)", via: "the same path" },
  education_engagement: { sourceKey: "fp_content_engagement", relevance: "property_event", side: "unknown", what: "repeated engagement with the tenant's own education on a home-decision topic (an inference — the tracking call is unauthenticated)", via: "the same path; education stays helpful_education unless other evidence agrees" },
  seller_appointment_request: { sourceKey: "fp_inbound_stated", relevance: "seeking_agent", side: "seller", what: "the person asked for a seller / listing appointment on our surfaces (their own request — reported by self)", via: "the same path; the appointment itself is the concierge's" },
  stated_date: { sourceKey: "fp_inbound_stated", relevance: "relocation", side: "unknown", what: "the person told us a date (a lease end, a planned list date, a closing, a relocation start) — recorded WITH the verbatim quote", via: "the same path; the forecaster places the window on the stated date (stated dates beat inferred ranges)" },
  stated_timeline: { sourceKey: "fp_inbound_stated", relevance: "relocation", side: "unknown", what: "the person told us a timeline bucket (1-3 / 3-6 / 6-12 months …) — recorded WITH the verbatim quote", via: "the same path; the forecaster reads it as THEIR timeline" },
})

export type ExistingContactChange =
  | { kind: "saved_home_shift"; referenceId: string; summary: string; at: string }
  | { kind: "saved_home_activity"; referenceIds: readonly string[]; summary: string; at: string }
  | { kind: "valuation_request"; referenceId: string; summary: string; at: string }
  | { kind: "criteria_change"; referenceIds: readonly string[]; fields: readonly string[]; at: string }
  | { kind: "education_engagement"; referenceIds: readonly string[]; topic: string; at: string }
  | { kind: "seller_appointment_request"; referenceId: string; summary: string; at: string; quote?: string | null
      /** "agent" (Dec 23 review C, P1-4): staff RELAYED it (a tour note) — filed as an inference from the agent's note, never as
       *  reported by the person themselves. Absent: the person's own request. */
      notedBy?: "agent" }
  | { kind: "stated_date"; deadline: { kind: KnownDeadlineKind; at: string }; quote: string; referenceId: string; at: string; side?: MovementSide }
  | { kind: "stated_timeline"; bucket: string; quote: string; referenceId: string; at: string; side?: MovementSide }

export interface ExistingContactReassessment {
  status: "reassessed" | "recorded_no_decision" | "replayed" | "refused"
  reason: string
  recordId: string | null
  /** The movement manager's decision over the contact's WHOLE evidence set (null when nothing was decided). */
  evaluation: MovementEvaluation | null
  /** Invariants the door keeps, said on every answer. */
  sameContact: true
  newLeadCreated: false
  providerCalls: 0
}

/** PURE. A change → the ONE C9 input that carries it (every refusal of the record-time rules still applies in recordMovementSignal). */
function movementInputForContactChange(brokerageId: string, contactId: string, change: ExistingContactChange, capturedBy: "staff" | "automation" | "person"): MovementSignalInput | { refused: string } {
  const door = EXISTING_CONTACT_CHANGE_DOORS[change.kind]
  const base = { brokerageId, subject: { type: "contact" as const, id: contactId }, sourceKey: door.sourceKey, identity: "record_key" as const, capturedBy, observedAt: change.at }
  switch (change.kind) {
    case "saved_home_shift":
      return { ...base, eventRelevance: door.relevance, intents: ["home_purchase"], side: "buyer", evidence: { confidence: "verified", reference: { kind: "first_party_row", id: `saved_properties:${change.referenceId}`, retrievedAt: change.at }, summary: change.summary } }
    case "saved_home_activity": {
      if (change.referenceIds.length < 2) return { refused: "one saved home is interest, not activity (needs 2 or more)" }
      return { ...base, eventRelevance: door.relevance, intents: ["home_purchase"], side: "buyer", evidence: { confidence: "verified", reference: { kind: "first_party_row", id: `saved_properties:${[...change.referenceIds].sort().join("+")}`, retrievedAt: change.at }, summary: change.summary } }
    }
    case "valuation_request":
      return { ...base, eventRelevance: door.relevance, intents: ["home_sale", "refinance"], side: "seller", evidence: { confidence: "verified", reference: { kind: "first_party_row", id: `valuation_requests:${change.referenceId}`, retrievedAt: change.at }, summary: change.summary } }
    case "criteria_change": {
      if (change.referenceIds.length < CRITERIA_REPEAT_MIN) return { refused: `${change.referenceIds.length} stated change(s) — one change is never a pattern (needs ${CRITERIA_REPEAT_MIN})` }
      return { ...base, eventRelevance: door.relevance, intents: ["home_purchase"], side: "buyer", evidence: { confidence: "verified", reference: { kind: "first_party_row", id: `buyer_criteria_changes:${movementDigest([...change.referenceIds].sort().join(","))}`, retrievedAt: change.at }, summary: `revised their home search ${change.referenceIds.length} times (${[...change.fields].sort().join(", ") || "criteria"})` } }
    }
    case "education_engagement": {
      if (change.referenceIds.length < 2) return { refused: "one read is interest, not repeated engagement (needs 2 or more)" }
      const kinds = opportunityKindsForTopic(change.topic)
      if (kinds.length === 0) return { refused: "the education is not about a home decision" }
      return { ...base, eventRelevance: kinds.length === 1 && kinds[0] === "move" ? "relocation" : "property_event", intents: [...new Set(kinds.map((k) => OPPORTUNITY_INTENT[k]))], evidence: { confidence: "inferred", basis: change.referenceIds.map((id) => `blog_post_views:${id}`), method: "repeated reads of the tenant's own education on a home-decision topic (the topic is the content's, never the person's)", summary: `engaged ${change.referenceIds.length} times with education on ${kinds.join(" / ")}`, fields: kinds.map(opportunityTag) } }
    }
    case "seller_appointment_request":
      // An agent's note of what the person said is not the person's statement: lower evidence (inferred — below "reported", so it
      // is never read as a stated, verified intent downstream), its basis the note's own reference, and no "self" anywhere.
      if (change.notedBy === "agent") return { ...base, eventRelevance: door.relevance, intents: ["home_sale"], side: "seller", evidence: { confidence: "inferred", basis: [`agent_note:${change.referenceId}`], method: "the agent's own note of what the person said (relayed by staff, not the person's words)", summary: change.summary } }
      return { ...base, eventRelevance: door.relevance, intents: ["home_sale"], side: "seller", evidence: { confidence: "reported", reportedBy: "self", reference: { kind: "person_message", id: change.referenceId, retrievedAt: change.at, quote: change.quote ?? null }, summary: change.summary } }
    case "stated_date": {
      if (!change.quote || change.quote.trim().length < 5) return { refused: "a stated date needs the person's own words (the quote) — never a date without its source" }
      const rel: MovementRelevance = change.deadline.kind === "planned_list_date" || change.deadline.kind === "closing_date" ? "property_event" : "relocation"
      const side: MovementSide = change.side ?? (change.deadline.kind === "planned_list_date" ? "seller" : change.deadline.kind === "closing_date" ? "buyer" : "unknown")
      return { ...base, eventRelevance: rel, side, intents: side === "seller" ? ["home_sale"] : side === "buyer" ? ["home_purchase"] : ["moving"], knownDeadline: change.deadline, evidence: { confidence: "reported", reportedBy: "self", reference: { kind: "person_message", id: change.referenceId, retrievedAt: change.at, quote: change.quote.trim().slice(0, 200) }, summary: `told us a ${change.deadline.kind.replace(/_/g, " ")}: "${change.quote.trim().slice(0, 120)}"` } }
    }
    case "stated_timeline": {
      if (!change.quote || change.quote.trim().length < 5) return { refused: "a stated timeline needs the person's own words (the quote)" }
      if (statedTimelineWindow(change.bucket) === null) return { refused: `"${change.bucket}" is not a timeline bucket (contacts.timeline vocabulary / 1-3 / 3-6 / 6-12)` }
      const side: MovementSide = change.side ?? "unknown"
      return { ...base, eventRelevance: door.relevance, side, intents: side === "seller" ? ["home_sale"] : side === "buyer" ? ["home_purchase"] : ["moving"], statedTimeline: change.bucket, evidence: { confidence: "reported", reportedBy: "self", reference: { kind: "person_message", id: change.referenceId, retrievedAt: change.at, quote: change.quote.trim().slice(0, 200) }, summary: `told us their timeline (${change.bucket.replace(/_/g, " ")}): "${change.quote.trim().slice(0, 120)}"` } }
    }
  }
}

/**
 * THE DOOR: an existing Contact changed → the arbiter reassesses need and timing on the SAME contact. Tenant-pinned through
 * recordMovementSignal (a contact outside the tenant refuses at the decision), ledgered once per observation, never a Lead, never
 * a provider call. Never throws.
 */
export async function reassessExistingContact(
  svc: Svc,
  a: { brokerageId: string; contactId: string; change: ExistingContactChange; capturedBy?: "staff" | "automation" | "person" },
  deps: MovementDeps = {},
): Promise<ExistingContactReassessment> {
  const invariants = { sameContact: true as const, newLeadCreated: false as const, providerCalls: 0 as const }
  if (!a.brokerageId || !a.contactId) return { status: "refused", reason: "no verified tenant or contact", recordId: null, evaluation: null, ...invariants }
  if (!(EXISTING_CONTACT_CHANGE_KINDS as readonly string[]).includes(a.change?.kind)) return { status: "refused", reason: `"${String((a.change as { kind?: unknown })?.kind)}" is not an existing-contact change kind`, recordId: null, evaluation: null, ...invariants }
  const input = movementInputForContactChange(a.brokerageId, a.contactId, a.change, a.capturedBy ?? "automation")
  if ("refused" in input) return { status: "refused", reason: input.refused, recordId: null, evaluation: null, ...invariants }
  const r = await recordMovementSignal(svc, input, deps)
  if (r.status === "refused") return { status: "refused", reason: r.reason, recordId: null, evaluation: null, ...invariants }
  if (r.status === "replayed") return { status: "replayed", reason: "this change was already observed — one observation, one record", recordId: r.id, evaluation: null, ...invariants }
  const ev = r.evaluation
  if (!ev) return { status: "recorded_no_decision", reason: "recorded; the subject was not re-decided on this path", recordId: r.id, evaluation: null, ...invariants }
  return { status: ev.status === "decided" || ev.status === "replayed" ? "reassessed" : "recorded_no_decision", reason: ev.reason, recordId: r.id, evaluation: ev, ...invariants }
}

// ── who sees what (requirement 10) ───────────────────────────────────────────────────────────────────────────────────────────

/** Raw movement signals are a LEAD-DESK read: the ONE roster (lib/auth/lead-visibility.ts) — m892's RLS mirrors it with
 *  public.is_lead_visible_role(). Agents read only agentFacingMovementSummary's words (an intimate event is never named to them). */
export const MOVEMENT_RAW_SIGNAL_VIEWERS: ReadonlySet<string> = LEAD_DESK_USER_TYPES

/** One movement record as the lead desk reads it (the human disposition door — app/actions/movement-signals.ts). */
export interface LeadDeskMovementRecord {
  id: string; subject: { type: string; id: string | null; ref: string | null }; sourceKey: string; relevance: MovementRelevance; confidence: EpistemicClass
  identity: IdentityMatch; observedAt: string; outcome: MovementOutcome | null; nextAction: MovementNextAction | null; evidence: string; protectedProxy: boolean
  /** C20 (wave 148, 148F, m919): the life-event chronology — null on a non-life row. `supersedes` is the earlier record's id. */
  lifeEvent: LifeEventType | null; eventAt: string | null; sequence: number | null; supersedes: string | null
}

/**
 * WAVE 147 (lane 147Z — lane 147I U1, lane 147B "Still open" 4): the LEAD DESK's read of this tenant's movement records, newest
 * first — the evidence label says HOW we know (verified / reported / inferred), never more. The CALLER proves the seat is on
 * MOVEMENT_RAW_SIGNAL_VIEWERS and passes the SESSION tenant (§4); this reader pins every row to it. A refused read is said.
 */
export async function listMovementRecordsForLeadDesk(svc: Svc, a: { brokerageId: string; limit?: number; openOnly?: boolean }): Promise<{ records: LeadDeskMovementRecord[]; error: string | null }> {
  if (!a.brokerageId) return { records: [], error: "no tenant" }
  let q = svc.from("movement_signals")
    .select("id, subject_type, contact_id, lead_id, raw_lead_id, property_address_key, territory_key, source_key, confidence, identity_match, event_relevance, evidence, observed_at, outcome, next_action, protected_proxy, life_event, event_at, sequence, supersedes")
    .eq("brokerage_id", a.brokerageId)
  if (a.openOnly) q = q.is("outcome", null)
  const { data, error } = await q.order("observed_at", { ascending: false }).limit(Math.min(Math.max(a.limit ?? 50, 1), 200))
  if (error) return { records: [], error: `movement records unreadable: ${error.message}` }
  const records = ((data ?? []) as Array<Record<string, any>>).map((r) => ({
    id: String(r.id),
    subject: { type: String(r.subject_type), id: r.contact_id ?? r.lead_id ?? r.raw_lead_id ?? null, ref: r.property_address_key ?? r.territory_key ?? null },
    sourceKey: String(r.source_key), relevance: r.event_relevance as MovementRelevance, confidence: r.confidence as EpistemicClass, identity: r.identity_match as IdentityMatch,
    observedAt: String(r.observed_at), outcome: (r.outcome ?? null) as MovementOutcome | null, nextAction: (r.next_action ?? null) as MovementNextAction | null,
    evidence: r.evidence ? `${(r.evidence as MovementEvidence).summary ?? ""} — ${movementEvidenceLabel(r.evidence as MovementEvidence)}` : "no evidence recorded",
    protectedProxy: r.protected_proxy === true,
    lifeEvent: canonicalLifeEventType(r.life_event ?? null), eventAt: typeof r.event_at === "string" ? r.event_at : null,
    sequence: typeof r.sequence === "number" ? r.sequence : null, supersedes: typeof r.supersedes === "string" ? r.supersedes : null,
  }))
  return { records, error: null }
}

/**
 * The PUBLISHED freshness of each no-push source (owner ruling 3: "its freshness published"; m893 names the lead desk as the
 * reader of movement_source_polls — the watcher, lib/intent/movement-source-watcher.ts, is its only writer). Read-only. A source
 * that never succeeded promises NO freshness (null), never a number it cannot keep.
 */
export async function movementSourceFreshness(svc: Svc, brokerageId: string): Promise<{ sources: Array<{ sourceKey: string; lastPolledAt: string | null; lastSuccessAt: string | null; lastError: string | null; promisedFreshnessMinutes: number | null }>; error: string | null }> {
  if (!brokerageId) return { sources: [], error: "no tenant" }
  const { data, error } = await svc.from("movement_source_polls").select("source_key, last_polled_at, last_success_at, last_error, promised_freshness_minutes").eq("brokerage_id", brokerageId).order("source_key", { ascending: true }).limit(100)
  if (error) return { sources: [], error: `source freshness unreadable: ${error.message}` }
  return {
    sources: ((data ?? []) as Array<Record<string, any>>).map((r) => ({
      sourceKey: String(r.source_key), lastPolledAt: r.last_polled_at ?? null, lastSuccessAt: r.last_success_at ?? null, lastError: r.last_error ?? null,
      promisedFreshnessMinutes: r.last_success_at && typeof r.promised_freshness_minutes === "number" ? r.promised_freshness_minutes : null,
    })),
    error: null,
  }
}

/** PURE. The words an agent (or any non-lead-desk reader) sees. An intimate event is never named outside the lead desk. */
function agentFacingMovementSummary(r: { eventRelevance: MovementRelevance; evidence: MovementEvidence; confidence: EpistemicClass }): string {
  if (INTIMATE_RELEVANCE.has(r.eventRelevance)) return "A sensitive, publicly recorded life event was noted for this person. Talk with your broker before reaching out, and never mention it — offer something genuinely useful instead."
  if (r.eventRelevance === "life_stage") return "A life change may be under way for this person (their own disclosure or a public profile). Reach out personally about something useful — never about the change itself."
  const what = r.eventRelevance.replace(/_/g, " ")
  return `Early ${what} signs: ${r.evidence.summary}. ${movementEvidenceLabel(r.evidence)}.`
}

// ═══ WAVE 158 (lane 158B — decision W158-03) — PERMITS, PCS BULLETINS AND PUBLIC STATEMENTS AS TYPED EVIDENCE ════════════════════
// Owner ruling, verbatim: "permits and pcs bulletins should be a persons signals." Executed as THREE typed kinds of evidence:
//   market_or_topic_signal — no person; feeds the topic pool (campaign_orchestrator, through THE one topic intake);
//   property_signal        — address / parcel evidence with provenance, on the property record (data_steward);
//   person_signal          — ONLY (a) a property signal linked to a person the tenant already lawfully holds, by a stated match
//                            method at or above a justified threshold (lib/external/permit-signals.ts PERSON_PROPERTY_LINK_*), or
//                            (b) a first-person statement with exact attribution, source and timestamp.
// A permit person signal means "renovated — send the property-prep guide", never "you are moving". A PCS person signal comes only
// from the person's OWN disclosure — never from a base bulletin, a job, a rank or household demographics; private orders are never
// sought, stored or inferred. "Unknown" is a valid answer and carries its reason. This module CLASSIFIES and REFERS: every behavior
// below is a typed referral to the manager that owns the send (`sends: false` on every referral) — nothing here sends.
// The scope is not a second vocabulary: it is DERIVED from the C9 subject (territory → topic, property → property, a person → person).

export const SIGNAL_SCOPES = Object.freeze(["market_or_topic_signal", "property_signal", "person_signal"] as const)
export type SignalScope = (typeof SIGNAL_SCOPES)[number]

/** PURE. The scope a C9 subject IS (the subject type already carries it — CLAUDE.md §6, one vocabulary).
 * @proofSeam scripts/wave158-b-guard.ts calls signalScopeOfSubject directly on fixture inputs; production caller in this file: movementRowFor, signalEnvelopeFor. */
export function signalScopeOfSubject(t: MovementSubject["type"]): SignalScope {
  return t === "territory" ? "market_or_topic_signal" : t === "property" ? "property_signal" : "person_signal"
}

export type MarketingConsent = "granted" | "not_granted" | "unknown" | "not_applicable"
export type GeoAccuracy = "unit" | "street_address" | "street" | "zip" | "city_or_area" | "unknown"
export type FalseMatchRisk = "low" | "medium" | "high" | "not_applicable"

/** The corrective controls every signal carries, and what each does (withdrawEvidenceDerivedSignals below). */
export const SIGNAL_CORRECTIVE_CONTROLS = Object.freeze(["dispute", "correct", "revoke_source"] as const)
export type SignalCorrectiveControl = (typeof SIGNAL_CORRECTIVE_CONTROLS)[number]

/** How long each kind of evidence stays current (days). A statement's 90 is lib/acquisition-plays/contract.ts's own window. */
export const SIGNAL_FRESHNESS_DAYS = Object.freeze({ first_person_statement: 90, permit_record: 180, paper_record: 365, base_bulletin: 60, market_data: 45 } as const)

/** THE TYPED RECORD every signal carries (stored in movement_signals.data_rights.envelope; returned by the classifier). */
export interface SignalEnvelope {
  signal_scope: SignalScope
  identity_confidence: { match: IdentityMatch; method: string; confidence: number | null; threshold: number | null }
  capture_method: { by: "automation" | "staff" | "person"; channel: string }
  permitted_use: string
  marketing_consent: MarketingConsent
  geographic_accuracy: GeoAccuracy
  observed_at: string
  fresh_until: string
  false_match_risk: FalseMatchRisk
  provenance: { source_key: string; reference: string | null; url: string | null; quote: string | null; retrieved_at: string | null; rights: string }
  corrective_controls: readonly SignalCorrectiveControl[]
  corrective_effect: string
}

const CORRECTIVE_EFFECT = "dispute / correct / revoke the source → every person signal derived from it is withdrawn (outcome false_positive, or opted_out for a revoked source), its person attachment is removed, and any pending touch it caused is cancelled"

const isoPlusDays = (iso: string, days: number): string => new Date((Date.parse(iso) || 0) + days * DAY_MS).toISOString()

/** PURE. The envelope of a built C9 record (movementRowFor stamps it). Consent is never asserted here — a person record says
 *  only what the outreach posture requires; the send path's own consent gate decides. */
function signalEnvelopeFor(r: MovementSignalRecord): SignalEnvelope {
  const scope = signalScopeOfSubject(r.subject.type)
  const ref = r.evidence.confidence === "verified" || r.evidence.confidence === "reported" ? r.evidence.reference : (r.provenanceReference ?? null)
  const statement = r.sourceKind === "public_post" || (r.evidence.confidence === "reported" && r.evidence.reportedBy === "self")
  const freshDays = statement ? SIGNAL_FRESHNESS_DAYS.first_person_statement : r.sourceKind === "property_public_record" ? SIGNAL_FRESHNESS_DAYS.permit_record : SIGNAL_FRESHNESS_DAYS.market_data
  return {
    signal_scope: scope,
    identity_confidence: { match: r.identity, method: r.identity === "record_key" ? "the person's own action on our surfaces" : r.identity === "verified_match" ? "a stated link at or above its threshold" : r.identity === "name_only" ? "name only — never automated outreach" : "no person link", confidence: null, threshold: null },
    capture_method: { by: r.capturedBy, channel: r.sourceKey },
    permitted_use: scope === "person_signal" ? (r.outreach === "none" ? "research only — no outreach" : `outreach ${r.outreach.replace(/_/g, " ")}`) : scope === "property_signal" ? "the property record only — never a person" : "topic pool only — never a person",
    marketing_consent: scope === "person_signal" ? (r.outreach === "consent_gated" ? "unknown" : r.outreach === "none" ? "not_applicable" : "unknown") : "not_applicable",
    geographic_accuracy: r.subject.type === "property" ? "street_address" : r.subject.type === "territory" ? (r.subject.territoryKey.startsWith("zip:") ? "zip" : "city_or_area") : r.propertyAddress ? "street_address" : "unknown",
    observed_at: r.observedAt,
    fresh_until: isoPlusDays(r.observedAt, freshDays),
    false_match_risk: scope !== "person_signal" ? "not_applicable" : r.identity === "record_key" || r.identity === "verified_match" ? "low" : r.identity === "name_only" ? "high" : "high",
    provenance: { source_key: r.sourceKey, reference: ref ? `${ref.kind}:${ref.id}` : null, url: ref?.url ?? null, quote: ref && "quote" in ref ? (ref.quote ?? null) : null, retrieved_at: ref?.retrievedAt ?? null, rights: r.dataRights.collection },
    corrective_controls: SIGNAL_CORRECTIVE_CONTROLS,
    corrective_effect: CORRECTIVE_EFFECT,
  }
}

// ── THE ONE CLASSIFIER and THE ONE PROMOTION RULE ───────────────────────────────────────────────────────────────────────────

export type EvidenceSourceKind = "permit_record" | "paper_record" | "base_bulletin" | "market_data" | "public_post" | "portal_message" | "form_submission" | "inbound_message" | "group_post"

export interface EvidenceObservation {
  brokerageId: string
  sourceKind: EvidenceSourceKind
  /** The registry row the evidence came through (provenance), when there is one. */
  sourceKey?: string | null
  /** The record id / message id / URL — what a dispute or a revocation names. */
  reference: string
  sourceUrl?: string | null
  /** login_gated / closed_group content is REFUSED (owner ruling: closed groups are never a source, in code). */
  sourceAccess: "public" | "first_party" | "login_gated" | "closed_group"
  rights: "public_record" | "licensed" | "public_read" | "first_party" | "unknown"
  text?: string | null
  observedAt: string
  publishedAt?: string | null
  address?: string | null
  addressKey?: string | null
  territoryKey?: string | null
  area?: string | null
  geo?: GeoAccuracy
  /** A link to a person the tenant ALREADY holds (permit: personPropertyLinkFor; first-party channel: the person's own record). */
  personLink?: { subject: { type: "contact" | "lead"; id: string }; method: string; confidence: number; threshold: number } | null
  author?: { handle?: string | null; displayName?: string | null } | null
  marketingConsent: MarketingConsent
  sourceRevoked?: boolean
  /** Any audience selection riding the observation — run through THE protected-class classifier (never weakened here). */
  audience?: unknown
  capturedBy: "automation" | "staff" | "person"
  /** Micro-neighbourhood permit trend (market_data): counts in two equal windows, and the window length. */
  trend?: { count: number; priorCount: number; windowDays: number; datasetKey: string } | null
}

export type EvidenceDisposition = "topic_pool" | "property_record" | "person_existing" | "promotion_path" | "raw_data_hold" | "refused" | "unknown"
export type EvidenceBehaviour = "property_prep_guide" | "relocation_explainer" | "permit_trend_topic" | "qualified_person_review"

/** A typed referral to the manager that OWNS the send. Never a send. */
export interface EvidenceReferral {
  behaviour: EvidenceBehaviour
  manager: "listing_concierge" | "ai_isa" | "campaign_orchestrator"
  via: "cross_manager_referral" | "topic_intake" | "promotion_path"
  /** The MANAGER_COLLABORATIONS domain a cross_manager_referral rides (lib/kernel/manager-registry.ts). */
  collabDomain: string | null
  framing: string
  consentRequired: boolean
  sends: false
}

export interface EvidenceClassification {
  scope: SignalScope | null
  disposition: EvidenceDisposition
  reasonCode: string
  reason: string
  envelope: SignalEnvelope | null
  referral: EvidenceReferral | null
  statement: PublicStatement | null
}

/** A micro-neighbourhood trend is a topic only with at least this many permits in the window AND more than the prior window. */
export const PERMIT_TREND_MIN_COUNT = 5

const PCS_TOPIC_RE = /\b(pcs\w*|permanent change of station|military (?:move|relocation)|base housing|on[- ]base|off[- ]base|bah\b|duty station)\b/i

/**
 * PURE. ONE classifier for every piece of evidence this lane sees. The ORDER is the rule: a refusal first (closed group, protected
 * audience, revoked source), then unknown (rights / time unreadable), then the scope. An unverified candidate stays RawData; property
 * and topic evidence stay in their own lanes; only a qualified first-person housing opportunity enters the promotion path
 * (RawData → Raw Lead → dedup / enrich → AI ISA → Contact — lib/acquisition-plays/public-request.ts runPublicRequestPlay).
 */
export function classifyEvidenceSignal(obs: EvidenceObservation, now: Date): EvidenceClassification {
  const out = (scope: SignalScope | null, disposition: EvidenceDisposition, reasonCode: string, reason: string, referral: EvidenceReferral | null = null, statement: PublicStatement | null = null, link: EvidenceObservation["personLink"] = null): EvidenceClassification => ({
    scope, disposition, reasonCode, reason, referral, statement,
    envelope: scope ? envelopeOfObservation(obs, scope, disposition === "person_existing" || disposition === "promotion_path" ? link : null, statement, referral) : null,
  })
  if (!obs || !obs.brokerageId) return out(null, "refused", "missing_tenant", "no verified tenant (the tenant comes from the session)")
  if (obs.sourceAccess === "closed_group" || obs.sourceAccess === "login_gated") return out(null, "refused", "closed_or_login_gated_group", "a closed or login-gated group (a Facebook group, Nextdoor) is never a source — not as a person, not as a topic, not by automation")
  const hits = obs.audience === undefined || obs.audience === null ? [] : protectedClassSegmentationIn(obs.audience)
  if (hits.length > 0) return out(null, "refused", "protected_class_audience", `the audience selects people by a protected class or its proxy (${hits.join(", ")}) — refused, never weakened`)
  if (obs.sourceRevoked) return out(null, "refused", "source_revoked", "the source was revoked — nothing derived from it is classified or kept")
  if (obs.rights === "unknown") return out(null, "unknown", "rights_unknown", "the source's usage rights are not recorded — unknown is the answer until they are")
  const observed = Date.parse(obs.observedAt)
  if (!Number.isFinite(observed) || observed > now.getTime() + DAY_MS) return out(null, "unknown", "bad_observed_at", "the observation time is unreadable or in the future")
  const dated = Date.parse(obs.publishedAt ?? "") || observed
  const ageDays = (now.getTime() - dated) / DAY_MS

  if (obs.sourceKind === "permit_record" || obs.sourceKind === "paper_record") {
    if (!obs.addressKey) return out(null, "unknown", "no_address_no_identity", "a record with no readable address and no identity is about nobody we can name — unknown, with this reason")
    const window = obs.sourceKind === "paper_record" ? SIGNAL_FRESHNESS_DAYS.paper_record : SIGNAL_FRESHNESS_DAYS.permit_record
    const l = obs.personLink
    if (!l) return out("property_signal", "property_record", "no_person_link", "an address fact with no person the tenant holds — the property record only")
    if (!(l.confidence >= l.threshold)) return out("property_signal", "property_record", "link_below_threshold", `the person link (${l.method}, ${l.confidence}) is below its threshold ${l.threshold} — a false-match risk; the property record only`)
    if (ageDays > window) return out("property_signal", "property_record", "stale_for_person", `the record is ${Math.round(ageDays)} days old (person window ${window}) — the property record keeps it; no person signal`)
    if (obs.marketingConsent !== "granted") return out("person_signal", "person_existing", "person_signal_no_consent", "a person signal on a record the tenant holds — stored for the person, and NO touch: marketing consent is not granted", null, null, l)
    const referral: EvidenceReferral = {
      behaviour: "property_prep_guide", manager: l.subject.type === "contact" ? "listing_concierge" : "ai_isa", via: "cross_manager_referral", collabDomain: "seller_signal_education_routing",
      framing: "Recent work was permitted at the home — offer the property-prep guide (protect the value of the renovation). Never say or imply that they are moving or selling.", consentRequired: true, sends: false,
    }
    return out("person_signal", "person_existing", "renovated_property_prep", "a permit linked to a person the tenant holds at or above the threshold, with marketing consent — the property-prep guide is referred to the manager that owns the send", referral, null, l)
  }

  if (obs.sourceKind === "base_bulletin") {
    if (ageDays > SIGNAL_FRESHNESS_DAYS.base_bulletin) return out(null, "unknown", "stale_bulletin", `the bulletin is ${Math.round(ageDays)} days old (window ${SIGNAL_FRESHNESS_DAYS.base_bulletin}) — not a current topic`)
    const referral: EvidenceReferral = { behaviour: "relocation_explainer", manager: "campaign_orchestrator", via: "topic_intake", collabDomain: null, framing: "A public bulletin about relocation season — a local relocation explainer for anyone moving here (neighbourhoods, commute, timeline). It names no one and selects no audience.", consentRequired: false, sends: false }
    return out("market_or_topic_signal", "topic_pool", obs.personLink ? "bulletin_never_a_person" : "public_bulletin_topic", obs.personLink ? "a base bulletin never names a person's move — the offered person link is ignored; topic pool only" : "a public bulletin is a topic — never a person", referral)
  }

  if (obs.sourceKind === "market_data") {
    const t = obs.trend
    if (!t || !(t.count >= PERMIT_TREND_MIN_COUNT) || !(t.count > t.priorCount)) return out("market_or_topic_signal", "unknown", "no_measured_trend", `no measured rise (${t ? `${t.count} vs ${t.priorCount}` : "no counts"}; minimum ${PERMIT_TREND_MIN_COUNT}) — never a trend claim without a figure`)
    if (ageDays > SIGNAL_FRESHNESS_DAYS.market_data) return out("market_or_topic_signal", "unknown", "stale_trend", "the trend window ended too long ago to be current")
    const referral: EvidenceReferral = { behaviour: "permit_trend_topic", manager: "campaign_orchestrator", via: "topic_intake", collabDomain: null, framing: "A measured micro-neighbourhood permit trend — a newsletter topic and a local-market video topic. Counts only; no address, no owner.", consentRequired: false, sends: false }
    return out("market_or_topic_signal", "topic_pool", "permit_trend_topic", `${t.count} permits in ${t.windowDays} days against ${t.priorCount} before — a measured local topic`, referral)
  }

  // ── statements: public posts, the person's own portal / form / inbound words, and a PUBLIC group post ──
  const text = String(obs.text ?? "").trim()
  if (text.length < 5) return out(null, "unknown", "no_text", "no statement text to read")
  const st = readPublicStatement(text)
  if (st.minorAuthor) return out(null, "refused", "minor_author", "the author says they are under 18 — never a person signal, never an outreach target", null, st)
  const pcsTopic = PCS_TOPIC_RE.test(text)
  const qualified = st.firstPerson && st.statesHousingNeed && !st.thirdParty && !st.institutionalVoice
  if (!qualified) {
    if (st.institutionalVoice || (pcsTopic && st.isQuestion)) {
      const referral: EvidenceReferral = { behaviour: "relocation_explainer", manager: "campaign_orchestrator", via: "topic_intake", collabDomain: null, framing: "A public relocation question — answer it for everyone with a local relocation explainer. The asker is not a lead; no one is contacted.", consentRequired: false, sends: false }
      return out("market_or_topic_signal", "topic_pool", st.institutionalVoice ? "institutional_statement_topic" : "public_relocation_question", st.institutionalVoice ? "an institution's statement (its 'we' is an office's) — a topic, never a person" : "a public relocation question that states no first-person housing need — a topic", referral, st)
    }
    return out(null, "raw_data_hold", "not_a_first_person_opportunity", "not a first-person housing opportunity (no own need in the author's own words) — an unverified candidate stays RawData", null, st)
  }
  // Exact attribution: the verbatim quote, a source and a timestamp — and an identity the statement itself carries.
  const quote = st.quote && text.replace(/\s+/g, " ").includes(st.quote) ? st.quote : null
  const firstParty = obs.sourceKind === "portal_message" || obs.sourceKind === "form_submission" || obs.sourceKind === "inbound_message"
  const attributed = !!quote && !!obs.reference && Number.isFinite(dated) && (firstParty ? !!obs.personLink : !!(obs.author?.handle && obs.sourceUrl && obs.publishedAt))
  if (!attributed) return out(null, "raw_data_hold", "attribution_incomplete", "a first-person statement without exact attribution (verbatim quote, source, timestamp and the author's own identity) stays RawData", null, st)
  if (ageDays > SIGNAL_FRESHNESS_DAYS.first_person_statement) return out(null, "raw_data_hold", "stale_statement", `the statement is ${Math.round(ageDays)} days old (window ${SIGNAL_FRESHNESS_DAYS.first_person_statement}) — RawData, never a current person signal`, null, st)
  if (obs.personLink) {
    const referral: EvidenceReferral = { behaviour: "qualified_person_review", manager: "ai_isa", via: "cross_manager_referral", collabDomain: "public_records_seller_signals", framing: `They said it themselves: "${quote}" — the AI ISA decides whether and how to help, under consent.`, consentRequired: true, sends: false }
    return out("person_signal", "person_existing", "first_person_existing", "a first-person statement by a person the tenant already holds — the AI ISA owns what follows", referral, st, obs.personLink)
  }
  const referral: EvidenceReferral = { behaviour: "qualified_person_review", manager: "ai_isa", via: "promotion_path", collabDomain: null, framing: `A qualified first-person housing opportunity in their own words ("${quote}") — RawData → Raw Lead → dedup / enrich → AI ISA → Contact.`, consentRequired: true, sends: false }
  return out("person_signal", "promotion_path", "first_person_qualified", "a qualified first-person housing opportunity with exact attribution — enters the existing promotion path (never straight to a contact)", referral, st)
}

/** PURE. The envelope of an observation the classifier placed. */
function envelopeOfObservation(obs: EvidenceObservation, scope: SignalScope, link: EvidenceObservation["personLink"], st: PublicStatement | null, referral: EvidenceReferral | null): SignalEnvelope {
  const kindWindow = obs.sourceKind === "permit_record" ? SIGNAL_FRESHNESS_DAYS.permit_record : obs.sourceKind === "paper_record" ? SIGNAL_FRESHNESS_DAYS.paper_record
    : obs.sourceKind === "base_bulletin" ? SIGNAL_FRESHNESS_DAYS.base_bulletin : obs.sourceKind === "market_data" ? SIGNAL_FRESHNESS_DAYS.market_data : SIGNAL_FRESHNESS_DAYS.first_person_statement
  const at = new Date(Date.parse(obs.publishedAt ?? "") || Date.parse(obs.observedAt)).toISOString()
  const person = scope === "person_signal"
  return {
    signal_scope: scope,
    identity_confidence: link ? { match: "verified_match", method: link.method, confidence: link.confidence, threshold: link.threshold } : person && st ? { match: "record_key", method: "the author's own statement", confidence: null, threshold: null } : { match: "none", method: "no person", confidence: null, threshold: null },
    capture_method: { by: obs.capturedBy, channel: obs.sourceKind },
    permitted_use: referral ? `${referral.behaviour.replace(/_/g, " ")} via ${referral.manager} (${referral.via.replace(/_/g, " ")}) — a referral, never a send` : person ? "the person's record only — no touch" : scope === "property_signal" ? "the property record only — never a person" : "topic pool only — never a person",
    marketing_consent: person ? obs.marketingConsent : "not_applicable",
    geographic_accuracy: obs.geo ?? (obs.addressKey ? "street_address" : obs.territoryKey?.startsWith("zip:") ? "zip" : obs.territoryKey || obs.area ? "city_or_area" : "unknown"),
    observed_at: at,
    fresh_until: isoPlusDays(at, kindWindow),
    false_match_risk: !person ? "not_applicable" : link ? (link.confidence >= link.threshold ? "low" : "high") : "low",
    provenance: { source_key: obs.sourceKey ?? obs.sourceKind, reference: obs.reference, url: obs.sourceUrl ?? null, quote: st?.quote ?? null, retrieved_at: new Date(Date.parse(obs.observedAt)).toISOString(), rights: obs.rights },
    corrective_controls: SIGNAL_CORRECTIVE_CONTROLS,
    corrective_effect: CORRECTIVE_EFFECT,
  }
}

/** PURE. The TopicIdea a topic referral files (THE one topic intake — lib/content-intel/topic-intake.ts intakeTopicIdeas). */
function evidenceTopicIdea(obs: EvidenceObservation, c: EvidenceClassification, opts: { sourceId?: string | null } = {}): TopicIdea | null {
  if (!c.referral || c.referral.via !== "topic_intake") return null
  const area = obs.area ?? (obs.territoryKey ? obs.territoryKey.replace(/^[a-z]+:/, "") : "our area")
  const geo = obs.territoryKey?.startsWith("zip:") ? { zip: obs.territoryKey.slice(4), label: area } : { label: area }
  const base = { observedAt: obs.observedAt, publishedAt: obs.publishedAt ?? null, sourceUrl: obs.sourceUrl ?? null, geo, ...(opts.sourceId ? { sourceId: opts.sourceId } : {}) }
  if (c.referral.behaviour === "permit_trend_topic" && obs.trend) {
    return { ...base, sourceKind: "local_permit_trend", title: `Home renovation permits in ${area}: what the recent activity means for homeowners`, angle: "Counts of issued permits in two equal windows — no address, no owner.",
      categories: ["market_update", "home_improvement"], evidence: { kind: "measured", metric: "issued_permits", value: obs.trend.count, unit: `permits_per_${obs.trend.windowDays}_days`, note: `prior window ${obs.trend.priorCount} (${obs.trend.datasetKey})` },
      rights: obs.rights === "public_record" || obs.rights === "licensed" ? "public_citation" : obs.rights === "first_party" ? "first_party" : "public_read_reworded",
      brief: { formats: ["newsletter", "local_market_video"] }, dedupKey: `permit_trend:${obs.territoryKey ?? area}:${obs.trend.windowDays}:${obs.observedAt.slice(0, 10)}` }
  }
  return { ...base, sourceKind: "local_relocation_question", title: `Moving to ${area}: neighborhoods, commute and a realistic housing timeline`, angle: "A local relocation explainer for anyone arriving — written for everyone, naming no one.",
    categories: ["relocation", "neighborhood_guide"], evidence: { kind: "unknown", note: "a public question or bulletin — the topic, never its author" },
    rights: obs.rights === "first_party" ? "first_party" : "public_read_reworded", brief: { formats: ["newsletter", "local_market_video"] }, dedupKey: `relocation_explainer:${area.toLowerCase()}` }
}

export interface EvidenceReferralDeps {
  /** The canonical raise (lib/managers/cross-referral.ts raiseReferralDeduped) — injectable for a proof only. */
  raise?: typeof import("@/lib/managers/cross-referral").raiseReferralDeduped
  /** THE topic intake (lib/content-intel/topic-intake.ts intakeTopicIdeas), PASSED IN by the caller — never imported here: that
   *  module's graph (themes, system source) would ride every page that reaches this one (the app import budget is full). */
  intakeTopics?: typeof intakeTopicIdeas
  /** The tenant's topic source row for these ideas (absent → the intake resolves the tenant's system source). */
  topicSourceId?: string | null
  now?: Date
}

/**
 * A classification's referral, handed to the manager that owns the send — a cross_manager_referral on a DECLARED collaboration
 * edge, or one idea through THE topic intake. The promotion path is the existing public-request play's (returned, never re-built
 * here). Never sends; never throws.
 */
export async function referEvidenceSignal(svc: Svc, obs: EvidenceObservation, c: EvidenceClassification, deps: EvidenceReferralDeps = {}): Promise<{ status: "referred" | "topic_filed" | "promotion_path" | "nothing_to_refer" | "refused"; detail: string; signalId?: string | null }> {
  try {
    const r = c.referral
    if (!r) return { status: "nothing_to_refer", detail: `${c.disposition}: ${c.reasonCode}` }
    if (r.via === "promotion_path") return { status: "promotion_path", detail: "lib/acquisition-plays/public-request.ts runPublicRequestPlay owns the promotion (RawData → Raw Lead → dedup / enrich → AI ISA → Contact)" }
    if (r.via === "topic_intake") {
      const idea = evidenceTopicIdea(obs, c, { sourceId: deps.topicSourceId ?? null })
      if (!idea) return { status: "refused", detail: "no topic idea could be built" }
      const intake = deps.intakeTopics
      if (!intake) return { status: "refused", detail: "no topic intake was passed — the caller wires lib/content-intel/topic-intake.ts intakeTopicIdeas (fail closed: nothing filed)" }
      const res = await intake(svc, { brokerageId: obs.brokerageId, ideas: [idea], now: deps.now })
      if (res.refused) return { status: "refused", detail: res.refused }
      if (res.inserted + res.merged === 0) return { status: "refused", detail: res.excluded.map((x) => x.reason).join(", ") || res.errors.join("; ") || "not stored" }
      return { status: "topic_filed", detail: `${res.inserted} new, ${res.merged} merged`, signalId: res.rows[0]?.id ?? null }
    }
    const link = obs.personLink
    if (!link) return { status: "refused", detail: "a person referral without the person the tenant holds" }
    // THE CANONICAL RAISE (lib/managers/cross-referral.ts raiseReferralDeduped — the hook emitters' idiom): validated against the
    // declared collaboration, deduped over the bus ledger itself (the same evidence → the same manager → the same person, once per
    // renag window), published by raiseCrossManagerReferral → publishManagerSignal. REFERRAL_EMITTERS hook entries (integrator's):
    // markers collabDomain: "seller_signal_education_routing" / collabDomain: "public_records_seller_signals" in classifyEvidenceSignal.
    const raise = deps.raise ?? (await import("@/lib/managers/cross-referral")).raiseReferralDeduped
    const p = await raise({
      brokerageId: obs.brokerageId, fromManager: "data_steward", toManager: r.manager, collabDomain: r.collabDomain,
      ask: r.framing.slice(0, 400), entityType: link.subject.type, entityId: link.subject.id,
      payload: { behaviour: r.behaviour, signal_scope: c.scope, envelope: c.envelope, consent_required: r.consentRequired, sends: false, contact_id: link.subject.type === "contact" ? link.subject.id : null },
      dedupe: { evidence_ref: obs.reference, behaviour: r.behaviour, subject_id: link.subject.id },
    } as never, svc as never)
    if (!p.ok) return { status: "refused", detail: p.reason ?? "the referral was refused" }
    if (p.skippedRecent) return { status: "nothing_to_refer", detail: `already referred within the renag window (${r.behaviour} → ${r.manager}, deduped over the bus ledger)` }
    return { status: "referred", detail: `${r.behaviour} → ${r.manager} (${r.collabDomain})`, signalId: p.signalId ?? null }
  } catch (e) {
    return { status: "refused", detail: e instanceof Error ? e.message : String(e) }
  }
}

/** PURE. The micro-neighbourhood permit trend for ONE area from the run's property signals (counts only — no address leaves). */
export function permitTrendObservation(a: { brokerageId: string; territoryKey: string; area: string; signals: ReadonlyArray<Pick<PermitPropertySignal, "eventDate" | "kind" | "dataset">>; now: Date; windowDays?: number }): EvidenceObservation {
  const w = a.windowDays ?? 30
  const nowMs = a.now.getTime()
  const permits = a.signals.filter((s) => s.kind === "permits" && s.eventDate)
  const at = (s: { eventDate: string | null }) => Date.parse(String(s.eventDate))
  const count = permits.filter((s) => nowMs - at(s) <= w * DAY_MS && at(s) <= nowMs).length
  const priorCount = permits.filter((s) => nowMs - at(s) > w * DAY_MS && nowMs - at(s) <= 2 * w * DAY_MS).length
  const dataset = permits[0]?.dataset
  return {
    brokerageId: a.brokerageId, sourceKind: "market_data", sourceKey: "pr_permit_activity", reference: `permit_trend:${a.territoryKey}:${a.now.toISOString().slice(0, 10)}`, sourceAccess: "public",
    rights: dataset?.licenceClass ? "public_record" : "unknown", observedAt: a.now.toISOString(), territoryKey: a.territoryKey, area: a.area, marketingConsent: "not_applicable", capturedBy: "automation",
    trend: { count, priorCount, windowDays: w, datasetKey: dataset?.key ?? "unknown" },
  }
}

/** A permit as a PROPERTY signal on the C9 store (subject `property`, identity none, outreach none) — data_steward's record. */
export async function recordPermitPropertySignals(svc: Svc, brokerageId: string, signals: readonly PermitPropertySignal[], deps: MovementDeps = {}): Promise<{ recorded: number; errors: string[] }> {
  const out = { recorded: 0, errors: [] as string[] }
  for (const s of signals) {
    const at = s.eventDate && Number.isFinite(Date.parse(s.eventDate)) ? new Date(Date.parse(s.eventDate)).toISOString() : (deps.now ?? new Date()).toISOString()
    const r = await recordMovementSignal(svc, {
      brokerageId, subject: { type: "property", addressKey: s.addressKey, address: s.address }, sourceKey: s.kind === "code_violations" ? "pr_code_violation" : "pr_permit_activity",
      eventRelevance: "property_event", identity: "none", capturedBy: "automation", observedAt: at, intents: ["property_engagement"], side: "unknown", datasetKey: s.dataset.key,
      evidence: { confidence: "verified", reference: { kind: "permit_record", id: s.permitId ?? s.dedupeKey, retrievedAt: at }, summary: `${s.kind === "code_violations" ? "a code violation" : "a building permit"} recorded at the address (${s.dataset.label}) — an address fact, never a person` },
    }, { ...deps, route: false })
    if (r.status === "recorded" || r.status === "replayed") out.recorded += r.status === "recorded" ? 1 : 0
    else out.errors.push(`${s.dedupeKey}: ${r.code} — ${r.reason}`.slice(0, 300))
  }
  return out
}

// ── CORRECTIVE CONTROLS: dispute / correct / revoke the source → withdraw what was derived, cancel what it caused ─────────────

export interface EvidenceWithdrawal {
  movementWithdrawn: number
  sellerSignalsRemoved: number
  touchesCancelled: number
  /** Follow-up (158B): RawData rows a revoked source authorization produced, removed (counted). */
  rawDataRemoved?: number
  /** …and the ones already promoted to a Lead — kept (the Lead is the brokerage's), named here, never silently. */
  promotedNotWithdrawn?: number
  people: Array<{ type: "contact" | "lead"; id: string }>
  errors: string[]
}

/**
 * A person disputes a signal, staff corrects it, or the source is revoked: EVERY person signal derived from that evidence (the
 * movement records whose evidence names it, the motivated_seller_signals person attachment that carries it) is withdrawn, and
 * every pending touch it caused is cancelled (lib/ai-isa/followup-arbiter.ts supersedeFollowOnsForPerson, reason
 * `evidence_withdrawn`). The property record is untouched — an address fact is not withdrawn because a person link was wrong.
 * Tenant-pinned; every write counted; every refusal named; never throws.
 */
export async function withdrawEvidenceDerivedSignals(
  svc: Svc,
  a: { brokerageId: string; evidenceRef: string; control: SignalCorrectiveControl; reason: string; actor: { type: "user"; userId: string } | { type: "manager"; managerKey: string }; now?: Date },
  deps: Pick<MovementDeps, "ledger"> & { supersede?: typeof import("@/lib/ai-isa/followup-arbiter").supersedeFollowOnsForPerson } = {},
): Promise<EvidenceWithdrawal> {
  const out: EvidenceWithdrawal = { movementWithdrawn: 0, sellerSignalsRemoved: 0, touchesCancelled: 0, people: [], errors: [] }
  if (!a.brokerageId || !a.evidenceRef) { out.errors.push("missing tenant or evidence reference"); return out }
  if (!(SIGNAL_CORRECTIVE_CONTROLS as readonly string[]).includes(a.control)) { out.errors.push(`"${a.control}" is not a corrective control`); return out }
  if (!a.reason || a.reason.trim().length < 5) { out.errors.push("a correction names its reason"); return out }
  const now = a.now ?? new Date()
  const ref = a.evidenceRef
  const evidenceIds = new Set<string>([ref])
  const people = new Map<string, { type: "contact" | "lead"; id: string }>()
  try {
    // 1 · the movement records derived from the evidence (person subjects only; the property record stays).
    const { data: mrows, error: mErr } = await svc.from("movement_signals").select("id, subject_type, contact_id, lead_id, evidence, data_rights, outcome").eq("brokerage_id", a.brokerageId).is("outcome", null).limit(2000)
    if (mErr) out.errors.push(`movement records unreadable: ${mErr.message}`)
    for (const row of (mrows ?? []) as Array<{ id: string; subject_type: string; contact_id: string | null; lead_id: string | null; evidence: { reference?: { id?: string } } | null; data_rights: { envelope?: { provenance?: { reference?: string | null } } } | null }>) {
      if (row.subject_type !== "contact" && row.subject_type !== "lead") continue
      // The evidence's own reference, or — for a record the C19 ceiling capped to unknown — the envelope's provenance ("kind:id").
      const provenance = String(row.data_rights?.envelope?.provenance?.reference ?? "")
      if (String(row.evidence?.reference?.id ?? "") !== ref && !provenance.endsWith(`:${ref}`)) continue
      const outcome: MovementOutcome = a.control === "revoke_source" ? "opted_out" : "false_positive"
      const r = await recordMovementOutcome(svc, { brokerageId: a.brokerageId, signalId: row.id, outcome, evidence: { withdrawn: true, control: a.control, reason: a.reason.trim().slice(0, 300), evidence_ref: ref }, actor: a.actor, now }, deps)
      if (r.status === "recorded") { out.movementWithdrawn++; evidenceIds.add(row.id) } else out.errors.push(`${row.id}: ${r.reason}`)
      const p = row.contact_id ? { type: "contact" as const, id: row.contact_id } : row.lead_id ? { type: "lead" as const, id: row.lead_id } : null
      if (p) people.set(`${p.type}:${p.id}`, p)
    }
    // 2 · the person attachment in motivated_seller_signals (the permit sweep's row names the record in signal_details).
    const { data: srows, error: sErr } = await svc.from("motivated_seller_signals").select("id, lead_id, contact_id, signal_details").eq("brokerage_id", a.brokerageId).limit(2000)
    if (sErr) out.errors.push(`seller-signal rows unreadable: ${sErr.message}`)
    const attached = ((srows ?? []) as Array<{ id: string; lead_id: string | null; contact_id: string | null; signal_details: Record<string, unknown> | null }>)
      .filter((s) => { const d = s.signal_details ?? {}; return d.permit_id === ref || d.dedupe_key === ref || (typeof d.dedupe_key === "string" && d.dedupe_key.includes(`|p:${ref}|`)) })
    if (attached.length > 0) {
      const ids = attached.map((s) => s.id)
      const { data: gone, error: dErr } = await svc.from("motivated_seller_signals").delete().eq("brokerage_id", a.brokerageId).in("id", ids).select("id")
      // A DELETE that matches nothing RESOLVES (CLAUDE.md §3) — counted, never assumed.
      if (dErr) out.errors.push(`seller-signal removal refused: ${dErr.message}`)
      else out.sellerSignalsRemoved = (gone ?? []).length
      for (const s of attached) {
        evidenceIds.add(s.id)
        const p = s.contact_id ? { type: "contact" as const, id: s.contact_id } : s.lead_id ? { type: "lead" as const, id: s.lead_id } : null
        if (p) people.set(`${p.type}:${p.id}`, p)
      }
    }
    // 2b · (158B follow-up) a REVOKED SOURCE AUTHORIZATION withdraws the RawData it produced: every raw_scraped_leads row the gated
    // sourcer stamped with that authorization (raw_data.source_authorization_id). A row already promoted to a Lead is counted, not
    // deleted — the Lead is the brokerage's and leaves only through its own door.
    if (ref.startsWith("source_authorization:")) {
      const authId = ref.slice("source_authorization:".length)
      // TENANT-PINNED on the read AND the delete (second follow-up): another tenant's withdrawal can never reach this tenant's rows,
      // even if an authorization id were reused. The delete .select()s what it removed and COUNTS it (CLAUDE.md §3).
      // ZERO IS NOT A FAILURE when zero was expected (the source produced nothing, or everything it produced is already a Lead);
      // FEWER removed than were read unpromoted IS reported (a row was promoted or removed between the read and the delete).
      const { data: raws, error: rErr } = await svc.from("raw_scraped_leads").select("id, lead_id").eq("brokerage_id", a.brokerageId).eq("raw_data->>source_authorization_id", authId).limit(5000)
      if (rErr) out.errors.push(`RawData rows unreadable: ${rErr.message}`)
      const rawRows = (raws ?? []) as Array<{ id: string; lead_id: string | null }>
      const unpromoted = rawRows.filter((r) => !r.lead_id).map((r) => r.id)
      out.promotedNotWithdrawn = rawRows.length - unpromoted.length
      out.rawDataRemoved = 0
      if (unpromoted.length > 0) {
        const { data: gone, error: dErr } = await svc.from("raw_scraped_leads").delete().eq("brokerage_id", a.brokerageId).in("id", unpromoted).is("lead_id", null).select("id")
        if (dErr) out.errors.push(`RawData removal refused: ${dErr.message}`)
        else {
          // The rows come off an untyped client (`any`); assigning `any` to an optional number does not narrow it, so the
          // comparison below was a type error. The cast states what .select("id") returns (wave 158 integration).
          out.rawDataRemoved = ((gone ?? []) as Array<{ id: string }>).length
          if (out.rawDataRemoved < unpromoted.length) out.errors.push(`RawData removal matched ${out.rawDataRemoved} of ${unpromoted.length} unpromoted rows — the rest were promoted or removed meanwhile`)
        }
      }
    }
    // 3 · every pending touch the withdrawn evidence caused — cancelled through the ONE supersede door.
    const supersede = deps.supersede ?? (await import("@/lib/ai-isa/followup-arbiter")).supersedeFollowOnsForPerson
    for (const p of people.values()) {
      const r = await supersede(svc, { brokerageId: a.brokerageId, subject: p, reason: "evidence_withdrawn", evidenceIds: [...evidenceIds], now, eventRef: `evidence_withdrawn:${a.control}:${ref}` })
      out.touchesCancelled += r.cancelled
      for (const e of r.errors) out.errors.push(`${p.type}:${p.id}: ${e}`)
    }
    out.people = [...people.values()]
    // 4 · THE EVIDENCE (LAW 5) — one ledger row for the correction itself, beside each record's own outcome row.
    const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger
    await ledger<string>(
      { brokerageId: a.brokerageId, action: "intent.movement_signal.withdraw", actor: a.actor.type === "user" ? { type: "user", userId: a.actor.userId } : { type: "manager", managerKey: a.actor.managerKey },
        subject: { type: "evidence", ref }, idempotencyKey: `movement_withdraw:${a.brokerageId}:${a.control}:${ref}`, reasonCode: "NO_ACTION_NEEDED", systemSource: "movement_signals",
        reasonDetail: `${a.control}: ${a.reason.trim()}`.slice(0, 500), detail: { control: a.control, evidence_ref: ref, movement_withdrawn: out.movementWithdrawn, seller_signals_removed: out.sellerSignalsRemoved, raw_data_removed: out.rawDataRemoved ?? 0, promoted_not_withdrawn: out.promotedNotWithdrawn ?? 0, touches_cancelled: out.touchesCancelled, people: out.people.length } } as never,
      async () => "withdrawn",
      { settle: () => ({ status: out.errors.length ? "failed" : "executed", outcome: "withdrawn", error: out.errors.length ? out.errors.join("; ").slice(0, 500) : null }) } as never,
      { client: svc as never },
    )
  } catch (e) {
    out.errors.push(e instanceof Error ? e.message : String(e))
  }
  return out
}

// ── AGENT OVERRIDE: adjusts SOURCE-QUALITY scoring only, never a person profile ─────────────────────────────────────────────

/** PURE. Why an agent's override may not be recorded (null = it may). The reason is required: it is the only evidence the
 *  source-quality learning (movementSourceWeights, keyed by source_key alone) ever sees from a person. */
export function sourceQualityOverrideProblem(reason: string | null | undefined): string | null {
  const r = String(reason ?? "").trim()
  if (r.length < 5) return "an override names its reason (at least a few words) — it tunes the source's quality score"
  return null
}

/** PURE. The outcome evidence of one agent override (app/actions/movement-signals.ts markMovementSignalOutcomeAction passes it
 *  to recordMovementOutcome): the outcome lands on THAT record (movement_signals.outcome — which movementSourceWeights reads per
 *  source_key) and nowhere else: no contacts / leads write, no person profile field. */
export function sourceQualityOverrideEvidence(a: { reason: string; seat?: string | null }): Record<string, unknown> {
  return { by: "lead_desk", ...(a.seat ? { user_type: a.seat } : {}), override: "source_quality", affects: "movementSourceWeights(source_key) only — never a person profile", reason: String(a.reason ?? "").trim().slice(0, 300) }
}

// ── WAVE 158 (158B follow-up): THE SOURCE-AUTHORIZATION RECORD — the RULE is the registry's (sourceRightsDecision /
//    sourceAuthorizationProblem); the RECORD is the tenant's settings bag, written only through the ONE writer. ─────────────────────

/** brokerage_settings.settings.<this key> — an array of SourceAuthorization (recorded, revoked in place, never deleted). */
export const SOURCE_AUTHORIZATIONS_SETTINGS_KEY = "source_authorizations" as const

type MergeSettings = typeof import("@/lib/settings/brokerage-settings-merge").mergeBrokerageSettings

const asAuthorizations = (v: unknown): SourceAuthorization[] =>
  Array.isArray(v) ? (v.filter((x) => x && typeof x === "object" && typeof (x as SourceAuthorization).id === "string" && typeof (x as SourceAuthorization).sourceKey === "string") as SourceAuthorization[]) : []

/** This tenant's recorded source authorizations. A refused read returns none AND says so — every gate then refuses (fail closed). */
export async function loadSourceAuthorizations(svc: Svc, brokerageId: string): Promise<{ authorizations: SourceAuthorization[]; error: string | null }> {
  if (!brokerageId) return { authorizations: [], error: "no tenant" }
  try {
    const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { authorizations: [], error: `source authorizations unreadable: ${error.message}` }
    return { authorizations: asAuthorizations((data as { settings?: Record<string, unknown> } | null)?.settings?.[SOURCE_AUTHORIZATIONS_SETTINGS_KEY]), error: null }
  } catch (e) {
    return { authorizations: [], error: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * A tenant admin or platform staff member records ONE source authorization from their SESSION (the caller resolved the actor from
 * the session; this re-checks the rule). Ledgered (intent.source_authorization.record). Never an AI, a cron, a manager or an agent.
 */
export async function recordSourceAuthorization(
  svc: Svc,
  a: { brokerageId: string; actor: SourceAuthorizationActor; input: Omit<SourceAuthorization, "id" | "recordedBy" | "recordedAt" | "revokedAt" | "revokedBy" | "revokeReason">; now?: Date },
  deps: Pick<MovementDeps, "ledger"> & { merge?: MergeSettings } = {},
): Promise<{ status: "recorded"; authorization: SourceAuthorization } | { status: "refused"; reason: string }> {
  const now = a.now ?? new Date()
  if (!a.brokerageId) return { status: "refused", reason: "no verified tenant" }
  const problem = sourceAuthorizationProblem(a.input, a.actor, now)
  if (problem || a.actor.kind !== "session_user") return { status: "refused", reason: problem ?? "not a session user" }
  const actor = a.actor
  const auth: SourceAuthorization = {
    id: (globalThis.crypto as Crypto).randomUUID(), sourceKey: a.input.sourceKey, scope: a.input.scope, basis: a.input.basis, reference: String(a.input.reference).trim().slice(0, 300),
    visibility: a.input.visibility, visibilityCheckedAt: a.input.visibilityCheckedAt, audienceLabel: a.input.audienceLabel ?? null,
    recordedBy: { userId: actor.userId, seat: actor.platformStaff ? `platform_staff:${actor.seat}` : actor.seat, via: "session" }, recordedAt: now.toISOString(),
    revokedAt: null, revokedBy: null, revokeReason: null,
  }
  try {
    const merge = deps.merge ?? (await import("@/lib/settings/brokerage-settings-merge")).mergeBrokerageSettings
    const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger
    let refused: string | null = null
    await ledger<string>(
      { brokerageId: a.brokerageId, action: "intent.source_authorization.record", actor: { type: "user", userId: actor.userId }, subject: { type: "source_authorization", ref: auth.id },
        idempotencyKey: `source_authorization:${a.brokerageId}:${auth.id}`, reasonCode: "NO_ACTION_NEEDED", systemSource: "movement_signals",
        reasonDetail: `${auth.sourceKey} ${auth.scope} — ${auth.basis} ${auth.reference}`.slice(0, 500), detail: { source_key: auth.sourceKey, scope: auth.scope, basis: auth.basis, visibility: auth.visibility, seat: auth.recordedBy.seat } } as never,
      async () => {
        const r = await merge(svc as never, a.brokerageId, (cur) => ({ [SOURCE_AUTHORIZATIONS_SETTINGS_KEY]: [...asAuthorizations(cur[SOURCE_AUTHORIZATIONS_SETTINGS_KEY]), auth] }))
        if (!r.ok) { refused = r.error; return "refused" }
        return "recorded"
      },
      { settle: (r: string) => ({ status: r === "recorded" ? "executed" : "failed", outcome: r, error: r === "recorded" ? null : refused }) } as never,
      { client: svc as never },
    )
    if (refused) return { status: "refused", reason: refused }
    return { status: "recorded", authorization: auth }
  } catch (e) {
    return { status: "refused", reason: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * Revoke ONE authorization (marked in place — the record of what was once permitted stays) and WITHDRAW what the source produced
 * through the existing corrective control (withdrawEvidenceDerivedSignals, control revoke_source, evidence `source_authorization:<id>`).
 */
export async function revokeSourceAuthorization(
  svc: Svc,
  a: { brokerageId: string; actor: SourceAuthorizationActor; authorizationId: string; reason: string; now?: Date },
  deps: Pick<MovementDeps, "ledger"> & { merge?: MergeSettings; supersede?: typeof import("@/lib/ai-isa/followup-arbiter").supersedeFollowOnsForPerson } = {},
): Promise<{ status: "revoked"; withdrawal: EvidenceWithdrawal } | { status: "refused"; reason: string }> {
  const now = a.now ?? new Date()
  if (!a.brokerageId || !a.authorizationId) return { status: "refused", reason: "missing tenant or authorization" }
  if (!a.actor || a.actor.kind !== "session_user" || (!a.actor.tenantAdmin && !a.actor.platformStaff)) return { status: "refused", reason: "a source authorization is revoked by a tenant admin or platform staff member from their own session" }
  if (!a.reason || a.reason.trim().length < 5) return { status: "refused", reason: "a revocation names its reason" }
  const actor = a.actor
  try {
    const merge = deps.merge ?? (await import("@/lib/settings/brokerage-settings-merge")).mergeBrokerageSettings
    let found = false
    const r = await merge(svc as never, a.brokerageId, (cur) => ({
      [SOURCE_AUTHORIZATIONS_SETTINGS_KEY]: asAuthorizations(cur[SOURCE_AUTHORIZATIONS_SETTINGS_KEY]).map((x) => {
        if (x.id !== a.authorizationId || x.revokedAt) return x
        found = true
        return { ...x, revokedAt: now.toISOString(), revokedBy: { userId: actor.userId, seat: actor.seat }, revokeReason: a.reason.trim().slice(0, 300) }
      }),
    }))
    if (!r.ok) return { status: "refused", reason: r.error }
    if (!found) return { status: "refused", reason: "no live authorization with that id in this brokerage" }
    const withdrawal = await withdrawEvidenceDerivedSignals(svc, { brokerageId: a.brokerageId, evidenceRef: `source_authorization:${a.authorizationId}`, control: "revoke_source", reason: a.reason, actor: { type: "user", userId: actor.userId }, now }, deps)
    return { status: "revoked", withdrawal }
  } catch (e) {
    return { status: "refused", reason: e instanceof Error ? e.message : String(e) }
  }
}

/** PURE. The desk's view: every source that takes an authorization, and its state — PENDING OWNER until a usable one is on file. */
export function sourceAuthorizationStates(authorizations: readonly SourceAuthorization[], now: Date): Array<{ sourceKey: string; what: string; state: "PENDING OWNER" | "AUTHORIZED" | "REVOKED" | "NOT AUTHORIZABLE"; neverReason: string | null; live: Array<{ id: string; scope: string; basis: string; visibility: string; recordedBy: string; recordedAt: string }> }> {
  return Object.entries(SOURCE_AUTHORIZATION_REQUIRED).map(([sourceKey, r]) => {
    const mine = authorizations.filter((x) => x.sourceKey === sourceKey)
    const live = mine.filter((x) => !x.revokedAt)
    const usable = live.filter((x) => sourceVisibilityAtCapture(x, now) === "public_logged_out")
    // Second follow-up: a source whose terms allow manual collection only is never PENDING an owner — nothing the owner records opens it.
    const neverReason = sourceNeverAuthorizable(sourceKey)
    const state: "PENDING OWNER" | "AUTHORIZED" | "REVOKED" | "NOT AUTHORIZABLE" = neverReason ? "NOT AUTHORIZABLE" : usable.length > 0 ? "AUTHORIZED" : mine.length > 0 && live.length === 0 ? "REVOKED" : "PENDING OWNER"
    return { sourceKey, what: r.what, state, neverReason, live: live.map((x) => ({ id: x.id, scope: x.scope, basis: x.basis, visibility: sourceVisibilityAtCapture(x, now), recordedBy: x.recordedBy.seat, recordedAt: x.recordedAt })) }
  })
}
