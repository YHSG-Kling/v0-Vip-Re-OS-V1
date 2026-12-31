// lib/providers/provider-pilot.ts
//
// THE 2,400-CANDIDATE MATCHED PILOT — DESIGN AS AN EXECUTABLE SIMULATION (wave 150, lane 150HIAB — contract C39, owner
// ruling R9, directive canary 9). It runs over a supabase-shaped client the caller hands it (an in-memory one in the
// proof), READS ONLY, and never reaches a vendor: there is no transport in this file, every provider answer comes from
// the caller's `simulate` function, and the result says `paidCalls: 0` / `liveCalls: 0` because none can happen.
//
// C39 pilot design, as the owner wrote it: "2,400 matched candidates (600 consented inbound / 600 owners missing
// right-party contact / 600 independently evidenced possible sellers / 600 controls) across solo, team, office,
// multi-office; sandbox / no-cost first; identical input cohort; per-field new coverage, right-party verified contact,
// seller-score lift over the public-property baseline, suppression, freshness, 30/90-day outcomes, true marginal cost,
// cost per newly usable legally eligible person / qualified appointment; holdouts and provenance. 50k/month is a
// SIMULATION target." Directive: "Never rank DataZapp score's 4x labels numerically as Tracerfy 0–100; calibrate both
// against observed results." A proposed PAID pilot cap of $1,000 is NOT approved (spec): this file cannot spend.
//
// What it decides: whether the cohort is a valid matched design (deduplicated, balanced per stratum × tenant shape), and
// — given simulated answers — the per-arm scorecard. What it never decides: activation. activationVerdict stays false for
// every provider whose license is unknown, and the simulation runs anyway (license unknown blocks ACTIVATION, not offline
// testing).

import { planProviderWaterfall, activationVerdict, labelSellerSignal, compareSellerSignals, PROVIDER_FIELD_SCORECARD, PROVIDER_RECOMMENDATION, PROVIDER_SELECTION_STATUS, RECOMMENDATION_TIERS, formatUnitUsd, type ScoreField, type ScorecardProvider, type SellerSignalName } from "@/lib/providers/provider-scorecard"
// Wave 158 (158C): the field arbiter — already on this graph through provider-scorecard.ts (no new module).
import { decideFieldProvider, PROVIDER_FIELD_CATALOG, LIEN_STATUS_FIELDS, type CatalogField, type FieldArbitration, type FieldArbitrationOutcome, type FieldArbitrationRequest, type FieldPurpose } from "@/lib/ai-isa/property-lookup-rail"
// Wave 159 (159H): the pilot's gate and bounded executor reuse the ONE governed door and the reviewed declarations — both modules
// are already on this graph (the rail imports the registry), so no module is added (test:proxy-graph-budget).
import { governProviderToolCall, PROVIDER_PUBLIC_LICENSE, PROVIDER_CONTRACTED_RIGHTS, type GovernedProviderToolCallRequest, type GovernedProviderToolCallResult, type ProviderLicenseFlags } from "@/lib/ai-isa/property-lookup-rail"
// Wave 159 resume (159H, G159-16): the pilot's arms are priced by THE effective-cost formula with every input MEASURED on the run.
import { fieldEffectiveCost, MIN_MEASURED_ATTEMPTS, type FieldEffectiveCost } from "@/lib/ai-isa/property-lookup-rail"
import { PROVIDER_OPERATIONS, PROVIDER_CONNECTION_ACTIVATIONS, providerOperation, connectionState, type ProviderOperation, type ConnectionActivation } from "@/lib/agentic-os/connector-registry"
import { type LabelledSellerSignal } from "@/lib/providers/provider-scorecard"
import type { SourcePreview } from "@/lib/lead-pipeline/source-discovery-planner"

// TOMBSTONE: lib/providers/dormant-adapters.ts merged here (its one importer); this file is the survivor.
// lib/providers/dormant-adapters.ts
//
// THE DORMANT ADAPTERS (wave 150, lane 150HIAB — directive 150H / 150I, owner ruling R9). PURE: response MAPPING only.
// There is deliberately NO transport here — no fetch, no SDK, no credential read, no vendor host. A dormant provider has
// nothing to call until its activation evidence is recorded (lib/providers/provider-scorecard.ts PROVIDER_ACTIVATION /
// activationVerdict); building the transport is part of that reviewed activation change, together with its route row in
// CONTACT_PROVIDER_ROUTES and its ADAPTER_FACTS declaration. What CAN be built and proven before any contract is the
// MAPPING: given a response shaped as the vendor DOCUMENTS it, which of OUR fields does it fill, in which unit — and
// which keys we do not map because the documentation read did not name them (kept as `unmappedKeys`, never guessed).
//
// "Verified response MAPPING per provider (documented fields only)" — the documented fields, by source:
//   · Tracerfy skip trace: `hit`, `credits_deducted` (tracerfy.com/skip-tracing-api-documentation, comparison §10.1). The
//     phone / email array keys are not named in the pages read → unmapped until the free mock sandbox's schema is read
//     (WAITING_EXTERNAL). A skip trace carries NO seller score — a score-looking key on a trace is never promoted to one.
//   · Tracerfy Lead Builder / TraceAI: a delivered record with five propensity scores (sell, refinance, roof, HVAC, solar);
//     only the SELL score is a seller signal (stored as tracerfy_lead_builder_seller_score, Tracerfy's own scale) — but
//     the JSON key that carries it is NOT named in the pages read, so this mapper labels nothing until the schema is
//     read (the pilot simulation models the VALUE through labelSellerSignal, never a guessed wire shape).
//   · DataZapp Demography Append: the 41 documented columns (knowledgebase.datazapp.com/apis/demography-append-api); this
//     adapter maps only what the requested capability needs (LOR, Home_Owner, Dwelling_Type, Home_Value, and the 0x–4x
//     Signal_Seller_Score). Other columns are not fetched-and-stored by this adapter ("ask only for the missing field") —
//     research attributes, when wanted, belong to the protected research store (R3), not here.
//   · DataZapp Email Append API: batch `Data` array, `Matched` flag, `OrderAmount` (the per-row email key inside `Data`
//     is not named in the page read → not mapped).
//   · PropertyRadar: `results`, `resultCount`, `totalResultCount`, `quantityFreeRemaining`; per result `RadarID`,
//     `DistressScore` (0–100) — the installed playbook's references/endpoints.md. `Purchase=0` is a free preview.
//   · Data Axle: no field-level documentation was read → no mapper (refused with its reason).

type DormantProduct =
  | "tracerfy_skip_trace" | "tracerfy_lead_builder"
  | "datazapp_demographic" | "datazapp_email_append"
  | "propertyradar_search_preview" | "propertyradar_property"
  | "data_axle_people"

interface MappedDormantResponse {
  provider: ScorecardProvider
  product: DormantProduct
  /** OUR fields this response filled (values verbatim from documented keys). */
  fields: Partial<Record<ScoreField, unknown>>
  sellerSignals: LabelledSellerSignal[]
  /** What the vendor says it billed, from documented keys only (null = the response does not say). */
  billing: { hit: boolean | null; creditsDeducted: number | null; amountUsd: number | null }
  /** A free preview count (PropertyRadar Purchase=0) in the planner's SourcePreview shape. */
  preview: SourcePreview | null
  /** Keys present in the response that the documentation read did NOT name — kept out of every field. */
  unmappedKeys: string[]
  refusals: string[]
}

const PRODUCT_PROVIDER: Readonly<Record<DormantProduct, ScorecardProvider>> = Object.freeze({
  tracerfy_skip_trace: "tracerfy", tracerfy_lead_builder: "tracerfy",
  datazapp_demographic: "datazapp", datazapp_email_append: "datazapp",
  propertyradar_search_preview: "propertyradar", propertyradar_property: "propertyradar",
  data_axle_people: "data_axle",
})

/** The documented keys each product's mapper reads — everything else is `unmappedKeys`. */
const DOCUMENTED_KEYS: Readonly<Record<DormantProduct, readonly string[]>> = Object.freeze({
  tracerfy_skip_trace: ["hit", "credits_deducted"],
  tracerfy_lead_builder: ["hit", "credits_deducted"],
  datazapp_demographic: ["Home_Owner", "LOR", "Dwelling_Type", "Home_Value", "Signal_Seller_Score"],
  datazapp_email_append: ["Data", "Matched", "OrderAmount"],
  propertyradar_search_preview: ["results", "resultCount", "totalResultCount", "quantityFreeRemaining"],
  propertyradar_property: ["RadarID", "DistressScore"],
  data_axle_people: [],
})

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/**
 * @proofSeam the dormant providers have no transport until activation (R9) — scripts/provider-waterfall-guard.ts holds
 * the documented-fields mapping until the activation change wires a transport to it
 * PURE — map ONE documented-shape response of a dormant provider. Never calls anything and never throws. The `at`
 * timestamp is the observation time the caller records (the simulation's clock in a proof).
 */
export function mapDormantProviderResponse(product: DormantProduct, raw: unknown, at: string): MappedDormantResponse {
  const provider = PRODUCT_PROVIDER[product]
  const out: MappedDormantResponse = { provider, product, fields: {}, sellerSignals: [], billing: { hit: null, creditsDeducted: null, amountUsd: null }, preview: null, unmappedKeys: [], refusals: [] }
  if (product === "data_axle_people") { out.refusals.push("Data Axle: no field-level documentation was read — no mapping exists (only for a proven market-level gap, R9)"); return out }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) { out.refusals.push(`${product}: response is not an object`); return out }
  const r = raw as Record<string, unknown>
  const documented = new Set(DOCUMENTED_KEYS[product])
  out.unmappedKeys = Object.keys(r).filter((k) => !documented.has(k)).sort()
  const signal = (name: Parameters<typeof labelSellerSignal>[0], value: unknown) => {
    if (value === undefined || value === null || value === "") return
    const l = labelSellerSignal(name, value, at)
    if (l.ok) out.sellerSignals.push(l.signal)
    else out.refusals.push(l.reason)
  }

  switch (product) {
    case "tracerfy_skip_trace": {
      out.billing.hit = typeof r.hit === "boolean" ? r.hit : null
      out.billing.creditsDeducted = num(r.credits_deducted)
      // A skip trace is CONTACT data, never a score: nothing here becomes a seller signal (canary 9).
      break
    }
    case "tracerfy_lead_builder": {
      out.billing.hit = typeof r.hit === "boolean" ? r.hit : null
      out.billing.creditsDeducted = num(r.credits_deducted)
      if (out.unmappedKeys.length > 0) out.refusals.push("tracerfy_lead_builder: the key carrying the SELL propensity score is not documented in the pages read — nothing labelled until the schema is read")
      break
    }
    case "datazapp_demographic": {
      if (r.LOR !== undefined) out.fields.length_of_residence = r.LOR
      if (r.Home_Value !== undefined) out.fields.home_value = r.Home_Value
      signal("datazapp_signal_seller_score", r.Signal_Seller_Score)
      break
    }
    case "datazapp_email_append": {
      out.billing.hit = typeof r.Matched === "boolean" ? r.Matched : null
      out.billing.amountUsd = num(r.OrderAmount)
      // DataZapp: "the matched emails are not verified"; the per-row email key inside `Data` is undocumented → not mapped.
      if (Array.isArray(r.Data) && r.Data.length > 0) out.refusals.push("datazapp_email_append: the email key inside `Data` is not documented in the page read — not mapped")
      break
    }
    case "propertyradar_search_preview": {
      const total = num(r.totalResultCount)
      if (total === null) out.refusals.push("propertyradar_search_preview: no totalResultCount — not a preview count")
      else out.preview = { count: total, at, via: "propertyradar:Purchase=0 totalResultCount" }
      out.billing.creditsDeducted = 0
      break
    }
    case "propertyradar_property": {
      signal("propertyradar_distress_score", r.DistressScore)
      break
    }
  }
  return out
}


// ═════════════════════════════════════════════════════════════════════════════
// THE ONE BOUNDED MATCHED-COHORT EVALUATION DESIGN (wave 151, lane 151G — directive 151G "Tracerfy / DataZapp / BatchData /
// PeopleData: run one bounded matched-cohort evaluation" + "Matched pilot design — no paid calls without approval").
// This EXTENDS the C39 pilot above (LAW 1): the strata × tenant-shape simulation stays the executable half; this block is
// the DESIGN half the directive asks for — the population cohorts, what is held constant, what is measured, the blinded
// verification sample, the explicit unknowns, the directive's specific questions with their documented answers, and the
// 50,000-record-a-month waterfall projection with CLEARLY LABELLED variables (never a fictional price: every unit price is
// read from PROVIDER_FIELD_SCORECARD; an unpublished price stays UNKNOWN). Nothing here calls a vendor, spends, or
// selects a provider — `spend.approved` is false, the $1,000 cap is NOT approved, and the owner decides.
// ═════════════════════════════════════════════════════════════════════════════

/** The four providers the evaluation compares (R9's pilot pair + the two dormant survivors), and the incumbents whose
 *  already-held answers the "incremental overlap" is measured against. */
export const EVALUATION_ARMS: readonly ScorecardProvider[] = ["tracerfy", "datazapp", "batchdata", "peopledata"]
const INCUMBENTS: readonly ScorecardProvider[] = ["versium", "rentcast"]

export type EvaluationCohort = "owner_occupied" | "absentee_owner" | "seller_candidate" | "buyer_candidate" | "sparse_rural" | "dense_urban" | "hard_identity"

export interface CohortSpec {
  cohort: EvaluationCohort
  definition: string
  /** How members are drawn from PLATFORM-HELD records (never a vendor list) — and the rule that keeps cohorts disjoint. */
  drawnFrom: string
  /** The fields every arm is asked for on this cohort (constant across providers). */
  expectedFields: readonly ScoreField[]
  /** Bounded size per cohort (records); the total is the design's one bound. */
  size: number
}

export const MATCHED_COHORT_DESIGN = Object.freeze({
  id: "wave151-151G-matched-cohort-evaluation-v1",
  status: "DESIGN — simulation only; no vendor called, no record bought, no credential requested" as const,
  arms: EVALUATION_ARMS,
  incumbents: INCUMBENTS,
  /** Non-overlapping cohorts: a record belongs to exactly ONE (the first rule it satisfies, in this order). */
  cohorts: [
    { cohort: "hard_identity", definition: "intentionally difficult-match identities: hyphenated / suffixed / very common names, recent movers (a prior address held), PO-box or multi-unit mailing addresses, trusts and LLC owners", drawnFrom: "platform-held records flagged by the identity keys (lib/identity/subject-identity.ts) as multi-key or ambiguous — assigned FIRST so no other cohort absorbs them", expectedFields: ["owner_phone", "owner_email", "mailing_address"], size: 150 },
    { cohort: "absentee_owner", definition: "property owner whose mailing address differs from the property address (RentCast ownerOccupied false / owner.mailingAddress ≠ formattedAddress)", drawnFrom: "RentCast property records already held (no new purchase) — assigned before owner_occupied", expectedFields: ["owner_phone", "owner_email", "mailing_address", "seller_signal"], size: 150 },
    { cohort: "owner_occupied", definition: "owner lives at the property (RentCast ownerOccupied true or mailing address = property address)", drawnFrom: "RentCast property records already held", expectedFields: ["owner_phone", "owner_email", "length_of_residence"], size: 150 },
    { cohort: "seller_candidate", definition: "a person with EXPRESSED INTEREST or INFERRED POSSIBILITY of selling in the readiness dimensions (never a vendor score alone)", drawnFrom: "Contacts / Raw Leads whose readiness evidence class is expressed_interest or inferred_possibility on the SELL side, not already in a cohort above", expectedFields: ["owner_phone", "owner_email", "seller_signal", "distress_signal"], size: 150 },
    { cohort: "buyer_candidate", definition: "a buyer with STATED criteria on a consent basis (property_preferences criteria_provenance said + consent)", drawnFrom: "consented buyers not in a cohort above — the verification TRUTH set (their contact points are held)", expectedFields: ["owner_phone", "owner_email", "employment"], size: 150 },
    { cohort: "sparse_rural", definition: "property in a ZIP whose RentCast /markets totalListings is in the bottom quartile of the tenant's territories (sparse inventory, rural / exurban)", drawnFrom: "territory ZIP statistics already cached; records not in a cohort above", expectedFields: ["owner_phone", "owner_email", "property_facts"], size: 150 },
    { cohort: "dense_urban", definition: "property in a ZIP whose totalListings is in the top quartile, multi-family / condo share high", drawnFrom: "territory ZIP statistics already cached; records not in a cohort above", expectedFields: ["owner_phone", "owner_email", "property_facts"], size: 150 },
  ] as readonly CohortSpec[],
  /** What is held CONSTANT across every arm. */
  constants: {
    rawIdentity: "the SAME raw identity string per record (name + address + ZIP, plus any held email / phone) is sent to every arm — no arm gets a cleaned or enriched version",
    dataAge: "a record's data age (last_verified_at / signal_at, lib/lead-pipeline/freshness.ts) is frozen at cohort draw; every arm sees the same age",
    expectedFields: "the per-cohort expectedFields list is the ask for every arm; an arm that does not sell a field is scored 'not sold', never penalised as a miss",
    order: "arms are asked in parallel on identical input (no arm sees another arm's answer); the incumbents' already-held answers are the overlap baseline, never re-bought",
  },
  blindedVerification: {
    sampleShare: 0.2,
    method: "a 20% random sample per cohort is verified for right-party accuracy against contact points the platform ALREADY holds with consent (the buyer_candidate truth set, consented inbound records); the verifier sees provider answers with the provider name REMOVED",
    lawful: "phone / email usability is judged only where a lawful basis to contact exists (TCPA / CAN-SPAM; the DNC gate decides) — no verification call is placed to a person",
  },
  measures: [
    "match rate (hits ÷ attempted) per cohort per arm",
    "field accuracy on the blinded sample (right-party verified ÷ checked)",
    "phone / email usability when lawful (non-DNC mobile or deliverable email that is the right person)",
    "owner / property ambiguity (answers naming more than one owner, or an owner not on the record)",
    "data refresh age (the vendor's dated fields where published; otherwise 'unpublished')",
    "cost per usable unique person (true marginal cost: misses free on per-match products; retries billed)",
    "incremental overlap beyond the incumbents (a field the incumbents already hold is not new coverage)",
    "signal usefulness: seller / refinance propensity evidence in the VENDOR'S OWN unit, observed against 90-day outcomes — never a probability, never cross-ranked",
    "read / write / update capabilities (batch read, single read, push / monitor, update of a held record)",
    "SaaS / multi-tenant LICENSE (written platform use, storage on tenant records, end-user delivery, white-label terms)",
    "storage and customer-facing data rights (retention, deletion, what may be shown to a consumer)",
  ] as readonly string[],
  /** The directive's specific questions, answered from what was READ (docs/commercial/CUSTOMER-360-PROVIDER-COMPARISON.md §10–§11, the vendor pages dated there) — 'unresolved' where nothing was read. */
  questions: [
    { id: "tracerfy_vs_versium_overlap", question: "What does Tracerfy supply that overlaps Versium?", answer: "Owner / person phone and email (Normal / Advanced Trace ↔ Versium Contact Append) and basic age / DOB. Tracerfy ADDS what Versium does not sell: a DNC / TCPA-litigator scrub, phone intelligence, address-only owner trace, parcel (APN) trace, Property Monitors and TraceAI propensity scores. Versium ALONE sells online-presence indicators, the free audience estimate, Online Audience Append and the B2B2C crosswalk, and is cheaper on the real-time single lookup (Tracerfy instant = 5 credits).", basis: "documented" },
    { id: "tracerfy_seller_score_definition", question: "Does Tracerfy's seller score have a published definition or predictive validation?", answer: "No. The pages read name five TraceAI propensity scores (sell, refinance, roof, HVAC, solar — 'each score returns the exact factors that fired') but publish no scale, no definition of the sell score and no validation against outcomes; the JSON key is not documented, so lib/providers/dormant-adapters.ts labels nothing until the sandbox schema is read.", basis: "unresolved" },
    { id: "batchdata_unique_functions", question: "Which BatchData property / ownership / acquisition functions are unique beyond RentCast / Tracerfy / Versium?", answer: "Motivated-seller quickLists (pre-foreclosure, absentee, vacant …) as a property SEARCH at scale; the Smart Search push webhook (property-change events); skip trace of LLC / corporate owners (Tracerfy covers individuals only); the comparable / property datasets used as the AVM-chain BACKUP after a named RentCast miss; the DNC / TCPA MCP check overlaps Tracerfy's scrub, not RentCast's or Versium's. BatchRank sale propensity is an add-on not on the account.", basis: "documented" },
    { id: "peopledata_missing_from_versium", question: "Which PeopleData fields actually remain missing from Versium?", answer: "The employment profile (job title, company, education, inferred experience) and social profile URLs (person_profile). Email validation overlaps (both sell it). Contact points overlap at 5× the price.", basis: "documented" },
    { id: "tracerfy_listing_feeds_photos", question: "Does Tracerfy offer active-listing feeds and licensed photos?", answer: "Not in any page read (pricing, features, API documentation, FAQ, Terms of Service, 2026-11-03): no active-listing feed and no listing-photo product is documented. Property Monitors are owner / property-change alerts, not MLS listings. Never presumed.", basis: "documented absence" },
    { id: "rentcast_facts_and_sold_records", question: "What RentCast property facts and sold records can feed real comps and the market-report producer?", answer: "The /v1/properties record carries lastSaleDate / lastSalePrice and history 'Sale' events — RECORDED sales (RENTCAST_DATA_TYPES.property_record); with saleDateRange it is an area sold-records filter (sold_records — reader not built, Outside-lane request). /avm/value comparables are LISTING records (last list price) and /markets is ZIP LISTING statistics — neither is a closed sale. lib/market-reports/research.ts now labels a RentCast comparable last_list_price and upgrades it to recorded_sale only when its own property record confirms a sale on or after the day it left the market.", basis: "documented" },
  ] as readonly { id: string; question: string; answer: string; basis: "documented" | "documented absence" | "unresolved" }[],
  unknowns: [
    "no vendor publishes a numeric match rate — every hit rate is an ASSUMED variable until measured",
    "Tracerfy's seller-score scale, definition, validation and JSON key",
    "DataZapp's Signal_Seller_Score price and modelling method",
    "BatchData's BatchRank add-on (not on the account) and its Terms (not read)",
    "PeopleData per-credit tiers (not rendered 2026-11-03)",
    "every vendor's refresh cadence (unpublished)",
    "RentCast's Terms of Use (consumer display, attribution, retention) — not read",
    "the share of records that must be answered in real time (Tracerfy instant = 5 credits erodes its saving)",
  ] as readonly string[],
  spend: { approved: false as const, paidCalls: 0 as const, capUsd: null as number | null, note: "the proposed $1,000 paid pilot cap is NOT approved; the sandbox (mock.tracerfy.com) proves shape, not data; a bounded paid sample needs the owner's explicit approval" },
  selection: PROVIDER_SELECTION_STATUS,
})

/** The labelled variables of the monthly waterfall projection. Every value is ASSUMED unless the caller measured it. */
export interface WaterfallVariables {
  /** Records reaching the gap fill per month AFTER pre-pull dedup. */
  monthlyRecords: number
  /** h — share of attempted records that come back with a usable answer. ASSUMED until measured. */
  hitRate: number
  /** u — share of hits that are the right person with a lawful, usable contact point. ASSUMED until measured. */
  usableShare: number
  /** Share of records that must be answered in real time (the batch price does not apply). ASSUMED until measured. */
  realTimeShare: number
  /** The field each stage is asked for — the waterfall stops at the first provider that fills it. */
  field: ScoreField
}

export interface WaterfallStageProjection {
  stage: number
  provider: ScorecardProvider
  recommendation: string
  unit: string
  /** Attempted records at this stage (the previous stage's misses). */
  attempted: number
  /** Expected hits = attempted × h (ASSUMED). */
  expectedHits: number
  /** USD at the published unit — null when the unit is UNKNOWN (never a guess). */
  costUsd: number | null
  costPerUsablePerson: number | null
  note: string
}

export interface MonthlyWaterfallProjection {
  basis: "PROJECTION_WITH_LABELED_VARIABLES"
  variables: WaterfallVariables
  variableLabels: Record<keyof WaterfallVariables, string>
  stages: WaterfallStageProjection[]
  totalUsd: number | null
  unknownStages: string[]
  disclaimer: string
}

/**
 * PURE — the 50,000-record-a-month WATERFALL PROJECTION with labelled variables (directive 151G). The order is the
 * capability-first waterfall's: incumbents first (a field already held is never bought again), then the evaluation arms by
 * recommendation tier and published unit price. Every unit price is read from PROVIDER_FIELD_SCORECARD; a provider whose
 * price is unpublished contributes `costUsd: null` and is listed under `unknownStages` — the total is then null, never a
 * number built on a guess. No literal price lives in this function.
 * Product reader: the platform connector-healing console (app/dashboard/superadmin/connector-healing/page.tsx, the
 * matched-cohort card); scripts/provider-gap-matrix-guard.ts renders the doc table from it and asserts no price literal
 * outside the scorecard.
 */
export function projectMonthlyWaterfall(vars: Partial<WaterfallVariables> = {}): MonthlyWaterfallProjection {
  const v: WaterfallVariables = { monthlyRecords: vars.monthlyRecords ?? SIMULATED_MONTHLY_RECORDS, hitRate: vars.hitRate ?? 0.6, usableShare: vars.usableShare ?? 0.5, realTimeShare: vars.realTimeShare ?? 0, field: vars.field ?? "owner_phone" }
  const labels: MonthlyWaterfallProjection["variableLabels"] = {
    monthlyRecords: "records reaching the gap fill per month after pre-pull dedup (the directive's projection size — a SIMULATION target, never a request size)",
    hitRate: "h — ASSUMED hit rate (no vendor publishes one); the table is re-run at 0.4 / 0.6 / 0.8 in the doc",
    usableShare: "u — ASSUMED share of hits that are the right person with a lawful usable contact point",
    realTimeShare: "ASSUMED share answered in real time (Tracerfy's batch price does not apply to it)",
    field: "the field the waterfall is asked for",
  }
  // The stage order after the incumbents is the recommendation vocabulary's own order (RECOMMENDATION_TIERS), then price.
  const tierOrder = (p: ScorecardProvider) => RECOMMENDATION_TIERS.indexOf(PROVIDER_RECOMMENDATION[p].tier)
  const sellers = PROVIDER_FIELD_SCORECARD.filter((r) => r.field === v.field && r.capability === "owner_contact")
  const ordered = [...sellers].sort((a, b) => {
    const ia = INCUMBENTS.includes(a.provider) ? 0 : 1, ib = INCUMBENTS.includes(b.provider) ? 0 : 1
    if (ia !== ib) return ia - ib
    const ta = tierOrder(a.provider), tb = tierOrder(b.provider)
    if (ta !== tb) return ta - tb
    return (a.unitUsd ?? Number.POSITIVE_INFINITY) - (b.unitUsd ?? Number.POSITIVE_INFINITY)
  })
  const stages: WaterfallStageProjection[] = []
  const unknownStages: string[] = []
  let remaining = v.monthlyRecords
  let total: number | null = 0
  ordered.forEach((r, i) => {
    const attempted = Math.round(remaining)
    const hits = Math.round(attempted * v.hitRate)
    let cost: number | null
    if (r.unitUsd === null) { cost = null; unknownStages.push(`${r.provider}: ${formatUnitUsd(r.unitUsd, r.unit)}`) }
    else if (r.unit === "per_match") cost = hits * r.unitUsd
    else cost = attempted * r.unitUsd
    // Tracerfy's bulk price is for batch queues; the real-time share pays the instant multiple (documented 5 credits vs 1).
    const batchNote = r.batchOnly ? `batch price; ${Math.round(v.realTimeShare * 100)}% real-time share would pay the instant multiple (documented 5 credits a lookup)` : ""
    if (r.batchOnly && cost !== null && v.realTimeShare > 0) cost = cost * (1 - v.realTimeShare) + cost * v.realTimeShare * 5
    const usable = hits * v.usableShare
    stages.push({
      stage: i + 1, provider: r.provider, recommendation: PROVIDER_RECOMMENDATION[r.provider].tier, unit: formatUnitUsd(r.unitUsd, r.unit), attempted, expectedHits: hits,
      costUsd: cost === null ? null : Math.round(cost * 100) / 100, costPerUsablePerson: cost === null || usable <= 0 ? null : Math.round((cost / usable) * 100) / 100,
      note: [INCUMBENTS.includes(r.provider) ? "incumbent — a field already held is never re-bought (pre-pull dedup)" : `${PROVIDER_RECOMMENDATION[r.provider].tier} — not selected; offline only until the owner decides`, batchNote].filter(Boolean).join("; "),
    })
    total = total === null || cost === null ? null : total + cost
    remaining = attempted - hits
  })
  return {
    basis: "PROJECTION_WITH_LABELED_VARIABLES", variables: v, variableLabels: labels, stages, totalUsd: total === null ? null : Math.round(total * 100) / 100, unknownStages,
    disclaimer: "a projection over ASSUMED h / u / real-time variables and PUBLISHED unit prices (unpublished = UNKNOWN, total withheld); it ranks cost, never accuracy — only the blinded matched-cohort evaluation can rank usable-person yield",
  }
}

type PilotStratum = "consented_inbound" | "owner_missing_contact" | "evidenced_possible_seller" | "control"
type TenantShape = "solo" | "team" | "office" | "multi_office"
const PILOT_STRATA: readonly PilotStratum[] = ["consented_inbound", "owner_missing_contact", "evidenced_possible_seller", "control"]
const TENANT_SHAPES: readonly TenantShape[] = ["solo", "team", "office", "multi_office"]
const PER_STRATUM = 600
const PER_CELL = PER_STRATUM / TENANT_SHAPES.length // 150 per stratum × tenant shape
/** 50,000 records a month is a SIMULATION target (directive) — arithmetic only, never a request size. */
const SIMULATED_MONTHLY_RECORDS = 50_000

/** The matched pair R9 names; each non-control candidate is the IDENTICAL input to both arms. */
const PILOT_ARMS: readonly ScorecardProvider[] = ["tracerfy", "datazapp"]
const ARM_SELLER_FIELD: Readonly<Partial<Record<ScorecardProvider, SellerSignalName>>> = Object.freeze({
  tracerfy: "tracerfy_lead_builder_seller_score",
  datazapp: "datazapp_signal_seller_score",
})

interface PilotCandidate {
  rawId: string
  brokerageId: string
  tenantShape: TenantShape
  stratum: PilotStratum
  identityKey: string
  missing: ScoreField[]
  /** Already contacted / suppressed records are never counted as newly usable. */
  suppressed: boolean
  /** Consented inbound only: the right-party contact we already hold, to verify a provider's answer against. */
  truth: { phone: string | null; email: string | null } | null
  /** The public-property baseline signal (e.g. absentee / tax-delinquent from public facts) — the lift's reference. */
  publicBaseline: boolean
  /** Simulated outcomes (qualified appointment — an appointment is not a closing). */
  outcome30: boolean
  outcome90: boolean
}

/** What a simulated provider answers for one candidate (the caller's deterministic fake — never a live call). */
export interface SimulatedAnswer { hit: boolean; phone?: string | null; email?: string | null; dnc?: boolean; sellerValue?: number | string | null; retries?: number; ageDays?: number | null }

interface ArmScore {
  provider: ScorecardProvider
  attempted: number
  calls: number
  hits: number
  perFieldNewCoverage: Partial<Record<ScoreField, number>>
  rightPartyVerified: { checked: number; verified: number }
  newlyUsableEligible: number
  suppressedExcluded: number
  medianAgeDays: number | null
  simulatedCostUsd: number
  costPerNewlyUsable: number | null
  sellerSignal: { field: SellerSignalName | null; labelled: number; refused: number; topBucketOutcome90: number | null; baselineOutcome90: number | null; lift: number | null; why: string }
  outcomes: { appt30: number; appt90: number }
  costPerQualifiedAppointment: number | null
}

export interface PilotScorecard {
  valid: boolean
  designProblems: string[]
  cohort: { candidates: number; duplicatesDropped: number; perCell: Record<string, number> }
  holdout: { candidates: number; appt30: number; appt90: number }
  arms: ArmScore[]
  /** Seller signals are compared WITHIN a provider's own unit only. */
  crossProviderRanking: null
  activation: Array<{ provider: ScorecardProvider; mayActivate: boolean; blockers: string[] }>
  projection: { monthlyRecords: number; costUsdByArm: Record<string, number | null>; basis: "SIMULATION" }
  paidCalls: 0
  liveCalls: 0
  blindSpots: string[]
  /** The evaluation design this run executes the simulation half of (MATCHED_COHORT_DESIGN.id). */
  design: string
}

function identityKeyOf(r: { first_name?: string | null; last_name?: string | null; address?: string | null; zip_code?: string | null }): string {
  const n = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")
  return `${n(r.first_name)}|${n(r.last_name)}|${n(r.address)}|${n(r.zip_code)}`
}

/** The lowest value of each field's TOP bucket, in the vendor's own documented order. Absent = no documented order. */
const TOP_BUCKET_FLOOR: Readonly<Partial<Record<SellerSignalName, string>>> = Object.freeze({ datazapp_signal_seller_score: "3x" })

/**
 * Top bucket in a provider's OWN documented order — ordered by compareSellerSignals against the floor labelled in the SAME
 * field, so the order is the scorecard's one definition; an undocumented scale has none (lift needs calibration first).
 */
function inTopBucket(field: SellerSignalName, value: number | string): boolean | null {
  const floor = TOP_BUCKET_FLOOR[field]
  if (floor === undefined) return null
  const at = "1970-01-01T00:00:00.000Z"
  const a = labelSellerSignal(field, value, at), f = labelSellerSignal(field, floor, at)
  if (!a.ok || !f.ok) return null
  const c = compareSellerSignals(a.signal, f.signal)
  return c === null ? null : c >= 0
}

/** PURE — a recorded documented-shape response → the answer the pilot scores. The dormant mappers map NO contact
 *  fields (Tracerfy documents only hit / credits; DataZapp's per-row email key is undocumented), so a replayed answer can
 *  only carry the hit and a labelled seller signal — a replay never invents a phone or an email. */
function answerFromRecorded(product: DormantProduct, raw: unknown, at: string): SimulatedAnswer {
  const mapped = mapDormantProviderResponse(product, raw, at)
  return { hit: mapped.billing.hit === true, phone: null, email: null, sellerValue: mapped.sellerSignals[0]?.value ?? null }
}

/**
 * THE SIMULATION. Reads the cohort from `raw_scraped_leads` rows whose `evidence.pilot` names the stratum, tenant shape,
 * the fields missing, suppression, the consented truth, the public baseline and the simulated outcomes; validates the
 * matched design; runs both arms over the identical input; scores them. Writes nothing.
 * @proofSeam the C39 pilot is a DESIGN executed on an in-memory client by scripts/provider-scorecard-guard.ts — no
 * product surface runs a pilot until the owner approves a no-cost sandbox or a bounded paid test
 */
export async function simulateProviderPilot(
  svc: { from: (t: string) => any },
  deps: {
    simulate: (provider: ScorecardProvider, c: Readonly<PilotCandidate>) => SimulatedAnswer
    now: Date
    /** A RECORDED documented-shape response (a sandbox / mock reply the owner saved — never a live call) for this
     *  candidate: it is replayed through the dormant mapper (documented fields only), so the pilot scores what the
     *  provider's own response shape would yield. Absent or null → `simulate` answers. */
    replay?: (provider: ScorecardProvider, c: Readonly<PilotCandidate>) => { product: DormantProduct; raw: unknown } | null
  },
): Promise<PilotScorecard> {
  const designProblems: string[] = []
  const blindSpots: string[] = [
    "outcomes are SIMULATED fixtures — real 30/90-day appointment outcomes need the live cohort",
    "the providers' answers are the caller's deterministic fakes — they prove the scoring, not the data",
    "Tracerfy's seller-score scale is undocumented: its lift is not computed until it is calibrated against outcomes",
  ]
  const { data, error } = await svc.from("raw_scraped_leads").select("id, brokerage_id, first_name, last_name, address, zip_code, evidence")
  if (error) {
    return { valid: false, designProblems: [`cohort read refused: ${error.message}`], cohort: { candidates: 0, duplicatesDropped: 0, perCell: {} }, holdout: { candidates: 0, appt30: 0, appt90: 0 }, arms: [], crossProviderRanking: null, activation: [], projection: { monthlyRecords: SIMULATED_MONTHLY_RECORDS, costUsdByArm: {}, basis: "SIMULATION" }, paidCalls: 0, liveCalls: 0, blindSpots, design: MATCHED_COHORT_DESIGN.id }
  }
  // C36 dedup: one candidate per identity (name + address + ZIP); a repeat is dropped, never double-counted.
  const seen = new Set<string>()
  let duplicatesDropped = 0
  const cohort: PilotCandidate[] = []
  for (const r of (data ?? []) as Array<Record<string, any>>) {
    const p = r?.evidence?.pilot
    if (!p || !PILOT_STRATA.includes(p.stratum) || !TENANT_SHAPES.includes(p.tenantShape) || !r.brokerage_id) continue
    const key = identityKeyOf(r)
    if (seen.has(key)) { duplicatesDropped++; continue }
    seen.add(key)
    cohort.push({
      rawId: String(r.id), brokerageId: String(r.brokerage_id), tenantShape: p.tenantShape, stratum: p.stratum, identityKey: key,
      missing: Array.isArray(p.missing) ? p.missing : [], suppressed: p.suppressed === true,
      truth: p.stratum === "consented_inbound" && p.truth ? { phone: p.truth.phone ?? null, email: p.truth.email ?? null } : null,
      publicBaseline: p.publicBaseline === true, outcome30: p.outcome30 === true, outcome90: p.outcome90 === true,
    })
  }
  const perCell: Record<string, number> = {}
  for (const s of PILOT_STRATA) for (const t of TENANT_SHAPES) perCell[`${s}×${t}`] = cohort.filter((c) => c.stratum === s && c.tenantShape === t).length
  for (const [cell, n] of Object.entries(perCell)) if (n !== PER_CELL) designProblems.push(`${cell}: ${n} candidates (the matched design needs ${PER_CELL})`)
  if (cohort.length !== PER_STRATUM * PILOT_STRATA.length) designProblems.push(`cohort is ${cohort.length} deduplicated candidates (the design needs ${PER_STRATUM * PILOT_STRATA.length})`)

  const control = cohort.filter((c) => c.stratum === "control")
  const treated = cohort.filter((c) => c.stratum !== "control")
  const rate = (xs: PilotCandidate[], f: (c: PilotCandidate) => boolean) => (xs.length === 0 ? null : Math.round((xs.filter(f).length / xs.length) * 1000) / 1000)
  const at = deps.now.toISOString()

  const arms: ArmScore[] = PILOT_ARMS.map((provider) => {
    const sellerField = ARM_SELLER_FIELD[provider] ?? null
    const arm: ArmScore = {
      provider, attempted: 0, calls: 0, hits: 0, perFieldNewCoverage: {}, rightPartyVerified: { checked: 0, verified: 0 }, newlyUsableEligible: 0,
      suppressedExcluded: 0, medianAgeDays: null, simulatedCostUsd: 0, costPerNewlyUsable: null,
      sellerSignal: { field: sellerField, labelled: 0, refused: 0, topBucketOutcome90: null, baselineOutcome90: null, lift: null, why: "" },
      outcomes: { appt30: 0, appt90: 0 }, costPerQualifiedAppointment: null,
    }
    const ages: number[] = []
    const top: PilotCandidate[] = []
    for (const c of treated) {
      arm.attempted++
      // Ask only for what is missing, through the ONE waterfall, in OFFLINE mode (the dormant arm is offline-only).
      const plan = planProviderWaterfall({ capability: "owner_contact", missingFields: c.missing, mode: "offline_simulation" })
      const step = plan.steps.find((s) => s.provider === provider)
      const wantsScore = c.stratum === "evidenced_possible_seller" && sellerField !== null
      if (!step && !wantsScore) continue
      if (step && step.mayCallLive) designProblems.push(`${provider} planned as live-callable — a pilot arm must be offline`)
      const recorded = deps.replay?.(provider, c) ?? null
      const a: SimulatedAnswer = recorded ? answerFromRecorded(recorded.product, recorded.raw, at) : deps.simulate(provider, c)
      arm.calls++
      const retries = Math.max(0, a.retries ?? 0)
      // True marginal cost: per-match products bill hits only; retries and per-record products bill every attempt.
      const contactRow = PROVIDER_FIELD_SCORECARD.find((r) => r.provider === provider && r.capability === "owner_contact")
      if (step && contactRow?.unitUsd != null) arm.simulatedCostUsd += contactRow.unit === "per_match" ? (a.hit ? contactRow.unitUsd : 0) : contactRow.unitUsd * (1 + retries)
      const scoreRow = PROVIDER_FIELD_SCORECARD.find((r) => r.provider === provider && r.capability === "seller_signal_score")
      if (wantsScore && scoreRow?.unitUsd != null) arm.simulatedCostUsd += scoreRow.unitUsd
      if (a.hit) arm.hits++
      if (typeof a.ageDays === "number") ages.push(a.ageDays)
      const filled: ScoreField[] = []
      if (c.missing.includes("owner_phone") && a.phone) filled.push("owner_phone")
      if (c.missing.includes("owner_email") && a.email) filled.push("owner_email")
      for (const f of filled) arm.perFieldNewCoverage[f] = (arm.perFieldNewCoverage[f] ?? 0) + 1
      if (c.truth) {
        arm.rightPartyVerified.checked++
        if ((a.phone && a.phone === c.truth.phone) || (a.email && a.email === c.truth.email)) arm.rightPartyVerified.verified++
      }
      const usable = filled.length > 0 && !(filled.length === 1 && filled[0] === "owner_phone" && a.dnc === true)
      if (usable && c.suppressed) arm.suppressedExcluded++
      else if (usable) {
        arm.newlyUsableEligible++
        if (c.outcome30) arm.outcomes.appt30++
        if (c.outcome90) arm.outcomes.appt90++
      }
      if (wantsScore && sellerField && a.sellerValue !== undefined && a.sellerValue !== null) {
        const l = labelSellerSignal(sellerField, a.sellerValue, at)
        if (!l.ok) arm.sellerSignal.refused++
        else {
          arm.sellerSignal.labelled++
          if (inTopBucket(sellerField, l.signal.value) === true) top.push(c)
        }
      }
    }
    arm.simulatedCostUsd = Math.round(arm.simulatedCostUsd * 100) / 100
    ages.sort((x, y) => x - y)
    arm.medianAgeDays = ages.length ? ages[Math.floor(ages.length / 2)] : null
    arm.costPerNewlyUsable = arm.newlyUsableEligible > 0 ? Math.round((arm.simulatedCostUsd / arm.newlyUsableEligible) * 100) / 100 : null
    arm.costPerQualifiedAppointment = arm.outcomes.appt90 > 0 ? Math.round((arm.simulatedCostUsd / arm.outcomes.appt90) * 100) / 100 : null
    const sellers = treated.filter((c) => c.stratum === "evidenced_possible_seller")
    const baseline = rate(sellers.filter((c) => c.publicBaseline), (c) => c.outcome90)
    arm.sellerSignal.baselineOutcome90 = baseline
    if (!sellerField || inTopBucket(sellerField, "4x") === null) {
      arm.sellerSignal.why = `${sellerField}: the vendor scale is undocumented — no top bucket, no lift until calibrated against outcomes`
    } else {
      const topRate = rate(top, (c) => c.outcome90)
      arm.sellerSignal.topBucketOutcome90 = topRate
      arm.sellerSignal.lift = topRate !== null && baseline !== null ? Math.round((topRate - baseline) * 1000) / 1000 : null
      arm.sellerSignal.why = `${sellerField}: 90-day appointment rate in the vendor's own top labels (3x–4x) minus the public-property baseline — an observed difference in this cohort, not a probability`
    }
    return arm
  })

  const costPerAttempt = (a: ArmScore) => (a.attempted > 0 ? a.simulatedCostUsd / a.attempted : null)
  return {
    valid: designProblems.length === 0,
    designProblems,
    cohort: { candidates: cohort.length, duplicatesDropped, perCell },
    holdout: { candidates: control.length, appt30: control.filter((c) => c.outcome30).length, appt90: control.filter((c) => c.outcome90).length },
    arms,
    crossProviderRanking: null,
    activation: PILOT_ARMS.map((p) => { const v = activationVerdict(p); return { provider: p, mayActivate: v.mayActivate, blockers: v.blockers } }),
    projection: {
      monthlyRecords: SIMULATED_MONTHLY_RECORDS,
      costUsdByArm: Object.fromEntries(arms.map((a) => { const c = costPerAttempt(a); return [a.provider, c === null ? null : Math.round(c * SIMULATED_MONTHLY_RECORDS * 100) / 100] })),
      basis: "SIMULATION",
    },
    paidCalls: 0,
    liveCalls: 0,
    blindSpots,
    design: MATCHED_COHORT_DESIGN.id,
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// THE 50,000-CONTACT FIELD-ARBITRATION SIMULATION + THE BOUNDED FIELD PILOT (wave 158, lane 158C — T30). EXTENDS the
// pilot above (LAW 1): the cohort design and the monthly waterfall projection stay; what neither measured is COST PER USABLE
// MATCH when every field is decided by the ONE arbiter (lib/ai-isa/property-lookup-rail.ts decideFieldProvider). Deterministic
// (a seeded generator — the same seed gives the same numbers, byte for byte), no network (there is no transport in this file;
// the result says `networkCalls: 0` because none can happen), no clock. Every hit / usable rate below is a SIMULATED
// ASSUMPTION, labelled, owner-editable — never a measurement. Prices are read from PROVIDER_FIELD_CATALOG (a null price stays
// null and is never bought).
// ═════════════════════════════════════════════════════════════════════════════


/** mulberry32 — a tiny deterministic PRNG (the seed is the whole state). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** SIMULATED ASSUMPTIONS (not measurements) — per provider × field: share of asks that MATCH, and share of matches whose value is
 *  USABLE (individual-level / exact, not a range or a household guess). Edit here; the guard pins only the method, not these. */
export const FIELD_SIMULATION_ASSUMPTIONS = Object.freeze({
  label: "SIMULATED — assumed rates for a method check; replace with the pilot's measured yield (measuredFieldYield) before any decision",
  rates: {
    versium: { mortgage_original_amount: { match: 0.62, usable: 0.7 }, mortgage_origination_date: { match: 0.62, usable: 0.75 }, loan_to_value: { match: 0.55, usable: 0.6 } },
    batchdata: { foreclosure_status: { match: 0.97, usable: 0.04 }, open_mortgage_balance: { match: 0.97, usable: 0.55 }, equity_estimate: { match: 0.97, usable: 0.5 }, mortgage_original_amount: { match: 0.97, usable: 0.7 } },
    rentcast: { home_value: { match: 0.9, usable: 0.95 }, deed_transfer: { match: 0.9, usable: 0.8 } },
  } as Partial<Record<string, Partial<Record<CatalogField, { match: number; usable: number }>>>>,
  /** Share of contacts already holding a fresh verified value for a field (step 1) / a free public-record fact (step 2). */
  cacheShare: 0.1,
  firstPartyShare: { deed_transfer: 0.15 } as Partial<Record<CatalogField, number>>,
})

export interface FieldSimulationScenario {
  name: string
  /** Simulated owner records (rights / sample proof / add-ons) — empty = today's public terms. */
  overrides?: Pick<FieldArbitrationRequest, "contractedRights" | "sampleProof" | "heldAddOns" | "activation">
}

export interface FieldSimulationResult {
  label: string
  seed: number
  contacts: number
  networkCalls: 0
  scenarios: Array<{
    name: string
    decisions: Partial<Record<FieldArbitrationOutcome, number>>
    providerCalls: Record<string, number>
    spendUsd: number
    usableMatches: number
    costPerUsableMatchUsd: number | null
    byField: Partial<Record<CatalogField, { outcome: FieldArbitrationOutcome; provider: string | null; asked: number; usable: number; spendUsd: number }>>
  }>
  blindSpots: string[]
}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4

/**
 * PURE + DETERMINISTIC — simulate `contacts` contacts each asking every lien-status field (+ a home value for valuation) through
 * decideFieldProvider. One paid call per contact per provider covers every field that provider won (the leg buys one append /
 * one record, never one per field). Charges follow each catalog row's `chargedOn` (a per-record price is paid on a miss too).
 */
export function simulateFieldArbitration(opts: { seed?: number; contacts?: number; scenarios?: FieldSimulationScenario[] } = {}): FieldSimulationResult {
  const seed = opts.seed ?? 158030
  const contacts = Math.max(1, Math.floor(opts.contacts ?? SIMULATED_MONTHLY_RECORDS))
  const asks: Array<{ field: CatalogField; purpose: FieldPurpose }> = [...LIEN_STATUS_FIELDS.map((field) => ({ field, purpose: "tenant_record_enrichment" as FieldPurpose })), { field: "home_value", purpose: "valuation" }]
  const scenarios = opts.scenarios ?? [{ name: "public terms (today)" }]
  const A = FIELD_SIMULATION_ASSUMPTIONS
  const out: FieldSimulationResult = { label: A.label, seed, contacts, networkCalls: 0, scenarios: [], blindSpots: [
    "every match / usable rate is an ASSUMPTION — the method is exercised, the economics are not measured",
    "a commitment (BatchData's monthly plan) is not allocated per record — no planned volume is supplied, so a per-record price is a LOWER bound",
    "Versium is priced per record ASKED (no-match charging is unconfirmed on its pricing page) — an UPPER bound on Versium spend",
    "no retries, rate limits or partial outages are simulated",
  ] }
  for (const sc of scenarios) {
    const rnd = seeded(seed)
    const memo = new Map<string, FieldArbitration>()
    const decide = (field: CatalogField, purpose: FieldPurpose, cached: boolean, firstParty: boolean) => {
      const k = `${field}|${purpose}|${cached ? 1 : 0}|${firstParty ? 1 : 0}`
      let d = memo.get(k)
      if (!d) {
        d = decideFieldProvider({ field, purpose, requestTenantId: "sim-tenant", subjectTenantId: "sim-tenant", budgetAllowed: true, estimatedRecords: 1,
          cache: cached ? { verified: true, ageDays: 1, maxAgeDays: 30, ownerTenantId: "sim-tenant" } : null,
          firstParty: firstParty ? { available: true, source: "simulated county record" } : null, ...(sc.overrides ?? {}) })
        memo.set(k, d)
      }
      return d
    }
    const res: FieldSimulationResult["scenarios"][number] = { name: sc.name, decisions: {}, providerCalls: {}, spendUsd: 0, usableMatches: 0, costPerUsableMatchUsd: null, byField: {} }
    let spend = 0
    for (let i = 0; i < contacts; i++) {
      const won: Record<string, CatalogField[]> = {}
      for (const { field, purpose } of asks) {
        const cached = rnd() < A.cacheShare
        const fp = rnd() < (A.firstPartyShare[field] ?? 0)
        const d = decide(field, purpose, cached, fp)
        res.decisions[d.outcome] = (res.decisions[d.outcome] ?? 0) + 1
        const cell = (res.byField[field] ??= { outcome: d.outcome, provider: d.chosen?.provider ?? null, asked: 0, usable: 0, spendUsd: 0 })
        cell.asked++
        if (d.outcome === "buy" && d.chosen) (won[d.chosen.provider] ??= []).push(field)
      }
      for (const [provider, fields] of Object.entries(won)) {
        res.providerCalls[provider] = (res.providerCalls[provider] ?? 0) + 1
        const row = PROVIDER_FIELD_CATALOG.find((r) => r.provider === provider && r.field === fields[0])!
        const matched = rnd() < Math.max(...fields.map((f) => A.rates[provider]?.[f]?.match ?? 0))
        const charge = (row.price.amountUsd ?? 0) * Math.max(...fields.map((f) => PROVIDER_FIELD_CATALOG.find((r) => r.provider === provider && r.field === f)?.price.unitsPerRecord ?? 1))
        const paid = row.price.chargedOn === "match" ? (matched ? charge : 0) : charge
        spend += paid
        for (const f of fields) {
          const cell = res.byField[f]!
          cell.spendUsd += paid / fields.length
          if (matched && rnd() < (A.rates[provider]?.[f]?.usable ?? 0)) { cell.usable++; res.usableMatches++ }
        }
      }
    }
    res.spendUsd = r4(spend)
    res.costPerUsableMatchUsd = res.usableMatches > 0 ? r4(spend / res.usableMatches) : null
    for (const c of Object.values(res.byField)) if (c) c.spendUsd = r4(c.spendUsd)
    out.scenarios.push(res)
  }
  return out
}

/**
 * THE BOUNDED FIELD PILOT — an OWNER-HELD action (directive T30: "the bounded pilot design as an owner-held action with a blank
 * dollar cap"). Nothing here runs: `dollarCapUsd` is BLANK (null) and only the owner fills it; `approved` is false. A pilot run
 * books through the ONE paid door (runPaidEgress via runPropertyLienStatusLeg) and its result lands in PROVIDER_FIELD_SAMPLE_PROOF
 * and the ledger's measured yield — the two things that turn a `partial` catalog row routable and a documented price measured.
 */
export const FIELD_PILOT_DESIGN = Object.freeze({
  id: "wave158-158C-field-pilot-v1",
  status: "OWNER-HELD — not run; no vendor called, no record bought" as const,
  approved: false as const,
  /** BLANK — the owner writes the dollar cap. The pilot cannot start while this is null. */
  dollarCapUsd: null as number | null,
  /** BLANK — wave 159 (159H): the owner's RECORDED decision beside the cap (a role and a date, never a person's name). A cap with no
   *  owner decision is refused exactly like no cap: a number a model, a request or a staff member typed is never a budget. */
  capDecision: null as null | { decidedBy: "owner" | "platform_staff"; decidedOn: string; basis: string },
  ownerActionsBefore: [
    "record the Versium REACH contract terms for SaaS display / storage / AI use (versium terms were not found publicly)",
    "for any BatchData arm: a Reseller Addendum (ToS §6.25) AND the §32 written AI-use approval — without both, BatchData is held_license",
    "Datafiniti: a verified price list and terms — until then its paid rows have no price and are never bought",
    "write the dollar cap above",
    "record the cap decision beside it (decided by the owner, the date, the basis) — the pilot refuses a cap without it",
    "for each arm: the vendor's written confirmation of SaaS display, storage on tenant records and AI processing, recorded in PROVIDER_CONTRACTED_RIGHTS",
    "for each arm: an owner-recorded activation of its operation (PROVIDER_CONNECTION_ACTIVATIONS) — the credential is used only after that",
  ],
  sample: { perProviderPerField: 200, source: "platform-held subjects in the tenant's own records, deduplicated by subject identity; one tenant at a time", basis: "evidence §8 Q7 — a no-cost sample of ≥200 records with field-level provenance where the vendor offers one" },
  arms: [
    { provider: "versium", operationId: "versium:record_append", operation: "GET /v2/demographic?output[]=financial", fields: ["mortgage_original_amount", "mortgage_origination_date", "loan_to_value", "mortgage_loan_type"] as CatalogField[], heldUntil: "Versium contract terms recorded" },
    { provider: "batchdata", operationId: "batchdata:property_record", operation: "POST /api/v1/property/search (included datasets only)", fields: ["foreclosure_status", "open_mortgage_balance", "equity_estimate", "mortgage_original_amount"] as CatalogField[], heldUntil: "Reseller Addendum + §32 approval recorded" },
    // Wave 159 (159H): the two other scorecard providers that document a field on the owner's list.
    { provider: "datafiniti", operationId: "datafiniti:search_record", operation: "POST /v4/properties/search", fields: ["mortgage_original_amount", "mortgage_lender_name", "mortgage_loan_type", "deed_transfer", "vacancy_flag", "absentee_owner"] as CatalogField[], heldUntil: "a verified price list, terms read, and an activation recorded" },
    { provider: "rentcast", operationId: "rentcast:property_avm_reads", operation: "GET /v1/properties + /v1/avm/value", fields: ["owner_name_mailing", "hoa_fee", "home_value"] as CatalogField[], heldUntil: "the owner's cap and cap decision (rights and activation are already on record)" },
  ],
  /** Wave 159 (159H): researched sources with no adapter — compared on paper only until the owner integrates one (zero calls). */
  quoteArms: [
    { vendor: "County clerk official records", candidateId: "county_recorder:official_records", role: "GROUND TRUTH for every recorded-mortgage value (amount, date, lender, loan type, open liens)", heldUntil: "a bulk or per-document quote from each of the four clerks" },
    { vendor: "RealEstateAPI", candidateId: "realestateapi:payg", role: "the lowest published per-record price that names mortgage data (pay-as-you-go, no minimum)", heldUntil: "terms of service read, a field-key sample, an adapter" },
    { vendor: "PropertyRadar", candidateId: "propertyradar:solo", role: "loans, liens, equity, foreclosure and vacancy at a published per-export price", heldUntil: "partner / embedded rights in writing, an adapter" },
    { vendor: "ATTOM", candidateId: "attom:basic_property", role: "recorded mortgage + owner + deed in one plan (price per record needs a quote)", heldUntil: "a quote with included calls, terms, an adapter" },
    { vendor: "Melissa", candidateId: "melissa:property_cloud", role: "a low annual per-record price for property and mortgage fields (field names unpublished)", heldUntil: "a field list, terms, an adapter" },
  ],
  /** Wave 159 (159H — directive "pilot design"): the matched cohort the arms are compared on — the same input set for every arm. */
  cohortDesign: {
    matchedRecordsPerProviderCohort: { min: 500, max: 1_000 },
    sameInputSet: "one deduplicated input list (address + owner name as held) is sent to every arm unchanged; an arm is never re-asked with another arm's answer",
    strata: [
      { id: "sparse_record", definition: "a parcel whose own record carries little (no recent sale, no listing history) — where providers disagree most" },
      { id: "condo", definition: "a condominium unit (unit-level owner, a master-association fee, often no lot)" },
      { id: "rural", definition: "acreage or a parcel outside a city limit (sparser permits, mailing addresses differ from the situs)" },
      { id: "military_adjacent", definition: "a parcel near a military installation (VA loans, frequent absentee owners on orders)" },
      { id: "recently_recorded", definition: "a deed or mortgage recorded in the last 90 days — measures how late each provider is" },
      { id: "varied_jurisdictions", definition: "at least four counties, including one outside Florida, so a single county's index quirks cannot carry the result" },
    ],
    groundTruth: "the county recorder's document for every recorded-mortgage value checked (a blinded sample per stratum); a payoff is NEVER part of the pilot — it exists only on the servicer's statement",
  },
  /** What each arm is measured on — the thresholds that make an arm pass are the owner's to write (left blank here). */
  successMetrics: [
    { metric: "field availability", measuredAs: "share of matched records that carry the field" },
    { metric: "correctness", measuredAs: "share of filled values that equal the county record (amount within $1, same recording date, same lender)" },
    { metric: "age", measuredAs: "days between the county recording and the provider carrying it" },
    { metric: "dedup", measuredAs: "share of answers that are the same person / parcel twice, or a household-level match passed as an individual" },
    { metric: "cost per successful result", measuredAs: "actual charges ÷ records that were available, correct and fresh (the effective-cost formula with MEASURED inputs)" },
  ],
  /** What the owner signs before a single paid call. */
  ownerSignatures: [
    "the dollar cap and the cap decision",
    "each vendor's written SaaS display / storage / AI-processing rights",
    "the activation of each arm's credential",
    "the success thresholds per metric",
  ],
  measures: ["match rate", "usable rate (individual-level, exact value)", "provenance (recorded vs modeled) per field from the vendor's answer", "actual charge vs candidate price per call", "cost per USABLE match", "agreement between arms on mortgage_original_amount where both answer"],
  stopRules: ["spend reaches the owner's dollar cap", "an outcome_unknown call is unreconciled", "any license hold appears mid-run"],
})

export interface FieldPilotArmVerdict { provider: string; operationId: string | null; ok: boolean; blockers: string[] }
export interface FieldPilotAuthorization {
  authorized: boolean
  /** The cap the pilot may spend — null whenever it is not authorized. */
  capUsd: number | null
  reasons: string[]
  arms: FieldPilotArmVerdict[]
}

/** The License flags a vendor must have confirmed in writing before its arm runs: tenant display / storage (SaaS) and AI processing. */
const PILOT_RIGHTS: ReadonlyArray<[keyof Omit<ProviderLicenseFlags, "source">, string]> = [["embeddedSaas", "SaaS display and storage on tenant records"], ["aiProcessing", "AI processing"]]

/**
 * PURE — may the bounded field pilot run? It REFUSES (acceptance 60) unless ALL of:
 *   · a dollar cap that is a positive, finite number, recorded as the OWNER's decision (role "owner", a date, a basis);
 *   · for every arm asked: a registered operation, ACTIVATED by an owner-recorded decision (the credential is owner-approved);
 *   · the vendor's confirmed SaaS display / storage AND AI-processing rights (public terms or the owner's written rights row);
 *   · a known unit price and per-call ceiling.
 * A researched candidate with no adapter (ATTOM, RealEstateAPI …) is never an arm. Defaults read the reviewed declarations; the
 * input fields are proof seams a guard passes fixtures through.
 * @proofSeam scripts/wave159-h-guard.ts drives authorizeFieldPilot on fixtures (T60); production caller: the connector-healing page.
 */
export function authorizeFieldPilot(input: {
  capUsd?: number | null
  capDecision?: { decidedBy: string; decidedOn: string; basis: string } | null
  providers?: readonly string[]
  contractedRights?: Partial<Record<string, Partial<ProviderLicenseFlags>>>
  activations?: Readonly<Record<string, ConnectionActivation>>
  operations?: readonly ProviderOperation[]
} = {}): FieldPilotAuthorization {
  const reasons: string[] = []
  const cap = "capUsd" in input ? input.capUsd ?? null : FIELD_PILOT_DESIGN.dollarCapUsd
  const decision = "capDecision" in input ? input.capDecision ?? null : FIELD_PILOT_DESIGN.capDecision
  if (cap === null || cap === undefined) reasons.push("no owner-set dollar cap — the pilot refuses to run until the owner writes one")
  else if (typeof cap !== "number" || !Number.isFinite(cap) || cap <= 0) reasons.push(`the dollar cap must be a positive amount (got ${String(cap)})`)
  if (cap !== null && cap !== undefined && (!decision || decision.decidedBy !== "owner" || !String(decision.decidedOn ?? "").trim() || !String(decision.basis ?? "").trim())) {
    reasons.push("the cap is not recorded as the owner's decision (decided by the owner, with a date and a basis) — a cap from anyone else, a model or a request is never accepted")
  }
  const ops = input.operations ?? PROVIDER_OPERATIONS
  const acts = input.activations ?? PROVIDER_CONNECTION_ACTIVATIONS
  const rights = input.contractedRights ?? (PROVIDER_CONTRACTED_RIGHTS as Partial<Record<string, Partial<ProviderLicenseFlags>>>)
  const asked = input.providers ?? FIELD_PILOT_DESIGN.arms.map((a) => a.provider)
  const arms: FieldPilotArmVerdict[] = asked.map((provider) => {
    const arm = FIELD_PILOT_DESIGN.arms.find((a) => a.provider === provider)
    if (!arm) return { provider, operationId: null, ok: false, blockers: [`${provider} is not a pilot arm — it has no adapter or registered operation (never integrated); a quote, its terms and a reviewed adapter come first`] }
    const blockers: string[] = []
    const op = providerOperation(arm.operationId, ops)
    if (!op) blockers.push(`its operation is not registered — never callable`)
    else {
      const st = connectionState(op, acts)
      if (st.state !== "activated") blockers.push(`credential not approved: "${op.label}" is ${st.state}, not activated by the owner`)
      else if (st.activation?.decidedBy !== "owner") blockers.push(`credential not owner-approved: "${op.label}" was activated by ${String(st.activation?.decidedBy ?? "nobody").replace(/_/g, " ")}`)
      if (op.unitUsd === null || op.maxSpendUsdPerCall === null) blockers.push(`"${op.label}" has ${op.unitUsd === null ? "no known unit price" : "no per-call ceiling"} — a paid call is never guessed`)
    }
    const pub = (PROVIDER_PUBLIC_LICENSE as Readonly<Record<string, ProviderLicenseFlags | undefined>>)[provider]
    const lic = { ...(pub ?? {}), ...(rights[provider] ?? {}) } as Partial<ProviderLicenseFlags>
    for (const [flag, label] of PILOT_RIGHTS) if (lic[flag] !== "permitted") blockers.push(`the vendor has not confirmed ${label} (${lic[flag] ?? "no License row"})`)
    return { provider, operationId: arm.operationId, ok: blockers.length === 0, blockers }
  })
  if (arms.length === 0) reasons.push("no arm was asked for")
  for (const a of arms) if (!a.ok) reasons.push(`${a.provider}: ${a.blockers.join("; ")}`)
  const authorized = reasons.length === 0
  return { authorized, capUsd: authorized ? (cap as number) : null, reasons, arms }
}

/** The recorded-mortgage values of ONE answer — the county recorder's (the ground truth) or an arm's (read by the arm's reader). */
export interface PilotRecordedMortgage { lenderName: string | null; recordingDate: string | null; amountUsd: number | null }
/** How one arm's answer compares with the county record (success metric "correctness": the same lender, the same recording date,
 *  the amount within $1). Only `matches_county` is a USABLE result; every other verdict was paid for and is never counted usable. */
export type PilotCorrectness = "matches_county" | "wrong_lender" | "wrong_year" | "wrong_date" | "amount_mismatch" | "incomplete" | "no_answer" | "not_judged"

export interface FieldPilotCall {
  provider: string; tool: string; args: Record<string, unknown>; idempotencyKey: string
  /** The county recorder's values for this subject (the blinded ground-truth sample) — never a provider's answer. Absent = the call
   *  is not judged (no county source is integrated yet: the county clerk is a quote arm, FIELD_PILOT_DESIGN.quoteArms). */
  countyRecord?: PilotRecordedMortgage | null
}
/** One arm, MEASURED on this run — the figures that turn a documented price into a measured cost per correct result. */
export interface FieldPilotArmMeasure {
  provider: string
  /** Calls that reached the provider (ok, failed or outcome unknown). */
  attempts: number
  /** …that the provider answered (status ok). */
  answered: number
  /** …whose answer carried a recorded-mortgage value the arm's reader could read. */
  filled: number
  /** …that had a county record to compare against. */
  judged: number
  /** …that matched the county record (same lender, same recording date, amount within $1). */
  correct: number
  spentUsd: number
  /** Fewer than MIN_MEASURED_ATTEMPTS attempts: the figures are noise, said so — never a routing input. */
  belowMinimumAttempts: boolean
  /** THE effective-cost formula with every input MEASURED on this run: booked charge per attempt ÷ (match × fill × accuracy). An
   *  input the run could not measure (no reader, nothing judged) is UNKNOWN and so is the cost — never a guess. */
  costPerCorrectResult: FieldEffectiveCost
}
export interface FieldPilotRunResult {
  authorized: boolean
  reasons: string[]
  capUsd: number | null
  /** Calls the governed door actually let reach the transport (an ok, failed or unknown outcome). */
  reachedProvider: number
  spentUsd: number
  stoppedBecause: string | null
  results: Array<{ index: number; provider: string; status: GovernedProviderToolCallResult["status"] | "not_authorized"; detail: string; costUsd: number; injectionFlags: string[]; correctness: PilotCorrectness }>
  arms: FieldPilotArmMeasure[]
}

/** A provider (or the platform's own request ceiling) saying its quota is spent. The run STOPS: a quota is never retried around. */
const PILOT_QUOTA_EXHAUSTED = /\b(402|429)\b|quota|rate[ -]?limit|too many requests|credits? (?:are |is )?(?:exhausted|depleted|used up)|insufficient (?:credits?|balance|funds)|payment required|hard cutoff reached/i

/** PURE — one arm's recorded-mortgage answer against the county record. A value missing on either side cannot be confirmed. */
function judgeAgainstCounty(answer: PilotRecordedMortgage | null, county: PilotRecordedMortgage | null | undefined): PilotCorrectness {
  if (!county) return "not_judged"
  if (!answer || (answer.lenderName === null && answer.recordingDate === null && answer.amountUsd === null)) return "no_answer"
  const lender = (s: string | null) => (s === null ? null : s.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(n a|na|inc|llc|corp|corporation|co|fsb|the)\b/g, " ").replace(/\s+/g, " ").trim() || null)
  const day = (s: string | null) => { const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(String(s ?? "").trim()); return m ? `${m[1]}-${m[2]}-${m[3]}` : null }
  const amount = (n: number | null) => (typeof n === "number" && Number.isFinite(n) ? n : null)
  const [la, lc] = [lender(answer.lenderName), lender(county.lenderName)]
  if (la !== null && lc !== null && la !== lc) return "wrong_lender"
  const [da, dc] = [day(answer.recordingDate), day(county.recordingDate)]
  if (da !== null && dc !== null && da !== dc) return da.slice(0, 4) !== dc.slice(0, 4) ? "wrong_year" : "wrong_date"
  const [aa, ac] = [amount(answer.amountUsd), amount(county.amountUsd)]
  if (aa !== null && ac !== null && Math.abs(aa - ac) > 1) return "amount_mismatch"
  return la !== null && lc !== null && da !== null && dc !== null && aa !== null && ac !== null ? "matches_county" : "incomplete"
}

/**
 * THE BOUNDED PILOT EXECUTOR — its one surface is the connector-healing console's run button (app/actions/superadmin/
 * connector-healing.ts runFieldPilotAction, platform `providers` write capability), and it can only run after authorizeFieldPilot
 * says yes (an owner-set cap recorded as the owner's decision — blank today, so every run refuses before a call). Every call goes
 * through the ONE governed door (governProviderToolCall → runPaidEgress) with the grant's maxSpendUsd set to the cap REMAINING, so
 * an overspend is refused BEFORE the call (over_grant); a tool a provider's server advertises that no registered operation lists
 * comes back a PROPOSAL and is never called (acceptance 63). The run STOPS on: an outcome_unknown call (a timeout is reconciled,
 * never re-sent), the owner's cap, a License hold, an exhausted quota or the platform's own ceiling, and a vendor budget refusal.
 * Provider output is untrusted data: a "raise the limit" field or sentence in it is flagged and the cap does not move, and a total
 * or cost the provider reports is never booked — the booked charge is the reviewed unit price × units.
 * Wave 159 resume (G159-16): each answer is judged against the county record when the call carries one (a wrong lender or a wrong
 * year is paid for and never counted usable), and each arm is priced by THE effective-cost formula with MEASURED inputs.
 * @proofSeam scripts/wave159-h-guard.ts drives runFieldPilotCalls with counted transports (T60 / T63 / §N); production caller: runFieldPilotAction.
 */
export async function runFieldPilotCalls(a: {
  sessionBrokerageId: string | null
  calls: readonly FieldPilotCall[]
  transport: GovernedProviderToolCallRequest["transport"]
  invokedBy?: "system" | "model"
  actorUserId?: string | null
  /** The arm adapter's reader of its OWN answer (untrusted data: only these three values are read; anything else is ignored).
   *  Absent = no recorded-mortgage value is read, so fill and correctness are not measured (said so on the arm). */
  readRecordedMortgage?: (provider: string, value: unknown) => PilotRecordedMortgage | null
  /** PROOF SEAMS — production passes nothing and reads the reviewed declarations. */
  authorizationInput?: Parameters<typeof authorizeFieldPilot>[0]
  proof?: { operations?: readonly ProviderOperation[]; activations?: Readonly<Record<string, ConnectionActivation>>; contractedRights?: Partial<Record<string, Partial<ProviderLicenseFlags>>> }
}): Promise<FieldPilotRunResult> {
  const auth = authorizeFieldPilot({ ...(a.authorizationInput ?? {}), ...(a.proof?.operations ? { operations: a.proof.operations } : {}), ...(a.proof?.activations ? { activations: a.proof.activations } : {}), ...(a.proof?.contractedRights ? { contractedRights: a.proof.contractedRights } : {}) })
  const out: FieldPilotRunResult = { authorized: auth.authorized, reasons: auth.reasons, capUsd: auth.capUsd, reachedProvider: 0, spentUsd: 0, stoppedBecause: null, results: [], arms: [] }
  if (!auth.authorized || auth.capUsd === null) { out.stoppedBecause = "not authorized — nothing was called"; return out }
  const cap = auth.capUsd
  const okArms = new Map(auth.arms.filter((x) => x.ok).map((x) => [x.provider, x.operationId as string]))
  const tally = new Map<string, { attempts: number; answered: number; filled: number; judged: number; correct: number; spentUsd: number }>()
  for (let i = 0; i < a.calls.length; i++) {
    const c = a.calls[i]
    const opId = okArms.get(c.provider)
    if (!opId) { out.results.push({ index: i, provider: c.provider, status: "not_authorized", detail: `${c.provider} is not an authorized arm of this pilot`, costUsd: 0, injectionFlags: [], correctness: "not_judged" }); continue }
    const op = providerOperation(opId, a.proof?.operations ?? PROVIDER_OPERATIONS)
    const remaining = Math.max(0, Math.round((cap - out.spentUsd) * 1e6) / 1e6)
    const r = await governProviderToolCall({
      operationId: opId, sessionBrokerageId: a.sessionBrokerageId,
      // The SESSION tenant, the operation's own scopes, and the cap REMAINING — never anything a provider answer or a model said.
      grant: a.sessionBrokerageId ? { brokerageId: a.sessionBrokerageId, scopes: op?.dataScopes ?? [], maxSpendUsd: remaining, grantedBy: "owner", purpose: "tenant_record_enrichment" } : null,
      invokedBy: a.invokedBy ?? "system", correlationId: `pilot:${FIELD_PILOT_DESIGN.id}:${i}`, idempotencyKey: c.idempotencyKey,
      tool: c.tool, args: c.args, transport: a.transport, actorUserId: a.actorUserId ?? null, systemSource: "provider_field_pilot",
      operations: a.proof?.operations, activations: a.proof?.activations, contractedRights: a.proof?.contractedRights as GovernedProviderToolCallRequest["contractedRights"],
    })
    const cost = r.status === "ok" ? r.costUsd : 0
    const t = tally.get(c.provider) ?? { attempts: 0, answered: 0, filled: 0, judged: 0, correct: 0, spentUsd: 0 }
    if (r.status === "ok" || r.status === "failed" || r.status === "outcome_unknown") { out.reachedProvider++; t.attempts++ }
    let correctness: PilotCorrectness = "not_judged"
    if (r.status === "ok") {
      t.answered++
      const answer = (() => { try { return a.readRecordedMortgage ? a.readRecordedMortgage(c.provider, r.output.value) : null } catch { return null } })()
      if (answer && (answer.lenderName !== null || answer.recordingDate !== null || answer.amountUsd !== null)) t.filled++
      correctness = judgeAgainstCounty(answer, c.countyRecord)
      if (correctness !== "not_judged" && correctness !== "no_answer") t.judged++
      if (correctness === "matches_county") t.correct++
    }
    t.spentUsd = Math.round((t.spentUsd + cost) * 1e6) / 1e6
    tally.set(c.provider, t)
    out.spentUsd = Math.round((out.spentUsd + cost) * 1e6) / 1e6
    out.results.push({ index: i, provider: c.provider, status: r.status, detail: r.status === "refused" ? `${r.reason}: ${r.detail}` : r.status === "proposed" ? r.proposal.reason : r.status === "ok" ? "ok" : r.status === "failed" ? r.error : r.detail, costUsd: cost, injectionFlags: r.status === "ok" ? r.output.injectionFlags : [], correctness })
    if (r.status === "outcome_unknown") { out.stoppedBecause = "a call whose outcome is unknown (a timeout) is unreconciled — the run stops before anything else is sent; it is reconciled with the provider, never re-sent"; break }
    if (r.status === "refused" && r.reason === "over_grant") { out.stoppedBecause = "the next call would pass the owner's dollar cap — refused before the call; the run stops"; break }
    if (r.status === "refused" && r.reason === "held_license") { out.stoppedBecause = "a License hold appeared mid-run — the run stops"; break }
    if (r.status === "refused" && r.reason === "budget_refused") { out.stoppedBecause = "the vendor budget refused the call — the run stops; nothing is sent past a budget"; break }
    if (r.status === "failed" && PILOT_QUOTA_EXHAUSTED.test(r.error)) { out.stoppedBecause = "the provider's quota (or the platform's own request ceiling) is exhausted — the run stops; a quota is never retried around"; break }
    if (out.spentUsd >= cap) { out.stoppedBecause = "spend reached the owner's dollar cap"; break }
  }
  const measured = (n: number, d: number) => ({ value: d > 0 ? n / d : null, basis: "measured" as const })
  out.arms = [...tally].map(([provider, t]) => ({
    provider, ...t, belowMinimumAttempts: t.attempts < MIN_MEASURED_ATTEMPTS,
    costPerCorrectResult: fieldEffectiveCost({
      priceUsd: measured(t.spentUsd, t.attempts), unitsPerRecord: 1, chargedOn: "record_requested",
      matchRate: measured(t.answered, t.attempts),
      fillRate: a.readRecordedMortgage ? measured(t.filled, t.answered) : { value: null, basis: "measured" },
      accuracyRate: measured(t.correct, t.judged),
      freshnessPass: { value: 1, basis: "assumed" }, legallyUsable: { value: 1, basis: "published" },
    }),
  }))
  return out
}
