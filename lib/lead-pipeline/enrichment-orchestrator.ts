// lib/lead-pipeline/enrichment-orchestrator.ts
// Processes BOTH lead_id rows (Track A) and contact_id rows (Track B).
// DO NOT TOUCH: pipeline-processor.ts, peopledata-client.ts,
//               /api/cron/contact-enrichment
// (lib/vendor-tracking.ts, once on that list, is retired — survivor: lib/vendor-governance/meter-vendor.ts meterVendorSpend.)

import { createServiceClient } from '@/lib/supabase/service'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sentinelWrite } from '@/lib/kernel/write-sentinel'
import { skipTraceWithPeopleData } from '@/lib/external/peopledata-client'
import { scrubPhonesForPatch, toTenDigits } from '@/lib/compliance/phone-scrub-runner'

/** PURE — are two strings the same phone line (10-digit form, else raw digits)? Null never matches. */
function samePhoneLine(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const k = (n: string) => toTenDigits(n) ?? n.replace(/[^\d]/g, '')
  return k(a) === k(b)
}
import {
  peopleDataProfileToContactColumns, peopleDataProfileToLeadColumns, buildPeopleDataProfile,
  batchDataPropertyEnrichmentToLeadColumns, batchDataPropertyEnrichmentToContactColumns,
  versiumMortgageFactsToColumns,
  carryForwardHouseholdFinancials,
  stampFieldProvenance, withFieldProvenance, fieldProvenanceOf, peopleDataContactPointProvenance,
} from '@/lib/lead-pipeline/enrichment-column-map'
import { inferredIdentityStamps } from '@/lib/lead-pipeline/social-identity-resolve'
// Wave 151 (lane 151C): the MODULE, not the barrel (lib/vendor-governance/index.ts) — the crm page graph sits at its
// 1300-module budget and the barrel was one of its modules; lib/enrichment/contact-enrichment-core.ts:66 is the other
// importer of that barrel (lane 151C notes, Outside-lane).
import { trackVendorUsageService } from '@/lib/vendor-governance/track-vendor-usage'
import { meterVendorSpend } from '@/lib/vendor-governance/meter-vendor'
// THE ONE BATCHDATA GATE + the owner-contact provider route (wave 80B / 81B) are
// imported DYNAMICALLY at their call sites (same reason as queueContactEnrichment
// below: the rail's transports must not join this module's static graph, which
// test:compliance-scope walks).
// PURE CUT (wave 145, lane 145Z — test:proxy-graph-budget): the direct module, not the lib/kernel barrel (same export).
import { handleLeadScored } from '@/lib/kernel/lead-acquisition-handlers'
import { processKernelEvent } from '@/lib/kernel/notification-engine'
import { KernelEvent } from '@/lib/kernel/events'
import { MAX_RETRIES, enrichmentRetryOutcome, classifyEnrichmentFault, escalateConfigFaultOnce } from './enrichment-retry'
import { isContactInLiveDeal } from '@/lib/enrichment/deal-suppression'
// PURE (no server-only) — the one "which contact points are worth buying" rule (lane 93D2).
import { contactPointsToBuy } from '@/lib/enrichment/identifier-guard'
import { PEOPLEDATA_MATCH_COST_USD } from '@/lib/external/peopledata-client'
import {
  planEnrichmentLane,
  runFreeOsintLane,
  describeFreeLane,
  type FreeOsintInput,
  type FreeOsintLaneResult,
} from '@/lib/external/osint-free'
// NOTE: `queueContactEnrichment` is imported DYNAMICALLY at its call site below,
// not statically at module scope. lib/enrichment/contact-enrichment-core.ts is
/**
 * Lane 83A (wave 83, owner verbatim: "we need the richer demographics for raw leads and leads,
 * etc") — a row whose CONTACT POINTS BatchData matched still buys the PeopleData person PROFILE
 * (demographics). Reverses lane 81B's profile-skip. scripts/lead-demographics-guard.ts pins it on.
 */
export const DEMOGRAPHICS_AFTER_CONTACT_MATCH = true

// `server-only` (it holds the service client and the paid PeopleData/OSINT
// clients), and a static import here would pull that into every module graph
// that reaches this file — including the plain `tsx` guard simulators, which are
// not a server component and crash on `server-only` at load. lib/kernel/crm.ts
// already used the dynamic form for exactly this reason; these call sites were
// the inconsistency. The queue call is best-effort and already awaited/voided,
// so deferring the import costs nothing.

const BATCH_SIZE = 10

/**
 * The owner-contact lane's WORST-CASE per-record charge, PRE-FLIGHTED so the
 * budget check can never admit a call the ledger then books higher (wave 72
 * integration). Since wave 81B the route asks BatchData first ($0.07/match) and
 * PeopleData only on a miss ($0.25/match) — the pre-flight stays at the dearer
 * figure because a single row can still reach both. The ledger records the cost
 * each client actually reports.
 */
const PEOPLEDATA_UNIT_COST = PEOPLEDATA_MATCH_COST_USD

/** WAVE 159 (lane 159T, R-06 round 2) — the figure RESERVED on the queue row before the first paid leg is called: the drain's own
 *  pre-flight figure (the dearest single leg), never a new estimate. It is evidence of possible spend, overwritten by the real
 *  charge as each leg answers and by the settled total at Step 6/7; left in place by a throw, it reads as SPENT. */
const ENRICHMENT_CHARGE_RESERVATION_USD = PEOPLEDATA_UNIT_COST

type EntityType = 'lead' | 'contact'

/** Lane 87F — every paid enrichment booking names the person it was for (lead → vendor_usage_tracking.lead_id,
 *  contact → request_metadata.contactId), so lib/lead-intelligence/person-spend.ts can put it on that
 *  person's cost and lib/contact-promotion/acquisition-cost.ts can carry it through conversion. */
/** The ONE spelling of "which leg produced the contact points" (profile, ledger note, provider column). */
function contactLaneOf(via: 'v3' | 'reverse' | 'versium'): string {
  return via === 'versium' ? 'versium_contact_append' : via === 'reverse' ? 'batchdata_reverse_skip_trace' : 'batchdata_skip_trace'
}

/** Wave 100 (lane 100C) — provenance for the contact points a skip-trace / append leg supplied, through
 *  THE ONE writer (enrichment-column-map.ts::stampFieldProvenance). The reverse leg was ASKED with the
 *  row's own email, so it never stamps `email` when the row already had one (that email is not its). */
function contactPointProvenance(
  leg: { phones: string[]; emails: string[]; via: 'v3' | 'reverse' | 'versium'; person?: { firstName: string | null } | null },
  entity: Record<string, unknown>,
): Record<string, unknown> {
  const fields: string[] = []
  if (leg.phones.length > 0) fields.push('phone')
  if (leg.emails.length > 0 && !(leg.via === 'reverse' && entity.email)) fields.push('email')
  if (leg.via === 'reverse' && leg.person?.firstName && !(entity.first_name || entity.last_name)) fields.push('first_name', 'last_name')
  return stampFieldProvenance(fields, {
    source: contactLaneOf(leg.via),
    capability: leg.via === 'versium' ? 'person.enrich_contact' : 'person.skip_trace',
    purpose: leg.via === 'versium' ? 'enrichment' : 'skip_trace',
  })
}

/** Wave 159 (159G) — the stamp a re-match of an INFERRED identity lands under: the prior inference's source, capability
 *  (`person.identity_inferred`) and confidence, retrieved now. */
function inferredRestamp(prior: Record<string, Record<string, unknown>>): { source: string; capability: string; purpose: 'enrichment'; matchConfidence: string | null } {
  const first = Object.values(prior)[0] ?? {}
  return {
    source: typeof first.source === 'string' ? first.source : 'peopledata',
    capability: String(first.capability),
    purpose: 'enrichment',
    matchConfidence: typeof first.matchConfidence === 'string' ? first.matchConfidence : null,
  }
}

function personAttribution(entityType: EntityType, entityId: string): { leadId?: string; contactId?: string } {
  return entityType === 'lead' ? { leadId: entityId } : { contactId: entityId }
}

/**
 * Columns the entity read needs, per table. Two lists because leads and contacts
 * are different tables with different columns — verified live: `leads` carries
 * address/city/state/zip_code/property_zip_code/lat/lng, `contacts` carries
 * address/city/state/zip_code and has NO lat/lng. Selecting a column a table does
 * not have makes supabase-js resolve with an error, and this drain would then read
 * `entity` as missing and fail an otherwise-enrichable row.
 */
const ENTITY_COLUMNS: Record<EntityType, string> = {
  lead: 'id, first_name, last_name, email, phone, enrichment_profile, address, city, state, zip_code, property_zip_code, mailing_address, mailing_city, mailing_state, mailing_zip, mailing_address_verified, mailing_address_source, lat, lng, source, source_channel',
  // Wave 144 (lane 144E): + the provider-written profile columns (provider-dedup.ts PROVIDER_WRITTEN_PROFILE_COLUMNS) so the
  // PeopleData write can tell a GAP from a value a human stated — protectStatedValues (no silent overwrite).
  contact: 'id, first_name, last_name, email, phone, enrichment_profile, address, city, state, zip_code, mailing_address, mailing_city, mailing_state, mailing_zip, mailing_address_verified, mailing_address_source, source, source_channel, property_records, age_range, gender, occupation, education_level, home_owner_status, home_value_estimate, marital_status, household_income, net_worth_range, linkedin_url, facebook_url, twitter_url',
}

/** PURE — does this row trace back to a BatchData source? Gates the property-enrichment
 *  step below so it only spends on records BatchData's own datasets are actually about —
 *  the same posture lib/lead-pipeline/pipeline-processor.ts already uses for BatchRank
 *  (`rec.source === "batchdata_motivated" || rec.source === "expired_listing"`). */
function isBatchDataOrigin(entity: Record<string, unknown>): boolean {
  const source = String(entity.source ?? '').toLowerCase()
  const channel = String(entity.source_channel ?? '').toLowerCase()
  return source.includes('batchdata') || channel.includes('batchdata') || source === 'expired_listing'
}

/**
 * PURE. The place-keyed inputs the FREE OSINT lane can work from, preferring the
 * record's own address and falling back to the mailing address. Returns the parts
 * as-is; the free lane decides what it can ask with them.
 */
function freeLaneInputFor(entity: Record<string, unknown>): FreeOsintInput {
  const s = (v: unknown): string | null => {
    const t = (v ?? '').toString().trim()
    return t.length > 0 ? t : null
  }
  return {
    address: s(entity.address) ?? s(entity.mailing_address),
    city: s(entity.city) ?? s(entity.mailing_city),
    state: s(entity.state) ?? s(entity.mailing_state),
    zip: s(entity.zip_code) ?? s(entity.property_zip_code) ?? s(entity.mailing_zip),
  }
}

/**
 * The free lane's facts, shaped for the enrichment_profile JSONB. Deliberately
 * nested under its own `osint_free` key and using AREA-scoped field names, so a
 * downstream reader can never mistake a ZIP median for this person's home value
 * or a free geocode for a paid skip-trace fact.
 */
function freeLaneProfileBlock(free: FreeOsintLaneResult): Record<string, unknown> {
  return {
    lane: free.lane,
    cost: free.cost,
    captured_at: new Date().toISOString(),
    reachable: free.reachable,
    answered: free.answered,
    lat: free.facts.lat,
    lng: free.facts.lng,
    area_median_home_value_zip: free.facts.areaMedianHomeValueZip,
    area_median_home_value_year: free.facts.areaMedianHomeValueYear,
    area_appreciation: free.facts.areaAppreciation,
    neighborhood_amenities: free.facts.neighborhoodAmenities,
    unavailable: free.unavailable,
    // Stated on every row so nothing downstream has to remember it.
    scope_note: 'Place-keyed AREA data from keyless public sources (OSM + US Census). NOT a person record and NOT a valuation of a specific home.',
  }
}

interface QueueEntry {
  id: string
  lead_id: string | null
  contact_id: string | null
  brokerage_id: string
  status: string
  enrichment_type: string
  trigger_type: string
  retry_count: number
  max_retries: number
}

interface EnrichmentResult {
  processed: number
  succeeded: number
  failed: number
  totalCost: number
  /** Rows the FREE OSINT lane contributed to (at $0). Reported separately from
   *  `succeeded` so a caller can never read free coverage as paid coverage. */
  freeLaneRuns: number
  /** Rows where the paid person lane was REQUIRED but withheld (budget). These
   *  are NOT counted as succeeded — the person question went unanswered. */
  paidWithheld: number
}

export async function processEnrichmentQueue(
  brokerageId: string,
  /**
   * Wave 142 (lane 142D — owner: "enrichment should happen as soon as a new contact or form submission
   * comes in"): `queueEntryId` narrows the drain to the ONE row a queue writer just inserted, run
   * fire-and-forget from lib/enrichment/inline-drain.ts right after the write. Same function, same gates,
   * same ledger — the cron call (no option) stays the batch backstop for whatever the inline run left.
   * `supabase` is the client seam the two queue writers already have (`params.supabase ?? createServiceClient()`)
   * so a proof can run THIS function over an in-memory client; the app always passes none.
   */
  opts: { queueEntryId?: string; supabase?: SupabaseClient<any, any, any> } = {},
): Promise<EnrichmentResult> {
  const supabase = opts.supabase ?? createServiceClient()
  const result: EnrichmentResult = {
    processed: 0,
    succeeded: 0,
    failed: 0,
    totalCost: 0,
    freeLaneRuns: 0,
    paidWithheld: 0,
  }

  // Fetch pending batch (or the one named row — tenant predicate UNCONDITIONAL either way)
  let queueQuery = supabase
    .from('lead_enrichment_queue')
    .select('id, lead_id, contact_id, brokerage_id, status, enrichment_type, trigger_type, retry_count, max_retries')
    .eq('brokerage_id', brokerageId)
    .eq('status', 'pending')
    .lt('retry_count', MAX_RETRIES)
  if (opts.queueEntryId) queueQuery = queueQuery.eq('id', opts.queueEntryId)
  const { data: entries, error: fetchError } = await queueQuery
    .order('queued_at', { ascending: true })
    .limit(opts.queueEntryId ? 1 : BATCH_SIZE)

  if (fetchError) {
    console.error('[enrichment-orchestrator] Failed to fetch queue:', fetchError.message)
    return result
  }
  if (!entries || entries.length === 0) return result
  // WAVE 159 round Z (ZD1, P20): THIS brokerage's measured contact-provider yield, read at most once per drain (Step 5).
  let contactYieldMemo: Promise<import('@/lib/ai-isa/property-lookup-rail').ContactYieldReading> | null = null

  for (const entry of entries as QueueEntry[]) {
    result.processed++

    // Guard: a row must reference a lead or a contact to be enrichable here.
    // Raw-record rows (both null) are enriched inline by the pipeline, not via
    // this queue — fail them with a clear reason instead of looping retries.
    if (!entry.lead_id && !entry.contact_id) {
      const { error: guardErr } = await supabase
        .from('lead_enrichment_queue')
        .update({ status: 'failed', error_message: 'No lead_id or contact_id to enrich' })
        .eq('id', entry.id)
      if (guardErr) console.error(`[enrichment-orchestrator] queue ${entry.id} fail-mark refused:`, guardErr.message)
      result.failed++
      continue
    }

    // Step 1: CLAIM (pending → processing), COUNTED (lane 88F). This was a bare update
    // whose result was dropped: a refusal left the row 'pending' while the paid lanes ran
    // anyway, and a concurrent drain could run the same row twice. Only the run that moves
    // it out of 'pending' works it; a refused claim is a failure, a lost race is a skip.
    const { data: claimed, error: claimErr } = await supabase
      .from('lead_enrichment_queue')
      .update({ status: 'processing' })
      .eq('id', entry.id)
      .eq('status', 'pending')
      .select('id')
    if (claimErr) {
      console.error(`[enrichment-orchestrator] queue ${entry.id} claim refused:`, claimErr.message)
      result.failed++
      continue
    }
    if ((claimed ?? []).length === 0) continue

    // Step 2: Determine entity type
    const entityType: EntityType = entry.lead_id ? 'lead' : 'contact'
    const entityId = (entry.lead_id ?? entry.contact_id) as string

    // ── Step 2a: THE OWNER'S SUPPRESSION RULE ────────────────────────────────
    // "…but not if they have an active listing or an active transaction; just
    // before or after." This is the LAST gate before money is spent, and it is
    // re-asked here even though the queue writer already asked it: a contact can
    // sign a listing agreement or go under contract between being queued and
    // being drained, and the drain runs on a 15-minute cron.
    //
    // Only CONTACTS are checked. A `leads` row is by definition pre-contact —
    // leads.id and contacts.id are disjoint id spaces, so passing a lead id to a
    // contact-keyed predicate would ask a question about the wrong row.
    //
    // isContactInLiveDeal FAILS CLOSED: an unreadable listings/transactions read
    // returns "in a live deal", so a broken read stops spend instead of
    // releasing it.
    if (entityType === 'contact') {
      const verdict = await isContactInLiveDeal({
        contactId: entityId,
        brokerageId,
        supabase,
      })
      if (verdict.inLiveDeal) {
        // NOT a failure and NOT a retry — the contact is simply not eligible
        // right now. 'skipped' keeps it out of the retry ladder (which would
        // otherwise burn its three attempts against a deal that lasts weeks) and
        // the create-time / deal-ended triggers will re-queue it once the deal
        // ends.
        const { error: skipErr } = await supabase
          .from('lead_enrichment_queue')
          .update({
            status: 'skipped',
            error_message: `Suppressed — contact is in a live ${verdict.reason ?? 'deal'}`
              + (verdict.error ? ` (${verdict.error})` : ''),
            completed_at: new Date().toISOString(),
          })
          .eq('id', entry.id)
        if (skipErr) console.error(`[enrichment-orchestrator] queue ${entry.id} suppression skip-mark refused:`, skipErr.message)
        continue
      }
    }

    // ── Step 2b: LIFE-CHANGE re-checks are a different job ───────────────────
    // A row queued with enrichment_type 'osint_profile' asks "what changed?",
    // not "who is this?" — it must NOT buy a PeopleData record. Routed to the
    // OSINT-only checker instead of falling through into the skip-trace path.
    //
    // 'osint_profile' is not a token invented for this branch: it is one of the
    // five values lead_enrichment_queue_enrichment_type_check admits
    // (skip_trace | property_match | phone_validation | osint_profile |
    // duplicate_check, verified live), and it is the one that describes an OSINT
    // search. A made-up 'life_change' would have been rejected by the constraint
    // and the row would have vanished on insert — and, because the drain filters
    // on values the column can hold, nothing here would ever have run.
    if (entityType === 'contact' && entry.enrichment_type === 'osint_profile') {
      const check = await (await import("@/lib/enrichment/contact-enrichment-core")).runLifeChangeCheck({
        contactId: entityId,
        brokerageId,
        supabase,
        trigger: entry.trigger_type,
      })
      const { error: lifeMarkErr } = await supabase
        .from('lead_enrichment_queue')
        .update({
          status: check.success ? 'completed' : 'failed',
          error_message: check.error ?? null,
          enrichment_results: { changes_found: check.changesFound, skipped: check.skipped ?? null },
          completed_at: new Date().toISOString(),
        })
        .eq('id', entry.id)
      if (lifeMarkErr) console.error(`[enrichment-orchestrator] queue ${entry.id} life-change completion refused:`, lifeMarkErr.message)
      if (check.success) result.succeeded++
      else result.failed++
      continue
    }

    // WAVE 159 (lane 159T, R-06 round 2) — CHARGE EVIDENCE A LATER THROW CANNOT SKIP. Declared OUTSIDE the try so the catch
    // below sees them. `chargeReserved`: a reservation was written on this queue row BEFORE the first paid leg was called
    // (reserveChargeOnRow). `chargedSoFar`: what the paid legs have reported, written to the row as each one answers
    // (recordChargeOnRow) — before any result processing. A throw anywhere after the reservation leaves `enrichment_cost > 0` on
    // the row, which the queue writers (identifier-guard.ts) read as SPENT: an abandoned reservation counts as bought until proven
    // otherwise, and the catch makes it terminal and operator-visible, never a silent retry that buys again.
    let chargeReserved = false
    let chargedSoFar = 0
    const recordChargeOnRow = async (amount: number, leg: string): Promise<void> => {
      if (!(amount > 0)) return
      chargedSoFar = Math.round((chargedSoFar + amount) * 10000) / 10000
      const { error: chargeErr } = await supabase.from('lead_enrichment_queue')
        .update({ enrichment_cost: chargedSoFar, enrichment_results: { charge: 'recorded', leg, recorded_usd: chargedSoFar } }).eq('id', entry.id)
      // The reservation already on the row keeps it counted as spent; the refusal is SAID.
      if (chargeErr) console.error(`[enrichment-orchestrator] queue ${entry.id} charge evidence (${leg} $${amount}) refused — the reservation stands:`, chargeErr.message)
    }

    try {
      // Step 3: Fetch entity
      const table = entityType === 'lead' ? 'leads' : 'contacts'
      const { data: entity, error: entityError } = await supabase
        .from(table)
        .select(ENTITY_COLUMNS[entityType])
        .eq('id', entityId)
        .single<Record<string, any>>()

      if (entityError || !entity) {
        throw new Error(`Entity not found in ${table}: ${entityId}${entityError ? ` (${entityError.message})` : ''}`)
      }

      // ── Step 4: PROVIDER SELECTION — "there is a free osint selection" ─────
      //
      // Two lanes answer DIFFERENT questions, so the router asks what the ROW
      // needs, not which vendor anyone prefers (see the boundary written out at
      // the top of lib/external/osint-free.ts):
      //   • FREE (keyless OSM + US Census) — place-keyed facts: geocode,
      //     neighbourhood amenities, ZIP-level ACS median value + its direction.
      //   • PAID (PeopleData) — person-keyed facts: identity, contact points,
      //     demographics. No free source in this lane holds any of them.
      //
      // FREE RUNS FIRST AND ALWAYS, whenever the record has address parts: the
      // address-derived facts must never be bought. The paid call is then
      // pre-flighted against the brokerage's vendor budget, which this drain
      // never did — it metered spend AFTER the fact and would happily run a
      // batch past an exhausted cap.
      //
      // checkVendorBudget is imported DYNAMICALLY for the reason stated at the
      // top of this file: lib/vendor-governance/budget-gate.ts is `server-only`
      // and a static import here would crash the plain-tsx guard simulators that
      // reach this module. WAVE 159 (round QZ, lane QD — EV-SPEND-01): it is asked
      // FAIL CLOSED here (failClosed): this verdict opens the PAID lanes only, so an
      // unreadable tier or spend ledger, or a tenant with no approved cap, means no
      // paid call — the FREE lane below still runs, so enrichment is never stopped.
      const { checkVendorBudget } = await import('@/lib/vendor-governance/budget-gate')
      const budget = await checkVendorBudget({ brokerageId, addCost: PEOPLEDATA_UNIT_COST, failClosed: true })

      const freeInput = freeLaneInputFor(entity)
      const plan = planEnrichmentLane({
        enrichmentType: entry.enrichment_type,
        input: freeInput,
        paidAllowed: budget.allowed,
        paidBlockedReason: budget.allowed
          ? null
          : budget.refusal
            ? `paid enrichment held — ${budget.refusal}`
            : `brokerage vendor budget exhausted ($${budget.spent.toFixed(2)} of $${budget.budget.toFixed(2)} this month)`,
      })

      // Step 4a: FREE LANE — zero cost, no key, runs before any spend.
      let free: FreeOsintLaneResult | null = null
      if (plan.free.run) {
        free = await runFreeOsintLane(freeInput, plan.free.answers)
        result.freeLaneRuns++

        // Metered as FREE. VENDOR_PRICING['osint_free'].costPerUnit is 0, so this
        // records the work without adding a cent to the ledger checkVendorBudget
        // reads. Without that pricing row normalizeVendorCost would have applied
        // its $0.01/unit unknown-vendor fallback and invented spend.
        const connectorCalls = free.connectors.filter((c) => c.outcome !== 'not_attempted').length
        if (connectorCalls > 0) {
          await trackVendorUsageService({
            vendor: 'osint_free',
            systemSource: 'enrichment',
            unitCount: connectorCalls,
            brokerageId,
            ...(entityType === 'lead' ? { leadId: entityId } : { contactId: entityId }),
            metadata: {
              lane: 'osint_free',
              cost: 0,
              queueEntryId: entry.id,
              enrichmentType: entry.enrichment_type,
              answered: free.answered,
              unavailable: free.unavailable,
            },
          })
        }

        // Persist what the free lane found, on its own terms. leads.lat/lng are
        // real columns nothing else in the pipeline fills; contacts have neither,
        // so the free geocode lands only in the profile block there.
        const freeBlock = freeLaneProfileBlock(free)
        const existingProfile = (entity.enrichment_profile ?? {}) as Record<string, unknown>
        const freePatch: Record<string, unknown> = {
          enrichment_profile: { ...existingProfile, osint_free: freeBlock },
        }
        if (entityType === 'lead' && free.facts.lat != null && free.facts.lng != null
            && entity.lat == null && entity.lng == null) {
          freePatch.lat = free.facts.lat
          freePatch.lng = free.facts.lng
        }
        const { error: freeWriteError } = await supabase.from(table).update(freePatch).eq('id', entityId)
        if (freeWriteError) {
          console.warn('[enrichment-orchestrator] free-lane write failed:', freeWriteError.message)
        }
        // Keep the in-memory copy in step with the row so the paid write below
        // merges onto the free block instead of overwriting it.
        entity.enrichment_profile = freePatch.enrichment_profile
      }

      // Step 4b: FREE-ONLY ROWS TERMINATE HERE. A 'property_match' row asks an
      // address question; escalating it to a person provider would buy the wrong
      // answer. The row closes on the free lane's own honesty — completed when it
      // ANSWERED, retried when its providers were UNREACHABLE (a keyless provider
      // being down is not a finding about the record).
      if (!plan.paid.required) {
        if (!plan.free.run) {
          throw new Error(`No lane serves enrichment_type '${entry.enrichment_type}' for this record — ${plan.free.reason}`)
        }
        const laneNote = describeFreeLane(free!)
        if (free!.answered.length > 0) {
          // supabase-js RESOLVES a failed write — destructure `error`. A silently
          // failed status write leaves the row stuck in 'processing' forever, which
          // the drain's `status = 'pending'` fetch will never pick up again.
          const { error: closeError } = await supabase
            .from('lead_enrichment_queue')
            .update({
              status: 'completed',
              enrichment_cost: 0,
              enrichment_results: {
                lane: plan.label,
                person_enrichment: 'not_applicable',
                free_osint: freeLaneProfileBlock(free!),
                note: laneNote,
              },
              error_message: free!.unavailable.length ? laneNote : null,
              completed_at: new Date().toISOString(),
            })
            .eq('id', entry.id)
          if (closeError) {
            console.error('[enrichment-orchestrator] free-lane queue close failed:', closeError.message)
          }
          result.succeeded++
        } else {
          // Classify like the top-level catch (~:1034): a free-lane provider that is
          // simply unreachable/keyless is transient (retry later), but a provider
          // refusing on the SAME account-config signature (token ability missing /
          // provisioning required) is a config fault and must terminalize + escalate
          // once rather than burn MAX_RETRIES against a wall that will not move.
          const freeLaneFault = classifyEnrichmentFault(laneNote)
          if (freeLaneFault === "config") {
            await escalateConfigFaultOnce(supabase, {
              brokerageId,
              vendor: plan.label,
              errorMessage: laneNote,
            })
          }
          const { nextRetry, isFinal, status } = enrichmentRetryOutcome(entry.retry_count, entry.max_retries ?? MAX_RETRIES, freeLaneFault)
          const { error: retryError } = await supabase
            .from('lead_enrichment_queue')
            .update({
              retry_count: nextRetry,
              status,
              enrichment_cost: 0,
              enrichment_results: { lane: plan.label, person_enrichment: 'not_applicable', free_osint: freeLaneProfileBlock(free!) },
              error_message: laneNote,
            })
            .eq('id', entry.id)
          if (retryError) {
            console.error('[enrichment-orchestrator] free-lane queue retry write failed:', retryError.message)
          }
          if (isFinal) {
            await sentinelWrite(supabase, supabase.from('automation_errors').insert({
              brokerage_id: brokerageId,
              workflow_name: 'enrichment_processor',
              lead_id: entityType === 'lead' ? entityId : null,
              error_message: `Free OSINT lane produced nothing after max retries — ${laneNote}`,
              context_json: JSON.stringify({ entityType, entityId, queueEntryId: entry.id, lane: plan.label, reason: free!.reachable ? 'no_data' : 'provider_unavailable' }),
              status: 'open',
              severity: 'low',
            }), { table: 'automation_errors', flow: 'enrichment_final_retry_escalation', brokerageId, reason: 'ops escalation row; the queue row already carries the terminal status and message' })
          }
          result.failed++
        }
        continue
      }

      // Step 4c: PAID LANE WITHHELD. The person question is REQUIRED for this row
      // and the budget says no. Whatever the free lane found is already persisted,
      // but this row is NOT complete and must never be counted as such — a partial
      // place-keyed result presented as a finished enrichment is the failure mode
      // this whole selection exists to prevent. 'skipped' keeps it out of the retry
      // ladder (retrying against an exhausted cap just burns the three attempts);
      // the create-time and persona-drift triggers re-queue it later.
      if (!plan.paid.run) {
        const { error: withheldError } = await supabase
          .from('lead_enrichment_queue')
          .update({
            status: 'skipped',
            enrichment_cost: 0,
            enrichment_results: {
              lane: plan.free.run ? 'osint_free' : 'none',
              person_enrichment: 'withheld_budget',
              // Lane 82B — the person-keyed questions left UNANSWERED by the withheld paid lane.
              withheld_answers: plan.paid.answers,
              free_osint: free ? freeLaneProfileBlock(free) : null,
              note: plan.paid.reason,
            },
            error_message: `${plan.paid.reason}${free ? ` — ${describeFreeLane(free)}` : ''}`,
            completed_at: new Date().toISOString(),
          })
          .eq('id', entry.id)
        if (withheldError) {
          console.error('[enrichment-orchestrator] budget-withheld queue write failed:', withheldError.message)
        }
        result.paidWithheld++
        continue
      }

      // Step 4d: Validate identifier for the PAID person call
      const hasIdentifier = entity.first_name || entity.phone || entity.email
      if (!hasIdentifier) {
        throw new Error('No identifier (first_name, phone, or email) available for skip trace')
      }

      // ── Step 5: OWNER-CONTACT PROVIDER ROUTE — cheapest adequate provider FIRST ──
      // (wave 81 lane B, owner verbatim: "make sure that peoplesearch and batchdata
      // don't overlap and if they do then search which one is cheaper, then use that
      // one"). The ONE overlap is phone/email append. BatchData V3 skip trace bills
      // $0.07 per matched record (DNC/TCPA flags inline); PeopleData bills $0.25 per
      // match. lib/ai-isa/property-lookup-rail.ts::resolveContactProviderRoute picks
      // the order from what THIS record carries: a property address → BatchData first,
      // PeopleData ONLY when BatchData returns nothing; no address → PeopleData (the
      // only provider that can be asked by name/email/phone). Before this wave the
      // order was the reverse (PeopleData first, BatchData as the no-match fallback),
      // which paid the dearer provider on every address-bearing row.
      // 81B had a row BatchData matched skip the PeopleData person profile (cost-down), which left
      // the persona builder without demographics for every address-bearing lead. REVERSED in lane
      // 83A (owner verbatim, wave 83: "we need the richer demographics for raw leads and leads,
      // etc") — see DEMOGRAPHICS_AFTER_CONTACT_MATCH at Step 5b below.
      // DEDUP FIRST (wave 159 round Z, ZD1 — moved above the route so the measured-yield read below is never made for a
      // record that buys nothing). Wave 93 (lane 93D2 — found live): a CONTACT that already carries an email buys no
      // contact point — no Versium phone append, no BatchData skip/reverse trace. The walk saw an
      // email-only buyer queued for a phone lookup. Same rule the queue writer records
      // (contactPointsToBuy). Leads keep their own route (93B2: Versium asks a lead for email only).
      // PeopleData demographics below are not contact points and are unaffected.
      // THE MISSING-FIELD FILTER on the live owner_contact ladder (wave 150, lane 150Z — lane 150HIAB Still open 1; the
      // rule lib/providers/provider-scorecard.ts planProviderWaterfall states: "nothing is missing — no provider is asked").
      // A LEAD needs only an email (email + direct mail, never SMS/voice — 93B2), so a lead that already holds one buys
      // no contact point either: before this, every lead was traced (BatchData / PeopleData phones it never uses).
      const leadMissingEmail = !String(entity.email ?? '').trim()
      const contactPointLegs = entityType === 'lead' ? leadMissingEmail : contactPointsToBuy({ email: entity.email, phone: entity.phone }).length > 0
      if (!contactPointLegs) console.info('[enrichment-orchestrator] contact already has an email — no contact-point purchase')
      const { resolveBatchDataAccess, resolveContactProviderRoute, runVersiumContactLeg, licensedContactRoute, measureContactProviderYield, rankContactRouteByMeasuredYield } = await import('@/lib/ai-isa/property-lookup-rail')
      const propertyStreet = (entity.address as string | null) ?? (entity.mailing_address as string | null) ?? null
      const entityCity = (entity.city as string | null) ?? (entity.mailing_city as string | null) ?? null
      const entityState = (entity.state as string | null) ?? (entity.mailing_state as string | null) ?? null
      const entityZip = (entity.zip_code as string | null) ?? (entity.mailing_zip as string | null) ?? null
      const licensedRoute = licensedContactRoute(resolveContactProviderRoute({ // wave 156 (156G): the platform-paid route walks LICENSED providers only (dormant survivors are never a failover target)
        hasName: !!(entity.first_name || entity.last_name),
        hasPropertyAddress: !!propertyStreet,
        hasEmailOrPhone: !!(entity.email || entity.phone),
        hasProfileUrl: false,
        hasLocation: !!((entityCity && entityState) || entityZip),
      }))
      // WAVE 159 round Z (ZD1, PUNCHLIST P20 — the lead half): the SAME licensed route, its Versium / BatchData overlap ordered
      // by THIS brokerage's measured yield — cost per verified field, then per converted Contact, from its own provider-cost
      // ledger (vendor_usage_tracking) and the leads that ledger names (property-lookup-rail.ts rankContactRouteByMeasuredYield).
      // Read once per drain, only when a contact point is being bought and both overlapping providers are licensed on the route;
      // below the sample floor or on a refused read the documented price order stands, and the reason says which.
      // Wave 159 (round QZ, lane QD): the measurement is read whenever TWO OR MORE of the overlapping paid providers (Versium,
      // Datafiniti once licensed, BatchData) are on the licensed route — the ranking reorders only among them.
      const rankable = licensedRoute.providers.filter((p) => p === 'versium' || p === 'datafiniti' || p === 'batchdata').length
      const routeByYield = rankContactRouteByMeasuredYield(
        licensedRoute,
        contactPointLegs && rankable >= 2
          ? await (contactYieldMemo = contactYieldMemo ?? measureContactProviderYield(supabase, brokerageId))
          : null,
      )
      const route = routeByYield.route
      console.info('[enrichment-orchestrator] owner-contact route:', route.providers.join(' → ') || 'none', '—', route.reason)

      // The CONTACT-POINTS answer, whichever provider gave it (the name is historical — BatchData was
      // the first provider before wave 93; `via` says which leg answered).
      let batchDataFallback: {
        phones: string[]
        emails: string[]
        /** Set on the REVERSE leg (person-keyed row): who the phone/email resolved to (name-checked). */
        person?: { firstName: string | null; lastName: string | null } | null
        via: 'v3' | 'reverse' | 'versium'
      } | null = null
      let batchDataFallbackCost = 0
      // Wave 93 (93B3): the Versium demographic profile bought on a contact hit (PDL's vocabulary).
      let versiumDemographics: Record<string, any> | null = null
      // Wave 96 (lane 96B): provenance per field the Versium leg returned (source, retrievedAt,
      // matchConfidence) — written into enrichment_profile.field_provenance beside the values.
      let versiumFieldProvenance: Record<string, unknown> = {}

      // WAVE 159 (R-06 round 2) — RESERVE BEFORE ANY PAID LEG IS CALLED. Evidence first, money second: the row says
      // "a charge may be made" before the provider is asked, so no throw after this point can leave a charged row reading $0.
      // A reservation that cannot be written means NO paid call (a paid call that cannot leave its evidence is not made) —
      // thrown into the catch below, which retries on the ladder because nothing was reserved or charged.
      if (route.providers.length > 0) {
        const { error: reserveErr } = await supabase.from('lead_enrichment_queue')
          // Wave 159 (round QZ, lane QD): the SOURCE DECISION is persisted whole — the order walked, whether measurement or the
          // owner order decided it and why, and every provider the route table named but skipped with its reason (Datafiniti
          // while its licensing is pending) — so the outcome written later sits beside the decision that produced it.
          .update({ enrichment_cost: ENRICHMENT_CHARGE_RESERVATION_USD, enrichment_results: { charge: 'reserved', reserved_usd: ENRICHMENT_CHARGE_RESERVATION_USD, route: route.providers.join('>'), route_order: routeByYield.measured ? 'measured_yield' : 'documented_price', route_why: routeByYield.why, route_skipped: (licensedRoute.skipped ?? []).map((x) => ({ provider: x.provider, reason: x.reason })) } })
          .eq('id', entry.id)
        if (reserveErr) throw new Error(`charge reservation refused — no paid call made: ${reserveErr.message}`)
        chargeReserved = true
      }

      // ── Step 5-pre: VERSIUM FIRST (wave 93, lane 93B2 — owner cost decision: "Versium first for
      // owner/person email+phone append, People Data Labs only when Versium misses"). The route names
      // Versium first whenever it can be asked; the leg asks only for what this person is missing (a
      // lead: email only), books vendor "versium" with answered_by, and on a hit BatchData is not asked
      // at all. Unconfigured → skipped, and the BatchData → PeopleData chain below runs as before.
      if (contactPointLegs && route.providers[0] === 'versium') {
        const v = await runVersiumContactLeg({
          brokerageId, stage: entityType === 'lead' ? 'lead' : 'contact',
          identity: {
            firstName: (entity.first_name as string | null) ?? null, lastName: (entity.last_name as string | null) ?? null,
            email: (entity.email as string | null) ?? null, phone: (entity.phone as string | null) ?? null,
            address: propertyStreet, city: entityCity, state: entityState, zip: entityZip,
          },
          hasEmail: !!entity.email, hasPhone: !!entity.phone,
          systemSource: 'skip_trace',
          metadata: { entityType, entityId, queueEntryId: entry.id, route: route.providers.join('>') },
          attribution: personAttribution(entityType, entityId),
          // Wave 93 (93B3): the categories this person's profile already carries are not re-bought.
          existingProfile: (entity.enrichment_profile as Record<string, unknown> | null) ?? null,
        })
        batchDataFallbackCost += v.cost
        await recordChargeOnRow(v.cost, 'versium') // R-06: evidence as the provider answers, before its result is processed
        versiumDemographics = v.demographicsProfile
        versiumFieldProvenance = v.fieldProvenance
        if (v.answered) batchDataFallback = { phones: v.phones, emails: v.emails, via: 'versium' }
        else if (v.skipped) console.info('[enrichment-orchestrator] versium contact append skipped:', v.skipped)
      }
      // Captured (not just logged) so the Step 7 no-match path below can classify it
      // instead of always defaulting to "transient" — a BatchData token/provisioning
      // refusal here is the SAME config fault the top-level catch (~:1034) escalates.
      let batchDataFallbackErrorMessage: string | null = null
      // THE ONE BATCHDATA GATE (wave 80 lane B): purpose "skip_trace" through
      // lib/ai-isa/property-lookup-rail.ts::resolveBatchDataAccess (tier ≠ off — the
      // platform-wide monthly cap; the tenant on-market opt-in does not apply to a skip
      // trace). Refused → falls through to PeopleData (when the route admits it) or to
      // the Step 7 no-match handling below.
      const skipTraceAccess = !batchDataFallback && contactPointLegs && route.providers.includes('batchdata') && process.env.BATCHDATA_API_KEY
        ? await resolveBatchDataAccess({ brokerageId, purpose: 'skip_trace' })
        : null
      if (skipTraceAccess && !skipTraceAccess.allowed) {
        console.info('[enrichment-orchestrator] batchdata skip trace skipped:', skipTraceAccess.reason)
      }
      if (skipTraceAccess?.allowed && route.capability === 'reverse_contact') {
        // ── PERSON-KEYED ROW (no property address, a phone/email): the REVERSE skip trace
        // (wave 82 lane A, owner: "build a reverse skip trace wrapper") — $0.07/match through
        // the ONE wrapper lib/enrichment/reverse-skip-trace.ts, handed the gate verdict above so
        // the gate runs once. The wrapper books its own platform-ledger row; `peopleData: null`
        // because Step 5b below is this drain's PeopleData leg (it builds the rich profile).
        const { reverseSkipTracePerson } = await import('@/lib/enrichment/reverse-skip-trace')
        const rev = await reverseSkipTracePerson({
          brokerageId, ref: entityId,
          firstName: (entity.first_name as string | null) ?? null,
          lastName: (entity.last_name as string | null) ?? null,
          phone: (entity.phone as string | null) ?? null,
          email: (entity.email as string | null) ?? null,
          city: (entity.city as string | null) ?? (entity.mailing_city as string | null) ?? null,
          state: (entity.state as string | null) ?? (entity.mailing_state as string | null) ?? null,
        }, { access: skipTraceAccess, peopleData: null, metadata: { entityType, entityId, queueEntryId: entry.id }, attribution: personAttribution(entityType, entityId) })
        batchDataFallbackCost += rev.costUsd
        await recordChargeOnRow(rev.costUsd, 'batchdata_reverse')
        if (rev.status === 'matched' && rev.provider === 'batchdata') {
          batchDataFallback = { phones: rev.phones, emails: rev.emails, person: rev.person, via: 'reverse' }
        } else if (rev.status !== 'matched') {
          console.info('[enrichment-orchestrator] reverse skip trace miss:', rev.reason)
        }
      } else if (skipTraceAccess?.allowed) {
        let v3Cost = 0
        try {
          const { skipTraceBatchDataV3Batch } = await import('@/lib/external/batchdata-client')
          const { matches, cost: btCost } = await skipTraceBatchDataV3Batch([{
            ref: entityId,
            firstName: (entity.first_name as string | null) ?? undefined,
            lastName: (entity.last_name as string | null) ?? undefined,
            address: propertyStreet ?? undefined,
            city: (entity.city as string | null) ?? (entity.mailing_city as string | null) ?? undefined,
            state: (entity.state as string | null) ?? (entity.mailing_state as string | null) ?? undefined,
            zip: (entity.zip_code as string | null) ?? (entity.mailing_zip as string | null) ?? undefined,
          }])
          v3Cost = btCost
          batchDataFallbackCost += btCost
          await recordChargeOnRow(btCost, 'batchdata_v3')
          const m = matches[0]
          if (m?.matched) batchDataFallback = { phones: m.phones, emails: m.emails, via: 'v3' }
        } catch (e) {
          batchDataFallbackErrorMessage = e instanceof Error ? e.message : String(e)
          console.warn('[enrichment-orchestrator] batchdata skip trace failed (non-blocking):', e)
        }
        if (v3Cost > 0) {
          // PLATFORM LEDGER (vendor_usage_tracking) at the REAL cost the client reported —
          // never a unitCount the normalizer prices at VENDOR_PRICING.batchdata's $0.50
          // motivated-seller rate (a 7× overstatement that tripped the platform cap early).
          await meterVendorSpend({
            vendorName: 'batchdata',
            usageType: 'skip_trace',
            cost: v3Cost,
            brokerageId,
            systemSource: 'skip_trace',
            metadata: { entityType, entityId, queueEntryId: entry.id, result: batchDataFallback ? 'matched' : 'no_match', route: route.providers.join('>') },
            attribution: personAttribution(entityType, entityId),
          })
        }
      }

      // ── Step 5-post: VERSIUM AS THE FALLBACK (wave 159 round Z, ZD1, P20). Reached only when THIS brokerage's measured yield put
      // BatchData first (routeByYield above) and BatchData returned nothing — a miss, its monthly cap refused, no key, or a failed
      // call. The SAME leg and request as Step 5-pre, inside its own budget gate (runVersiumContactLeg → checkVendorBudget); on the
      // documented order Versium already ran first and this block is never reached.
      if (contactPointLegs && !batchDataFallback && route.providers[0] !== 'versium' && route.providers.includes('versium')) {
        const v = await runVersiumContactLeg({ // the same request as Step 5-pre (the leg asks only for what this person is missing)
          brokerageId, stage: entityType === 'lead' ? 'lead' : 'contact',
          identity: {
            firstName: (entity.first_name as string | null) ?? null, lastName: (entity.last_name as string | null) ?? null,
            email: (entity.email as string | null) ?? null, phone: (entity.phone as string | null) ?? null,
            address: propertyStreet, city: entityCity, state: entityState, zip: entityZip,
          },
          hasEmail: !!entity.email, hasPhone: !!entity.phone,
          systemSource: 'skip_trace',
          metadata: { entityType, entityId, queueEntryId: entry.id, route: route.providers.join('>') },
          attribution: personAttribution(entityType, entityId),
          // Wave 93 (93B3): the categories this person's profile already carries are not re-bought.
          existingProfile: (entity.enrichment_profile as Record<string, unknown> | null) ?? null,
        })
        batchDataFallbackCost += v.cost
        await recordChargeOnRow(v.cost, 'versium')
        versiumDemographics = v.demographicsProfile
        versiumFieldProvenance = v.fieldProvenance
        if (v.answered) batchDataFallback = { phones: v.phones, emails: v.emails, via: 'versium' }
        else if (v.skipped) console.info('[enrichment-orchestrator] versium contact append (fallback) skipped:', v.skipped)
      }

      // Step 5b: PeopleData. Two jobs, one call:
      //   • CONTACT POINTS when BatchData found nothing (or could not be asked) — as before;
      //   • the DEMOGRAPHIC PROFILE (age / cohort, gender, household, occupation, salary band,
      //     education, interests, location history) even AFTER a BatchData match — lane 83A reversal
      //     of the 81B profile-skip (DEMOGRAPHICS_AFTER_CONTACT_MATCH). BatchData returns contact
      //     points only; PeopleData is the only provider in the drain that answers "who is this
      //     person". Asked with BatchData's phone/email when the row had none (better match rate).
      // COST, platform-paid: +PEOPLEDATA_MATCH_COST_USD ($0.25) per MATCHED person on top of the
      // $0.07 BatchData match (≈ $0.32 per fully-enriched person); a PDL no-match is $0. Booked on
      // vendor_usage_tracking at Step 6c (peopledata) beside the BatchData row booked above.
      const name = [entity.first_name, entity.last_name].filter(Boolean).join(' ') || undefined
      // Wave 93 (lane 93B2): PeopleData is asked ONLY AFTER A VERSIUM MISS. A Versium hit ends the
      // chain (owner cost decision: "People Data Labs only when Versium misses"); the lane-83A
      // demographics-after-match leg still follows a BatchData match, which itself is reached only after
      // Versium missed (or could not be asked). PDL stays the person-profile provider for the explicit
      // profile doors (quick actions, deal investigator, contact enrichment core).
      const askPeopleData = route.providers.includes('peopledata')
        && (!batchDataFallback || (DEMOGRAPHICS_AFTER_CONTACT_MATCH && batchDataFallback.via !== 'versium'))
      const { data: enriched, cost } = askPeopleData
        ? await skipTraceWithPeopleData({
            capability: 'owner_contact', // wave 157 (157K, D04): the drain's contact failover (reached only on a licensed route) — redundant (Versium)
            name,
            phone: (entity.phone ?? batchDataFallback?.phones[0]) ?? undefined,
            email: (entity.email ?? batchDataFallback?.emails[0]) ?? undefined,
            // Lane 84C — PDL admits a NAME only beside a location qualifier (locality/region/location);
            // without it a name-only lead could never match. Same rule as pipeline-processor.ts.
            address: [entity.city ?? entity.mailing_city, entity.state ?? entity.mailing_state].filter(Boolean).join(', ') || undefined,
          }).catch((e) => {
            // After a BatchData match a PDL failure must not undo the match — fall through to the
            // BatchData write below. Without a match it is the drain's own error, as before.
            if (batchDataFallback) { console.warn('[enrichment-orchestrator] PeopleData demographics call failed (BatchData match kept):', e); return { data: null, cost: 0 } }
            throw e
          })
        : { data: null, cost: 0 }
      await recordChargeOnRow(cost, 'peopledata')

      // Contact points: BatchData's matched (cheaper, DNC/TCPA-flagged) lines lead; PeopleData's
      // extras follow; the same scrub below elects the clean primary. The reverse leg was asked with
      // the row's own email — never replaced.
      if (enriched && batchDataFallback) {
        enriched.phones = Array.from(new Set([...batchDataFallback.phones, ...(enriched.phones ?? [])]))
        enriched.emails = batchDataFallback.via === 'reverse' && entity.email
          ? Array.from(new Set([entity.email as string, ...(enriched.emails ?? [])]))
          : Array.from(new Set([...batchDataFallback.emails, ...(enriched.emails ?? [])]))
      }
      const contactPointsProvider = batchDataFallback ? contactLaneOf(batchDataFallback.via) : null

      result.totalCost += cost + batchDataFallbackCost

      // Step 6: Data returned
      if (enriched) {
        // PeopleDataEnrichment.emails and phones are string[] not object[]
        const primaryEmail = enriched.emails?.[0] ?? null
        const primaryPhone = enriched.phones?.[0] ?? null
        const secondaryPhone = enriched.phones?.[1] ?? null

        // PHONE SCRUB + CLEAN-PRIMARY ELECTION — PeopleData returns these in arbitrary order and
        // unscrubbed. Scrub against BatchData (DNC + TCPA-litigator) and ELECT the clean line as
        // the primary so the first number the system reaches for is contactable, with dnc_status/
        // phone_status populated for the outbound gates. Provider-gated: when BatchData is
        // unconfigured/out-of-balance it DEFERS and we keep the naive ordering (no fabricated flags).
        //
        // THE STATED LINE IS PINNED (wave 144 — lane 144E Still open #2, applied at integration). The record's own
        // `phone` — the number the person gave, the line their consent attaches to — is a candidate too, scrubbed like
        // the rest, and holds the PRIMARY slot (scrubPhonesForPatch pinnedPrimary): a provider line can become the
        // secondary, never displace it. The slot and its DNC/TCPA gate columns stay one verdict: the election writes
        // the stated line's OWN scrub result beside it. Deferred (no scrub): the stated line is left untouched — its
        // existing gate columns still describe it — and only the secondary slot takes the first provider line.
        const statedPhone = (entity.phone as string | null) ?? null
        const phoneCandidates = [statedPhone, primaryPhone, secondaryPhone].filter(Boolean) as string[]
        const scrub = await scrubPhonesForPatch(phoneCandidates, { pinnedPrimary: statedPhone })
        const useScrub = !scrub.deferred && Object.keys(scrub.patch).length > 0
        const providerOnlyLines = [primaryPhone, secondaryPhone].filter((p): p is string => !!p && !samePhoneLine(p, statedPhone))
        const naivePhonePatch = statedPhone
          ? { ...(providerOnlyLines[0] && { phone_secondary: providerOnlyLines[0] }) }
          : {
              ...(primaryPhone && { phone: primaryPhone }),
              ...(secondaryPhone && { phone_secondary: secondaryPhone }),
            }
        // Contacts carry the full gate columns; leads only have phone / phone_secondary, so leads
        // take the elected ORDERING without the gate fields (writing absent columns would crash).
        const contactPhonePatch = useScrub ? scrub.patch : naivePhonePatch
        const leadPhonePatch = useScrub
          ? { ...(scrub.patch.phone !== undefined && { phone: scrub.patch.phone }), phone_secondary: scrub.patch.phone_secondary ?? null }
          : naivePhonePatch

        // Mailing address from enrichment provider — prefer the structured streetAddress (PDL
        // street_addresses[0]) and fall back to the legacy single-string `address`.
        const mailingStreet = (enriched as any).streetAddress ?? enriched.address ?? null
        const hasMailingData = !!(mailingStreet || enriched.city || enriched.state)
        // PDL now reports verification flags directly (peopledata-client derives them from the
        // person likelihood + presence of structured email/address).
        //
        // THE FALLBACK USED TO BE `hasMailingData` — "the provider returned an address" recorded
        // as "the address is VERIFIED". That was already documented as a lie by
        // lib/providers/mailing-cass-gate.ts ("it is NEVER CASS/USPS-verified"), and the owner's
        // wave-14 conversion ruling made the flag load-bearing at the promotion gate: with the
        // old fallback, "a mailing address verified" would have degraded right back into "any
        // address string", which is the exact arm the ruling excludes. Absent an explicit
        // provider verdict the flag stays FALSE. (The gate-side Lob buyer, promotion-address-verification.ts,
        // was retired in lane 84C: the wave-84 gate admits phone/email only; the real Lob verdict is
        // bought at the direct-mail send — lib/providers/dispatch.ts needsCassCheck.)
        const mvRaw = (enriched as any).mailingAddressVerified
        // Wave 159 (159G, F7) — INFERRED IS NOT VERIFIED. A record whose identity was INFERRED through a public handle
        // (lib/lead-pipeline/social-identity-resolve.ts) is re-asked here by that inferred name / e-mail, and PeopleData then
        // matches its own record: its likelihood confirms the provider, not the person. So the flags stay false, and the
        // inferred stamps are layered LAST below (every field the re-match lands keeps "inferred", never an ordinary stamp).
        const priorInferred = inferredIdentityStamps(entity.enrichment_profile)
        const identityInferred = Object.keys(priorInferred).length > 0
        const mailingVerified: boolean = mvRaw === true && !identityInferred
        const emailFlagVerified: boolean = (enriched as any).emailVerified === true && !identityInferred

        // NAME BACKFILL (wave 66, owner ruling 2026-09-15 verbatim: "we need to get
        // rid of the fair housing and anything else that is preventing from getting
        // the full lead info including name, email, etc."). A record skip-traced by
        // phone/email alone (see `hasIdentifier` above — first_name is NOT required)
        // used to have PeopleData's returned name land ONLY in enrichment_profile.
        // full_name/first_name/last_name, never on the first-class columns every
        // scorer/segmenter/dashboard reads. Backfill ONLY when the entity does not
        // already carry a name — this fills a gap, it never overwrites a name the
        // record already had with a different provider match.
        const entityHasName = !!(entity.first_name || entity.last_name)
        const namePatch: Record<string, unknown> =
          !entityHasName && enriched.firstName
            ? { first_name: enriched.firstName, ...(enriched.lastName && { last_name: enriched.lastName }) }
            : {}

        // Rich enrichment profile (downstream — AI-ISA scripts, AI Mesh, dashboards) so the full
        // PDL payload is queryable without re-calling the API. Only includes fields actually
        // returned by the provider; undefined/null are omitted so callers can use coalesce safely.
        // THE ONE profile builder (enrichment-column-map.ts::buildPeopleDataProfile) — the raw-record
        // path (pipeline-processor.ts) builds the same blob, so scraped and drained leads match.
        const profile: Record<string, any> = buildPeopleDataProfile(enriched)
        // 159G: the fields THIS PeopleData answer stamps (before any block is carried forward) — re-stamped as inferred below
        // when the identity was inferred, exactly as the pipeline writer stamps them.
        const pdlProfileFields = Object.keys(fieldProvenanceOf(profile))
        if (contactPointsProvider) profile.contact_points_provider = contactPointsProvider

        // WHICH LANE PRODUCED WHAT — carried on the profile itself, because the
        // writes below REPLACE enrichment_profile wholesale. Without this the
        // free block written in step 4a would be silently dropped by the paid
        // write and the record would look like a pure PeopleData enrichment.
        // The free facts stay in their own `osint_free` sub-object with
        // AREA-scoped names; they are never merged up into the person fields.
        const priorFreeBlock = (entity.enrichment_profile as Record<string, unknown> | null)?.osint_free
        const freeBlock = free ? freeLaneProfileBlock(free) : (priorFreeBlock ?? null)
        if (freeBlock) profile.osint_free = freeBlock
        profile.lane = plan.label
        // Lane 82B — WHICH person-keyed questions the paid lane was bought for (PAID_ONLY_ANSWERS
        // partition from planEnrichmentLane), so the lineage view shows what the spend answered.
        profile.paid_answers = plan.paid.answers

        // Lane 85C — HOUSEHOLD FINANCIALS (marital status / household income / net worth / modeled
        // credit band). The write below REPLACES enrichment_profile wholesale, so the values an
        // earlier BatchData read put there (seller-signal probe, acquisition pull, Step 6f) are
        // carried forward first — PeopleData sells none of the four, and a refresh must not erase
        // them. Then the PAID rung (Versium financial append) is asked ONLY for a gap it can fill,
        // vendor-budget pre-flighted and booked on the platform ledger inside appendModeledCredit.
        // Both through the ONE mapper (enrichment-column-map.ts HOUSEHOLD FINANCIALS).
        Object.assign(profile, carryForwardHouseholdFinancials(profile, entity.enrichment_profile as Record<string, any> | null))
        // Wave 144 (lane 144E): the SAME replacement used to ERASE every block another writer owns — the Versium real-estate
        // indicators (online-presence-store.ts), the online-audience identifiers (online-audience-store.ts), the deal-
        // investigator summary and the provider-conflict record. Carried forward when this pass does not itself carry them
        // (lib/enrichment/provider-dedup.ts CARRIED_PROFILE_BLOCKS — each named with its writer).
        {
          const { carryForwardProfileBlocks } = await import('@/lib/enrichment/provider-dedup')
          Object.assign(profile, carryForwardProfileBlocks(profile, entity.enrichment_profile as Record<string, any> | null))
        }
        {
          const { appendModeledCredit } = await import('@/lib/enrichment/household-financials')
          const credit = await appendModeledCredit({
            profile,
            identity: {
              firstName: (entity.first_name as string | null) ?? enriched.firstName ?? null,
              lastName: (entity.last_name as string | null) ?? enriched.lastName ?? null,
              email: primaryEmail,
              phone: primaryPhone,
              address: (entity.address as string | null) ?? null,
              city: (entity.city as string | null) ?? enriched.city ?? null,
              state: (entity.state as string | null) ?? enriched.state ?? null,
              zip: (entity.zip_code as string | null) ?? enriched.zipCode ?? null,
            },
            brokerageId,
            lane: 'enrichment_drain',
          })
          Object.assign(profile, credit.profile)
          result.totalCost += credit.cost
          if (credit.error) console.warn('[enrichment-orchestrator] household-financial rung (non-blocking):', credit.error)
        }

        // Wave 100 (lane 100C) — FIELD PROVENANCE through THE ONE writer. The write below REPLACES
        // enrichment_profile wholesale, so the prior stamps go FIRST (a staff edit or an older append
        // survives); then PeopleData's mapped columns (buildPeopleDataProfile), then the contact points /
        // name / mailing address PeopleData actually landed, then the skip-trace / Versium leg that led
        // the contact points (it wins where it supplied the line the write elects).
        {
          const pdlLanded: string[] = []
          if (primaryEmail) pdlLanded.push('email')
          // 'phone' is stamped as PeopleData's only when the write puts a PROVIDER line in the slot — a pinned stated
          // line keeps its own provenance (wave 144, the stated-line pin above).
          {
            const landedPhone = (contactPhonePatch as Record<string, unknown>).phone as string | undefined
            if (landedPhone && !samePhoneLine(landedPhone, statedPhone)) pdlLanded.push('phone')
          }
          if (namePatch.first_name) pdlLanded.push('first_name', ...(namePatch.last_name ? ['last_name'] : []))
          if (hasMailingData) pdlLanded.push('mailing_address')
          profile.field_provenance = withFieldProvenance(
            null,
            fieldProvenanceOf(entity.enrichment_profile as Record<string, unknown> | null),
            fieldProvenanceOf(profile),
            peopleDataContactPointProvenance(enriched, pdlLanded, profile.captured_at),
            batchDataFallback ? contactPointProvenance(batchDataFallback, entity) : null,
            batchDataFallback?.via === 'versium' ? versiumFieldProvenance : null,
            // 159G: an inferred identity's re-match lands as inferred too — every field it lands, the profile's own mapped
            // columns included (as the pipeline writer stamps them) — and the prior inferred stamps are never overwritten.
            identityInferred
              ? { ...stampFieldProvenance([...pdlLanded, ...pdlProfileFields], inferredRestamp(priorInferred)), ...priorInferred }
              : null,
          ).field_provenance
        }

        // Step 6a: Update entity table
        // The PAID result landing on the entity — READ on both branches (lane 88F: the
        // lead branch dropped it; the contact branch logged it and marked the queue done
        // regardless). A refusal is carried onto the queue row below, not retried: the
        // provider already billed, and a retry would bill again.
        let entityWriteRefusal: string | null = null
        if (entityType === 'lead') {
          const { error: leadWriteError } = await supabase
            .from('leads')
            .update((await import('@/lib/providers/mailing-cass-gate')).unverifyChangedMailing(entity, {
              // Wave 144 (lane 144E — no silent overwrite): a GAP is filled; an e-mail the lead already holds is never
              // replaced by PeopleData's first address (PDL's list order is its own; the extras stay in enrichment_profile.emails).
              ...(primaryEmail && !entity.email && { email: primaryEmail }),
              ...leadPhonePatch,
              // NAME BACKFILL (wave 66) — see the namePatch note above.
              ...namePatch,
              // First-class lead enrichment (m233): promote home_owner_status + life_events out of
              // the jsonb so lead persona/segmentation read them directly (parity with contacts).
              ...peopleDataProfileToLeadColumns(profile),
              last_enriched_at: new Date().toISOString(),
              enrichment_status: 'complete',
              // Names the lane(s) that produced this row — 'peopledata' or
              // 'osint_free+peopledata'. The admin lead-lineage view renders it
              // verbatim, so provenance is visible without opening the jsonb.
              enrichment_provider: contactPointsProvider ? `${contactPointsProvider}+${plan.label}` : plan.label,
              enrichment_confidence: enriched.enrichmentConfidence,
              enrichment_profile: profile,
              // Verification flags drive the canonical lead-eligibility gate + AI-ISA channel
              // resolver. Write them whenever enrichment ran (false is meaningful — it explains
              // why the gate is still blocking).
              email_verified: emailFlagVerified,
              // Write mailing fields when provider returns address data
              ...(hasMailingData && {
                mailing_address: mailingStreet,
                mailing_city: enriched.city ?? null,
                mailing_state: enriched.state ?? null,
                mailing_zip: enriched.zipCode ?? null,
                mailing_address_verified: mailingVerified,
                mailing_address_source: 'enrichment',
              }),
              // Mark eligible for ISA if email is now available
              ...(primaryEmail && { minimum_viable_for_isa: true }),
            }))
            .eq('id', entityId)
          if (leadWriteError) {
            entityWriteRefusal = `leads write refused: ${leadWriteError.message}`
            console.error(`[enrichment] lead enrichment write REFUSED for ${entityId} — paid result NOT persisted:`, leadWriteError.message)
          }

          // Back-fill raw_scraped_leads so a record that previously failed the canonical eligibility
          // gate can re-pass on the next sweep. Without this, a stranded raw_scraped_leads row would
          // never recover even after PDL surfaced the missing email/address.
          try {
            const { data: leadRow } = await supabase
              .from('leads').select('raw_record_id').eq('id', entityId).maybeSingle()
            const rawId = leadRow?.raw_record_id
            if (rawId) {
              await sentinelWrite(supabase, supabase.from('raw_scraped_leads').update({
                email_verified:           emailFlagVerified,
                ...(hasMailingData && {
                  mailing_address:          mailingStreet,
                  mailing_city:             enriched.city ?? null,
                  mailing_state:            enriched.state ?? null,
                  mailing_zip:              enriched.zipCode ?? null,
                  mailing_address_verified: mailingVerified,
                }),
                processed_at:             new Date().toISOString(),
                updated_at:               new Date().toISOString(),
              }).eq('id', rawId), { table: 'raw_scraped_leads', flow: 'enrichment_raw_backfill', brokerageId, reason: 'mirror of the lead write onto its raw row so the stranded sweep can re-pass it; the lead row is the record' })
            }
          } catch (e) {
            console.warn('[enrichment-orchestrator] raw_scraped_leads back-fill skipped:', e)
          }
        } else {
          // Promote the rich PDL payload into the contacts FIRST-CLASS columns (age_range,
          // household_income, home_owner_status, occupation, education_level, social URLs,
          // life_events, peopledata_id, enriched_at, enrichment_source) so the data is queryable
          // by scorers / segmenters / AI-ISA — not just stranded in enrichment_profile jsonb.
          // The SECONDARY phone is conserved as a first-class, independently-gateable number
          // (m202): one line may be on the DNC while the other is reachable, so the voice/SMS
          // resolver can fall back instead of suppressing the contact. The full phone list also
          // stays in enrichment_profile.phones for audit.
          const enrichedAt = new Date().toISOString()
          const contactEnrichmentColumns = peopleDataProfileToContactColumns(profile, { enrichedAt })
          // RE-ENRICH → RE-ENGAGE HANDOFF: when a refresh returns a MATERIALLY changed fact (new
          // homeowner, job change, new life event), stamp last_life_event_detected so the EXISTING
          // life-event detector (referral-radar) treats it as a fresh opportunity for the right
          // manager — not just a quiet row update. Reuses the detector; no duplicate life-event logic.
          const { materialEnrichmentChange } = await import('@/lib/lead-pipeline/material-enrichment-change')
          const matChange = materialEnrichmentChange((entity as any).enrichment_profile, profile)
          // The error is READ. This is the entire PAID enrichment result landing on
          // the row — email, phones, demographics, confidence, the profile blob. The
          // queue entry is marked done immediately below either way, so a refusal
          // (one PGRST204 phantom column refuses the WHOLE row, not part of it) meant
          // money spent, queue drained, and nothing written.
          const contactPatch: Record<string, unknown> = {
              ...(primaryEmail && { email: primaryEmail }),
              ...contactPhonePatch,
              // NAME BACKFILL (wave 66) — see the namePatch note above.
              ...namePatch,
              ...contactEnrichmentColumns,
              last_enriched_at: enrichedAt,
              enrichment_confidence: enriched.enrichmentConfidence,
              email_verified: emailFlagVerified,
              // MAILING ADDRESS (wave 66, owner ruling 2026-09-15 — "the full lead
              // info including name, email, etc."). Contacts carries the same
              // mailing_address/_city/_state/_zip/_verified/_source columns leads
              // does (scripts/schema-snapshot.ts), but this branch never wrote them —
              // a contact's PDL-returned mailing address was stranded in
              // enrichment_profile.streetAddress/city/state while the identical lead
              // branch (above) promoted it to first-class columns. BUILT (CLAUDE.md
              // §1.2): same shape as the lead write immediately above.
              ...(hasMailingData && {
                mailing_address: mailingStreet,
                mailing_city: enriched.city ?? null,
                mailing_state: enriched.state ?? null,
                mailing_zip: enriched.zipCode ?? null,
                mailing_address_verified: mailingVerified,
                mailing_address_source: 'enrichment',
              }),
              enrichment_profile: profile,
              ...(matChange.changed && { last_life_event_detected: enrichedAt }),
          }
          // NO SILENT OVERWRITE (wave 144, lane 144E — owner ruling 10's dedup rule; lib/enrichment/provider-dedup.ts): the
          // e-mail the contact already holds, and any profile column a human STATED (staff edit / the person's own portal edit /
          // what they said to the AI), is never replaced by PeopleData's different value; the offer is recorded in
          // enrichment_profile.provider_conflicts and the stated value keeps its own provenance stamp. A gap is still filled.
          const { protectStatedValues, withProviderConflicts, keepPriorStamps } = await import('@/lib/enrichment/provider-dedup')
          const guardedContact = protectStatedValues(entity, contactPatch, 'peopledata')
          if (guardedContact.conflicts.length > 0) {
            guardedContact.patch.enrichment_profile = withProviderConflicts(
              keepPriorStamps(profile, entity.enrichment_profile as Record<string, unknown> | null, guardedContact.conflicts.map((c) => c.field)),
              guardedContact.conflicts,
            )
          }
          const { error: enrichmentWriteError } = await supabase
            .from('contacts')
            // A provider's flag is not an address verification: a changed address is unverified (wave 160 TZC).
            .update((await import('@/lib/providers/mailing-cass-gate')).unverifyChangedMailing(entity, guardedContact.patch))
            .eq('id', entityId)
          if (enrichmentWriteError) {
            entityWriteRefusal = `contacts write refused: ${enrichmentWriteError.message}`
            console.error(`[enrichment] contact enrichment write REFUSED for ${entityId} — paid result NOT persisted:`, enrichmentWriteError.message)
          }
        }

        // Step 6b: Update queue entry. The result carries the LANE STAMP so a
        // reader never has to guess whether the free lane contributed — and, when
        // it did, what it could and could not reach.
        const { error: completeErr } = await supabase
          .from('lead_enrichment_queue')
          .update({
            status: 'completed',
            // A refused entity write is stated on the row (not retried — the provider billed).
            error_message: entityWriteRefusal,
            // Both legs when BatchData supplied the contact points and PDL the profile (lane 83A).
            enrichment_cost: cost + batchDataFallbackCost,
            enrichment_results: {
              lane: plan.label,
              person_enrichment: 'peopledata',
              ...(contactPointsProvider ? { contact_points: contactPointsProvider } : {}),
              free_osint: free ? freeLaneProfileBlock(free) : null,
              ...(free && free.unavailable.length ? { free_osint_note: describeFreeLane(free) } : {}),
              peopledata: enriched as unknown as Record<string, unknown>,
              // ZD1 (P20): why the contact providers were asked in this order — measured yield or the documented price.
              route_order: routeByYield.measured ? 'measured_yield' : 'documented_price', route_why: routeByYield.why,
              route_skipped: (licensedRoute.skipped ?? []).map((x) => ({ provider: x.provider, reason: x.reason })), // QZ13 (lane QD): the decision beside its outcome
            },
            completed_at: new Date().toISOString(),
          })
          .eq('id', entry.id)
        if (completeErr) console.error(`[enrichment-orchestrator] queue ${entry.id} completion refused:`, completeErr.message)

        // Step 6c: Track vendor usage — PLATFORM LEDGER (vendor_usage_tracking) at the
        // cost the client reported (PEOPLEDATA_MATCH_COST_USD on a match). Vendor key
        // LOWERCASE 'peopledata'. Was a unitCount:1 through trackVendorUsageService,
        // which priced a $0.25 match at VENDOR_PRICING's old $0.10 (lane 81B).
        await meterVendorSpend({
          vendorName: 'peopledata',
          usageType: 'skip_trace',
          cost,
          brokerageId,
          systemSource: 'skip_trace',
          metadata: { entityType, entityId, queueEntryId: entry.id, cost, lane: plan.label },
          attribution: personAttribution(entityType, entityId),
        })

        // Step 6d: Lead-specific post-enrichment
        if (entityType === 'lead') {
          await sentinelWrite(supabase, supabase.from('lifecycle_events').insert({
            entity_type: 'lead',
            entity_id: entityId,
            brokerage_id: brokerageId,
            event_type: KernelEvent.ENRICHMENT_COMPLETED,
            metadata: { queueEntryId: entry.id, cost },
            created_at: new Date().toISOString(),
          }), { table: 'lifecycle_events', flow: 'enrichment_lifecycle_echo', brokerageId, reason: 'audit echo; the enrichment itself is on the entity and queue rows' })

          await handleLeadScored({ leadId: entityId, brokerageId })
        }

        // Step 6e: Contact-specific post-enrichment
        if (entityType === 'contact') {
          await sentinelWrite(supabase, supabase.from('lifecycle_events').insert({
            entity_type: 'contact',
            entity_id: entityId,
            brokerage_id: brokerageId,
            event_type: KernelEvent.CONTACT_ENRICHMENT_COMPLETED,
            metadata: { queueEntryId: entry.id, cost },
            created_at: new Date().toISOString(),
          }), { table: 'lifecycle_events', flow: 'enrichment_lifecycle_echo', brokerageId, reason: 'audit echo; the enrichment itself is on the entity and queue rows' })

          await processKernelEvent({
            event: KernelEvent.CONTACT_ENRICHMENT_COMPLETED,
            entityType: 'contact',
            entityId,
            brokerageId,
          })

          // Re-score contact into lead_score_history
          const { data: contact } = await supabase
            .from('contacts')
            .select('*')
            .eq('id', entityId)
            .single()

          if (contact) {
            const { calculateLeadScore } = await import('@/lib/lead-governance/multi-factor-scorer')
            const scoreResult = calculateLeadScore(contact)

            await sentinelWrite(supabase, supabase.from('lead_score_history').insert({
              contact_id: entityId,
              brokerage_id: brokerageId,
              score: scoreResult.finalScore,
              factors: scoreResult.factors as unknown as Record<string, unknown>,
              scored_at: new Date().toISOString(),
            }), { table: 'lead_score_history', flow: 'enrichment_rescore_history', brokerageId, reason: 'score history row; the score is recomputed from the contact on the next enrichment or scoring pass' })

            await sentinelWrite(
              supabase,
              supabase
                .from('contacts')
                .update({ last_scored_at: new Date().toISOString() })
                .eq('id', entityId),
              {
                table: 'contacts',
                flow: 'enrichment_orchestrator_score_recency_stamp',
                brokerageId,
                reason:
                  'round-robin recency stamp for the scorer; the score itself is already on the lead_score_history row inserted above and re-scoring is idempotent, so a lost stamp costs an early re-score, not a fact',
              },
            )

            await sentinelWrite(supabase, supabase.from('lifecycle_events').insert({
              entity_type: 'contact',
              entity_id: entityId,
              brokerage_id: brokerageId,
              event_type: KernelEvent.CONTACT_SCORED,
              metadata: { score: scoreResult.finalScore },
              created_at: new Date().toISOString(),
            }), { table: 'lifecycle_events', flow: 'enrichment_lifecycle_echo', brokerageId, reason: 'audit echo; the enrichment itself is on the entity and queue rows' })

            // PERSONA-AT-ENRICHMENT (burn-down round 5): the moment verified
            // demographics land, the contact's detailed persona is built from
            // them — lead scoring, open-house follow-up and persona-aware
            // content all read client_detailed_personas (empty until now).
            // Best-effort; the routed-AI summary falls back deterministically.
            try {
              const personaFacts = {
                ageRange: enriched.ageRange ?? (enriched.age ? String(enriched.age) : null),
                // Lane 85C — the four household financials read from the PROFILE (carried forward +
                // the paid rung), not the PDL object, which never carries them.
                maritalStatus: profile.marital_status ?? enriched.maritalStatus ?? null,
                childrenCount: enriched.childrenCount ?? null,
                householdSize: enriched.householdSize ?? null,
                // PDL carries a PERSON salary band (inferred_salary), not household income — used
                // only when no household figure exists, and labelled so the persona never mistakes it.
                householdIncome: profile.household_income ?? enriched.householdIncome ?? (enriched.inferredSalary ? `${enriched.inferredSalary} (individual salary, inferred)` : null),
                // m640: promoted from the jsonb blob alongside household_income —
                // see lib/lead-pipeline/enrichment-column-map.ts and the migration header.
                netWorth: profile.net_worth ?? enriched.netWorth ?? null,
                // TOMBSTONE (wave 86, lane 86A): the modeled credit band is no longer a persona fact.
                // The persona's pain_points reach OUTBOUND copy (app/actions/open-house-automation.ts
                // puts them in the invitation prompt), so a band there was a band in outbound copy —
                // the FCRA / fair-lending line the owner drew. The band's reader is the agent contact
                // card (app/actions/contact-enrichment.ts::getContactInsights).
                homeOwnerStatus: enriched.homeOwnerStatus ?? null,
                homeValue: enriched.homeValue ?? null,
                occupation: enriched.currentTitle ?? null,
                industry: enriched.currentIndustry ?? null,
                // education is a structured array from the provider — persona
                // psychographics wants the strongest single line.
                education: Array.isArray(enriched.education)
                  ? (enriched.education[0]?.degree ?? enriched.education[0]?.school ?? null)
                  : ((enriched.education as string | undefined) ?? null),
                lifeEvents: ((enriched as any).life_events ?? (enriched as any).lifeEvents ?? null) as string[] | null,
                contactType: (contact as any).contact_type ?? null,
              }
              // CADENCE (wave 149, lane 149J — wave-148 §2 lane C): the study re-derives on NEW EVIDENCE only
              // (lib/lead-pipeline/enrichment-retry.ts, the cadence section). A re-enrichment that returned the same facts does not
              // re-buy a ~1,400-token study; the skip is logged with its reason. No timetable: evidence decides.
              const { personaEvidenceFingerprint, storedPersonaEvidence, personaRederivationVerdict } = await import('./enrichment-retry')
              const fingerprint = personaEvidenceFingerprint(personaFacts as Record<string, unknown>)
              const stored = storedPersonaEvidence((contact as any).enrichment_profile)
              let personaRowExists: boolean | null = null
              if (stored && stored.fingerprint === fingerprint) {
                const { data: prow, error: prowErr } = await supabase.from('client_detailed_personas')
                  .select('id').eq('contact_id', entityId).eq('brokerage_id', brokerageId).limit(1)
                if (prowErr) console.warn('[enrichment-orchestrator] persona row read refused (study re-derives):', prowErr.message)
                else personaRowExists = (prow ?? []).length > 0
              }
              const verdict = personaRederivationVerdict({ fingerprint, stored, personaRowExists })
              if (!verdict.run) {
                console.info(`[enrichment-orchestrator] persona study skipped for contact ${entityId}: ${verdict.reason}`)
              } else {
                const { buildContactPersona } = await import('@/lib/contacts/persona-builder')
                // TOMBSTONE (wave 149, 149J — lane 148C Outside-lane 7): the `summarize` callback (a 180-token
                // generateTextRouted call) is gone — buildContactPersona accepts it and never calls it (the study
                // makes its own call). SURVIVOR: lib/contacts/persona-builder.ts derivePersona.
                const built = await buildContactPersona(supabase as any, {
                  contactId: entityId,
                  brokerageId,
                  agentId: (contact as any).agent_id ?? null, // contacts.agent_id is agents-class
                  facts: personaFacts,
                })
                if (built.written) {
                  const current = ((contact as any).enrichment_profile ?? {}) as Record<string, unknown>
                  const { data: stamped, error: stampErr } = await supabase.from('contacts')
                    .update({ enrichment_profile: { ...current, persona_evidence: { fingerprint, at: new Date().toISOString() } } })
                    .eq('id', entityId).eq('brokerage_id', brokerageId).select('id')
                  if (stampErr || (stamped ?? []).length !== 1) console.warn(`[enrichment-orchestrator] persona evidence fingerprint not stored for ${entityId} (the next enrichment re-derives): ${stampErr?.message ?? `matched ${(stamped ?? []).length} rows`}`)
                }
              }
            } catch { /* persona is additive — never blocks the enrichment ledger */ }
          }
        }

        // ── Step 6f: PROPERTY LIEN-STATUS FACTS, decided PER FIELD (wave 158, lane 158C) ──
        // Was (wave 65 → 157K): "BatchData by default" — every BatchData-origin row bought one BatchData property record with the
        // valuation / deed / demographic ADD-ON datasets. Owner, 2026-12-03: "the capability that batchdata had should be using
        // versium or datafiniti … the providers should be ranked on capability and cost". Now the row's MISSING lien-status fields
        // each go through lib/ai-isa/property-lookup-rail.ts::decideFieldProvider (catalog × license × activation × cost per
        // usable record) inside runPropertyLienStatusLeg: Versium buys the mortgage / LTV fields it documents; BatchData is asked
        // ONLY for a field no active provider documents, ONLY once its license and a sample proof are on record, ONLY with the
        // INCLUDED datasets, and never twice for one subject in 30 days. Same population as before (BatchData-origin rows) — no
        // spend is widened. Best-effort: never overturns the person-enrichment result above.
        // THE ONE BATCHDATA GATE (wave 80 lane B) still runs first, verbatim, and its verdict is one input to the arbiter: a
        // refusal removes BatchData from every field's candidates; it no longer skips the step.
        if (isBatchDataOrigin(entity)) {
          const propertyAccess = process.env.BATCHDATA_API_KEY
            ? await resolveBatchDataAccess({ brokerageId, purpose: 'acquisition', capability: 'property_lien_status' }) // wave 157 (157K, D04) — judged per field since 158C
            : { allowed: false, reason: 'BATCHDATA_API_KEY is not configured' }
          try {
            const propertyAddress = (entity.address as string | null) ?? (entity.mailing_address as string | null) ?? null
            const { runPropertyLienStatusLeg, lienStatusFieldsMissing } = await import('@/lib/ai-isa/property-lookup-rail')
            const missingFields = lienStatusFieldsMissing(entityType, entity as Record<string, unknown>)
            if (propertyAddress && missingFields.length > 0) {
              const { enrichPropertyDatasetsBatchData } = await import('@/lib/external/batchdata-client')
              const leg = await runPropertyLienStatusLeg({
                brokerageId, subjectTenantId: brokerageId,
                entity: { type: entityType, id: entityId },
                address: { line: propertyAddress, address: propertyAddress, city: (entity.city as string | null) ?? null, state: (entity.state as string | null) ?? null, zip: (entity.zip as string | null) ?? (entity.zip_code as string | null) ?? null },
                owner: { first: (entity.first_name as string | null) ?? null, last: (entity.last_name as string | null) ?? null },
                missingFields, batchDataGate: propertyAccess, systemSource: 'property_enrichment',
              }, { batchDataEnrich: (address, datasets) => enrichPropertyDatasetsBatchData(address, datasets) })
              const propEnrichment = (leg.batchdata?.enrichment ?? null) as Parameters<typeof batchDataPropertyEnrichmentToContactColumns>[0] | null
              let patch: Record<string, unknown> = {}
              if (propEnrichment?.ok) {
                patch = entityType === 'lead'
                  ? batchDataPropertyEnrichmentToLeadColumns(propEnrichment, profile)
                  // Wave 100 (lane 100C): `profile` (just written) comes back with the BatchData
                  // provenance stamped — contacts keep the property facts in property_records.
                  : batchDataPropertyEnrichmentToContactColumns(propEnrichment, (entity.property_records as Record<string, unknown> | null) ?? null, profile)
              }
              if (leg.versium?.facts) {
                Object.assign(patch, versiumMortgageFactsToColumns(entityType, leg.versium.facts, leg.versium.matchLevel, {
                  profile: (patch.enrichment_profile as Record<string, unknown> | undefined) ?? profile,
                  propertyRecords: (patch.property_records as Record<string, unknown> | undefined) ?? (entity.property_records as Record<string, unknown> | null) ?? null,
                }, new Date().toISOString()))
              }
              if (leg.outcomeUnknown.length > 0) console.warn(`[enrichment-orchestrator] lien-status call outcome unknown for ${entityId} — reconcile before any retry: ${leg.outcomeUnknown.join('; ')}`)
              if (Object.keys(patch).length > 0) {
                // Tenant predicate on the write, and COUNT what came back (CLAUDE.md §3: an unmatched update also resolves).
                const { data: propWritten, error: propWriteError } = await supabase.from(table).update(patch).eq('id', entityId).eq('brokerage_id', brokerageId).select('id')
                if (propWriteError || (propWritten ?? []).length !== 1) {
                  console.warn('[enrichment-orchestrator] lien-status facts write failed:', propWriteError?.message ?? `matched ${(propWritten ?? []).length} rows`)
                } else if (entityType === 'contact' && propEnrichment && Array.isArray(propEnrichment.ownerNames) && propEnrichment.ownerNames.length > 1) {
                  // RELATIONSHIP GRAPH (wave 102.1, lane 102F): the owner block's SECOND name is a
                  // co_owner when it is a contact of this tenant in the same zip
                  // (lib/kernel/relationship-graph.ts deriveCoOwnerEdges). Contacts only. Additive; a lost edge is logged.
                  try {
                    const { deriveCoOwnerEdges } = await import('@/lib/kernel/relationship-graph')
                    const co = await deriveCoOwnerEdges(supabase, { brokerageId, contactId: entityId, ownerNames: propEnrichment.ownerNames })
                    if (co.errors.length > 0 && !co.degraded) console.warn(`[enrichment-orchestrator] co_owner edges for ${entityId}: ${co.errors.join('; ')}`)
                  } catch (e) {
                    console.warn('[enrichment-orchestrator] co_owner edge derivation failed (non-blocking):', e)
                  }
                }
              }
              // PLATFORM LEDGER: the leg books every paid call itself (meterVendorSpend with the arbitration block — candidate
              // price + version, actual charge, per-usable cost, license basis, provenance, fallbacks) under its idempotency key.
              // The meterVendorSpend this step used to make (lane 81B) is retired: survivor runPropertyLienStatusLeg in
              // lib/ai-isa/property-lookup-rail.ts (its BatchData meterFn call) — one booking per paid call, never two.
              // The tenant-safe decision summary joins the queue row's enrichment_results (never a provider, price or license).
              const { data: qRow, error: qReadErr } = await supabase.from('lead_enrichment_queue').select('enrichment_results').eq('id', entry.id).eq('brokerage_id', brokerageId).maybeSingle()
              if (qReadErr || !qRow) console.warn('[enrichment-orchestrator] lien-status decision summary not stored:', qReadErr?.message ?? 'queue row not found for this tenant')
              else {
                const prior = ((qRow as { enrichment_results?: Record<string, unknown> | null }).enrichment_results ?? {}) as Record<string, unknown>
                const { error: sumErr } = await supabase.from('lead_enrichment_queue').update({ enrichment_results: { ...prior, lien_status_decisions: leg.tenantSummary } }).eq('id', entry.id).eq('brokerage_id', brokerageId)
                if (sumErr) console.warn('[enrichment-orchestrator] lien-status decision summary not stored:', sumErr.message)
              }
            }
          } catch (e) {
            console.warn('[enrichment-orchestrator] lien-status facts step failed (non-blocking):', e)
          }
        }

        result.succeeded++
      } else {
        // ── BATCHDATA V3 SKIP TRACE MATCHED (the cheaper provider, asked FIRST in Step 5
        // since wave 81 lane B; wave 65 built this as the PeopleData no-match fallback).
        // Reuses the SAME DNC/TCPA scrub (scrubPhonesForPatch, lib/compliance/phone-
        // scrub-runner.ts) every other phone candidate in this file goes through.
        if (batchDataFallback) {
          // Same phone-scrub discipline as the PeopleData matched path — DNC/TCPA
          // scrubbed and the clean line elected primary, never a naive first-found.
          // The record's own stated line is pinned here too (wave 144 — same rule as the PeopleData path).
          const statedPhone = (entity.phone as string | null) ?? null
          const scrub = await scrubPhonesForPatch([statedPhone, ...batchDataFallback.phones], { pinnedPrimary: statedPhone })
          const useScrub = !scrub.deferred && Object.keys(scrub.patch).length > 0
          // Same contacts/leads column split as the PeopleData-matched path above (~505):
          // `leads` carries phone/phone_secondary only, never the gate columns
          // (phone_status/phone_verified/phone_secondary_*/dnc_verified_at) — writing an
          // absent column refuses the WHOLE update (PGRST204, CLAUDE.md §3), which is what
          // silently dropped every scrubbed lead here before this split existed.
          const phonePatch = useScrub
            ? (entityType === 'lead'
                ? { ...(scrub.patch.phone !== undefined && { phone: scrub.patch.phone }), phone_secondary: scrub.patch.phone_secondary ?? null }
                : scrub.patch)
            // Deferred: a stated line is left untouched (its gate columns still describe it); else the first match fills it.
            : (!statedPhone && batchDataFallback.phones[0] ? { phone: batchDataFallback.phones[0] } : {})
          // NAME BACKFILL on the REVERSE leg (same rule as the PeopleData path's namePatch: fill
          // a gap, never overwrite). The wrapper already refused a person whose last name
          // disagrees with the record's, so a backfilled name is the person the phone/email names.
          const reversePerson = batchDataFallback.via === 'reverse' ? batchDataFallback.person ?? null : null
          const reverseNamePatch: Record<string, unknown> =
            reversePerson && !(entity.first_name || entity.last_name) && reversePerson.firstName
              ? { first_name: reversePerson.firstName, ...(reversePerson.lastName && { last_name: reversePerson.lastName }) }
              : {}
          // Wave 93 (lane 93B3): a VERSIUM hit carries the demographic profile PDL used to supply —
          // merged onto the person's existing profile (filled categories were not re-bought) and
          // written into the SAME columns the PDL path writes (one mapper per table, §6).
          const demographicProfile = batchDataFallback.via === 'versium' && versiumDemographics
            ? carryForwardHouseholdFinancials(
                { ...((entity.enrichment_profile as Record<string, any> | null) ?? {}), ...versiumDemographics },
                entity.enrichment_profile as Record<string, any> | null,
              )
            : null
          // Wave 96 (lane 96B): provenance per field — merged onto any provenance already held, and
          // written even when no demographic category was bought (an email-only hit still says where
          // the email came from and when).
          // Wave 100 (lane 100C): EVERY leg stamps through THE ONE writer (BatchData v3 / reverse skip
          // trace included — they used to land phone / email / name with no provenance at all); Versium's
          // own stamps (with its match level) win for the fields it returned.
          const priorProfile = (demographicProfile ?? (entity.enrichment_profile as Record<string, any> | null) ?? {}) as Record<string, any>
          const legProvenance = {
            ...contactPointProvenance(batchDataFallback, entity),
            ...(batchDataFallback.via === 'versium' ? versiumFieldProvenance : {}),
          }
          const provenanceProfile: Record<string, any> | null = Object.keys(legProvenance).length > 0
            ? withFieldProvenance(priorProfile, fieldProvenanceOf(entity.enrichment_profile as Record<string, unknown> | null), fieldProvenanceOf(priorProfile), legProvenance)
            : null
          const demographicColumns: Record<string, unknown> = demographicProfile
            ? (entityType === 'lead'
                ? { ...peopleDataProfileToLeadColumns(demographicProfile), enrichment_profile: demographicProfile }
                : { ...peopleDataProfileToContactColumns(demographicProfile, { enrichedAt: new Date().toISOString() }), enrichment_profile: demographicProfile })
            : {}
          const patch: Record<string, unknown> = {
            ...demographicColumns,
            ...(provenanceProfile ? { enrichment_profile: provenanceProfile } : {}),
            ...phonePatch,
            // The reverse leg was ASKED with the row's own email — never replace it with another.
            // Wave 144 (lane 144E — no silent overwrite): generalised from the reverse leg to EVERY leg — a provider e-mail
            // fills a gap and never replaces the address the row already holds.
            ...(batchDataFallback.emails[0] && !entity.email && { email: batchDataFallback.emails[0] }),
            ...reverseNamePatch,
            last_enriched_at: new Date().toISOString(),
            // 'batchdata_skip_trace' (was 'batchdata_skip_trace_fallback' — it is the
            // FIRST provider now; no reader of the old spelling existed: grepped lane 81B).
            // 'batchdata_reverse_skip_trace' names the person-keyed leg (wave 82 lane A).
            enrichment_provider: contactLaneOf(batchDataFallback.via),
            ...(entityType === 'lead' && { enrichment_status: 'complete' }),
          }
          const { error: fallbackWriteError } = await supabase.from(table).update(patch).eq('id', entityId)
          if (fallbackWriteError) {
            console.error('[enrichment-orchestrator] batchdata skip-trace fallback write REFUSED — result NOT persisted:', fallbackWriteError.message)
          }
          const { error: fallbackQueueError } = await supabase
            .from('lead_enrichment_queue')
            .update({
              status: 'completed',
              enrichment_cost: cost + batchDataFallbackCost,
              enrichment_results: {
                lane: contactLaneOf(batchDataFallback.via),
                person_enrichment: batchDataFallback.via === 'versium' ? (demographicProfile ? 'versium_demographics' : 'versium_match') : 'batchdata_match',
                free_osint: free ? freeLaneProfileBlock(free) : null,
                note: `${batchDataFallback.via === 'versium' ? 'Versium contact append' : `BatchData ${batchDataFallback.via === 'reverse' ? 'REVERSE' : 'V3'} skip trace`} (cheapest adequate provider, route ${route.providers.join('>')}) found a contact point; PeopleData ${askPeopleData ? 'demographics: no match ($0)' : 'not asked'}`,
                // ZD1 (P20): why the contact providers were asked in this order — measured yield or the documented price.
                route_order: routeByYield.measured ? 'measured_yield' : 'documented_price', route_why: routeByYield.why,
                route_skipped: (licensedRoute.skipped ?? []).map((x) => ({ provider: x.provider, reason: x.reason })), // QZ13 (lane QD)
              },
              completed_at: new Date().toISOString(),
            })
            .eq('id', entry.id)
          if (fallbackQueueError) {
            console.error('[enrichment-orchestrator] batchdata fallback queue close failed:', fallbackQueueError.message)
          }
          result.succeeded++
        } else {
        // Step 7: No data returned — increment retry, log cost (API charged). On the
        // FINAL attempt terminalize to 'failed' (NOT 'pending') so a permanently-
        // unmatchable lead doesn't sit as a zombie 'pending' entry the fetch will never
        // pick up again, and surface it to automation_errors like the exception path.
        //
        // Classify like the top-level catch (~:1034): a genuine "no match" is transient
        // (worth retrying — a later scrape can still find the person), but a swallowed
        // BatchData fallback refusal (token ability missing / not provisioned) is a
        // CONFIG fault on the ACCOUNT and must terminalize + escalate once, not burn
        // MAX_RETRIES against the same wall.
        const step7Fault = classifyEnrichmentFault(batchDataFallbackErrorMessage)
        if (step7Fault === "config") {
          await escalateConfigFaultOnce(supabase, {
            brokerageId,
            vendor: "batchdata",
            errorMessage: batchDataFallbackErrorMessage!,
          })
        }
        // WAVE 159 (lane 159T, R-06) — A CHARGED NO-MATCH IS NOT RETRIED AUTOMATICALLY, AND ITS CHARGE IS RECORDED.
        // `cost` is the PeopleData leg only; the Versium / reverse / BatchData legs above add to
        // batchDataFallbackCost. The row recorded `cost` alone, so a no-match bought from a paid contact leg read
        // $0 here and the queue writers (identifier-guard.ts enrichmentRepurchaseRefusal, which judges a purchase by
        // `enrichment_cost > 0`) could not see it had been bought. The row now carries the WHOLE charge. And a no-match
        // that COST money is terminal on this attempt: the same identifiers asked of the same providers again buys the
        // same answer again, so each automatic retry would be a fresh charge for nothing. Only a $0 no-match (the
        // free lane, or a paid leg that was not configured / did not charge) keeps the MAX_RETRIES ladder — its retry
        // costs $0 unless a paid leg is configured by then, and that first paid answer then terminalizes the row.
        // A person may still re-buy on purpose: manual_request with a named, commerce-tier requester.
        const chargedTotal = cost + batchDataFallbackCost
        const charged = chargedTotal > 0
        const ladder = enrichmentRetryOutcome(entry.retry_count, entry.max_retries ?? MAX_RETRIES, step7Fault)
        const { nextRetry, isFinal, status } = charged
          ? { nextRetry: (entry.retry_count ?? 0) + 1, isFinal: true, status: 'failed' as const }
          : ladder
        const { error: noMatchMarkErr } = await supabase
          .from('lead_enrichment_queue')
          .update({
            retry_count: nextRetry,
            enrichment_cost: chargedTotal,
            status,
            // The free lane may still have answered its own (place-keyed) questions
            // on this row. Recording that here is NOT a claim the person lookup
            // succeeded — `person_enrichment: 'no_match'` says plainly that it did not.
            enrichment_results: {
              lane: plan.label,
              person_enrichment: 'no_match',
              free_osint: free ? freeLaneProfileBlock(free) : null,
            },
            error_message: (charged ? `Charged no-match ($${chargedTotal.toFixed(2)}) — not retried automatically. ` : '')
              + `No match found (owner-contact route ${route.providers.join(' → ') || 'none'}: ${route.reason})`
              + (free ? ` — ${describeFreeLane(free)}` : ''),
          })
          .eq('id', entry.id)
        // Refused, the row would sit in 'processing' where no drain selects it — say so.
        if (noMatchMarkErr) console.error(`[enrichment-orchestrator] queue ${entry.id} retry-mark refused (row left processing):`, noMatchMarkErr.message)

        if (isFinal) {
          await sentinelWrite(supabase, supabase.from('automation_errors').insert({
            brokerage_id: brokerageId,
            workflow_name: 'enrichment_processor',
            lead_id: entityType === 'lead' ? entityId : null,
            error_message: charged
              ? 'Charged no-match — terminal on first paid attempt, not retried automatically'
              : 'No match found in PeopleData after max retries',
            context_json: JSON.stringify({ entityType, entityId, queueEntryId: entry.id, reason: charged ? 'charged_no_match' : 'no_match', charged_usd: chargedTotal }),
            status: 'open',
            severity: 'low',
          }), { table: 'automation_errors', flow: 'enrichment_final_retry_escalation', brokerageId, reason: 'ops escalation row; the queue row already carries the terminal status and message' })
        }

        // Lowercase 'peopledata'; PLATFORM LEDGER at the reported cost — a PDL no-match
        // is $0 (PEOPLEDATA_NO_MATCH_COST_USD), so meterVendorSpend no-ops on it rather
        // than booking a unit the normalizer would price at the matched rate.
        if (cost > 0) {
          await meterVendorSpend({
            vendorName: 'peopledata',
            usageType: 'skip_trace',
            cost,
            brokerageId,
            systemSource: 'skip_trace',
            metadata: { entityType, entityId, queueEntryId: entry.id, cost, result: 'no_match', lane: plan.label },
            attribution: personAttribution(entityType, entityId),
          })
        }

        result.failed++
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      // Wave 66C seam: a BatchData "token ability missing" / "not provisioned"
      // refusal is a CONFIG fault — terminal on attempt 1, escalated ONCE to
      // self_heal_events (domain connector) instead of retried as transient.
      const fault = classifyEnrichmentFault(message)
      if (fault === "config") {
        await escalateConfigFaultOnce(supabase, { brokerageId: entry.brokerage_id ?? null, vendor: "batchdata", errorMessage: message })
      }
      // WAVE 159 (R-06 round 2) — A THROW AFTER THE RESERVATION IS NOT A FREE RETRY. Money may have been spent (a provider
      // that charged and then threw, or result processing that threw after a charge was recorded). The row keeps its
      // `enrichment_cost` evidence (the reservation, or the charges recorded as each leg answered) — this update does not touch
      // it — and is made TERMINAL: an automatic retry would buy the same person again on uncertainty. An operator sees it.
      const spentOrUncertain = chargeReserved || chargedSoFar > 0
      const ladder = enrichmentRetryOutcome(entry.retry_count, entry.max_retries ?? MAX_RETRIES, fault)
      const { nextRetry, isFinal, status } = spentOrUncertain
        ? { nextRetry: (entry.retry_count ?? 0) + 1, isFinal: true, status: 'failed' as const }
        : ladder
      const chargeNote = spentOrUncertain
        ? (chargedSoFar > 0
            ? `Charged $${chargedSoFar.toFixed(2)} then failed — counted as SPENT, not retried automatically. `
            : `Charge reserved ($${ENRICHMENT_CHARGE_RESERVATION_USD.toFixed(2)}) and not settled — counted as SPENT until an operator proves otherwise, not retried automatically. `)
        : ''

      const { error: failMarkErr } = await supabase
        .from('lead_enrichment_queue')
        .update({
          retry_count: nextRetry,
          status,
          error_message: chargeNote + message,
        })
        .eq('id', entry.id)
      if (failMarkErr) console.error(`[enrichment-orchestrator] queue ${entry.id} retry-mark refused (row left processing):`, failMarkErr.message)

      // Step 8: Log to automation_errors on final retry
      if (isFinal) {
        await sentinelWrite(supabase, supabase.from('automation_errors').insert({
          brokerage_id: brokerageId,
          workflow_name: 'enrichment_processor',
          lead_id: entityType === 'lead' ? entityId : null,
          error_message: chargeNote + message,
          context_json: JSON.stringify({ entityType, entityId, queueEntryId: entry.id, ...(spentOrUncertain ? { reason: chargedSoFar > 0 ? 'charged_then_threw' : 'unsettled_charge_reservation', charged_usd: chargedSoFar, reserved: chargeReserved } : {}) }),
          status: 'open',
          severity: spentOrUncertain ? 'high' : 'medium',
        }), { table: 'automation_errors', flow: 'enrichment_final_retry_escalation', brokerageId, reason: 'ops escalation row; the queue row already carries the terminal status and message' })
      }

      result.failed++
    }
  }

  return result
}
