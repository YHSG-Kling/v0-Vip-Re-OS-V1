import { NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { verifyCronAuth } from "@/lib/cron-auth"
import {
  createCronRunContextAction, recordCronStartAction, recordCronSuccessAction, recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { resolveActiveScrapeTerritories } from "@/lib/lead-pipeline/scrape-territories"
import { ingestPermitSignals, type PermitScanTerritory } from "@/lib/external/permit-signals"
import { persistHouseholdFinancialCaptures } from "@/lib/enrichment/household-financials"
import {
  listSupportedMarkets, listQueryablePermitDatasets, listQueryableDatasets,
} from "@/lib/external/socrata-market-registry"
import {
  ingestBatchDataSellerSignals, realBatchDataPropertyLookup, DEFAULT_LOOKUPS_PER_RUN,
} from "@/lib/external/batchdata-seller-signals"

export const dynamic = "force-dynamic"
export const maxDuration = 300

/**
 * PERMIT SIGNAL SCAN — the daily cadence lib/external/socrata-market-registry.ts described and
 * nobody built: "run recentPermits() against each dataset descriptor on a daily cadence per active
 * brokerage market".
 *
 * City building permits are public, dated and address-keyed. Where one lands on a lead the
 * brokerage already owns, that is a motivated-seller signal, and it is filed into the OS's ONE
 * signal table — `motivated_seller_signals`, the same table lead scoring and conversion prediction
 * already read. No parallel signal spine, no new table.
 *
 * SCOPE. Territories come from the canonical pre-scrape resolver
 * (lib/lead-pipeline/scrape-territories.ts): active-subscription tenants only, their own configured
 * markets only. No active subscribers or no configured territory → an honest no-op with the reason
 * stated, never a fallback to scraping fixed geography.
 *
 * COVERAGE. Every ACTIVE TERRITORY gets a verdict every run — `market_coverage`, and its
 * actionable half `market_gaps` — because the owner ruling is "all markets from the active tenant
 * territories", and a sweep that reports only what the registry happens to contain is answering a
 * different question. A tenant farming a city nobody registered is now NAMED in the output
 * ("FL:Pensacola (unregistered)") instead of receiving a zero.
 *
 * TWO SIGNAL KINDS. Building permits (`permit_activity`) and city code violations
 * (`code_violation`). A permit says money is going INTO a house; a violation says the city is
 * billing the owner for one they are not maintaining. Both are public, dated and address-keyed.
 *
 * ── TWO BOARDS, AND THE COUNTERS THAT TELL THEM APART (2026-08-21) ───────────
 * Owner ruling, verbatim: "motivated sellers source is for leads and contacts." BOTH halves of
 * this cron now cover both boards. `motivated_seller_signals` grew a `contact_id` column (m517)
 * with a CHECK that exactly one entity column is set, so a contact no longer has to be filed by
 * putting a `contacts.id` into `lead_id` — the failure tombstoned at
 * app/actions/lead-intelligence.ts:2444.
 *
 * CONVERTED LEADS ARE EXCLUDED FROM THE LEAD SIDE of both halves (`leads.contact_id` set). A
 * converted lead and its contact are one person at one address; probing or matching both would
 * file every fact twice, and lead scoring COUNTS signals. `leads_skipped_converted` reports the
 * exclusion so it never looks like a shrinking lead base.
 *
 * EVERY COUNTER THAT COULD CONFLATE THE TWO IS SPLIT — `leads_matchable` /
 * `contacts_matchable`, `signals_written_lead` / `signals_written_contact`, and the same shape in
 * the batchdata block. A single total cannot say which board was covered, and "contacts are
 * covered" has to be a measurement rather than a claim.
 *
 * ── A SECOND SOURCE ON THE SAME CADENCE (2026-08-20) ─────────────────────────
 * Owner directive, verbatim: "we need to find another way to find out signs for motivated sellers
 * besides permits, maybe use our connection to batchdata?"
 *
 * lib/external/batchdata-seller-signals.ts is that source, and it rides HERE rather than on a cron
 * of its own for the same reason arcgis-permits.ts rides inside permit-signals.ts: there is ONE
 * seller-signal cadence and ONE signal table, and a second source that forks the whole schedule
 * becomes a second lane nobody reconciles. Same table, same four-value strength vocabulary, same
 * idempotency discipline, same tenant stamping.
 *
 * IT IS NOT GATED ON TERRITORIES, AND THAT IS THE POINT. The permit half can only see a market
 * somebody registered a public portal for; measured live on 2026-08-20, `lead_scraping_markets`
 * holds ZERO rows, so the permit half currently covers zero live tenants and no work inside it
 * changes that. The BatchData half is driven by the tenant's OWN LEADS instead — national,
 * address-keyed, and available to a tenant who has configured no market at all. So a
 * `no_active_territories` resolution still runs it, and only `no_active_subscribers` stops both.
 *
 * FAIR HOUSING, ACCURATELY (corrected 2026-08-21): every signal type that lane may write is still
 * DECLARED through lib/lead-governance/protected-class-signals.ts, but that function no longer
 * REFUSES a protected-class source — the owner ruled "do not run the compliance or fair housing on
 * scrapping, enrichment, scoring, sourcing", and it now LABELS instead. The refusal moved to the
 * ad-audience path (assertAudienceSegmentationAllowed, called from lib/audiences/audience-sync.ts).
 * This cron adds no refusal of its own. `protected_class_fields` below (RENAMED 2026-08-21 from
 * `protected_class_redacted`, which asserted a redaction that no longer happens) reports what was
 * FOUND, and is expected empty because the lane reads only parcel-and-transaction state.
 *
 * HONESTY. Per-brokerage errors are collected and returned; a run with any refusal reports
 * `ok: false` with the refusals verbatim, so a Socrata outage or a refused insert can never read
 * as "no permits today".
 *
 * Scheduled by lib/kernel/cron-dispatch.ts (the single-heartbeat dispatcher); owned by
 * data_steward in CRON_MANAGER. Auth matches every neighbour: Bearer CRON_SECRET via verifyCronAuth.
 */
export async function GET(request: Request) {
  const unauth = verifyCronAuth(request)
  if (unauth) return unauth

  const ctx = await createCronRunContextAction({
    cron_name: "permit-signal-scan",
    cron_path: "/app/api/cron/permit-signal-scan/route.ts",
  })
  if (ctx.data?.held) return NextResponse.json({ success: true, held: true, decision: ctx.data.decision }) // cron decision door (155R1): held before any domain write
  if (!ctx.success || !ctx.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = ctx.data.context_id
  await recordCronStartAction({ context_id: contextId }).catch(() => {})

  const supabase = createServiceClient()

  try {
    const resolution = await resolveActiveScrapeTerritories(supabase)
    // ONLY "no active subscribers" stops BOTH halves. A tenant with a live subscription and no
    // configured market cannot be served permits — but its own leads are still probeable, and
    // returning here would have made the new source inherit the exact coverage hole it was built
    // to close. `no_active_territories` and `territory_query_failed` therefore skip the PERMIT
    // half only, with their reason carried through to the response verbatim.
    if (resolution.activeBrokerageIds.length === 0) {
      await recordCronSuccessAction({
        context_id: contextId,
        records_processed: 0,
        metadata: { no_op_reason: resolution.reason, error: resolution.error ?? null },
      }).catch(() => {})
      return NextResponse.json({ ok: true, no_op_reason: resolution.reason, error: resolution.error ?? null })
    }
    const permitNoOpReason = resolution.noOp ? resolution.reason : null

    // Permits publish with a lag and datasets backfill, so the window is wider than the cadence.
    // Re-seeing a permit is free: ingestPermitSignals dedupes on signal_details.dedupe_key.
    const sinceIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

    const byBrokerage = new Map<string, PermitScanTerritory[]>()
    for (const t of resolution.territories as PermitScanTerritory[]) {
      if (!t.brokerage_id) continue
      const list = byBrokerage.get(t.brokerage_id)
      if (list) list.push(t)
      else byBrokerage.set(t.brokerage_id, [t])
    }

    const errors: string[] = []
    const unavailableReasons = new Set<string>()
    /**
     * ONE ROW PER DATASET ACTUALLY QUERIED, deduped across brokerages (many tenants can name the
     * same market, and the dataset's health is a fact about the PORTAL, not about the tenant).
     *
     * This is the run's answer to the question the totals below cannot answer: `permits_fetched`
     * is a sum, so a feed that died reads as a smaller number and nothing says which one. With
     * this, "served 0 rows" and "refused" are two different lines with two different `ok` values.
     */
    const datasetHealth = new Map<string, { dataset: string; label: string; provider: string; status: number | null; ok: boolean; rows: number; matched: number; truncated: boolean; error: string | null }>()
    /** market label → { status, reasons }, deduped across brokerages. THE coverage answer. */
    const coverageByMarket = new Map<string, { status: string; reasons: string[] }>()
    const totals = {
      brokerages: 0,
      datasets_queried: 0,
      datasets_skipped_no_date_column: 0,
      datasets_unavailable: 0,
      markets_unregistered: 0,
      permits_fetched: 0,
      skipped_no_address: 0,
      /** Permits matching NO lead and NO contact. Named for leads only because
       *  MatchOutcome publishes the field under that name; it counts both. */
      skipped_no_lead_match: 0,
      skipped_outside_window: 0,
      skipped_no_event_date: 0,
      skipped_superseded: 0, // wave 156 (156I): withdrawn / void / cancelled / revoked / denied / expired permits
      datasets_skipped_rights_unknown: 0, // wave 156 (156I): never downloaded — no license recorded
      already_recorded: 0,
      signals_written: 0,
      // ── THE TWO BOARDS, TOLD APART ──────────────────────────────────────
      // Owner ruling 2026-08-21: "motivated sellers source is for leads and
      // contacts." Without this split, a run that filed forty lead signals and
      // zero contact signals is INDISTINGUISHABLE from one that did the
      // reverse, and the whole point of the ruling — that contacts are covered
      // — becomes a claim nobody can check from the run report.
      leads_matchable: 0,
      contacts_matchable: 0,
      /** Leads excluded because already converted; their CONTACT is matched
       *  instead. Without it the exclusion reads as a shrinking lead base. */
      leads_skipped_converted: 0,
      signals_written_lead: 0,
      signals_written_contact: 0,
      // WAVE 153 (lane 153K — row 89): public-record property facts (ACRIS deeds, Cambridge street-use permits) read once per
      // run and filed per tenant only at addresses its leads / contacts already carry.
      public_record_facts_read: 0,
      public_record_signals_written: 0,
      public_record_already_recorded: 0,
      // WAVE 158 (158B follow-up): the three seams this cron now drives (lib/intent/movement-signals.ts).
      property_signals_recorded: 0,
      superseded_permits_withdrawn_from: 0,
      evidence_withdrawn: 0,
      withdraw_touches_cancelled: 0,
      permit_trend_topics: {} as Record<string, number>,
    }

    // ── WAVE 153 (lane 153K — convergence row 89): PUBLIC-RECORD PROPERTY FACTS ─────────────────────
    // The verified ACRIS deed / Cambridge street-use datasets for any market a tenant territory names, read ONCE per run (a
    // dataset's health is a fact about the portal). Each probe joins datasetHealth, so the C19 observation below records it in
    // market_dataset_verifications. Datasets the C19 gate does not lend a ceiling to are refused by name (unavailableReasons).
    let publicFacts: Awaited<ReturnType<typeof import("@/lib/intent/public-record-facts")["readPublicRecordFacts"]>>["facts"] = []
    try {
      const { readPublicRecordFacts } = await import("@/lib/intent/public-record-facts")
      const pr = await readPublicRecordFacts(supabase, { territories: resolution.territories as PermitScanTerritory[] })
      publicFacts = pr.facts
      totals.public_record_facts_read = pr.facts.length
      for (const p of pr.probes) if (!datasetHealth.has(p.dataset)) datasetHealth.set(p.dataset, p)
      for (const r of pr.refused) unavailableReasons.add(`public record: ${r}`)
    } catch (e) {
      errors.push(`public records: ${e instanceof Error ? e.message : String(e)}`)
    }

    for (const [brokerageId, territories] of byBrokerage) {
      totals.brokerages++
      try {
        // WAVE 158 (158B follow-up): the property lane is persisted (data_steward's C9 record — an address fact, never a person).
        const ms = await import("@/lib/intent/movement-signals")
        const r = await ingestPermitSignals({
          supabase, brokerageId, territories, sinceIso,
          recordPropertySignals: (signals) => ms.recordPermitPropertySignals(supabase as never, brokerageId, signals, {}),
        })
        totals.property_signals_recorded += r.propertySignalsRecorded
        // A permit the ISSUING AUTHORITY now publishes as withdrawn / void / revoked is a revoked source: whatever an earlier run
        // derived from it (the person attachment, the touches it caused) is withdrawn through THE corrective control. Capped per
        // tenant per run; a permit with nothing derived withdraws nothing (and its ledger row is idempotent on the permit id).
        for (const permitId of r.supersededPermitIds.slice(0, 25)) {
          const w = await ms.withdrawEvidenceDerivedSignals(supabase as never, {
            brokerageId, evidenceRef: permitId, control: "revoke_source",
            reason: "the issuing authority's own record now says this permit was withdrawn, void, cancelled or revoked",
            actor: { type: "manager", managerKey: "data_steward" },
          })
          totals.superseded_permits_withdrawn_from++
          totals.evidence_withdrawn += w.movementWithdrawn + w.sellerSignalsRemoved
          totals.withdraw_touches_cancelled += w.touchesCancelled
          for (const e of w.errors.slice(0, 3)) errors.push(`${brokerageId} withdraw ${permitId}: ${e}`)
        }
        // THE SCHEDULED PERMIT-TREND TOPIC: counts in two equal 3-day windows inside the 7-day fetch (both windows measured — a
        // longer window would claim a "prior" this run never read). Counts only, no address; filed through THE topic intake.
        if (r.propertySignals.length > 0) {
          const area = territories.map((t) => [t.city, t.state].filter(Boolean).join(", ")).filter(Boolean).join(" / ") || "the territory"
          const now = new Date()
          const obs = ms.permitTrendObservation({ brokerageId, territoryKey: `${brokerageId}:${area.toLowerCase()}`, area, signals: r.propertySignals, now, windowDays: 3 })
          const c = ms.classifyEvidenceSignal(obs, now)
          const { intakeTopicIdeas } = await import("@/lib/content-intel/topic-intake")
          const t = await ms.referEvidenceSignal(supabase as never, obs, c, { intakeTopics: intakeTopicIdeas, now })
          const k = t.status === "nothing_to_refer" ? `nothing_to_refer:${c.reasonCode}` : t.status
          totals.permit_trend_topics[k] = (totals.permit_trend_topics[k] ?? 0) + 1
          if (t.status === "refused") errors.push(`${brokerageId} permit trend topic: ${t.detail}`)
        }
        totals.datasets_queried += r.datasetsQueried
        totals.datasets_skipped_no_date_column += r.datasetsSkippedNoDateColumn
        totals.datasets_unavailable += r.datasetsUnavailable
        for (const reason of r.unavailableReasons) unavailableReasons.add(reason)
        for (const c of r.coverage) coverageByMarket.set(c.market, { status: c.status, reasons: c.reasons })
        // Keep the FIRST verdict per dataset. A later brokerage querying the same portal in the
        // same run gets the same answer, and overwriting would let a second tenant's read hide
        // the first's refusal.
        for (const p of r.datasetHealth) if (!datasetHealth.has(p.dataset)) datasetHealth.set(p.dataset, p)
        totals.markets_unregistered += r.marketsUnregistered
        totals.permits_fetched += r.permitsFetched
        totals.skipped_no_address += r.skippedNoAddress
        totals.skipped_no_lead_match += r.skippedNoLeadMatch
        totals.skipped_outside_window += r.skippedOutsideWindow
        totals.skipped_no_event_date += r.skippedNoEventDate
        totals.skipped_superseded += r.skippedSuperseded
        totals.datasets_skipped_rights_unknown += r.datasetsSkippedRightsUnknown
        for (const reason of r.rightsUnknownReasons) unavailableReasons.add(`rights: ${reason}`)
        totals.already_recorded += r.alreadyRecorded
        totals.signals_written += r.signalsWritten
        totals.leads_matchable += r.leadsMatchable
        totals.contacts_matchable += r.contactsMatchable
        totals.leads_skipped_converted += r.leadsSkippedConverted
        totals.signals_written_lead += r.signalsWrittenByEntity.lead
        totals.signals_written_contact += r.signalsWrittenByEntity.contact
        for (const e of r.errors) errors.push(`${brokerageId}: ${e}`)
      } catch (e) {
        errors.push(`${brokerageId}: ${e instanceof Error ? e.message : String(e)}`)
      }
      // Row 89 — file the public-record facts for THIS tenant (its own territory markets, its own owned addresses).
      if (publicFacts.length > 0) {
        try {
          const { filePublicRecordFacts } = await import("@/lib/intent/public-record-facts")
          const f = await filePublicRecordFacts(supabase, { brokerageId, territories, facts: publicFacts })
          totals.public_record_signals_written += f.written
          totals.public_record_already_recorded += f.alreadyRecorded
          for (const e of f.errors) errors.push(`${brokerageId} public records: ${e}`)
        } catch (e) {
          errors.push(`${brokerageId} public records: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    // ── C19 (wave 148, lane 148F — owner ruling 6): THE FEED OBSERVATION ─────
    // The per-dataset verdicts above are the registry's own evidence that a verified feed is still MOVING (a served window with
    // rows) or has DRIFTED (a refusal after a verified state). One observation per dataset per run (deduped across brokerages —
    // the map keeps the first verdict) lands in market_dataset_verifications (m918, lib/intent/dataset-verification.ts); a drifted
    // dataset then lends `unknown` to every movement record citing it until a later served read. Never fails the sweep.
    let datasetVerification: { recorded: number; replayed: number; drifted: string[] } | { error: string } = { recorded: 0, replayed: 0, drifted: [] }
    try {
      const { recordDatasetObservations } = await import("@/lib/intent/dataset-verification")
      const obs = await recordDatasetObservations(supabase, { probes: [...datasetHealth.values()], windowSinceIso: sinceIso })
      datasetVerification = { recorded: obs.recorded, replayed: obs.replayed, drifted: obs.drifted }
      for (const e of obs.errors.slice(0, 5)) errors.push(`dataset verification: ${e}`)
    } catch (e) {
      datasetVerification = { error: e instanceof Error ? e.message : String(e) }
      errors.push(`dataset verification: ${datasetVerification.error}`)
    }

    // ── THE SECOND SOURCE: BATCHDATA, OVER THE TENANT'S OWN LEADS ────────────
    //
    // Runs for EVERY active-subscription brokerage, territory or no territory — see the header.
    // Its own totals stay in their own block rather than being folded into `totals`: the permit
    // numbers are counts of PERMITS and these are counts of LEADS PROBED, and summing two units
    // under one name is how this lane's last five findings started.
    const dayIso = new Date().toISOString().slice(0, 10)
    const batchdata = {
      brokerages: 0,
      // LEADS AND CONTACTS ARE COUNTED APART, for the reason stated on the
      // permit totals above: a single number cannot say which board was
      // covered, and the owner ruling this lane implements is exactly that both
      // are. `leads_*` here means UNCONVERTED leads only.
      leads_available: 0,
      contacts_available: 0,
      leads_probed: 0,
      contacts_probed: 0,
      leads_skipped_converted: 0,
      lookups_refused: 0,
      probes_not_found: 0,
      probes_address_mismatch: 0,
      probes_no_signal: 0,
      signals_derived: 0,
      already_recorded: 0,
      signals_written: 0,
      signals_written_lead: 0,
      signals_written_contact: 0,
      written_by_type: {} as Record<string, number>,
      /** Protected-class field paths the storage labeller FOUND. EXPECTED EMPTY — a non-empty
       *  array means the provider sent a demographic field we never asked for, which is a fact an
       *  operator must see.
       *  RENAMED 2026-08-21 from `protected_class_redacted`: these are LABELLED, not stripped.
       *  Owner ruling — "do not run the compliance or fair housing on scrapping, enrichment,
       *  scoring, sourcing" — moved that refusal to the ad-audience path
       *  (assertAudienceSegmentationAllowed). So a non-empty list here means the fields are ON the
       *  stored row, not that they were removed from it, and the old name said the opposite. */
      protected_class_fields: [] as string[],
      /** Stated reason when the lane did not run. Never silence. */
      skipped_reason: null as string | null,
    }
    // FAIL CLOSED AND SAY SO. With no API key every probe would be a 401, and 200 refusals per
    // tenant per day is a worse failure than an honest skip that names its reason.
    if (!process.env.BATCHDATA_API_KEY) {
      batchdata.skipped_reason = "batchdata_unconfigured"
    } else {
      for (const brokerageId of resolution.activeBrokerageIds) {
        batchdata.brokerages++
        try {
          const r = await ingestBatchDataSellerSignals({
            supabase,
            brokerageId,
            lookup: realBatchDataPropertyLookup,
            dayIso,
            lookupsPerRun: DEFAULT_LOOKUPS_PER_RUN,
            // Lane 85C — the demographic dataset this probe already buys lands on the lead/contact
            // (marital status / household income / net worth) through the ONE mapper.
            persistHouseholdFinancials: (captures) => persistHouseholdFinancialCaptures({ supabase, brokerageId, captures }),
          })
          batchdata.leads_available += r.leadsAvailable
          batchdata.contacts_available += r.contactsAvailable
          batchdata.leads_probed += r.leadsProbed
          batchdata.contacts_probed += r.contactsProbed
          batchdata.leads_skipped_converted += r.leadsSkippedConverted
          batchdata.lookups_refused += r.lookupsRefused
          batchdata.probes_not_found += r.probesNotFound
          batchdata.probes_address_mismatch += r.probesAddressMismatch
          batchdata.probes_no_signal += r.probesNoSignal
          batchdata.signals_derived += r.signalsDerived
          batchdata.already_recorded += r.alreadyRecorded
          batchdata.signals_written += r.signalsWritten
          batchdata.signals_written_lead += r.writtenByEntity.lead
          batchdata.signals_written_contact += r.writtenByEntity.contact
          for (const [type, n] of Object.entries(r.writtenByType)) {
            batchdata.written_by_type[type] = (batchdata.written_by_type[type] ?? 0) + n
          }
          for (const p of r.protectedClassFields) {
            if (!batchdata.protected_class_fields.includes(p)) batchdata.protected_class_fields.push(p)
          }
          for (const e of r.errors) errors.push(`batchdata ${brokerageId}: ${e}`)
        } catch (e) {
          errors.push(`batchdata ${brokerageId}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    // ── THE COVERAGE ANSWER, ALWAYS PRESENT ──────────────────────────────────
    //
    // OWNER RULING: "all markets from the active tenant territories for motivational sellers."
    // The run therefore reports one verdict per ACTIVE TERRITORY, every run, whether or not
    // anything was found — because the failure this lane keeps re-learning is that a market we
    // CANNOT READ looks exactly like a market with nothing happening in it. `market_coverage` is
    // that answer, and `market_gaps` is its actionable half: every territory that produced no
    // queryable dataset, BY NAME, with which of the four kinds of gap it is:
    //   covered      — a verified, bounded, serving dataset exists
    //   unregistered — this OS has no dataset for this market at all (the loudest gap)
    //   unavailable  — registered and known broken; the reason is in unavailable_datasets
    //   unboundable  — registered and alive, but no verified date column to bound "recent" on
    const marketCoverage = [...coverageByMarket.entries()]
      .map(([market, v]) => ({ market, status: v.status }))
      .sort((a, b) => a.market.localeCompare(b.market))
    // A gap carries its stated reasons, so "TX:Dallas (unavailable)" is never a dead end — the
    // operator sees WHY without opening the registry. `unregistered` has none by construction:
    // there is nothing registered to state a reason about, and that IS the reason.
    const marketGaps = marketCoverage
      .filter((m) => m.status !== "covered")
      .map((m) => ({ ...m, reasons: coverageByMarket.get(m.market)?.reasons ?? [] }))

    // The supported list rides along whenever ANY territory fell through, so the operator can see
    // what IS covered next to what is not. socrata-market-registry.MARKETS is the place to extend.
    const supportedMarkets = marketGaps.length > 0 ? listSupportedMarkets() : undefined

    // ── THE DENOMINATOR, PUBLISHED BESIDE THE NUMBER (CLAUDE.md §2) ──────────
    //
    // `datasets_queried` counts what THIS RUN reached. It has never had a
    // ceiling next to it, so "queried 3" could mean the sweep covered everything
    // it can read or a tenth of it, and the two are indistinguishable in the
    // response. `listQueryableDatasets` is the registry's own definition of
    // "the sweep can query this today" — the SAME predicate
    // (`isQueryableDataset`) the coverage classifier uses, deduped by
    // host/datasetId exactly as the sweep dedupes, so this is the ceiling the
    // sweep is actually measured against and not a second count of the registry.
    //
    // `listQueryablePermitDatasets` is that same list narrowed to the permit
    // kind, i.e. the ceiling for the PERMIT half alone; the difference between
    // the two is the code-violation half, which is why both are reported rather
    // than one total. Everything excluded from either is excluded for a stated
    // reason already carried in `unavailable_datasets`.
    const queryableDatasets = {
      permits: listQueryablePermitDatasets().length,
      ingestible_total: listQueryableDatasets().length,
      ids: listQueryableDatasets().map((d) => `${d.host}/${d.datasetId}`),
    }

    // A dataset the registry itself marks broken is a REGISTRY DEFECT, and it rides back with the
    // reason attached. Without this the run reports "0 signals" for a tenant whose only market is
    // a dead portal, and the operator has no way to tell that from a week with no permits.
    const unavailable = unavailableReasons.size > 0 ? [...unavailableReasons] : undefined

    // Sorted so the FAILURES read first. A run that queried nine healthy datasets and one dead
    // one should not bury the dead one ten lines down in an operator's log.
    const health = [...datasetHealth.values()].sort((a, b) =>
      a.ok === b.ok ? a.dataset.localeCompare(b.dataset) : (a.ok ? 1 : -1))
    /** Datasets that served but returned NOTHING — the state that used to be invisible. Named
     *  here so a feed going quiet is something an operator can watch, not something they infer
     *  from a total that got smaller. */
    const silent = health.filter((h) => h.ok && h.rows === 0).map((h) => h.dataset)

    await recordCronSuccessAction({
      context_id: contextId,
      // BOTH sources' writes. `records_processed` names what the RUN produced, and a run that
      // filed nothing from permits and forty from the property probe did not process zero.
      records_processed: totals.signals_written + batchdata.signals_written,
      metadata: {
        ...totals, since: sinceIso,
        permit_no_op_reason: permitNoOpReason,
        batchdata,
        market_coverage: marketCoverage, market_gaps: marketGaps,
        supported_markets: supportedMarkets,
        queryable_datasets: queryableDatasets,
        dataset_health: health, dataset_verification: datasetVerification,
        datasets_silent: silent.length > 0 ? silent : undefined,
        unavailable_datasets: unavailable, errors: errors.slice(0, 20),
      },
    }).catch(() => {})

    return NextResponse.json({
      ok: errors.length === 0,
      since: sinceIso,
      ...totals,
      // The permit half's own no-op, carried rather than swallowed: with this present, "0 permit
      // signals" reads as "no tenant has configured a market" instead of "a quiet week".
      permit_no_op_reason: permitNoOpReason,
      batchdata,
      markets_covered: marketCoverage.length - marketGaps.length,
      market_coverage: marketCoverage,
      market_gaps: marketGaps,
      supported_markets: supportedMarkets,
      // The ceiling `datasets_queried` should be read against.
      queryable_datasets: queryableDatasets,
      // PER-DATASET, ALWAYS PRESENT. `permits_fetched` is the sum; this is the breakdown, and it
      // is the only thing in this response that can distinguish a quiet portal from a dead one.
      dataset_health: health,
      // C19: what the run told the market registry (observations recorded / already recorded today / datasets that DRIFTED).
      dataset_verification: datasetVerification,
      datasets_silent: silent.length > 0 ? silent : undefined,
      unavailable_datasets: unavailable,
      errors: errors.slice(0, 20),
    })
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e))
    await recordCronFailureAction({ context_id: contextId, error: err, stage: "main-processing" }).catch(() => {})
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
