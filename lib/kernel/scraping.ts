// lib/kernel/scraping.ts
// ─── RAW LEAD SCRAPING CANONICAL ORCHESTRATOR ────────────────────────────────
//
// KERNEL OWNERSHIP: This file owns ALL scraping pipeline logic.
// No other file may contain dedup decisions, viability gating, enrichment
// queuing, promotion rules, or source attribution writes.
//
// RULES:
// 1. Raw records enter via ingestRawSourceBatch() ONLY.
// 2. AI ISA is NEVER assigned at raw stage.
//    ISA assignment begins only after RAW_RECORD_PROMOTED fires.
// 3. Direct-contact consented intake (forms, QR, business cards) does NOT
//    enter this path. It uses lib/kernel/crm.ts createContactManually().
// 4. Dedup checks THREE tables (owner canonical): `raw_scraped_leads`, `leads`
//    and `contacts`. Never overwrite a real contact record without a higher
//    enrichment_confidence.
// 5. All source attribution fields (source, source_family, source_channel,
//    source_subtype) are set at ingest time and never mutated downstream.
// 6. cron_execution_logs are written by runScrapeSourcesChronologically()
//    for every run — success or failure.
// 7. createServiceClient() is SYNC — never await it.
// 8. Always use maybeSingle(), never single().

import { LEAD_REJECTED_STATUS } from "@/app/types/lead-management"
import { createServiceClient } from '@/lib/supabase/service'
import { applyTenantScope, scopeBrokerageId, type TenantScope } from '@/lib/kernel/tenant-scope'
import { KernelEvent } from '@/lib/kernel/events'
import { notifyBrokerageAdmins } from '@/lib/notifications/brokerage-admins'
import { sentinelWrite } from '@/lib/kernel/write-sentinel'
import { recordMatchesTerritory, recencyWindowForSource, sourceRightsFor } from '@/lib/lead-pipeline/source-intent-map'
import { resolveScrapeTerritoriesFrom } from '@/lib/lead-pipeline/scrape-territories'
import { isWithinRecencyWindow, type NormalizedScrapedRecord } from '@/lib/lead-pipeline/raw-record-types'
import {
  isViableRecord,
  buildLeadIdentityKey,
  buildRawDataEnvelope,
  rawDataEnvelopeProblem,
  type RawDataActorType,
  type RawDataEnvelope,
} from '@/lib/lead-pipeline/raw-record-types'
import { ownerNameKind, subjectIdentityKeys, verifyOwnership } from '@/lib/identity/subject-identity'
// Wave 151 (lane 151C): the freshness policy per signal type — judged at intake on the envelope's own dates.
import { evaluateFreshness, type FreshnessAssessment } from '@/lib/lead-pipeline/freshness'
import type { SupabaseClient } from '@supabase/supabase-js'

// ─── INPUT / OUTPUT CONTRACTS ────────────────────────────────────────────────

export interface ScrapingMarket {
  id: string
  brokerage_id: string
  name: string
  city: string
  state: string
  zip_codes: string[] | null
  counties: string[] | null
  enabled_sources: string[]
  monthly_budget_usd: number
  spend_this_month: number
  max_records_per_run: number
  priority: number
  last_scraped_at: string | null
  lead_scraping_property_params: Array<{
    id: string
    // NOTE: this table has no is_active column — the property params are active
    // whenever the row exists. Selecting it made PostgREST reject the whole query.
    min_price?: number | null
    max_price?: number | null
    min_beds?: number | null
    max_beds?: number | null
    days_on_market_min?: number | null
    property_types?: string[] | null
  }>
  lead_scraping_motivated_params: Array<{
    id: string
    is_active: boolean
    signal_types: string[] | null
    lookback_days: number | null
    facebook_group_urls: string[] | null
    reddit_subreddits: string[] | null
  }>
}

export interface IngestRawSourceBatchParams {
  /** null = PLATFORM-owned pool (scheduled/territory-driven scraping — brokerage_id stays
   *  NULL until the promotion gate / Engine 1 distribution resolves an owner); a real id =
   *  an EXPLICIT brokerage-configured/triggered scrape, owned by that brokerage immediately.
   *  Drives raw_scraped_leads.source_origin ('platform' | 'brokerage') — never a body value. */
  brokerageId: string | null
  /** null = a non-territory, first-party source with no lead_scraping_markets row to attach to.
   *  m648 (still APPLIED, still harmless) was written for lane 73A's inbound_email_unknown,
   *  which no longer calls this function at all as of wave 74 (see
   *  lib/lead-pipeline/unknown-sender-identification.ts's header tombstone — it now creates a
   *  lead/contact DIRECTLY); the nullable column stays available to any other non-territory,
   *  first-party source that reaches this path. Every territory-scraped source still passes a
   *  real market id. Lane 85B (wave 85): inbound_email_unknown's BROKERAGE branch calls this
   *  function again with marketId null (owner: "an unknown sender needs to go through enrichment
   *  before lead gate") — processRawRecord resolves such a row's owner from its brokerage_id. */
  marketId: string | null
  source: string
  // SCRAPE CATEGORY (e.g. 'property_search' | 'motivated_seller' | 'social_intent') — lands on
  // raw_scraped_leads.scrape_category (m647), NEVER on source_family, whose live CHECK admits
  // only the lineage vocabulary ('raw' | 'lead' | 'contact_direct', app/actions/source-analytics.ts
  // SourceFamily). Written 'raw' unconditionally by this function. See m647's header for why.
  sourceFamily: string
  sourceChannel: string       // e.g. 'zillow' | 'batchdata' | 'nextdoor' | 'reddit'
  sourceSubtype?: string      // e.g. 'fsbo' | 'motivated_owner' | 'search_signal'
  records: NormalizedScrapedRecord[]
  executionId: string | null
  /** Caller-supplied market geography — skips the extra lead_scraping_markets round-trip
   *  this function otherwise does per call when the caller already loaded it (the cron loads
   *  it once per territory). Omit (undefined) to fall back to the DB lookup by marketId. */
  marketGeo?: { city?: string | null; state?: string | null; zip_codes?: string[] | null } | null
  /**
   * WAVE 66 (raw_scraped_leads.cost_per_record writer — no writer existed before this).
   * The TOTAL vendor ledger cost this caller metered for the WHOLE batch (the same figure
   * meterVendorSpend/vendor_usage_tracking records for the market/lane — e.g. the cron's
   * `sourceCostUsd`), divided per-record below and written on EVERY row inserted from this
   * call. NEVER a per-record body value — a caller cannot hand a single record its own price;
   * it can only hand the batch's real metered total, which this function then divides. Omit
   * (undefined/null) when the caller has not metered a cost yet (or never will, e.g. BatchData's
   * own vendor lane, which meters without a market_id) — cost_per_record is left null rather
   * than fabricated (CLAUDE.md: "COST — recorded, never estimated", lib/analytics/territory-roi.ts).
   * acquisition_cost (m634, live) sums this correctly once it is populated.
   */
  batchCostUsd?: number | null
  /** Wave 91 (lane 91B): an explicit client-side recency window (days) for this batch. Omit
   *  (undefined) to use the source's own SOURCE_RECENCY window; null/0 = no window. */
  recencyDays?: number | null
  /**
   * C35 (wave 150, lane 150EFG) — WHO produced this batch (raw_scraped_leads.producer_actor_type /
   * _id). Omitted = 'cron' (the scheduled scrape, by far the commonest caller). A webhook, a CSV
   * import, a manager action or an SDK/MCP call names itself so the row says which door it came in.
   */
  actor?: { type: RawDataActorType; id?: string | null }
  /** Injected client (the proofs' in-memory database); production callers omit it → service client. */
  client?: SupabaseClient<any, any, any>
}

export interface IngestBatchResult {
  inserted: number
  skipped_duplicate: number
  skipped_not_viable: number
  skipped_territory: number
  /** Inserts the database REFUSED (not 23505) — lane 88F; they used to be counted as duplicates. */
  skipped_refused: number
  /** Wave 91 (lane 91B): DATED records older than their source's recency window — dropped before
   *  the row exists, so they never reach enrichment spend. Undated records are kept. */
  skipped_stale: number
  /** C35: records whose source names no rights basis (no vendor contract) — refused, never guessed. */
  skipped_rights: number
  /** C35: of skipped_duplicate, the REPLAYS of an observation already held under the same idempotency key. */
  replayed: number
  /** C35: rows written while m961's envelope columns were absent (the envelope rode normalized_preview.rawdata
   *  only, and only the legacy (source, source_record_id) UNIQUE could catch a replay). 0 once m961 is applied. */
  envelope_columns_absent: number
  /** Wave 151 (lane 151C): property / place HISTORY (an old deed, an old permit) written as EVIDENCE under
   *  processing_status 'held_stale' + freshness_verdict 'history' — never enriched or promoted on this signal. Counted
   *  inside `inserted` too (a row exists). */
  held_history: number
  /** Wave 151: WHY the stale ones were not written, per rule — `source_window` (the wave-91 per-source window) or the
   *  freshness policy's signal class (lib/lead-pipeline/freshness.ts) — so "the gate cut N" says which rule cut them. */
  skipped_stale_reasons: Record<string, number>
  /** Wave 151: replays that RE-VERIFIED a held observation (last_verified_at bumped — m967). */
  reverified: number
  /** Wave 151: rows written while m967's freshness columns were absent (the verdict rode evidence.freshness only). */
  freshness_columns_absent: number
  /** Wave 151: history rows written as 'pending' because m967's processing_status CHECK is not applied yet (the
   *  pipeline's freshness gate holds them before any spend). */
  held_status_absent: number
  rawIds: string[]
}

/** The m961 first-class envelope columns (a refusal naming one of them means m961 is not applied yet). */
const RAWDATA_ENVELOPE_COLUMNS = [
  'subject_kind', 'idempotency_key', 'source_rights', 'source_licence', 'signal_at', 'observed_at',
  'ttl_expires_at', 'external_ids', 'proof_urls', 'producer_actor_type', 'producer_actor_id', 'producer_version', 'evidence',
] as const

/** PURE — the envelope as raw_scraped_leads columns (m961). cost_usd rides the existing cost_per_record. */
function envelopeColumns(e: RawDataEnvelope): Record<string, unknown> {
  return {
    subject_kind: e.subject_kind, idempotency_key: e.idempotency_key, source_rights: e.source_rights,
    source_licence: e.source_licence, signal_at: e.signal_at, observed_at: e.observed_at, ttl_expires_at: e.ttl_expires_at,
    external_ids: e.external_ids, proof_urls: e.proof_urls, producer_actor_type: e.producer_actor_type,
    producer_actor_id: e.producer_actor_id, producer_version: e.producer_version, evidence: e.evidence,
  }
}

/** A refusal that names an absent envelope column (PGRST204 on insert / 42703 on a filter). */
function isEnvelopeColumnAbsent(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  if (err.code !== 'PGRST204' && err.code !== '42703') return false
  return RAWDATA_ENVELOPE_COLUMNS.some((c) => (err.message ?? '').includes(c))
}

/** The m967 freshness columns (wave 151, lane 151C) — a refusal naming one means m967 is not applied yet. */
const RAWDATA_FRESHNESS_COLUMNS = ['freshness_verdict', 'last_verified_at'] as const

function isFreshnessColumnAbsent(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  if (err.code !== 'PGRST204' && err.code !== '42703') return false
  return RAWDATA_FRESHNESS_COLUMNS.some((c) => (err.message ?? '').includes(c))
}

export interface NormalizeRawRecordParams {
  record: NormalizedScrapedRecord
  market: Pick<ScrapingMarket, 'city' | 'state' | 'zip_codes'>
}

export interface NormalizedRawOutput {
  normalized_preview: Record<string, unknown>
  processing_status: 'pending'
  /** The LINEAGE constant ('raw') — see m647. Not the scrape category. */
  source_family: string
  /** The scrape-category classification (m647) — 'property_search' | 'motivated_seller' | ... */
  scrape_category: string
  source_channel: string
  source_subtype: string
  identity_key: string | null
}

export interface DedupRawParams {
  rawRecordId: string
  brokerageId: string
  firstName: string | null
  lastName: string | null
  email: string | null
  phone: string | null
  stage: 'pre_enrichment' | 'post_enrichment'
}

export interface DedupResult {
  isDuplicate: boolean
  matchType: 'lead' | 'contact' | 'raw' | null
  matchId: string | null
  matchScore: number
  enrichmentConfidenceExisting: number | null
  shouldMerge: boolean   // true only if new confidence > existing * 1.1
  /** Set when a dedup read was REFUSED: the verdict above is "no match found", not "no match exists" — a caller that
   *  promotes on it is promoting blind. Absent on a complete check. */
  readRefused?: string
}

export interface EnrichRawRecordParams {
  rawRecordId: string
  brokerageId: string
  firstName: string | null
  lastName: string | null
  email: string | null
  phone: string | null
}

export interface EnrichRawResult {
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  phone_secondary: string | null
  enrichmentConfidence: number
  enrichmentProvider: string
}

export interface GateRawRecordToLeadParams {
  rawRecordId: string
  brokerageId: string
  marketId: string | null
  normalizedCity: string | null
  normalizedState: string | null
  normalizedZip: string | null
  passesIdentityGate: boolean
}

export type GatingDecision =
  | 'pass'
  | 'territory_mismatch'
  | 'insufficient_identity'
  | 'insufficient_identity_for_promotion'

export interface GateResult {
  decision: GatingDecision
  reason: string
}


export interface ScrapingDiagnosticsParams {
  /** WHOSE diagnostics, said out loud (lib/kernel/tenant-scope.ts): tenantScope(the session tenant), or platformScope(reason)
   *  for a caller that PROVED platform authority. Wave 159 (159A4): this was `brokerageId?: string` — "if null, superadmin
   *  global view" — so a missing tenant read as the platform's view of every tenant. */
  scope: TenantScope
  limit?: number
}

export interface ScrapingDiagnosticsData {
  markets: Array<{
    id: string
    name: string
    city: string | null
    state: string | null
    enabled_sources: string[] | null
    monthly_budget_usd: number | null
    spend_this_month: number | null
    is_active: boolean
    last_scraped_at: string | null
  }>
  executions: Array<{
    id: string
    scraper_type: string
    status: string
    started_at: string | null
    completed_at: string | null
    total_items_found: number | null
    leads_created: number | null
    /** Records the run re-found that the platform already held (wave 152 — the column had no writer before). */
    duplicates_skipped: number | null
    api_cost: number | null
    error_message: string | null
  }>
  funnel: Array<{
    source: string
    processing_status: string
    count: number
  }>
  dedupDecisions: Array<{
    id: string
    raw_record_id: string | null
    stage: string | null
    action_taken: string | null
    skip_reason: string | null
    match_score: number | null
    old_enrichment_confidence: number | null
    new_enrichment_confidence: number | null
    created_at: string
  }>
  gatingDecisions: Array<{
    id: string
    processing_status: string
    source: string
    error_message: string | null
    created_at: string
  }>
  cronHistory: Array<{
    id: string
    cron_name: string
    cron_path: string
    status: string
    duration_ms: number | null
    records_processed: number | null
    error_message: string | null
    started_at: string
    completed_at: string | null
  }>
  /** BatchData Smart Search (V2 Property Subscription) registrations per market
   *  (m633, wave 65) — the reconcile tick writes status/last_error/
   *  last_reconciled_at/webhook_url; this is their ONE reader (diagnostics). */
  smartSearchSubscriptions: Array<{
    id: string
    market_id: string
    quicklist: string
    subscription_id: string | null
    status: string
    webhook_url: string
    last_error: string | null
    last_reconciled_at: string | null
    renewed_at: string | null
  }>
  failedBatches: Array<{
    id: string
    scraper_type: string
    brokerage_id: string
    status: string
    started_at: string | null
    completed_at: string | null
    total_items_found: number | null
    leads_created: number | null
    error_message: string | null
  }>
  /**
   * Dimensions whose read FAILED, so the panel above can say so instead of
   * rendering an empty state.
   *
   * Every array on this interface used to be `result.data ?? []`, which turns
   * "this query was refused" into "there is nothing here" — the six panels of a
   * DIAGNOSTICS page, of all things, reporting a healthy zero for an outage.
   * supabase-js RESOLVES a failed query, so nothing threw and nothing was
   * logged. Empty is a legitimate answer for this page (the platform has no
   * scraped data yet), which is exactly why it could not be told apart from a
   * failure by looking.
   *
   * One entry per failed dimension, `dimension` matching the field it would
   * have filled. Empty array = every read succeeded. Shaped after the
   * `{ coverage, error }` pairs this page's own TenantCoverageCard already
   * uses rather than app/actions/system-health.ts's HealthRead<T>: this loader
   * runs on the SERVICE client, so a failure here is a broken query or an
   * outage, never an authorization verdict, and HealthRead's `unauthorized` /
   * `not_scoped` states would be states that cannot occur.
   */
  readErrors: Array<{ dimension: string; message: string }>
}

export interface RetryFailedBatchParams {
  executionId: string
  brokerageId: string
  retriedByUserId: string
}

export interface RetryBatchResult {
  success: boolean
  rawRecordsRequeued: number
  error: string | null
}

export interface RunScrapeChronologicallyParams {
  brokerageId?: string    // null = all active brokerages (superadmin cron)
  dryRun?: boolean
}

export interface RunScrapeResult {
  marketsProcessed: number
  totalRawInserted: number
  totalDuplicatesSkipped: number
  cronLogId: string | null
  errors: string[]
}

// ─── 1. runScrapeSourcesChronologically ──────────────────────────────────────
// Entry point for the cron. Loads all active markets ordered by priority
// (chronological source order), gates on budget, delegates source runs to
// ingestRawSourceBatch(). Writes cron_execution_logs at start and end.
// Direct-contact intake does NOT enter here.

export async function runScrapeSourcesChronologically(
  params: RunScrapeChronologicallyParams = {},
): Promise<RunScrapeResult> {
  const supabase = createServiceClient()
  const cronStartedAt = Date.now()

  // Open cron_execution_logs record
  const { data: cronLog, error: cronLogErr } = await supabase
    .from('cron_execution_logs')
    .insert({
      cron_name:    'lead-scraping',
      cron_path:    '/api/cron/lead-scraping',
      status:       'started',
      brokerage_id: params.brokerageId ?? null,
      started_at:   new Date().toISOString(),
    })
    .select('id')
    .maybeSingle()

  const cronLogId = (cronLog as any)?.id ?? null
  // A refused run-log open is REPORTED on the run, never mistaken for "no log needed".
  if (cronLogErr) console.error('[kernel/scraping] cron_execution_logs open refused:', cronLogErr.message)

  const result: RunScrapeResult = {
    marketsProcessed:      0,
    totalRawInserted:      0,
    totalDuplicatesSkipped: 0,
    cronLogId,
    errors:                cronLogErr ? [`cron_execution_logs open refused: ${cronLogErr.message}`] : [],
  }

  try {
    // SHARED PRE-SCRAPE TERRITORY RESOLVER (canonical): only territories owned
    // by an ACTIVE-subscription tenant may be scraped. Load the live
    // subscription roster once; the pure resolver filters the market work-list.
    const { data: subs } = await supabase
      .from('subscriptions')
      .select('brokerage_id, status')

    // Load active markets ordered by priority — this is the "chronological source order"
    let query = supabase
      .from('lead_scraping_markets')
      .select(`
        id, brokerage_id, name, city, state, zip_codes, counties,
        enabled_sources, monthly_budget_usd, spend_this_month,
        max_records_per_run, priority, last_scraped_at,
        lead_scraping_property_params (id, min_price, max_price, min_beds, max_beds, days_on_market_min, property_types),
        lead_scraping_motivated_params (id, is_active, signal_types, lookback_days, facebook_group_urls, reddit_subreddits)
      `)
      .eq('is_active', true)
      .order('priority', { ascending: false })

    if (params.brokerageId) {
      query = query.eq('brokerage_id', params.brokerageId)
    }

    const { data: allMarkets, error: marketsError } = await query
    if (marketsError || !allMarkets) {
      throw new Error(`Failed to load active markets: ${marketsError?.message}`)
    }

    // HONEST NO-OP: no active subscribers / no active-subscriber territories →
    // scrape NOTHING (never fall back to global geography); reason is recorded.
    const resolution = resolveScrapeTerritoriesFrom(
      (subs ?? []) as Array<{ brokerage_id: string | null; status: string | null }>,
      (allMarkets ?? []) as any[],
    )
    const markets = resolution.territories

    // Write SCRAPING_CRON_STARTED lifecycle event
    await scrapeEvent(supabase, {
      entity_type: 'system',
      entity_id:   cronLogId ?? '00000000-0000-0000-0000-000000000000',
      event_type:  KernelEvent.SCRAPING_CRON_STARTED,
      brokerage_id: params.brokerageId ?? null,
      metadata:    { markets_count: markets.length, dry_run: params.dryRun ?? false, territory_no_op_reason: resolution.noOp ? resolution.reason : null },
      created_at:  new Date().toISOString(),
    })

    if (resolution.noOp) {
      result.errors.push(`Territory resolver no-op: ${resolution.reason}`)
    }

    for (const market of markets) {
      // Budget gate — skip territory if monthly budget exhausted
      if ((market.spend_this_month ?? 0) >= (market.monthly_budget_usd ?? 100)) {
        result.errors.push(`Budget exhausted: ${market.name} ($${market.spend_this_month}/$${market.monthly_budget_usd})`)
        await scrapeEvent(supabase, {
          entity_type: 'system',
          entity_id:   market.id,
          event_type:  KernelEvent.SCRAPING_BUDGET_EXHAUSTED,
          brokerage_id: market.brokerage_id,
          metadata:    { market_name: market.name, spend: market.spend_this_month, budget: market.monthly_budget_usd },
          created_at:  new Date().toISOString(),
        })
        if (market.brokerage_id) {
          await notifyBrokerageAdmins(supabase as never, market.brokerage_id, {
            type: 'scraping_budget_exhausted',
            title: 'Scraping budget exhausted',
            body: `${market.name} has spent $${market.spend_this_month} of its $${market.monthly_budget_usd} monthly budget; runs are paused until it is raised or the month turns.`,
            entityType: 'system',
            entityId: market.id,
            priority: 'medium',
          })
        }
        continue
      }

      result.marketsProcessed++

      // Delegate each source run — the cron route handles actual provider calls
      // and passes resulting NormalizedScrapedRecord[] to ingestRawSourceBatch().
      // This command owns the orchestration + logging; the cron owns the I/O.
    }

    // Update cron_execution_logs — success
    const durationMs = Date.now() - cronStartedAt
    if (cronLogId) {
      await sentinelWrite(supabase, supabase.from('cron_execution_logs').update({
        status:           'completed',
        duration_ms:      durationMs,
        records_processed: result.totalRawInserted,
        completed_at:     new Date().toISOString(),
      }).eq('id', cronLogId), { table: 'cron_execution_logs', flow: 'scraping_run_log_close', brokerageId: params.brokerageId ?? null, reason: 'run-history row; the run result is returned to the caller either way' })
    }

    await scrapeEvent(supabase, {
      entity_type: 'system',
      entity_id:   cronLogId ?? '00000000-0000-0000-0000-000000000000',
      event_type:  KernelEvent.SCRAPING_CRON_COMPLETED,
      brokerage_id: params.brokerageId ?? null,
      metadata:    { ...result, duration_ms: durationMs },
      created_at:  new Date().toISOString(),
    })

    return result
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const durationMs = Date.now() - cronStartedAt

    if (cronLogId) {
      await sentinelWrite(supabase, supabase.from('cron_execution_logs').update({
        status:       'failed',
        duration_ms:  durationMs,
        error_message: msg,
        completed_at: new Date().toISOString(),
      }).eq('id', cronLogId), { table: 'cron_execution_logs', flow: 'scraping_run_log_close', brokerageId: params.brokerageId ?? null, reason: 'run-history row on the failure path; the error is returned to the caller' })
    }

    await scrapeEvent(supabase, {
      entity_type: 'system',
      entity_id:   cronLogId ?? '00000000-0000-0000-0000-000000000000',
      event_type:  KernelEvent.SCRAPING_CRON_FAILED,
      brokerage_id: params.brokerageId ?? null,
      metadata:    { error: msg, duration_ms: durationMs },
      created_at:  new Date().toISOString(),
    })

    result.errors.push(msg)
    return result
  }
}

// ─── scrapeEvent — every scraping lifecycle echo, DECLARED (lane 88F) ────────
// Fourteen `await supabase.from('lifecycle_events').insert(…)` echoes dropped their
// result (swallowed-refusal census). Each one is an AUDIT ECHO of a step whose own
// write is read separately below — losing it must not fail the scrape, but it must
// not vanish either: the sentinel ledgers the loss to self_heal_events for the repair
// digest (service client — the ledger is reachable).
async function scrapeEvent(
  supabase: ReturnType<typeof createServiceClient>,
  row: Record<string, unknown>,
): Promise<boolean> {
  // Lane 93D live walk: lifecycle_events.brokerage_id is NOT NULL, so a PLATFORM-pool echo
  // (brokerage_id null until the promotion gate resolves an owner) is refused 23502 EVERY time,
  // and each refusal was ledgered to self_heal_events as a "repair" that no repair can make.
  // The platform run's audit lives on scraper_executions + raw_scraped_leads (both admit a null
  // brokerage); the tenant-owned echo resumes once the record has an owner. Not a write attempt,
  // so nothing is lost and nothing is reported as fixed.
  if (!row.brokerage_id) return false
  return sentinelWrite(supabase, supabase.from('lifecycle_events').insert(row), {
    table: 'lifecycle_events',
    flow: 'scraping_lifecycle_echo',
    brokerageId: (row.brokerage_id as string | null | undefined) ?? null,
    reason: 'audit echo of a scrape step; the step\'s own write is read where it happens',
  })
}

// ─── 2. ingestRawSourceBatch ─────────────────────────────────────────────────
// Receives normalized records from any source and writes them to raw_scraped_leads.
// Enforces: viability gate, identity key dedup, source attribution fields.
// RULE: Never calls leads/contacts tables. Raw only.

export async function ingestRawSourceBatch(
  params: IngestRawSourceBatchParams,
): Promise<IngestBatchResult> {
  const supabase = (params.client ?? createServiceClient()) as ReturnType<typeof createServiceClient>
  const result: IngestBatchResult = {
    inserted: 0,
    skipped_duplicate: 0,
    skipped_not_viable: 0,
    skipped_territory: 0,
    skipped_refused: 0,
    skipped_stale: 0,
    skipped_rights: 0,
    replayed: 0,
    envelope_columns_absent: 0,
    held_history: 0,
    skipped_stale_reasons: {},
    reverified: 0,
    freshness_columns_absent: 0,
    held_status_absent: 0,
    rawIds: [],
  }
  // m961 not applied yet → the envelope rides normalized_preview.rawdata only (counted, said once).
  let envelopeColumnsLive = true
  // m967 not applied yet → the freshness verdict / verification anchor ride evidence.freshness only; a history hold is
  // written 'pending' and the pipeline's freshness gate holds it (both counted, said once).
  let freshnessColumnsLive = true
  let heldStatusLive = true

  // PLATFORM ('platform') = scheduled, territory-driven, brokerage_id NULL until Engine 1 /
  // the promotion gate resolves an owner. BROKERAGE ('brokerage') = an explicit brokerageId
  // was handed in — a brokerage-configured/triggered scrape, owned immediately. Derived from
  // which caller supplied what, never from a request body (CLAUDE.md §4).
  const sourceOrigin: 'platform' | 'brokerage' = params.brokerageId ? 'brokerage' : 'platform'

  // A caller that already opened a scraper_executions row for this run (the cron opens ONE
  // per phase/source and fans multiple ingestRawSourceBatch calls into it) passes its id as
  // executionId — reuse it instead of opening (and later stomping) a second row per call.
  const ownsExecution = !params.executionId
  let execId: string | null = params.executionId ?? null
  if (ownsExecution) {
    const execRecordResult = await supabase
      .from('scraper_executions')
      .insert({
        brokerage_id:  params.brokerageId,
        scraper_type:  params.source,
        status:        'running',
        started_at:    new Date().toISOString(),
      })
      .select('id')
      .maybeSingle()
      .then(r => r, () => ({ data: null }))
    execId = (execRecordResult?.data as any)?.id ?? null
  }

  // Emit SCRAPE_SOURCE_RUN_STARTED
  await scrapeEvent(supabase, {
    entity_type: 'system',
    entity_id:   params.marketId,
    event_type:  KernelEvent.SCRAPE_SOURCE_RUN_STARTED,
    brokerage_id: params.brokerageId,
    metadata:    { source: params.source, records_incoming: params.records.length },
    created_at:  new Date().toISOString(),
  })

  let batchError: Error | null = null

  // Load the scraped market's geography once for the INGEST territory gate — a lead
  // must belong to the active territory it was scraped for (recordMatchesTerritory
  // passes through no-/partial-geo records; the promotion gate re-checks post-enrichment).
  // A caller that already loaded the market (the cron loads it once per territory) passes
  // marketGeo directly and this skips the round-trip; `undefined` (not passed) falls back
  // to the DB lookup so callers like the territory-gate simulator are unaffected.
  let marketGeo = params.marketGeo
  if (marketGeo === undefined) {
    // marketId null (lane 73A, m648: a non-territory first-party source) — there is no
    // lead_scraping_markets row to look up at all; `.eq("id", null)` would be a malformed
    // PostgREST filter, not an honest "no geography" answer, so this short-circuits instead.
    const { data: gateMarket } = params.marketId
      ? await supabase
          .from("lead_scraping_markets")
          .select("city, state, zip_codes")
          .eq("id", params.marketId)
          .maybeSingle()
      : { data: null }
    marketGeo = gateMarket
      ? { city: (gateMarket as any).city, state: (gateMarket as any).state, zip_codes: (gateMarket as any).zip_codes }
      : null
  }

  // raw_scraped_leads.cost_per_record WRITER (wave 66 finding — none existed). Derived from
  // the BATCH'S ledger cost ÷ the records in this call, never a per-record body value. Every
  // record that survives the viability/territory gates below and actually gets inserted shares
  // the SAME per-record figure, because the vendor charged for the batch, not for any one row —
  // dividing by the incoming count (not just the inserted count) is the honest denominator: a
  // record dropped by the viability/territory gate still consumed its share of the call the
  // vendor billed. null (never 0) when the caller has not metered a cost — 0 would read as "this
  // vendor was free," which is a claim this function has no basis to make.
  const costPerRecord: number | null =
    typeof params.batchCostUsd === "number" && params.batchCostUsd > 0 && params.records.length > 0
      ? params.batchCostUsd / params.records.length
      : null

  try {
    for (const record of params.records) {
      // Gate 1 — viability: must have at least one identity signal
      if (!isViableRecord(record)) {
        result.skipped_not_viable++
        continue
      }

      // Gate 1b — RECENCY (wave 91, lane 91B; owner: "we should only pull more recent data"). A
      // DATED record older than its source's window (source-intent-map.ts SOURCE_RECENCY, or the
      // caller's explicit recencyDays) is dropped HERE — before the raw row exists, so it can never
      // reach PeopleData. Undated records are kept (nothing proves them stale).
      const recencyDays = params.recencyDays !== undefined ? params.recencyDays : recencyWindowForSource(record.source)
      if (!isWithinRecencyWindow(record, recencyDays)) {
        result.skipped_stale++
        result.skipped_stale_reasons.source_window = (result.skipped_stale_reasons.source_window ?? 0) + 1
        continue
      }

      // THE ENVELOPE (C35) is built BEFORE the freshness gate so the gate judges the SAME signal_at / observed_at / TTL /
      // subject the row will carry. Nothing is written before Gate 3's rights refusal below.
      const recordRights = sourceRightsFor(record.source)
      const rights = recordRights.rights !== 'unknown' ? recordRights : sourceRightsFor(params.sourceChannel)
      const envelope = buildRawDataEnvelope(record, {
        brokerageId: params.brokerageId,
        rights,
        entityKindOf: (name) => ownerNameKind(name),
        actorType: params.actor?.type ?? 'cron',
        actorId: params.actor?.id ?? null,
        costUsd: costPerRecord,
      })

      // Gate 1c — FRESHNESS PER SIGNAL TYPE (wave 151, lane 151C; owner: "you don't want to bring in old and stale
      // data"). The window above is one number per SOURCE; this is the policy per SIGNAL CLASS
      // (lib/lead-pipeline/freshness.ts evaluateFreshness): an expressed-intent post ages from its own date, an owner
      // record from its verification, a deed / permit becomes property HISTORY past its window. A stale INTENT signal is
      // not written (counted per class — the reason is said); HISTORY is written as evidence under processing_status
      // 'held_stale' (never enriched or promoted on this signal); every written row carries evidence.freshness and, once
      // m967 is applied, freshness_verdict + last_verified_at.
      const freshness: FreshnessAssessment = evaluateFreshness({
        source: record.source, behaviorType: record.behaviorType, intentSignals: record.intentSignals, subjectKind: envelope.subject_kind,
        signalAt: envelope.signal_at, observedAt: envelope.observed_at, ttlExpiresAt: envelope.ttl_expires_at,
        sourceWindowDays: recencyDays ?? null, now: Date.parse(envelope.observed_at),
      })
      let heldAsHistory = false
      if (freshness.hold) {
        if (!freshness.propertyHistory) {
          result.skipped_stale++
          result.skipped_stale_reasons[freshness.signalClass] = (result.skipped_stale_reasons[freshness.signalClass] ?? 0) + 1
          continue
        }
        heldAsHistory = true
      }
      envelope.evidence.freshness = {
        verdict: freshness.verdict, signal_class: freshness.signalClass, policy: freshness.policy, anchor: freshness.anchor,
        age_days: freshness.ageDays, score: freshness.score, hold: freshness.hold, hold_reason: freshness.holdReason, why: freshness.why,
      }

      // Gate 2 — territory: drop records that clearly belong to a different area.
      if (marketGeo && !recordMatchesTerritory({ city: record.city, state: record.state, zip: record.zip }, marketGeo)) {
        result.skipped_territory++
        continue
      }

      const identityKey = buildLeadIdentityKey(record)

      // Gate 3 — C35 THE PRODUCER CONTRACT (wave 150, lane 150EFG). Rights are DERIVED from the vendor contract
      // (record.source, then the batch's channel); a record whose source names no basis is REFUSED, never guessed.
      const envelopeProblem = rawDataEnvelopeProblem(envelope)
      if (envelopeProblem) {
        result.skipped_rights++
        console.error(`[kernel/scraping] raw record refused by the C35 producer contract (${record.source}): ${envelopeProblem}`)
        continue
      }
      // C36 — the subject's identity keys (APN / address / entity / household / person) ride as external ids, and an
      // OWNER observation carries its ownership verdict: a vendor that ties a name to a property has not, by that
      // alone, proven the person owns it (verifyOwnership needs a second authoritative source or a matching mailing).
      const identityKeys = subjectIdentityKeys({
        apn: (record.rawPayload as Record<string, any> | null)?.apn ?? (record.rawPayload as Record<string, any> | null)?.parcelNumber ?? null,
        countyFips: (record.rawPayload as Record<string, any> | null)?.fips ?? (record.rawPayload as Record<string, any> | null)?.countyFips ?? null,
        propertyAddress: record.propertyAddress, zip: record.zip, state: record.state,
        ownerName: record.fullName ?? [record.firstName, record.lastName].filter(Boolean).join(' '),
        lastName: record.lastName, mailingAddress: record.mailingAddress, email: record.email, phone: record.phone,
      })
      if (identityKeys.length > 0) envelope.external_ids.identity_keys = identityKeys.join(' ')
      if (envelope.subject_kind === 'owner' || envelope.subject_kind === 'entity_trust_estate' || envelope.subject_kind === 'property') {
        envelope.evidence.ownership = verifyOwnership(
          // The person's mailing address is NOT passed: it came from the SAME record, so it cannot corroborate itself.
          { firstName: record.firstName, lastName: record.lastName, zip: record.zip },
          [{ source: record.source, rights: rights.rights, ownerName: record.fullName ?? ([record.firstName, record.lastName].filter(Boolean).join(' ') || null), mailingAddress: record.mailingAddress }],
        )
      }

      const insertRow = async () => {
        const { data, error } = await supabase
        .from('raw_scraped_leads')
        .insert({
          brokerage_id:         params.brokerageId,
          // 'platform' (scheduled/territory-driven pool) | 'brokerage' (explicit brokerageId).
          // Read downstream by pipeline-processor.ts (leads.brokerage_id/source_origin carry-
          // forward) and lib/platform/distribution-engine.ts (Engine 1 only rotates 'platform').
          source_origin:        sourceOrigin,
          market_id:            params.marketId,
          source:               record.source,
          // FIX (wave 70, lane 70C, m647): source_family carries a live CHECK restricted to the
          // LINEAGE vocabulary ('raw' | 'lead' | 'contact_direct' — app/actions/source-analytics.ts
          // SourceFamily) that source-analytics.ts's funnel grouping depends on. params.sourceFamily
          // is a DIFFERENT concept — the SCRAPE CATEGORY ('property_search' | 'motivated_seller' |
          // 'social_intent' | ...) — and writing it here violated that CHECK on every insert,
          // silently (the catch-all error handling below buckets a CHECK-violation refusal into
          // skipped_duplicate). Every raw record now gets its correct lineage value, and the scrape
          // category moves to its own column (m647). See that migration's header for the full trace.
          source_family:        'raw',
          scrape_category:      params.sourceFamily,
          source_channel:       params.sourceChannel,
          source_subtype:       params.sourceSubtype ?? null,
          source_record_id:     record.sourceRecordId,
          raw_data:             record.rawPayload ?? null,
          // First-class identity + address columns (parity with leads/contacts). These mirror
          // what's in normalized_preview so the raw row is queryable/mappable without digging
          // into jsonb, and the upward flow raw -> leads -> contacts is a column-to-column copy.
          // normalized_preview below is retained as the verbatim audit copy.
          first_name:           record.firstName      ?? null,
          last_name:            record.lastName       ?? null,
          email:                record.email          ?? null,
          phone:                record.phone          ?? null,
          address:              record.propertyAddress ?? null,
          city:                 record.city           ?? null,
          state:                record.state          ?? null,
          zip_code:             record.zip            ?? null,
          // Populate the first-class mailing_address column at ingestion when the source
          // provided one, so the raw row's column agrees with its normalized_preview and the
          // mailing address survives upward even before enrichment fills the breakdown.
          mailing_address:      record.mailingAddress ?? null,
          normalized_preview: {
            firstName:       record.firstName       ?? null,
            lastName:        record.lastName        ?? null,
            email:           record.email           ?? null,
            phone:           record.phone           ?? null,
            // lane 72B — was computed for isViableRecord()/buildLeadIdentityKey()
            // above and then DROPPED: a post-author/handle-only record (no name,
            // email or phone — the shape social_intent sources actually arrive
            // in) survived to a raw_scraped_leads row but carried nothing that
            // let PeopleData identify the person later (owner: "we use
            // peopledata for finding a person's name etc. from raw leads that
            // may come in from the scrapers especially from posts or
            // behavioral signal intent online"). See
            // lib/lead-pipeline/social-identity-resolve.ts::deriveSocialProfileUrl,
            // the reader this now feeds.
            username:        record.username        ?? null,
            city:            record.city            ?? null,
            state:           record.state           ?? null,
            zip:             record.zip             ?? null,
            intentType:      record.intentType,
            behaviorType:    record.behaviorType,
            motivationScore: record.motivationScore ?? null,
            intentSignals:   record.intentSignals   ?? [],
            propertyAddress: record.propertyAddress ?? null,
            mailingAddress:  record.mailingAddress  ?? null,
            sourceUrl:       record.sourceUrl       ?? null,
            leadIdentityKey: identityKey,
            // Rich intent block (buyer/seller/investor/agent + persona + property-alert +
            // matched phrases/addresses/prices) from the ZenRows/Exa page-level normalizers —
            // read by the canonical lead-creation gate and the AI-ISA script selector downstream.
            intent:          record.intent           ?? null,
            // Lane 89B — ONE spelling: the vendor sold the person with this record (BatchData contact
            // dataset). Read by pipeline-processor.ts to skip the PeopleData call — owner 2026-09-29:
            // "…enriched by people data lab … unless we already paid for that lead data with the lead."
            paid_person_data: record.paidPersonData === true,
            // C35 — the producer contract verbatim (the first-class m961 columns below carry the same values).
            rawdata: envelope,
          },
          // Wave 151 (lane 151C): property HISTORY is written as evidence, HELD — never 'pending' for the pipeline
          // (until m967's CHECK admits the word, it is written 'pending' and processRawRecord's freshness gate holds it).
          processing_status:    heldAsHistory && heldStatusLive ? 'held_stale' : 'pending',
          ...(heldAsHistory && heldStatusLive && freshness.holdReason ? { error_message: freshness.holdReason } : {}),
          scraper_execution_id: execId ?? null,
          cost_per_record:      costPerRecord,
          ...(envelopeColumnsLive ? envelopeColumns(envelope) : {}),
          // m967 (wave 151): the verdict column + the verification anchor; absent → evidence.freshness still carries both.
          ...(freshnessColumnsLive ? { freshness_verdict: freshness.verdict, last_verified_at: envelope.observed_at } : {}),
        })
        .select('id')
        .maybeSingle()
        return { data, error }
      }

      let { data: inserted, error: insertError } = await insertRow()
      if (isFreshnessColumnAbsent(insertError)) {
        // m967 is written, not yet applied: the verdict and the verification anchor ride evidence.freshness only (counted, said once).
        console.error('[kernel/scraping] m967 freshness columns absent — writing freshness to evidence.freshness only:', insertError?.message)
        freshnessColumnsLive = false
        ;({ data: inserted, error: insertError } = await insertRow())
      }
      if (isEnvelopeColumnAbsent(insertError)) {
        // m961 is written, not yet applied: say so ONCE, keep the envelope in normalized_preview.rawdata, and
        // write the row the legacy way rather than refusing every observation (counted, never silent).
        console.error('[kernel/scraping] m961 envelope columns absent — writing the C35 envelope to normalized_preview.rawdata only:', insertError?.message)
        envelopeColumnsLive = false
        ;({ data: inserted, error: insertError } = await insertRow())
      }
      if (heldAsHistory && heldStatusLive && insertError?.code === '23514' && /processing_status/.test(insertError.message ?? '')) {
        // m967's CHECK is not applied yet: the live vocabulary refuses 'held_stale'. Write the observation 'pending' —
        // evidence.freshness still says HISTORY and the pipeline's freshness gate holds it before any spend (counted, said once).
        console.error('[kernel/scraping] m967 processing_status CHECK not applied — held history written as pending; the pipeline gate holds it:', insertError?.message)
        heldStatusLive = false
        ;({ data: inserted, error: insertError } = await insertRow())
      }
      if (!envelopeColumnsLive && !insertError) result.envelope_columns_absent++
      if (!freshnessColumnsLive && !insertError) result.freshness_columns_absent++
      if (heldAsHistory && !heldStatusLive && !insertError) result.held_status_absent++

      // 23505 = unique_violation — the same observation is already held: under the C35 idempotency key
      // (m961, scope-qualified — a REPLAY) or the legacy (source, source_record_id) UNIQUE.
      if (insertError?.code === '23505') {
        result.skipped_duplicate++
        if (/idempotency/i.test(insertError.message ?? '')) {
          result.replayed++
          // Wave 151 (lane 151C): a replay RE-VERIFIES the held observation — last_verified_at (m967) is the anchor the
          // owner-record / investor-population freshness policies age from. Error read; an absent column is said once.
          if (freshnessColumnsLive) {
            const { data: bumped, error: bumpErr } = await supabase
              .from('raw_scraped_leads')
              .update({ last_verified_at: envelope.observed_at })
              .eq('idempotency_key', envelope.idempotency_key)
              .select('id')
            if (isFreshnessColumnAbsent(bumpErr)) freshnessColumnsLive = false
            else if (bumpErr) console.error('[kernel/scraping] last_verified_at bump refused:', bumpErr.message)
            else if ((bumped ?? []).length > 0) result.reverified++
          }
        }
        continue
      }
      if (insertError || !inserted) {
        // A REFUSAL is not a duplicate (lane 88F): this branch used to add it to
        // skipped_duplicate, so an RLS/CHECK/PGRST204 refusal read as "already had it".
        result.skipped_refused++
        console.error('[kernel/scraping] raw_scraped_leads insert refused:', insertError?.message ?? 'no row returned')
        continue
      }

      result.inserted++
      if (heldAsHistory) result.held_history++
      result.rawIds.push((inserted as any).id)

      // Emit RAW_RECORD_CREATED per record — used for audit trail
      await scrapeEvent(supabase, {
        entity_type: 'raw_scraped_lead',
        entity_id:   (inserted as any).id,
        event_type:  KernelEvent.RAW_RECORD_CREATED,
        brokerage_id: params.brokerageId,
        metadata:    { source: record.source, identity_key: identityKey, intent_type: record.intentType, subject_kind: envelope.subject_kind, idempotency_key: envelope.idempotency_key, source_rights: envelope.source_rights, freshness: freshness.verdict, held: heldAsHistory },
        created_at:  new Date().toISOString(),
      })
    }

    // Close scraper_executions — completed. Only when this call opened the row itself; a
    // caller-supplied executionId (ownsExecution false) is a shared phase-level row the
    // caller closes once after all its ingestRawSourceBatch calls, so it is never stomped
    // mid-phase by an earlier sub-source batch finishing first.
    if (execId && ownsExecution) {
      await sentinelWrite(supabase, supabase.from('scraper_executions').update({
        status:            'completed',
        total_items_found: params.records.length,
        leads_created:     result.inserted,
        // Cost of discovery (wave 152): records this batch already held — the column had no writer.
        duplicates_skipped: result.skipped_duplicate,
        completed_at:      new Date().toISOString(),
      }).eq('id', execId), { table: 'scraper_executions', flow: 'scrape_execution_close', brokerageId: params.brokerageId ?? null, reason: 'execution bookkeeping; the batch counts are returned to the caller' })
    }

    await scrapeEvent(supabase, {
      entity_type: 'system',
      entity_id:   params.marketId,
      event_type:  KernelEvent.SCRAPE_SOURCE_RUN_COMPLETED,
      brokerage_id: params.brokerageId,
      metadata:    { source: params.source, inserted: result.inserted, skipped: result.skipped_duplicate + result.skipped_not_viable, skipped_stale: result.skipped_stale, stale_reasons: result.skipped_stale_reasons, held_history: result.held_history, reverified: result.reverified },
      created_at:  new Date().toISOString(),
    })

  } catch (err) {
    batchError = err instanceof Error ? err : new Error(String(err))

    if (execId && ownsExecution) {
      await sentinelWrite(supabase, supabase.from('scraper_executions').update({
        status:        'failed',
        error_message: batchError.message,
        completed_at:  new Date().toISOString(),
      }).eq('id', execId), { table: 'scraper_executions', flow: 'scrape_execution_close', brokerageId: params.brokerageId ?? null, reason: 'execution bookkeeping on the failure path; scraper-health reads the ledger' })
    }

    await scrapeEvent(supabase, {
      entity_type: 'system',
      entity_id:   params.marketId,
      event_type:  KernelEvent.SCRAPE_SOURCE_RUN_FAILED,
      brokerage_id: params.brokerageId,
      metadata:    { source: params.source, error: batchError.message },
      created_at:  new Date().toISOString(),
    })
    // WAVE 159 (Y11, addendum §5): a failed source run leaves a gap in the tenant's lead intake — the lifecycle echo is a
    // record, this is the person it reaches. A platform-pool run (no brokerage) has no tenant admin to tell.
    if (params.brokerageId) {
      await notifyBrokerageAdmins(supabase as never, params.brokerageId, {
        type: 'scrape_source_run_failed',
        title: 'A lead source run failed',
        body: `Source ${params.source} failed: ${batchError.message}`,
        entityType: 'system',
        entityId: params.marketId,
        priority: 'high',
      })
    }
  }

  return result
}

// ─── 3. normalizeRawSourceRecord ─────────────────────────────────────────────
// Converts a NormalizedScrapedRecord to the db-ready shape for raw_scraped_leads.
// Derives source_family/channel/subtype from source string.
// Called before ingestRawSourceBatch for any custom normalization needed.

export function normalizeRawSourceRecord(
  params: NormalizeRawRecordParams,
): NormalizedRawOutput {
  const { record, market } = params

  const identityKey = buildLeadIdentityKey(record)

  // Derive source attribution fields from the source string
  const sourceFamily = deriveSourceFamily(record.source)
  const sourceChannel = record.source
  const sourceSubtype = record.behaviorType ?? ''

  return {
    normalized_preview: {
      firstName:       record.firstName       ?? null,
      lastName:        record.lastName        ?? null,
      email:           record.email           ?? null,
      phone:           record.phone           ?? null,
      // lane 72B — see the matching note in ingestRawSourceBatch's own
      // normalized_preview build above; same field, same reader.
      username:        record.username        ?? null,
      city:            record.city            ?? market.city ?? null,
      state:           record.state           ?? market.state ?? null,
      zip:             record.zip             ?? null,
      intentType:      record.intentType,
      behaviorType:    record.behaviorType,
      motivationScore: record.motivationScore ?? null,
      intentSignals:   record.intentSignals   ?? [],
      propertyAddress: record.propertyAddress ?? null,
      mailingAddress:  record.mailingAddress  ?? null,
      sourceUrl:       record.sourceUrl       ?? null,
      leadIdentityKey: identityKey,
      // Rich intent block (buyer/seller/investor/agent + persona + property-alert + addresses/prices)
      // populated by ZenRows + Exa normalizers; null when the scraper produced no scoreable text.
      intent:          record.intent          ?? null,
      // Lane 89B — same field, same reader as ingestRawSourceBatch's build above.
      paid_person_data: record.paidPersonData === true,
    },
    processing_status: 'pending',
    // m647: source_family is the LINEAGE constant the live CHECK admits; the scrape category
    // this function derives moves to scrape_category (mirrors ingestRawSourceBatch's own fix).
    source_family:     'raw',
    scrape_category:   sourceFamily,
    source_channel:    sourceChannel,
    source_subtype:    sourceSubtype,
    identity_key:      identityKey,
  }
}

function deriveSourceFamily(source: string): string {
  if (['zillow', 'realtor', 'redfin', 'trulia', 'zenrows_property'].includes(source)) return 'property_search'
  if (['batchdata_motivated', 'batchdata'].includes(source)) return 'motivated_seller'
  if (['nextdoor', 'facebook_group', 'reddit_intent', 'craigslist_fsbo'].includes(source)) return 'social_intent'
  if (['google_phrase_intent'].includes(source)) return 'search_signal'
  return 'other'
}

// ─── 4. dedupRawAgainstLeadAndContact ────────────────────────────────────────
// THREE-TABLE dedup (owner canonical): raw_scraped_leads AND leads AND contacts,
// matched on exact email/phone (+ exact-name fallback for leads).
// Must not overwrite a real contact unless new confidence is >10% higher.
// Returns DedupResult — never throws.

export async function dedupRawAgainstLeadAndContact(
  params: DedupRawParams,
): Promise<DedupResult> {
  // EVERY query below is scoped to params.brokerageId. It always carried the tenant and
  // never used it: on the service-role client, matching a scraped lead on email, phone or
  // name alone made ANOTHER tenant's lead or contact the "duplicate", and handed their row
  // id back as matchId to the promotion path. The name-only fallback (score 0.80) made
  // that likely rather than theoretical — two tenants can easily both know a John Smith.
  const supabase = createServiceClient()

  const noMatch: DedupResult = {
    isDuplicate: false,
    matchType: null,
    matchId: null,
    matchScore: 0,
    enrichmentConfidenceExisting: null,
    shouldMerge: false,
  }

  try {
    // Check leads by email first (exact), then phone (exact)
    if (params.email) {
      const { data: lead } = await supabase
        .from('leads')
        .select('id, enrichment_confidence, email, phone')
        .eq('brokerage_id', params.brokerageId)
        .eq('email', params.email)
        // A REJECTED lead is retired but still KNOWN: it must match, or the next scrape would mint the same person again.
        .or(`is_active.eq.true,status.eq.${LEAD_REJECTED_STATUS}`)
        .limit(1)
        .maybeSingle()

      if (lead) {
        await logDedupDecision(supabase, params, 'lead', (lead as any).id, 1.0, 'email_exact_match')
        return {
          isDuplicate: true,
          matchType: 'lead',
          matchId: (lead as any).id,
          matchScore: 1.0,
          enrichmentConfidenceExisting: (lead as any).enrichment_confidence ?? null,
          shouldMerge: false,
        }
      }
    }

    if (params.phone) {
      const digits = params.phone.replace(/\D/g, '').slice(-10)
      if (digits.length === 10) {
        const { data: lead } = await supabase
          .from('leads')
          .select('id, enrichment_confidence, email, phone')
          .eq('brokerage_id', params.brokerageId)
          .eq('phone_digits', digits)
          // A REJECTED lead is retired but still KNOWN: it must match, or the next scrape would mint the same person again.
          .or(`is_active.eq.true,status.eq.${LEAD_REJECTED_STATUS}`)
          .limit(1)
          .maybeSingle()

        if (lead) {
          await logDedupDecision(supabase, params, 'lead', (lead as any).id, 0.95, 'phone_exact_match')
          return {
            isDuplicate: true,
            matchType: 'lead',
            matchId: (lead as any).id,
            matchScore: 0.95,
            enrichmentConfidenceExisting: (lead as any).enrichment_confidence ?? null,
            shouldMerge: false,
          }
        }
      }
    }

    // Check contacts by email
    if (params.email) {
      const { data: contact } = await supabase
        .from('contacts')
        .select('id, engagement_score, email, phone')
        .eq('brokerage_id', params.brokerageId)
        .eq('email', params.email)
        .is('deleted_at', null)
        .maybeSingle()

      if (contact) {
        await logDedupDecision(supabase, params, 'contact', (contact as any).id, 1.0, 'email_exact_match')
        return {
          isDuplicate: true,
          matchType: 'contact',
          matchId: (contact as any).id,
          matchScore: 1.0,
          enrichmentConfidenceExisting: null,
          shouldMerge: false,
        }
      }
    }

    // Check raw_scraped_leads (third canonical table) by exact email/phone —
    // the same person scraped twice must not be enriched/promoted twice.
    // Deterministic older-wins rule: only a row created BEFORE this one (or one
    // already promoted — which resolves to its lead) owns the identity.
    if (params.email || params.phone) {
      const { data: self, error: selfErr } = await supabase
        .from('raw_scraped_leads')
        .select('created_at')
        .eq('id', params.rawRecordId)
        .maybeSingle()
      // A refused read is NOT "no owner": the older-wins rule cannot run without this row's clock, so the raw-table
      // check is skipped by name (the leads / contacts checks above already ran) and the refusal is reported.
      if (selfErr) {
        console.warn(`[kernel/scraping] dedup: raw_scraped_leads self read refused (${params.rawRecordId}): ${selfErr.message}`)
        return { ...noMatch, readRefused: `raw_scraped_leads self read refused: ${selfErr.message}` }
      }
      const selfCreatedAt = (self as any)?.created_at ?? null

      const identityFilters = [
        ...(params.email ? [`email.eq.${params.email}`] : []),
        ...(params.phone ? [`phone.eq.${params.phone}`] : []),
      ].join(',')
      const { data: rawCandidates, error: candErr } = await supabase
        .from('raw_scraped_leads')
        .select('id, lead_id, processing_status, created_at')
        .eq('brokerage_id', params.brokerageId)
        .or(identityFilters)
        .neq('id', params.rawRecordId)
        .limit(25)
      if (candErr) {
        console.warn(`[kernel/scraping] dedup: raw_scraped_leads identity read refused (${params.rawRecordId}): ${candErr.message}`)
        return { ...noMatch, readRefused: `raw_scraped_leads identity read refused: ${candErr.message}` }
      }

      const owner = ((rawCandidates ?? []) as any[]).find((r) =>
        r.processing_status === 'promoted' || r.lead_id ||
        (selfCreatedAt && r.created_at && r.created_at < selfCreatedAt),
      )
      if (owner) {
        const matchType = owner.lead_id ? 'lead' as const : 'raw' as const
        const matchId = owner.lead_id ?? owner.id
        await logDedupDecision(supabase, params, matchType, matchId, 1.0, 'raw_identity_match')
        return {
          isDuplicate: true,
          matchType,
          matchId,
          matchScore: 1.0,
          enrichmentConfidenceExisting: null,
          shouldMerge: false,
        }
      }
    }

    // Name + location fuzzy match against leads
    if (params.firstName && params.lastName) {
      const { data: leads } = await supabase
        .from('leads')
        .select('id, enrichment_confidence, first_name, last_name, email, phone')
        .eq('brokerage_id', params.brokerageId)
        .eq('first_name', params.firstName)
        .eq('last_name', params.lastName)
        // A REJECTED lead is retired but still KNOWN: it must match, or the next scrape would mint the same person again.
        .or(`is_active.eq.true,status.eq.${LEAD_REJECTED_STATUS}`)
        .limit(5)

      if (leads && leads.length > 0) {
        const lead = (leads as any[])[0]
        await logDedupDecision(supabase, params, 'lead', lead.id, 0.80, 'name_exact_match')
        return {
          isDuplicate: true,
          matchType: 'lead',
          matchId: lead.id,
          matchScore: 0.80,
          enrichmentConfidenceExisting: lead.enrichment_confidence ?? null,
          shouldMerge: false,
        }
      }
    }

    return noMatch
  } catch {
    // Dedup must never throw — return no-match on error
    return noMatch
  }
}

async function logDedupDecision(
  supabase: ReturnType<typeof createServiceClient>,
  params: DedupRawParams,
  matchType: 'lead' | 'contact' | 'raw',
  matchId: string,
  matchScore: number,
  reason: string,
) {
  await sentinelWrite(supabase, supabase.from('lead_deduplication_log').insert({
    raw_record_id:           params.rawRecordId,
    brokerage_id:            params.brokerageId,
    stage:                   params.stage,
    action_taken:            'skipped',
    skip_reason:             reason,
    match_score:             matchScore,
    match_details:           { match_type: matchType, match_id: matchId },
    duplicate_of_lead_id:    matchType === 'lead'    ? matchId : null,
    duplicate_of_contact_id: matchType === 'contact' ? matchId : null,
    created_at:              new Date().toISOString(),
  }), { table: 'lead_deduplication_log', flow: 'raw_dedup_audit', brokerageId: params.brokerageId ?? null, reason: 'audit row of a dedup decision the caller already acted on' })

  await scrapeEvent(supabase, {
    entity_type: 'raw_scraped_lead',
    entity_id:   params.rawRecordId,
    event_type:  KernelEvent.RAW_RECORD_DEDUPLICATED,
    brokerage_id: params.brokerageId,
    metadata:    { match_type: matchType, match_id: matchId, stage: params.stage, score: matchScore },
    created_at:  new Date().toISOString(),
  })
}

// ─── 5. enrichRawRecord ──────────────────────────────────────────────────────
// Queues enrichment in lead_enrichment_queue and updates raw record status.
// Actual enrichment is run by the enrichment worker — this command owns the queue write.

export async function enrichRawRecord(
  params: EnrichRawRecordParams,
): Promise<{ queued: boolean; queueId: string | null }> {
  const supabase = createServiceClient()

  try {
    // Update raw record to 'enriching'
    const { error: statusErr } = await supabase
      .from('raw_scraped_leads')
      .update({ processing_status: 'enriching', updated_at: new Date().toISOString() })
      .eq('id', params.rawRecordId)
    if (statusErr) {
      console.error('[kernel/scraping] raw_scraped_leads enriching flip refused:', statusErr.message)
      return { queued: false, queueId: null }
    }

    // Write to lead_enrichment_queue — the worker picks this up
    const { data: queueEntry, error: queueErr } = await supabase
      .from('lead_enrichment_queue')
      .insert({
        brokerage_id:      params.brokerageId,
        contact_id:        null,  // raw records have no contact_id yet
        lead_id:           null,  // raw records have no lead_id yet
        status:            'pending',
        enrichment_type:   'skip_trace',
        trigger_type:      'raw_record_ingested',
        enrichments_needed: ['email', 'phone', 'name'],
        max_retries:       3,
        retry_count:       0,
        queued_at:         new Date().toISOString(),
      })
      .select('id')
      .maybeSingle()

    if (queueErr || !queueEntry) {
      // Not queued is not "queued with no id" — the caller is told (lane 88F).
      console.error('[kernel/scraping] lead_enrichment_queue insert refused:', queueErr?.message ?? 'no row returned')
      return { queued: false, queueId: null }
    }
    const queueId = (queueEntry as any)?.id ?? null

    await scrapeEvent(supabase, {
      entity_type: 'raw_scraped_lead',
      entity_id:   params.rawRecordId,
      event_type:  KernelEvent.RAW_RECORD_ENRICHED,
      brokerage_id: params.brokerageId,
      metadata:    { queue_id: queueId },
      created_at:  new Date().toISOString(),
    })

    return { queued: true, queueId }
  } catch {
    return { queued: false, queueId: null }
  }
}

// ─── 6. gateRawRecordToLead ──────────────────────────────────────────────────
// Evaluates whether a raw record has enough identity to be promoted to leads.
// Writes the gating decision to raw_scraped_leads.processing_status.
// Returns GateResult — never throws.
// RULE: AI ISA is NOT assigned here. Only at handleLeadCaptured() post-promotion.

export async function gateRawRecordToLead(
  params: GateRawRecordToLeadParams,
): Promise<GateResult> {
  const supabase = createServiceClient()

  // Territory gate — confirm record geography is inside the scraped market
  if (params.marketId && params.normalizedCity) {
    const { data: market } = await supabase
      .from('lead_scraping_markets')
      .select('city, state, zip_codes')
      .eq('id', params.marketId)
      .maybeSingle()

    if (market) {
      const marketCity = (market as any).city?.toLowerCase()
      const recordCity = params.normalizedCity?.toLowerCase()
      const marketState = (market as any).state?.toLowerCase()
      const recordState = params.normalizedState?.toLowerCase()

      const inTerritory =
        (recordCity && marketCity && recordCity.includes(marketCity)) ||
        (recordState && marketState && recordState === marketState) ||
        ((market as any).zip_codes?.includes(params.normalizedZip))

      if (!inTerritory) {
        const { error: tmErr } = await supabase.from('raw_scraped_leads')
          .update({ processing_status: 'territory_mismatch', updated_at: new Date().toISOString() })
          .eq('id', params.rawRecordId)
        if (tmErr) console.error('[kernel/scraping] territory_mismatch status write refused:', tmErr.message)
        await scrapeEvent(supabase, {
          entity_type: 'raw_scraped_lead',
          entity_id:   params.rawRecordId,
          event_type:  KernelEvent.RAW_RECORD_TERRITORY_GATED,
          brokerage_id: params.brokerageId,
          metadata:    { record_city: recordCity, market_city: marketCity },
          created_at:  new Date().toISOString(),
        })
        return { decision: 'territory_mismatch', reason: `Record city ${recordCity} outside market ${marketCity}, ${marketState}${tmErr ? ` (status write refused: ${tmErr.message})` : ''}` }
      }
    }
  }

  // Identity gate — require at least one usable anchor before enrichment spend
  if (!params.passesIdentityGate) {
    const { error: idErr } = await supabase.from('raw_scraped_leads')
      .update({ processing_status: 'insufficient_identity', updated_at: new Date().toISOString() })
      .eq('id', params.rawRecordId)
    if (idErr) console.error('[kernel/scraping] insufficient_identity status write refused:', idErr.message)
    await scrapeEvent(supabase, {
      entity_type: 'raw_scraped_lead',
      entity_id:   params.rawRecordId,
      event_type:  KernelEvent.RAW_RECORD_IDENTITY_GATED,
      brokerage_id: params.brokerageId,
      metadata:    {},
      created_at:  new Date().toISOString(),
    })
    return { decision: 'insufficient_identity', reason: `No email, phone, full name+location, or property address${idErr ? ` (status write refused: ${idErr.message})` : ''}` }
  }

  await scrapeEvent(supabase, {
    entity_type: 'raw_scraped_lead',
    entity_id:   params.rawRecordId,
    event_type:  KernelEvent.RAW_RECORD_VIABILITY_GATED,
    brokerage_id: params.brokerageId,
    metadata:    { decision: 'pass' },
    created_at:  new Date().toISOString(),
  })

  return { decision: 'pass', reason: 'Identity gate passed' }
}


// ─── 8. loadScrapingDiagnostics ──────────────────────────────────────────────
// Loads all 9 visibility dimensions required by the diagnostics UI.
// Single kernel call — no ad-hoc queries in pages or client components.

export async function loadScrapingDiagnostics(
  params: ScrapingDiagnosticsParams,
): Promise<ScrapingDiagnosticsData> {
  const supabase = createServiceClient()
  const limit = params.limit ?? 50
  // The tenant, when the scope names one; null ONLY for a platformScope the caller wrote down.
  const tenant = scopeBrokerageId(params.scope)

  // The tenant disjunction is applied while the chain is still a FILTER builder.
  // `.or()` is declared on PostgrestFilterBuilder; `.order()` / `.limit()` return
  // a PostgrestTransformBuilder, which does not declare it — so scoping after
  // those would still run but would not type-check.
  const cronBase = supabase
    .from('cron_execution_logs')
    .select('id, cron_name, cron_path, status, duration_ms, records_processed, error_message, started_at, completed_at')

  const cronQuery = (tenant
    ? cronBase.or(`brokerage_id.is.null,brokerage_id.eq.${tenant}`)
    : cronBase)
    .order('started_at', { ascending: false })
    .limit(30)

  // ── CROSS-TENANT (wave 159, lane 159A4, §7.2) ─────────────────────────────────────────────────────────────────────────
  // Only the cron history (above) and the executions (an in-memory filter) honoured `brokerageId`. Every other dimension
  // ran on the SERVICE client with no tenant predicate, so a broker of tenant T read EVERY tenant's markets (names, cities,
  // budgets, spend), raw-record funnel and gating messages, dedup decisions, failed batches and BatchData subscriptions
  // (webhook URLs). Each read below is now pinned to the tenant IN THE QUERY when one is named (`.eq` — these rows are
  // tenant-owned; unlike cron sweeps there is no untenanted platform row to keep). BatchData subscriptions carry no
  // brokerage column: they are pinned through the tenant's OWN market ids, read first (a refused read → none, said).
  // The global view is a platformScope the page writes down for a proven platform superadmin — never an absent tenant.
  let tenantMarketIds: string[] | null = null
  let tenantMarketReadError: string | null = null
  if (tenant) {
    const { data: ownMarkets, error: ownMarketsErr } = await supabase.from('lead_scraping_markets').select('id').eq('brokerage_id', tenant)
    if (ownMarketsErr) tenantMarketReadError = ownMarketsErr.message
    tenantMarketIds = ((ownMarkets ?? []) as Array<{ id: string }>).map((m) => m.id)
  }
  const pin = <Q,>(q: Q): Q => applyTenantScope(q as any, params.scope) as Q
  const NO_MARKET = '00000000-0000-0000-0000-000000000000'
  const smartSearchBase = supabase
    .from('batchdata_smart_search_subscriptions')
    .select('id, market_id, quicklist, subscription_id, status, webhook_url, last_error, last_reconciled_at, renewed_at')
  const smartSearchQuery = (tenantMarketIds ? smartSearchBase.in('market_id', tenantMarketIds.length ? tenantMarketIds : [NO_MARKET]) : smartSearchBase)
    .order('last_reconciled_at', { ascending: false, nullsFirst: false })
    .limit(limit)

  const [
    marketsResult,
    executionsResult,
    rawLeadsResult,
    dedupResult,
    cronResult,
    failedBatchesResult,
    smartSearchResult,
  ] = await Promise.all([
    pin(supabase
      .from('lead_scraping_markets')
      .select('id, name, city, state, enabled_sources, monthly_budget_usd, spend_this_month, is_active, last_scraped_at'))
      .order('priority', { ascending: false })
      .limit(limit),

    pin(supabase
      .from('scraper_executions')
      // duplicates_skipped (wave 152): the cost-of-discovery half — what a run paid for that the platform already held.
      .select('id, scraper_type, status, started_at, completed_at, total_items_found, leads_created, duplicates_skipped, api_cost, error_message, brokerage_id'))
      .order('started_at', { ascending: false })
      .limit(40),

    // Raw records — for funnel + gating decisions
    pin(supabase
      .from('raw_scraped_leads')
      .select('id, source, processing_status, error_message, created_at'))
      .order('created_at', { ascending: false })
      .limit(10000),

    // Dedup log — decisions
    pin(supabase
      .from('lead_deduplication_log')
      .select('id, raw_record_id, stage, action_taken, skip_reason, match_score, old_enrichment_confidence, new_enrichment_confidence, created_at'))
      .order('created_at', { ascending: false })
      .limit(100),

    // Cron run history.
    //
    // TENANT SCOPE — this runs on a SERVICE client, so RLS is bypassed and the
    // predicate below IS the boundary. It is written to compute exactly what
    // `cron_execution_logs`' own SELECT policy computes for a session client:
    //
    //     (brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())
    //
    // `tenant` is null ONLY for a platformScope — the single caller,
    // app/dashboard/admin/scrape-diagnostics/page.tsx, writes one down for a
    // proven platform superadmin and a tenantScope for every other seat it
    // admits. So: a superadmin sees every tenant's runs; a
    // broker sees their OWN tenant's runs plus the untenanted platform sweeps,
    // and never another tenant's job names or failure messages.
    //
    // IT IS AN `.or()`, NOT AN `.eq()`, AND THAT IS THE WHOLE POINT. `NULL =
    // <uuid>` is NULL, so an `.eq()` would silently drop every platform sweep —
    // and every row this ledger currently receives is one: all 130
    // `createCronRunContextAction` call sites pass no brokerage_id, and the two
    // direct writers (api/cron/health-check, api/cron/contact-enrichment) stamp
    // an explicit `brokerage_id: null`. An `.eq()` would leave this panel blank.
    cronQuery,

    // Failed batches — retryable
    pin(supabase
      .from('scraper_executions')
      .select('id, scraper_type, brokerage_id, status, started_at, completed_at, total_items_found, leads_created, error_message'))
      .eq('status', 'failed')
      .order('started_at', { ascending: false })
      .limit(20),
    smartSearchQuery,
  ])

  // A REFUSED READ IS NOT AN EMPTY ONE. supabase-js RESOLVES a failed query, so
  // every `result.data ?? []` below used to render a broken read as a healthy
  // zero — on the page whose whole purpose is telling the operator what the
  // pipeline is doing. Nothing threw and nothing was logged. Empty is a
  // legitimate answer here (the platform has no scraped data yet), which is
  // precisely why a failure could not be told apart from one by looking.
  const readErrors: ScrapingDiagnosticsData['readErrors'] = []
  const collect = (dimension: string, result: { error: { message: string } | null }) => {
    if (result.error) {
      console.error(`[scraping-diagnostics] ${dimension} read FAILED: ${result.error.message}`)
      readErrors.push({ dimension, message: result.error.message })
    }
  }
  collect('markets',        marketsResult)
  collect('executions',     executionsResult)
  collect('funnel',         rawLeadsResult)     // funnel + gatingDecisions both derive from this
  collect('dedupDecisions', dedupResult)
  collect('cronHistory',    cronResult)
  collect('smartSearchSubscriptions', smartSearchResult)
  collect('failedBatches',  failedBatchesResult)
  // The tenant's own market ids pin the BatchData read — a refused read there shows NO subscriptions and says why.
  // (Read BEFORE the parallel batch, so it is reported here rather than counted among the batch's reads.)
  if (tenantMarketReadError) {
    console.error(`[scraping-diagnostics] tenantMarkets read FAILED: ${tenantMarketReadError}`)
    readErrors.push({ dimension: 'tenantMarkets', message: tenantMarketReadError })
  }

  // Apply brokerage filter to executions if provided
  const executions = ((executionsResult.data ?? []) as any[]).filter(
    e => !tenant || e.brokerage_id === tenant,
  )

  // Aggregate funnel from raw records
  const funnelMap: Record<string, Record<string, number>> = {}
  for (const row of (rawLeadsResult.data ?? []) as any[]) {
    const src    = row.source            ?? 'unknown'
    const status = row.processing_status ?? 'unknown'
    if (!funnelMap[src])         funnelMap[src]         = {}
    if (!funnelMap[src][status]) funnelMap[src][status] = 0
    funnelMap[src][status]++
  }

  const funnel = Object.entries(funnelMap).flatMap(([source, statuses]) =>
    Object.entries(statuses).map(([processing_status, count]) => ({
      source,
      processing_status,
      count,
    }))
  )

  // Gating decisions — raw records in terminal non-promoted states
  const gatingStatuses = new Set([
    'territory_mismatch',
    'insufficient_identity',
    'insufficient_identity_for_promotion',
    'error',
    'failed',
  ])
  const gatingDecisions = ((rawLeadsResult.data ?? []) as any[])
    .filter(r => gatingStatuses.has(r.processing_status))
    .slice(0, 100)
    .map(r => ({
      id:                r.id,
      processing_status: r.processing_status,
      source:            r.source,
      error_message:     r.error_message ?? null,
      created_at:        r.created_at,
    }))

  return {
    markets:        (marketsResult.data    ?? []) as ScrapingDiagnosticsData['markets'],
    executions:     executions             as ScrapingDiagnosticsData['executions'],
    funnel,
    dedupDecisions: (dedupResult.data      ?? []) as ScrapingDiagnosticsData['dedupDecisions'],
    gatingDecisions,
    cronHistory:    (cronResult.data       ?? []) as ScrapingDiagnosticsData['cronHistory'],
    failedBatches:  (failedBatchesResult.data ?? []) as ScrapingDiagnosticsData['failedBatches'],
    smartSearchSubscriptions: (smartSearchResult.data ?? []) as ScrapingDiagnosticsData['smartSearchSubscriptions'],
    readErrors,
  }
}

// ─── 9. retryFailedSourceBatch ───────────────────────────────────────────────
// Resets all 'error' raw_scraped_leads records associated with a failed
// scraper_execution back to 'pending' so the pipeline-processor can reprocess them.
// Updates the execution record status to allow re-run.

export async function retryFailedSourceBatch(
  params: RetryFailedBatchParams,
): Promise<RetryBatchResult> {
  const supabase = createServiceClient()

  try {
    // Validate the execution exists and belongs to this brokerage
    const { data: execution } = await supabase
      .from('scraper_executions')
      .select('id, status, scraper_type, brokerage_id')
      .eq('id', params.executionId)
      .eq('brokerage_id', params.brokerageId)
      .maybeSingle()

    if (!execution || (execution as any).status !== 'failed') {
      return { success: false, rawRecordsRequeued: 0, error: 'Execution not found or not in failed state' }
    }

    // Find all raw records from this execution that are in error state
    const { data: errorRecords } = await supabase
      .from('raw_scraped_leads')
      .select('id')
      .eq('scraper_execution_id', params.executionId)
      .eq('processing_status', 'error')

    const recordIds = ((errorRecords ?? []) as any[]).map(r => r.id)

    if (recordIds.length === 0) {
      return { success: true, rawRecordsRequeued: 0, error: null }
    }

    // Reset raw records to pending
    const { data: requeued, error: requeueErr } = await supabase
      .from('raw_scraped_leads')
      .update({
        processing_status: 'pending',
        error_message:     null,
        updated_at:        new Date().toISOString(),
      })
      .in('id', recordIds)
      .select('id')
    if (requeueErr) {
      return { success: false, rawRecordsRequeued: 0, error: `raw_scraped_leads requeue refused: ${requeueErr.message}` }
    }
    const requeuedCount = (requeued ?? []).length

    // Reset execution status
    const { error: execResetErr } = await supabase
      .from('scraper_executions')
      .update({
        status:        'pending',
        error_message: null,
        completed_at:  null,
        leads_created: 0,
      })
      .eq('id', params.executionId)
    if (execResetErr) {
      return { success: false, rawRecordsRequeued: requeuedCount, error: `${requeuedCount} record(s) requeued but the execution reset was refused: ${execResetErr.message}` }
    }

    // Emit SCRAPE_BATCH_RETRIED event
    await scrapeEvent(supabase, {
      entity_type: 'scraper_execution',
      entity_id:   params.executionId,
      event_type:  KernelEvent.SCRAPE_BATCH_RETRIED,
      brokerage_id: params.brokerageId,
      metadata:    {
        records_requeued: requeuedCount,
        retried_by:       params.retriedByUserId,
        scraper_type:     (execution as any).scraper_type,
      },
      created_at:   new Date().toISOString(),
    })

    return { success: true, rawRecordsRequeued: requeuedCount, error: null }
  } catch (err) {
    return { success: false, rawRecordsRequeued: 0, error: err instanceof Error ? err.message : String(err) }
  }
}
