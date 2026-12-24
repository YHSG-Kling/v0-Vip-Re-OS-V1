import "server-only"
// ── Was 'use server' until wave 85 (integrator): every export of a "use server"
// file is a PUBLIC HTTP endpoint (CLAUDE.md §4), so processRawRecord(rawRecordId,
// brokerageId) was callable by anyone with a caller-chosen brokerage. It is a
// server library: its callers (lead-scraping cron, unknown-sender webhook,
// listing radar, deal-room demo, the gated scrape-social-media action) resolve
// the tenant themselves. It also read raw_scraped_leads on the cookie client,
// whose RLS admits only a logged-in platform admin / AI-ISA seat — the cron and
// webhooks run with no session, so every read came back "Raw record not found".
// Raw rows are platform-owned until promotion, so it reads on the service client.

import { createServiceClient } from '@/lib/supabase/service'
import { isTerminalRawProcessingStatus, type RawProcessingStatus, type DedupeStatus } from "./processing-status"
// Wave 159 Dec 23 (lane ID): calculateFuzzyMatch + isConfidentMatch no longer decide a dedup here — THE identity verdict does (lib/contact-pipeline/contact-capture.ts judgeIdentityTiers / bestCaptureMatch, loaded lazily in findBestMatch below).
import { extractPropertySpecs, leadSpecPatch, contactSpecPatch } from '@/lib/data-steward/property-spec-extractor'
import { skipTraceWithPeopleData, PEOPLEDATA_MATCH_COST_USD, PEOPLEDATA_NO_MATCH_COST_USD } from '@/lib/external/peopledata-client'
import { deriveSocialProfileUrl, decideHandleIdentityMatch, HANDLE_IDENTITY_TOP_LIKELIHOOD } from './social-identity-resolve'
import { meterVendorSpend } from '@/lib/vendor-governance/meter-vendor'
// Lane 83A — THE ONE PeopleData profile builder (also used by the enrichment drain), so a lead born
// from a scrape carries the same demographics blob as a drained one.
import { buildPeopleDataProfile, demographicsFromProfile, peopleDataProfileToLeadColumns, householdFinancialsFromBatchData, mergeHouseholdFinancials, stampFieldProvenance, withFieldProvenance, fieldProvenanceOf, peopleDataContactPointProvenance, enrichmentProviderOf } from './enrichment-column-map'
import { mergeEnrichment, shouldGapFill, enrichViaPerplexity, type BaseEnrichment } from './perplexity-enrichment'
import { recordAcquisitionIntents } from './acquisition-coverage'
// Lane 90B — THE email rule (pure, no I/O) decides what is an enrichment anchor before any spend.
import { leadEmailProblem as leadEmailProblemPure, subjectKindLeadProblem } from './canonical-lead-eligibility'
// Wave 151 (lane 151C) — the freshness policy per signal type HOLDS a stale / history / contradicted observation BEFORE any
// enrichment spend, and the ONE leads.enrichment_status vocabulary says 'partial' when no provider answered.
import { evaluateFreshness, isFreshnessVerdict } from './freshness'
import { leadEnrichmentStatusFor } from './enrichment-retry'
import { mergeSourceFacts } from '@/lib/identity/subject-identity'
import { KernelEvent } from '@/lib/kernel/events'
import { sentinelWrite } from '@/lib/kernel/write-sentinel'
import { emitKernelEvent } from '@/lib/kernel/emit'
// Wave 102 (lane 102A) — THE person identity/evidence layer under leads/contacts (m697). Every dedup
// verdict and every promotion here already decides "same person or not"; the decision is mirrored as
// evidence on the ONE person row (lib/kernel/person-identity.ts), never a second dedup.
import { resolvePerson, resolveSurvivorPerson, linkPersonEvidence, type PersonEntityType, type PersonMatchMethod } from '@/lib/kernel/person-identity'
import {
  calculateSourceScore,
  getSourceSemantics,
  scoreToUrgencyLevel,
  recordMatchesTerritory,
  hasScoringEntry,
  deliversPaidPersonData,
  recencyWindowForSource,
} from './source-intent-map'

// ─── Processing status state machine ─────────────────────────────────────────
// pending → processing → queued_for_enrichment | duplicate_pre_enrich
//   → enriching → duplicate_post_enrich | territory_mismatch
//   | insufficient_contact_data | insufficient_identity
//   | insufficient_identity_for_promotion → promoted | error
// ─────────────────────────────────────────────────────────────────────────────

// The vocabulary moved to lib/lead-pipeline/processing-status.ts so the cockpit
// and the database CHECK are generated from the SAME list. It used to be
// declared here and hand-copied into lead-intake-cockpit's REJECTION_STATUSES.
type ProcessingStatus = RawProcessingStatus

// RawRecord shape after reading from raw_scraped_leads
interface RawRecord {
  id: string
  brokerage_id: string
  /** C35 (m961) — the RawData subject; null on a pre-m961 row (normalized_preview.rawdata carries it too). */
  subject_kind?: string | null
  /** C35 (m961) + wave 151 (m967): the dates the freshness gate reads (null on a pre-m961 row; normalized_preview.rawdata
   *  carries the m961 ones; last_verified_at / freshness_verdict exist once m967 is applied). */
  signal_at?: string | null
  observed_at?: string | null
  ttl_expires_at?: string | null
  last_verified_at?: string | null
  freshness_verdict?: string | null
  evidence?: Record<string, unknown> | null
  created_at?: string | null
  market_id: string | null
  source: string
  source_record_id: string | null
  processing_status: ProcessingStatus
  raw_data: Record<string, unknown> | null
  // First-class identity + physical-address columns (parity with leads/contacts).
  // Mirror normalized_preview; preferred when resolving so the raw row maps column-to-column.
  first_name?: string | null
  last_name?: string | null
  email?: string | null
  phone?: string | null
  address?: string | null
  city?: string | null
  state?: string | null
  zip_code?: string | null
  /** The PLATFORM-paid per-record scrape cost lib/kernel/scraping.ts stamped at ingest (lane 90B:
   *  carried onto leads.cost_per_record at promotion — no door wrote that column before). */
  cost_per_record?: number | null
  normalized_preview: {
    firstName?: string | null
    lastName?: string | null
    email?: string | null
    phone?: string | null
    /** lane 72B — the scraped post-author/handle, when the source is a
     *  social_intent lane and no name/email/phone was on the post. Written by
     *  lib/kernel/scraping.ts's ingestRawSourceBatch/normalizeRawSourceRecord;
     *  read below to resolve identity via PeopleData when it is the ONLY
     *  identity signal this record carries. */
    username?: string | null
    city?: string | null
    state?: string | null
    zip?: string | null
    intentType?: string
    behaviorType?: string
    motivationScore?: number | null
    intentSignals?: string[]
    propertyAddress?: string | null
    mailingAddress?: string | null
    sourceUrl?: string | null
    leadIdentityKey?: string | null
    /** Lane 89B — the vendor sold the person's contact points with this record (BatchData
     *  contact dataset). Stamped by lib/kernel/scraping.ts; read below to skip PeopleData. */
    paid_person_data?: boolean | null
  } | null
  // First-class mailing breakdown columns on raw_scraped_leads (populated at
  // ingestion / enrichment). Kept distinct from the physical address because a
  // contact can own a property but not live there.
  mailing_address?: string | null
  mailing_address_source?: string | null
  mailing_address_verified?: boolean | null
  mailing_city?: string | null
  mailing_state?: string | null
  mailing_zip?: string | null
  /** 'platform' (platform-scraped inventory, Engine 1 distributes) | 'brokerage'. */
  source_origin?: 'platform' | 'brokerage' | null
  /** Wave 66 lanes tag the channel here (e.g. "batchdata_smart_search", "nextdoor_chatter")
   *  even when `source` itself carries a more generic/legacy value — see the scoring
   *  fallback below. */
  source_channel?: string | null
  lead_id: string | null
  error_message: string | null
}

export interface PipelineResult {
  success: boolean
  action: 'created' | 'merged' | 'skipped'
  leadId?: string
  reason: string
  stage: string
}

// Helper — update processing_status on raw_scraped_leads
async function setStatus(
  supabase: ReturnType<typeof createServiceClient>,
  rawRecordId: string,
  status: ProcessingStatus,
  errorMessage?: string,
  // dedupeComplete — pass true from every call site that is reached ONLY after
  // both dedupe passes have run (a verdict was reached, whether duplicate or
  // clear). See processing-status.ts's DEDUPE_STATUSES header for the full story:
  // this is the writer the raw-lead admin bench's reader
  // (app/actions/lead-promotion/promote-lead.ts:101,124) never had.
  opts?: { dedupeComplete?: boolean },
): Promise<boolean> {
  // READ (lane 88F). Every gate verdict in this file lands here; a refused status write
  // left the raw row 'pending' and the next sweep re-ran (and re-billed) it silently.
  const { error } = await supabase
    .from('raw_scraped_leads')
    .update({
      processing_status: status,
      ...(errorMessage ? { error_message: errorMessage } : {}),
      // TERMINAL = every status outside IN_FLIGHT_STATUSES (processing-status.ts,
      // derived — not a hand-picked 'promoted' | 'error' list, which used to leave
      // duplicate_pre_enrich / duplicate_post_enrich / territory_mismatch /
      // insufficient_identity / insufficient_identity_for_promotion /
      // unassigned_no_market with no processed_at, even though every one of them
      // stops the record for this attempt. relisting-detector.ts:46,55 reads this
      // column and falls back to created_at when it's null.
      ...(isTerminalRawProcessingStatus(status) ? { processed_at: new Date().toISOString() } : {}),
      ...(opts?.dedupeComplete ? { dedupe_status: 'complete' satisfies DedupeStatus } : {}),
    })
    .eq('id', rawRecordId)
  if (error) {
    console.error(`[pipeline-processor] raw ${rawRecordId} status '${status}' write refused:`, error.message)
    return false
  }
  return true
}

export async function processRawRecord(rawRecordId: string, brokerageId?: string | null): Promise<PipelineResult> {
  const supabase = createServiceClient()

  // ── STEP 3: Read from raw_scraped_leads (not batchdata_motivated_sellers_raw) ──
  await setStatus(supabase, rawRecordId, 'processing')

  const { data: rawRecord, error: fetchError } = await supabase
    .from('raw_scraped_leads')
    .select('*')
    .eq('id', rawRecordId)
    .single()

  if (fetchError || !rawRecord) {
    return {
      success: false,
      action: 'skipped',
      reason: 'Raw record not found',
      stage: 'fetch',
    }
  }

  const rec = rawRecord as RawRecord

  // ── STEP 3: Resolve fields — first-class raw column → normalized_preview → raw_data ──
  const firstName  = rec.first_name ?? rec.normalized_preview?.firstName  ?? (rec.raw_data?.firstName  as string | undefined) ?? null
  const lastName   = rec.last_name  ?? rec.normalized_preview?.lastName   ?? (rec.raw_data?.lastName   as string | undefined) ?? null
  const email      = rec.email      ?? rec.normalized_preview?.email      ?? (rec.raw_data?.email      as string | undefined) ?? null
  const phone      = rec.phone      ?? rec.normalized_preview?.phone      ?? (rec.raw_data?.phone      as string | undefined) ?? null
  const city       = rec.city       ?? rec.normalized_preview?.city       ?? (rec.raw_data?.city       as string | undefined) ?? null
  const state      = rec.state      ?? rec.normalized_preview?.state      ?? (rec.raw_data?.state      as string | undefined) ?? null
  // lane 72B — see the RawRecord.normalized_preview.username doc comment above.
  const username   = rec.normalized_preview?.username ?? null

  // ── C35 SUBJECT GATE — before ANY spend (wave 150, lane 150EFG; canary 4) ───────────────────
  // A market article, an anonymous question, a civic event, a listing, a property, a business or an
  // LLC / trust / estate is EVIDENCE, not a person: it never buys a PeopleData lookup and never walks
  // to the Lead door (canonical-lead-eligibility.ts subjectKindLeadProblem — the same rule the
  // promotion gate applies below). Read from the m961 column, else the producer's verbatim envelope.
  const subjectKind = rec.subject_kind ?? ((rec.normalized_preview as any)?.rawdata?.subject_kind as string | undefined) ?? null
  const subjectProblem = subjectKindLeadProblem(subjectKind)
  if (subjectProblem) {
    // No dedupe verdict is claimed: this gate stops BEFORE either dedupe pass runs (processing-status.ts).
    await setStatus(supabase, rawRecordId, 'insufficient_identity', subjectProblem)
    await logDeduplication({
      raw_record_id:             rawRecordId,
      // The log's live CHECK (lead_deduplication_log.stage) has no subject stage — the subject gate IS an
      // identity gate (who is this about?), so it logs under that word with the gate named in the details.
      stage:                     'identity_gate',
      match_score:               0,
      match_details:             { gate: 'subject', subject_kind: subjectKind },
      action_taken:              'skipped',
      skip_reason:               subjectProblem,
      new_enrichment_confidence: null,
    }, supabase)
    return { success: false, action: 'skipped', reason: subjectProblem, stage: 'subject_gate' }
  }

  // ── FRESHNESS HOLD — before ANY spend (wave 151, lane 151C; owner: "you don't want to bring in old and stale data") ──
  // The producer judged the observation at intake (evidence.freshness); it is judged AGAIN here because time has passed
  // in the queue (TTL), a replay may have re-verified it (last_verified_at, m967) and the policy may have changed
  // (lib/lead-pipeline/freshness.ts evaluateFreshness — one policy per signal class). A stale, contradicted, TTL-lapsed or
  // history-as-intent observation is HELD: processing_status 'held_stale' with the reason on the row. It stays at its
  // evidence level and never buys a lookup or walks to the Lead door on this signal. No dedupe verdict is claimed.
  const rawdataEnvelope = ((rec.normalized_preview as any)?.rawdata ?? null) as { signal_at?: string | null; observed_at?: string | null; ttl_expires_at?: string | null } | null
  // The producer's own verdict (raw_scraped_leads.freshness_verdict, m967) is read FIRST: a row it already judged stale /
  // history / contradicted is held on that verdict — the policy's stored reason — before any re-judgement; only a fresh /
  // aging / undated (or pre-m967 null) row is re-judged against today's clock below.
  const storedVerdict = isFreshnessVerdict(rec.freshness_verdict) ? rec.freshness_verdict : null
  if (storedVerdict === "stale" || storedVerdict === "history" || storedVerdict === "contradicted") {
    const storedReason = String((rec.evidence as { freshness?: { hold_reason?: unknown } } | null)?.freshness?.hold_reason ?? rec.error_message ?? `the producer judged this observation ${storedVerdict} under its freshness policy`)
    const heldWritten = await setStatus(supabase, rawRecordId, 'held_stale', storedReason)
    return { success: false, action: 'skipped', reason: heldWritten ? storedReason : `${storedReason} (the held_stale status write was refused — m967 not applied?)`, stage: 'freshness_gate' }
  }
  const freshness = evaluateFreshness({
    source: rec.source, behaviorType: rec.normalized_preview?.behaviorType ?? null, intentSignals: rec.normalized_preview?.intentSignals ?? null, subjectKind,
    signalAt: rec.signal_at ?? rawdataEnvelope?.signal_at ?? null,
    observedAt: rec.observed_at ?? rawdataEnvelope?.observed_at ?? rec.created_at ?? null,
    lastVerifiedAt: rec.last_verified_at ?? null,
    ttlExpiresAt: rec.ttl_expires_at ?? rawdataEnvelope?.ttl_expires_at ?? null,
    sourceWindowDays: recencyWindowForSource(rec.source),
  })
  if (freshness.hold) {
    const holdReason = freshness.holdReason ?? freshness.why
    const heldWritten = await setStatus(supabase, rawRecordId, 'held_stale', holdReason)
    // The verdict is evidence on the row too (m961 jsonb) — error read, never silent.
    const { error: freshnessEvidenceErr } = await supabase
      .from('raw_scraped_leads')
      .update({ evidence: { ...(rec.evidence ?? {}), freshness: { verdict: freshness.verdict, signal_class: freshness.signalClass, policy: freshness.policy, anchor: freshness.anchor, age_days: freshness.ageDays, score: freshness.score, hold: true, hold_reason: holdReason, judged_at: new Date().toISOString() } } })
      .eq('id', rawRecordId)
    if (freshnessEvidenceErr) console.warn('[pipeline-processor] freshness evidence write refused:', freshnessEvidenceErr.message)
    return { success: false, action: 'skipped', reason: heldWritten ? holdReason : `${holdReason} (the held_stale status write was refused — m967 not applied? — the row stays out of the pending sweep)`, stage: 'freshness_gate' }
  }

  // ── Territory gate — block before enrichment spend ────────────────────────
  // Load the market this record was scraped for and check city/state/zip match.
  // Raw records are platform-owned (brokerage_id NULL) until promotion; the
  // owning brokerage is resolved here from the scraped market's territory.
  let marketBrokerageId: string | null = null
  if (rec.market_id) {
    const { data: market } = await supabase
      .from('lead_scraping_markets')
      .select('city, state, zip_codes, brokerage_id')
      .eq('id', rec.market_id)
      .single()

    if (market) {
      marketBrokerageId = (market as { brokerage_id?: string | null }).brokerage_id ?? null
      const recordGeo = {
        city:  rec.normalized_preview?.city  ?? (rec.raw_data?.city  as string | null) ?? null,
        state: rec.normalized_preview?.state ?? (rec.raw_data?.state as string | null) ?? null,
        zip:   (rec.normalized_preview as any)?.zip ?? (rec.raw_data?.zip as string | null) ?? null,
      }

      const inTerritory = recordMatchesTerritory(recordGeo, market)

      if (!inTerritory) {
        await setStatus(supabase, rawRecordId, 'territory_mismatch')
        await logDeduplication({
          raw_record_id:             rawRecordId,
          stage:                     'territory_gate',
          match_score:               0,
          match_details:             { record_city: recordGeo.city, record_state: recordGeo.state, record_zip: recordGeo.zip, market_city: market.city, market_state: market.state },
          action_taken:              'skipped',
          skip_reason:               `Territory mismatch: ${recordGeo.city ?? recordGeo.zip} not in market ${market.city}, ${market.state}`,
          new_enrichment_confidence: null,
        }, supabase)
        return {
          success: false,
          action:  'skipped',
          reason:  `Territory mismatch: record geography is outside the scraped market`,
          stage:   'territory_gate',
        }
      }
    }
  }

  // ── Resolve the owning brokerage ──────────────────────────────────────────
  // Prefer an explicit brokerageId (manual broker-triggered scrapes) and fall
  // back to the brokerage that owns the scraped market (scheduled platform
  // scraping leaves raw_scraped_leads.brokerage_id NULL). Without either, the
  // record cannot be promoted to a tenant-scoped lead.
  //
  // Lane 85B — a BROKERAGE-origin raw row with no market (a first-party, non-territory source: the
  // unknown inbound-email sender, owner wave 85 "an unknown sender needs to go through enrichment
  // before lead gate") carries its owner on its own brokerage_id, stamped server-side at ingest from
  // the route's VERIFIED mailbox binding (never a body, §4). The stranded sweep calls
  // processRawRecord(id) with no brokerageId, so without this fallback such a row could never be
  // re-gated — it would fall to unassigned_no_market on its first retry. Platform-origin rows are
  // unaffected (their brokerage_id is NULL until Engine 1 distributes them).
  const rowBrokerageId = (rec.source_origin ?? 'brokerage') === 'brokerage' ? (rec.brokerage_id ?? null) : null
  const effectiveBrokerageId = brokerageId ?? marketBrokerageId ?? rowBrokerageId
  if (!effectiveBrokerageId) {
    await setStatus(supabase, rawRecordId, 'unassigned_no_market')
    return {
      success: false,
      action: 'skipped',
      reason: 'Cannot resolve owning brokerage (no brokerageId passed and no market territory)',
      stage: 'brokerage_resolution',
    }
  }

  // ── Source semantics — score and derive intent fields ─────────────────────
  // Computed once before the identity gate; used on promotion.
  //
  // WAVE 66 HARDENING: a wave-65/66 ingest lane can tag a record's `source_channel`
  // with a distinct, more specific channel (e.g. "batchdata_smart_search",
  // "nextdoor_chatter") than whatever ended up in the per-record `source` column.
  // Prefer `source` when it resolves to a REAL scoring entry (the common case —
  // most sources are already this specific); fall back to `source_channel` only
  // when `source` does NOT (hasScoringEntry, never the silent FALLBACK_DEFINITION),
  // so a channel with no scoring entry of its own is never scored as a stranger by
  // accident. This never overrides an already-correct, more specific `source`.
  const scoringSource =
    hasScoringEntry(rec.source) ? rec.source
    : (rec.source_channel && hasScoringEntry(rec.source_channel)) ? rec.source_channel
    : rec.source
  const sourceSemantics = getSourceSemantics(scoringSource)
  const computedScore   = calculateSourceScore(
    scoringSource,
    rec.normalized_preview?.intentSignals ?? [],
  )
  // urgency_level is derived from the FUSED score at promotion (scoreToUrgencyLevel below),
  // so the deterministic source baseline alone is no longer used for it here.

  // ── STEP 4B: Identity gate — require at least one usable anchor ────────────
  // Anchors: email, phone, full name + location, property address, or (lane
  // 72B) a scraped social HANDLE — the shape a post-author/behavioral-intent
  // signal actually arrives in (owner: "raw leads that may come in from the
  // scrapers especially from posts or behavioral signal intent online"). This
  // is the SAME bar isViableRecord() (lib/lead-pipeline/raw-record-types.ts)
  // already cleared to let the row exist as a raw_scraped_leads record in the
  // first place — a username-only record used to pass THAT gate and then die
  // here, one step later, never having reached PeopleData at all.
  // Lane 90B — an email THE gate would refuse (invalid / disposable / automated mailbox — the one rule,
  // canonical-lead-eligibility.ts::leadEmailProblem) is not an identity anchor and buys nothing from
  // PeopleData: `noreply@forsalebyowner.com` on a scraped FSBO card, or a portal's relay address, used
  // to clear this gate as "an email", be handed to PDL ($0.25/match) and then be refused at the
  // promotion gate as an automated mailbox. It is also not a DEDUP key (every card from that site
  // would otherwise merge onto one person). The address still reaches the promotion gate below
  // (`enriched.email ?? email`) so the refusal reason stays honest; a usable email enrichment finds
  // (PDL / the email-seek hook) replaces it. Nothing is deleted: the row stays raw and retryable.
  const emailProblem       = leadEmailProblemPure(email)
  const usableEmail        = emailProblem === null ? email : null
  const hasEmail           = !!usableEmail?.trim()
  const hasPhone           = !!phone?.trim()
  const hasFullNameAndLoc  = !!(firstName && lastName && (city || state))
  const hasPropertyAddress = !!(rec.normalized_preview?.propertyAddress ?? rec.raw_data?.propertyAddress)
  const hasUsername        = !!username?.trim()
  const passesIdentityGate = hasEmail || hasPhone || hasFullNameAndLoc || hasPropertyAddress || hasUsername

  if (!passesIdentityGate) {
    await setStatus(supabase, rawRecordId, 'insufficient_identity')
    await logDeduplication({
      raw_record_id:            rawRecordId,
      stage:                    'identity_gate',
      match_score:              0,
      match_details:            {},
      action_taken:             'skipped',
      skip_reason:              'No usable identity anchor for enrichment spend',
      new_enrichment_confidence: null,
    }, supabase)
    return {
      success: false,
      action: 'skipped',
      reason: 'No usable identity anchor for enrichment spend',
      stage: 'identity_gate',
    }
  }

  // ── Pre-enrichment deduplication — THREE tables (canonical, owner round 38):
  // raw_scraped_leads AND leads AND contacts. Same identity resolution
  // (THE identity verdict, bestCaptureMatch — wave 159 Dec 23) across all three.
  await setStatus(supabase, rawRecordId, 'queued_for_enrichment')

  const dedupScope = { excludeRawId: rawRecordId, rawCreatedAt: (rawRecord as { created_at?: string | null }).created_at ?? null, marketId: rec.market_id }
  const preEnrichLookup = { first_name: firstName, last_name: lastName, email: usableEmail, phone }
  // Wave 159 Dec 23 (lane ID): THE identity verdict decides (see findBestMatch). An unsettled identity merges nothing and rides the
  // new lead's identity review; a refused candidate read stops the row here — not enriched, not merged, not promoted — and says so.
  const identityHold: DedupIdentityHold = { value: null }
  let preEnrichDuplicate: Awaited<ReturnType<typeof findBestMatch>>
  try {
    preEnrichDuplicate = await findBestMatch(preEnrichLookup, 'pre_enrichment', effectiveBrokerageId, supabase, dedupScope, identityHold)
  } catch (e) {
    if (!(e instanceof DedupIdentityUnresolved)) throw e
    await setStatus(supabase, rawRecordId, 'error', e.message)
    return { success: false, action: 'skipped', reason: e.message, stage: 'pre_enrichment_dedup' }
  }

  if (preEnrichDuplicate) {
    await setStatus(supabase, rawRecordId, 'duplicate_pre_enrich', undefined, { dedupeComplete: true })
    // Lane 88G — the verdict is unchanged (still a duplicate, still skipped); its SIGNALS now join the
    // existing lead's stack instead of being dropped with the row.
    const preStack = await stackOntoDuplicateLead(supabase, preEnrichDuplicate, rawRecordId, rec)
    // Wave 102 — the verdict "same person as <dup>" becomes evidence on ONE person row: this raw row
    // AND the record it duplicates. Identity = the raw row's own gate fields, the duplicate's filling
    // what the raw row lacks (a name-less raw row that matched on email still names the person).
    await recordPersonIdentity(supabase, effectiveBrokerageId, {
      firstName: firstName ?? preEnrichDuplicate.first_name ?? null, lastName: lastName ?? preEnrichDuplicate.last_name ?? null,
      email: usableEmail ?? preEnrichDuplicate.email ?? null, phone: phone ?? preEnrichDuplicate.phone ?? null,
    }, [
      { entityType: 'raw_scraped_lead', entityId: rawRecordId, matchMethod: 'dedup_match', matchScore: preEnrichDuplicate.score, detail: { stage: 'pre_enrichment', ...preEnrichDuplicate.details } },
      { entityType: dupEntityType(preEnrichDuplicate.type), entityId: preEnrichDuplicate.id, matchMethod: 'dedup_match', matchScore: preEnrichDuplicate.score, detail: { stage: 'pre_enrichment', duplicate_of_raw_record_id: rawRecordId } },
    ], dedupSurvivor(preEnrichDuplicate))
    await logDeduplication({
      raw_record_id:             rawRecordId,
      duplicate_of_lead_id:      preEnrichDuplicate.type === 'lead'    ? preEnrichDuplicate.id : null,
      duplicate_of_contact_id:   preEnrichDuplicate.type === 'contact' ? preEnrichDuplicate.id : null,
      stage:                     'pre_enrichment',
      match_score:               preEnrichDuplicate.score,
      match_details:             { ...preEnrichDuplicate.details, match_table: preEnrichDuplicate.type, ...(preEnrichDuplicate.type === 'raw' ? { duplicate_of_raw_id: preEnrichDuplicate.id } : {}), ...(preStack ? { signal_stack: preStack } : {}) },
      action_taken:              'skipped',
      skip_reason:               'Pre-enrichment duplicate found',
      old_enrichment_confidence: preEnrichDuplicate.enrichment_confidence,
      new_enrichment_confidence: null,
    }, supabase)
    return {
      success: false,
      action: 'skipped',
      reason: 'Pre-enrichment duplicate found',
      stage: 'pre_enrichment_dedup',
    }
  }

  // ── Enrichment ──────────────────────────────────────────────────────────────
  await setStatus(supabase, rawRecordId, 'enriching')

  const enriched = await enrichWithPeopleData({
    // Lane 90B — only a gate-usable email is an enrichment anchor (see usableEmail above).
    first_name: firstName, last_name: lastName, email: usableEmail, phone, city, state,
    brokerageId: effectiveBrokerageId,
    // lane 72B — carried only so enrichWithPeopleData can resolve identity by
    // social profile when name/email/phone are all absent; never used for
    // anything else.
    username, source: rec.source,
    // Lane 85B — the email-seek hook's correlation ref + its no-rebill stamp from an earlier pass.
    rawRecordId, priorEmailSeek: (rec.normalized_preview as any)?.email_seek ?? null,
    // Lane 89B — the vendor already sold this person with the record (normalized_preview.
    // paid_person_data, one spelling); the contract map bounds which sources may say so.
    paidPersonData: rec.normalized_preview?.paid_person_data === true && deliversPaidPersonData(scoringSource),
    knownDemographics: householdFinancialsFromBatchData(rec.raw_data),
  })

  // ── Raw-lead HOUSEHOLD FINANCIALS (lane 85C) — a BatchData-sourced raw row arrives carrying the
  // property row's `demographic` dataset (marital status / household income / net worth), mapped at
  // ingest by normalizeBatchDataProperty and kept on raw_data. PeopleData sells none of the four, so
  // they merge onto the same demographic profile through the ONE mapper (a PDL value, were one ever
  // returned, wins: prefer 'existing'). $0 — bought with the acquisition pull. The raw row's
  // normalized_preview.demographics and the lead's enrichment_profile below both carry the result.
  const rawHousehold = householdFinancialsFromBatchData(rec.raw_data)
  if (Object.keys(rawHousehold).length > 0) {
    enriched.peopleDataProfile = mergeHouseholdFinancials(
      enriched.peopleDataProfile?.provider ? enriched.peopleDataProfile : { ...(enriched.peopleDataProfile ?? {}), provider: 'batchdata' },
      rawHousehold, 'batchdata', { prefer: 'existing' },
    )
  }

  // ── Raw-lead demographics (lane 83A) — the PDL match lands on the RAW row too, so a record that
  // stops at a gate (duplicate / identity) still carries who the person is for the next sweep and
  // for lead intelligence. normalized_preview is the raw layer's jsonb (no new column).
  // (Wave 100: a PROVENANCE-ONLY profile — no provider, the record's own fields stamped — is not an
  // enrichment and does not mark the raw row enriched; every provider-built profile names its provider.)
  // Wave 159 (159G): attributes of an identity INFERRED through a public handle carry the flag on the raw row too.
  const inferredMark = enriched.identityInferred ? { identity_inferred: enriched.identityInferred } : {}
  if (enriched.peopleDataProfile?.provider) {
    const { error: rawDemoError } = await supabase.from('raw_scraped_leads').update({
      normalized_preview: { ...(rec.normalized_preview ?? {}), demographics: demographicsFromProfile(enriched.peopleDataProfile), ...inferredMark },
      enriched_at: new Date().toISOString(),
    }).eq('id', rawRecordId)
    if (rawDemoError) console.warn('[pipeline-processor] raw demographics write refused:', rawDemoError.message)
  }

  // ── Email-seek stamp (lane 85B) — a BILLED reverse-trace attempt is recorded on the raw row so the
  // stranded sweep never re-bills the same phone (lib/lead-pipeline/email-seek.ts). The preview is
  // rebuilt with the demographics above so neither write clobbers the other, and the in-memory row
  // is updated so every later normalized_preview spread in this pass (BatchRank) carries both.
  if (enriched.emailSeek?.stamp) {
    const nextPreview = {
      ...(rec.normalized_preview ?? {}),
      ...(enriched.peopleDataProfile ? { demographics: demographicsFromProfile(enriched.peopleDataProfile) } : {}),
      ...inferredMark,
      email_seek: enriched.emailSeek.stamp,
    }
    const { error: seekStampError } = await supabase.from('raw_scraped_leads').update({ normalized_preview: nextPreview }).eq('id', rawRecordId)
    if (seekStampError) console.warn('[pipeline-processor] raw email-seek stamp refused:', seekStampError.message)
    else rec.normalized_preview = nextPreview as RawRecord['normalized_preview']
  }

  // ── Post-enrichment deduplication — same THREE tables as the pre-enrich pass
  // (raw_scraped_leads + leads + contacts), now with enrichment-filled identity.
  let postEnrichDuplicate: Awaited<ReturnType<typeof findBestMatch>>
  try {
    postEnrichDuplicate = await findBestMatch(enriched, 'post_enrichment', effectiveBrokerageId, supabase, dedupScope, identityHold)
  } catch (e) {
    if (!(e instanceof DedupIdentityUnresolved)) throw e
    await setStatus(supabase, rawRecordId, 'error', e.message)
    return { success: false, action: 'skipped', reason: e.message, stage: 'post_enrichment_dedup' }
  }

  if (postEnrichDuplicate && postEnrichDuplicate.type === 'raw') {
    // Duplicate of another (older / already-promoted) RAW record that hasn't
    // become a lead/contact yet — skip this row; the earlier raw row owns the
    // identity and will promote (or already failed a gate honestly).
    await setStatus(supabase, rawRecordId, 'duplicate_post_enrich', undefined, { dedupeComplete: true })
    // Wave 102 — both raw rows are the same person (the older one owns the identity and will promote).
    await recordPersonIdentity(supabase, effectiveBrokerageId, {
      firstName: enriched.first_name ?? firstName, lastName: enriched.last_name ?? lastName, email: enriched.email ?? usableEmail, phone: enriched.phone ?? phone,
    }, [
      { entityType: 'raw_scraped_lead', entityId: rawRecordId, matchMethod: 'dedup_match', matchScore: postEnrichDuplicate.score, detail: { stage: 'post_enrichment', ...postEnrichDuplicate.details, ...inferredMark } },
      { entityType: 'raw_scraped_lead', entityId: postEnrichDuplicate.id, matchMethod: 'dedup_match', matchScore: postEnrichDuplicate.score, detail: { stage: 'post_enrichment', duplicate_of_raw_record_id: rawRecordId, ...inferredMark } },
    ], dedupSurvivor(postEnrichDuplicate))
    await logDeduplication({
      raw_record_id:             rawRecordId,
      stage:                     'post_enrichment',
      match_score:               postEnrichDuplicate.score,
      match_details:             { ...postEnrichDuplicate.details, match_table: 'raw', duplicate_of_raw_id: postEnrichDuplicate.id },
      action_taken:              'skipped',
      skip_reason:               'Post-enrichment duplicate of an earlier raw record',
      new_enrichment_confidence: enriched.enrichmentConfidence,
    }, supabase)
    return {
      success: false,
      action: 'skipped',
      reason: 'Post-enrichment duplicate of an earlier raw record',
      stage: 'post_enrichment_dedup',
    }
  }

  if (postEnrichDuplicate) {
    const oldConfidence = postEnrichDuplicate.enrichment_confidence ?? 0
    const newConfidence = enriched.enrichmentConfidence ?? 0

    // Wave 102 — whichever arm below wins (merge onto, or keep, the existing lead/contact), the
    // verdict is the same: this raw row IS that person. Evidence on both ends, scored by the dedup pass.
    await recordPersonIdentity(supabase, effectiveBrokerageId, {
      firstName: enriched.first_name ?? firstName ?? postEnrichDuplicate.first_name ?? null,
      lastName:  enriched.last_name  ?? lastName  ?? postEnrichDuplicate.last_name  ?? null,
      email:     enriched.email ?? usableEmail ?? postEnrichDuplicate.email ?? null,
      phone:     enriched.phone ?? phone ?? postEnrichDuplicate.phone ?? null,
    }, [
      { entityType: 'raw_scraped_lead', entityId: rawRecordId, matchMethod: 'dedup_match', matchScore: postEnrichDuplicate.score, detail: { stage: 'post_enrichment', ...postEnrichDuplicate.details, ...inferredMark } },
      { entityType: dupEntityType(postEnrichDuplicate.type), entityId: postEnrichDuplicate.id, matchMethod: 'dedup_match', matchScore: postEnrichDuplicate.score, detail: { stage: 'post_enrichment', duplicate_of_raw_record_id: rawRecordId, ...inferredMark } },
    ], dedupSurvivor(postEnrichDuplicate))

    // Wave 159 (159G): an INFERRED identity (a top-tier match found through a public handle) writes NOTHING onto a record the
    // tenant already holds — no name, no contact point, no confidence, no stacked signal (that would store the inference unstamped
    // and pin a stranger's post on a known person). It never takes the merge arm; the keep arm below fills nothing for it, stacks
    // nothing, and logs the verdict flagged.
    const inferredOntoHeld = !!enriched.identityInferred

    if (!inferredOntoHeld && newConfidence > oldConfidence * 1.1) {
      const targetTable = postEnrichDuplicate.type === 'lead' ? 'leads' : 'contacts'

      // LOSSLESS ON THE MERGE PATH TOO — THE CONTACT-SIDE TWIN THAT WAS MISSING.
      //
      // `leadSpecPatch` runs on the INSERT path below (:512) and on the manual
      // promoter, so a raw record that becomes a NEW lead carries its scraped
      // beds/baths/sqft/type/value. A raw record that lands here instead —
      // higher-confidence duplicate of a record we already hold — carried only
      // email/phone/confidence, so exactly the specs the extractor exists to
      // rescue were dropped, and dropped SILENTLY, on the branch that has already
      // decided this record is the better one.
      //
      // `contactSpecPatch` is the contacts-side patch and it is not the same
      // patch: contacts store the property value in `home_value_estimate` while
      // leads use `estimated_value`, and naming the wrong one is a PGRST204 that
      // refuses the WHOLE update, not just that field. Choosing by target table
      // is the only correct form, and it is why two patch builders exist.
      //
      // ADDITIVE BY CONSTRUCTION: both builders emit only the keys the raw jsonb
      // actually produced, so a spec we did not scrape can never null out one the
      // existing record already has.
      // Same two jsonb sources, in the same order, as the insert path at :535 —
      // so the merged record and the inserted one can never carry different
      // specs for the same raw row.
      const mergeSpecs = extractPropertySpecs([rec.raw_data as any, rec.normalized_preview as any])
      const specPatch = targetTable === 'leads' ? leadSpecPatch(mergeSpecs) : contactSpecPatch(mergeSpecs)

      // C36 SOURCE MERGE THAT PRESERVES CONFLICTS (wave 150, lane 150EFG; canary 5). This used to write
      // `email: enriched.email || existing.email, phone: enriched.phone || existing.phone` — the ENRICHED value
      // won, so a phone the tenant or the customer had confirmed on the lead / contact was replaced by a vendor's
      // different line with no record that anything changed, and the update's error was never read. The held
      // value now wins (lib/identity/subject-identity.ts mergeSourceFacts): a gap is filled, an identical value
      // corroborates, a DIFFERENT value is kept beside it as a conflict on the dedup log (both sources named).
      const merged = mergeSourceFacts(
        { email: postEnrichDuplicate.email, phone: postEnrichDuplicate.phone, first_name: postEnrichDuplicate.first_name, last_name: postEnrichDuplicate.last_name },
        { email: enriched.email, phone: enriched.phone, first_name: enriched.first_name, last_name: enriched.last_name },
        { heldSource: targetTable === 'leads' ? 'lead_record' : 'contact_record', incomingSource: `${rec.source}+enrichment` },
      )
      // enrichment_status exists only on leads; contacts tracks confidence only.
      const mergeUpdate: Record<string, unknown> = {
        ...specPatch,
        ...merged.patch,
        enrichment_confidence: newConfidence,
        updated_at:            new Date().toISOString(),
      }
      if (targetTable === 'leads') {
        // Wave 151 (lane 151C): ONE spelling — the governance readers' 'complete' (lib/lead-governance); 'partial' when no
        // provider answered or the anchor gap remains (enrichment-retry.ts leadEnrichmentStatusFor). Was 'completed'.
        mergeUpdate.enrichment_status = leadEnrichmentStatusFor({
          providerAnswered: !!(enriched.peopleDataProfile?.provider || enriched.enrichmentSource),
          gapsRemain: !(enriched.email ?? postEnrichDuplicate.email),
        })
      }

      // Tenant-pinned and COUNTED (CLAUDE.md §3): an update that matches nothing resolves exactly like one that worked.
      const { data: mergedRows, error: mergeErr } = await supabase
        .from(targetTable)
        .update(mergeUpdate)
        .eq('id', postEnrichDuplicate.id)
        .eq('brokerage_id', effectiveBrokerageId)
        .select('id')
      if (mergeErr || (mergedRows ?? []).length === 0) {
        console.error(`[pipeline] post-enrichment merge onto ${targetTable} ${postEnrichDuplicate.id} ${mergeErr ? `refused: ${mergeErr.message}` : 'matched no row in this tenant'}`)
      }

      await setStatus(supabase, rawRecordId, 'duplicate_post_enrich', undefined, { dedupeComplete: true })
      const mergeStack = await stackOntoDuplicateLead(supabase, postEnrichDuplicate, rawRecordId, rec)
      await logDeduplication({
        raw_record_id:             rawRecordId,
        lead_id:                   postEnrichDuplicate.type === 'lead'    ? postEnrichDuplicate.id : null,
        duplicate_of_lead_id:      postEnrichDuplicate.type === 'lead'    ? postEnrichDuplicate.id : null,
        duplicate_of_contact_id:   postEnrichDuplicate.type === 'contact' ? postEnrichDuplicate.id : null,
        stage:                     'post_enrichment',
        match_score:               postEnrichDuplicate.score,
        match_details:             {
          ...postEnrichDuplicate.details, ...(mergeStack ? { signal_stack: mergeStack } : {}),
          // C36 — every value the merge did NOT write, beside the one it kept (no quiet overwrite).
          ...(merged.conflicts.length > 0 ? { identity_conflicts: merged.conflicts } : {}),
          ...(merged.corroborated.length > 0 ? { corroborated_fields: merged.corroborated } : {}),
          ...(mergeErr || (mergedRows ?? []).length === 0 ? { merge_write: mergeErr ? `refused: ${mergeErr.message}` : 'matched_no_row' } : {}),
        },
        action_taken:              'merged',
        skip_reason:               null,
        old_enrichment_confidence: oldConfidence,
        new_enrichment_confidence: newConfidence,
      }, supabase)

      return {
        success: true,
        action: 'merged',
        leadId: postEnrichDuplicate.id,
        reason: 'Merged with existing record (higher confidence)',
        stage: 'post_enrichment_dedup',
      }
    } else {
      // Lossless dedup (data_steward dedup_merge contract — "fill empties, never drop"):
      // even though we keep the existing higher/equal-confidence record, FILL any empty
      // reachable contact field it lacks from this duplicate. A duplicate with a phone the
      // existing record is missing must not silently drop that phone.
      // Wave 159 (159G): never for an inferred identity — that is the one case where "fill empties" would store an inference unstamped.
      const fillEmpty: Record<string, unknown> = {}
      if (!inferredOntoHeld && !postEnrichDuplicate.email && enriched.email) fillEmpty.email = enriched.email
      if (!inferredOntoHeld && !postEnrichDuplicate.phone && enriched.phone) fillEmpty.phone = enriched.phone
      if (Object.keys(fillEmpty).length > 0) {
        await supabase
          .from(postEnrichDuplicate.type === 'lead' ? 'leads' : 'contacts')
          .update({ ...fillEmpty, updated_at: new Date().toISOString() })
          .eq('id', postEnrichDuplicate.id)
      }

      await setStatus(supabase, rawRecordId, 'duplicate_post_enrich', undefined, { dedupeComplete: true })
      const keepStack = inferredOntoHeld ? null : await stackOntoDuplicateLead(supabase, postEnrichDuplicate, rawRecordId, rec)
      await logDeduplication({
        raw_record_id:             rawRecordId,
        duplicate_of_lead_id:      postEnrichDuplicate.type === 'lead'    ? postEnrichDuplicate.id : null,
        duplicate_of_contact_id:   postEnrichDuplicate.type === 'contact' ? postEnrichDuplicate.id : null,
        stage:                     'post_enrichment',
        match_score:               postEnrichDuplicate.score,
        match_details:             { ...postEnrichDuplicate.details, ...(keepStack ? { signal_stack: keepStack } : {}), ...inferredMark },
        action_taken:              Object.keys(fillEmpty).length > 0 ? 'merged' : 'skipped',
        skip_reason:               inferredOntoHeld
          ? 'Inferred identity (a top-tier match found through a public handle) — nothing written onto the held record'
          : 'Existing record has equal or better confidence (empties filled)',
        old_enrichment_confidence: oldConfidence,
        new_enrichment_confidence: newConfidence,
      }, supabase)

      return {
        success: false,
        action: 'skipped',
        leadId: postEnrichDuplicate.id,
        reason: inferredOntoHeld ? 'Inferred identity matches a held record — nothing written onto it' : 'Duplicate found with better/equal confidence',
        stage: 'post_enrichment_dedup',
      }
    }
  }

  // ── STEP 4B: Promotion eligibility gate (CANONICAL — shared with every promotion door) ─
  // Owner (wave 85, 2026-09-26): "change in what is needed to become a lead it should be email
  // required so email and/or phone." → first + last NAME (a person's, not a placeholder or an entity)
  // AND a usable EMAIL; the phone is optional (wave 84 admitted phone-only — no longer). Names and the
  // email are fed post-enrichment (enriched.* ?? raw) so enrichWithPeopleData — PeopleData, then the
  // email-seek hook (reverse skip trace by phone), then the Perplexity gap-fill — can SUPPLY them
  // before this pass. THE predicate lives in canonical-lead-eligibility.ts
  // (isLeadEligibleIdentity / evaluateCanonicalLeadEligibility).
  //
  // TOMBSTONE — the wave-14 VERIFIED-MAILING-ADDRESS arm and its gate-side Lob call
  // (promotion-address-verification.ts::verifyMailingAddressForPromotion) are removed: the wave-84
  // ruling names phone and/or email only, so an address can no longer make a lead and spending on it
  // here rescued nothing. Direct-mail address verification stays at the send
  // (lib/providers/dispatch.ts needsCassCheck → lib/providers/mailing-cass-gate.ts).
  const { evaluateCanonicalLeadEligibility } =
    await import("@/lib/lead-pipeline/canonical-lead-eligibility")
  const rawAddrVerified = (rawRecord as any)?.mailing_address_verified
                        ?? (rawRecord.raw_data as any)?.mailing_address_verified
                        ?? false
  // The mailing address is still CARRIED onto the lead (direct mail reads it) — it is data, not an
  // anchor. Resolution order: enrichment result → raw first-class column → preview/raw_data jsonb.
  const resolvedMailingAddress =
    (enriched as any).mailing_address
    ?? rec.mailing_address
    ?? rec.normalized_preview?.mailingAddress
    ?? (rec.raw_data as any)?.mailing_address
    ?? null
  const resolvedMailingCity  = (enriched as any).mailing_city  ?? rec.mailing_city  ?? (rec.raw_data as any)?.mailing_city  ?? null
  const resolvedMailingState = (enriched as any).mailing_state ?? rec.mailing_state ?? (rec.raw_data as any)?.mailing_state ?? null
  const resolvedMailingZip   = (enriched as any).mailing_zip   ?? rec.mailing_zip   ?? (rec.raw_data as any)?.mailing_zip   ?? null
  const resolvedMailingVerified = !!((enriched as any).mailing_address_verified ?? rawAddrVerified)
  const resolvedMailingSource: string | null =
    (enriched as any).mailing_address_source
    ?? rec.mailing_address_source
    ?? (rec.raw_data as any)?.mailing_address_source
    ?? null

  const promoEligibility = evaluateCanonicalLeadEligibility({
    first_name: enriched.first_name ?? firstName,
    last_name:  enriched.last_name  ?? lastName,
    // Lane 90B — enrichment was handed only a gate-usable email; the raw address (possibly an
    // automated mailbox) falls through here so the gate names the real reason, never "missing".
    email:      enriched.email ?? email,
    phone:      enriched.phone ?? phone,
    subject_kind: subjectKind,
    // Wave 153 (lane 153N, for 153I): an "agent" page winner is a recruiting prospect, never a consumer Lead.
    intent_winner: (rec.normalized_preview as any)?.intent?.winner ?? (rec.raw_data as any)?.intent?.winner ?? null,
  })

  if (!promoEligibility.eligible) {
    await setStatus(supabase, rawRecordId, 'insufficient_identity_for_promotion', undefined, { dedupeComplete: true })
    await logDeduplication({
      raw_record_id:             rawRecordId,
      stage:                     'promotion_identity_gate',
      match_score:               0,
      match_details:             { failing: promoEligibility.failing },
      action_taken:              'skipped',
      skip_reason:               promoEligibility.reason,
      new_enrichment_confidence: enriched.enrichmentConfidence,
    }, supabase)
    return {
      success: false,
      action: 'skipped',
      reason: `${promoEligibility.reason} — record remains raw without promotion`,
      stage: 'promotion_identity_gate',
    }
  }
  const promoFirst = (enriched.first_name ?? firstName ?? '').trim()
  const promoLast  = (enriched.last_name  ?? lastName  ?? '').trim()

  // ── AI INTENT AT INGEST — read the content, fuse it into the score ─────────
  // Best-effort: a confident high-intent read on content-bearing sources (social/search)
  // lifts the deterministic source baseline and fills lead_type when the source is ambiguous.
  // Structured sources (no text) and any model failure return null → source score stands.
  const {
    classifyRawRecordIntent, assembleRecordContent, fuseLeadScore, resolveLeadType,
  } = await import("@/lib/lead-pipeline/ai-intent-classifier")
  const { analyzeLead } = await import("@/lib/ai/lead-analyzer")
  const recordContent = assembleRecordContent(rec)
  const aiIntent = await classifyRawRecordIntent(
    { content: recordContent, authorName: [promoFirst, promoLast].filter(Boolean).join(" ") || undefined },
    // Booked to the tenant this pipeline already resolved (lane 93D: it was booked nowhere).
    (p) => analyzeLead({ ...p, brokerageId: effectiveBrokerageId }),
  )
  // ── BATCHRANK PROPENSITY (BatchData-origin records only) — a DISTINCT capability
  // from the passive `intel.salePropensity` read in batchdata-seller-signals.ts (which
  // reads whatever a regular Property Search response happens to include). This is an
  // explicit premium BatchRank fetch, behind the SAME BatchData credential gate every
  // other BatchData call uses, fail-closed when the account/response has no BatchRank
  // (lib/external/batchdata-client.ts::fetchBatchRankPropensity never fabricates a
  // score). Bounded to records that already cleared the promotion-identity gate above —
  // never spent on a raw record that fails eligibility anyway. Stamped onto
  // normalized_preview.batchrank_propensity (audit trail + the writerless-read this
  // wave found: pipeline-processor already had a place to consume it, nothing wrote it).
  let batchRankPropensity: number | null = null
  if (rec.source === "batchdata_motivated" || rec.source === "expired_listing") {
    const lookupAddress = rec.address ?? (rec.normalized_preview?.propertyAddress as string | null) ?? (rec.raw_data?.propertyAddress as string | null) ?? null
    if (lookupAddress) {
      try {
        const { fetchBatchRankPropensity } = await import("@/lib/external/batchdata-client")
        const br = await fetchBatchRankPropensity(lookupAddress)
        if (br.available && br.score !== null) {
          batchRankPropensity = br.score
          await sentinelWrite(supabase, supabase.from('raw_scraped_leads').update({
            normalized_preview: { ...(rec.normalized_preview ?? {}), batchrank_propensity: br.score, batchrank_category: br.category },
          }).eq('id', rawRecordId), { table: 'raw_scraped_leads', flow: 'batchrank_propensity_stamp', brokerageId: effectiveBrokerageId ?? null, reason: 'audit copy of the score; the score itself is used in-memory for this promotion' })
        }
      } catch { /* fail closed — no score, no block on promotion */ }
    }
  }

  const fusedScore = fuseLeadScore(computedScore, aiIntent)
  // BatchRank is one more signal nudging the fused score (weighted average), never the
  // sole determinant — the AI-fused source score still anchors the number.
  const batchRankAdjustedScore = batchRankPropensity !== null
    ? Math.round(fusedScore * 0.7 + batchRankPropensity * 0.3)
    : fusedScore
  // ── MULTI-SIGNAL STACK (lane 88G) — this row's own distress signals plus every raw row the dedup
  // passes logged as ITS duplicate (the same person from another source) → distinct families →
  // a cross-source boost on top of the fused score. $0 (no vendor call); a refused read stacks only
  // the row's own signals (measured:false), never a fabricated family. lib/lead-pipeline/signal-stacking.ts.
  const { readRawSignalStack, applyStackBoost } = await import("@/lib/lead-pipeline/signal-stacking")
  const signalStack = await readRawSignalStack(supabase, rawRecordId, rec.normalized_preview?.intentSignals ?? [])
  const stackedScore = applyStackBoost(batchRankAdjustedScore, signalStack.stack)
  const fusedUrgency = scoreToUrgencyLevel(stackedScore)
  // THE RECORD'S OWN SIGNALS, read by the one classifier the coverage guard derives
  // per-source coverage from (acquisition-coverage.ts::recordAcquisitionIntents — lane
  // 88F wired it here; it was an export only proofs called). The old fallback read
  // normalized_preview.intentType alone, so a record whose normalizer emitted a
  // `selling` / `looking_to_buy` SIGNAL without an intentType promoted as 'unknown' and
  // paid for the AI read to guess what the scraper had already said. One-sided evidence
  // only: a record evidencing BOTH sell and buy stays 'unknown' for the AI read.
  const signalIntents = recordAcquisitionIntents({
    intentType:    rec.normalized_preview?.intentType ?? null,
    intentSignals: rec.normalized_preview?.intentSignals ?? null,
  })
  const signalLeadType: 'buyer' | 'seller' | 'unknown' =
    signalIntents.includes('sell') && !signalIntents.includes('buy') ? 'seller'
    : signalIntents.includes('buy') && !signalIntents.includes('sell') ? 'buyer'
    : 'unknown'
  const sourceLeadType = sourceSemantics.leadType !== 'unknown'
    ? sourceSemantics.leadType
    : signalLeadType
  const fusedLeadType = aiIntent ? resolveLeadType(sourceLeadType, aiIntent.intentType) : sourceLeadType
  const fusedMotivationConfidence = aiIntent
    ? Math.max((rec.raw_data?.motivation_confidence as number | null) ?? (computedScore / 100), aiIntent.confidence * (aiIntent.score / 100))
    : ((rec.raw_data?.motivation_confidence as number | null) ?? (computedScore / 100))

  // ── STEP 5: Promote to leads with Kernel OS ownership fields ────────────────
  // LOSSLESS SPECS — pull beds/baths/sqft/type/value out of the raw jsonb so they're first-class on the
  // lead (additive: only sets what was actually scraped, never fabricated).
  const leadSpecs = leadSpecPatch(extractPropertySpecs([rec.raw_data as any, rec.normalized_preview as any]))
  const { data: newLead, error: createError } = await supabase
    .from('leads')
    .insert({
      ...leadSpecs,
      // PARKED-UNTIL-DISTRIBUTED (owner, round 39): platform-origin leads are born with
      // brokerage_id NULL — Engine 1 (distributePlatformLead, fired below) assigns the
      // subscriber brokerage by zip rotation. If NO subscriber serves the zip yet, the
      // lead stays PARKED (brokerage_id NULL, distribution_brokerage_id NULL): no tenant
      // sees it, the AI ISA never engages it (every ISA sweep selects by brokerage_id,
      // and initiate-engagement hard-refuses brokerage-less leads), and it is NEVER
      // deleted — the 2-hour platform-lead-distribution sweep retries until a subscriber
      // joins the zip, which un-parks it. Brokerage-origin leads keep the scraping
      // brokerage exactly as before. Parity with lib/lead-promotion/lead-promoter.ts.
      brokerage_id:          (rec.source_origin ?? 'brokerage') === 'platform' ? null : effectiveBrokerageId,
      first_name:            enriched.first_name  ?? firstName,
      last_name:             enriched.last_name   ?? lastName,
      email:                 enriched.email,
      phone:                 enriched.phone        ?? phone,
      phone_secondary:       enriched.phone_secondary ?? null,
      source:                rec.source,
      // Carry the platform/brokerage origin flag onto the lead — Engine 1
      // (platform distribution below) keys off leads.source_origin.
      source_origin:         rec.source_origin ?? 'brokerage',
      // STEP 5 + source-intent-map + AI intent fusion: source baseline, lifted by a confident
      // content read (lead_type filled when the source is ambiguous; score/urgency fused).
      lead_type:             fusedLeadType !== 'unknown' ? fusedLeadType : null,
      motivation_type:       (rec.raw_data?.motivation_type as string | null) ?? sourceSemantics.motivationType,
      motivation_confidence: fusedMotivationConfidence,
      urgency_level:         fusedUrgency,
      lead_score:            stackedScore,
      // Wave 151 (lane 151C): ONE spelling ('complete' — the governance readers' word) and an honest 'partial' when no
      // provider answered (the 0.3 miss path used to stamp 'completed' with no provider record at all).
      enrichment_status:     leadEnrichmentStatusFor({ providerAnswered: !!(enriched.peopleDataProfile?.provider || enriched.enrichmentSource), gapsRemain: !enriched.email }),
      enrichment_confidence: enriched.enrichmentConfidence,
      last_enriched_at:      new Date().toISOString(),
      // Lane 83A — the PDL demographics this path already paid for (was dropped here): the
      // enrichment_profile blob lead-action-plan / ghost-reengagement / personalize-outreach read,
      // plus the first-class lead columns (home_owner_status, life_events).
      ...(enriched.peopleDataProfile ? {
        ...peopleDataProfileToLeadColumns(enriched.peopleDataProfile),
        enrichment_profile:  enriched.peopleDataProfile,
        // Wave 97 (97C): a Versium-built profile (93B3 demographics / 97C email-only provenance) names
        // Versium — the lineage page displays this value; it was 'peopledata' for every profile.
        // Wave 100 (lane 100C): through THE provider vocabulary (enrichmentProviderOf) — a profile that
        // carries only provenance (a scraped record no provider enriched) or only BatchData household
        // values no longer reads as 'peopledata'; with no provider the column is left unset.
        ...(enrichmentProviderOf(enriched.peopleDataProfile.provider)
          ? { enrichment_provider: enrichmentProviderOf(enriched.peopleDataProfile.provider) }
          : {}),
      } : {}),
      lead_stage:            'new',
      source_raw_ids:        [rawRecordId],
      // STEP 5 — Kernel OS ISA ownership fields
      lifecycle_state:       'unconsented',
      ai_isa_owner:          true,
      minimum_viable_for_isa: !!(enriched.email),
      // HONEST flag: eligibility passes on name + phone/email (owner wave 84) and never on the
      // address, so the verified flag carries what enrichment/raw actually determined — never a
      // blanket true.
      // email_verified propagates whatever the enrichment determined (PeopleData / verification
      // step); when false the ISA email channel is blocked until a verification step lifts it.
      mailing_address_verified: resolvedMailingVerified,
      // Propagate the actual address (not just the flag) so the AI-ISA direct_mail channel has
      // something to send to — the resolver requires `lead.mailing_address && verified`.
      // Resolution order for every mailing field: enrichment result → raw first-class
      // column → preview/raw_data jsonb. The raw layer keeps mailing_* as first-class
      // columns, so they must be in the fallback chain or the breakdown is silently lost.
      mailing_address:       resolvedMailingAddress,
      // Carries 'lob_cass' when a prior verification (an operator's verify action or the
      // direct-mail CASS gate) already ruled on this address, so the send does not re-buy it.
      mailing_address_source: resolvedMailingSource,
      // Carry the FULL address fidelity into leads (was dropping these → enrichment looked
      // incomplete and they never reached the contact): physical address + mailing breakdown.
      address:               rec.address ?? (rec.normalized_preview?.propertyAddress as string | null) ?? (rec.raw_data?.propertyAddress as string | null) ?? null,
      city:                  city,
      state:                 state,
      zip_code:              rec.zip_code ?? rec.normalized_preview?.zip ?? (rec.raw_data?.zip as string | null) ?? null,
      mailing_city:          resolvedMailingCity,
      mailing_state:         resolvedMailingState,
      mailing_zip:           resolvedMailingZip,
      email_verified:        (enriched as any).email_verified        ?? (rec as any).email_verified                  ?? (rec.raw_data as any)?.email_verified ?? false,
      raw_record_id:         rawRecordId,
      // Lane 90B — the PLATFORM-paid scrape cost follows the person raw → lead → contact. The column
      // existed and was READ (contact-creator.ts → contacts.cost_per_record; person-timeline.ts →
      // platformPaidAcquisitionCost; acquisition-cost.ts costPerRecord) but NO door wrote it, so every
      // promoted lead's platform cost read $0 and the raw row's stamp died at this hop.
      cost_per_record:       rec.cost_per_record ?? null,
    })
    .select()
    .single()

  if (createError || !newLead) {
    await setStatus(supabase, rawRecordId, 'error', createError?.message, { dedupeComplete: true })
    throw new Error(`Failed to create lead: ${createError?.message}`)
  }

  // Wave 159 Dec 23 (lane ID): AN UNSETTLED IDENTITY — this person may be a record the tenant holds, and the verdict could not say.
  // Nothing was merged onto a guess: the person is their own lead, and the candidate link is recorded for the Data Steward (ids only).
  if (identityHold.value) {
    try {
      const { recordIdentityReview } = await import('@/lib/contact-pipeline/contact-capture')
      const review = await recordIdentityReview(supabase as never, {
        brokerageId: effectiveBrokerageId, entity: { type: 'lead', id: newLead.id }, verdict: 'ambiguous',
        reasons: identityHold.value.reasons,
        candidates: identityHold.value.candidates.filter((c): c is { type: 'contact' | 'lead'; id: string } => c.type !== 'raw'),
        source: 'raw_lead_pipeline',
      })
      for (const w of review.warnings) console.warn(`[pipeline-processor] identity review for lead ${newLead.id}: ${w}`)
    } catch (err) {
      console.error(`[pipeline-processor] identity review for lead ${newLead.id} threw (the lead stands, nothing merged):`, err)
    }
  }

  // ── STEP 3: Update raw_scraped_leads with lead_id and promoted status ───────
  // READ (lane 88F): the lead now exists, so a refused link leaves the raw row in flight
  // and the next sweep would re-run it against its own lead (dedup catches it, after a
  // paid enrichment). Stated on the result instead of reported as a clean promotion.
  const { error: linkErr } = await supabase
    .from('raw_scraped_leads')
    .update({
      lead_id:           newLead.id,
      processing_status: 'promoted' as ProcessingStatus,
      processed_at:      new Date().toISOString(),
      // Both dedupe passes cleared to reach here — see processing-status.ts's
      // DEDUPE_STATUSES header.
      dedupe_status:     'complete' satisfies DedupeStatus,
    })
    .eq('id', rawRecordId)
  if (linkErr) console.error(`[pipeline-processor] raw ${rawRecordId} → lead ${newLead.id} link refused:`, linkErr.message)

  await logDeduplication({
    raw_record_id:             rawRecordId,
    lead_id:                   newLead.id,
    stage:                     'lead_creation',
    match_score:               0,
    // Lane 88G — the stack the lead was born with, so the timeline's dedup_decision event shows WHY
    // the score is what it is (families, boost, and the sibling raw rows that contributed).
    // Wave 159 Dec 23 (lane ID): an AMBIGUOUS identity verdict is recorded on the lead's own creation row too — `leads` has no
    // metadata column, so this row (keyed by lead_id) is the durable candidate link beside the Data Steward's signal. Ids only.
    match_details:             {
      ...(signalStack.stack.count > 0
        ? { promotion_stack: { families: signalStack.stack.families, boost: signalStack.stack.boost, sibling_raw_ids: signalStack.siblingRawIds, measured: signalStack.measured } }
        : {}),
      ...(identityHold.value ? { identity_review: { verdict: 'ambiguous', reasons: identityHold.value.reasons, candidates: identityHold.value.candidates } } : {}),
    },
    action_taken:              'created',
    skip_reason:               null,
    new_enrichment_confidence: enriched.enrichmentConfidence,
  }, supabase)

  // Wave 102 — the lead was born from THIS raw row on the gate's own identity: both are evidence on
  // one person row (identity_gate, 1.0). The RAW_RECORD_PROMOTED event below already exists, so it
  // carries person_id instead of a second emit.
  const personId = await recordPersonIdentity(supabase, effectiveBrokerageId, {
    firstName: promoFirst, lastName: promoLast, email: enriched.email ?? email, phone: enriched.phone ?? phone,
  }, [
    // Wave 159 (159G): an identity inferred through a public handle says so on the person evidence too.
    { entityType: 'raw_scraped_lead', entityId: rawRecordId, matchMethod: 'identity_gate', matchScore: 1, detail: { stage: 'lead_creation', ...inferredMark }, existingEvent: KernelEvent.RAW_RECORD_PROMOTED },
    { entityType: 'lead', entityId: newLead.id, matchMethod: 'identity_gate', matchScore: 1, detail: { stage: 'lead_creation', raw_record_id: rawRecordId, ...inferredMark }, existingEvent: KernelEvent.RAW_RECORD_PROMOTED },
  ])

  // Emit RAW_RECORD_PROMOTED through the canonical kernel emitter (does INSERT + reactor fan-out
  // in one call: notifications + sequences + portal). Non-blocking: emit() is never-throws and
  // the audit signal here must not break the lead-creation primary write.
  void emitKernelEvent({
    event:       KernelEvent.RAW_RECORD_PROMOTED,
    brokerageId: effectiveBrokerageId,
    entityType:  'raw_scraped_lead',
    entityId:    rawRecordId,
    metadata:    { lead_id: newLead.id, source: rec.source, person_id: personId },
  })

  // ── Engine 1 — Platform Distribution (AUTOMATIC pipeline is the ONLY door) ──
  // Platform-origin leads route to the next-in-rotation subscriber brokerage by
  // zip service area; brokerage-origin leads skip (skip_non_platform_origin).
  // This used to fire only from the (removed) manual promoteLead action — the
  // canonical automatic pipeline now completes the platform lane itself.
  // Awaited so the lead has its distributed brokerage before downstream ISA work.
  if ((rec.source_origin ?? 'brokerage') === 'platform') {
    try {
      const { distributePlatformLead } = await import('@/lib/platform/distribution-engine')
      const distResult = await distributePlatformLead({ leadId: newLead.id })
      if (!distResult.success && distResult.reason !== 'skip_non_platform_origin') {
        // WRITTEN DELIBERATELY UNTENANTED, and it is the same defended case as
        // the platform-wide cron sweeps — not an oversight.
        //
        // This branch only runs for a PLATFORM-ORIGIN lead, which is created with
        // `brokerage_id: null` on purpose (the parked-until-distributed rule two
        // hundred lines above: "no tenant sees it"). What failed is Engine 1's
        // zip rotation deciding WHICH subscriber should get it — a platform
        // decision about a lead no brokerage owns yet.
        //
        // `effectiveBrokerageId` is in scope and is deliberately NOT used: it is
        // the market-territory owner, and stamping it would surface a platform
        // rotation failure inside one tenant's automations console, about a lead
        // that tenant is explicitly not permitted to see. The row is instead left
        // for the audience it belongs to — `lib/platform/ai-ops.ts:73` reads
        // `automation_errors` cross-tenant with NO brokerage predicate and its row
        // type carries `brokerageId: string | null`, and
        // `resolveAutomationErrorAction` resolves by id alone, so it is both
        // visible and resolvable there.
        const { error: distributionLogError } = await supabase.from('automation_errors').insert({
          brokerage_id: null,
          workflow_name: 'platform_lead_distribution',
          error_message: distResult.reason,
          context_json: JSON.stringify({ leadId: newLead.id, rawRecordId }),
          severity: 'high',
          status: 'open',
          created_at: new Date().toISOString(),
        })
        if (distributionLogError) {
          console.error('[pipeline-processor] automation_errors insert refused:', distributionLogError.message)
        }
      }
    } catch (err: any) {
      console.error(`[v0] Distribution engine failed for ${newLead.id}:`, err)
    }
  }

  return {
    success: true,
    action: 'created',
    leadId: newLead.id,
    reason: linkErr
      ? `New lead created; its raw row could not be linked (${linkErr.message}) — the sweep's dedup will match it to this lead`
      : 'New lead created successfully',
    stage: 'lead_creation',
  }
}

// ─── Enrichment ───────────────────────────────────────────────────────────────

async function enrichWithPeopleData(fields: {
  first_name: string | null
  last_name:  string | null
  email:      string | null
  phone:      string | null
  city?:      string | null
  state?:     string | null
  brokerageId?: string | null
  /** lane 72B — the record's scraped social handle + source, when it has one.
   *  Used ONLY to derive a `profileUrl` when name/email/phone are all absent
   *  (the post-author / behavioral-signal case) — never overrides a real
   *  name/email/phone identifier when one is present. */
  username?: string | null
  source?:   string | null
  /** Lane 85B — email-seek hook inputs (see lib/lead-pipeline/email-seek.ts). */
  rawRecordId?: string | null
  priorEmailSeek?: import('./email-seek').EmailSeekStamp | null
  /** Lane 89B — the vendor sold the person's contact points with the record. */
  paidPersonData?: boolean | null
  /** Wave 93 (93B3) — demographic values already on the row (BatchData's demographic dataset), so the
   *  Versium demographic append skips the categories they fill. */
  knownDemographics?: Record<string, unknown> | null
}): Promise<any> {
  const hasNamePhoneEmail = !!(fields.first_name || fields.last_name || fields.phone || fields.email)

  // ── PAID PERSON DATA — skip PeopleData (lane 89B; owner 2026-09-29, verbatim: "…enriched by
  // people data lab along with the rest scraped leads unless we already paid for that lead data
  // with the lead"). A BatchData row that arrived WITH the owner's phone or email (its `contact`
  // dataset, bought on the pull) already carries the identity this call exists to buy; asking PDL
  // again is a second bill for the same person. ONLY the PDL call (and its meter) is skipped: the
  // email-seek hook below still turns a phone-only row into an email-bearing one ($0.07 BatchData
  // reverse trace — the gate wants an email), the gap-fill still runs on its own rule, and the
  // post-enrich dedup + lead gate run unchanged. A paid row that somehow carries NEITHER a phone nor
  // an email is not "already bought" and goes through PDL like any other row (fail toward enrichment).
  const skipPeopleData = fields.paidPersonData === true && !!(fields.phone || fields.email)
  // lane 72B — the record carries NOTHING PeopleData's name/phone/email params
  // can use, but it DOES carry a scraped social handle: derive the profile URL
  // (pure, no network) and let PDL identify by `profile` instead of refusing
  // the record outright. `skipTraceWithPeopleData`'s own guard still refuses
  // when neither this nor a name/phone/email resolves to anything (fail
  // closed — see its own throw).
  const profileUrl = !hasNamePhoneEmail
    ? deriveSocialProfileUrl(fields.source ?? null, fields.username ?? null)
    : null

  // Lane 84C — LOCATION rides with a NAME. PDL's Person Enrichment input rule
  // (docs.peopledatalabs.com "Input Parameters"): profile OR email OR phone OR … OR
  // ((first_name AND last_name) OR name) AND (… locality OR region OR location …). A name with no
  // location is not a valid query, so the owner's "dedup/enrich/dedup" loop could never turn a
  // name-only scraped row (the commonest shape the wave-84 gate strands) into a lead. The territory
  // city/state the record already carries is exactly that qualifier. PDL bills per MATCH only.
  const pdlLocation = [fields.city, fields.state].filter(Boolean).join(', ') || undefined

  // ── VERSIUM FIRST (wave 93, lane 93B2 — owner cost decision: "Versium first for owner/person
  // email+phone append, People Data Labs only when Versium misses"). The SAME leg the queue drain
  // runs (lib/ai-isa/property-lookup-rail.ts::runVersiumContactLeg — one route, no second chain): a
  // raw row is a LEAD, so only a missing EMAIL is asked (leads get email + direct mail). A hit fills the
  // email and PDL is NOT asked; a miss / unconfigured Versium / nothing missing → PDL exactly as before.
  // Not asked for a vendor-delivered row (paidPersonData — the person was already bought).
  const versium = !skipPeopleData && (fields.first_name || fields.last_name || fields.phone || fields.email)
    ? await (await import('@/lib/ai-isa/property-lookup-rail')).runVersiumContactLeg({
        brokerageId: fields.brokerageId ?? null, stage: 'lead',
        identity: { firstName: fields.first_name, lastName: fields.last_name, email: fields.email, phone: fields.phone, city: fields.city ?? null, state: fields.state ?? null },
        hasEmail: !!fields.email, hasPhone: !!fields.phone,
        systemSource: 'lead_scraping',
        metadata: { source: fields.source ?? null, path: 'raw_record_promotion' },
        attribution: { rawRecordId: fields.rawRecordId ?? null },
        // Wave 93 (93B3): demographics the acquisition vendor already sold with the row (BatchData's
        // demographic dataset) are not re-bought from Versium.
        existingProfile: fields.knownDemographics ?? null,
      })
    : null
  const versiumAnswered = !!versium?.answered && versium.emails.length > 0; const pdlUnlicensed = !skipPeopleData && !versiumAnswered && !(await import('@/lib/ai-isa/property-lookup-rail')).isPlatformProviderLicensed('peopledata') // wave 156 (156G): the platform PeopleData failover runs only where the platform holds a license (dormant → no call, no booking)
  const enrichmentResult = skipPeopleData || versiumAnswered || pdlUnlicensed
    ? { data: null }
    : await skipTraceWithPeopleData({
        capability: 'owner_contact', // wave 157 (157K, D04): the contact-point failover — redundant (Versium)
        name:  [fields.first_name, fields.last_name].filter(Boolean).join(' ') || undefined,
        phone: fields.phone   || undefined,
        email: fields.email   || undefined,
        address: pdlLocation,
        profileUrl: profileUrl ?? undefined,
        // Wave 159 (159G) — a handle-only lookup asks for PeopleData's TOP tier only (social-identity-resolve.ts): a lower
        // match is not returned, so it is neither billed nor stored.
        ...(profileUrl ? { minLikelihood: HANDLE_IDENTITY_TOP_LIKELIHOOD } : {}),
      }).catch(() => ({ data: null }))

  // ── A HANDLE IS NOT A NAME (wave 159, 159G — social-identity-resolve.ts decideHandleIdentityMatch) ──────────────────────
  // A match found through a public handle (the profile URL above) is an INFERRED identity: kept only at the provider's top
  // tier, else DISCARDED here — before any field, profile or provenance is built from it, so nothing of it is stored. A kept
  // match lands its fields stamped `person.identity_inferred` (the provenance block below) and reaches outreach only through
  // the dispatcher's normal consent / suppression / over-touch gates.
  const handleVerdict = profileUrl && enrichmentResult.data
    ? decideHandleIdentityMatch({ provider: 'peopledata', likelihood: (enrichmentResult as { likelihood?: number | null }).likelihood ?? null, profileUrl })
    : null
  if (handleVerdict && !handleVerdict.keep) console.info(`[pipeline-processor] ${handleVerdict.reason}`)
  const identityInferred = handleVerdict?.keep ? handleVerdict.stamp : null

  // METERING (lane 72B, CLAUDE.md §5 — "a wrong number [in the cost ledger] is
  // a wrong invoice"). The pre-existing name/phone/email enrichment path above
  // was never metered from THIS call site at all (trackVendorUsageService for
  // 'peopledata' is booked by the CALLER — see pipeline-processor.ts's own
  // history — this file books nothing here today); left unchanged rather than
  // widened, to keep this lane's blast radius to the NEW capability it adds.
  // The profile-identify path is new spend this lane introduces, so it is
  // metered here, at its own point of cost, using the SAME $0.25-per-match
  // constant lib/external/peopledata-client.ts's own matched-path return
  // already prices this endpoint at (PDL's official per-match price is not
  // published in this repo or in docs/real-estate-data-providers-2026-09.md —
  // recorded there as "unpublished" — so this reuses the existing constant
  // rather than inventing a second number for the same endpoint).
  // Lane 83A — EVERY PeopleData call from this path is booked, not only the profile-identify one:
  // the name/phone/email match (the common case) was unmetered here and nowhere else (82A's open
  // item: "booked by the CALLER" — no caller booked it). Platform-paid ledger, per MATCH ($0 miss).
  if (!skipPeopleData && !versiumAnswered && !pdlUnlicensed && fields.brokerageId && (profileUrl || hasNamePhoneEmail)) {
    const matched = !!enrichmentResult.data
    void meterVendorSpend({
      vendorName: 'peopledata',
      usageType: profileUrl ? 'social_identity_resolve' : 'skip_trace',
      // Wave 82 lane A (scraping unfrozen): the transport's constants, never literals — the old
      // `0.25 : 0.10` billed a MISS at $0.10 while PDL charges nothing for a 404 no-match
      // (support.peopledatalabs.com Pricing & credits; lane 81B). A $0 miss books no row
      // (meterVendorSpend skips cost <= 0), which is the truth.
      cost: matched ? PEOPLEDATA_MATCH_COST_USD : PEOPLEDATA_NO_MATCH_COST_USD,
      brokerageId: fields.brokerageId,
      systemSource: 'lead_scraping',
      metadata: { profileUrl, source: fields.source ?? null, matched, path: 'raw_record_promotion', ...(handleVerdict && !handleVerdict.keep ? { discarded: handleVerdict.reason } : {}) },
      // Lane 87F — raw-stage spend names the raw row, so it follows the person onto the lead it becomes
      // (leads.raw_record_id / source_raw_ids) and into acquisition_cost at conversion.
      attribution: { rawRecordId: fields.rawRecordId ?? null },
    }).catch(() => null)
  }

  // A discarded handle match is NO match: nothing of it is used below (the meter above still books what PeopleData billed).
  const data = handleVerdict && !handleVerdict.keep ? null : enrichmentResult.data
  let base: BaseEnrichment & {
    /** Wave 159 (159G): set when the identity came from a TOP-TIER match through a public handle (the provenance stamp). */
    identityInferred?: { source: string; capability: string; purpose: 'enrichment'; matchConfidence: number } | null
    phone_secondary?: string | null
    peopleDataResult?: unknown
    peopleDataProfile?: Record<string, any>
    emailSeek?: import('./email-seek').EmailSeekResult
    email_verified?: boolean
    mailing_address?: string | null
    mailing_address_verified?: boolean
    mailing_address_source?: string | null
    /** Lane 89B — 'vendor_delivered' when the acquisition vendor sold the contact points (PDL skipped).
     *  Wave 93 (93B2) — 'versium_contact_append' when Versium answered first (PDL skipped). */
    enrichmentSource?: 'vendor_delivered' | 'versium_contact_append'
    peopleDataSkipped?: boolean
  } = data
    ? {
        first_name:               data.firstName   || fields.first_name,
        last_name:                data.lastName    || fields.last_name,
        email:                    data.emails?.[0] || fields.email,
        phone:                    data.phones?.[0] || fields.phone,
        phone_secondary:          data.phones?.[1] || null,
        enrichmentConfidence:     data.enrichmentConfidence ?? 0.5,
        // Surface PDL verification + structured mailing so the canonical eligibility gate +
        // AI-ISA channel resolver downstream actually have signal (previously these were dropped).
        // Wave 159 (159G, F7): INFERRED IS NOT VERIFIED. PeopleData's flags come from its own likelihood, not from a
        // deliverability or ownership check on the address; for an identity inferred through a public handle they would turn a
        // guess into "verified" for every planner that sends on email_verified / mailing_address_verified. Written false.
        email_verified:           !identityInferred && (data as any).emailVerified === true,
        mailing_address:          (data as any).streetAddress ?? data.address ?? null,
        mailing_address_verified: !identityInferred && (data as any).mailingAddressVerified === true,
        mailing_address_source:   !identityInferred && (data as any).mailingAddressVerified ? 'enrichment' : null,
        peopleDataResult:         data,
        // Lane 83A — the demographic profile the lead insert and the raw row carry forward.
        peopleDataProfile:        buildPeopleDataProfile(data as any),
        identityInferred,
      }
    : versiumAnswered && versium
    ? {
        first_name: fields.first_name,
        last_name:  fields.last_name,
        email:      fields.email || versium.emails[0],
        phone:      fields.phone,
        // A provider-matched email for the named person (Versium bills only a match).
        enrichmentConfidence: 0.6,
        enrichmentSource: 'versium_contact_append',
        peopleDataSkipped: true,
        // Wave 93 (93B3): the demographic profile PDL used to supply, bought from Versium on the hit
        // and built on PDL's vocabulary — the lead insert and the raw row carry it exactly as they
        // carry a PDL profile (peopleDataProfile is the field both read).
        ...(versium.demographicsProfile ? { peopleDataProfile: versium.demographicsProfile } : {}),
        // Wave 97 (lane 97C — 96B open item): an EMAIL-ONLY hit (no demographic category bought) still
        // says where the email came from and when — the same enrichment_profile.field_provenance the
        // queue drain writes (enrichment-orchestrator.ts provenanceProfile), read back on the contact
        // card through enrichment-column-map.ts::fieldProvenanceForDisplay.
        ...(!versium.demographicsProfile && Object.keys(versium.fieldProvenance).length > 0
          ? { peopleDataProfile: { provider: 'versium', field_provenance: versium.fieldProvenance } }
          : {}),
      }
    : skipPeopleData
    ? {
        first_name: fields.first_name,
        last_name:  fields.last_name,
        email:      fields.email,
        phone:      fields.phone,
        // A vendor-matched contact point is a person match the vendor stands behind, not a guess
        // (PDL's own matched path reads 0.5 when it reports no confidence).
        enrichmentConfidence: 0.6,
        enrichmentSource: 'vendor_delivered',
        peopleDataSkipped: true,
      }
    : {
        first_name: fields.first_name,
        last_name:  fields.last_name,
        email:      fields.email,
        phone:      fields.phone,
        enrichmentConfidence: 0.3,
      }

  // ── EMAIL-SEEK HOOK (lane 85B, owner wave 85: "email required so email and/or phone") ──────────
  // The gate now needs an EMAIL, so a row PeopleData left without a usable one but WITH a phone is
  // reverse-traced by phone — BatchData $0.07/matched person, the cheapest phone-keyed provider
  // already wired (lib/enrichment/reverse-skip-trace.ts; PDL is not asked twice). Only EMPTY fields are
  // filled: an email, and a first/last name the row lacked (the wrapper already refuses a person whose
  // last name disagrees). The found email is re-gated by processRawRecord after the post-enrich dedup.
  if (fields.rawRecordId) {
    const { seekEmailForRawRecord } = await import('./email-seek')
    const seek = await seekEmailForRawRecord({
      brokerageId: fields.brokerageId ?? null, ref: fields.rawRecordId,
      firstName: base.first_name ?? null, lastName: base.last_name ?? null,
      phone: base.phone ?? null, email: base.email ?? null,
      city: fields.city ?? null, state: fields.state ?? null,
      prior: fields.priorEmailSeek ?? null,
    })
    base = { ...base, emailSeek: seek }
    if (seek.status === 'found' && seek.email) {
      base = {
        ...base,
        email:      seek.email,
        first_name: base.first_name || seek.firstName,
        last_name:  base.last_name  || seek.lastName,
        enrichmentConfidence: Math.max(base.enrichmentConfidence ?? 0, 0.6),
      }
    }
  }

  // Cost-gated Perplexity gap-fill: only when skip-trace left a full-name lead
  // without an email (high-value, identity-promising). No spend otherwise.
  let gapFilled: string[] = []
  if (shouldGapFill(base) && base.first_name && base.last_name) {
    const findings = await enrichViaPerplexity({
      firstName: base.first_name,
      lastName:  base.last_name,
      city:      fields.city,
      state:     fields.state,
      brokerageId: fields.brokerageId ?? undefined,
      rawRecordId: fields.rawRecordId ?? null,
    })
    const beforeGapFill = { email: base.email, phone: base.phone }
    base = { ...base, ...mergeEnrichment(base, findings) }
    gapFilled = (['email', 'phone'] as const).filter((k) => base[k] && base[k] !== beforeGapFill[k])
  }

  // ── FIELD PROVENANCE (wave 100, lane 100C — OWNER LAW 2: one shape, THE ONE writer
  // enrichment-column-map.ts::stampFieldProvenance). Raw-record promotion is where a lead's identity is
  // born, so every identity field carries WHERE it came from: the acquired record itself (its source —
  // a scrape, a vendor list, an Exa intent find), PeopleData, Versium (its own stamps), the email-seek
  // reverse trace, or the Perplexity gap-fill. Later layers win for the fields they landed. The stamps
  // ride peopleDataProfile → the lead's enrichment_profile, and promotion copies that to the contact.
  {
    const acquiredFrom = (fields.source ?? '').trim() || 'raw_record'
    const fromRecord = (['first_name', 'last_name', 'email', 'phone'] as const)
      .filter((k) => nonBlank(fields[k]) && base[k] === fields[k])
    const pdlLanded: string[] = data
      ? (['first_name', 'last_name', 'email', 'phone'] as const).filter((k) => nonBlank(base[k]) && base[k] !== fields[k])
      : []
    if (data && base.mailing_address) pdlLanded.push('mailing_address')
    const seek = (base as any).emailSeek as { status?: string; email?: string | null; provider?: string | null } | undefined
    // Wave 159 (159G): every field an inferred (handle-found) identity lands — the profile's own mapped columns and the
    // name / contact points — carries the `person.identity_inferred` stamp with its source, never an ordinary enrichment stamp.
    const profileStamps = fieldProvenanceOf(base.peopleDataProfile ?? null)
    const prov = withFieldProvenance(
      base.peopleDataProfile ?? null,
      stampFieldProvenance(fromRecord, { source: acquiredFrom, capability: 'lead.acquire', purpose: 'acquisition' }),
      data && identityInferred ? stampFieldProvenance(Object.keys(profileStamps), identityInferred) : profileStamps,
      data ? (identityInferred ? stampFieldProvenance(pdlLanded, identityInferred) : peopleDataContactPointProvenance(data as any, pdlLanded)) : null,
      versiumAnswered && versium ? versium.fieldProvenance : null,
      seek?.status === 'found' && seek.email && base.email === seek.email
        ? stampFieldProvenance(['email'], { source: seek.provider ?? 'email_seek', capability: 'person.skip_trace', purpose: 'skip_trace' })
        : null,
      stampFieldProvenance(gapFilled, { source: 'perplexity', capability: 'person.web_gap_fill', purpose: 'osint' }),
    )
    if (prov.field_provenance) base = { ...base, peopleDataProfile: prov }
  }

  return base
}

const nonBlank = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

// ─── Deduplication matching ───────────────────────────────────────────────────
// CANONICAL THREE-TABLE DEDUP (owner round 38): every pass checks
// raw_scraped_leads AND leads AND contacts. Both the pre-enrich and
// post-enrich passes call this one function so the table set can never drift.
//
// WAVE 159 DEC 23 (lane ID, owner: "correct the remaining household identity-matching defect"; §6). TOMBSTONE — the decision that
// stood here read EVERY active lead and EVERY contact of the tenant (errors unread: a refused read was "no duplicate"), spliced
// the raw email and phone into an `.or("email.eq.…,phone.eq.…")` string (a filter injection), and AUTO-MERGED onto whichever
// record scored highest on calculateFuzzyMatch + isConfidentMatch — a shared household phone with a confident score merged one
// person's scraped record into the spouse's lead. The survivor is THE identity verdict (lib/contact-pipeline/contact-capture.ts
// findIdentityTiers → bestCaptureMatch via judgeIdentityTiers): candidates retrieved on the e-mail (case-insensitive) and BOTH
// phone fields, contacts first, then the active open leads, then the raw rows; `match` is the duplicate (as before); `ambiguous`
// merges NOTHING (the row proceeds as its own lead and the candidate link is recorded on it); `unresolved` (a refused read)
// stops the row — not enriched, not merged, not promoted — and says so (DedupIdentityUnresolved).

interface DedupScope {
  /** The raw record being processed — never match it against itself. */
  excludeRawId?: string | null
  /** Deterministic older-wins rule: only raw rows created BEFORE this row (or
   *  already promoted) count as the duplicate owner. */
  rawCreatedAt?: string | null
  marketId?: string | null
}

/** A candidate read the verdict needs was refused: the row is not deduplicated on a guess (fail closed). */
class DedupIdentityUnresolved extends Error {}
/** The verdict could not settle the person — nothing merges; the candidates ride the new lead's identity review. */
type DedupIdentityHold = { value: { reasons: string[]; candidates: Array<{ type: 'contact' | 'lead' | 'raw'; id: string }> } | null }

async function findBestMatch(
  record: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; phone_secondary?: string | null },
  _stage: string,
  brokerageId: string,
  supabase: ReturnType<typeof createServiceClient>,
  scope?: DedupScope,
  hold?: DedupIdentityHold,
// Wave 102 — first_name / last_name are on the type so the person-identity mirror can name the matched person.
): Promise<{ id: string; type: 'lead' | 'contact' | 'raw'; score: number; details: any; enrichment_confidence: number | null; email?: string | null; phone?: string | null; first_name?: string | null; last_name?: string | null } | null> {
  const email = record.email?.trim() || null
  const phone = record.phone?.trim() || null
  const person = { first_name: record.first_name ?? null, last_name: record.last_name ?? null, email, phone, phone_secondary: record.phone_secondary ?? null }
  const { findIdentityTiers, judgeIdentityTiers, bestCaptureMatch } = await import('@/lib/contact-pipeline/contact-capture')

  // Contacts, then the tenant's active open leads — tenant-pinned inside the finders (never across tenants).
  const tiers = await findIdentityTiers(supabase as never, { brokerageId, email, phone, phone_secondary: person.phone_secondary, leads: 'open_active' })
  const held = judgeIdentityTiers(tiers, person)
  if (held.kind === 'held' && held.verdict === 'unresolved') throw new DedupIdentityUnresolved(`identity check refused (${held.reason}) — the row was not deduplicated on a guess`)
  if (held.kind === 'held') { if (hold) hold.value = { reasons: held.reasons, candidates: held.candidates }; return null }
  if (held.kind === 'match') {
    const row = held.row
    const type = held.type === 'contact' ? 'contact' as const : 'lead' as const
    return {
      id: held.id, type, score: held.verdict.score, details: { identity_verdict: 'match', reasons: held.verdict.reasons, matched_tier: held.type },
      enrichment_confidence: type === 'lead' ? (row.enrichment_confidence ?? null) : null,
      email: row.email ?? null, phone: row.phone ?? null, first_name: row.first_name ?? null, last_name: row.last_name ?? null,
    }
  }

  // RAW-vs-RAW dedup: the same person scraped twice (different sources, or a re-scrape) must not be enriched/promoted twice. Raw
  // rows are platform-owned (brokerage_id NULL) until promotion, so tenant scoping goes through the markets this brokerage owns
  // (market_id → lead_scraping_markets.brokerage_id) plus any rows already stamped with this brokerage_id. Candidates are
  // narrowed by the exact e-mail (case-insensitive) or the exact phone — SEPARATE reads, never a raw value in an or-string —
  // and judged by the same verdict, one row at a time (raw rows are COPIES: two that are each this person are one duplicate).
  if (!email && !phone) return null
  const { data: brokerageMarkets, error: marketErr } = await supabase.from('lead_scraping_markets').select('id').eq('brokerage_id', brokerageId)
  if (marketErr) throw new DedupIdentityUnresolved(`identity check refused (the brokerage's markets could not be read: ${marketErr.message})`)
  const marketIds = ((brokerageMarkets ?? []) as Array<{ id: string }>).map((m) => m.id)
  const scopeFilters = [`brokerage_id.eq.${brokerageId}`, ...(marketIds.length > 0 ? [`market_id.in.(${marketIds.join(',')})`] : [])].join(',')
  const rawCols = 'id, first_name, last_name, email, phone, lead_id, processing_status, created_at'
  const rawReads: any[] = []
  if (email) rawReads.push(supabase.from('raw_scraped_leads').select(rawCols).ilike('email', email.replace(/[\\%_]/g, (c) => `\\${c}`)).or(scopeFilters).limit(25))
  if (phone) rawReads.push(supabase.from('raw_scraped_leads').select(rawCols).eq('phone', phone).or(scopeFilters).limit(25))
  const rawById = new Map<string, any>()
  for (const q of rawReads) {
    const { data, error } = await q
    if (error) throw new DedupIdentityUnresolved(`identity check refused (raw duplicate read: ${error.message})`)
    for (const r of (data ?? []) as any[]) if (r?.id) rawById.set(String(r.id), r)
  }
  const rawRows = [...rawById.values()].filter((r) => {
    if (scope?.excludeRawId && r.id === scope.excludeRawId) return false
    // Deterministic older-wins: an earlier row (or one already promoted to a lead) owns the identity; later rows are the duplicates.
    if (r.processing_status === 'promoted' || r.lead_id) return true
    if (!scope?.rawCreatedAt || !r.created_at) return false
    return r.created_at < scope.rawCreatedAt
  })
  const judged = rawRows.map((r) => ({ r, v: bestCaptureMatch([r], person) }))
  const plausible = judged.filter((x) => x.v.verdict === 'ambiguous')
  const same = judged.filter((x) => x.v.verdict === 'match')
  const promotedLeads = [...new Set(same.filter((x) => x.r.lead_id).map((x) => String(x.r.lead_id)))]
  if (plausible.length > 0 || promotedLeads.length > 1) {
    if (hold) hold.value = { reasons: ['raw_candidates_unsettled'], candidates: [...plausible, ...same].map((x) => (x.r.lead_id ? { type: 'lead' as const, id: String(x.r.lead_id) } : { type: 'raw' as const, id: String(x.r.id) })) }
    return null
  }
  if (same.length === 0) return null
  // A raw duplicate that already promoted resolves to ITS LEAD (merge target); an unpromoted older raw row surfaces as type 'raw'
  // (skip, no merge target) — the oldest one owns the identity.
  const pick = same.find((x) => x.r.lead_id) ?? same.sort((a, b) => String(a.r.created_at ?? '').localeCompare(String(b.r.created_at ?? '')))[0]
  const base = { score: pick.v.score, details: { identity_verdict: 'match', reasons: pick.v.reasons, matched_tier: 'raw' }, enrichment_confidence: null, email: pick.r.email ?? null, phone: pick.r.phone ?? null, first_name: pick.r.first_name ?? null, last_name: pick.r.last_name ?? null }
  return pick.r.lead_id ? { ...base, id: String(pick.r.lead_id), type: 'lead' } : { ...base, id: String(pick.r.id), type: 'raw' }
}

// ─── Person identity evidence (wave 102, lane 102A; m697) ────────────────────
//
// The dedup passes above already answer "is this the same person as an existing raw row / lead /
// contact" and lead_deduplication_log keeps that DECISION per raw row. This mirrors each verdict onto
// THE tenant-scoped person row (identity-gate key first|last|email; phone corroborates) as append-only
// evidence, so a re-scraped person with two leads is ONE person with two links — the thing no survivor
// could say (contacts.contact_id is per row; the dedup log has no person id). Best-effort by
// construction: never throws, never blocks the verdict it records; a missing m697 is reported once
// per call on stderr and the pipeline result is unchanged. Returns the person id (or null) so the
// RAW_RECORD_PROMOTED event can carry it. Tenant = effectiveBrokerageId, the same scope findBestMatch
// deduped in.
//
// R2 (wave 102.1, lane 102E): a dedup VERDICT names a survivor. When it does, the raw row is linked
// onto the SURVIVOR's person (its existing evidence, else a person keyed on the survivor's own
// identity) — never a second person minted on the raw row's differently-spelled email. Without a
// survivor (lead creation) the raw row's own gate identity keys the person, as before.
async function recordPersonIdentity(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  identity: { firstName: string | null; lastName: string | null; email: string | null; phone: string | null },
  links: Array<{ entityType: PersonEntityType; entityId: string; matchMethod: PersonMatchMethod; matchScore: number; detail?: Record<string, unknown>; existingEvent?: string | null }>,
  survivor?: { entityType: PersonEntityType; entityId: string; identity: { firstName: string | null; lastName: string | null; email: string | null; phone: string | null } } | null,
): Promise<string | null> {
  try {
    const person = survivor
      ? await resolveSurvivorPerson(supabase, { brokerageId, survivor: { entityType: survivor.entityType, entityId: survivor.entityId }, survivorIdentity: survivor.identity, recordIdentity: identity })
      : await resolvePerson(supabase, { brokerageId, ...identity })
    if (!person.ok) {
      if (person.reason !== 'no_identity_anchor') console.warn(`[pipeline-processor] person identity not resolved: ${person.reason}`)
      return null
    }
    for (const link of links) {
      const res = await linkPersonEvidence(supabase, {
        brokerageId, personId: person.personId, entityType: link.entityType, entityId: link.entityId,
        matchMethod: link.matchMethod, matchScore: link.matchScore, source: 'pipeline_processor',
        actor: { type: 'system', userId: null }, detail: link.detail ?? null, identity: person.identity,
        existingEvent: link.existingEvent ?? null,
      })
      if (!res.ok) console.warn(`[pipeline-processor] person evidence (${link.entityType} ${link.entityId}) not recorded: ${res.reason}`)
    }
    return person.personId
  } catch (err) {
    console.warn('[pipeline-processor] person identity threw (verdict unaffected):', err instanceof Error ? err.message : String(err))
    return null
  }
}

/** The dedup target's kind as a person-evidence entity (a promoted raw duplicate already resolves to its lead). */
function dupEntityType(type: string): PersonEntityType { return type === 'lead' ? 'lead' : type === 'contact' ? 'contact' : 'raw_scraped_lead' }

/** R2 — the verdict's SURVIVOR (entity + its own identity) for recordPersonIdentity: the person is the survivor's. */
function dedupSurvivor(dup: { type: string; id: string; first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null }) {
  return { entityType: dupEntityType(dup.type), entityId: dup.id, identity: { firstName: dup.first_name ?? null, lastName: dup.last_name ?? null, email: dup.email ?? null, phone: dup.phone ?? null } }
}

// ─── Audit logging ────────────────────────────────────────────────────────────

async function logDeduplication(log: any, supabase: ReturnType<typeof createServiceClient>) {
  // Logging must not block deduplication — but a lost audit row is LEDGERED, not silent
  // (lane 88F; was a try/catch that swallowed both a throw and a resolved refusal).
  await sentinelWrite(supabase, supabase.from('lead_deduplication_log').insert(log), {
    table: 'lead_deduplication_log', flow: 'raw_dedup_audit', brokerageId: log?.brokerage_id ?? null,
    reason: 'audit row of a dedup decision already acted on',
  })
}

/**
 * Lane 88G — a raw row judged a duplicate of an existing LEAD adds its distress signals to that
 * lead's stack (lib/lead-pipeline/signal-stacking.ts::stackDuplicateOntoLead). Returns the applied
 * stack for the dedup log's match_details (the idempotency stamp), or null when nothing moved.
 * Contacts are NOT stacked: a contact belongs to an agent's book, and its motivation lives on the
 * motivated_seller_signals probe lane (published blind spot). Best-effort — never blocks dedup.
 */
async function stackOntoDuplicateLead(
  supabase: ReturnType<typeof createServiceClient>,
  dup: { type: string; id: string },
  rawRecordId: string,
  rec: RawRecord,
): Promise<Record<string, unknown> | null> {
  if (dup.type !== 'lead') return null
  try {
    const { stackDuplicateOntoLead } = await import('@/lib/lead-pipeline/signal-stacking')
    const res = await stackDuplicateOntoLead(supabase, {
      leadId: dup.id, rawRecordId, signals: rec.normalized_preview?.intentSignals ?? [],
    })
    if (!res.applied) {
      if (res.reason && /refused|matched no row/.test(res.reason)) console.warn(`[pipeline-processor] signal stack not applied to lead ${dup.id}: ${res.reason}`)
      return null
    }
    return { families: res.families, prior_boost: res.priorBoost, boost: res.boost, delta: res.delta, lead_score: res.leadScore }
  } catch (err) {
    console.warn('[pipeline-processor] signal stack threw (dedup unaffected):', err instanceof Error ? err.message : String(err))
    return null
  }
}
