import {
NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import {
  batchDataTriggersFor,
  createSmartSearchSubscription,
  deleteSmartSearchSubscription,
  listSmartSearchSubscriptions,
  buildSmartSearchSubscriptionPlan,
  BATCHDATA_SMART_SEARCH_SUBSCRIPTION_ACCOUNT_CAP,
  quickListSlugsFor,
  BATCHDATA_INVESTOR_BUYER_TYPES,
  type BatchDataRecord,
} from "@/lib/external/batchdata-client"
import { stateNameFromCode } from "@/lib/constants/us-states"
import { runIncrementalPropertySearchForMarket, runActiveListingDiscoveryPooled, runBuyBoxMatchingForMarket } from "@/lib/kernel/listings-batchdata-feed"
import { processRawRecord } from "@/lib/lead-pipeline/pipeline-processor"
import { escalateScraperFailureIfNeeded, setScraperHealer } from "@/lib/lead-pipeline/scraper-health"
import { MAX_PROMOTION_ATTEMPTS, STRANDED_STATUSES, reportStuckRawLeads } from "@/lib/lead-pipeline/promotion-gate-health"
import {
  buildPropertySearchUrl,
  FSBO_FILTERED_PORTAL_SEARCH,
  parsePropertySearchResults,
  parseBuyerSavedSearches,
  normalizeBatchDataRecord,
} from "@/lib/lead-pipeline/scraper-parsers"
import {
  sourceReddit,
  sourceFacebook,
  sourceInstagram,
  sourceCraigslist,
  sourceCraigslistWanted,
  sourceGoogle,
  sourceRentalListings,
  sourceLinkedInRelocation,
  sourceRedditRelocation,
  REDDIT_RUN_ESTIMATE_USD,
  sourceFacebookRecommendRealtor,
  sourceAgentSeekingPhraseIntent,
  sourceRealtySiteChatter,
  sourceNewConstructionIntent,
  sourceFacebookMarketplace,
  sourceFsboSiteListings,
  normalizeNextdoorPost,
} from "@/lib/lead-pipeline/social-sourcer"
import { sourceRightsDecision } from "@/lib/intent/movement-source-registry"
// Lane 83A — the ONE keyword resolver: code defaults per population per territory + the market's own
// brokerage's lead_scraping_keywords rows (scrape-keywords.ts).
import { resolveSourceKeywords, renderKeywordQuery, type ScrapeKeywordRow } from "@/lib/lead-pipeline/scrape-keywords"
import { sourcePermitPrelistingIntent, routePermitPrelistingHits } from "@/lib/lead-pipeline/permit-sourcer"
import { resolveActivePullGate } from "@/lib/lead-pipeline/scrape-territories"
import { runExpiredListingPrefilter } from "@/lib/lead-pipeline/expired-listing-prefilter"
// Wave 93 (lane 93B) — ONE PULL PER VENDOR PER CYCLE: the pooled runners + the one cost-split rule.
import {
  runPooledBatchDataLane,
  runPooledFsboLane,
  productionPooledBatchDataDeps,
  groupIdenticalAreas,
  splitPullCost,
  planPooledPersistence,
  type PooledWant,
  type PooledShare,
  type PooledLaneLedger,
} from "@/lib/lead-pipeline/pooled-pull"
import { sourceOsintRecords, osintRecordTypesFor } from "@/lib/lead-pipeline/osint-sourcer"
import { sourceSiteVisitorIntent } from "@/lib/lead-pipeline/site-visitor-sourcer"
import { sourceEmailEngagementIntent } from "@/lib/lead-pipeline/email-engagement-sourcer"
import { sourceRentalToBuyerGraduation } from "@/lib/lead-pipeline/rental-graduation-sourcer"
import { sourceReviewAcquisitionIntent, routeReviewAcquisitionHits } from "@/lib/lead-pipeline/review-acquisition-sourcer"
import { sourceExaBuyerIntent } from "@/lib/lead-pipeline/exa-sourcer"
import { sourceTavilyIntent } from "@/lib/lead-pipeline/tavily-sourcer"
import { sourceRecruitProspects } from "@/lib/recruit-pipeline/recruit-sourcer"
import { processRawRecruit } from "@/lib/recruit-pipeline/recruit-processor"
// lane 88F — the job ledger is a server-only core on the cron's service client (the
// "use server" createScrapingJob/updateScrapingJob doors ran with no cookie session).
import { openScrapingJob, updateScrapingJobRow } from "@/lib/lead-pipeline/scraping-job-ledger"
import {
  type NormalizedScrapedRecord,
  isViableRecord,
} from "@/lib/lead-pipeline/raw-record-types"
import { verifyCronAuth } from "@/lib/cron-auth"
import { buildTerritoryPhrases, expandEnabledSources, DEFAULT_MARKET_SOURCES, resolveSourceKey, SOURCE_VENDOR, SOURCE_MAP, sourceKeysForGateToken } from "@/lib/lead-pipeline/source-intent-map"
// Wave 151 (lane 151C): THE ONE source door — IF / THEN over approved plan → platform provider → tenant provider → public
// source → a real unavailable (lib/lead-pipeline/source-discovery-planner.ts); its platform facts come from pooled-pull.ts.
import { resolveSourceDoor, type StoredPlanRow, type PlatformProviderDoor, type SourceDoor } from "@/lib/lead-pipeline/source-discovery-planner"
import { platformProviderDoorFacts, withTerritoryBudget } from "@/lib/lead-pipeline/pooled-pull"

/** The record-priced pooled lanes — gated (door + dollar backpressure) in lib/lead-pipeline/pooled-pull.ts, not here. */
const POOLED_PAID_LANES: ReadonlySet<string> = new Set(["batchdata_motivated", "batchdata_cash_buyer", "expired_listing"])
/** Configured tokens that ALIAS a pooled lane's key but run a PER-TERRITORY pull of their own (lib/kernel/listings-batchdata-feed.ts
 *  runIncrementalPropertySearchForMarket) — they ask the door here on their lane's line; the wave-150 gate skipped them. */
const PER_TERRITORY_ALIASES_OF_POOLED_LANES: ReadonlySet<string> = new Set(["batchdata_incremental"])
/** The acquisition vendors whose platform connection facts the door reads (one lookup per cycle, by NAME — never a value). */
// Wave 153 (lane 153T): + datafiniti — its facts carry PROVIDER_ACTIVATION's dormant_pending_rights, so resolveSourceDoor
// refuses the datafiniti_people token LICENSE-HELD by name (an approved plan line included) until the owner's licensing decision.
const PLATFORM_ACQUISITION_VENDORS = ["batchdata", "apify", "zenrows", "zyte", "exa", "tavily", "datafiniti"] as const
// Lane 82B — every scrape's spend books PER SOURCE on the platform ledger through the ONE
// source→vendor contract (source-intent-map.ts::SOURCE_VENDOR via source-cost-ledger.ts), which
// itself rides meterVendorSpend. The composite "apify_social" row is gone (see the social block).
import { bookSourceSpend } from "@/lib/lead-pipeline/source-cost-ledger"
// Wave 153 (lane 153G): the portal page fetch no longer calls the provider picker directly — it rides
// lib/providers/scrape-checkpoint.ts fetchCheckpointedSnapshot (imported where used), which calls the SAME picker
// (lib/external/zenrows-client.ts scrapeSiteWithBestProvider) behind robots / terms / spend / backoff / the digest.
import { ingestRawSourceBatch } from "@/lib/kernel/scraping"
import { KernelEvent } from "@/lib/kernel/events"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"

export const dynamic = "force-dynamic"
export const maxDuration = 300

// SCRAPER SELF-HEALER REGISTRATION (module scope — runs once per cold start, not
// per-request). scraper-health.ts's escalateScraperFailureIfNeeded already falls
// back to the real proposeConnectorHealing when no healer is registered, but that
// default path never records onto the self-healing ledger (lib/kernel/self-heal-
// ledger.ts) — only the AUTO-APPLIER's own "healed" writes did, so a scraper outage
// that got escalated into a proposal was invisible on the "the OS repairs itself"
// panel until someone applied it. This registration closes that gap: every
// escalation this cron triggers now also ledgers onto the SAME domain: "connector"
// spine connector-auto-applier.ts writes onto — outcome "escalated" (a proposal was
// raised for review/auto-apply, not yet applied) or "failed" (the healer itself
// could not even raise one, e.g. connector missing from the registry).
setScraperHealer(async ({ connector, failures }) => {
  const { proposeConnectorHealing } = await import("@/lib/agentic-os/connector-healer")
  const res = await proposeConnectorHealing({ connector, failures })
  try {
    const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
    await recordSelfHeal(createServiceClient(), {
      brokerageId: null,
      domain:      "connector",
      subject:     connector,
      action:      "propose_connector_healing",
      outcome:     res.proposal ? "escalated" : "failed",
      detail:      { proposalId: res.proposal?.id ?? null, failureCount: failures.length, triggeredBy: "lead-scraping-cron" },
    })
  } catch { /* ledger is additive — never blocks the heal */ }
  return { proposalId: res.proposal?.id ?? null }
})

// Runs every 6 hours to scrape leads from all configured sources.
// Kernel OS: cron_execution_logs are opened at entry and closed at every exit path.
export async function GET(request: Request) {
  // Cron auth — see lib/cron-auth.ts
  const unauth = verifyCronAuth(request)
  if (unauth) return unauth

  const serviceClient = createServiceClient()
  const cronStartedAt = Date.now()

  // Kernel OS: open cron context via canonical action
  const contextResult = await createCronRunContextAction({
    cron_name: "lead-scraping",
    cron_path: "/app/api/cron/lead-scraping/route.ts",
  })
  if (contextResult.data?.held) return NextResponse.json({ success: true, held: true, decision: contextResult.data.decision }) // cron decision door (155R1): held before any domain write
  if (!contextResult.success || !contextResult.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = contextResult.data.context_id
  // cronLogId doubles as entity_id for lifecycle_events; use contextId as stable identifier
  const cronLogId: string = contextId

  await recordCronStartAction({ context_id: contextId })

  // Emit SCRAPING_CRON_STARTED lifecycle event
  void sentinelWrite(serviceClient, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType:  "system",
    entityId:    cronLogId ?? "00000000-0000-0000-0000-000000000000",
    event:   KernelEvent.SCRAPING_CRON_STARTED,
    brokerageId: null,
    metadata:     { triggered_by: "cron", context_id: contextId },
    createdAt:   new Date().toISOString(),
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "scraping_cron_echo", reason: "run-level audit echo; the run result is returned and logged by the cron kernel" })

  console.log("[Lead Scraping Cron] Starting scheduled scraping with full enrichment pipeline...")

  // SERVICE CLIENT (lane 88F). This was `await createClient()` — the COOKIE client — in a
  // route whose only caller is the scheduler (verifyCronAuth above). With no session every
  // read ran as anon: resolveActiveScrapeTerritories saw no subscriptions and the whole run
  // was a no-op, and every write was RLS-refused. The tenant on each write comes from the
  // market row the run resolved, never from the request.
  const supabase = serviceClient

  // ── Instantiate the scraper clients used below ────────────────────────────
  // Enrichment (PeopleData/OSINT/validation) runs inside processRawRecord during
  // the promotion pass — not here — so only the scrape clients are needed.
  // (wave 153, lane 153N: the ZenrowsClient instance is gone — its only use here was scrapeNextdoor, now
  //  sourceNextdoorChatter through the snapshot checkpoint; every page fetch below rides that checkpoint.)
  // Wave 153 (lane 153G, row 55 backpressure): ONE run's budget of paid page fetches (ZenRows / Zyte) across every
  // territory and site — the snapshot checkpoint decrements it per request and holds the rest for the next tick.
  const pageFetchBudget = { fetchesLeft: 40 }
  // Wave 93 (lane 93B): the per-territory `new BatchDataClient()` is gone from this route — every
  // BatchData lead pull runs ONCE per cycle in the pooled phase (runPooledVendorPhase below).

  const results = {
    markets_processed: 0,
    // Stage contract (wave 151, lane 151C): these two count RAW records (a Raw Lead at most), never Leads — only
    // `leads_promoted` below counts Leads (the promotion gate's output). The names are a slip kept for the proof that pins
    // them (scripts/one-pull-guard.ts:305); the rename is recorded in lane 151C's notes, Outside-lane.
    total_leads_found: 0,
    total_leads_created: 0,
    leads_promoted: 0,
    // Wave 151 (lane 151C): which DOOR each configured per-territory source went through this cycle (resolveSourceDoor) —
    // `unavailable` is a REAL provider-unavailable result (named per token in `errors`); `unresolved_vendor` is a pass-through
    // token no vendor contract names (runs as before, never guessed paid or free).
    source_doors: { first_party: 0, approved_plan: 0, platform_provider: 0, tenant_provider: 0, public_source: 0, unavailable: 0, unresolved_vendor: 0 } as Record<SourceDoor | "unresolved_vendor", number>,
    recruits_sourced: 0,
    recruits_promoted: 0,
    errors: [] as string[],
    // Wave 92 (lane 92B, owner: "checking the active territories before scrapping and pulling data
    // will cutdown on runs") — the runs the pre-checks SAVED, counted for the cron log:
    //   no_op            — the whole tick (no live tenant / no active territory / unreadable read)
    //   budget_exhausted — territories whose monthly scrape budget was spent
    //   expired_batchdata_pull — BatchData expired area pulls skipped because the RentCast
    //                      inactive sweep found nothing that left the market inside the window
    skipped_runs: { no_op: 0, budget_exhausted: 0, expired_batchdata_pull: 0 },
    territory_gate: null as unknown,
    expired_prefilter: [] as Array<{ market: string; mode: string; removalsSeen: number; freshRemovals: number; lookupsMatched: number; soldDropped: number; batchDataCostUsd: number }>,
    // Wave 93 (lane 93B) — what each pooled vendor lane did this cycle: requests issued vs the
    // per-territory requests they replaced, the charge, and the per-territory split's total.
    pooled_pulls: [] as PooledLaneLedger[],
  }

  try {
    // STEP 1.5 + 2 — SHARED PRE-SCRAPE TERRITORY RESOLVER (canonical): before
    // ANY scrape, resolve the active tenants (live subscription) and their
    // territories (set up in settings at onboarding). Only those areas are ever
    // scraped. No active tenants / no territories → honest no-op with the
    // stated reason — the platform never scrapes fixed/global geography.
    // Wave 92 (lane 92B): THE ONE pull gate (resolveActivePullGate) — the same resolution, plus a
    // per-pull check and a tally the cron log carries.
    const pullGate = await resolveActivePullGate(supabase)
    const territoryResolution = pullGate.resolution
    if (territoryResolution.noOp) {
      const reason = territoryResolution.reason === "no_active_subscribers"
        ? "No active-subscription brokerages — nothing to scrape"
        : "No active territories configured for active-subscription brokerages"
      console.log(`[Lead Scraping Cron] ${reason} (${territoryResolution.reason})`)
      results.skipped_runs.no_op = 1
      await recordCronSuccessAction({
        context_id: contextId,
        records_processed: 0,
        output_count: 0,
        metadata: { no_op_reason: territoryResolution.reason, skipped_runs: results.skipped_runs },
      })
      return NextResponse.json({ message: reason, no_op_reason: territoryResolution.reason, results })
    }
    const markets = territoryResolution.territories.filter((m) =>
      pullGate.check({ brokerageId: m.brokerage_id, city: m.city, state: m.state, zip: m.zip_codes?.[0] ?? null }, { requireArea: true }).allowed)
    results.territory_gate = pullGate.tally

    // ── ONE PULL PER VENDOR PER CYCLE (wave 93, lane 93B) ─────────────────────
    // Owner, verbatim (2026-10-01): "can't you pull all of the active territories to add to the
    // criteria and pull all homeowners in the platform to make it one pull to keep the cost down?"
    // Every gate-admitted territory whose budget is not spent is merged into ONE criteria set per
    // vendor lane, pulled once in limit-sized chunks, fanned back by territory containment, and the
    // charge split by records received (lib/lead-pipeline/pooled-pull.ts). The per-territory loop
    // below READS each territory's share — it no longer calls BatchData, the RentCast inactive
    // sweep or the FSBO-site actor itself.
    const pooled = await runPooledVendorPhase(supabase, markets)
    results.pooled_pulls = pooled.ledgers
    results.errors.push(...pooled.errors)
    // The POOLED SAVE already wrote every territory's share — counted here ONCE, for every territory
    // (reached by the loop or not); the loop's own counters below exclude what was pre-persisted.
    for (const p of pooled.persisted.values()) {
      results.total_leads_found += p.found
      results.total_leads_created += p.inserted
    }

    // Brokerage keyword rows (lane 83A). Each territory reads ONLY its own brokerage's rows, ON TOP of
    // the code defaults (scrape-keywords.ts::resolveSourceKeywords) — so a platform with zero rows
    // (measured live 2026-09-26: 0) still runs every keyword lane with a correct, intent-specific set.
    // A refused read is reported, never read as "no keywords" silently; the defaults still run.
    const { data: keywordRows, error: keywordReadError } = await supabase
      .from("lead_scraping_keywords")
      .select("brokerage_id, keyword, keyword_type, sources, weight, is_active")
      .eq("is_active", true)
    if (keywordReadError) results.errors.push(`lead_scraping_keywords read refused (code defaults still run): ${keywordReadError.message}`)
    const keywords = (keywordRows ?? []) as ScrapeKeywordRow[]

    // ── SMART SEARCH ACCOUNT-WIDE CAP (wave 66 fix) ───────────────────────────
    // BatchData caps Property Subscription at 5 PER ACCOUNT, not per market — the
    // wave-65B reconcile checked only the current market's own rows, so two
    // priority-1 markets could each "successfully" create a subscription and the
    // 6th call across the account would simply refuse. `markets` above is already
    // ordered by `priority DESC` (lib/lead-pipeline/scrape-territories.ts), so
    // walking it in order and decrementing one shared counter is what turns that
    // ordering into an actual admission PLAN: the highest-priority territories'
    // wants are tried first, everything the cap has no room for is recorded
    // `deferred`. `smartSearchAccountLiveCount` starts from BatchData's own live
    // count (never our local table alone — a subscription cancelled by a human on
    // BatchData's dashboard would otherwise silently look like a free slot) and is
    // reconciled up by one for every `create` this run actually admits.
    let smartSearchAccountLiveCount = 0
    let smartSearchAccountCountKnown = false
    try {
      const liveList = await listSmartSearchSubscriptions()
      if (liveList.ok) {
        smartSearchAccountLiveCount = liveList.subscriptionIds.length
        smartSearchAccountCountKnown = true
      } else {
        results.errors.push(`Smart Search account list read failed (proceeding conservatively, cap treated as already full): ${liveList.error}`)
        smartSearchAccountLiveCount = BATCHDATA_SMART_SEARCH_SUBSCRIPTION_ACCOUNT_CAP
      }
    } catch (e) {
      results.errors.push(`Smart Search account list read threw (proceeding conservatively): ${e}`)
      smartSearchAccountLiveCount = BATCHDATA_SMART_SEARCH_SUBSCRIPTION_ACCOUNT_CAP
    }

    // Wave 70 — site-visitor-intent lane runs ONCE per BROKERAGE, not once per market row.
    // Website traffic is a brokerage-wide signal (one site, one set of website_visitors rows);
    // a brokerage with several territories would otherwise re-source the exact same unidentified
    // sessions once per territory, producing duplicate raw records the identity-key dedup would
    // then have to absorb for no reason. `markets` is priority-ordered
    // (lib/lead-pipeline/scrape-territories.ts), so the first market row this loop sees for a
    // brokerage is its highest-priority territory — the natural "run it once, on the best row" spot.
    const siteVisitorBrokeragesRun = new Set<string>()

    // Lane 71C — email-engagement-intent lane runs ONCE per BROKERAGE, same reasoning as
    // siteVisitorBrokeragesRun immediately above: email_tracking is a brokerage-wide signal
    // (one set of outbound sends, one engagement stream), not a per-territory one.
    const emailEngagementBrokeragesRun = new Set<string>()

    // Lane 74D — rental-to-buyer-graduation lane runs ONCE per BROKERAGE, same reasoning as
    // emailEngagementBrokeragesRun immediately above: `contacts` is a brokerage-wide table, not a
    // per-territory one — a renter contact does not belong to any one market row.
    const rentalGraduationBrokeragesRun = new Set<string>()

    // The tenants' approved acquisition plans — read ONCE per cycle for the per-territory paid-call gate (STEP 4 below);
    // a refused read is `null`, which paidPullApproval refuses (fail closed).
    const { data: planRows, error: planErr } = await supabase.from("acquisition_plans").select("id, brokerage_id, status, valid_until, lines").eq("status", "approved")
    if (planErr) results.errors.push(`acquisition_plans read refused — every per-territory paid source is refused this cycle: ${planErr.message}`)
    const approvedAcquisitionPlans: StoredPlanRow[] | null = planErr ? null : ((planRows ?? []) as StoredPlanRow[])
    // Wave 151 (lane 151C): the platform's own connection facts per acquisition vendor, ONCE per cycle — a presence check
    // by env NAME (never a value) + the route table's activation state; the territory's budget is attached per market below.
    const cycleNow = new Date()
    const platformDoors = new Map<string, PlatformProviderDoor>()
    for (const vendor of PLATFORM_ACQUISITION_VENDORS) platformDoors.set(vendor, await platformProviderDoorFacts(vendor))

    for (const market of markets) {
      results.markets_processed++
      console.log(`[Lead Scraping Cron] Processing market: ${market.name} (${market.city}, ${market.state})`)

      // STEP 4 — Resolve the set of enabled sources for this territory. Expanded
      // through GATE_TOKEN so the gate matches whether the DB stored short names
      // ("facebook"), canonical keys ("facebook_group"), or aliases ("zillow").
      // THE SOURCE DOOR — IF / THEN (wave 151, lane 151C; owner: "if a provider is hooked up from platform, the provider
      // will pull in raw leads from scrapers and/or a list provider and you set it up way too strict which could possibly
      // block providers completely"). The wave-150 gate (lane 150Z; OWNER-SQL §L L6.7) refused EVERY per-territory paid
      // source without an approved plan line — a configured, licensed platform provider included. Each configured token
      // now asks THE ONE door (lib/lead-pipeline/source-discovery-planner.ts resolveSourceDoor) in the owner's order:
      // approved plan line → platform-connected provider (credential present BY NAME, licensed, within the territory's
      // monthly budget) → tenant-owned connection (none is connectable today — the door says so) → keyless public source →
      // a REAL provider-unavailable result, named per token in results.errors (never silently dropped). First-party lanes
      // spend nothing. The three record-priced pooled lanes are gated (door + dollar backpressure) inside pooled-pull.ts;
      // an ALIAS of one that runs its own per-territory pull (batchdata_incremental) asks its lane's door here. A
      // pass-through token no vendor contract names (recruiting_intent) is counted `unresolved_vendor` and runs as before.
      const configuredSources: readonly string[] = market.enabled_sources ?? [...DEFAULT_MARKET_SOURCES]
      const closedTokens: string[] = []
      const doorTrail: string[] = []
      for (const token of configuredSources) {
        const key = resolveSourceKey(token)
        if (POOLED_PAID_LANES.has(token) || (POOLED_PAID_LANES.has(key) && !PER_TERRITORY_ALIASES_OF_POOLED_LANES.has(token))) continue
        const keysForToken = key in SOURCE_MAP ? [key] : sourceKeysForGateToken(token)
        if (keysForToken.length === 0) { results.source_doors.unresolved_vendor++; continue }
        const verdicts = keysForToken.map((k) => resolveSourceDoor({
          source: k, brokerageId: market.brokerage_id ?? null, plans: approvedAcquisitionPlans,
          platform: withTerritoryBudget(platformDoors.get((SOURCE_VENDOR as Record<string, string>)[k] ?? "") ?? null, market),
          tenant: null, now: cycleNow,
        }))
        const verdict = verdicts.find((v) => v.allowed) ?? verdicts[0]
        results.source_doors[verdict.door]++
        if (!verdict.allowed) { closedTokens.push(token); doorTrail.push(`${token}: ${verdict.reason}`) }
      }
      if (closedTokens.length > 0) {
        results.errors.push(`${market.name}: source(s) not run — ${doorTrail.join(" · ")} (approve a plan line in Settings → Territories → Acquisition plan, or connect the provider at the platform)`)
      }
      const enabledSources = expandEnabledSources(configuredSources.filter((v) => !closedTokens.includes(v)))

      // ── FREE RUNGS FIRST (wave 82 lane A) ───────────────────────────────────
      // Owner verbatim (wave 82): "osint is supposed to be a free provider for intent behavior
      // acquisition". The three $0 first-party intent lanes (site visitor, email engagement,
      // rental graduation) used to sit AFTER every paid lane and BEHIND the territory budget
      // gate — so a territory whose paid budget was spent (or a run that hit maxDuration in a
      // slow paid scraper) never read its own free behaviour signals at all. They now run
      // BEFORE the budget gate and before any paid rung: a spent budget stops the SPEND, never
      // the free lanes. Each still runs once per brokerage (the *BrokeragesRun sets above).
      // ── SITE VISITOR INTENT — wave 70 behavioral lane, $0 marginal cost ─────
      // Own first-party website/portal traffic (website_visitors, written by the pixel/dwell
      // beacons). WAVE 156 (lane 156F): an unidentified session is ANONYMOUS PAGE INTEREST,
      // never a person — `records` is always empty (no Raw Lead for a browser cookie; see the
      // sourcer's header and docs/operations/WAVE156-VISITOR-IDENTITY-DECISION.md) and the
      // aggregate (sessions / listing-page / return / campaign-referred counts) is logged.
      // Runs ONCE per brokerage (siteVisitorBrokeragesRun above); the insert below stays so the
      // family call shape is unchanged, and it writes nothing.
      if (enabledSources.has("site_visitor_intent") && market.brokerage_id && !siteVisitorBrokeragesRun.has(market.brokerage_id)) {
        siteVisitorBrokeragesRun.add(market.brokerage_id)
        try {
          const { records, rowsExamined, aggregate, topicIdeas } = await sourceSiteVisitorIntent(supabase, market.brokerage_id)
          // WAVE 157 (lane 157I): anonymous interest feeds TOPIC intelligence through THE one intake — identity-free ideas
          // (a page KIND and a session count, privacy floor applied in the sourcer), never a person or a Raw Lead. A
          // refused intake is reported here and changes nothing else this tick does.
          if (topicIdeas.length > 0) {
            const { intakeTopicIdeas } = await import("@/lib/content-intel/topic-intake")
            const topicIntake = await intakeTopicIdeas(supabase, { brokerageId: market.brokerage_id, ideas: topicIdeas })
            if (!topicIntake.ok || topicIntake.refused) results.errors.push(`Site interest topics for brokerage ${market.brokerage_id}: ${topicIntake.refused ?? "intake refused"}`)
          }
          const { inserted: siteVisitorInserted } = await insertRawBatch({
            records, marketId: market.id,
            marketGeo: { city: market.city, state: market.state, zip_codes: market.zip_codes },
            executionId: null,
            source: "site_visitor_intent", sourceFamily: "site_behavior", sourceChannel: "site_visitor_intent",
            brokerageId: market.brokerage_id,
            // Always 0 — first-party data, no vendor call. Passed explicitly (never omitted) so
            // the kernel writer's cost_per_record stays null-not-fabricated per its own contract
            // rather than silently inheriting a stale estimate.
            batchCostUsd: 0,
          })
          results.total_leads_created += siteVisitorInserted
          if (rowsExamined > 0) {
            console.log(`[Lead Scraping Cron] Site visitor intent ${market.brokerage_id.slice(0, 8)}…: examined=${rowsExamined} anonymous sessions=${aggregate.sessions} listing=${aggregate.listingPageSessions} return=${aggregate.returnSessions} inserted=${siteVisitorInserted}`)
          }
        } catch (err) {
          results.errors.push(`Site visitor intent error for brokerage ${market.brokerage_id}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      // ── EMAIL ENGAGEMENT INTENT — lane 71C behavioral lane, $0 marginal cost ─
      // Own first-party outbound-email engagement (email_tracking, already written by the
      // SendGrid events webhook) — a contact who repeatedly opens/clicks the brokerage's own
      // mail is a renewed-intent signal this repo already collected and never read for
      // acquisition. Runs ONCE per brokerage (see emailEngagementBrokeragesRun above this
      // loop), same shape as site_visitor_intent immediately above: brokerage_id passed
      // EXPLICITLY (never platform pool — this is the tenant's own send history), so it lands
      // as source_origin='brokerage' immediately.
      if (enabledSources.has("email_engagement_intent") && market.brokerage_id && !emailEngagementBrokeragesRun.has(market.brokerage_id)) {
        emailEngagementBrokeragesRun.add(market.brokerage_id)
        try {
          // WAVE 72A (owner: "contacts coming in from the tenants website or email
          // come in as contacts not raw leads."): `records` is now ALWAYS empty —
          // every email_tracking row is already a CONTACT (see the sourcer's header)
          // — so this never mints a raw lead. `contactsNotified` counts the manager
          // signals (campaign_orchestrator → ai_isa) sent directly onto those
          // contacts instead. `insertRawBatch` still no-ops safely on the empty array.
          const { records, rowsExamined, contactsNotified } = await sourceEmailEngagementIntent(supabase, market.brokerage_id)
          const { inserted: emailEngagementInserted } = await insertRawBatch({
            records, marketId: market.id,
            marketGeo: { city: market.city, state: market.state, zip_codes: market.zip_codes },
            executionId: null,
            source: "email_engagement_intent", sourceFamily: "email_behavior", sourceChannel: "email_engagement_intent",
            brokerageId: market.brokerage_id,
            // Always 0 — first-party data, no vendor call. Passed explicitly (never omitted) so
            // the kernel writer's cost_per_record stays null-not-fabricated per its own contract
            // rather than silently inheriting a stale estimate.
            batchCostUsd: 0,
          })
          results.total_leads_created += emailEngagementInserted
          if (rowsExamined > 0) {
            console.log(`[Lead Scraping Cron] Email engagement intent ${market.brokerage_id.slice(0, 8)}…: examined=${rowsExamined} inserted=${emailEngagementInserted} contactsNotified=${contactsNotified}`)
          }
        } catch (err) {
          results.errors.push(`Email engagement intent error for brokerage ${market.brokerage_id}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      // ── RENTAL-TO-BUYER GRADUATION (tenant side) — lane 74D, $0 marginal cost ─
      // A renter already in this brokerage's own `contacts` whose tenure crosses the
      // graduation bar (lib/lead-pipeline/rental-graduation-sourcer.ts). NEVER a raw lead —
      // the person is already a contact — a manager signal (shopping_agent, who owns the buyer
      // journey → ai_isa) carries the buy-vs-renew moment instead. Runs ONCE per brokerage (see
      // rentalGraduationBrokeragesRun above this loop), same shape as email_engagement_intent
      // immediately above.
      if (enabledSources.has("rental_to_buyer_graduation") && market.brokerage_id && !rentalGraduationBrokeragesRun.has(market.brokerage_id)) {
        rentalGraduationBrokeragesRun.add(market.brokerage_id)
        try {
          const { rowsExamined, contactsNotified } = await sourceRentalToBuyerGraduation(supabase, market.brokerage_id)
          if (rowsExamined > 0) {
            console.log(`[Lead Scraping Cron] Rental-to-buyer graduation ${market.brokerage_id.slice(0, 8)}…: examined=${rowsExamined} notified=${contactsNotified}`)
          }
        } catch (err) {
          results.errors.push(`Rental-to-buyer graduation error for brokerage ${market.brokerage_id}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      // STEP 3 — Budget gate: skip this territory if monthly budget is exhausted.
      if ((market.spend_this_month ?? 0) >= (market.monthly_budget_usd ?? 100)) {
        const reason = `Skipped ${market.name}: monthly budget reached ($${market.spend_this_month ?? 0} / $${market.monthly_budget_usd ?? 100})`
        console.warn(`[Lead Scraping Cron] ${reason}`)
        results.errors.push(reason)
        results.skipped_runs.budget_exhausted++
        continue
      }


      // Track spend accumulated across all sources in this territory run.
      let territorySpendUsd = 0

      // ============================================
      // 1. SCRAPE PROPERTY SEARCH SITES (ZenRows - find buyers)
      // ============================================
      // STEP 4 gate
      if (enabledSources.has("zillow_behavior") && market.lead_scraping_property_params?.length > 0) {
        const propertyParams = market.lead_scraping_property_params[0]
        if (propertyParams.is_active) {
          // STEP 5 — open scraper_executions record
          const { data: execRecord, error: execOpenErr } = await supabase
            .from("scraper_executions")
            .insert({
              brokerage_id: market.brokerage_id,
              scraper_type: "zillow_behavior",
              status: "running",
              started_at: new Date().toISOString(),
            })
            .select("id")
            .single()
          // A refused open is REPORTED, not carried as a null id into every close (lane 88F).
          if (execOpenErr) results.errors.push(`scraper_executions open refused for ${market.name}: ${execOpenErr.message}`)

          const job = await openScrapingJob(supabase, {
            brokerage_id: market.brokerage_id ?? null,
            job_type: "property_search",
            market_id: market.id,
            source: "zenrows_property",
          })

          let sourceItemsFound = 0
          let sourceLeadsCreated = 0
          let sourceErr: Error | null = null
          let sourceCostUsd = 0

          try {
            await updateScrapingJobRow(supabase, job.job?.id, {
              status: "running",
              started_at: new Date().toISOString(),
            })

            // ZenRows is for BOTH buyer-intent profile pages (saved-search / property-alert) AND
            // seller-intent pages (FSBO posts, motivated-seller forums) on forums / social /
            // personal sites — NOT MLS listings (RentCast is the canonical MLS source for listing
            // data). Zillow / Realtor / Redfin do not expose either as scrapable profile pages; the
            // default list below remains for back-compat but those sites should be replaced in
            // brokerage `propertyParams.target_sites` configs with intent-rich sources (Reddit
            // communities, BiggerPockets, Craigslist "wanted: home" + "FSBO" posts, agent blogs,
            // local-classifieds / neighborhood forums). The page-level ZenRows normalizer now
            // scores buyer + seller + investor + agent + generic intent so the same page can yield
            // a buyer record OR a seller record depending on which scored highest.
            // Wave 153 (lane 153G, row 55): every page fetch rides its REPLAY-SAFE SNAPSHOT CHECKPOINT
            // (lib/providers/scrape-checkpoint.ts) — robots.txt + contract terms before any paid request, this
            // territory's budget as the spend gate, the run's page-fetch budget, backoff on vendor failures, and a
            // content digest against the PROCESSED watermark: an unchanged page forwards ZERO records (no RawData, no
            // paid record booked — the request itself is booked once below), only records not committed inside the
            // rescan window reach the producer, and the watermark moves only after the producer accepted the batch.
            const { fetchCheckpointedSnapshot } = await import("@/lib/providers/scrape-checkpoint")
            const territorySpendGate = (estimateUsd: number) => {
              const cap = market.monthly_budget_usd ?? 100
              const spent = (market.spend_this_month ?? 0) + territorySpendUsd + sourceCostUsd
              return spent + estimateUsd <= cap
                ? { allowed: true, reason: `within ${market.name}'s monthly budget ($${spent.toFixed(2)} + $${estimateUsd} of $${cap})` }
                : { allowed: false, reason: `${market.name}'s monthly budget would be exceeded ($${spent.toFixed(2)} + $${estimateUsd} of $${cap})` }
            }
            for (const site of propertyParams.target_sites || ["zillow", "realtor", "redfin"]) {
              // Wave 153 (lane 153N — owner ruling B3): the page transport serves ONLY FSBO listings and real-estate-need
              // chatter. buildPropertySearchUrl filters zillow / realtor / redfin to BY-OWNER listings; any other portal
              // search (trulia, the generic default) is general MLS inventory — a fact RentCast / IDX supply — so it is
              // refused by name before any request (lib/providers/scrape-checkpoint.ts scrapePurposeProblem).
              if (!FSBO_FILTERED_PORTAL_SEARCH.has(site)) {
                const { scrapePurposeProblem } = await import("@/lib/providers/scrape-checkpoint")
                results.errors.push(`Property search ${site} for ${market.name}: ${scrapePurposeProblem("property_listing_search")}`)
                continue
              }
              const searchUrl = buildPropertySearchUrl(site, market, propertyParams)
              // Lane 82B — the portal hosts go through the ONE provider picker (Zyte first on
              // zillow/realtor/homes/redfin per the 2026 benchmarks, ZenRows fallback) instead of a
              // hard-wired ZenRows call, and each site's spend books under its OWN source.
              const snap = await fetchCheckpointedSnapshot(
                { url: searchUrl, scope: { brokerageId: market.brokerage_id ?? null, marketId: market.id, purpose: "fsbo_listing", lane: `${site}_fsbo_search` }, jsRender: true, premiumProxy: true, maxPages: 1 },
                { ledgerClient: supabase, spendGate: territorySpendGate, tickBudget: pageFetchBudget },
              )
              sourceCostUsd += snap.costUsd
              await bookSourceSpend({
                source: site, cost: snap.costUsd, brokerageId: market.brokerage_id,
                marketId: market.id, providerOverride: snap.provider,
              })
              if (snap.status !== "fetched_changed") {
                // unchanged / not_modified / skipped_interval are the checkpoint WORKING; a hold or a failure is said.
                if (!["unchanged", "not_modified", "skipped_interval"].includes(snap.status)) results.errors.push(`Property search ${site} for ${market.name}: ${snap.status} — ${snap.reason}`)
                continue
              }

              for (const pageHtml of snap.html) {
                // Same page yields BOTH online behaviors: FSBO sellers
                // (parsePropertySearchResults) AND saved-search/favorited buyers
                // (parseBuyerSavedSearches). Both are filtered by the viability gate.
                const sellerRecords = parsePropertySearchResults(pageHtml, site, market)
                const buyerRecords = parseBuyerSavedSearches(pageHtml, site, market)
                // Expired listings are sourced from BatchData (the 'expired' motivation trigger),
                // not scraped from portal HTML — see the BatchData block below.
                const parsedRecords = [...sellerRecords, ...buyerRecords]
                sourceItemsFound += parsedRecords.length
                // Only records NOT committed inside the checkpoint's rescan window reach the producer.
                const fresh = snap.selectNew(parsedRecords)
                const siteRecords = fresh.records

                // Rich page-level normalization (buyer + seller + investor intent, FSBO marker,
                // property-alert profile, page meta). Computed ONCE per page and attached to every
                // record produced from it so downstream lead-gate + AI-ISA scripts see the same
                // intent signal whether the record came from the FSBO parser or the buyer-search
                // parser. The per-record parsers still set the canonical intentType; this adds
                // structured persona + matched phrases without overriding.
                const { normalizeZenRowsHtml } = await import("@/lib/external/zenrows-normalizer")
                const zen = normalizeZenRowsHtml(pageHtml)
                for (const r of siteRecords) {
                  if (!r.intent) {
                    r.intent = {
                      winner:            zen.intent.winner,
                      persona:           zen.intent.persona,
                      scores:            { buyer: zen.intent.buyer, seller: zen.intent.seller, investor: zen.intent.investor, agent: zen.intent.agent, generic: zen.intent.generic },
                      matched:           zen.intent.matched,
                      buyerAlertProfile: zen.intent.buyerAlertProfile,
                      propertyAddresses: zen.addresses,
                      prices:            zen.prices,
                    }
                  }
                  // Preserve the full structured normalization in rawPayload for audit + AI-ISA.
                  ;(r.rawPayload as any).zenrowsNormalized = zen
                }

                // Write raw records only — enrichment and promotion happen in pipeline-processor.
                // Routed through the kernel's canonical batch writer (lib/kernel/scraping.ts
                // ingestRawSourceBatch) — see insertRawBatch below.
                const { inserted: siteInserted } = await insertRawBatch({
                  records:     siteRecords,
                  marketId:    market.id,
                  marketGeo: { city: market.city, state: market.state, zip_codes: market.zip_codes },
                  executionId: execRecord?.id ?? null,
                  source:       "zillow_behavior",
                  sourceFamily: "property_search",
                  sourceChannel: site,
                  // The fetch's cost (snap.costUsd, metered above into sourceCostUsd) is spread across the
                  // NEW records only (raw_scraped_leads.cost_per_record); a page with no new record books
                  // no paid record (null — the request was booked once above, as a request).
                  batchCostUsd: siteRecords.length > 0 && snap.html.length === 1 ? snap.costUsd : null,
                })
                sourceLeadsCreated += siteInserted
                results.total_leads_created += siteInserted
                results.total_leads_found += siteRecords.length
                // The producer accepted the batch → the PROCESSED watermark moves and these records are remembered.
                const committed = await snap.commit({ ok: true, forwarded: siteRecords })
                if (!committed.persisted) results.errors.push(`Property search ${site} for ${market.name}: checkpoint not saved (${committed.error}) — the next tick re-reads; a replay is one observation`)
              }
            }

            await updateScrapingJobRow(supabase, job.job?.id, {
              status: "completed",
              leads_found: sourceItemsFound,
              leads_created: sourceLeadsCreated,
              completed_at: new Date().toISOString(),
            })
          } catch (error) {
            sourceErr = error as Error
            await updateScrapingJobRow(supabase, job.job?.id, {
              status: "failed",
              error_message: String(error),
              completed_at: new Date().toISOString(),
            })
            results.errors.push(`Property search error for ${market.name}: ${error}`)
          }

          // STEP 5 — close scraper_executions record
          await sentinelWrite(supabase, supabase.from("scraper_executions").update({
            status: sourceErr ? "failed" : "completed",
            completed_at: new Date().toISOString(),
            total_items_found: sourceItemsFound,
            leads_created: sourceLeadsCreated,
            api_cost: sourceCostUsd,
            duplicates_skipped: takeDuplicatesSkipped(execRecord?.id),
            error_message: sourceErr?.message ?? null,
          }).eq("id", execRecord?.id), { table: "scraper_executions", flow: "scrape_execution_close", brokerageId: market.brokerage_id ?? null, reason: "execution bookkeeping; the source outcome is already in results and scraper-health" })

          // Data Steward owns scraping health: a sustained source outage escalates to the broker.
          if (sourceErr) {
            await escalateScraperFailureIfNeeded(supabase, { scraperType: "zillow_behavior", errorMessage: sourceErr.message })
          }

          // Platform ledger: booked PER SITE inside the loop above (bookSourceSpend) — one row per
          // source with the provider that actually served it, never one lump "zenrows" row.
          territorySpendUsd += sourceCostUsd
        }
      }

      // ============================================
      // 2. SCRAPE MOTIVATED SELLERS (BatchData)
      // ============================================
      // STEP 4 gate
      // Lane 88G — a market with NO motivated-params row runs on the default triggers
      // (batchDataTriggersFor(undefined) → the high-intent trio), exactly as the admin panel already
      // TOLD the operator ("the buyer and motivated-seller lanes run on defaults"). The block used to
      // require a row — and the panel's insert named five columns the live table does not have
      // (PGRST204, measured 2026-09-28: 0 rows), so no row could ever exist and the default-ON
      // batchdata_motivated source never ran. A row with is_active=false still turns it off.
      if (enabledSources.has("batchdata_motivated") || enabledSources.has("expired_listing")) {
        const motivatedParams: { is_active?: boolean | null; signal_types?: string[] | null; lookback_days?: number | null } =
          market.lead_scraping_motivated_params?.[0] ?? { is_active: true, signal_types: [] }
        // Lane 89E — the market's lookback_days (lane 88G's admin door writes it) becomes a DATE
        // WINDOW on each single-trigger pull (dateWindowCriteria): recorder filings newer than the
        // window, auctions from today forward, tax default by year. No row / no lookback = the
        // window-less pull of wave 88, unchanged.
        const pullWindow = { lookbackDays: motivatedParams.lookback_days ?? null }
        if (motivatedParams.is_active !== false) {
          // STEP 5 — open scraper_executions record
          const { data: execRecord, error: execOpenErr } = await supabase
            .from("scraper_executions")
            .insert({
              brokerage_id: market.brokerage_id,
              scraper_type: "batchdata_motivated",
              status: "running",
              started_at: new Date().toISOString(),
            })
            .select("id")
            .single()
          // A refused open is REPORTED, not carried as a null id into every close (lane 88F).
          if (execOpenErr) results.errors.push(`scraper_executions open refused for ${market.name}: ${execOpenErr.message}`)

          const job = await openScrapingJob(supabase, {
            brokerage_id: market.brokerage_id ?? null,
            job_type: "motivated_sellers",
            market_id: market.id,
            source: "batchdata",
          })

          let sourceItemsFound = 0
          let leadsCreated = 0
          let sourceErr: Error | null = null
          let motivatedCostUsd = 0
          let expiredCostUsd = 0
          let persistedCostUsd = 0

          try {
            await updateScrapingJobRow(supabase, job.job?.id, {
              status: "running",
              started_at: new Date().toISOString(),
            })

            // STEP 7 — geography comes entirely from market record, never hardcoded.
            // Motivated-seller scrapes (probate, foreclosure, pre_foreclosure, tax_lien, vacant,
            // tired_landlord, high_equity, absentee) come from BatchData FIRST — the market's CONFIGURED
            // signal types map to real BatchData quickLists, pulled TRIGGER-BY-TRIGGER (BatchData labels
            // every record in a search with the first trigger, so each must be its own call). Types
            // BatchData can't serve (divorce/bankruptcy/eviction) fall to OSINT. Expired is its own call.
            // Wave 93 (lane 93B): those pulls ran ONCE for every territory in the pooled phase; this
            // territory reads the records its geography CONTAINS and its share of the charge.
            // Lane 82B — the cost-carrying pull: each trigger's records × the per-record search
            // price, booked per SOURCE below (batchdata_motivated vs expired_listing) and spread
            // across the batch as raw_scraped_leads.cost_per_record — both were missing (null / no
            // ledger row), so a BatchData lead's cost-per-lead read $0 and the wallet reconcile's
            // estimate for 'batchdata' never included the platform's biggest scrape.
            const motivatedShare = enabledSources.has("batchdata_motivated") ? pooled.motivated.get(market.id) : undefined
            const motivatedPulls = [{ records: motivatedShare?.records ?? [], cost: motivatedShare?.costUsd ?? 0, staleDropped: motivatedShare?.staleDropped ?? 0 }]
            // Lane 90B — the expired pull carries the same window: BatchData publishes no request-side
            // filter on a listing's STATUS date, so the wrapper gates the rows client-side on
            // listing.statusUpdatedAt (withinListingStatusWindow) after the pull.
            //
            // Wave 92 (lane 92B) — THE RENTCAST INACTIVE PREFILTER (lib/lead-pipeline/expired-listing-
            // prefilter.ts; lane 91B §4.3's recommendation, wired): RentCast's Inactive listings carry
            // the removal DATE BatchData cannot filter on, so the fresh removals are found first (one
            // RentCast request, ≤500 rows) and BatchData is asked ONLY for those owners — or not at
            // all when nothing left the market inside the window. When RentCast cannot answer, the
            // BatchData area pull above runs exactly as before (a dark RentCast never darkens the lane).
            let expiredPull: { records: BatchDataRecord[]; cost: number; staleDropped?: number } = { records: [], cost: 0 }
            if (enabledSources.has("expired_listing")) {
              // Wave 93 (lane 93B): the prefilter ran ONCE per identical area in the pooled phase; a
              // territory whose RentCast sweep could not answer was pooled into ONE BatchData expired pull.
              const ex = pooled.expired.get(market.id)
              const pre = ex?.prefilter ?? null
              if (ex) expiredPull = { records: ex.records, cost: ex.costUsd, staleDropped: ex.staleDropped }
              if (pre && pre.mode === "prefiltered") {
                if (pre.freshRemovals === 0) results.skipped_runs.expired_batchdata_pull++
                results.expired_prefilter.push({ market: market.name, mode: pre.mode, removalsSeen: pre.removalsSeen, freshRemovals: pre.freshRemovals, lookupsMatched: pre.lookupsMatched, soldDropped: pre.soldDropped, batchDataCostUsd: ex?.costUsd ?? 0 })
                console.log(`[Lead Scraping Cron] Expired prefilter ${market.name}: ${pre.reason}`)
              } else if (pre) {
                results.expired_prefilter.push({ market: market.name, mode: pre.mode, removalsSeen: 0, freshRemovals: 0, lookupsMatched: 0, soldDropped: 0, batchDataCostUsd: 0 })
              }
            }
            motivatedCostUsd = motivatedPulls.reduce((sum, r) => sum + (r.cost ?? 0), 0)
            expiredCostUsd = expiredPull.cost ?? 0
            const rawSellers = [...motivatedPulls.flatMap((r) => r.records), ...expiredPull.records]
            // Lane 90B — rows the listing-status window dropped AFTER the pull (still billed — the
            // count that moved is published, never hidden inside `sourceItemsFound`).
            const staleDropped = [...motivatedPulls, expiredPull].reduce((sum, r) => sum + (r.staleDropped ?? 0), 0)
            if (staleDropped > 0) console.log(`[Lead Scraping Cron] BatchData ${market.name}: ${staleDropped} expired/canceled/failed rows older than the ${pullWindow.lookbackDays}-day window dropped after the pull (billed, not ingested)`)
            // Normalize to canonical shape and filter by viability gate
            const sellers = rawSellers
              .map((r) => normalizeBatchDataRecord(r as Record<string, unknown>, market))
              .filter(isViableRecord)
            sourceItemsFound = rawSellers.length
            // Wave 93 (93B2): the pooled save persisted this territory's BatchData share before the
            // loop — reported on the execution row (results already counted it, once).
            const prePersisted = pooled.persisted.get(market.id)?.byLane ?? {}
            const preFound = (prePersisted.batchdata_motivated?.found ?? 0) + (prePersisted.expired_listing?.found ?? 0)
            const preInserted = (prePersisted.batchdata_motivated?.inserted ?? 0) + (prePersisted.expired_listing?.inserted ?? 0)
            persistedCostUsd = (prePersisted.batchdata_motivated?.costUsd ?? 0) + (prePersisted.expired_listing?.costUsd ?? 0)

            // All BatchData records were pulled by an EXPLICIT configured trigger (expired or a
            // mapped motivated-seller type), so they're all wanted — the signal_types filter is
            // obsolete for them (and alias-safe, since we pulled canonical triggers).
            const sellersToInsert = sellers.filter((seller) => {
              const isBatchData = seller.source === "expired_listing" || seller.source === "batchdata_motivated"
              const matchesType = isBatchData || motivatedParams.signal_types?.some((type: string) =>
                seller.intentSignals?.includes(type),
              )
              return matchesType || !motivatedParams.signal_types?.length
            })

            // Write raw records only — enrichment and promotion run in pipeline-processor.
            // Routed through the kernel's canonical batch writer (insertRawBatch).
            const { inserted: batchInserted } = await insertRawBatch({
              records:     sellersToInsert,
              marketId:    market.id,
              marketGeo: { city: market.city, state: market.state, zip_codes: market.zip_codes },
              executionId: execRecord?.id ?? null,
              source:       "batchdata_motivated",
              sourceFamily: "motivated_seller",
              sourceChannel: "batchdata",
              // Lane 82B — the pulls' own cost (records × BATCHDATA_PROPERTY_SEARCH_RECORD_COST_USD),
              // spread per record by the kernel writer. The wallet reconcile at the end of the tick
              // still compares the ledger total against BatchData's own consumption report.
              batchCostUsd: motivatedCostUsd + expiredCostUsd,
              })
            leadsCreated = batchInserted

            results.total_leads_found += sourceItemsFound
            results.total_leads_created += leadsCreated
            sourceItemsFound += preFound
            leadsCreated += preInserted

            await updateScrapingJobRow(supabase, job.job?.id, {
              status: "completed",
              leads_found: sourceItemsFound,
              leads_created: leadsCreated,
              completed_at: new Date().toISOString(),
            })
          } catch (error) {
            sourceErr = error as Error
            await updateScrapingJobRow(supabase, job.job?.id, {
              status: "failed",
              error_message: String(error),
              completed_at: new Date().toISOString(),
            })
            results.errors.push(`BatchData error for ${market.name}: ${error}`)
          }

          // STEP 5 — close scraper_executions record
          await sentinelWrite(supabase, supabase.from("scraper_executions").update({
            status: sourceErr ? "failed" : "completed",
            completed_at: new Date().toISOString(),
            total_items_found: sourceItemsFound,
            leads_created: leadsCreated,
            api_cost: motivatedCostUsd + expiredCostUsd + persistedCostUsd,
            duplicates_skipped: takeDuplicatesSkipped(execRecord?.id),
            error_message: sourceErr?.message ?? null,
          }).eq("id", execRecord?.id), { table: "scraper_executions", flow: "scrape_execution_close", brokerageId: market.brokerage_id ?? null, reason: "execution bookkeeping; the source outcome is already in results and scraper-health" })

          // Platform ledger, per source (lane 82B).
          await bookSourceSpend({ source: "batchdata_motivated", cost: motivatedCostUsd, brokerageId: market.brokerage_id, marketId: market.id })
          await bookSourceSpend({ source: "expired_listing", cost: expiredCostUsd, brokerageId: market.brokerage_id, marketId: market.id })
          territorySpendUsd += motivatedCostUsd + expiredCostUsd

          // Data Steward owns scraping health: a sustained source outage escalates to the broker.
          if (sourceErr) {
            await escalateScraperFailureIfNeeded(supabase, { scraperType: "batchdata_motivated", errorMessage: sourceErr.message })
          }

          // 2b. SMART SEARCH RECONCILE moved OUT of the per-market loop (wave 67 —
          // see the POOLED reconcile step right after this `for` loop closes). Pooling
          // by quicklist needs every active territory's want gathered FIRST so the
          // union query and the cap plan are computed once, not market-by-market.

          // ============================================
          // 2c. INCREMENTAL PROPERTY SEARCH (wave 66, task 2) — OPT-IN per market
          // ============================================
          // DISTINCT from the flat V1 pull above: cursor + Search Session so this
          // lane delivers ONLY NEW matches per (market, quicklist) lane and resumes
          // after a failed run instead of re-walking the whole result set. A market
          // must explicitly name `batchdata_incremental` in enabled_sources — this
          // never silently doubles the existing polled pull above for a market that
          // has not opted in.
          if (enabledSources.has("batchdata_incremental")) {
            try {
              const lanes = quickListSlugsFor(batchDataTriggersFor(motivatedParams.signal_types ?? null))
              for (const quicklist of lanes) {
                const r = await runIncrementalPropertySearchForMarket(supabase, market, { quicklist, lane: quicklist })
                results.total_leads_created += r.inserted
                results.errors.push(...r.errors)
              }
            } catch (e) {
              results.errors.push(`Incremental property search error for ${market.name}: ${e}`)
            }
          }
        }
      }

      // ============================================
      // 2d. ACTIVE-LISTING DISCOVERY (wave 66, task 3) — a market-wide listings feed
      // ============================================
      // Independent of the motivated-seller gate above — a territory may want
      // on-market inventory awareness without running seller-signal triggers.
      if (enabledSources.has("batchdata_active_listings")) {
        try {
          // Wave 93 (lane 93B): swept ONCE per identical area per cycle in the pooled phase.
          const r = pooled.discovery.get(market.id) ?? { observed: 0, transitions: 0, signalsWritten: 0, errors: [] as string[] }
          results.errors.push(...r.errors)
          if (r.transitions > 0 || r.signalsWritten > 0) {
            console.log(`[Lead Scraping Cron] Active-listing feed ${market.name}: observed=${r.observed} transitions=${r.transitions} signals=${r.signalsWritten}`)
          }
        } catch (e) {
          results.errors.push(`Active-listing discovery error for ${market.name}: ${e}`)
        }
      }

      // ============================================
      // 2d'. CASH BUYERS (lane 82B) — INVESTOR buyers on BatchData's 'cash-buyer' quickList
      // ============================================
      // Territory-centric (the market's own city/state), buyer-side, its OWN gate token. The owner
      // on each record is the investor (mailing address = where they live/operate); records keep
      // their batch cost and book per source like every other lane.
      if (enabledSources.has("batchdata_cash_buyer") && market.city && market.state) {
        try {
          // Lane 89B — every INVESTOR BUYER list (cash_buyer + fix_and_flip), one call per list so each
          // record is stamped with the list that pulled it (BatchData labels a search by its first
          // trigger); the same source, ledger line and toggle. Cost is the sum of the pulls.
          // Wave 93 (lane 93B): pulled ONCE for every territory (pooled phase, one pull per list per
          // state-chunk); each record still carries the list that pulled it (fetchMotivatedSellers
          // labels a search by its trigger → motivationType).
          const cashShare = pooled.cashBuyer.get(market.id)
          const investorCostUsd = cashShare?.costUsd ?? 0
          const buyers: NormalizedScrapedRecord[] = (cashShare?.records ?? [])
            .map((raw) => ({ list: String(raw.motivationType), rec: normalizeBatchDataRecord(raw as Record<string, unknown>, market) }))
            .map(({ list, rec }) => ({ ...rec, source: "batchdata_cash_buyer", intentType: "buyer" as const, behaviorType: "investor_cash_purchase", intentSignals: [list, "investor"] }))
            .filter(isViableRecord)
          const { inserted } = await insertRawBatch({
            records: buyers, marketId: market.id,
            marketGeo: { city: market.city, state: market.state, zip_codes: market.zip_codes },
            executionId: null,
            source: "batchdata_cash_buyer", sourceFamily: "investor_demand", sourceChannel: "batchdata_cash_buyer",
            batchCostUsd: investorCostUsd,
          })
          results.total_leads_created += inserted
          await bookSourceSpend({ source: "batchdata_cash_buyer", cost: investorCostUsd, brokerageId: market.brokerage_id, marketId: market.id })
          territorySpendUsd += investorCostUsd
        } catch (e) {
          results.errors.push(`Cash-buyer pull error for ${market.name}: ${e}`)
        }
      }

      // ============================================
      // 2e. BUY BOX MATCHING (wave 66, task 4) — investor demand per active listing
      // ============================================
      if (enabledSources.has("batchdata_buybox")) {
        try {
          const r = await runBuyBoxMatchingForMarket(supabase, market)
          results.total_leads_created += r.investorLeadsCreated
          results.errors.push(...r.errors)
        } catch (e) {
          results.errors.push(`Buy Box matching error for ${market.name}: ${e}`)
        }
      }

      // ============================================
      // 3. SCRAPE SOCIAL PLATFORMS (ZenRows + Keywords)
      // ============================================
      const socialSourcesEnabled =
        enabledSources.has("nextdoor") ||
        enabledSources.has("facebook") ||
        enabledSources.has("instagram") ||
        enabledSources.has("reddit") ||
        enabledSources.has("craigslist") ||
        enabledSources.has("google_phrase_intent") ||
        enabledSources.has("rental") ||
        enabledSources.has("linkedin") ||
        enabledSources.has("exa") ||
        enabledSources.has("tavily") ||
        enabledSources.has("reddit_relocation") ||
        enabledSources.has("facebook_recommend_realtor") ||
        enabledSources.has("agent_seeking_phrase_intent") ||
        enabledSources.has("realty_chatter") ||
        enabledSources.has("new_construction_intent") ||
        enabledSources.has("permit_prelisting_intent") ||
        enabledSources.has("review_acquisition_intent") ||
        enabledSources.has("facebook_marketplace") ||
        enabledSources.has("fsbo_site_listing")

      // Lane 82B — AUTONOMY FIX: this block used to require configured lead_scraping_keywords, so a
      // platform with no keyword rows silently ran NONE of the territory-derived lanes below that
      // never read a keyword (Exa, Tavily, reddit_relocation, agent_seeking, new_construction,
      // permit, review, realty_chatter, LinkedIn, Google, rental, Marketplace). Keyword lanes still
      // gate on their own resolved keyword set (lane 83A: code defaults per territory — scrape-keywords.ts); everything else runs on the territory alone.
      if (socialSourcesEnabled) {
        // STEP 5 — open scraper_executions record
        const { data: execRecord, error: execOpenErr } = await supabase
          .from("scraper_executions")
          .insert({
            brokerage_id: market.brokerage_id,
            scraper_type: "social_intent",
            status: "running",
            started_at: new Date().toISOString(),
          })
            .select("id")
            .maybeSingle()
        // A refused open is REPORTED, not carried as a null id into every close (lane 88F).
        if (execOpenErr) results.errors.push(`scraper_executions open refused for ${market.name}: ${execOpenErr.message}`)

        const job = await openScrapingJob(supabase, {
          brokerage_id: market.brokerage_id ?? null,
          job_type: "social_scrape",
          market_id: market.id,
          source: "social_platforms",
        })

        let socialLeadsCreated = 0
        let sourceCostUsd = 0
        // Realty-chatter (ZenRows/Zyte) spend is metered per-provider inline below, so it is
        // tracked SEPARATELY from sourceCostUsd (which feeds the single composite "apify_social"
        // ledger entry after this block) — see the realty_chatter block for why.
        let realtyChatterCostUsd = 0
        // Exa spend (buyer-intent + permit/pre-listing lanes). Wave 82 integration: lanes 82A and
        // 82B both fixed Exa being filed under Apify's name — 82A with a per-call meter here,
        // 82B through the per-source ledger (insertSocial → addSocialSpend → bookSourceSpend,
        // where SOURCE_VENDOR maps exa_buyer_intent / permit_prelisting_intent → exa). The
        // per-source ledger is the survivor (the lead-cost reconcile reads it); this only COUNTS
        // Exa spend for the execution row and the territory budget, so it is never booked twice.
        let exaCostUsd = 0
        const meterExa = async (cost: number, _usageType: string) => {
          if (cost > 0) exaCostUsd += cost
        }
        // Review-acquisition (ZenRows/Zyte) spend, same reason realtyChatterCostUsd is tracked
        // separately: metered per-provider inline in that block, not folded into sourceCostUsd's
        // composite "apify_social" ledger entry.
        let reviewAcquisitionCostUsd = 0
        // Lane 82B — spend PER SOURCE for the platform ledger (booked after the block through
        // bookSourceSpend → SOURCE_VENDOR). Replaces the composite "apify_social" row.
        const socialSpendBySource = new Map<string, number>()
        const addSocialSpend = (source: string, cost: number) => {
          if (cost > 0) socialSpendBySource.set(source, (socialSpendBySource.get(source) ?? 0) + cost)
        }
        let sourceErr: Error | null = null

        try {
          await updateScrapingJobRow(supabase, job.job?.id, {
            status: "running",
            started_at: new Date().toISOString(),
          })

          // Lane 83A — per-territory keyword sets (defaults ∪ this brokerage's rows), one per
          // keyword-reading source. Replaces `keywordsBySource`, which grouped EVERY brokerage's rows
          // and gated each lane on a row existing (0 rows live ⇒ none of these lanes ever ran).
          const kwMarket = { city: market.city, state: market.state, brokerage_id: market.brokerage_id }
          const kw = {
            nextdoor:    resolveSourceKeywords("nextdoor_intent", kwMarket, keywords),
            facebook:    resolveSourceKeywords("facebook_group", kwMarket, keywords),
            marketplace: resolveSourceKeywords("facebook_marketplace", kwMarket, keywords),
            instagram:   resolveSourceKeywords("instagram_intent", kwMarket, keywords),
            reddit:      resolveSourceKeywords("reddit_intent", kwMarket, keywords),
            clForSale:   resolveSourceKeywords("craigslist_fsbo", kwMarket, keywords),
            clWanted:    resolveSourceKeywords("craigslist_wanted", kwMarket, keywords),
          }

          // motivatedParams carries facebook_group_urls and reddit_subreddits from DB
          const motivatedParams = market.lead_scraping_motivated_params?.[0]
          // WAVE 158 (158B follow-up): THE SOURCE-RIGHTS GATE (lib/intent/movement-source-registry.ts sourceRightsDecision) for every
          // community source below — read once per market from the tenant's recorded authorizations. A refused read is no
          // authorization (every gated source then refuses — fail closed) and is said.
          const sourceRights = (enabledSources.has("nextdoor") || enabledSources.has("facebook") || enabledSources.has("facebook_recommend_realtor") || enabledSources.has("reddit") || enabledSources.has("reddit_relocation"))
            ? await (await import("@/lib/intent/movement-signals")).loadSourceAuthorizations(supabase as never, String(market.brokerage_id ?? ""))
            : { authorizations: [], error: null }
          if (sourceRights.error) results.errors.push(`Source authorizations for ${market.name}: ${sourceRights.error} — community sources refused`)

          // STEP 4 gate + STEP 7 geography from market record
          const nextdoorUrl = `https://nextdoor.com/search/?query=${encodeURIComponent(
            renderKeywordQuery("nextdoor_intent", kw.nextdoor.terms),
          )}&location=${encodeURIComponent(`${market.city}, ${market.state}`)}`
          // Nextdoor is NOT special-cased by name: it passes the same gate as any community source, and only then the transport.
          const ndRights = sourceRightsDecision({ sourceKey: "nextdoor_intent", target: nextdoorUrl, authorizations: sourceRights.authorizations, now: new Date() })
          if (enabledSources.has("nextdoor") && kw.nextdoor.terms.length > 0 && !ndRights.allowed) results.errors.push(`Nextdoor for ${market.name}: refused ${ndRights.code} — ${ndRights.reason}${ndRights.ownerMustRecord ? ` · ${ndRights.ownerMustRecord}` : ""}`)
          if (enabledSources.has("nextdoor") && kw.nextdoor.terms.length > 0 && ndRights.allowed) {

            // Wave 153 (lane 153N — owner ruling B2): Nextdoor goes THROUGH the Zyte / ZenRows transport — the snapshot
            // checkpoint (robots, terms, this territory's budget, the run's page-fetch budget, the digest) under the purpose
            // real_estate_need_chatter. Its terms verdict is the named LICENSE_REQUIRED hold until a reviewed agreement is
            // recorded for nextdoor.com, so today this says "held_terms — LICENSE_REQUIRED …" and spends nothing.
            // The population comes from the MATCHED keyword (social-sourcer.ts::normalizeNextdoorPost).
            const { sourceNextdoorChatter } = await import("@/lib/lead-pipeline/nextdoor-chatter")
            const ndMarket = { city: market.city, state: market.state }
            const nd = await sourceNextdoorChatter(nextdoorUrl, {
              ledgerClient: supabase, scope: { brokerageId: market.brokerage_id ?? null, marketId: market.id }, tickBudget: pageFetchBudget,
              spendGate: (estimateUsd: number) => {
                const cap = market.monthly_budget_usd ?? 100
                const spent = (market.spend_this_month ?? 0) + territorySpendUsd + sourceCostUsd
                return spent + estimateUsd <= cap ? { allowed: true, reason: `within ${market.name}'s monthly budget` } : { allowed: false, reason: `${market.name}'s monthly budget would be exceeded ($${spent.toFixed(2)} + $${estimateUsd} of $${cap})` }
              },
            }, { normalize: (post) => normalizeNextdoorPost(post, ndMarket, kw.nextdoor, nextdoorUrl) })
            sourceCostUsd += nd.cost
            addSocialSpend("nextdoor", nd.cost)
            if (nd.held) results.errors.push(`Nextdoor for ${market.name}: ${nd.held}`)
            if (nd.records.length > 0) {
              const { inserted: ndInserted } = await insertRawBatch({
                records: nd.records, marketId: market.id,
                marketGeo: { city: market.city, state: market.state, zip_codes: market.zip_codes },
                executionId: execRecord?.id ?? null,
                source: "nextdoor", sourceFamily: "social_intent", sourceChannel: "nextdoor",
                batchCostUsd: nd.cost || null,
              })
              socialLeadsCreated += ndInserted
            }
            // The producer accepted the batch → the processed watermark moves (a throw above leaves it for re-processing).
            await nd.commit(true)
          }

          const socialMarket = { city: market.city, state: market.state }
          // ONE batch call per sub-source — routes through the kernel's canonical writer
          // (ingestRawSourceBatch) instead of one insert per record.
          const insertSocial = async (records: NormalizedScrapedRecord[], channel: string, sourceFamily = "social_intent", batchCostUsd: number | null = null, bookedInline = false) => {
            // Every sub-source's spend reaches the per-source ledger map unless the caller already
            // booked it inline with the provider that served it (realty chatter / review lanes).
            if (!bookedInline) addSocialSpend(channel, batchCostUsd ?? 0)
            const { inserted } = await insertRawBatch({
              records, marketId: market.id,
              marketGeo: { city: market.city, state: market.state, zip_codes: market.zip_codes },
              executionId: execRecord?.id ?? null,
              source: channel, sourceFamily, sourceChannel: channel,
              // Wave 66C seam: the sub-source's metered cost, spread by the kernel
              // across the records as raw_scraped_leads.cost_per_record.
              batchCostUsd,
              })
            socialLeadsCreated += inserted
          }

          // ── Facebook groups (Apify) ──────────────────────────────────────────
          if (enabledSources.has("facebook") && kw.facebook.terms.length > 0) {
            // 158B follow-up: no GUESSED group URL — the market's configured groups, else the groups the tenant authorized; each
            // passes the gate inside sourceFacebook (a refusal makes no call and is said).
            const groupUrls: string[] = motivatedParams?.facebook_group_urls?.length
              ? motivatedParams.facebook_group_urls
              : sourceRights.authorizations.filter((a) => a.sourceKey === "facebook_group" && !a.revokedAt).map((a) => a.scope)
            if (groupUrls.length === 0) results.errors.push(`Facebook groups for ${market.name}: no_authorization_recorded — PENDING OWNER`)
            for (const groupUrl of groupUrls) {
              const fb = await sourceFacebook(groupUrl, kw.facebook.terms, socialMarket, { authorizations: sourceRights.authorizations })
              if (fb.refused) { results.errors.push(`Facebook group ${groupUrl}: refused ${fb.refused} — ${fb.reason}`); continue }
              sourceCostUsd += fb.cost
              await insertSocial(fb.records, "facebook", "social_intent", fb.cost)
            }
          }

          // ── Facebook Marketplace property-for-sale (Apify) — FSBO sellers, lane 82B ──
          // Territory-centric by construction: the actor is handed the market city's own
          // Marketplace category URL; no city ⇒ no scrape.
          if (enabledSources.has("facebook_marketplace") && market.city) {
            // Lane 83A — property-for-sale category (FSBO sellers) + the territory's buyer / relocation /
            // realtor-seeking Marketplace searches in the SAME actor run.
            const { records, cost } = await sourceFacebookMarketplace(market.city, socialMarket, kw.marketplace.terms)
            sourceCostUsd += cost
            await insertSocial(records, "facebook_marketplace", "social_intent", cost)
          }

          // ── FSBO marketplace listings (Apify, forsalebyowner.com) — owner-posted sellers, lane 89B ──
          // Territory-centric by construction: the actor is handed the market's own `city-state` slug;
          // no city/state ⇒ no scrape. ~$3–5 / 1k listings vs BatchData's FSBO quickList at $50 / 1k.
          if (enabledSources.has("fsbo_site_listing") && market.city && market.state) {
            // Wave 93 (lane 93B): ONE actor run carried every territory's slug (pooled phase); this
            // territory reads the listings inside its own city + state and its share of the run cost.
            const fsboShare = pooled.fsbo.get(market.id)
            const records = fsboShare?.records ?? []
            const cost = fsboShare?.costUsd ?? 0
            sourceCostUsd += cost
            await insertSocial(records, "fsbo_site_listing", "social_intent", cost)
          }

          // ── Instagram (Apify) — real-estate hashtags, buyer + seller intent ──
          if (enabledSources.has("instagram") && kw.instagram.terms.length > 0) {
            const { records, cost } = await sourceInstagram(kw.instagram.terms, socialMarket)
            sourceCostUsd += cost
            await insertSocial(records, "instagram", "social_intent", cost)
          }

          // ── Reddit communities (Apify) ───────────────────────────────────────
          if (enabledSources.has("reddit") && kw.reddit.terms.length > 0) {
            const subreddits: string[] = motivatedParams?.reddit_subreddits?.length
              ? motivatedParams.reddit_subreddits
              : [`${market.city.toLowerCase().replace(/\s+/g, "")}realestate`, "FirstTimeHomeBuyer", "moving"]
            // 159F5 (R2D-03): THE ONE GATE per subreddit (inside sourceReddit) and this territory's monthly budget BEFORE the paid
            // run — the same ceiling every other paid leg here answers to. A refused subreddit or budget is named; nothing is called.
            const redditCap = market.monthly_budget_usd ?? 100
            const redditSpent = (market.spend_this_month ?? 0) + territorySpendUsd + sourceCostUsd
            if (redditSpent + REDDIT_RUN_ESTIMATE_USD > redditCap) {
              results.errors.push(`Reddit for ${market.name}: not run — ${market.name}'s monthly budget would be exceeded ($${redditSpent.toFixed(2)} + $${REDDIT_RUN_ESTIMATE_USD} of $${redditCap})`)
            } else {
              const reddit = await sourceReddit(subreddits, kw.reddit.terms, socialMarket, { authorizations: sourceRights.authorizations })
              for (const r of reddit.refused) results.errors.push(`Reddit r/${r.subreddit}: refused ${r.code} — ${r.reason}`)
              sourceCostUsd += reddit.cost
              await insertSocial(reddit.records, "reddit", "social_intent", reddit.cost)
            }
          }

          // ── Craigslist (Apify) — for-sale (seller FSBO) + housing-wanted (buyer) ─
          // Two DISTINCT capabilities (owner ruling: never fold two sources into one) —
          // separate channels so each keeps its own attribution downstream.
          if (enabledSources.has("craigslist") && market.city) {
            // Lane 83A — Craigslist ANDs space-joined words; each lane now sends its own OR query
            // (`"by owner" | "fsbo" | …`) built from its resolved per-population keyword set.
            // Wave 153 (lane 153G, row 55): the ZenRows HTML fallback rides the snapshot checkpoint (craigslist's terms hold it
            // until a written agreement is recorded); `commit` moves its processed watermark after the producer accepted the batch.
            const craigslistCheckpoint = {
              ledgerClient: supabase, scope: { brokerageId: market.brokerage_id ?? null, marketId: market.id }, tickBudget: pageFetchBudget,
              spendGate: (estimateUsd: number) => {
                const cap = market.monthly_budget_usd ?? 100
                const spent = (market.spend_this_month ?? 0) + territorySpendUsd + sourceCostUsd
                return spent + estimateUsd <= cap ? { allowed: true, reason: `within ${market.name}'s monthly budget` } : { allowed: false, reason: `${market.name}'s monthly budget would be exceeded ($${spent.toFixed(2)} + $${estimateUsd} of $${cap})` }
              },
            }
            const forSale = await sourceCraigslist(
              market.city, renderKeywordQuery("craigslist_fsbo", kw.clForSale.terms), socialMarket, craigslistCheckpoint,
            )
            sourceCostUsd += forSale.cost
            if (forSale.held) results.errors.push(`Craigslist fallback for ${market.name}: ${forSale.held}`)
            await insertSocial(forSale.records, "craigslist", "social_intent", forSale.cost)
            await forSale.commit(true)
            // Buyer intent: "housing wanted" / ISO posts.
            const wanted = await sourceCraigslistWanted(market.city, socialMarket, renderKeywordQuery("craigslist_wanted", kw.clWanted.terms), craigslistCheckpoint)
            sourceCostUsd += wanted.cost
            if (wanted.held) results.errors.push(`Craigslist wanted fallback for ${market.name}: ${wanted.held}`)
            await insertSocial(wanted.records, "craigslist_wanted", "social_intent", wanted.cost)
            await wanted.commit(true)
          }

          // ── Google phrase intent (Apify) — buyer + seller searches ───────────
          // buildTerritoryPhrases() derives buyer+seller search queries from the territory.
          if (enabledSources.has("google_phrase_intent")) {
            const { buyerPhrases, sellerPhrases } = buildTerritoryPhrases({
              city: market.city, state: market.state, zip_codes: market.zip_codes, counties: market.counties,
            })
            const queries = [...sellerPhrases.slice(0, 3), ...buyerPhrases.slice(0, 2)]
            const { records, cost } = await sourceGoogle(queries, socialMarket)
            sourceCostUsd += cost
            await insertSocial(records, "google_phrase_intent", "search_signal", cost)
          }

          // ── Rental listings (Apify Craigslist 'apa') — landlord/investor sellers ─
          // Craigslist 'apa' carries a reply email (real landlord contact);
          // RentCast is property-data only (no owner contact) so it is NOT used
          // for seller leads — motivated-seller DETAILS come from BatchData /
          // OSINT / PropertyRadar.
          if (enabledSources.has("rental") && market.city) {
            const { records, cost } = await sourceRentalListings(market.city, socialMarket)
            sourceCostUsd += cost
            await insertSocial(records, "rental", "social_intent", cost)
          }

          // Expired / off-market sellers: addresses are scraped via
          // parseExpiredListings (property block) and owner DETAILS come from
          // BatchData (motivated block) / OSINT distress filings / PropertyRadar.

          // ── LinkedIn relocation posts (Apify) — inbound relocating buyers ──────
          if (enabledSources.has("linkedin")) {
            const { records, cost } = await sourceLinkedInRelocation(socialMarket)
            sourceCostUsd += cost
            await insertSocial(records, "linkedin", "social_intent", cost)
          }

          // ── Exa neural search (AI-native) — buyer-intent content across the web ─
          if (enabledSources.has("exa")) {
            const { records, cost } = await sourceExaBuyerIntent(socialMarket)
            await meterExa(cost, "exa_buyer_intent")
            await insertSocial(records, "exa", "social_intent", cost)
          }

          // ── Tavily agentic search (AI-native) — buyer / seller / investor intent ─
          if (enabledSources.has("tavily")) {
            const { records, cost } = await sourceTavilyIntent(socialMarket)
            sourceCostUsd += cost
            await insertSocial(records, "tavily", "social_intent", cost)
          }

          // TOMBSTONE — the lane-83A TikTok intent block (Apify search → comments → insertSocial
          // "tiktok_intent") retired by lane 84C. Owner, 2026-09-26: "don't need tiktok." Tombstone
          // for the SourceKey is in lib/lead-pipeline/source-intent-map.ts.

          // ── WAVE 65 LANES (owner ruling 2026-09-15) — each a DISTINCT capability with its
          // own sourceChannel; never merged with the look-alike lanes above. ────────────────

          // ── Reddit relocation lane — "moving to <city>" / "looking for a realtor in <city>" ─
          if (enabledSources.has("reddit_relocation")) {
            // 159F5 (R2D-03): the same gate and the same territory budget as the Reddit leg above.
            const relocCap = market.monthly_budget_usd ?? 100
            const relocSpent = (market.spend_this_month ?? 0) + territorySpendUsd + sourceCostUsd
            if (relocSpent + REDDIT_RUN_ESTIMATE_USD > relocCap) {
              results.errors.push(`Reddit relocation for ${market.name}: not run — ${market.name}'s monthly budget would be exceeded ($${relocSpent.toFixed(2)} + $${REDDIT_RUN_ESTIMATE_USD} of $${relocCap})`)
            } else {
              const reloc = await sourceRedditRelocation(socialMarket, { authorizations: sourceRights.authorizations })
              for (const r of reloc.refused) results.errors.push(`Reddit relocation r/${r.subreddit}: refused ${r.code} — ${r.reason}`)
              sourceCostUsd += reloc.cost
              await insertSocial(reloc.records, "reddit_relocation", "social_intent", reloc.cost)
            }
          }

          // ── Facebook "recommend a realtor" lane ──────────────────────────────────
          if (enabledSources.has("facebook_recommend_realtor")) {
            const groupUrls: string[] = motivatedParams?.facebook_group_urls?.length
              ? motivatedParams.facebook_group_urls
              : sourceRights.authorizations.filter((a) => a.sourceKey === "facebook_recommend_realtor" && !a.revokedAt).map((a) => a.scope)
            const { records, cost, refused } = await sourceFacebookRecommendRealtor(groupUrls, socialMarket, { authorizations: sourceRights.authorizations })
            for (const r of refused) results.errors.push(`Facebook recommend-realtor ${r.target}: refused ${r.code} — ${r.reason}`)
            if (groupUrls.length === 0) results.errors.push(`Facebook recommend-realtor for ${market.name}: no_authorization_recorded — PENDING OWNER`)
            sourceCostUsd += cost
            await insertSocial(records, "facebook_recommend_realtor", "social_intent", cost)
          }

          // ── Agent-seeking phrase intent — cross-source (Google/Apify today) ──────
          if (enabledSources.has("agent_seeking_phrase_intent")) {
            const { records, cost } = await sourceAgentSeekingPhraseIntent(socialMarket)
            sourceCostUsd += cost
            await insertSocial(records, "agent_seeking_phrase_intent", "social_intent", cost)
          }

          // ── New-construction / builder intent — cross-source (Google/Apify today) — lane 72C ──
          // docs/lead-acquisition-coverage-2026-09.md item #23, the next coverage lane after
          // site_visitor_intent (wave 70) / email_engagement_intent (lane 71C).
          if (enabledSources.has("new_construction_intent")) {
            const { records, cost } = await sourceNewConstructionIntent(socialMarket)
            sourceCostUsd += cost
            await insertSocial(records, "new_construction_intent", "social_intent", cost)
          }

          // ── Permit / pre-listing intent (Exa) — lane 73D, owner ruling wave 73 ──────
          // "exa is good at looking for leads like permit." Territory-centric Exa search
          // for recent permits, probate/estate notices, "coming soon" chatter and
          // contractor-bid posts (lib/lead-pipeline/permit-sourcer.ts). A hit whose
          // address matches a lead/contact THIS BROKERAGE already owns is routed to the
          // existing permit-signals ATTACH path (motivated_seller_signals) instead of
          // minting a duplicate raw lead — routePermitPrelistingHits does that split
          // BEFORE insertSocial ever sees the matched records.
          if (enabledSources.has("permit_prelisting_intent")) {
            const { records, cost } = await sourcePermitPrelistingIntent(socialMarket)
            await meterExa(cost, "exa_permit_prelisting")
            const routed = await routePermitPrelistingHits({
              supabase, brokerageId: market.brokerage_id, records,
            })
            if (routed.errors.length > 0) {
              results.errors.push(...routed.errors.map((e) => `Permit attach routing error for ${market.name}: ${e}`))
            }
            if (routed.attached > 0 || routed.alreadyRecorded > 0) {
              console.log(`[Lead Scraping Cron] Permit/pre-listing ${market.name}: attached=${routed.attached} (lead=${routed.attachedByEntity.lead} contact=${routed.attachedByEntity.contact}) alreadyRecorded=${routed.alreadyRecorded} minting=${routed.toMint.length}`)
            }
            await insertSocial(routed.toMint, "permit_prelisting_intent", "search_signal", cost)
          }

          // ── Review-as-acquisition (ZenRows→Zyte + schema extraction) — lane 74D ──────
          // docs/lead-acquisition-coverage-2026-09.md item #31, the second-to-last "Missing" row.
          // Territory-honest: no configured `review_source_urls` (m652) ⇒
          // sourceReviewAcquisitionIntent returns zero records before any network call — see that
          // file's header for why this lane never guesses a profile URL the way facebook_group
          // guesses a group URL. A reviewer whose name matches a contact this brokerage already
          // owns is routed to a manager signal (contact_review_intent_reengage) BEFORE
          // insertSocial ever sees it — an owned name never mints a duplicate person.
          if (enabledSources.has("review_acquisition_intent")) {
            const reviewUrls: string[] = motivatedParams?.review_source_urls?.length
              ? motivatedParams.review_source_urls
              : []
            // Wave 153 (lane 153N — owner ruling B3): each review page rides the snapshot checkpoint under the purpose
            // real_estate_need_chatter (robots, terms — the Google / Zillow / Facebook hosts are HELD until a written
            // agreement is recorded — this territory's budget, the run's page-fetch budget, the digest).
            const review = await sourceReviewAcquisitionIntent(socialMarket, reviewUrls, {
              ledgerClient: supabase, scope: { brokerageId: market.brokerage_id ?? null, marketId: market.id }, tickBudget: pageFetchBudget,
              spendGate: (estimateUsd: number) => {
                const cap = market.monthly_budget_usd ?? 100
                const spent = (market.spend_this_month ?? 0) + territorySpendUsd + sourceCostUsd + reviewAcquisitionCostUsd
                return spent + estimateUsd <= cap ? { allowed: true, reason: `within ${market.name}'s monthly budget` } : { allowed: false, reason: `${market.name}'s monthly budget would be exceeded ($${spent.toFixed(2)} + $${estimateUsd} of $${cap})` }
              },
            })
            const { records, cost, provider } = review
            for (const h of review.held ?? []) results.errors.push(`Review acquisition for ${market.name}: ${h}`)
            reviewAcquisitionCostUsd += cost
            const routed = await routeReviewAcquisitionHits({ supabase, brokerageId: market.brokerage_id }, records)
            if (routed.errors.length > 0) {
              results.errors.push(...routed.errors.map((e) => `Review acquisition routing error for ${market.name}: ${e}`))
            }
            if (routed.signaled > 0 || routed.toMint.length > 0) {
              console.log(`[Lead Scraping Cron] Review acquisition ${market.name}: signaled=${routed.signaled} minting=${routed.toMint.length}`)
            }
            if (cost > 0 && provider) {
              await bookSourceSpend({
                source: "review_acquisition_intent", cost, brokerageId: market.brokerage_id,
                marketId: market.id, providerOverride: provider,
              })
            }
            await insertSocial(routed.toMint, "review_acquisition_intent", "social_intent", cost, true)
            // The producer accepted the batch → each page's processed watermark moves.
            await review.commit?.(true)
          }

          // ── Zillow/Realtor/Homes.com saved-search + "contact agent" chatter ──────
          // (ZenRows primary, Zyte fallback — lib/external/zenrows-client.ts::
          // scrapeSiteWithBestProvider). Homes.com is NEW coverage this wave. Each site keeps
          // its OWN sourceChannel (owner ruling: never merge look-alike lanes). Metered
          // SEPARATELY per real provider below (not folded into sourceCostUsd) so the "apify_social"
          // composite ledger entry after this block never double-counts ZenRows/Zyte spend.
          if (enabledSources.has("realty_chatter") && market.city && market.state) {
            // Wave 153 (lane 153G, row 55): each page rides its snapshot checkpoint (robots, terms, this territory's
            // budget, the run's page-fetch budget, the digest) — see lib/lead-pipeline/social-sourcer.ts.
            const chatterSpendGate = (estimateUsd: number) => {
              const cap = market.monthly_budget_usd ?? 100
              const spent = (market.spend_this_month ?? 0) + territorySpendUsd + sourceCostUsd + realtyChatterCostUsd
              return spent + estimateUsd <= cap
                ? { allowed: true, reason: `within ${market.name}'s monthly budget` }
                : { allowed: false, reason: `${market.name}'s monthly budget would be exceeded ($${spent.toFixed(2)} + $${estimateUsd} of $${cap})` }
            }
            for (const site of ["zillow", "realtor", "homes"] as const) {
              const chatter = await sourceRealtySiteChatter(site, { city: market.city, state: market.state }, {
                ledgerClient: supabase, scope: { brokerageId: market.brokerage_id ?? null, marketId: market.id }, spendGate: chatterSpendGate, tickBudget: pageFetchBudget,
              })
              if (chatter.held) results.errors.push(`Realty chatter ${site} for ${market.name}: ${chatter.held}`)
              realtyChatterCostUsd += chatter.cost
              await insertSocial(chatter.records, `${site}_chatter`, "social_intent", chatter.records.length > 0 ? chatter.cost : null, true)
              // The producer accepted the batch → the processed watermark moves (a throw above leaves it for re-processing).
              await chatter.commit(true)
              if (chatter.cost > 0) {
                await bookSourceSpend({
                  source: `${site}_chatter`, cost: chatter.cost, brokerageId: market.brokerage_id,
                  marketId: market.id, providerOverride: chatter.provider ?? "zenrows",
                })
              }
            }
          }

          results.total_leads_created += socialLeadsCreated

          await updateScrapingJobRow(supabase, job.job?.id, {
            status: "completed",
            leads_created: socialLeadsCreated,
            completed_at: new Date().toISOString(),
          })
        } catch (error) {
          sourceErr = error as Error
          await updateScrapingJobRow(supabase, job.job?.id, {
            status: "failed",
            error_message: String(error),
            completed_at: new Date().toISOString(),
          })
          results.errors.push(`Social scrape error for ${market.name}: ${error}`)
        }

        // STEP 5 — close scraper_executions record
        await sentinelWrite(supabase, supabase.from("scraper_executions").update({
          status: sourceErr ? "failed" : "completed",
          completed_at: new Date().toISOString(),
          total_items_found: socialLeadsCreated,
          leads_created: socialLeadsCreated,
          api_cost: sourceCostUsd + realtyChatterCostUsd + reviewAcquisitionCostUsd + exaCostUsd,
          duplicates_skipped: takeDuplicatesSkipped(execRecord?.id),
          error_message: sourceErr?.message ?? null,
        }).eq("id", execRecord?.id), { table: "scraper_executions", flow: "scrape_execution_close", brokerageId: market.brokerage_id ?? null, reason: "execution bookkeeping; the source outcome is already in results and scraper-health" })

        // Data Steward owns scraping health: a sustained source outage escalates to the broker.
        if (sourceErr) {
          await escalateScraperFailureIfNeeded(supabase, { scraperType: "social_intent", errorMessage: sourceErr.message })
        }

        // Platform ledger, PER SOURCE (lane 82B): each sub-source books under the vendor
        // SOURCE_VENDOR names for it (Apify / Exa / Tavily / ZenRows-Nextdoor) with usage_type =
        // its SourceKey. Was ONE composite "apify_social" row that no lead-cost report could split.
        for (const [source, cost] of socialSpendBySource) {
          await bookSourceSpend({ source, cost, brokerageId: market.brokerage_id, marketId: market.id })
        }

        // realtyChatterCostUsd / reviewAcquisitionCostUsd were already metered per-provider above
        // (ZenRows/Zyte, not Apify) — add them to the territory total here so budget tracking
        // still sees the full spend.
        territorySpendUsd += sourceCostUsd + realtyChatterCostUsd + reviewAcquisitionCostUsd + exaCostUsd
      }

      // ── OSINT public-records source — distressed-seller filings ─────────────
      // Divorce / probate / foreclosure / tax-lien / eviction / bankruptcy court
      // filings in the territory → motivated-seller raw records (platform-owned).
      if (enabledSources.has("osint_signal")) {
        try {
          // Lane 88G — cost-down: only the court types BatchData cannot serve (divorce, bankruptcy,
          // eviction, probate/estate filings, code violations, buyer life events) unless the market
          // names its own court types in signal_types (osint-sourcer.ts::osintRecordTypesFor).
          const osintParams = market.lead_scraping_motivated_params?.[0] as { is_active?: boolean | null; signal_types?: string[] | null } | undefined
          const osintTypes = osintRecordTypesFor(osintParams?.signal_types ?? null, {
            batchdataRuns: enabledSources.has("batchdata_motivated") && osintParams?.is_active !== false,
          })
          const { records, cost } = await sourceOsintRecords({
            city: market.city,
            state: market.state,
            county: market.counties?.[0] ?? null,
          }, { recordTypes: osintTypes })
          territorySpendUsd += cost
          await bookSourceSpend({ source: "osint_signal", cost, brokerageId: market.brokerage_id, marketId: market.id })
          const { inserted: osintInserted } = await insertRawBatch({
            records, marketId: market.id,
            marketGeo: { city: market.city, state: market.state, zip_codes: market.zip_codes },
            executionId: null,
            source: "osint_signal", sourceFamily: "distressed_signal", sourceChannel: "osint_signal",
            // Lane 82B — the public-records call's cost reaches cost_per_record (was left null).
            batchCostUsd: cost,
          })
          results.total_leads_created += osintInserted
        } catch (err) {
          results.errors.push(`OSINT source error for ${market.name}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      // ── DATAFINITI PEOPLE DATA (wave 153, lane 153T — owner ruling B1; closes lane 153M's "nothing calls the producer") ──
      // Reached ONLY when THE source door above admitted the datafiniti_people token for this territory (an opt-in token, never
      // in DEFAULT_MARKET_SOURCES). Today the door refuses it LICENSE-HELD (PROVIDER_ACTIVATION.datafiniti is
      // dormant_pending_rights), and the territory door re-reads the rights FIRST — nothing is read, written or called. Once
      // licensed: an OPEN download checkpoint is resumed (free status + result files → THE RawData door; no paid call), else
      // this month's ONE download is started through the producer's gates (count, spend door, charge once).
      if (enabledSources.has("datafiniti_people") && market.brokerage_id) {
        try {
          const { runDatafinitiTerritoryCycle, productionDatafinitiDoorDeps } = await import("@/lib/lead-pipeline/datafiniti-territory-door")
          const df = await runDatafinitiTerritoryCycle(
            { brokerageId: market.brokerage_id, market: { id: market.id, name: market.name, city: market.city, state: market.state, zip_codes: market.zip_codes ?? [] }, now: cycleNow },
            productionDatafinitiDoorDeps(supabase as never, { brokerageId: market.brokerage_id, marketId: market.id, plans: approvedAcquisitionPlans, platformDoor: withTerritoryBudget(platformDoors.get("datafiniti") ?? null, market) }),
          )
          const ingested = df.pull?.ingested
          if (ingested) { results.total_leads_found += df.pull?.returned ?? 0; results.total_leads_created += ingested.inserted }
          if (df.refused) results.errors.push(`Datafiniti for ${market.name}: ${df.ran} at ${df.stage} — ${df.refused}`)
        } catch (err) {
          results.errors.push(`Datafiniti for ${market.name}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      // ── RECRUITING SOURCE — agents/teams looking to switch brokerages ───────
      // Platform-owned raw_recruit_prospects (brokerage_id NULL, market_id set);
      // promoted to brokerage-owned `recruits` in the recruit promotion pass.
      if (enabledSources.has("recruiting_intent")) {
        try {
          // 106E: the brokerage's APPROVED recruiting missions (the twin's need, held for a human,
          // approved through decideMissionAction) hand the sourcer their territory + specialization
          // as search criteria. A refused read is reported; it never widens the search blindly.
          let targeting: Array<{ missionId: string; territory: string; specialization: string }> = []
          if (market.brokerage_id) {
            const { recruitingTargetingFor } = await import("@/lib/kernel/missions")
            const t = await recruitingTargetingFor(market.brokerage_id, supabase as any)
            if (t.readRefused) results.errors.push(`recruiting targeting read refused for ${market.name}: ${t.readRefused}`)
            targeting = t.targeting
          }
          const recruitRes = await sourceRecruitProspects({
            supabase,
            marketId: market.id,
            state: market.state,
            // (lane 153T: reviewUrls retired with the sourcer's brokerage-review ZenRows scrape — tombstone there.)
            targeting,
          })
          results.recruits_sourced += recruitRes.inserted
          if (recruitRes.errors.length) results.errors.push(...recruitRes.errors)
        } catch (err) {
          results.errors.push(`Recruit sourcing error for ${market.name}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      // STEP 6 — Update territory spend and last_scraped_at after all sources run.
      // The budget gate reads spend_this_month, so a refused spend write is a budget
      // that silently stops counting — READ and reported (lane 88F; was .then(() => {}, () => {})).
      const { error: spendErr } = await supabase
        .from("lead_scraping_markets")
        .update({
          spend_this_month: (market.spend_this_month ?? 0) + territorySpendUsd,
          last_scraped_at: new Date().toISOString(),
        })
        .eq("id", market.id)
      if (spendErr) results.errors.push(`territory spend write refused for ${market.name} ($${territorySpendUsd.toFixed(4)} not counted): ${spendErr.message}`)
    }

    // ============================================
    // 2b. SMART SEARCH RECONCILE (V2 Property Subscription) — POOLED BY QUICKLIST
    // ============================================
    // WAVE 67 REBUILD of wave 66's per-market reconcile (moved out of the market
    // loop above — pooling needs every active territory's want gathered FIRST).
    // Owner ruling ("how can we get around the caps"): BatchData caps Property
    // Subscription at 5 PER ACCOUNT — pooling by market×quicklist wastes the cap on
    // territory count; pooling by QUICKLIST spends it on the number of DISTINCT
    // quicklists instead; 5 slots then cover 5 quicklists PLATFORM-WIDE no matter how
    // many territories want each one. searchCriteria.query becomes the UNION of every
    // contributing territory's geography (buildPooledSmartSearchQuery — syntax
    // unresolved, see that function's own comment). The per-market row in
    // batchdata_smart_search_subscriptions survives as a MEMBERSHIP row: every
    // territory that contributed to a pooled subscription gets its own row sharing
    // that subscription's id, with pool_key/pooled/geography_count (m637) recording
    // which pool it belongs to and how many territories are in it.
    //
    // Best-effort: a subscription failure never blocks or fails the poll-based scrape
    // above, which is the capability that actually produces leads today.
    //
    // SUBSCRIPTIONS ARE IMMUTABLE (documented) — an `active` pooled row is left alone
    // indefinitely UNLESS its membership changed (a territory joined or left the pool
    // since the last reconcile, detected by comparing `geography_count`) or NO
    // territory wants it anymore, either of which forces a delete-then-recreate
    // (burning no extra slot — the old id frees its slot before the new one claims it).
    try {
      const geosByQuicklist = new Map<string, Array<{ marketId: string; priority: number; city: string | null; state: string; zip: string | null }>>()
      for (const m of markets) {
        if ((m.spend_this_month ?? 0) >= (m.monthly_budget_usd ?? 100)) continue
        const mSources = expandEnabledSources(m.enabled_sources ?? [...DEFAULT_MARKET_SOURCES])
        if (!mSources.has("batchdata_motivated")) continue
        // Lane 88G — same default as the pull above: no params row ⇒ the default trio, never "skip".
        const mMotivated: { is_active?: boolean | null; signal_types?: string[] | null } =
          m.lead_scraping_motivated_params?.[0] ?? { is_active: true, signal_types: [] }
        if (mMotivated.is_active === false) continue
        const quicklists = quickListSlugsFor(batchDataTriggersFor(mMotivated.signal_types ?? null))
        for (const quicklist of quicklists) {
          const list = geosByQuicklist.get(quicklist) ?? []
          list.push({ marketId: m.id, priority: m.priority ?? 0, city: m.city ?? null, state: m.state, zip: null })
          geosByQuicklist.set(quicklist, list)
        }
      }
      const wants = Array.from(geosByQuicklist.entries()).map(([quicklist, geographies]) => ({ quicklist, geographies }))

      const { data: existingSubs, error: existingSubsErr } = await supabase
        .from("batchdata_smart_search_subscriptions")
        .select("market_id, quicklist, status, subscription_id, geography_count")
      if (existingSubsErr) {
        // Table not yet applied (m633/m635/m637) or another read refusal — never treat
        // "couldn't read" as "nothing subscribed"; skip the whole pooled reconcile pass
        // this run rather than risk a duplicate registration.
        throw new Error(`smart-search subscription read refused: ${existingSubsErr.message}`)
      }
      const rows = (existingSubs ?? []) as Array<{ market_id: string; quicklist: string; status: string; subscription_id: string | null; geography_count: number | null }>

      // One representative row per quicklist tells us the pooled subscription's id
      // and how many territories it currently claims to cover.
      const activeByQuicklist = new Map<string, { subscriptionId: string; geographyCount: number }>()
      for (const r of rows) {
        if (r.status === "active" && r.subscription_id) {
          activeByQuicklist.set(r.quicklist, { subscriptionId: r.subscription_id, geographyCount: r.geography_count ?? 1 })
        }
      }

      // Membership drift (geography count changed) → delete first, subscriptions are
      // immutable. Freed slot is picked up by the plan below under the SAME quicklist.
      for (const w of wants) {
        const active = activeByQuicklist.get(w.quicklist)
        if (active && active.geographyCount !== w.geographies.length) {
          const del = await deleteSmartSearchSubscription(active.subscriptionId)
          if (del.ok) smartSearchAccountLiveCount = Math.max(0, smartSearchAccountLiveCount - 1)
          const { error: supersedeErr } = await supabase.from("batchdata_smart_search_subscriptions")
            .update({ status: "cancelled", last_error: del.ok ? "superseded by pooled membership change" : `delete failed: ${del.error}`, updated_at: new Date().toISOString() })
            .eq("quicklist", w.quicklist).eq("status", "active")
          if (supersedeErr) results.errors.push(`smart-search membership cancel refused (${w.quicklist}): ${supersedeErr.message}`)
          activeByQuicklist.delete(w.quicklist)
        }
      }
      // No territory wants this quicklist anymore → delete + cancel every membership row.
      for (const [quicklist, active] of activeByQuicklist) {
        if (!wants.some((w) => w.quicklist === quicklist)) {
          const del = await deleteSmartSearchSubscription(active.subscriptionId)
          if (del.ok) smartSearchAccountLiveCount = Math.max(0, smartSearchAccountLiveCount - 1)
          const { error: retireErr } = await supabase.from("batchdata_smart_search_subscriptions")
            .update({ status: "cancelled", last_error: del.ok ? "no active territory wants this quicklist anymore" : `delete failed: ${del.error}`, updated_at: new Date().toISOString() })
            .eq("quicklist", quicklist).eq("status", "active")
          if (retireErr) results.errors.push(`smart-search membership cancel refused (${quicklist}): ${retireErr.message}`)
        }
      }

      const alreadyActive = new Set(
        wants.filter((w) => {
          const active = activeByQuicklist.get(w.quicklist)
          return !!active && active.geographyCount === w.geographies.length
        }).map((w) => w.quicklist),
      )

      const plan = buildSmartSearchSubscriptionPlan({ wants, alreadyActive, accountLiveCount: smartSearchAccountLiveCount })

      for (const entry of plan) {
        if (entry.action === "keep") continue
        if (entry.action === "defer") {
          for (const g of entry.geographies) {
            const { error: deferErr } = await supabase.from("batchdata_smart_search_subscriptions").upsert(
              {
                market_id: g.marketId, quicklist: entry.quicklist, status: "deferred",
                webhook_url: process.env.BATCHDATA_SMART_SEARCH_WEBHOOK_URL ?? "",
                last_error: entry.reason, priority: g.priority,
                pool_key: entry.quicklist, pooled: true, geography_count: entry.geographies.length,
                last_reconciled_at: new Date().toISOString(), updated_at: new Date().toISOString(),
              },
              { onConflict: "market_id,quicklist" },
            )
            if (deferErr) results.errors.push(`smart-search deferral write refused (${entry.quicklist}, market ${g.marketId}): ${deferErr.message}`)
          }
          continue
        }
        // action === "create" — only reached when the plan already confirmed a slot is
        // free. ONE provider call for the whole pool; every contributing territory
        // then gets its own membership row against the same subscription id.
        const result = await createSmartSearchSubscription({
          quicklist: entry.quicklist,
          geographies: entry.geographies.map((g) => ({ city: g.city, state: g.state, zip: g.zip })),
        })
        if (result.ok) smartSearchAccountLiveCount++
        const status = result.ok ? "active" : result.provisioningRequired ? "provisioning_required" : "error"
        for (const g of entry.geographies) {
          const { error: upsertErr } = await supabase
            .from("batchdata_smart_search_subscriptions")
            .upsert(
              {
                market_id: g.marketId, quicklist: entry.quicklist,
                subscription_id: result.subscriptionId, status,
                webhook_url: process.env.BATCHDATA_SMART_SEARCH_WEBHOOK_URL ?? "",
                last_error: result.error, priority: g.priority,
                pool_key: entry.quicklist, pooled: true, geography_count: entry.geographies.length,
                last_reconciled_at: new Date().toISOString(),
                ...(result.ok ? { renewed_at: new Date().toISOString() } : {}),
                updated_at: new Date().toISOString(),
              },
              { onConflict: "market_id,quicklist" },
            )
          if (upsertErr) {
            results.errors.push(`Smart Search pooled subscription write failed for ${entry.quicklist}/${g.marketId}: ${upsertErr.message}`)
          }
        }
      }
    } catch (smartSearchErr) {
      // Best-effort side-channel — logged, never fails the cron run.
      results.errors.push(`Smart Search pooled reconcile error: ${smartSearchErr}`)
    }

    // ── PROMOTION PASS — run scraped raw records through the pipeline ──────────
    // Scraping above only writes raw_scraped_leads (pending). Promote them to
    // leads here so the scrape → lead → AI-ISA flow completes in the same
    // scheduled run. Bounded per run; records that fail a gate stay 'pending'
    // (the pipeline is retry-safe) and are picked up on the next run.
    const { data: pendingRaws } = await supabase
      .from("raw_scraped_leads")
      .select("id")
      .eq("processing_status", "pending")
      .order("created_at", { ascending: true })
      .limit(100)

    for (const raw of pendingRaws ?? []) {
      try {
        // brokerage_id is NULL on platform-scraped raw records; processRawRecord
        // resolves the owning brokerage from the record's market_id territory.
        const promo = await processRawRecord(raw.id)
        if (promo.action === "created") results.leads_promoted++
      } catch (err) {
        results.errors.push(`Promotion error for ${raw.id}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    // ── DAILY RE-ENRICH SWEEP — give failed-gate raw records another chance ───
    // Canonical business rule: when a raw record fails the lead-creation gate
    // (insufficient identity / contact — owner wave 84: a real first + last name AND a phone and/or
    // email, else it stays RAW and goes "dedup/enrich/dedup, etc."), enrichment should KEEP
    // trying — the info may become available later (PDL surfaces a name, a phone, an email). We reset stranded rows to 'pending' so the promotion loop above re-runs
    // the full territory → identity → dedup → enrichment → eligibility flow on the next daily
    // cron tick. Capped at 100 rows/run and MAX_PROMOTION_ATTEMPTS attempts/row so a
    // permanently-unenrichable record never burns the budget forever. The cap +
    // stranded-status vocabulary live in promotion-gate-health so the sweep and the
    // stuck-record monitor below can't drift.
    const { data: stranded } = await supabase
      .from('raw_scraped_leads')
      .select('id, promotion_attempts')
      .in('processing_status', STRANDED_STATUSES as unknown as string[])
      .lt('promotion_attempts', MAX_PROMOTION_ATTEMPTS)
      .order('updated_at', { ascending: true })
      .limit(100)
    for (const r of stranded ?? []) {
      // The attempt counter is the sweep's only brake (MAX_PROMOTION_ATTEMPTS): a refused
      // reset that still re-ran the record would retry it forever — skip it, reported (lane 88F).
      const { error: resetErr } = await supabase
        .from('raw_scraped_leads')
        .update({
          processing_status:         'pending',
          promotion_attempts:        (r.promotion_attempts ?? 0) + 1,
          last_promotion_attempt_at: new Date().toISOString(),
          updated_at:                new Date().toISOString(),
        })
        .eq('id', r.id)
      if (resetErr) {
        results.errors.push(`Re-enrich reset refused for ${r.id}: ${resetErr.message}`)
        continue
      }
      try {
        const promo = await processRawRecord(r.id)
        if (promo.action === 'created') {
          results.leads_promoted++
          // CONTINUITY LEDGER: a previously-STRANDED record recovering on retry
          // is a self-heal — scraped data that was stuck now flowed to where it
          // belongs. Same unified ledger as the flow + connector heals.
          const { recordSelfHeal } = await import('@/lib/kernel/self-heal-ledger')
          await recordSelfHeal(supabase, {
            brokerageId: null, domain: 'data_flow', subject: r.id,
            action: 'reenrich_promote', outcome: 'healed',
            detail: { flow: 'scraped_lead_stranded', attempt: (r.promotion_attempts ?? 0) + 1 },
          })
        }
      } catch (err) {
        results.errors.push(`Re-enrich error for ${r.id}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    // ── STUCK-RECORD WATCH — Data Steward surfaces permanently-unpromotable raws ──
    // Records that exhausted the promotion cap (or territory_mismatch) are dropped by
    // the sweep above and would accumulate silently. The Steward reports them to
    // platform staff once/day so the platform fixes enrichment/territory config.
    await reportStuckRawLeads(supabase)

    // ── RECRUIT PROMOTION PASS — promote pending raw recruiting prospects ─────
    // Mirrors the lead promotion pass: brokerage_id is NULL on platform-sourced
    // raw_recruit_prospects; processRawRecruit resolves the owning brokerage from
    // the record's market_id territory and promotes into `recruits`.
    const { data: pendingRecruits } = await supabase
      .from("raw_recruit_prospects")
      .select("id")
      .eq("processing_status", "pending")
      .order("created_at", { ascending: true })
      .limit(100)

    for (const raw of pendingRecruits ?? []) {
      try {
        const promo = await processRawRecruit(raw.id)
        if (promo.action === "created") results.recruits_promoted++
      } catch (err) {
        results.errors.push(`Recruit promotion error for ${raw.id}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    // ── WALLET RECONCILE (wave 66, task 6) — spend MEASURED, not estimated ──
    // Once per run (not per market/brokerage — BatchData's wallet is ONE
    // account-wide balance): sums this month's own vendor_usage_tracking
    // estimate for vendor 'batchdata' and compares it to BatchData's own
    // wallet consumption report, filing a low-severity ops row when the two
    // drift past a noise threshold. Best-effort — never fails the cron.
    try {
      const startOfMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString()
      const { data: spendRows } = await supabase
        .from("vendor_usage_tracking")
        .select("total_cost")
        .eq("vendor_name", "batchdata")
        .gte("created_at", startOfMonth)
      const estimatedSpendThisMonthUsd = (spendRows ?? []).reduce((s: number, r: any) => s + (Number(r.total_cost) || 0), 0)
      const { reconcileBatchDataWalletSpend } = await import("@/lib/external/batchdata-client")
      const reconcile = await reconcileBatchDataWalletSpend({ brokerageId: null, estimatedSpendThisMonthUsd })
      if (reconcile.flagged) {
        results.errors.push(`BatchData wallet drift flagged: wallet=$${reconcile.walletTotalUsd} estimate=$${reconcile.estimatedTotalUsd.toFixed(2)}`)
      }
    } catch (e) {
      results.errors.push(`BatchData wallet reconcile skipped: ${e}`)
    }

    const durationMs = Date.now() - cronStartedAt
    console.log("[Lead Scraping Cron] Completed:", results)

    // Close cron context — success
    await recordCronSuccessAction({
      context_id: contextId,
      records_processed: results.total_leads_created,
      output_count: results.total_leads_created,
      metadata: { ...results, duration_ms: durationMs },
    })

    await sentinelWrite(serviceClient, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      entityType:  "system",
      entityId:    cronLogId ?? "00000000-0000-0000-0000-000000000000",
      event:   KernelEvent.SCRAPING_CRON_COMPLETED,
      brokerageId: null,
      metadata:     { ...results, duration_ms: durationMs, context_id: contextId },
      createdAt:   new Date().toISOString(),
      auditOnly: true,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "scraping_cron_echo", reason: "run-level audit echo; the run result is returned and logged by the cron kernel" })

    // RELIST DETECTION — a property de-listed (expired/withdrawn) and back on the
    // market is a textbook motivated-seller signal. The detector joins this run's
    // fresh active-listing raw records against the expired rows we already hold
    // and emits LISTING_RELISTED kernel events for the standard reactor fan-out.
    // Read-only over raw_scraped_leads; best-effort.
    let relistMatches = 0
    try {
      const { detectRelistedListings } = await import("@/lib/lead-pipeline/relisting-detector")
      const relist = await detectRelistedListings()
      relistMatches = relist.matches.length
      if (relist.error) results.errors.push(`relist-detector: ${relist.error}`)
    } catch (e) {
      console.error("[lead-scraping] relist detection failed (non-fatal):", e)
    }

    // THE PLATFORM HUNTS ITS OWN CUSTOMERS — same scraping heartbeat, pointed
    // at OS-BUYING intent (agents/teams/brokerages shopping for tech). Weekly
    // ISO-gated inside the sourcer; provider-gated; staff digest only, never
    // automated outreach to the prospect. Best-effort.
    let platformProspects = 0
    try {
      const { sourcePlatformProspects } = await import("@/lib/platform/prospect-sourcer")
      const { createServiceClient } = await import("@/lib/supabase/service")
      const r = await sourcePlatformProspects(createServiceClient() as any)
      platformProspects = r.captured
    } catch (e) {
      console.error("[lead-scraping] platform prospect hunt failed (non-fatal):", e)
    }

    return NextResponse.json({ message: "Lead scraping completed", platformProspects, relistMatches, results })
  } catch (error) {
    const durationMs = Date.now() - cronStartedAt
    console.error("[Lead Scraping Cron] Fatal error:", error)

    // Close cron context — failure
    await recordCronFailureAction({ context_id: contextId, error: error as Error | string, stage: "main-processing" })

    await sentinelWrite(serviceClient, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      entityType:  "system",
      entityId:    cronLogId ?? "00000000-0000-0000-0000-000000000000",
      event:   KernelEvent.SCRAPING_CRON_FAILED,
      brokerageId: null,
      metadata:     { error: String(error), duration_ms: durationMs, context_id: contextId },
      createdAt:   new Date().toISOString(),
      auditOnly: true,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "scraping_cron_echo", reason: "run-level audit echo; the run result is returned and logged by the cron kernel" })

    return NextResponse.json({ error: String(error), results, context_id: contextId }, { status: 500 })
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// insertRawBatch — Kernel OS canonical raw-record writer
// ALL scraping paths funnel through this, which is a thin cron-side wrapper over
// lib/kernel/scraping.ts::ingestRawSourceBatch (THE canonical writer — its own
// header declares "raw records enter via ingestRawSourceBatch() ONLY"). Zero
// createLead() calls in this file, and zero direct raw_scraped_leads inserts —
// this used to hand-roll its own insert (a duplicate of ingestRawSourceBatch's
// viability + territory gate + dedup + attribution), which left the kernel
// function imported and never called (dead-import / hidden-wire). Every scrape
// phase below batches its records and calls this once per sub-source, so the
// kernel writer's per-record lifecycle events (RAW_RECORD_CREATED) and
// scraper_executions bookkeeping stay batch-shaped, not per-record chatter.
//
// Raw records here are always PLATFORM-owned (brokerage_id NULL) — this cron
// is the scheduled, territory-driven sweep; ingestRawSourceBatch derives
// raw_scraped_leads.source_origin = 'platform' from brokerageId: null. An
// explicit brokerage-triggered scrape (none exists yet — see report) would
// pass a real brokerageId and get source_origin = 'brokerage' instead.
interface InsertRawBatchParams {
  records: NormalizedScrapedRecord[]
  marketId: string
  /** The scraped market's geography — passed straight through to the kernel
   *  writer so it skips its own per-call DB lookup (this cron already loaded
   *  it once per territory). */
  marketGeo?: { city?: string | null; state?: string | null; zip_codes?: string[] | null }
  /** A scraper_executions row already opened for this phase; reused instead of
   *  opening (and closing) a second row per sub-source batch. */
  executionId?: string | null
  /** Metered vendor cost of THIS batch (wave 66C seam) — the kernel spreads it
   *  across the records as raw_scraped_leads.cost_per_record. Never a body value. */
  batchCostUsd?: number | null
  /** Batch label for scraper_executions.scraper_type + lifecycle metadata,
   *  e.g. "facebook", "batchdata_motivated", "osint_signal" — kept DISTINCT
   *  per source (owner ruling: never fold two scraping capabilities into one). */
  source: string
  sourceFamily: string
  sourceChannel: string
  sourceSubtype?: string
  /** Wave 70 seam: every source here is PLATFORM-owned (brokerage_id null) by default — see the
   *  header above. A source whose signal is INHERENTLY brokerage-specific (site_visitor_intent —
   *  the tenant's own website traffic; nobody else's site produced it) passes its market's
   *  brokerage_id explicitly instead, which ingestRawSourceBatch resolves to
   *  raw_scraped_leads.source_origin = 'brokerage'. Omit (undefined) to keep the platform-pool
   *  default every other call site here already relies on. */
  brokerageId?: string | null
}

// ─── THE POOLED VENDOR PHASE (wave 93, lane 93B) ─────────────────────────────────────────
// ONE pull per vendor lane per cycle over every gate-admitted, budget-live territory — see the
// header of lib/lead-pipeline/pooled-pull.ts for the chunk axes (each vendor's own limits).
interface PooledVendorPhase {
  motivated: Map<string, PooledShare<BatchDataRecord>>
  cashBuyer: Map<string, PooledShare<BatchDataRecord>>
  expired: Map<string, PooledShare<BatchDataRecord> & { prefilter: Awaited<ReturnType<typeof runExpiredListingPrefilter>> | null }>
  fsbo: Map<string, PooledShare<NormalizedScrapedRecord>>
  discovery: Awaited<ReturnType<typeof runActiveListingDiscoveryPooled>>["byMarket"]
  ledgers: PooledLaneLedger[]
  errors: string[]
  /** Wave 93 (93B2) — what the POOLED SAVE persisted per territory before the loop (the loop reports it). */
  persisted: Map<string, { found: number; inserted: number; costUsd: number; byLane: Record<string, { found: number; inserted: number; costUsd: number }> }>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the SCRAPE_TERRITORY_SELECT rows the resolver returns
async function runPooledVendorPhase(supabase: ReturnType<typeof createServiceClient>, markets: any[]): Promise<PooledVendorPhase> {
  const out: PooledVendorPhase = { motivated: new Map(), cashBuyer: new Map(), expired: new Map(), fsbo: new Map(), discovery: new Map(), ledgers: [], errors: [], persisted: new Map() }
  // The SAME budget rule the loop's STEP 3 applies — a spent territory funds no pooled pull.
  const live = markets.filter((m) => (m.spend_this_month ?? 0) < (m.monthly_budget_usd ?? 100))
  const motivatedWants: PooledWant[] = []
  const cashWants: PooledWant[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const expiredMarkets: any[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fsboMarkets: any[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const discoveryMarkets: any[] = []
  for (const m of live) {
    const es = expandEnabledSources(m.enabled_sources ?? [...DEFAULT_MARKET_SOURCES])
    const mp: { is_active?: boolean | null; signal_types?: string[] | null; lookback_days?: number | null } =
      m.lead_scraping_motivated_params?.[0] ?? { is_active: true, signal_types: [] }
    if ((es.has("batchdata_motivated") || es.has("expired_listing")) && mp.is_active !== false) {
      if (es.has("batchdata_motivated")) motivatedWants.push({ territory: m, triggers: batchDataTriggersFor(mp.signal_types), lookbackDays: mp.lookback_days ?? null })
      if (es.has("expired_listing")) expiredMarkets.push(m)
    }
    // Cash buyers were always pulled by the territory's CITY (the investor's own market), so the
    // pool keeps that geography (ZIPs/counties stripped for this lane only).
    if (es.has("batchdata_cash_buyer") && m.city && m.state) cashWants.push({ territory: { ...m, zip_codes: null, counties: null }, triggers: [...BATCHDATA_INVESTOR_BUYER_TYPES], lookbackDays: null })
    if (es.has("fsbo_site_listing") && m.city && m.state) fsboMarkets.push(m)
    // The discovery feed was never behind the territory budget gate (a free-to-tenant market feed);
    // it keeps that: every gate-admitted territory that enables it is considered.
  }
  for (const m of markets) {
    const es = expandEnabledSources(m.enabled_sources ?? [...DEFAULT_MARKET_SOURCES])
    if (es.has("batchdata_active_listings")) discoveryMarkets.push(m)
  }

  let bdDeps: Awaited<ReturnType<typeof productionPooledBatchDataDeps>> | null = null
  try { bdDeps = await productionPooledBatchDataDeps() } catch (e) { out.errors.push(`pooled BatchData lanes could not load: ${e}`) }

  if (bdDeps && motivatedWants.length > 0) {
    const r = await runPooledBatchDataLane("batchdata_motivated", motivatedWants, bdDeps)
    out.motivated = r.byTerritory; out.ledgers.push(r.ledger); out.errors.push(...r.errors)
  }
  if (bdDeps && cashWants.length > 0) {
    const r = await runPooledBatchDataLane("batchdata_cash_buyer", cashWants, bdDeps)
    out.cashBuyer = r.byTerritory; out.ledgers.push(r.ledger); out.errors.push(...r.errors)
  }

  // EXPIRED — the RentCast inactive prefilter ONCE per identical area (RentCast takes one city +
  // state per request), its result fanned to every territory naming that area with the BatchData
  // lookups split equally (identical records received); areas RentCast could not answer pool into
  // ONE BatchData expired pull (each territory's own status-date window applied at fan-out).
  const expiredFallback: PooledWant[] = []
  const areaGroups = groupIdenticalAreas(expiredMarkets, (t) => `${t.lead_scraping_motivated_params?.[0]?.lookback_days ?? ""}|${t.max_records_per_run ?? ""}`)
  let prefilterSweeps = 0
  for (const g of areaGroups) {
    const brokerages = [...new Set(g.members.map((m) => m.brokerage_id).filter((b): b is string => !!b))]
    const lookbackDays = g.members[0].lead_scraping_motivated_params?.[0]?.lookback_days ?? null
    const pre = brokerages.length > 0
      ? await runExpiredListingPrefilter({
          brokerageId: brokerages[0], city: g.city, state: g.state, lookbackDays,
          maxLookups: g.members[0].max_records_per_run ?? null, pooledBrokerageIds: brokerages,
        })
      : null
    if (pre) prefilterSweeps++
    if (pre && pre.mode === "prefiltered") {
      const shares = splitPullCost(pre.batchDataCostUsd, new Map(g.members.map((m) => [m.id as string, 1])))
      for (const m of g.members) out.expired.set(m.id, { records: pre.records, costUsd: shares.get(m.id) ?? 0, staleDropped: 0, prefilter: pre })
    } else {
      for (const m of g.members) {
        out.expired.set(m.id, { records: [], costUsd: 0, staleDropped: 0, prefilter: pre })
        expiredFallback.push({ territory: m, triggers: ["expired"], lookbackDays: m.lead_scraping_motivated_params?.[0]?.lookback_days ?? null })
      }
    }
  }
  // Territories with no city + state never reach a RentCast area sweep — straight to the pool.
  const grouped = new Set(areaGroups.flatMap((g) => g.members.map((m) => m.id)))
  for (const m of expiredMarkets) if (!grouped.has(m.id)) expiredFallback.push({ territory: m, triggers: ["expired"], lookbackDays: m.lead_scraping_motivated_params?.[0]?.lookback_days ?? null })
  if (expiredMarkets.length > 0) {
    out.ledgers.push({
      lane: "expired_listing_prefilter", vendor: "rentcast", territories: expiredMarkets.length, requests: prefilterSweeps, chunks: areaGroups.length,
      chargeUsd: 0, allocatedUsd: 0, unattributedRecords: 0, unallocatedUsd: 0, perTerritoryRequestsReplaced: expiredMarkets.length,
    })
  }
  if (bdDeps && expiredFallback.length > 0) {
    const r = await runPooledBatchDataLane("expired_listing", expiredFallback, bdDeps)
    for (const [id, share] of r.byTerritory) {
      const prev = out.expired.get(id)
      out.expired.set(id, { ...share, prefilter: prev?.prefilter ?? null })
    }
    out.ledgers.push(r.ledger); out.errors.push(...r.errors)
  }

  if (fsboMarkets.length > 0) {
    const r = await runPooledFsboLane(fsboMarkets, { run: (locations) => sourceFsboSiteListings(locations) }, stateNameFromCode)
    out.fsbo = r.byTerritory; out.ledgers.push(r.ledger); out.errors.push(...r.errors)
  }
  if (discoveryMarkets.length > 0) {
    try {
      const r = await runActiveListingDiscoveryPooled(supabase, discoveryMarkets)
      out.discovery = r.byMarket
      out.ledgers.push({
        lane: "active_listing_discovery", vendor: "rentcast", territories: discoveryMarkets.length, requests: r.sweeps * 2, chunks: r.sweeps,
        chargeUsd: 0, allocatedUsd: 0, unattributedRecords: 0, unallocatedUsd: 0, perTerritoryRequestsReplaced: r.due * 2,
      })
    } catch (e) {
      out.errors.push(`pooled active-listing discovery failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  // ── POOLED SAVE (wave 93, lane 93B2) — persist EVERY paid pooled record BEFORE the loop ──
  // If the tick hits maxDuration mid-loop, a territory the loop never reached would otherwise have
  // its pooled records paid for and lost. Here each territory's share is written to raw (the kernel
  // writer dedupes by source_record_id, so a re-run is idempotent), its cost is booked on the
  // platform ledger per source, and its territory spend is counted — then the share handed to the
  // loop is EMPTIED (records [], cost 0) so the loop reports it without inserting or booking twice.
  await persistPooledShares(supabase, markets, out)
  for (const l of out.ledgers) {
    console.log(`[Lead Scraping Cron] Pooled ${l.lane} (${l.vendor}): ${l.requests} request(s) for ${l.territories} territor${l.territories === 1 ? "y" : "ies"} (per-territory loop: ${l.perTerritoryRequestsReplaced}) · charge $${l.chargeUsd} · split $${l.allocatedUsd} · unattributed rows ${l.unattributedRecords}`)
  }
  return out
}

/** The POOLED SAVE — see the call site in runPooledVendorPhase. Never throws: a refused write is
 *  reported in `out.errors` (the records stay on the share then, so the loop still tries them). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the SCRAPE_TERRITORY_SELECT rows the resolver returns
async function persistPooledShares(supabase: ReturnType<typeof createServiceClient>, markets: any[], out: PooledVendorPhase): Promise<void> {
  const byId = new Map(markets.map((m) => [m.id as string, m]))
  const batches = planPooledPersistence<BatchDataRecord | NormalizedScrapedRecord>([
    { lane: "batchdata_motivated", byTerritory: out.motivated },
    { lane: "expired_listing", byTerritory: out.expired },
    { lane: "batchdata_cash_buyer", byTerritory: out.cashBuyer },
    { lane: "fsbo_site_listing", byTerritory: out.fsbo },
  ])
  const spendByTerritory = new Map<string, number>()
  for (const b of batches) {
    const market = byId.get(b.territoryId)
    if (!market) { out.errors.push(`pooled save: territory ${b.territoryId} not in this tick's markets — ${b.records.length} record(s) kept on the share`); continue }
    const geo = { city: market.city, state: market.state, zip_codes: market.zip_codes }
    let records: NormalizedScrapedRecord[]
    let source: string, sourceFamily: string, sourceChannel: string
    if (b.lane === "fsbo_site_listing") {
      records = b.records as NormalizedScrapedRecord[]
      source = "fsbo_site_listing"; sourceFamily = "social_intent"; sourceChannel = "fsbo_site_listing"
    } else if (b.lane === "batchdata_cash_buyer") {
      records = (b.records as BatchDataRecord[])
        .map((raw) => ({ list: String(raw.motivationType), rec: normalizeBatchDataRecord(raw as Record<string, unknown>, market) }))
        .map(({ list, rec }) => ({ ...rec, source: "batchdata_cash_buyer", intentType: "buyer" as const, behaviorType: "investor_cash_purchase", intentSignals: [list, "investor"] }))
        .filter(isViableRecord)
      source = "batchdata_cash_buyer"; sourceFamily = "investor_demand"; sourceChannel = "batchdata_cash_buyer"
    } else {
      records = (b.records as BatchDataRecord[]).map((r) => normalizeBatchDataRecord(r as Record<string, unknown>, market)).filter(isViableRecord)
      source = "batchdata_motivated"; sourceFamily = "motivated_seller"; sourceChannel = "batchdata"
    }
    try {
      const { inserted } = await insertRawBatch({ records, marketId: market.id, marketGeo: geo, executionId: null, source, sourceFamily, sourceChannel, batchCostUsd: b.costUsd })
      await bookSourceSpend({ source: b.lane, cost: b.costUsd, brokerageId: market.brokerage_id, marketId: market.id })
      spendByTerritory.set(market.id, (spendByTerritory.get(market.id) ?? 0) + b.costUsd)
      const prev = out.persisted.get(market.id) ?? { found: 0, inserted: 0, costUsd: 0, byLane: {} }
      prev.found += b.records.length; prev.inserted += inserted; prev.costUsd = Math.round((prev.costUsd + b.costUsd) * 100) / 100
      prev.byLane[b.lane] = { found: b.records.length, inserted, costUsd: b.costUsd }
      out.persisted.set(market.id, prev)
      // Persisted → the loop reports it and never inserts or books it again.
      const lanes: Record<string, Map<string, { records: unknown[]; costUsd: number }>> = {
        batchdata_motivated: out.motivated, expired_listing: out.expired, batchdata_cash_buyer: out.cashBuyer, fsbo_site_listing: out.fsbo,
      }
      const share = lanes[b.lane]?.get(market.id)
      if (share) { share.records = []; share.costUsd = 0 }
    } catch (e) {
      out.errors.push(`pooled save refused for ${market.name} (${b.lane}) — records kept on the share for the loop: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  // The territory budget counts the pooled spend NOW (the loop's STEP 6 adds its own on top of it).
  for (const [id, spend] of spendByTerritory) {
    const market = byId.get(id)
    if (!market || spend <= 0) continue
    market.spend_this_month = (market.spend_this_month ?? 0) + spend
    const { error } = await supabase.from("lead_scraping_markets").update({ spend_this_month: market.spend_this_month }).eq("id", id)
    if (error) out.errors.push(`pooled save: territory spend write refused for ${market.name} ($${spend.toFixed(2)} not counted): ${error.message}`)
  }
}

// ── COST OF DISCOVERY (wave 152, integrator — closes lane 152J Outside-lane 5) ──────────────────────────────────────
// scraper_executions.duplicates_skipped existed live with NO writer: this wrapper dropped ingestRawSourceBatch's
// skipped_duplicate, so a phase that re-found records it already held reported only what it inserted, and the
// spend-per-new-record a source really costs was invisible. Every batch that rides a phase-level execution row now adds its
// duplicates to that row's tally, and the phase close (STEP 5, three sites above) writes it once. A batch with NO shared row
// lets the kernel open, count and close its own (lib/kernel/scraping.ts writes duplicates_skipped there). The tally is
// keyed by the execution's own uuid and consumed by the close, so nothing carries into another run.
const duplicatesByExecution = new Map<string, number>()
function takeDuplicatesSkipped(executionId: string | null | undefined): number {
  if (!executionId) return 0
  const n = duplicatesByExecution.get(executionId) ?? 0
  duplicatesByExecution.delete(executionId)
  return n
}

async function insertRawBatch(params: InsertRawBatchParams): Promise<{ inserted: number; rawIds: string[]; skippedDuplicate: number }> {
  if (params.records.length === 0) return { inserted: 0, rawIds: [], skippedDuplicate: 0 }

  const res = await ingestRawSourceBatch({
    brokerageId:   params.brokerageId ?? null,
    marketId:      params.marketId,
    source:        params.source,
    sourceFamily:  params.sourceFamily,
    sourceChannel: params.sourceChannel,
    sourceSubtype: params.sourceSubtype,
    records:       params.records,
    executionId:   params.executionId ?? null,
    batchCostUsd:  params.batchCostUsd ?? null,
    marketGeo:     params.marketGeo ?? null,
    // C35 (lane 150EFG Outside-lane 2): the cron names its own door explicitly (the producer's default is 'cron' too).
    actor:         { type: "cron" },
  })

  const skippedDuplicate = Number(res.skipped_duplicate) || 0
  if (params.executionId) duplicatesByExecution.set(params.executionId, (duplicatesByExecution.get(params.executionId) ?? 0) + skippedDuplicate)
  return { inserted: res.inserted, rawIds: res.rawIds, skippedDuplicate }
}
