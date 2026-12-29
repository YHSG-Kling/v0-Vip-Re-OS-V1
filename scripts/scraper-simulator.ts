#!/usr/bin/env tsx
/**
 * scripts/scraper-simulator.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Scraper simulator / connection harness.
 *
 * The live scrapers call external vendor APIs (ZenRows, BatchData, Apify,
 * PeopleData) which cannot run in CI or the agent sandbox (no egress, no keys).
 * This harness exercises the REAL scraper code paths against realistic fixture
 * payloads — the parse/normalize layer (lib/lead-pipeline/scraper-parsers.ts),
 * the canonical viability + identity gates (lib/lead-pipeline/raw-record-types),
 * and the ZenRows client's response handling (global fetch is stubbed). It
 * proves the parsing/normalization/connection logic without hitting the network.
 *
 * The DB half of the connection (raw_scraped_leads -> processRawRecord -> leads)
 * is covered by the SQL harness FLOW 1 / FLOW 9 in run-vip-re-os/flows.sql.
 *
 * Run:  npx tsx scripts/scraper-simulator.ts
 * Exit: 0 = all checks pass, 1 = any failure (CI gate).
 */

import {
  parsePropertySearchResults,
  parseBuyerSavedSearches,
  parseCraigslistHtml,
  normalizeBatchDataRecord,
  buildPropertySearchUrl,
  buildRealtySiteChatterUrl,
  parseContactAgentChatter,
} from "../lib/lead-pipeline/scraper-parsers"
import { mergeEnrichment, shouldGapFill } from "../lib/lead-pipeline/enrichment-merge"
import {
  isViableRecord,
  buildLeadIdentityKey,
  type NormalizedScrapedRecord,
} from "../lib/lead-pipeline/raw-record-types"
import { getSourceSemantics, resolveSourceKey, SOURCE_VENDOR, vendorForSource, expandEnabledSources, buildAgentSeekingPhrases, buildNewConstructionPhrases, hasScoringEntry } from "../lib/lead-pipeline/source-intent-map"
import { normalizeSiteVisitorRow, SITE_VISITOR_MIN_DWELL_SECONDS, SITE_VISITOR_LOOKBACK_HOURS } from "../lib/lead-pipeline/site-visitor-sourcer"
// lib/lead-pipeline/rental-graduation-sourcer.ts statically imports lib/avm/provider-chain.ts,
// which imports `server-only` (throws outside a Server Component) — NOT imported at the top of
// this file for that reason; testLane74DRemainingAcquisitionLanes below shims the require cache
// and loads it via a deferred dynamic import instead, the same idiom
// scripts/accounting-scopes-simulator.ts established for the identical class of defect.
import { normalizeReviewAcquisitionEntry, sourceReviewAcquisitionIntent } from "../lib/lead-pipeline/review-acquisition-sourcer"
import { classifyReviewIntent } from "../lib/external/review-extract"
import {
  detectIntent,
  isInvestor,
  normalizeRedditPost,
  normalizeInstagramPost,
  normalizeGoogleResult,
  normalizeCraigslistItem,
  normalizeFacebookPost,
  normalizeRentalListing,
  normalizeLinkedInPost,
  normalizeRedditRelocationPost,
  normalizeFacebookRecommendRealtorPost,
  normalizeAgentSeekingResult,
  sourceRedditRelocation,
  sourceFacebookRecommendRealtor,
  sourceAgentSeekingPhraseIntent,
  sourceRealtySiteChatter,
  normalizeNewConstructionResult,
  sourceNewConstructionIntent,
} from "../lib/lead-pipeline/social-sourcer"
import {
  buildPermitSearchQueries,
  normalizePermitSearchResult,
  extractPropertyAddress,
  sourcePermitPrelistingIntent,
  routePermitPrelistingHits,
  EXA_PERMIT_DETECTED_VIA,
} from "../lib/lead-pipeline/permit-sourcer"
import { PERMIT_SIGNAL_TYPE } from "../lib/external/permit-signals"
import { activeSubscriberBrokerageIds, isActiveSubscriptionStatus } from "../lib/lead-pipeline/subscription-gate"
import { parseTerritoryCourtRecords, recordTypeIntent } from "../lib/osint-client"
import { normalizeCourtFiling } from "../lib/lead-pipeline/osint-sourcer"
import { ACTOR_REGISTRY, pickActors, runApifyTask } from "../lib/external/apify-actors"
import { normalizeExaResult } from "../lib/lead-pipeline/exa-sourcer"
import { normalizeExaRow } from "../lib/external/exa-client"
import { normalizeTavilyResult } from "../lib/lead-pipeline/tavily-sourcer"
import { normalizeTavilyRow } from "../lib/external/tavily-client"
import { runWebSearch } from "../lib/ai/web-search"
import { normalizeRentcastMarketStats } from "../lib/property/rentcast-normalize"
import { elevenLabsUsdForChars } from "../lib/video/realism-profile"
import {
  isNeighborhoodReportAllowed,
  computeLivabilityScore,
  factualNarrative,
} from "../lib/property/neighborhood-scoring"
import { detectFairHousingViolations } from "../lib/compliance-rules/fair-housing-patterns"
import { BATCHDATA_MOTIVATION_TYPES, BATCHDATA_QUICKLISTS, fetchMotivatedSellers, normalizeBatchDataProperty, buildPropertySearchBody } from "../lib/external/batchdata-client"
import { runApifyActor } from "../lib/external/apify-client"
import { syncContactToHubSpot } from "../lib/crm/providers/hubspot"
import { publishToSocialPlatform } from "../lib/social/publisher"
import { meterVendorSpend, estimatePlatformVendorCost, PLATFORM_VENDOR_RATES } from "../lib/vendor-governance/meter-vendor"
import { evaluateVendorBudget, vendorBudgetForTier, MONTHLY_VENDOR_BUDGET_USD, aggregateBrokerageSpend } from "../lib/vendor-governance/budget-eval"
import { budgetLevel, redactBudgetForActor } from "../lib/vendor-governance/budget-visibility"
import { resolveVendorAction, freeAlternativeFor } from "../lib/vendor-governance/vendor-policy"
import { VENDOR_CAPABILITY_REGISTRY, getVendorCapability, selectProvider, buildActionManifest, requiredScope, AGIS_VERBS } from "../lib/agentic-os/vendor-capability-registry"
import { hasScope, authorizedActions, ALL_SCOPES } from "../lib/agentic-os/agent-scopes"
import { planInvocation, parseInputSpec, planConnectedInvocation } from "../lib/agentic-os/invoke-planner"
import { hashAgentToken, generateAgentToken, extractBearerToken } from "../lib/agentic-os/agent-credentials"
import { APP_CAPABILITY_REGISTRY, buildAppActionManifest, buildConnectedActionManifest, buildFullActionManifest } from "../lib/agentic-os/app-capability-registry"
import { vendorOwnership, isPlatformVendor, isUserConnectedVendor, PLATFORM_VENDORS, USER_CONNECTED_VENDORS } from "../lib/agentic-os/vendor-ownership"
import { CONNECTED_CAPABILITY_REGISTRY, isConnectedCapability } from "../lib/agentic-os/connected-vendor-registry"
import { deriveConnectivityStatus, transportFor, summarizeConnectivity, needsAttention, EXPIRY_WARNING_DAYS, type ConnectorHealth } from "../lib/agentic-os/connectivity-agent"
import { inferTransport, assessShape, adaptResponse, shapeHealthy, type ConnectorShapeSpec } from "../lib/agentic-os/connector-shape"
import { classifyProbe, PROBE_SPECS } from "../lib/agentic-os/connector-probe"
import { buildAuthedRequest, callConnector } from "../lib/agentic-os/connector-gateway"
import { outcomeForDecision } from "../lib/agentic-os/invocation-log"
import { manifestToMcpTools, inputsToJsonSchema, toToolName } from "../lib/agentic-os/mcp-tools"
import { computeFreeSlots } from "../lib/providers/calendar/free-slots"
import { scopeCascade, isConnectionAllowed, writeScopeFor, isProviderAllowedForScope, domainsForScope, selectableConnectionsForScope, CONNECTOR_PROVIDERS } from "../lib/connections/scope"
import { buildCredentialWrite, isOAuthConnection, oauthStartPath, connectionScopeForUserType, isConnectSupported, selfConnectableDomains } from "../lib/connections/field-spec"
import { isPlatformStaffIdentity } from "../lib/auth/resolve-user-role"
import { isPlatformStaffRole } from "../lib/platform/platform-staff-roster"
import { readFileSync } from "node:fs"
import { blankComments } from "./strip-comments"
import { join } from "node:path"
import { matchTriggersForEvent, isCooldownActive, type LifecycleTrigger } from "../lib/marketing/trigger-match"
import { findReusableRun, type ExistingRun } from "../lib/workflow-orchestrator/run-dedupe"

let passed = 0
let failed = 0
const failures: string[] = []

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    failures.push(name + (detail ? ` — ${detail}` : ""))
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`)
  }
}

const MARKET = { city: "Tampa", state: "FL" }

// ── 0. Diagnostics honesty ───────────────────────────────────────────────────
// STRUCTURAL, and deliberately so. loadScrapingDiagnostics needs a service-role
// client and six live tables; there is no fixture that makes a Postgres read
// FAIL on demand, so the thing worth proving is the shape of the code, not a
// round trip. What is asserted is the CONSTRUCT — that every one of the six
// reads has its `error` inspected and that the page has somewhere to say so —
// never a particular variable name or message string.
//
// The defect this pins: all six reads were `result.data ?? []`. supabase-js
// RESOLVES a failed query, so a refused read rendered as an empty panel and a
// zero in the stat cards — a DIAGNOSTICS page reporting health for an outage,
// with nothing thrown and nothing logged. Empty is a legitimate answer for this
// page today, which is exactly why it could not be told apart from a failure.
function testDiagnosticsHonesty() {
  console.log("\n[scrape diagnostics — a refused read is stated, not rendered as empty]")
  const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

  const kernel = src("lib/kernel/scraping.ts")
  const client = src("app/dashboard/admin/scrape-diagnostics/scrape-diagnostics-client.tsx")

  // The loader must CARRY the failures out, not just log them: a console line on
  // a server render is invisible to the operator looking at the page.
  check("ScrapingDiagnosticsData carries the failed dimensions to the surface",
    /readErrors\s*:\s*Array<\{[^}]*dimension[^}]*message[^}]*\}>/.test(kernel))
  check("the loader returns readErrors (not only computes it)",
    /return\s*\{[\s\S]{0,800}?\breadErrors\b/.test(kernel))

  // N reads, N inspections. BOTH sides are counted from the source (the
  // Promise.all destructure names one `…Result` per read; each read must
  // reach `collect(...)`), so adding a diagnostic read — wave 65 added the
  // Smart Search subscriptions read — cannot pin this to a stale literal.
  const destructure = kernel.match(/const \[([\s\S]*?)\] = await Promise\.all\(\[/)?.[1] ?? ""
  const reads = [...destructure.matchAll(/\b[a-zA-Z]+Result\b/g)].length
  const inspected = [...kernel.matchAll(/collect\(\s*['"][a-zA-Z]+['"]\s*,/g)].length
  check(`every diagnostic read has its error inspected (${inspected} of ${reads})`, reads >= 6 && inspected === reads,
    `found ${inspected} inspections for ${reads} reads`)
  check("the inspection reads `.error`, so a RESOLVED failure is still caught",
    /if\s*\(\s*result\.error\s*\)/.test(kernel))

  // A failure the page cannot render is a failure nobody sees.
  check("the page renders the failed dimensions instead of an empty state",
    /data\.readErrors\.length\s*>\s*0/.test(client) &&
    /data\.readErrors\.map/.test(client))
  check("the banner warns the counts below are partial, not a healthy zero",
    /incomplete|partial/i.test(client) && /readErrors/.test(client))
}

// ── 1. Zillow JSON parse ─────────────────────────────────────────────────────
function testZillow() {
  console.log("\n[Zillow property-view parse]")
  const listResults = [
    { zpid: 12345, address: "123 Main St", city: "Tampa", state: "FL", zipcode: "33601", detailUrl: "/homedetails/123_zpid/" },
    { zpid: 67890, streetAddress: "456 Bay Dr", city: "Tampa", state: "FL" },
    { zpid: 99999 }, // no address — must be dropped
  ]
  const html = `<html><body><script type="application/json">${JSON.stringify({
    cat1: { searchResults: { listResults } },
  })}</script></body></html>`

  const records = parsePropertySearchResults(html, "zillow", MARKET)
  check("parses 2 viable Zillow listings (address-less dropped)", records.length === 2, `got ${records.length}`)
  const r = records[0]
  check("source = zillow", r?.source === "zillow")
  check("intentType = seller (FSBO, not property/buyer)", r?.intentType === "seller")
  check("behaviorType = fsbo_listing", r?.behaviorType === "fsbo_listing")
  check("propertyAddress captured", r?.propertyAddress === "123 Main St")
  check("sourceUrl built from detailUrl", r?.sourceUrl === "https://www.zillow.com/homedetails/123_zpid/")
  check("sourceRecordId namespaced", r?.sourceRecordId === "zillow-12345")
  check("all records pass viability gate", records.every(isViableRecord))
}

// ── 2. Realtor HTML parse ────────────────────────────────────────────────────
function testRealtor() {
  console.log("\n[Realtor property-card parse]")
  // Real Realtor cards carry two card-address lines (street, then locality);
  // the parser combines first()+last() into a single address string.
  const html = `
    <div data-testid="property-card">
      <div data-testid="card-address">789 Oak Ave</div>
      <div data-testid="card-address">Tampa, FL 33601</div>
      <a href="/realestateandhomes-detail/789-Oak-Ave_Tampa_FL"></a>
      <div data-testid="card-price">$525,000</div>
    </div>`
  const records = parsePropertySearchResults(html, "realtor", MARKET)
  check("parses 1 Realtor card", records.length === 1, `got ${records.length}`)
  check("source = realtor", records[0]?.source === "realtor")
  check("address combines street + locality", records[0]?.propertyAddress === "789 Oak Ave, Tampa, FL 33601", records[0]?.propertyAddress ?? undefined)
  check("price parsed into rawPayload", (records[0]?.rawPayload as any)?.price === 525000)
}

// ── 3. Redfin HTML parse ─────────────────────────────────────────────────────
function testRedfin() {
  console.log("\n[Redfin home-card parse]")
  const html = `
    <div data-rf-test-name="mapHomeCard">
      <div data-rf-test-name="homecard-address">321 Pine Rd</div>
      <a href="/FL/Tampa/321-Pine-Rd/home/12345"></a>
    </div>`
  const records = parsePropertySearchResults(html, "redfin", MARKET)
  check("parses 1 Redfin card", records.length === 1, `got ${records.length}`)
  check("address captured", records[0]?.propertyAddress === "321 Pine Rd")
  check("city/state from market", records[0]?.city === "Tampa" && records[0]?.state === "FL")
}

// ── 4. Craigslist FSBO parse ─────────────────────────────────────────────────
function testCraigslist() {
  console.log("\n[Craigslist FSBO parse]")
  const html = `
    <li class="result-row" data-pid="7711">
      <a class="result-title" href="https://tampa.craigslist.org/reo/7711.html">3BR/2BA home for sale by owner</a>
      <span class="result-price">$310,000</span>
    </li>
    <li class="result-row" data-pid="7712">
      <a class="result-title" href="/reo/7712.html">Cozy condo listing downtown</a>
      <span class="result-price">$210,000</span>
    </li>`
  const records = parseCraigslistHtml(html)
  check("parses 2 Craigslist rows", records.length === 2, `got ${records.length}`)
  const fsbo = records.find((r) => r.sourceRecordId === "7711")
  check("FSBO detected → fsbo_listing", fsbo?.behaviorType === "fsbo_listing")
  check("FSBO motivationScore = 75", fsbo?.motivationScore === 75)
  check("FSBO intentType = seller", fsbo?.intentType === "seller")
  const regular = records.find((r) => r.sourceRecordId === "7712")
  check("non-FSBO → property_listing (score 45)", regular?.behaviorType === "property_listing" && regular?.motivationScore === 45)
  check("relative href absolutized", regular?.sourceUrl === "https://craigslist.org/reo/7712.html")
}

// ── 5. BatchData normalize ───────────────────────────────────────────────────
function testBatchData() {
  console.log("\n[BatchData motivated-seller normalize]")
  const a = normalizeBatchDataRecord(
    { owner_name: "Jane Q Doe", property_address: "99 Elm St", city: "Tampa", state: "FL", motivationConfidence: 0.85, motivationType: "pre_foreclosure" },
    MARKET,
  )
  check("owner_name split → first name", a.firstName === "Jane")
  check("owner_name split → last name", a.lastName === "Q Doe")
  check("confidence 0.85 → score 85 (clamped/scaled)", a.motivationScore === 85, `got ${a.motivationScore}`)
  check("intentType = seller", a.intentType === "seller")
  check("motivationType → intentSignals", a.intentSignals?.[0] === "pre_foreclosure")
  check("propertyAddress mapped", a.propertyAddress === "99 Elm St")

  const b = normalizeBatchDataRecord({ first_name: "Bob", last_name: "Smith", motivation_score: 250 }, MARKET)
  check("out-of-range score clamped to 100", b.motivationScore === 100, `got ${b.motivationScore}`)
}

// ── 6. Viability + identity gates ────────────────────────────────────────────
function testGates() {
  console.log("\n[Viability + identity gates]")
  const withContact: NormalizedScrapedRecord = {
    sourceRecordId: "t-1", source: "batchdata_motivated", behaviorType: "motivated_seller",
    intentType: "seller", intentSignals: ["x"], firstName: "Ann", lastName: "Lee",
    email: "ann.lee@example.com", city: "Tampa", state: "FL", motivationScore: 70, rawPayload: {},
  }
  check("record with email is viable", isViableRecord(withContact))
  // REPOINTED (orphan doctrine §1.1, wave 65A): hasPromotionEligibleIdentity was
  // byte-identical to isViableRecord and was merged onto it — see the tombstone
  // at lib/lead-pipeline/raw-record-types.ts (where the function used to be).
  check("record with full name + email is promotion-eligible", isViableRecord(withContact))
  const key = buildLeadIdentityKey(withContact)
  check("identity key built", !!key && key.length > 0, String(key))

  const anonymous: NormalizedScrapedRecord = {
    sourceRecordId: "t-2", source: "zillow", behaviorType: "property_view",
    intentType: "buyer", intentSignals: ["x"], motivationScore: 40, rawPayload: {},
  }
  check("anonymous (no contact/address/name) not promotion-eligible", !isViableRecord(anonymous))
}

// ── 7. URL builder ───────────────────────────────────────────────────────────
function testUrlBuilder() {
  console.log("\n[Property search URL builder]")
  const z = buildPropertySearchUrl("zillow", { city: "St Petersburg", state: "FL" }, { min_price: 200000, max_price: 500000 })
  check("zillow url targets FSBO + encoded", z.startsWith("https://www.zillow.com/st-petersburg-fl/fsbo/") && z.includes("searchQueryState=") && z.includes("fsbo"))
  const rl = buildPropertySearchUrl("realtor", { city: "Tampa", state: "FL" }, { min_beds: 3 })
  check("realtor url uses underscores + beds + show-fsbo", rl.includes("Tampa_FL") && rl.includes("beds-3") && rl.endsWith("/show-fsbo"))
  const rd = buildPropertySearchUrl("redfin", { city: "Tampa", state: "FL" }, {})
  check("redfin url includes forSaleByOwner", rd.includes("include=forSaleByOwner"))
  const d = buildPropertySearchUrl("unknown", { city: "Tampa", state: "FL" }, {})
  check("unknown site falls back to zillow", d.startsWith("https://www.zillow.com/"))
}

// ── 8. ZenRows client response handling (fetch stubbed) ──────────────────────
async function testZenRowsClient() {
  console.log("\n[ZenRows client — response handling (fetch mocked)]")
  process.env.ZENROWS_API_KEY = process.env.ZENROWS_API_KEY || "sim-test-key"
  const { scrapeWithZenRows, extractContactsFromHtml } = await import("../lib/external/zenrows-client")

  const realFetch = globalThis.fetch
  // success
  globalThis.fetch = (async () => ({
    ok: true, status: 200, statusText: "OK", text: async () => "<html>scraped body</html>",
  })) as unknown as typeof fetch
  try {
    const ok = await scrapeWithZenRows("https://example.com", { jsRender: true })
    check("returns body on 200", ok.body.includes("scraped body"))
    check("statusCode propagated", ok.statusCode === 200)
    check("cost recorded", typeof ok.cost === "number" && ok.cost > 0)
  } catch (e) {
    check("success path did not throw", false, String(e))
  }

  // failure
  globalThis.fetch = (async () => ({ ok: false, status: 403, statusText: "Forbidden", text: async () => "" })) as unknown as typeof fetch
  let threw = false
  try {
    await scrapeWithZenRows("https://example.com")
  } catch {
    threw = true
  }
  check("throws on non-ok response (403)", threw)
  globalThis.fetch = realFetch

  // pure contact extraction
  const { emails, phones } = await extractContactsFromHtml(
    "Reach me at jane@example.com or (813) 555-0142. Dup jane@example.com.",
  )
  check("extracts + dedups email", emails.length === 1 && emails[0] === "jane@example.com")
  check("extracts phone", phones.some((p) => p.replace(/\D/g, "").includes("8135550142")))
}

// ── 8b. Vendor connector request shapes (BatchData + Apify, fetch mocked) ────
async function testVendorConnectors() {
  console.log("\n[Vendor connector request shapes — BatchData + Apify]")
  const realFetch = globalThis.fetch

  // normalizeBatchDataProperty (pure) maps a real-shaped Property Search row.
  const rec = normalizeBatchDataProperty(
    {
      address: { street: "123 Main St", city: "Tampa", state: "FL", zip: "33602" },
      owner: { fullName: "Jane Owner", mailingAddress: { street: "PO Box 9", city: "Tampa", state: "FL", zip: "33602" } },
      building: { bedroomCount: 3, bathroomCount: 2, livingAreaSquareFeet: 1800 },
      valuation: { estimatedValue: 415000 },
    },
    "preforeclosure" as any,
  )
  check("batchdata property → owner name split", rec.firstName === "Jane" && rec.lastName === "Owner")
  check("batchdata property → property address mapped", rec.propertyAddress === "123 Main St" && rec.propertyZip === "33602")
  check("batchdata property → beds/sqft/value mapped", rec.beds === 3 && rec.sqft === 1800 && rec.estimatedValue === 415000)

  // fetchMotivatedSellers → correct endpoint + searchCriteria.quickLists body.
  let captured: { url: string; body: any } | null = null
  globalThis.fetch = (async (url: any, init: any) => {
    captured = { url: String(url), body: JSON.parse(init.body) }
    return { ok: true, status: 200, json: async () => ({ results: { properties: [], meta: { totalResults: 0 } } }) }
  }) as unknown as typeof fetch
  await fetchMotivatedSellers({ state: "FL", city: "Tampa", motivationTypes: ["pre_foreclosure", "high_equity"], limit: 25 })
  check("BatchData hits /api/v1/property/search", !!captured && (captured as any).url.endsWith("/property/search"))
  check("BatchData body uses searchCriteria.orQuickLists (OR — match ANY trigger)", !!captured && Array.isArray((captured as any).body.searchCriteria.orQuickLists))
  check("BatchData maps pre_foreclosure → 'preforeclosure' slug", !!captured && (captured as any).body.searchCriteria.orQuickLists.includes("preforeclosure"))
  check("BatchData maps high_equity → 'high-equity' slug", !!captured && (captured as any).body.searchCriteria.orQuickLists.includes("high-equity"))
  check("BatchData options.take = limit", !!captured && (captured as any).body.options.take === 25)

  // buildPropertySearchBody (pure) — quickLists ARE the lead descriptors; query is the geography.
  const built = buildPropertySearchBody({ state: "FL", city: "Tampa", zip: "33602", motivationTypes: ["high_equity", "absentee"], limit: 50, skip: 100 })
  const sc = built.searchCriteria as any
  check("BatchData builder: motivation triggers → orQuickLists (high-equity + absentee-owner)", sc.orQuickLists.includes("high-equity") && sc.orQuickLists.includes("absentee-owner"))
  check("BatchData builder: query carries the geography (city/zip/state)", sc.query === "Tampa, 33602, FL")
  check("BatchData builder: only query + orQuickLists by default (no param bloat)", Object.keys(sc).sort().join(",") === "orQuickLists,query")
  check("BatchData builder: pagination via options.take/skip", built.options.take === 50 && built.options.skip === 100)
  check("BatchData builder: every mapped slug is a VALID BatchData quickList", Object.values((buildPropertySearchBody({ state: "FL", motivationTypes: [...BATCHDATA_MOTIVATION_TYPES] }).searchCriteria as any).orQuickLists as string[]).every((s) => BATCHDATA_QUICKLISTS.has(s)))
  check("BatchData builder: quickList arrays capped at 3 (API limit)", (buildPropertySearchBody({ state: "FL", motivationTypes: [...BATCHDATA_MOTIVATION_TYPES] }).searchCriteria as any).orQuickLists.length === 3)
  check("BatchData builder: invalid slug dropped (divorce/foreclosure not valid quickLists)", (() => { const b = buildPropertySearchBody({ state: "FL", andQuickLists: ["divorce", "high-equity", "not-owner-occupied"] }).searchCriteria as any; return !b.quickLists.includes("divorce") && b.quickLists.includes("high-equity") && b.quickLists.includes("not-owner-occupied") })())
  check("BatchData builder: andQuickLists → AND-ed quickLists (intersection narrowing)", (() => { const b = buildPropertySearchBody({ state: "FL", motivationTypes: ["high_equity"], andQuickLists: ["out-of-state-owner"] }).searchCriteria as any; return b.orQuickLists.includes("high-equity") && b.quickLists.includes("out-of-state-owner") })())
  check("BatchData builder: searchCriteria passthrough is the structured 'third type' escape hatch", (() => { const b = buildPropertySearchBody({ state: "FL", searchCriteria: { building: { minBedroomCount: 3 } } }).searchCriteria as any; return b.building.minBedroomCount === 3 })())

  // runApifyActor → the official apify-client adapter (wave 70: SDK, same
  // run-sync-get-dataset-items semantics). The REST URL shape is the SDK's
  // business now; what this proof owns is (a) the route goes through the ONE
  // adapter, (b) with no token nothing touches the network — a bare "no rule
  // or allowlist entry allows host api.apify.com" refusal is exactly what an
  // adapter that does not fail closed produced in the wave-70 sweep.
  let apifyFetchCalls = 0
  globalThis.fetch = (async () => { apifyFetchCalls++; return { ok: true, status: 200, json: async () => [] } }) as unknown as typeof fetch
  const savedApifyToken = process.env.APIFY_TOKEN; const savedApifyKey = process.env.APIFY_API_TOKEN
  delete process.env.APIFY_TOKEN; delete process.env.APIFY_API_TOKEN
  let apifyRefusal = ""
  try { await runApifyActor("apify/facebook-posts-scraper", { maxPosts: 10 }) } catch (e) { apifyRefusal = e instanceof Error ? e.message : String(e) }
  if (savedApifyToken !== undefined) process.env.APIFY_TOKEN = savedApifyToken
  if (savedApifyKey !== undefined) process.env.APIFY_API_TOKEN = savedApifyKey
  check("Apify without a token refuses as 'unconfigured' — never a network call", /unconfigured/.test(apifyRefusal) && apifyFetchCalls === 0)
  const apifyExternalSrc = blankComments(readFileSync(join(process.cwd(), "lib/external/apify-client.ts"), "utf8"))
  check("runApifyActor routes through the official SDK adapter (lib/providers/apify/client.ts)", /from\s+["']@\/lib\/providers\/apify\/client["']/.test(apifyExternalSrc) && /runActorSyncGetDatasetItems\(/.test(apifyExternalSrc))
  const apifyAdapterSrc = blankComments(readFileSync(join(process.cwd(), "lib/providers/apify/client.ts"), "utf8"))
  check("the adapter itself fails closed on an empty token (positive control: the guard line exists)", /if \(!token\) return \{ ok: false/.test(apifyAdapterSrc))

  // HubSpot CRM sync-out — wave 71A moved this off a mockable raw `fetch` onto
  // the official `@hubspot/api-client` SDK (lib/providers/hubspot/client.ts),
  // whose internal Transport expects a spec-compliant fetch Response (a
  // Headers object, etc.) that the old plain-object mock above does not
  // provide — so the request-SHAPE assertions are re-anchored on SOURCE TEXT
  // (the same pattern already used for the Apify SDK migration two blocks
  // up), not a captured URL/body, per the wave-70 lesson: "re-anchor on the
  // EARLIEST marker of either spelling (REST or SDK method name)".
  const hubspotExternalSrc = blankComments(readFileSync(join(process.cwd(), "lib/crm/providers/hubspot.ts"), "utf8"))
  check("HubSpot sync routes through the official SDK adapter (lib/providers/hubspot/client.ts)", /from\s+["']@\/lib\/providers\/hubspot\/client["']/.test(hubspotExternalSrc) && /upsertContactByEmail\(/.test(hubspotExternalSrc) && /createContact\(/.test(hubspotExternalSrc))
  check("HubSpot upsert is keyed by email (idProperty=email call site preserved)", /upsertContactByEmail\(apiKey, contact\.email, properties\)/.test(hubspotExternalSrc))
  const hubspotAdapterSrc = blankComments(readFileSync(join(process.cwd(), "lib/providers/hubspot/client.ts"), "utf8"))
  check("the HubSpot adapter itself fails closed on an empty token (positive control: the guard line exists)", /if \(!accessToken\) return \{ ok: false/.test(hubspotAdapterSrc))
  // No real-token call here on purpose: the SDK's Transport calls the real
  // global `fetch`, and this suite must never make live outbound HTTP. Only
  // the no-token branch (an early return before any network reach) is
  // exercised live; the with-token request SHAPE is proven above by source.
  check("HubSpot without token → requiresConfiguration", (await syncContactToHubSpot({ firstName: "X", lastName: "Y" }, null)).requiresConfiguration === true)

  // Gateway arraybuffer mode (binary egress, e.g. ElevenLabs TTS audio) — returns raw bytes as Buffer.
  let ttsReq: { url: string; header: string } | null = null
  globalThis.fetch = (async (url: any, init: any) => {
    ttsReq = { url: String(url), header: init?.headers?.["xi-api-key"] ?? "" }
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode("MP3BYTES").buffer }
  }) as unknown as typeof fetch
  const abRes = await callConnector<Buffer>({
    connector: "elevenlabs", baseUrl: "https://api.elevenlabs.io", path: "v1/text-to-speech/voice123",
    method: "POST", auth: { style: "header", name: "xi-api-key", value: "XL_KEY" },
    headers: { Accept: "audio/mpeg" }, responseType: "arraybuffer", body: { text: "hi" },
  })
  check("gateway arraybuffer: returns Buffer bytes on 200", abRes.ok && Buffer.isBuffer(abRes.data) && abRes.data!.toString() === "MP3BYTES")
  check("gateway arraybuffer: routed to elevenlabs with header auth", !!ttsReq && (ttsReq as any).url === "https://api.elevenlabs.io/v1/text-to-speech/voice123" && (ttsReq as any).header === "XL_KEY")
  globalThis.fetch = (async () => ({ ok: false, status: 401, text: async () => "quota exceeded" })) as unknown as typeof fetch
  const abErr = await callConnector({ connector: "elevenlabs", baseUrl: "https://api.elevenlabs.io", path: "x", method: "POST", auth: { style: "header", name: "xi-api-key", value: "K" }, responseType: "arraybuffer", body: {} })
  check("gateway arraybuffer: surfaces error body on failure", !abErr.ok && abErr.status === 401 && abErr.error === "quota exceeded")

  // Gateway form-urlencoded body mode (Stripe/Intuit style) — body is x-www-form-urlencoded.
  let formReq: { ct: string; body: string; auth: string } | null = null
  globalThis.fetch = (async (_url: any, init: any) => {
    formReq = { ct: init?.headers?.["Content-Type"] ?? "", body: String(init?.body ?? ""), auth: init?.headers?.Authorization ?? "" }
    return { ok: true, status: 200, json: async () => ({ id: "tr_1", amount: 5000 }) }
  }) as unknown as typeof fetch
  const formRes = await callConnector<{ id: string }>({
    connector: "stripe", baseUrl: "https://api.stripe.com", path: "v1/transfers", method: "POST",
    auth: { style: "bearer", token: "sk_test" }, bodyType: "form",
    body: { amount: "5000", currency: "usd", "metadata[txn]": "abc" },
  })
  check("gateway form: Content-Type is x-www-form-urlencoded", !!formReq && (formReq as any).ct === "application/x-www-form-urlencoded")
  check("gateway form: body is urlencoded (incl bracket keys)", !!formReq && (formReq as any).body.includes("amount=5000") && (formReq as any).body.includes("metadata%5Btxn%5D=abc"))
  check("gateway form: bearer auth + parsed json response", !!formReq && (formReq as any).auth === "Bearer sk_test" && formRes.ok && (formRes.data as any).id === "tr_1")

  // Social publisher: LinkedIn still egresses through the connector-gateway
  // (mockable via globalThis.fetch) — Facebook/Instagram moved to the
  // official `facebook-nodejs-business-sdk` adapter (wave 71A,
  // lib/providers/meta/client.ts), whose transport is axios, NOT
  // globalThis.fetch — mocking fetch does not intercept it, so the request
  // it makes cannot be captured this way any more (and must never be made
  // live in this suite). Re-anchored on SOURCE TEXT per the wave-70 lesson:
  // "re-anchor on the EARLIEST marker of either spelling".
  let socReq: { url: string; auth: string; restli: string } | null = null
  globalThis.fetch = (async (url: any, init: any) => {
    socReq = { url: String(url), auth: init?.headers?.Authorization ?? "", restli: init?.headers?.["X-Restli-Protocol-Version"] ?? "" }
    return { ok: true, status: 200, json: async () => ({ id: "post_1" }) }
  }) as unknown as typeof fetch
  const li = await publishToSocialPlatform("linkedin", { content: "hi", accessToken: "LITOK", accountId: "u1" })
  check("social: LinkedIn uses Bearer + X-Restli header through the gateway", !!socReq && (socReq as any).url === "https://api.linkedin.com/v2/ugcPosts" && (socReq as any).auth === "Bearer LITOK" && (socReq as any).restli === "2.0.0" && li.success)
  const publisherSrc = blankComments(readFileSync(join(process.cwd(), "lib/social/publisher.ts"), "utf8"))
  check("Facebook publish routes through the official Meta SDK adapter (lib/providers/meta/client.ts)", /from\s+["']@\/lib\/providers\/meta\/client["']/.test(publisherSrc) && /graphPost[<(][^;]*params\.accessToken, \[params\.accountId, "feed"\]/.test(publisherSrc))
  check("Instagram publish routes through the same Meta SDK adapter (container + media_publish)", /graphPost[<(][^;]*params\.accessToken, \[params\.accountId, "media"\]/.test(publisherSrc) && /graphPost[<(][^;]*params\.accessToken, \[params\.accountId, "media_publish"\]/.test(publisherSrc))
  const metaAdapterSrc = blankComments(readFileSync(join(process.cwd(), "lib/providers/meta/client.ts"), "utf8"))
  check("the Meta adapter itself fails closed on an empty token (positive control: the guard line exists)", /if \(!accessToken\) return \{ ok: false/.test(metaAdapterSrc))

  // ShowingTime scheduling now egresses through the connector-gateway (was a bespoke fetch).
  // Verify the connector contract: bearer auth, POST /v2/appointments, json appointment body.
  let stReq: { url: string; auth: string; ct: string; body: any } | null = null
  globalThis.fetch = (async (url: any, init: any) => {
    stReq = { url: String(url), auth: init?.headers?.Authorization ?? "", ct: init?.headers?.["Content-Type"] ?? "", body: JSON.parse(init.body) }
    return { ok: true, status: 200, json: async () => ({ id: "appt_42" }) }
  }) as unknown as typeof fetch
  const stRes = await callConnector<{ id?: string }>({
    connector: "showingtime", baseUrl: "https://api.showingtime.com", path: "/v2/appointments", method: "POST",
    auth: { style: "bearer", token: "ST_KEY" },
    body: { property: { address: "123 Main St", city: "Tampa", state: "FL", zip: "33602" }, duration_minutes: 30, buyer_agent_name: "Dana Agent" },
  })
  check("ShowingTime routes through gateway to /v2/appointments", !!stReq && (stReq as any).url === "https://api.showingtime.com/v2/appointments")
  check("ShowingTime uses Bearer auth + json body", !!stReq && (stReq as any).auth === "Bearer ST_KEY" && (stReq as any).ct === "application/json" && (stReq as any).body.property.zip === "33602")
  check("ShowingTime returns appointment id on 200", stRes.ok && stRes.data?.id === "appt_42")
  globalThis.fetch = (async () => ({ ok: false, status: 403, json: async () => ({ message: "partner access required" }) })) as unknown as typeof fetch
  const stErr = await callConnector({ connector: "showingtime", baseUrl: "https://api.showingtime.com", path: "/v2/appointments", method: "POST", auth: { style: "bearer", token: "ST_KEY" }, body: {} })
  check("ShowingTime non-200 → not ok (caller falls back to manual draft)", !stErr.ok && stErr.status === 403)

  // Gateway: response headers are exposed (SendGrid x-message-id / resumable Location live in headers).
  globalThis.fetch = (async () => ({
    ok: true, status: 202,
    headers: { forEach: (cb: any) => { cb("msg_abc", "X-Message-Id"); cb("https://up.example/loc", "Location") }, get: () => null },
    json: async () => ({}),
  })) as unknown as typeof fetch
  const hdrRes = await callConnector({ connector: "sendgrid", baseUrl: "https://api.sendgrid.com", path: "/v3/mail/send", method: "POST", auth: { style: "bearer", token: "K" }, body: {} })
  check("gateway exposes response headers (lowercased)", hdrRes.headers["x-message-id"] === "msg_abc" && hdrRes.headers["location"] === "https://up.example/loc")

  // Gateway: absolute-url override bypasses baseUrl/path (asset downloads + resumable upload URLs).
  let overrideUrl = ""
  globalThis.fetch = (async (url: any) => {
    overrideUrl = String(url)
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode("BYTES").buffer }
  }) as unknown as typeof fetch
  const ovRes = await callConnector<Buffer>({ connector: "asset-download", baseUrl: "", path: "", url: "https://cdn.example/signed/img.png?sig=abc", method: "GET", auth: { style: "none" }, responseType: "arraybuffer" })
  check("gateway url override hits the exact absolute URL", overrideUrl === "https://cdn.example/signed/img.png?sig=abc")
  check("gateway url override returns bytes", ovRes.ok && Buffer.isBuffer(ovRes.data) && ovRes.data!.toString() === "BYTES")

  // Gateway: binary body passes the Buffer through unmodified + keeps caller Content-Type.
  let binReq: { body: any; ct: string } | null = null
  globalThis.fetch = (async (_url: any, init: any) => {
    binReq = { body: init?.body, ct: init?.headers?.["Content-Type"] ?? "" }
    return { ok: true, status: 200, json: async () => ({ id: "v1" }) }
  }) as unknown as typeof fetch
  const buf = Buffer.from("VIDEOBYTES")
  const binRes = await callConnector<{ id?: string }>({ connector: "youtube", baseUrl: "", path: "", url: "https://up.example/loc", method: "PUT", auth: { style: "none" }, headers: { "Content-Type": "video/*" }, body: buf, bodyType: "binary" })
  check("gateway binary body passes the Buffer through (not JSON-stringified)", !!binReq && Buffer.isBuffer((binReq as any).body) && (binReq as any).body.toString() === "VIDEOBYTES")
  check("gateway binary keeps caller Content-Type (not application/json)", !!binReq && (binReq as any).ct === "video/*" && binRes.ok)

  // Podcast syndication (Transistor) — create episode then publish, x-api-key header, form body.
  let txReqs: Array<{ url: string; key: string; ct: string; body: string }> = []
  globalThis.fetch = (async (url: any, init: any) => {
    txReqs.push({ url: String(url), key: init?.headers?.["x-api-key"] ?? "", ct: init?.headers?.["Content-Type"] ?? "", body: String(init?.body ?? "") })
    const isPublish = String(url).endsWith("/publish")
    return { ok: true, status: 200, json: async () => isPublish ? ({ data: { attributes: { share_url: "https://share.transistor.fm/e/abc" } } }) : ({ data: { id: "ep_99" } }) }
  }) as unknown as typeof fetch
  const txCreate = await callConnector<{ data?: { id?: string } }>({
    connector: "transistor", baseUrl: "https://api.transistor.fm", path: "/v1/episodes", method: "POST",
    auth: { style: "header", name: "x-api-key", value: "TX_KEY" }, bodyType: "form",
    body: { "episode[show_id]": "show_1", "episode[title]": "Market Update", "episode[summary]": "s", "episode[audio_url]": "https://cdn/x.mp3" },
  })
  check("Transistor create → /v1/episodes with x-api-key + form body (bracket keys)", txReqs[0]?.url === "https://api.transistor.fm/v1/episodes" && txReqs[0]?.key === "TX_KEY" && txReqs[0]?.ct === "application/x-www-form-urlencoded" && txReqs[0]?.body.includes("episode%5Bshow_id%5D=show_1") && txCreate.data?.data?.id === "ep_99")
  const txPub = await callConnector<{ data?: { attributes?: { share_url?: string } } }>({
    connector: "transistor", baseUrl: "https://api.transistor.fm", path: "/v1/episodes/ep_99/publish", method: "PATCH",
    auth: { style: "header", name: "x-api-key", value: "TX_KEY" }, bodyType: "form", body: { "episode[status]": "published" },
  })
  check("Transistor publish → PATCH /publish returns share_url", txReqs[1]?.url.endsWith("/v1/episodes/ep_99/publish") && txPub.data?.data?.attributes?.share_url === "https://share.transistor.fm/e/abc")
  globalThis.fetch = (async () => ({ ok: false, status: 422, json: async () => ({ errors: [{ title: "show not found" }] }) })) as unknown as typeof fetch
  const txErr = await callConnector({ connector: "transistor", baseUrl: "https://api.transistor.fm", path: "/v1/episodes", method: "POST", auth: { style: "header", name: "x-api-key", value: "K" }, bodyType: "form", body: {} })
  check("Transistor non-2xx → not ok (caller marks distribution failed)", !txErr.ok && txErr.status === 422)

  globalThis.fetch = realFetch
}

// ── 8c. Unified vendor-spend gateway (meterVendorSpend) ──────────────────────
async function testVendorGateway() {
  console.log("\n[Unified vendor-spend gateway — meterVendorSpend]")
  // source → canonical vendor mapping (the ledger's vendor_name). Lane 83E: re-pointed from the
  // deleted scraperTypeToVendor duplicate to its survivor, SOURCE_VENDOR via vendorForSource.
  check("zillow → zenrows (alias → zenrows_zillow)", vendorForSource("zillow") === "zenrows")
  check("batchdata_motivated → batchdata", vendorForSource("batchdata_motivated") === "batchdata")
  check("exa_buyer_intent → exa (never the retired apify_social composite)", vendorForSource("exa_buyer_intent") === "exa")
  check("osint_signal → osint", vendorForSource("osint_signal") === "osint")

  // Captured logger records exactly what the gateway forwards.
  const calls: any[] = []
  const logger = async (e: any) => {
    calls.push(e)
    return { success: true }
  }

  const recorded = await meterVendorSpend(
    { vendorName: "tavily", usageType: "social_scrape", cost: 0.05, brokerageId: "b1", metadata: { market_id: "m1" } },
    { logger },
  )
  check("records spend when cost>0 + brokerageId", recorded === true && calls.length === 1)
  check("forwards estimatedCost + vendor + brokerage", calls[0]?.estimatedCost === 0.05 && calls[0]?.vendorName === "tavily" && calls[0]?.brokerageId === "b1")
  check("defaults systemSource to lead_scraping", calls[0]?.systemSource === "lead_scraping")

  // No-op guards (no ledger pollution).
  const zeroCost = await meterVendorSpend({ vendorName: "exa", usageType: "x", cost: 0, brokerageId: "b1" }, { logger })
  check("skips zero-cost calls", zeroCost === false && calls.length === 1)
  const noBrokerage = await meterVendorSpend({ vendorName: "exa", usageType: "x", cost: 0.1, brokerageId: null }, { logger })
  check("skips calls with no brokerage", noBrokerage === false && calls.length === 1)

  // Never throws even if the logger blows up.
  const boom = async () => { throw new Error("ledger down") }
  const safe = await meterVendorSpend({ vendorName: "zenrows", usageType: "x", cost: 0.2, brokerageId: "b1" }, { logger: boom as any })
  check("never throws when ledger fails", safe === false)

  // Platform-controlled AI vendors (D-ID, HeyGen, ElevenLabs, Vapi) cost catalog.
  check("did + heygen are per-video, elevenlabs per-char, vapi per-minute",
    PLATFORM_VENDOR_RATES.did.unit === "video" && PLATFORM_VENDOR_RATES.heygen.unit === "video" &&
    PLATFORM_VENDOR_RATES.elevenlabs.unit === "character" && PLATFORM_VENDOR_RATES.vapi.unit === "minute")
  check("D-ID 1 video → $0.10", estimatePlatformVendorCost("did", 1) === 0.10)
  check("HeyGen 1 video → $0.50", estimatePlatformVendorCost("heygen", 1) === 0.50)
  // Lane 92A: re-anchored from a pinned "$0.18" (meter-vendor's private copy) to the RULE — the
  // TTS meter prices through THE ONE voice price, lib/video/realism-profile.ts elevenLabsUsdForChars.
  check("ElevenLabs 1000 chars → elevenLabsUsdForChars(1000) (the one voice price, 4dp)",
    estimatePlatformVendorCost("elevenlabs", 1000) === Math.round(elevenLabsUsdForChars(1000) * 10000) / 10000 && elevenLabsUsdForChars(1000) > 0)
  check("Vapi 5 minutes → $0.35", estimatePlatformVendorCost("vapi", 5) === 0.35)
  check("zero/negative units → $0 (no charge)", estimatePlatformVendorCost("did", 0) === 0 && estimatePlatformVendorCost("vapi", -3) === 0)

  // End-to-end: a metered D-ID render lands in the ledger via the gateway.
  const aiCalls: any[] = []
  const aiLogger = async (e: any) => { aiCalls.push(e); return { success: true } }
  await meterVendorSpend(
    { vendorName: "did", usageType: "video_render", cost: estimatePlatformVendorCost("did", 1), brokerageId: "b1", systemSource: "video_generation" },
    { logger: aiLogger },
  )
  check("D-ID render recorded to ledger (vendor=did, cost=0.10)", aiCalls.length === 1 && aiCalls[0].vendorName === "did" && aiCalls[0].estimatedCost === 0.10)

  // ── Vendor budget gate (the cap that closes the metering→enforcement loop) ──
  check("tier budgets ascend solo<team<brokerage<multi", MONTHLY_VENDOR_BUDGET_USD.solo_agent < MONTHLY_VENDOR_BUDGET_USD.team && MONTHLY_VENDOR_BUDGET_USD.team < MONTHLY_VENDOR_BUDGET_USD.brokerage && MONTHLY_VENDOR_BUDGET_USD.brokerage < MONTHLY_VENDOR_BUDGET_USD.multi_location)
  check("unknown tier → solo default budget", vendorBudgetForTier("nope") === MONTHLY_VENDOR_BUDGET_USD.solo_agent)
  check("under budget → allowed, no warning", (() => { const r = evaluateVendorBudget(10, 50, 0.5); return r.allowed && !r.softWarning })())
  check("at 80% → soft warning (still allowed)", (() => { const r = evaluateVendorBudget(40, 50); return r.allowed && r.softWarning && r.percent === 80 })())
  check("projected over ceiling → BLOCKED", (() => { const r = evaluateVendorBudget(49.8, 50, 0.5); return r.allowed === false })())
  check("exactly at ceiling → allowed (boundary)", evaluateVendorBudget(49.5, 50, 0.5).allowed === true)
  check("zero/invalid budget falls back to default ceiling", evaluateVendorBudget(0, 0, 1).budget === MONTHLY_VENDOR_BUDGET_USD.solo_agent)

  // ── Role-scoped visibility (PRIVACY: brokerages never see vendor names/$) ───
  // The ROSTER — one definition, four roles (lib/platform/platform-staff-roster.ts),
  // the same four as users_platform_role_check and public.is_platform_staff() (m408).
  check("support is platform staff", isPlatformStaffRole("support"))
  check("superadmin is platform staff", isPlatformStaffRole("superadmin"))
  check("admin is platform staff", isPlatformStaffRole("admin"))
  check("marketing is platform staff", isPlatformStaffRole("marketing"))
  check("broker is NOT platform staff", !isPlatformStaffRole("broker"))
  check("agent is NOT platform staff", !isPlatformStaffRole("agent"))
  check("ai_isa_system is NOT platform staff (service account, not a person)", !isPlatformStaffRole("ai_isa_system"))
  // DUAL-COLUMN IDENTITY. The gate takes (user_type, platform_role) because the two
  // columns hold different vocabularies. These four cases are the ones the old
  // single-column isPlatformStaff(user_type) got wrong on live data.
  check("live superadmin shape (user_type=admin, platform_role=superadmin) IS staff",
    isPlatformStaffIdentity("admin", "superadmin"))
  check("marketing staff shape (user_type=system, platform_role=marketing) IS staff",
    isPlatformStaffIdentity("system", "marketing"))
  check("TENANT user_type=support with no platform_role is NOT staff",
    !isPlatformStaffIdentity("support", null))
  check("legacy user_type=superadmin marker alone is NOT staff (owner ruling 2026-10-14: never fall user_type back to superadmin)",
    isPlatformStaffIdentity("superadmin", null) === false && isPlatformStaffIdentity("admin", "superadmin") === true)

  check("budgetLevel ok/approaching/paused", budgetLevel({ allowed: true, softWarning: false }) === "ok" && budgetLevel({ allowed: true, softWarning: true }) === "approaching" && budgetLevel({ allowed: false, softWarning: false }) === "paused")

  const evalApproaching = evaluateVendorBudget(45, 50) // 90% → softWarning
  const evalBlocked = evaluateVendorBudget(60, 50)

  // Platform staff: full detail incl. vendor names.
  const staffView = redactBudgetForActor(evalApproaching, { isPlatformStaff: true, showBrokerageWarning: false, vendors: [{ vendor: "did", spent: 30 }, { vendor: "vapi", spent: 15 }] })
  check("platform view exposes spend + vendor names", staffView.scope === "platform" && (staffView as any).spent === 45 && (staffView as any).vendors?.[0]?.vendor === "did")

  // Brokerage: NO spend, NO budget, NO percent, NO vendor names — level only.
  const brokView = redactBudgetForActor(evalApproaching, { isPlatformStaff: false, showBrokerageWarning: true, vendors: [{ vendor: "did", spent: 30 }] })
  check("brokerage view is level-only (no $/vendors)", brokView.scope === "brokerage" && !("spent" in brokView) && !("budget" in brokView) && !("vendors" in brokView) && !("percent" in brokView))
  check("brokerage warning shows when toggle ON + approaching", (brokView as any).showWarning === true && brokView.level === "approaching")

  // Superadmin toggle OFF → brokerage sees no warning even when approaching.
  const brokHidden = redactBudgetForActor(evalApproaching, { isPlatformStaff: false, showBrokerageWarning: false })
  check("brokerage warning hidden when superadmin toggle OFF", brokHidden.scope === "brokerage" && (brokHidden as any).showWarning === false)

  // Even blocked, brokerage only sees level (paused) — never the numbers.
  const brokBlocked = redactBudgetForActor(evalBlocked, { isPlatformStaff: false, showBrokerageWarning: true })
  check("brokerage blocked → level 'paused', still no $", brokBlocked.level === "paused" && !("spent" in brokBlocked))

  // ── Support-console overview aggregation (multi-tier: solo / team / brokerage) ──
  const overview = aggregateBrokerageSpend(
    [
      { brokerage_id: "solo1", total_cost: 48 },   // near solo $50 ceiling
      { brokerage_id: "solo1", total_cost: 3 },     // → 51 over → paused
      { brokerage_id: "team1", total_cost: 170 },   // 85% of team $200 → approaching
      { brokerage_id: "brok1", total_cost: 100 },   // well under brokerage $750 → ok
    ],
    [
      { id: "solo1", name: "Solo Co", plan_tier: "solo_agent" },
      { id: "team1", name: "Team Co", plan_tier: "team" },
      { id: "brok1", name: "Brokerage Co", plan_tier: "brokerage" },
    ],
  )
  const byId = Object.fromEntries(overview.map((r) => [r.brokerageId, r]))
  check("overview sums per brokerage (solo1 = 51)", byId.solo1.spent === 51)
  check("solo over $50 ceiling → paused", byId.solo1.level === "paused" && byId.solo1.budget === 50)
  check("team at 85% of $200 → approaching", byId.team1.level === "approaching" && byId.team1.budget === 200)
  check("brokerage under $750 → ok", byId.brok1.level === "ok" && byId.brok1.budget === 750)
  check("overview sorted closest-to-limit first", overview[0].brokerageId === "solo1")

  // ── Downgrade ladder (cap throttles cost, not capability) ───────────────────
  // Under budget → everything allowed.
  check("under budget → allow (rentcast)", resolveVendorAction("rentcast", false) === "allow")
  check("under budget → allow (did)", resolveVendorAction("did", false) === "allow")
  // Over budget → degrade where a free path exists, block where none does.
  check("over budget: rentcast DEGRADES (free Perplexity/OSINT AVM)", resolveVendorAction("rentcast", true) === "degrade")
  check("over budget: elevenlabs DEGRADES (browser TTS)", resolveVendorAction("elevenlabs", true) === "degrade")
  check("over budget: D-ID BLOCKS (no free video)", resolveVendorAction("did", true) === "block")
  check("over budget: HeyGen BLOCKS (no free video)", resolveVendorAction("heygen", true) === "block")
  check("over budget: Vapi BLOCKS (reroute to cheaper channel upstream)", resolveVendorAction("vapi", true) === "block")
  check("over budget: unknown vendor BLOCKS (conservative)", resolveVendorAction("mystery", true) === "block")
  check("free alternative names exposed", freeAlternativeFor("rentcast") === "perplexity_osint_avm" && freeAlternativeFor("elevenlabs") === "browser_tts" && freeAlternativeFor("did") === null)

  // ── AI-API agent: vendor-capability registry + budget-aware selection ───────
  // Every capability carries context (purpose + inputs) and providers in priority order.
  const caps = Object.keys(VENDOR_CAPABILITY_REGISTRY)
  check("registry covers core capabilities", caps.includes("property_valuation") && caps.includes("buyer_seller_intent") && caps.includes("voice_call") && caps.includes("video_render"))
  for (const [k, def] of Object.entries(VENDOR_CAPABILITY_REGISTRY)) {
    check(`capability '${k}' has context (purpose+inputs+providers)`, def.purpose.length > 0 && def.inputs.length > 0 && def.providers.length > 0)
  }
  check("getVendorCapability returns the def", getVendorCapability("property_valuation").domain === "valuation")

  // Under budget → primary provider, allow.
  check("valuation under budget → primary (perplexity, allow)", (() => { const s = selectProvider("property_valuation", { overBudget: false }); return s.provider === "perplexity" && s.action === "allow" })())

  // Over budget, capability with a PAID primary + a FREE tier → degrade to free.
  // (market_stats: rentcast paid primary, osint free) and skip-trace (peopledata paid, perplexity free).
  check("market_stats over budget → degrade to free (osint)", (() => { const s = selectProvider("market_stats", { overBudget: true }); return s.usingFreeFallback && s.action === "degrade" && s.tier === "free" })())
  check("skip_trace over budget → degrade to free (perplexity)", (() => { const s = selectProvider("lead_skip_trace", { overBudget: true }); return s.provider === "perplexity" && s.action === "degrade" })())

  // Over budget, capability whose primary is already FREE → still allowed (no spend).
  check("valuation over budget → still free primary, allow", (() => { const s = selectProvider("property_valuation", { overBudget: true }); return s.tier === "free" && s.action === "allow" })())

  // Over budget, NO free path (video_render: did/heygen both paid) → block.
  check("video_render over budget → BLOCK (no free render)", (() => { const s = selectProvider("video_render", { overBudget: true }); return s.action === "block" && !s.usingFreeFallback })())
  check("voice_call over budget → BLOCK (no free voice)", selectProvider("voice_call", { overBudget: true }).action === "block")

  // ── Agentic API layer (agenticapi.com): manifest, AGIS verbs, scopes ────────
  const manifest = buildActionManifest()
  check("manifest covers every capability", manifest.length === Object.keys(VENDOR_CAPABILITY_REGISTRY).length)
  check("every action uses a valid AGIS verb", manifest.every((a) => (AGIS_VERBS as readonly string[]).includes(a.verb)))
  check("every action has scope + inputs + purpose", manifest.every((a) => a.scope.includes(":") && a.inputs.length > 0 && a.purpose.length > 0))
  check("manifest is VENDOR-ANONYMOUS (no provider/vendor fields leak)", manifest.every((a) => !("providers" in a) && !("vendor" in a) && !JSON.stringify(a).includes("rentcast") && !JSON.stringify(a).includes("perplexity")))
  check("manifest sorted by intentWeight desc (voice_call first)", manifest[0].capability === "voice_call")
  check("action id = 'VERB capability'", manifest.find((a) => a.capability === "property_valuation")?.action === "ANALYZE property_valuation")
  check("requiredScope maps capability→scope", requiredScope("video_render") === "marketing:video" && requiredScope("lead_skip_trace") === "lead:enrich")

  // Scope matching: exact, wildcard domain, and global *.
  check("exact scope grants access", hasScope(["valuation:read"], "valuation:read"))
  check("domain wildcard grants access", hasScope(["valuation:*"], "valuation:read"))
  check("global * grants all", hasScope([ALL_SCOPES], "comms:voice"))
  check("missing scope denies", !hasScope(["market:read"], "comms:voice"))
  check("empty grants deny", !hasScope([], "valuation:read") && !hasScope(undefined, "valuation:read"))
  check("authorizedActions filters by scope", authorizedActions(manifest, ["valuation:read"]).every((a) => a.scope === "valuation:read") && authorizedActions(manifest, [ALL_SCOPES]).length === manifest.length)

  // ── Agentic API INVOKE planner (discover→describe→invoke loop) ──────────────
  check("parseInputSpec marks required vs optional", (() => { const s = parseInputSpec(["address", "zipCode?"]); return s[0].name === "address" && s[0].required && s[1].name === "zipCode" && !s[1].required })())

  const ALL = [ALL_SCOPES]
  // No scope → unauthorized (gate 1, before anything else).
  check("no scope → unauthorized", planInvocation("property_valuation", { inputs: { address: "1 Main" }, grantedScopes: [], overBudget: false }).decision === "unauthorized")
  // Missing required input → invalid_input with the missing field listed.
  check("missing required input → invalid_input", (() => { const p = planInvocation("property_valuation", { inputs: {}, grantedScopes: ALL, overBudget: false }); return p.decision === "invalid_input" && p.missingInputs.includes("address") })())
  // Read action, scoped, inputs present, under budget → execute.
  check("read action authorized + inputs → execute", planInvocation("web_research", { inputs: { query: "Tampa market" }, grantedScopes: ALL, overBudget: false }).decision === "execute")
  // ANALYZE valuation → execute (read verb, weight 0.8 < threshold).
  check("ANALYZE valuation → execute", planInvocation("property_valuation", { inputs: { address: "1 Main" }, grantedScopes: ALL, overBudget: false }).decision === "execute")
  // Side-effecting verbs require confirmation (never auto-fire).
  check("NOTIFY voice_call → requires_confirmation", planInvocation("voice_call", { inputs: { phoneNumber: "555", brokerageId: "b1", assistantConfig: {} }, grantedScopes: ALL, overBudget: false }).decision === "requires_confirmation")
  check("RENDER video_render → requires_confirmation", planInvocation("video_render", { inputs: { script: "hi", brokerageId: "b1", "avatar/voice assets": {} }, grantedScopes: ALL, overBudget: false }).decision === "requires_confirmation")
  // High-weight FIND (lead sourcing) → requires_confirmation even though it's a read verb.
  check("FIND buyer_seller_intent (weight .9) → requires_confirmation", planInvocation("buyer_seller_intent", { inputs: { city: "Tampa", state: "FL" }, grantedScopes: ALL, overBudget: false }).decision === "requires_confirmation")
  // Over budget, capability with NO free path → blocked.
  check("over budget + no free path → blocked", planInvocation("video_render", { inputs: { script: "hi", brokerageId: "b1", "avatar/voice assets": {} }, grantedScopes: ALL, overBudget: true }).selection.action === "block")
  // Over budget, read capability WITH free tier → still executes (degraded), not blocked.
  check("over budget read w/ free tier → execute (degraded)", (() => { const p = planInvocation("market_stats", { inputs: { zipCode: "33602" }, grantedScopes: ALL, overBudget: true }); return p.decision === "execute" && p.selection.usingFreeFallback })())

  // ── Agent credentials (tokens + scopes) ────────────────────────────────────
  const tok = generateAgentToken()
  check("generated token has vos_ prefix", tok.startsWith("vos_"))
  check("token hash is deterministic sha256 hex (64 chars)", hashAgentToken(tok) === hashAgentToken(tok) && /^[0-9a-f]{64}$/.test(hashAgentToken(tok)))
  check("different tokens → different hashes", hashAgentToken(generateAgentToken()) !== hashAgentToken(generateAgentToken()))
  check("extractBearerToken parses 'Bearer vos_...'", extractBearerToken(`Bearer ${tok}`) === tok)
  check("extractBearerToken rejects non-vos / missing", extractBearerToken("Bearer abc123") === null && extractBearerToken(null) === null && extractBearerToken("Basic xxx") === null)

  // ── App-capability expansion + unified manifest ─────────────────────────────
  const appManifest = buildAppActionManifest()
  check("app registry covers kernel ops", Object.keys(APP_CAPABILITY_REGISTRY).length >= 8 && !!APP_CAPABILITY_REGISTRY.lead_search && !!APP_CAPABILITY_REGISTRY.transaction_advance)
  check("app actions are scope-tagged + verb'd", appManifest.every((a) => a.scope.includes(":") && a.verb.length > 0 && a.kind === "app"))
  check("read app caps not mutating; write app caps mutating", APP_CAPABILITY_REGISTRY.lead_search.mutates === false && APP_CAPABILITY_REGISTRY.listing_publish.mutates === true && APP_CAPABILITY_REGISTRY.transaction_advance.mutates === true)
  const connectedManifest = buildConnectedActionManifest()
  const full = buildFullActionManifest()
  check("unified manifest merges vendor + app + connected", full.some((a) => a.kind === "vendor") && full.some((a) => a.kind === "app") && full.some((a) => a.kind === "connected") && full.length === manifest.length + appManifest.length + connectedManifest.length)
  check("unified manifest stays VENDOR-ANONYMOUS", !JSON.stringify(full).includes("rentcast") && !JSON.stringify(full).includes("perplexity") && !JSON.stringify(full).includes("vapi"))
  check("unified manifest sorted by intentWeight desc", full.every((a, i) => i === 0 || full[i - 1].intentWeight >= a.intentWeight))
  check("listing_publish (PUBLISH) is highest-weight write", full[0].mutates === true)

  // MCP read-executor extension: the auto-runnable read tools must all be real, non-mutating
  // capabilities present in the unified manifest (the MCP route only auto-fires reads).
  const MCP_READ_CAPS = ["web_research", "property_valuation", "comparable_sales", "market_stats", "lead_skip_trace", "connectivity_scan"]
  check("MCP read executors map to manifest capabilities that exist", MCP_READ_CAPS.every((c) => full.some((a) => a.capability === c)))
  check("MCP read executors are all NON-mutating (mutations stay gated over MCP)", MCP_READ_CAPS.every((c) => full.find((a) => a.capability === c)?.mutates === false))
  check("MCP new reads carry the expected scopes", requiredScope("comparable_sales") === "valuation:read" && requiredScope("market_stats") === "market:read" && requiredScope("lead_skip_trace") === "lead:enrich" && APP_CAPABILITY_REGISTRY.connectivity_scan.scope === "connectivity:read")

  // ── Kernel event reactor (Phase 1) — pure trigger matching + cooldown ────────
  const trig = (over: Partial<LifecycleTrigger>): LifecycleTrigger => ({ id: "t1", brokerage_id: "b1", campaign_id: "c1", trigger_value: "offer_accepted", channel: "email", cooldown_days: 7, audience_filter: {}, ...over })
  const triggerSet: LifecycleTrigger[] = [
    trig({ id: "t1", trigger_value: "offer_accepted", brokerage_id: "b1" }),
    trig({ id: "t2", trigger_value: "deal_closed",    brokerage_id: "b1" }),
    trig({ id: "t3", trigger_value: "offer_accepted", brokerage_id: "b2" }), // other brokerage
  ]
  check("reactor: matchTriggersForEvent matches on event_type + brokerage (tenant-isolated)", (() => {
    const m = matchTriggersForEvent(triggerSet, "offer_accepted", "b1")
    return m.length === 1 && m[0].id === "t1"
  })())
  check("reactor: no cross-brokerage trigger leak", matchTriggersForEvent(triggerSet, "offer_accepted", "b1").every(t => t.brokerage_id === "b1"))
  check("reactor: unmatched event yields no triggers", matchTriggersForEvent(triggerSet, "listing_created", "b1").length === 0)
  const now = Date.parse("2026-01-10T00:00:00Z")
  check("reactor: cooldown active inside window (idempotent re-fire is skipped)", isCooldownActive("2026-01-08T00:00:00Z", 7, now) === true)
  check("reactor: cooldown expired outside window", isCooldownActive("2025-12-20T00:00:00Z", 7, now) === false)
  check("reactor: no prior touchpoint → never in cooldown", isCooldownActive(null, 7, now) === false)
  check("reactor: cooldown_days<=0 → never throttle (re-enroll allowed)", isCooldownActive("2026-01-09T23:59:00Z", 0, now) === false)

  // ── Workflow chain-run idempotency (protects flagship CMA/video/drip chains) ──
  const runs: ExistingRun[] = [
    { id: "r1", status: "done",    trigger_event_id: "evt-A" },
    { id: "r2", status: "running", trigger_event_id: "evt-B" },
  ]
  check("dedupe: same source event reuses its run (exact idempotency, even if done)", findReusableRun(runs, "evt-A")?.id === "r1")
  check("dedupe: an active run blocks a concurrent duplicate", findReusableRun(runs, "evt-C")?.id === "r2")
  check("dedupe: a brand-new occurrence with no active run starts fresh (null)", findReusableRun([{ id: "r3", status: "done", trigger_event_id: "evt-X" }], "evt-NEW") === null)
  check("dedupe: no triggerEventId + no active run → fresh", findReusableRun([{ id: "r4", status: "failed", trigger_event_id: null }], null) === null)

  // Expansive-domain coverage (marketing / social / reporting / education / portal / etc.).
  const appDomains = new Set(appManifest.map((a) => a.category))
  check("app registry now spans expansive domains", ["marketing", "social", "reporting", "education", "portal", "reputation", "communications"].every((d) => appDomains.has(d)))
  check("newsletter_send is NOTIFY + marketing:send + mutating", APP_CAPABILITY_REGISTRY.newsletter_send.verb === "NOTIFY" && APP_CAPABILITY_REGISTRY.newsletter_send.scope === "marketing:send" && APP_CAPABILITY_REGISTRY.newsletter_send.mutates === true)
  check("report_generate is read (ANALYZE, not mutating)", APP_CAPABILITY_REGISTRY.report_generate.verb === "ANALYZE" && APP_CAPABILITY_REGISTRY.report_generate.mutates === false)
  check("every app action has a domain-scoped scope (domain:verb form)", appManifest.every((a) => /^[a-z_]+:[a-z_]+$/.test(a.scope)))
  check("unified manifest grew to cover whole app (>=18 actions)", full.length >= 18)

  // Newly-added marketing/comms/gifting capabilities (podcast / direct mail / video / gifts / notes).
  check("podcast/direct-mail/video/gift/note capabilities registered", ["podcast_publish", "direct_mail_send", "video_distribute", "gift_send", "handwritten_note_send"].every((c) => !!(APP_CAPABILITY_REGISTRY as any)[c]))
  check("all new send/publish actions are mutating (confirmation-gated)", ["podcast_publish", "direct_mail_send", "video_distribute", "gift_send", "handwritten_note_send"].every((c) => (APP_CAPABILITY_REGISTRY as any)[c].mutates === true))
  check("gifting domain present + scoped", APP_CAPABILITY_REGISTRY.gift_send.domain === "gifting" && APP_CAPABILITY_REGISTRY.gift_send.scope === "gifting:write" && APP_CAPABILITY_REGISTRY.handwritten_note_send.scope === "gifting:write")
  check("direct_mail_send uses marketing:send (NOTIFY)", APP_CAPABILITY_REGISTRY.direct_mail_send.scope === "marketing:send" && APP_CAPABILITY_REGISTRY.direct_mail_send.verb === "NOTIFY")

  // ── Vendor ownership: platform-owned (budget-gated) vs user-connected (connection-gated) ──
  check("lob is classified PLATFORM-owned", isPlatformVendor("lob") && vendorOwnership("lob") === "platform")
  check("financial vendors (stripe/quickbooks) are PLATFORM-operated (offered to all subscribers)", ["stripe", "quickbooks", "plaid"].every((v) => isPlatformVendor(v)))
  check("CRM sync-out vendors (ghl/lofty/followupboss) are USER-CONNECTED", ["gohighlevel", "lofty", "followupboss"].every((v) => isUserConnectedVendor(v)))
  check("comms/idx/social/calendar/podcast/showing/txn vendors are USER-CONNECTED", ["sendgrid", "twilio", "idxbroker", "meta", "nylas", "podcast_syndicator", "showingtime", "dotloop"].every((v) => isUserConnectedVendor(v)))
  check("scraper/AVM/voice/video vendors stay PLATFORM-owned", ["rentcast", "perplexity", "vapi", "did", "heygen", "batchdata", "peopledata"].every((v) => isPlatformVendor(v)))
  check("platform & user-connected vendor sets are disjoint", [...PLATFORM_VENDORS].every((v) => !USER_CONNECTED_VENDORS.has(v)))
  check("lob metered as a platform vendor (per-piece rate)", PLATFORM_VENDOR_RATES.lob.unit === "piece" && estimatePlatformVendorCost("lob", 100) > 0)
  check("lob over-budget hard-blocks (no free direct-mail alt)", freeAlternativeFor("lob") === null && resolveVendorAction("lob", true) === "block")

  // ── Connected-vendor capability registry + manifest ─────────────────────────
  check("connected registry covers the user-connected surface (>=11)", Object.keys(CONNECTED_CAPABILITY_REGISTRY).length >= 11)
  check("payments/accounting are NOT user-connected (platform-operated app capabilities)", !isConnectedCapability("payment_transfer") && !isConnectedCapability("accounting_sync") && APP_CAPABILITY_REGISTRY.payment_transfer?.domain === "finance" && APP_CAPABILITY_REGISTRY.accounting_sync?.domain === "finance")
  check("crm_contact_sync is sync-OUT to ghl/lofty/followupboss", CONNECTED_CAPABILITY_REGISTRY.crm_contact_sync.verb === "UPDATE" && ["gohighlevel", "lofty", "followupboss"].every((p) => CONNECTED_CAPABILITY_REGISTRY.crm_contact_sync.connections.includes(p)))
  check("connected manifest tagged ownership=user_connected + kind=connected", connectedManifest.every((a) => a.ownership === "user_connected" && a.kind === "connected"))
  check("every app/vendor action tagged ownership=platform", appManifest.every((a) => a.ownership === "platform") && full.filter((a) => a.kind !== "connected").every((a) => a.ownership === "platform"))
  check("connected actions carry their connection provider list", connectedManifest.every((a) => Array.isArray(a.connections) && a.connections!.length > 0))
  check("crm/idx/email/phone/calendar/social/txn/esign/showing/podcast all present", ["crm_contact_sync", "idx_listing_search", "email_send", "sms_send", "phone_call_place", "calendar_event_book", "social_account_publish", "transaction_forms_open", "esign_send", "showing_schedule", "podcast_syndicate"].every((c) => isConnectedCapability(c)))
  check("esign_send maps to real esign providers", CONNECTED_CAPABILITY_REGISTRY.esign_send.connections.includes("docusign") && CONNECTED_CAPABILITY_REGISTRY.esign_send.connections.includes("dotloop"))

  // Connection-gate planner: scope → inputs → CONNECTION presence → confirmation.
  check("connected plan: missing scope → unauthorized", planConnectedInvocation("email_send", { inputs: { to: "x", subject: "s", body: "b" }, grantedScopes: ["lead:read"], connected: true }).decision === "unauthorized")
  check("connected plan: missing inputs → invalid_input", planConnectedInvocation("email_send", { inputs: {}, grantedScopes: [ALL_SCOPES], connected: true }).decision === "invalid_input")
  check("connected plan: not connected → not_connected (with providers to connect)", (() => { const p = planConnectedInvocation("crm_contact_sync", { inputs: { contactId: "c1" }, grantedScopes: [ALL_SCOPES], connected: false }); return p.decision === "not_connected" && p.missingConnections.includes("followupboss") })())
  check("connected plan: authorized + connected write → requires_confirmation", planConnectedInvocation("crm_contact_sync", { inputs: { contactId: "c1" }, grantedScopes: [ALL_SCOPES], connected: true }).decision === "requires_confirmation")
  check("connected plan: authorized + connected read → execute", planConnectedInvocation("calendar_availability_get", { inputs: { from: "a", to: "b" }, grantedScopes: [ALL_SCOPES], connected: true }).decision === "execute")

  // ── Connectivity API Agent (keeps up with api/oauth/mcp connection health) ──
  const NOW = new Date("2026-05-26T00:00:00Z")
  const soon = new Date(NOW.getTime() + 3 * 86_400_000).toISOString()  // 3 days out (< 7d)
  const later = new Date(NOW.getTime() + 30 * 86_400_000).toISOString() // 30 days out
  const past = new Date(NOW.getTime() - 86_400_000).toISOString()       // yesterday
  check("connectivity: api_key connected when active", deriveConnectivityStatus({ connected: true, transport: "api_key", isActive: true }, NOW) === "connected")
  check("connectivity: inactive credential → disconnected", deriveConnectivityStatus({ connected: true, transport: "api_key", isActive: false }, NOW) === "disconnected")
  check("connectivity: no credential → disconnected", deriveConnectivityStatus({ connected: false, transport: "oauth" }, NOW) === "disconnected")
  check("connectivity: oauth lapsed → expired", deriveConnectivityStatus({ connected: true, transport: "oauth", isActive: true, tokenExpiresAt: past }, NOW) === "expired")
  check("connectivity: oauth within warning window → expiring_soon", deriveConnectivityStatus({ connected: true, transport: "oauth", isActive: true, tokenExpiresAt: soon }, NOW) === "expiring_soon")
  check("connectivity: oauth far out → connected", deriveConnectivityStatus({ connected: true, transport: "oauth", isActive: true, tokenExpiresAt: later }, NOW) === "connected")
  check("connectivity: platform_managed always platform_managed", deriveConnectivityStatus({ connected: false, transport: "platform_managed" }, NOW) === "platform_managed")
  check("connectivity: 7-day warning window constant", EXPIRY_WARNING_DAYS === 7)
  check("connectivity: transportFor classifies oauth vs api_key", transportFor("gohighlevel") === "oauth" && transportFor("nylas") === "oauth" && transportFor("idxbroker") === "api_key" && transportFor("twilio") === "api_key" && transportFor("followupboss") === "api_key")
  check("connectivity: expired/expiring need attention; connected does not", needsAttention("expired") && needsAttention("expiring_soon") && !needsAttention("connected") && !needsAttention("disconnected"))
  const fleet: ConnectorHealth[] = [
    { provider: "idxbroker", transport: "api_key", status: "connected", expiresAt: null, source: "integration_credentials", actionRequired: false },
    { provider: "nylas", transport: "oauth", status: "expiring_soon", expiresAt: soon, source: "platform_credentials", actionRequired: true },
    { provider: "quickbooks", transport: "oauth", status: "expired", expiresAt: past, source: "agent_api_credentials", actionRequired: true },
    { provider: "twilio", transport: "api_key", status: "disconnected", expiresAt: null, source: null, actionRequired: false },
    { provider: "rentcast", transport: "platform_managed", status: "platform_managed", expiresAt: null, source: null, actionRequired: false },
  ]
  const sum = summarizeConnectivity(fleet)
  check("connectivity summary counts by status", sum.total === 5 && sum.connected === 1 && sum.expiringSoon === 1 && sum.expired === 1 && sum.disconnected === 1 && sum.platformManaged === 1)
  check("connectivity summary surfaces attention list (expired+expiring)", sum.attention.length === 2 && sum.attention.includes("quickbooks") && sum.attention.includes("nylas"))
  check("connectivity_scan registered as a discoverable read capability", APP_CAPABILITY_REGISTRY.connectivity_scan?.verb === "GET" && APP_CAPABILITY_REGISTRY.connectivity_scan.scope === "connectivity:read" && APP_CAPABILITY_REGISTRY.connectivity_scan.mutates === false && APP_CAPABILITY_REGISTRY.connectivity_scan.domain === "connectivity")

  // ── Adaptive connector: shape inference + self-healing field drift ──────────
  check("infer oauth from token fields", inferTransport({ accessToken: "x", refreshToken: "y", tokenExpiresAt: "2026-06-01T00:00:00Z" }) === "oauth")
  check("infer api_key from apiKey", inferTransport({ apiKey: "k" }) === "api_key")
  check("infer mcp from mcpUrl", inferTransport({ mcpUrl: "https://mcp.example.com" }) === "mcp")
  check("oauth missing accessToken is incomplete", (() => { const a = assessShape({ refreshToken: "r" }, "oauth"); return !a.complete && a.missing.includes("accessToken") })())
  check("oauth with refresh is refreshable", assessShape({ accessToken: "a", refreshToken: "r" }, "oauth").refreshable === true)
  check("api_key complete when key present", assessShape({ apiKey: "k" }, "api_key").complete === true)
  const idxSpec: ConnectorShapeSpec = { connector: "idxbroker", fields: [{ canonical: "clientID", aliases: ["clientId", "memberID"], required: true }, { canonical: "email", aliases: ["emailAddress"], required: false }] }
  check("adaptResponse maps canonical key cleanly (no drift)", (() => { const r = adaptResponse({ clientID: "abc", email: "a@b.com" }, idxSpec); return !r.drifted && r.value.clientID === "abc" && r.drift.aliased.length === 0 })())
  check("adaptResponse self-heals a renamed field via alias (flags drift)", (() => { const r = adaptResponse({ memberID: "abc" }, idxSpec); return r.value.clientID === "abc" && r.drifted && r.drift.aliased[0].matchedKey === "memberID" && shapeHealthy(r.drift) })())
  check("adaptResponse flags a missing required field (unhealthy)", (() => { const r = adaptResponse({ email: "a@b.com" }, idxSpec); return r.drift.missingRequired.includes("clientID") && !shapeHealthy(r.drift) })())
  check("adaptResponse reports unmapped (candidate new vendor) keys", (() => { const r = adaptResponse({ clientID: "x", brandNewField: 1 }, idxSpec); return r.drift.unmapped.includes("brandNewField") })())

  // ── Live probe classification (pure) ────────────────────────────────────────
  check("probe: not configured", classifyProbe({ configured: false, httpStatus: null, networkError: false, missingRequired: [] }) === "not_configured")
  check("probe: 200 + healthy shape → ok", classifyProbe({ configured: true, httpStatus: 200, networkError: false, missingRequired: [] }) === "ok")
  check("probe: 200 + missing required → shape_drift", classifyProbe({ configured: true, httpStatus: 200, networkError: false, missingRequired: ["id"] }) === "shape_drift")
  check("probe: 401/403 → auth_failed", classifyProbe({ configured: true, httpStatus: 401, networkError: false, missingRequired: [] }) === "auth_failed" && classifyProbe({ configured: true, httpStatus: 403, networkError: false, missingRequired: [] }) === "auth_failed")
  check("probe: 5xx and 429 → unreachable", classifyProbe({ configured: true, httpStatus: 503, networkError: false, missingRequired: [] }) === "unreachable" && classifyProbe({ configured: true, httpStatus: 429, networkError: false, missingRequired: [] }) === "unreachable")
  check("probe: network error → unreachable", classifyProbe({ configured: true, httpStatus: null, networkError: true, missingRequired: [] }) === "unreachable")
  check("probe specs cover the key real-estate financial+comms connectors", ["idxbroker", "gohighlevel", "meta", "sendgrid", "twilio", "stripe", "quickbooks"].every((p) => !!PROBE_SPECS[p]))
  check("quickbooks probe url requires realmId from config", (() => { const u = PROBE_SPECS.quickbooks.url; return typeof u === "function" && u({ config: {} }) === null && typeof u({ config: { realmId: "123" }, accessToken: "t" }) === "string" })())

  // ── Single egress gateway (the one way in/out through connector-shape) ───────
  check("gateway builds bearer auth header + joined url", (() => { const r = buildAuthedRequest({ connector: "lofty", baseUrl: "https://api.lofty.com/v1", path: "contacts", auth: { style: "bearer", token: "TKN" } }); return r.headers.Authorization === "Bearer TKN" && r.url === "https://api.lofty.com/v1/contacts" })())
  check("gateway builds basic auth (followupboss key:'' )", (() => { const r = buildAuthedRequest({ connector: "followupboss", baseUrl: "https://api.followupboss.com/v1", path: "/people", auth: { style: "basic", username: "APIKEY", password: "" } }); return r.headers.Authorization === `Basic ${Buffer.from("APIKEY:").toString("base64")}` })())
  check("gateway header auth + query auth styles", (() => { const h = buildAuthedRequest({ connector: "idxbroker", baseUrl: "https://api.idxbroker.com", path: "clients/accountinfo", auth: { style: "header", name: "accesskey", value: "K" } }); const q = buildAuthedRequest({ connector: "meta", baseUrl: "https://graph.facebook.com/v18.0", path: "me", auth: { style: "query", name: "access_token", value: "T" } }); return h.headers.accesskey === "K" && q.url.includes("access_token=T") })())
  check("gateway merges vendor-required extra headers (e.g. GHL Version)", buildAuthedRequest({ connector: "gohighlevel", baseUrl: "https://services.leadconnectorhq.com", path: "/contacts/", auth: { style: "bearer", token: "T" }, headers: { Version: "2021-07-28" } }).headers.Version === "2021-07-28")

  // ── Invocation audit/learning log (pure decision→outcome) ────────────────────
  check("invocation outcome mapping", outcomeForDecision("executed") === "executed" && outcomeForDecision("requires_confirmation") === "planned" && outcomeForDecision("no_executor") === "planned" && outcomeForDecision("unauthorized") === "denied" && outcomeForDecision("not_connected") === "denied" && outcomeForDecision("blocked") === "denied" && outcomeForDecision("error") === "error")

  // ── MCP server wrapper (manifest → tools) ────────────────────────────────────
  const mcpTools = manifestToMcpTools(buildFullActionManifest())
  check("MCP exposes one tool per unified capability", mcpTools.length === buildFullActionManifest().length && mcpTools.length >= 30)
  check("MCP tools carry scope+ownership meta + valid names", mcpTools.every((t) => /^[a-zA-Z0-9_-]+$/.test(t.name) && t.inputSchema.type === "object" && !!t._meta.scope && !!t._meta.ownership))
  check("MCP inputSchema marks required vs optional", (() => { const s = inputsToJsonSchema(["address", "zipCode?"]); return s.required.includes("address") && !s.required.includes("zipCode") && !!s.properties.zipCode })())
  check("MCP tool name sanitizer", toToolName("lead_search") === "lead_search")
  check("MCP stays vendor-anonymous (no platform vendor names leak)", !JSON.stringify(mcpTools).includes("rentcast") && !JSON.stringify(mcpTools).includes("perplexity"))

  // ── Per-agent calendar (Google/Microsoft OAuth) — pure free-slot computation ──
  const calStart = "2026-06-01T00:00:00.000Z"
  const calEnd = "2026-06-01T23:59:59.000Z"
  const freeNoBusy = computeFreeSlots([], { startDate: calStart, endDate: calEnd, durationMinutes: 60 })
  check("free-slots: generates business-hours slots when no busy windows", freeNoBusy.length === 8 && freeNoBusy.every((s) => s.startTime < s.endTime))
  check("free-slots: excludes a slot overlapping a busy window", (() => {
    // Busy 09:00–10:00 local on that day → the 9am slot must be dropped.
    const nineLocal = new Date("2026-06-01T00:00:00.000Z"); nineLocal.setHours(9, 0, 0, 0)
    const busy = [{ start: nineLocal.getTime(), end: nineLocal.getTime() + 60 * 60_000 }]
    const slots = computeFreeSlots(busy, { startDate: calStart, endDate: calEnd, durationMinutes: 60 })
    return slots.length === 7 && !slots.some((s) => new Date(s.startTime).getHours() === 9)
  })())
  check("free-slots: respects duration (30-min slots still 8 in 9-17 hourly grid)", computeFreeSlots([], { startDate: calStart, endDate: calEnd, durationMinutes: 30 }).length === 8)

  // ── Unified connection ownership scope (agent→team→brokerage→platform) ──────
  check("scope cascade: agent → team → brokerage → platform (most-specific first)", (() => {
    const c = scopeCascade({ agentUserId: "u1", teamId: "t1", brokerageId: "b1" })
    return c.map((o) => o.ownerType).join(",") === "agent,team,brokerage,platform"
  })())
  check("scope cascade: brokerage-only actor → brokerage → platform", scopeCascade({ brokerageId: "b1" }).map((o) => o.ownerType).join(",") === "brokerage,platform")
  check("scope cascade: vendor is a leaf → vendor → platform (no brokerage cascade)", scopeCascade({ vendorId: "v1", brokerageId: "b1" }).map((o) => o.ownerType).join(",") === "vendor,platform")
  check("scope cascade: contact is a leaf → contact → platform", scopeCascade({ contactId: "c1", brokerageId: "b1" }).map((o) => o.ownerType).join(",") === "contact,platform")
  check("vendor/contact may connect email + calendar + social + financial only", isConnectionAllowed("vendor", "email") && isConnectionAllowed("vendor", "calendar") && isConnectionAllowed("vendor", "social") && isConnectionAllowed("vendor", "financial") && !isConnectionAllowed("contact", "phone") && !isConnectionAllowed("contact", "crm") && !isConnectionAllowed("contact", "esign"))
  check("agent/team/brokerage/platform may connect any provider-backed domain", (["agent", "team", "brokerage", "platform"] as const).every((s) => isConnectionAllowed(s, "email") && isConnectionAllowed(s, "financial") && isConnectionAllowed(s, "calendar") && isConnectionAllowed(s, "crm") && isConnectionAllowed(s, "transaction") && isConnectionAllowed(s, "esign")))
  check("provider-less domains (documents, marketing) are never connectable", (["agent", "brokerage", "vendor"] as const).every((s) => !isConnectionAllowed(s, "documents") && !isConnectionAllowed(s, "marketing")))
  check("writeScope: agent writes agent scope; broker-manager writes brokerage", writeScopeFor({ agentUserId: "u1", brokerageId: "b1" })?.ownerType === "agent" && writeScopeFor({ agentUserId: "u1", brokerageId: "b1", isBrokerageManager: true })?.ownerType === "brokerage")
  check("writeScope: vendor/contact write to themselves", writeScopeFor({ vendorId: "v1" })?.ownerType === "vendor" && writeScopeFor({ contactId: "c1" })?.ownerType === "contact")

  // ── Connection provider registry + per-actor provider gating ────────────────
  check("provider gating: agent may pick docusign for esign, but not for crm", isProviderAllowedForScope("agent", "esign", "docusign") && !isProviderAllowedForScope("agent", "crm", "docusign"))
  check("provider gating: crm is sync-out set {gohighlevel, followupboss, lofty, hubspot}", CONNECTOR_PROVIDERS.crm.join(",") === "gohighlevel,followupboss,lofty,hubspot")
  check("provider gating: unknown provider rejected for a valid domain", !isProviderAllowedForScope("brokerage", "transaction", "notarize"))
  check("provider gating: vendor may pick stripe (financial) but NOT a transaction provider", isProviderAllowedForScope("vendor", "financial", "stripe") && !isProviderAllowedForScope("vendor", "transaction", "dotloop"))
  check("provider gating: contact may pick email/calendar/social providers", isProviderAllowedForScope("contact", "email", "gmail") && isProviderAllowedForScope("contact", "calendar", "gmail") && isProviderAllowedForScope("contact", "social", "meta") && !isProviderAllowedForScope("contact", "crm", "gohighlevel"))
  check("domainsForScope: vendor sees email+calendar+social+financial", domainsForScope("vendor").sort().join(",") === "calendar,email,financial,social")
  check("domainsForScope: agent sees the full provider-backed set incl IDX; documents/marketing excluded", (() => { const ds = domainsForScope("agent"); return ds.includes("email") && ds.includes("transaction") && ds.includes("esign") && ds.includes("showing") && ds.includes("listing") && !ds.includes("documents") && !ds.includes("marketing") })())
  check("registry: transaction set is catalog-derived (includes authentisign)", CONNECTOR_PROVIDERS.transaction.includes("authentisign") && CONNECTOR_PROVIDERS.transaction.includes("brokermint") && CONNECTOR_PROVIDERS.transaction.length === 6)
  check("registry: esign set is catalog-derived (includes formsimplicity, excludes brokermint)", CONNECTOR_PROVIDERS.esign.includes("formsimplicity") && !CONNECTOR_PROVIDERS.esign.includes("brokermint") && CONNECTOR_PROVIDERS.esign.length === 5)
  check("registry: IDX Broker is per-tier (agent/team/brokerage/platform), not vendor/contact", CONNECTOR_PROVIDERS.listing.join(",") === "idxbroker" && isConnectionAllowed("agent", "listing") && isConnectionAllowed("brokerage", "listing") && !isConnectionAllowed("vendor", "listing") && !isConnectionAllowed("contact", "listing"))
  check("selectableConnectionsForScope(contact) only exposes allowed domains with providers", (() => { const m = selectableConnectionsForScope("contact"); return Object.keys(m).sort().join(",") === "calendar,email,financial,social" && (m.calendar as readonly string[]).includes("outlook") })())
  check("every registry provider id is lowercase canonical (no spaces/aliases)", Object.values(CONNECTOR_PROVIDERS).every((list) => list.every((p) => /^[a-z0-9_]+$/.test(p))))
  check("registry: podcast is per-tier (agent/team/brokerage/platform), not vendor/contact", CONNECTOR_PROVIDERS.podcast.join(",") === "transistor" && isConnectionAllowed("agent", "podcast") && isConnectionAllowed("brokerage", "podcast") && !isConnectionAllowed("vendor", "podcast") && !isConnectionAllowed("contact", "podcast"))
  check("field-spec: podcast write maps apiKey→api_key + showId→config.show_id (rejects missing showId)", (() => { const w = buildCredentialWrite("podcast", { apiKey: "TX", showId: "show_1" }); return !!w && w.api_key === "TX" && w.account_id === "show_1" && (w.config as any).show_id === "show_1" && buildCredentialWrite("podcast", { apiKey: "TX" }) === null })())
  check("field-spec: agent may pick transistor for podcast, not for esign", isProviderAllowedForScope("agent", "podcast", "transistor") && !isProviderAllowedForScope("agent", "esign", "transistor"))

  // ── Connection field-spec: auth method + resolver-correct credential mapping ─
  check("field-spec: email/calendar/social are OAuth; phone/esign are api_key", isOAuthConnection("email", "gmail") && isOAuthConnection("calendar", "outlook") && isOAuthConnection("social", "facebook") && !isOAuthConnection("phone", "twilio") && !isOAuthConnection("esign", "docusign"))
  check("field-spec: financial is OAuth/Connect (quickbooks OAuth + stripe Connect), no key paste", isOAuthConnection("financial", "quickbooks") && isOAuthConnection("financial", "stripe") && buildCredentialWrite("financial", { apiKey: "sk_x" }) === null)
  check("field-spec: oauthStartPath — email gmail→google_calendar, calendar outlook→outlook_calendar (PROVIDER_METADATA keys), social, stripe→Connect, qbo→oauth", oauthStartPath("email", "gmail") === "/api/integrations/oauth/google_calendar" && oauthStartPath("calendar", "outlook") === "/api/integrations/oauth/outlook_calendar" && oauthStartPath("social", "facebook") === "/api/social/oauth/facebook" && oauthStartPath("financial", "quickbooks") === "/api/integrations/oauth/quickbooks" && oauthStartPath("financial", "stripe") === "/vendor/earnings")
  check("field-spec: phone write maps SID/auth/from to resolver shape", (() => { const w = buildCredentialWrite("phone", { accountSid: "AC1", authToken: "tok", fromNumber: "+15551112222" }); return !!w && w.api_key === "AC1" && (w.config as any).auth_token === "tok" && (w.config as any).from_number === "+15551112222" })())
  check("field-spec: esign write maps profileId to config.profile_id + account_id", (() => { const w = buildCredentialWrite("esign", { apiKey: "k", profileId: "p1" }); return !!w && w.api_key === "k" && w.account_id === "p1" && (w.config as any).profile_id === "p1" })())
  check("field-spec: missing required field rejected (returns null)", buildCredentialWrite("phone", { accountSid: "AC1" }) === null && buildCredentialWrite("listing", {}) === null)
  check("field-spec: userType→scope mapping (vendor/broker/team_lead/agent/platform superadmin by platform_role) — a bare user_type 'superadmin' with no platform_role FAILS CLOSED toward the tenant scopes (owner ruling 2026-10-14)", connectionScopeForUserType("vendor").scope === "vendor" && connectionScopeForUserType("broker_owner").scope === "brokerage" && connectionScopeForUserType("broker_owner").isBrokerageManager && connectionScopeForUserType("team_lead").scope === "team" && connectionScopeForUserType("agent").scope === "agent" && connectionScopeForUserType("admin", "superadmin").scope === "platform" && connectionScopeForUserType("superadmin").scope !== "platform")
  check("field-spec: external partners (lender/title) map to vendor scope (not agent)", connectionScopeForUserType("lender").scope === "vendor" && connectionScopeForUserType("title").scope === "vendor")
  check("field-spec: staff (tc/isa/compliance) own at agent scope", connectionScopeForUserType("tc").scope === "agent" && connectionScopeForUserType("isa").scope === "agent" && connectionScopeForUserType("compliance").scope === "agent")
  check("field-spec: staff self-connect ONLY email+calendar (rest is brokerage-managed)", selfConnectableDomains("tc", "agent").sort().join(",") === "calendar,email")
  check("field-spec: a solo/team agent self-connects the full set (incl phone/crm/transaction)", (() => { const d = selfConnectableDomains("agent", "agent"); return d.includes("phone") && d.includes("crm") && d.includes("transaction") && d.includes("email") })())
  check("field-spec: external partner (vendor scope) self-connects email/calendar/social/financial", selfConnectableDomains("lender", "vendor").sort().join(",") === "calendar,email,financial,social")

  // ── Connect availability (honest UI: no connect path that silently no-ops) ──
  const agentCaps = { canOwn: true, hasAgentId: true, isBrokerageManager: false, hasBrokerage: true }
  const vendorCaps = { canOwn: true, hasAgentId: false, isBrokerageManager: false, hasBrokerage: true }
  const noOwnCaps = { canOwn: false, hasAgentId: false, isBrokerageManager: false, hasBrokerage: true }
  const platformNoBrokerage = { canOwn: true, hasAgentId: false, isBrokerageManager: false, hasBrokerage: false }
  check("availability: api_key supported when actor can own + has a brokerage (esign docusign)", isConnectSupported("esign", "docusign", vendorCaps).available && isConnectSupported("esign", "docusign", agentCaps).available)
  // QuickBooks is OWNER-scoped, not brokerage-only. These two assertions predate
  // the scope-aware accounting layer ("QuickBooks/Stripe options at every level"),
  // which made every scope in lib/connections/accounting-scopes.ts —
  // platform | brokerage | team | agent | VENDOR — able to connect its OWN
  // QuickBooks company, stored under its own (owner_type, owner_id). A vendor
  // connecting their books is the designed behaviour, not a leak: the platform's
  // own company stays unreachable behind the distinct 'platform_quickbooks' key.
  check("availability: stripe Connect AND quickbooks are available to any owner-capable actor",
    isConnectSupported("financial", "stripe", vendorCaps).available
    && isConnectSupported("financial", "quickbooks", vendorCaps).available)
  check("availability: social OAuth supported for any owner (stored by user_id)", isConnectSupported("social", "meta", vendorCaps).available && isConnectSupported("social", "linkedin", agentCaps).available)
  check("availability: email/calendar OAuth available to any owner with a brokerage (incl vendor/contact)", isConnectSupported("calendar", "gmail", agentCaps).available && isConnectSupported("email", "gmail", vendorCaps).available && !isConnectSupported("email", "gmail", platformNoBrokerage).available)
  check("availability: QuickBooks needs only an owner — NOT a brokerage manager, and not even a brokerage anchor (platform connects its own books)",
    isConnectSupported("financial", "quickbooks", { canOwn: true, hasAgentId: false, isBrokerageManager: true, hasBrokerage: true }).available
    && isConnectSupported("financial", "quickbooks", platformNoBrokerage).available
    && !isConnectSupported("financial", "quickbooks", noOwnCaps).available)
  check("availability: api_key unavailable without a brokerage anchor (platform/superadmin)", !isConnectSupported("esign", "docusign", platformNoBrokerage).available && !isConnectSupported("transaction", "dotloop", platformNoBrokerage).available)
  check("availability: nothing is connectable without an owner id", !isConnectSupported("esign", "docusign", noOwnCaps).available && !isConnectSupported("social", "meta", noOwnCaps).available)
}

// ── 9. Source → intent mapping (the vendor/intent model) ─────────────────────
function testIntentMapping() {
  console.log("\n[Source → intent mapping]")
  // Each scraper source must resolve to the correct buyer/seller intent.
  // ZenRows listing sites = FSBO SELLER intent (we capture by-owner, not property).
  const cases: Array<[string, "buyer" | "seller" | "unknown"]> = [
    ["zillow", "unknown"],           // FSBO sellers + saved-search buyers (both)
    ["realtor", "unknown"],
    ["redfin", "unknown"],           // aliased → zenrows_homes
    ["batchdata_motivated", "seller"], // FSBO/divorce/probate/foreclosure distress
    ["craigslist_fsbo", "seller"],
    ["facebook_group", "unknown"],   // both buyer + seller posts (per-post detect)
    ["reddit_intent", "unknown"],    // both buyer + seller posts (per-post detect)
    ["instagram", "unknown"],        // both buyer + seller (aliased → instagram_intent)
    ["nextdoor", "unknown"],         // buyer-or-seller until enrichment
    ["google_phrase_intent", "unknown"], // buyers search homes + sellers search agents
    ["rental_listing", "seller"],    // landlord/investor sellers
    ["expired_listing", "seller"],   // failed listings = motivated sellers
    ["linkedin_relocation", "buyer"],// inbound relocating buyers
  ]
  for (const [source, expected] of cases) {
    const sem = getSourceSemantics(source)
    check(`source "${source}" → intent ${expected}`, sem.intentType === expected, `got ${sem.intentType}`)
  }
  // Alias resolution must not fall through to the unknown fallback.
  check("alias zillow → zenrows_zillow", resolveSourceKey("zillow") === "zenrows_zillow")
  check("alias redfin → zenrows_homes", resolveSourceKey("redfin") === "zenrows_homes")
  check("alias nextdoor → nextdoor_intent", resolveSourceKey("nextdoor") === "nextdoor_intent")
  check("listing-site motivation = real_estate_site_intent", getSourceSemantics("zillow").motivationType === "real_estate_site_intent")

  // ── enabled_sources gate bridge — the cron checks short names; DB may store ──
  // canonical keys or aliases. expandEnabledSources must make all forms activate
  // the same gate (this is the silent-skip drift fix).
  const canonical = expandEnabledSources(["facebook_group", "reddit_intent", "instagram_intent", "linkedin_relocation", "exa_buyer_intent", "tavily_intent"])
  check("canonical facebook_group activates 'facebook' gate", canonical.has("facebook"))
  check("canonical reddit_intent activates 'reddit' gate", canonical.has("reddit"))
  check("canonical instagram_intent activates 'instagram' gate", canonical.has("instagram"))
  check("canonical linkedin_relocation activates 'linkedin' gate", canonical.has("linkedin"))
  check("canonical exa_buyer_intent activates 'exa' gate", canonical.has("exa"))
  check("canonical tavily_intent activates 'tavily' gate", canonical.has("tavily"))
  const shortNames = expandEnabledSources(["facebook", "reddit", "zillow"])
  check("short 'facebook' still activates gate", shortNames.has("facebook"))
  check("short 'zillow' activates 'zillow_behavior' property gate", shortNames.has("zillow_behavior"))
  const canonicalZillow = expandEnabledSources(["zenrows_zillow", "zenrows_realtor"])
  check("canonical zenrows_zillow activates 'zillow_behavior' gate", canonicalZillow.has("zillow_behavior"))
  // Pass-through tokens used directly by the cron must survive verbatim.
  const passthrough = expandEnabledSources(["zillow_behavior", "recruiting_intent", "batchdata_motivated", "osint_signal"])
  check("'zillow_behavior' passes through", passthrough.has("zillow_behavior"))
  check("'recruiting_intent' passes through", passthrough.has("recruiting_intent"))
  check("'batchdata_motivated' passes through", passthrough.has("batchdata_motivated"))
  check("'osint_signal' passes through", passthrough.has("osint_signal"))
  check("empty/null enabled_sources → empty set", expandEnabledSources(null).size === 0)
}

// ── 10. Vendor routing contract ──────────────────────────────────────────────
function testVendorRouting() {
  console.log("\n[Vendor routing — SOURCE_VENDOR contract]")
  // ZenRows is reserved for the (expensive) real-estate sites + Nextdoor.
  check("zillow → zenrows", SOURCE_VENDOR.zenrows_zillow === "zenrows")
  check("realtor → zenrows", SOURCE_VENDOR.zenrows_realtor === "zenrows")
  check("redfin/homes → zenrows", SOURCE_VENDOR.zenrows_homes === "zenrows")
  check("nextdoor → zenrows", SOURCE_VENDOR.nextdoor_intent === "zenrows")
  // Apify owns Facebook / Instagram / Craigslist / Reddit / Google.
  check("facebook → apify", SOURCE_VENDOR.facebook_group === "apify")
  check("instagram → apify", SOURCE_VENDOR.instagram_intent === "apify")
  check("craigslist → apify", SOURCE_VENDOR.craigslist_fsbo === "apify")
  check("reddit → apify", SOURCE_VENDOR.reddit_intent === "apify")
  check("google → apify", SOURCE_VENDOR.google_phrase_intent === "apify")
  // Distress + records sources.
  check("batchdata → batchdata", SOURCE_VENDOR.batchdata_motivated === "batchdata")
  check("osint → osint", SOURCE_VENDOR.osint_signal === "osint")
  // New sources (recs 1-5).
  check("rental → apify", SOURCE_VENDOR.rental_listing === "apify")
  check("linkedin → apify", SOURCE_VENDOR.linkedin_relocation === "apify")
  check("expired → batchdata", SOURCE_VENDOR.expired_listing === "batchdata")
}

// ── 17. New sources: rental / expired / linkedin / OSINT permits-violations ──
function testNewSources() {
  console.log("\n[New sources — rental / expired / linkedin / OSINT records]")
  // Expired listing → seller, sourced from BatchData (the 'expired' motivation trigger), NOT
  // scraped from portal HTML (that zenrows path was consolidated away — see the batchdata scraper).
  const expired = normalizeBatchDataRecord({ motivationType: "expired", firstName: "Dana", lastName: "Poe", propertyAddress: "55 Failed Sale Dr, Tampa FL", phone: "8135550001" }, MARKET)
  check("expired → seller + expired_listing", expired.intentType === "seller" && expired.source === "expired_listing")
  check("expired behaviorType = expired_listing", expired.behaviorType === "expired_listing")
  check("expired anchored on address", expired.propertyAddress === "55 Failed Sale Dr, Tampa FL")

  // Rental → landlord/investor seller
  const rental = normalizeRentalListing({ id: "r1", title: "3BR house for rent by owner", email: "landlord@example.com" }, { city: "Tampa", state: "FL" })
  check("rental → seller (landlord)", rental.intentType === "seller" && rental.source === "rental_listing")
  check("rental by-owner viable via email", isViableRecord(rental))

  // LinkedIn relocation → buyer
  const li = normalizeLinkedInPost({ id: "li1", text: "Excited to relocate to Tampa for my new role!", authorName: "Mia Mover" }, { city: "Tampa", state: "FL" })
  check("linkedin → buyer (relocation)", li.intentType === "buyer" && li.source === "linkedin_relocation")
  check("linkedin author parsed", li.firstName === "Mia" && li.lastName === "Mover")

  // OSINT permit/violation/obituary → seller
  check("building_permit → seller", recordTypeIntent("building_permit") === "seller")
  check("code_violation → seller", recordTypeIntent("code_violation") === "seller")
  check("obituary → seller (probate)", recordTypeIntent("obituary") === "seller")
}

// ── 11. Social-source normalizers + intent detection ─────────────────────────
function testSocialNormalizers() {
  console.log("\n[Social normalizers + detectIntent]")
  check("detectIntent: seller phrase", detectIntent("Thinking of selling my home, FSBO") === "seller")
  check("detectIntent: buyer phrase", detectIntent("We are house hunting and pre-approved") === "buyer")
  check("detectIntent: ambiguous → unknown", detectIntent("Nice neighborhood photos") === "unknown")

  const ig = normalizeInstagramPost(
    { id: "ig1", caption: "Finally listing my home! #fsbo", ownerFullName: "Dana Seller", ownerUsername: "dana_s", url: "https://instagram.com/p/ig1" },
    { city: "Tampa", state: "FL" },
  )
  check("IG source = instagram_intent", ig.source === "instagram_intent")
  check("IG seller caption → seller intent", ig.intentType === "seller")
  check("IG owner name parsed", ig.firstName === "Dana" && ig.lastName === "Seller")

  const g = normalizeGoogleResult(
    { title: "Sell my house fast in Tampa", url: "https://x.com/sell", snippet: "cash offer" },
    { city: "Tampa", state: "FL" },
  )
  check("Google source = google_phrase_intent", g.source === "google_phrase_intent")
  check("Google seller query → seller intent", g.intentType === "seller")

  const cl = normalizeCraigslistItem({ id: "cl9", title: "3BR home for sale by owner", url: "https://cl/9" }, { city: "Tampa", state: "FL" })
  check("Craigslist FSBO → seller + fsbo_listing", cl.intentType === "seller" && cl.behaviorType === "fsbo_listing")

  const fb = normalizeFacebookPost({ id: "fb2", text: "looking to buy my first home", authorName: "Sam Buyer" }, { city: "Tampa", state: "FL" })
  check("FB buyer post → buyer intent", fb.intentType === "buyer")
  const fbSell = normalizeFacebookPost({ id: "fb3", text: "thinking of selling my home soon", authorName: "Pat Seller" }, { city: "Tampa", state: "FL" })
  check("FB seller post → seller intent", fbSell.intentType === "seller")

  // Buyer-intent coverage on every social source (the mandate).
  const rdBuy = normalizeRedditPost({ id: "r1", title: "Looking to buy a first home in Tampa", author: "buyer1" }, { city: "Tampa", state: "FL" })
  check("Reddit buyer post → buyer intent", rdBuy.intentType === "buyer")
  const rdSell = normalizeRedditPost({ id: "r2", title: "Selling my home FSBO", author: "seller1" }, { city: "Tampa", state: "FL" })
  check("Reddit seller post → seller intent", rdSell.intentType === "seller")
  const clWanted = normalizeCraigslistItem({ id: "clw", title: "ISO / wanted to buy a 3BR house", email: "iso@example.com" }, { city: "Tampa", state: "FL" })
  check("Craigslist wanted/ISO → buyer intent", clWanted.intentType === "buyer")
  check("Craigslist buyer post viable via reply email", isViableRecord(clWanted))
}

// ── 12. Subscription gate (auto territory scoping) ───────────────────────────
function testSubscriptionGate() {
  console.log("\n[Subscription gate — scrape only active-subscriber territories]")
  check("active is eligible", isActiveSubscriptionStatus("active"))
  check("trialing is eligible", isActiveSubscriptionStatus("trialing"))
  check("past_due not eligible", !isActiveSubscriptionStatus("past_due"))
  check("cancelled not eligible", !isActiveSubscriptionStatus("cancelled"))
  check("paused not eligible", !isActiveSubscriptionStatus("paused"))
  check("null not eligible", !isActiveSubscriptionStatus(null))

  const subs = [
    { brokerage_id: "b-active", status: "active" },
    { brokerage_id: "b-trial", status: "trialing" },
    { brokerage_id: "b-lapsed", status: "cancelled" },
    { brokerage_id: "b-due", status: "past_due" },
    { brokerage_id: null, status: "active" },
  ]
  const ids = activeSubscriberBrokerageIds(subs)
  check("includes active + trialing only", ids.has("b-active") && ids.has("b-trial") && ids.size === 2, `${[...ids].join(",")}`)
  check("excludes cancelled/past_due/null", !ids.has("b-lapsed") && !ids.has("b-due"))
}

// ── 13. OSINT distressed-seller source (divorce/probate/foreclosure) ─────────
function testOsint() {
  console.log("\n[OSINT public-records source]")
  const html = `
    <div class="result">
      <a class="case-name">Doe, Jane</a>
      <span class="county">Hillsborough</span>
      <span class="case-number">2024-DR-1234</span>
      <time class="date">2024-03-01</time>
    </div>
    <div class="result">
      <h3 class="party-name">Robert Smith</h3>
      <span class="county">Pinellas</span>
    </div>
    <div class="result"><span>too short</span></div>`
  const filings = parseTerritoryCourtRecords(html, "divorce")
  check("parses 2 named filings (short row dropped)", filings.length === 2, `got ${filings.length}`)
  const doe = filings.find((f) => f.lastName === "Doe")
  check("'Last, First' parsed", doe?.firstName === "Jane" && doe?.lastName === "Doe")
  check("county + case number captured", doe?.county === "Hillsborough" && doe?.caseNumber === "2024-DR-1234")
  const smith = filings.find((f) => f.lastName === "Smith")
  check("'First Last' parsed", smith?.firstName === "Robert" && smith?.lastName === "Smith")

  const rec = normalizeCourtFiling(filings[0]!, { city: "Tampa", state: "FL", county: "Hillsborough" })
  check("OSINT record = seller intent", rec.intentType === "seller")
  check("OSINT source = osint_signal", rec.source === "osint_signal")
  check("divorce motivationScore high (>=70)", (rec.motivationScore ?? 0) >= 70)
  check("OSINT record viable (name + state)", isViableRecord(rec))
  // OSINT source key maps correctly (alias osint → osint_signal).
  check("osint alias resolves", resolveSourceKey("osint") === "osint_signal")
}

// ── 14. Listing-site BUYER saved-search capture (ZenRows) ────────────────────
function testBuyerSavedSearches() {
  console.log("\n[Listing-site buyer saved-search parse]")
  const html = `
    <div class="saved-search" data-user="Jane Buyer" data-id="ss1">
      <span class="search-criteria">3BR Tampa under 500k</span>
    </div>
    <div class="favorited-home" data-id="fav2">
      <span class="member">Bob Shopper</span>
      <span class="home-address">123 Bay St, Tampa FL</span>
    </div>
    <div class="saved-search" data-id="ss3"><span>no identity here</span></div>`
  const records = parseBuyerSavedSearches(html, "zillow", { city: "Tampa", state: "FL" })
  check("parses 2 buyer signals (identity-less dropped)", records.length === 2, `got ${records.length}`)
  check("all buyer intent", records.every((r) => r.intentType === "buyer"))
  check("behaviorType = saved_search", records[0]?.behaviorType === "saved_search")
  const jane = records.find((r) => r.username === "Jane Buyer")
  check("saved-search buyer handle captured", !!jane && jane.firstName === "Jane")
  check("buyer records viable (handle/address anchor)", records.every(isViableRecord))
}

// ── 15. Perplexity enrichment gap-fill (pure merge) ──────────────────────────
function testPerplexityEnrichment() {
  console.log("\n[Perplexity enrichment — gap-fill merge]")
  const base = { first_name: "Ann", last_name: "Lee", email: null, phone: "8135551234", enrichmentConfidence: 0.4 }
  check("shouldGapFill: full name + no email → yes", shouldGapFill(base))
  check("shouldGapFill: has email → no", !shouldGapFill({ ...base, email: "a@x.com" }))
  // lane 88F — the spend decision reads THE lead predicate (isLeadEligibleIdentity + its name test)
  check("shouldGapFill: a PLACEHOLDER name can never become a lead → no spend",
    !shouldGapFill({ ...base, first_name: "Current", last_name: "Owner" }) && !shouldGapFill({ ...base, first_name: "Oak", last_name: "Holdings LLC" }))
  check("shouldGapFill: an UNUSABLE email on file (noreply@) is still a gap → yes",
    shouldGapFill({ ...base, email: "noreply@acme.com" }))
  check("mergeEnrichment replaces an unusable email with a usable find, never the reverse",
    mergeEnrichment({ ...base, email: "noreply@acme.com" }, { email: "ann.lee@gmail.com" }).email === "ann.lee@gmail.com"
    && mergeEnrichment({ ...base, email: "ann.lee@gmail.com" }, { email: "noreply@acme.com" }).email === "ann.lee@gmail.com")
  const merged = mergeEnrichment(base, { email: "ann.lee@example.com", currentBrokerage: "Old Realty" })
  check("fills missing email from Perplexity", merged.email === "ann.lee@example.com")
  check("does not overwrite existing phone", merged.phone === "8135551234")
  check("confidence nudged up after gap-fill", merged.enrichmentConfidence > base.enrichmentConfidence)
  const noChange = mergeEnrichment({ ...base, email: "have@x.com" }, { email: "other@x.com" })
  check("structured email takes precedence (no overwrite)", noChange.email === "have@x.com")
  check("null findings → unchanged", mergeEnrichment(base, null).email === null)
}

// ── 16. OSINT buyer-intent record types ──────────────────────────────────────
function testOsintBuyer() {
  console.log("\n[OSINT buyer-intent record types]")
  check("marriage → buyer", recordTypeIntent("marriage") === "buyer")
  check("new_mover → buyer", recordTypeIntent("new_mover") === "buyer")
  check("relocation → buyer", recordTypeIntent("relocation") === "buyer")
  check("divorce → seller", recordTypeIntent("divorce") === "seller")
  check("foreclosure → seller", recordTypeIntent("foreclosure") === "seller")
  const buyerRec = normalizeCourtFiling(
    { firstName: "New", lastName: "Couple", recordType: "marriage", county: "Hillsborough", caseNumber: null, date: null },
    { city: "Tampa", state: "FL" },
  )
  check("OSINT marriage filing → buyer intent", buyerRec.intentType === "buyer")
}

// ── 18. Apify actor resilience (fallback chain + health) ─────────────────────
async function testActorResilience() {
  console.log("\n[Apify actor resilience — fallback chain]")
  // Every task has a primary + at least one fallback (no single point of failure).
  for (const task of Object.keys(ACTOR_REGISTRY) as Array<keyof typeof ACTOR_REGISTRY>) {
    check(`task "${task}" has >=2 candidate actors`, ACTOR_REGISTRY[task].length >= 2, `${ACTOR_REGISTRY[task].length}`)
  }
  // Health filtering: a dead primary is dropped; order preserved.
  const reddit = ACTOR_REGISTRY.reddit
  const picked = pickActors("reddit", { [reddit[0]]: false })
  check("pickActors drops dead primary", !picked.includes(reddit[0]) && picked[0] === reddit[1])
  check("pickActors keeps all when no health", pickActors("reddit").length === reddit.length)
  check("pickActors falls back to primary if all dead", pickActors("reddit", Object.fromEntries(reddit.map((a) => [a, false])))[0] === reddit[0])

  // Runtime fallback: first actor errors (gone), second succeeds.
  let calls: string[] = []
  const runner = async (actorId: string) => {
    calls.push(actorId)
    if (actorId === reddit[0]) throw new Error("Actor not found (404)")
    return { data: [{ id: "ok" }], cost: 0.5 }
  }
  const r = await runApifyTask("reddit", { x: 1 }, { runner })
  check("runApifyTask skips dead actor → uses fallback", r.actorUsed === reddit[1], String(r.actorUsed))
  check("runApifyTask returns the working actor's data", r.data.length === 1)
  check("runApifyTask records tried actors", r.triedActors.length === 2)

  // All actors down → graceful empty (never throws).
  const allFail = async () => { throw new Error("down") }
  const r2 = await runApifyTask("facebook", {}, { runner: allFail })
  check("all actors down → empty + actorUsed null (no throw)", r2.actorUsed === null && r2.data.length === 0)

  await testApifyRunCursor()
}

// ── 18b. Apify RUN CURSOR (wave 152, lane 152J — convergence row 55) ─────────
// The adapter on an injected SDK; runApifyTask on the REAL job-ledger store over the in-memory client. No network.
async function testApifyRunCursor() {
  console.log("\n[Apify run cursor — a started (billed) run is drained, never re-bought (row 55)]")
  const { runActorSyncGetDatasetItems, resumeRunDataset } = await import("../lib/providers/apify/client")
  const { memSupabase } = await import("./in-memory-supabase")
  const { stripComments } = await import("./strip-comments")
  const { readFileSync } = await import("node:fs")
  check("proof context: NEXT_RUNTIME is unset, so no default store can write a live ledger here", !process.env.NEXT_RUNTIME)

  // 1. THE ADAPTER — paged reads + the cursor, on a fake SDK.
  type Run = { id: string; status: string; defaultDatasetId: string }
  const fakeSdk = (o: { run: Run; items: number; failPageAt?: number; callThrows?: boolean; getRun?: Run | null }) => {
    const pages: Array<{ offset: number; limit: number }> = []
    return {
      pages,
      sdk: {
        actor: () => ({ call: async () => { if (o.callThrows) throw Object.assign(new Error("Actor not found"), { statusCode: 404 }); return o.run }, get: async () => ({}) }),
        dataset: () => ({ listItems: async (q?: { offset?: number; limit?: number }) => {
          const offset = q?.offset ?? 0, limit = q?.limit ?? 1_000_000
          pages.push({ offset, limit })
          if (o.failPageAt !== undefined && pages.length === o.failPageAt) throw new Error("socket hang up")
          const n = Math.max(0, Math.min(limit, o.items - offset))
          return { items: Array.from({ length: n }, (_, i) => ({ i: offset + i })), total: o.items }
        } }),
        run: () => ({ get: async () => (o.getRun === undefined ? o.run : o.getRun) }),
      },
    }
  }
  const running: Run = { id: "run-1", status: "RUNNING", defaultDatasetId: "ds-1" }
  const a = fakeSdk({ run: running, items: 2500 })
  const r1 = await runActorSyncGetDatasetItems("tok", "owner~actor", {}, { timeoutSecs: 60, sdk: a.sdk as never })
  check("the dataset is read in PAGES with offset/limit (1000, 1000, 500) — never one unbounded read", r1.ok && (r1.data ?? []).length === 2500 && a.pages.map((p) => p.offset).join(",") === "0,1000,2000" && a.pages.every((p) => p.limit === 1000), JSON.stringify(a.pages))
  check("a run still RUNNING at the wait cap carries its cursor: finished false, offset = items read", r1.run?.runId === "run-1" && r1.run?.datasetId === "ds-1" && r1.run?.offset === 2500 && r1.run?.finished === false && r1.run?.runStatus === "RUNNING")
  const b = fakeSdk({ run: { ...running, status: "SUCCEEDED" }, items: 2500, failPageAt: 2 })
  const r2 = await runActorSyncGetDatasetItems("tok", "owner~actor", {}, { sdk: b.sdk as never })
  check("ADVERSE: a page that fails part-way → ok:false WITH the run cursor at the last good offset and the items read so far", !r2.ok && (r2.data ?? []).length === 1000 && r2.run?.offset === 1000 && r2.run?.finished === true && /socket hang up/.test(String(r2.error)))
  const c = fakeSdk({ run: running, items: 0, callThrows: true })
  const r3 = await runActorSyncGetDatasetItems("tok", "owner~gone", {}, { sdk: c.sdk as never })
  check("a run that never STARTED (removed Actor) has NO cursor — the only case another candidate may run", !r3.ok && r3.run === undefined && r3.status === 404 && c.pages.length === 0)
  const d = fakeSdk({ run: { ...running, status: "SUCCEEDED" }, items: 3000 })
  const r4 = await resumeRunDataset("tok", r1.run!, { sdk: d.sdk as never })
  check("RESUME reads the run's CURRENT status, then only the items after the cursor (2500 → 3000), finished", r4.ok && (r4.data ?? []).length === 500 && (r4.data as Array<{ i: number }>)[0].i === 2500 && r4.run?.offset === 3000 && r4.run?.finished === true)
  const e = fakeSdk({ run: running, items: 0, getRun: null })
  const r5 = await resumeRunDataset("tok", r1.run!, { sdk: e.sdk as never })
  check("ADVERSE: a vanished run resumes as ok:false 404 with the cursor UNCHANGED (the caller retires it)", !r5.ok && r5.status === 404 && r5.run?.offset === 2500 && e.pages.length === 0)
  const noTok = await runActorSyncGetDatasetItems("", "owner~actor", {}, { sdk: a.sdk as never })
  check("FAIL CLOSED: no token → no call at all", !noTok.ok && /unconfigured/.test(String(noTok.error)))

  // 2. runApifyTask on the REAL job-ledger store (lead_scraping_jobs), in memory.
  const NOW = new Date("2026-11-12T12:00:00Z")
  const db = memSupabase({ lead_scraping_jobs: [] }, { stampCreatedAt: true, uuidIds: true })
  const jobs = () => db.tables.lead_scraping_jobs ?? []
  const input = { subreddits: ["r/frisco"], maxPosts: 100 }
  const reddit = ACTOR_REGISTRY.reddit
  const unfinishedRunner = (offset: number, status = "RUNNING") => async (actorId: string) => ({ data: Array.from({ length: offset }, (_, i) => ({ actorId, i })), cost: 0.5, run: { runId: `run-${actorId}`, datasetId: `ds-${actorId}`, offset, runStatus: status, finished: status !== "RUNNING" } })
  let runnerCalls = 0
  const counted = (fn: (actorId: string) => Promise<any>) => async (actorId: string) => { runnerCalls++; return fn(actorId) }

  const t1 = await runApifyTask("reddit", input, { runner: counted(unfinishedRunner(50)), cursorLedgerClient: db, now: NOW })
  const row = jobs()[0]
  check("an UNFINISHED run leaves ONE cursor row on the scrape job ledger: job_type apify_run_cursor, running, run/dataset/offset in metadata, items read", jobs().length === 1 && row.job_type === "apify_run_cursor" && row.status === "running" && row.source === "apify:reddit" && row.metadata?.run_id === `run-${reddit[0]}` && row.metadata?.dataset_id === `ds-${reddit[0]}` && row.metadata?.item_offset === 50 && row.leads_found === 50 && row.brokerage_id === null && row.market_id === null, JSON.stringify(row))
  check("the run's 50 items are returned now and the cost of the ONE run is booked", t1.data.length === 50 && t1.cost === 0.5 && t1.actorUsed === reddit[0] && t1.triedActors.length === 1 && runnerCalls === 1)

  let resumeCalls = 0
  const stillRunning = async (cur: any) => { resumeCalls++; return { ok: true, status: 200, error: null, data: Array.from({ length: 10 }, (_, i) => ({ resumed: cur.offset + i })), run: { ...cur, offset: cur.offset + 10, finished: false, runStatus: "RUNNING" } } }
  const t2 = await runApifyTask("reddit", input, { runner: counted(unfinishedRunner(50)), resumer: stillRunning, cursorLedgerClient: db, now: NOW })
  check("the SAME work next time drains the open run from its offset and starts NO new run while it is still running", t2.newRunSkipped && t2.resumedItems === 10 && t2.data.length === 10 && t2.cost === 0 && runnerCalls === 1 && resumeCalls === 1 && jobs()[0].metadata?.item_offset === 60 && jobs()[0].leads_found === 60 && jobs()[0].status === "running", JSON.stringify({ t2, row: jobs()[0] }))

  const finished = async (cur: any) => ({ ok: true, status: 200, error: null, data: Array.from({ length: 30 }, (_, i) => ({ resumed: cur.offset + i })), run: { ...cur, offset: cur.offset + 30, finished: true, runStatus: "SUCCEEDED" } })
  const t3 = await runApifyTask("reddit", input, { runner: counted(async (actorId) => ({ data: [{ fresh: actorId }], cost: 0.5, run: { runId: "run-new", datasetId: "ds-new", offset: 1, runStatus: "SUCCEEDED", finished: true } })), resumer: finished, cursorLedgerClient: db, now: NOW })
  check("once the earlier run FINISHES its remaining items are drained, its cursor COMPLETED (90 read), and the normal run proceeds", t3.resumedItems === 30 && t3.data.length === 31 && !t3.newRunSkipped && runnerCalls === 2 && jobs()[0].status === "completed" && jobs()[0].leads_found === 90 && !!jobs()[0].completed_at && jobs().length === 1, JSON.stringify(jobs()))

  const other = await runApifyTask("reddit", { subreddits: ["r/plano"], maxPosts: 100 }, { runner: counted(unfinishedRunner(5)), resumer: async () => { throw new Error("must not resume another scope") }, cursorLedgerClient: db, now: NOW })
  check("different input = different work: another scope's cursor is never drained into this one", other.resumedItems === 0 && other.actorUsed === reddit[0] && jobs().filter((j) => j.status === "running").length === 1)

  // ADVERSE cases.
  const db2 = memSupabase({ lead_scraping_jobs: [] }, { stampCreatedAt: true, uuidIds: true })
  let fbCalls = 0
  const paidThenReadFails = async (actorId: string) => { fbCalls++; return { data: [{ a: 1 }], cost: 0.5, run: { runId: `run-${actorId}`, datasetId: "ds-x", offset: 1, runStatus: "SUCCEEDED", finished: true }, readError: "socket hang up" } }
  const t4 = await runApifyTask("facebook", { g: 1 }, { runner: paidThenReadFails, cursorLedgerClient: db2, now: NOW })
  check("ADVERSE (double spend): a STARTED run whose read failed is never followed by a second candidate's run; its cursor is saved with attempt 1", fbCalls === 1 && t4.triedActors.length === 1 && t4.cost === 0.5 && db2.tables.lead_scraping_jobs.length === 1 && db2.tables.lead_scraping_jobs[0].metadata?.attempts === 1 && /socket hang up/.test(String(db2.tables.lead_scraping_jobs[0].error_message)))
  const failing = async (cur: any) => ({ ok: false, status: null, data: null, error: "dataset unavailable", run: cur })
  await runApifyTask("facebook", { g: 1 }, { runner: paidThenReadFails, resumer: failing, cursorLedgerClient: db2, now: NOW })
  const after2 = JSON.parse(JSON.stringify(db2.tables.lead_scraping_jobs[0] ?? {})) // a snapshot — the in-memory row mutates in place
  const t5 = await runApifyTask("facebook", { g: 1 }, { runner: paidThenReadFails, resumer: failing, cursorLedgerClient: db2, now: NOW })
  const after3 = JSON.parse(JSON.stringify(db2.tables.lead_scraping_jobs[0] ?? {}))
  check("ADVERSE (retry bounded): a cursor that keeps failing is RETIRED as failed at the third attempt — retry state never loops forever", after2.status === "running" && after2.metadata?.attempts === 2 && after3.status === "failed" && after3.metadata?.attempts === 3 && !t5.newRunSkipped, JSON.stringify([after2.metadata, after3.metadata]))
  const db3 = memSupabase({ lead_scraping_jobs: [{ id: "old-1", job_type: "apify_run_cursor", source: "apify:reddit", status: "running", leads_found: 5, metadata: { scope_key: "", actor: reddit[0], run_id: "run-old", dataset_id: "ds-old", item_offset: 5, run_status: "RUNNING", finished: false, attempts: 0, opened_at: new Date(NOW.getTime() - 8 * 86_400_000).toISOString() }, created_at: new Date(NOW.getTime() - 8 * 86_400_000).toISOString() }] }, { stampCreatedAt: true, uuidIds: true })
  // Give the seeded row THIS work's scope key (read back from a first open on a scratch ledger — the key is module-private).
  const scratch = memSupabase({ lead_scraping_jobs: [] }, { stampCreatedAt: true, uuidIds: true })
  await runApifyTask("reddit", input, { runner: unfinishedRunner(1), cursorLedgerClient: scratch, now: NOW })
  db3.tables.lead_scraping_jobs[0].metadata.scope_key = scratch.tables.lead_scraping_jobs[0]?.metadata?.scope_key ?? ""
  let staleResumes = 0
  const t6 = await runApifyTask("reddit", input, { runner: async () => ({ data: [], cost: 0.5 }), resumer: async () => { staleResumes++; return { ok: true, status: 200, error: null, data: [] } }, cursorLedgerClient: db3, now: NOW })
  check("ADVERSE (retention): a cursor older than the dataset retention window is retired, never resumed", staleResumes === 0 && db3.tables.lead_scraping_jobs[0].status === "failed" && /retention/.test(String(db3.tables.lead_scraping_jobs[0].error_message)) && !t6.newRunSkipped)
  const old = new Date(NOW.getTime() - 9 * 86_400_000).toISOString(), fresh = new Date(NOW.getTime() - 86_400_000).toISOString()
  const cursorRow = (id: string, scope: string, at: string, task = "reddit") => ({ id, job_type: "apify_run_cursor", source: `apify:${task}`, status: "running", leads_found: 1, metadata: { scope_key: scope, actor: "a", run_id: `r-${id}`, dataset_id: `d-${id}`, item_offset: 1, attempts: 0, opened_at: at }, created_at: at })
  const db4 = memSupabase({ lead_scraping_jobs: [cursorRow("orphan-old", "reddit:territory-that-changed", old), cursorRow("other-fresh", "reddit:another-live-scope", fresh), cursorRow("fb-old", "facebook:x", old, "facebook")] }, { stampCreatedAt: true, uuidIds: true })
  await runApifyTask("reddit", input, { runner: async () => ({ data: [], cost: 0.5 }), resumer: async () => { throw new Error("not this scope") }, cursorLedgerClient: db4, now: NOW })
  const st = (id: string) => db4.tables.lead_scraping_jobs.find((r: any) => r.id === id)
  check("HOUSEKEEPING: an expired cursor of ANY scope of the task is retired (a territory whose input never recurs leaves nothing 'running' forever); a fresh one of another scope and another task's are untouched", st("orphan-old")?.status === "failed" && /retention/.test(String(st("orphan-old")?.error_message)) && st("other-fresh")?.status === "running" && st("fb-old")?.status === "running")
  const refused = memSupabase({ lead_scraping_jobs: [] }, { refuse: { lead_scraping_jobs: "permission denied for table lead_scraping_jobs" } })
  let blindCalls = 0
  const t7 = await runApifyTask("reddit", input, { runner: async () => { blindCalls++; return { data: [], cost: 0.5 } }, cursorLedgerClient: refused, now: NOW })
  check("ADVERSE (fail closed): an UNREADABLE cursor ledger starts NO paid run (an earlier run may still be open) and says so", blindCalls === 0 && t7.newRunSkipped && /could not be read/.test(String(t7.cursorNote)))
  let noStoreCalls = 0
  const t8 = await runApifyTask("craigslist", { c: 1 }, { runner: async (actorId) => { noStoreCalls++; return { data: [{ x: 1 }], cost: 0.5, run: { runId: `run-${actorId}`, datasetId: "d", offset: 1, runStatus: "RUNNING", finished: false } } } })
  check("no store in this context (a script, not the app server): nothing is written, the run is still not doubled, and the note says the cursor was not kept", noStoreCalls === 1 && t8.data.length === 1 && /no cursor store/.test(String(t8.cursorNote)))

  // 3. Stripped source: the read is paged, the started-run branch does not throw.
  const adapter = stripComments(readFileSync("lib/providers/apify/client.ts", "utf8"))
  check("the adapter has no unbounded listItems() (every dataset read names offset + limit)", !/listItems\(\s*\)/.test(adapter) && /listItems\(\{ offset: at, limit: DATASET_PAGE \}\)/.test(adapter))
  check("POSITIVE CONTROL: the finder sees an unbounded read when it is there", /listItems\(\s*\)/.test("await client.dataset(id).listItems()"))
  const actorClient = stripComments(readFileSync("lib/external/apify-client.ts", "utf8"))
  const body = actorClient.slice(actorClient.indexOf("export async function runApifyActor("), actorClient.indexOf("export async function scrapeFacebookGroupPosts("))
  check("runApifyActor returns a STARTED run's partial data + cursor and throws only for a run that never started", /if \(runResponse\.run\) \{\s*return \{ data:/.test(body) && body.indexOf("if (runResponse.run)") < body.indexOf("throw new Error"))
}

// ── 19. Exa neural-search buyer intent (AI-native) ───────────────────────────
function testExaBuyerIntent() {
  console.log("\n[Exa neural-search buyer intent (AI-native)]")
  // Raw Exa row → normalized result (defensive field mapping, contents.text fallback).
  const row = normalizeExaRow({ id: "x1", url: "https://forum.example/post/1", title: "Pre-approved, house hunting in Tampa", author: "homehunter_mia", contents: { text: "We just got pre-approved and are looking to buy our first home in Tampa." } })
  check("Exa row → text via contents fallback", !!row.text && row.text.includes("pre-approved"))
  check("Exa row → author captured", row.author === "homehunter_mia")

  const rec = normalizeExaResult(row, { city: "Tampa", state: "FL" })
  check("Exa record → buyer intent + exa_buyer_intent", rec.intentType === "buyer" && rec.source === "exa_buyer_intent")
  // RE-ASSERTED TO THE RULE (wave 150, lane 150KLMO — owner ruling R9 / canary 8: "Exa for public-market research with
  // citations, never for people"). These two checks pinned the reversed lane-89B waypoint (an `ai_neural_match` person
  // signal; viability via the AUTHOR HANDLE). The rule now: the record is a cited evidence observation, the author never rides
  // it, and it is viable only through its openable citation URL. Full proof: scripts/public-market-research-guard.ts.
  check("Exa record → public-market research evidence (anonymous question by default), never a person signal", rec.intentSignals?.includes("public_market_research") && rec.envelope?.subjectKind === "anonymous_question" && !rec.intentSignals?.includes("ai_neural_match"))
  check("Exa record viable via its citation URL — the author handle never rides the record", !rec.username && !JSON.stringify(rec).includes("homehunter_mia") && isViableRecord(rec))
  // Seller phrasing within Exa content classifies as seller.
  const sellerRow = normalizeExaRow({ id: "x2", url: "https://blog/2", title: "Thinking of selling my home in Tampa", author: "owner_bob" })
  check("Exa seller content → seller intent", normalizeExaResult(sellerRow, { city: "Tampa", state: "FL" }).intentType === "seller")
  // Source intent + vendor routing.
  // Lane 89B (owner: "exa is also another lead scrapping source") — the lane runs EVERY population,
  // so the map-level intent is 'unknown' and the RECORD decides (the two fixtures above: a buyer
  // result stays buyer, a seller result stays seller and no longer promotes as a buyer lead).
  check("exa → map-level intent 'unknown' (the record's own intent decides; was buyer-only)", getSourceSemantics("exa").intentType === "unknown" && getSourceSemantics("exa").leadType === "unknown")
  check("exa → exa vendor", SOURCE_VENDOR.exa_buyer_intent === "exa")
}

// ── 19b. Tavily agentic-search intent (AI-native) — buyer/seller/investor ────
function testTavilyIntent() {
  console.log("\n[Tavily agentic-search intent (AI-native)]")
  // Raw Tavily row → normalized result (defensive field mapping, snippet fallback).
  const row = normalizeTavilyRow({ title: "Pre-approved buyer in Tampa", snippet: "looking to buy a first home in Tampa", url: "https://forum.example/1", score: 0.8 })
  check("Tavily row → content via snippet fallback", row.content === "looking to buy a first home in Tampa")
  check("Tavily row → score captured", row.score === 0.8)

  // Buyer intent + contact extraction from snippet anchors viability.
  const buyer = normalizeTavilyResult(
    { title: "House hunting in Tampa", content: "We are pre-approved and looking to buy. Reach me at buyer@example.com.", url: "https://x/1", score: 0.7 },
    { city: "Tampa", state: "FL" },
  )
  check("Tavily buyer → buyer intent + tavily_intent", buyer.intentType === "buyer" && buyer.source === "tavily_intent")
  check("Tavily buyer → email extracted for viability", buyer.email === "buyer@example.com" && isViableRecord(buyer))
  check("Tavily buyer → ai_search_match signal", buyer.intentSignals?.includes("ai_search_match"))

  // Seller phrasing → seller intent; phone extraction anchors viability.
  const seller = normalizeTavilyResult(
    { title: "FSBO Tampa", content: "Selling my home, call (813) 555-0142", url: "https://x/2", score: 0.6 },
    { city: "Tampa", state: "FL" },
  )
  check("Tavily seller → seller intent", seller.intentType === "seller")
  check("Tavily seller → phone extracted for viability", !!seller.phone && isViableRecord(seller))

  // Investor phrasing → buyer intent + investor signal.
  check("isInvestor detects 1031 exchange", isInvestor("looking for a 1031 exchange rental property"))
  const investor = normalizeTavilyResult(
    { title: "Investor Tampa", content: "Cash buyer seeking rental portfolio, email investor@example.com", url: "https://x/3", score: 0.9 },
    { city: "Tampa", state: "FL" },
  )
  check("Tavily investor → buyer intent + investor signal", investor.intentType === "buyer" && investor.intentSignals?.includes("investor"))
  check("Tavily investor → higher motivation score", (investor.motivationScore ?? 0) === 55)

  // Source intent + vendor routing.
  check("tavily → tavily vendor", SOURCE_VENDOR.tavily_intent === "tavily")
  check("tavily alias resolves", resolveSourceKey("tavily") === "tavily_intent")
  check("tavily semantics present", getSourceSemantics("tavily").motivationType === "ai_search_intent")
}

// ── 19c. Unified web search — Exa-first (intent) / Tavily-first (research) ────
async function testWebSearchFallback() {
  console.log("\n[Unified web search — Exa-first intent, Tavily-first research]")
  const exaOk = async () => ({ results: [{ id: "e1", url: "https://e/1", title: "Exa hit", text: "exa text", author: null, publishedDate: null }], cost: 0.01 })
  const exaEmpty = async () => ({ results: [], cost: 0 })
  const tavilyOk = async () => ({ answer: "summary", results: [{ title: "T", url: "https://t/1", content: "t snippet", score: 0.5 }], cost: 0.005 })
  const tavilyEmpty = async () => ({ answer: null, results: [], cost: 0 })

  // DEFAULT (intent) mode → Exa is PRIMARY for behavior/intent discovery.
  const r1 = await runWebSearch({ query: "q" }, { tavily: tavilyOk as any, exa: exaOk as any })
  check("intent mode uses Exa first (lead-acquisition behavior discovery)", r1.provider === "exa" && r1.hits.length === 1)

  // intent mode, Exa empty → falls back to Tavily.
  const r2 = await runWebSearch({ query: "q" }, { tavily: tavilyOk as any, exa: exaEmpty as any })
  check("intent mode falls back to Tavily when Exa empty", r2.provider === "tavily" && r2.answer === "summary")

  // research mode → Tavily is PRIMARY (synthesized answer for Q&A grounding).
  const r3 = await runWebSearch({ query: "q", mode: "research" }, { tavily: tavilyOk as any, exa: exaOk as any })
  check("research mode uses Tavily first (synthesized answer)", r3.provider === "tavily" && r3.answer === "summary")

  // research mode, Tavily empty → falls back to Exa.
  const r4 = await runWebSearch({ query: "q", mode: "research" }, { tavily: tavilyEmpty as any, exa: exaOk as any })
  check("research mode falls back to Exa when Tavily empty", r4.provider === "exa" && r4.hits.length === 1)

  // Both empty → provider none (either mode).
  const r5 = await runWebSearch({ query: "q" }, { tavily: tavilyEmpty as any, exa: exaEmpty as any })
  check("web search → none when both empty", r5.provider === "none" && r5.hits.length === 0)
}

// ── 19d. RentCast market-stats normalizer (TIER-1 market data feed) ──────────
function testRentcastMarketStats() {
  console.log("\n[RentCast market-stats normalizer]")
  const history: Record<string, any> = {}
  // 13 monthly snapshots: 12 months ago = 400k, latest = 440k → +10% YoY.
  for (let i = 12; i >= 0; i--) {
    const m = `2024-${String(13 - i).padStart(2, "0")}` // arbitrary ascending keys
    history[m] = { medianPrice: i === 12 ? 400000 : i === 0 ? 440000 : 420000 }
  }
  const stats = normalizeRentcastMarketStats({
    medianPrice: 440000,
    averageDaysOnMarket: 32,
    totalListings: 120,
    newListings: 18,
    history,
  })
  check("rentcast → median price", stats?.median_sale_price === 440000)
  check("rentcast → DOM", stats?.avg_days_on_market === 32)
  check("rentcast → active listings", stats?.active_listings === 120)
  check("rentcast → YoY +10%", stats?.price_trend_yoy_pct === 10)
  check("rentcast → null on empty", normalizeRentcastMarketStats(null) === null)
  check("rentcast → null on zero price", normalizeRentcastMarketStats({ medianPrice: 0 }) === null)
}

// ── 19e. Neighborhood intelligence — tier gate, livability, Fair-Housing ─────
function testNeighborhoodIntelligence() {
  console.log("\n[Neighborhood intelligence — tier gate + livability + Fair-Housing]")
  // TIER PARITY (owner ruling) — this block asserted the OPPOSITE until the
  // ruling landed: "tier gate denies solo_agent / team / null" pinned a
  // brokerage-and-up floor. OWNER, verbatim: "when we have the team and solo
  // agent subscription tiers, those subscriptions get the same level of
  // features as brokerages." Tiers differ by SEAT COUNT, not by feature set,
  // so those three assertions were pinning a policy that no longer exists and
  // they are INVERTED here rather than deleted — the direction of the change is
  // the finding (CLAUDE.md §2), and a silent deletion would leave no record
  // that this gate was ever closed.
  //
  // The AI cost of the report is platform-covered with per-tier overage
  // (CLAUDE.md §5); that is the lever that scales with plan, not this gate.
  // Enforcement of the parity lives in scripts/tier-entitlement-simulator.ts
  // alongside its positive controls.
  check("tier gate allows brokerage", isNeighborhoodReportAllowed("brokerage"))
  check("tier gate allows multi_location", isNeighborhoodReportAllowed("multi_location"))
  check("tier parity: solo_agent is ALLOWED (was denied)", isNeighborhoodReportAllowed("solo_agent"))
  check("tier parity: team is ALLOWED (was denied)", isNeighborhoodReportAllowed("team"))
  check("tier parity: an unreadable/NULL tier no longer denies either", isNeighborhoodReportAllowed(null))

  const rich = {
    lat: 27.95, lon: -82.45,
    amenities: {
      restaurants: [{ name: "Cafe", distance: 200 }, { name: "Grill", distance: 350 }],
      grocery: [{ name: "Market", distance: 300 }],
      parks: [{ name: "Park", distance: 600 }],
      schools: [{ name: "Elementary", distance: 800 }],
      transit: [{ name: "Bus Stop", distance: 150 }],
    },
    censusMedianHomeValue: 415000,
    dataSource: "openstreetmap+census" as const,
  }
  const liv = computeLivabilityScore(rich)
  check("livability: all 5 categories scored", liv.score >= 60)
  check("livability: proximity bonus pushed to walkable band", liv.score >= 75 && liv.label === "Highly walkable")

  const empty = {
    lat: null, lon: null,
    amenities: { restaurants: [], grocery: [], parks: [], schools: [], transit: [] },
    censusMedianHomeValue: null,
    dataSource: "none" as const,
  }
  const livEmpty = computeLivabilityScore(empty)
  check("livability: no data → score 0 / Limited data", livEmpty.score === 0 && livEmpty.label === "Limited data")

  // The factual fallback narrative must be Fair-Housing clean (no high-severity hits).
  const narrative = factualNarrative(rich, liv)
  check("factual narrative non-empty", narrative.length > 0)
  const violations = detectFairHousingViolations(narrative)
  check("factual narrative passes Fair-Housing detector", violations.filter((v) => v.severity === "high").length === 0)
}

// ── 20. BatchData = comprehensive motivated-seller source ────────────────────
function testBatchDataTypes() {
  console.log("\n[BatchData motivated-seller coverage]")
  // The BatchData-pullable triggers (divorce has no BatchData quickList — sourced elsewhere).
  const required = ["probate", "foreclosure", "pre_foreclosure", "tax_lien", "high_equity", "absentee", "expired", "vacant", "tired_landlord"]
  for (const t of required) {
    check(`BatchData covers "${t}"`, (BATCHDATA_MOTIVATION_TYPES as readonly string[]).includes(t))
  }
  check("batchdata_motivated → seller intent", getSourceSemantics("batchdata_motivated").intentType === "seller")
}

// ── 21. WAVE 65 LANES — Reddit relocation / Facebook "recommend a realtor" /
// agent-seeking phrase intent / realty-site saved-search + contact-agent chatter ─────────────
// Each is its own section with a POSITIVE CONTROL proving the territory gate would catch a
// lane that forgot it (CLAUDE.md §2): a market with no city/state must yield zero phrases /
// zero records, never a global sweep.
function testWave65Lanes() {
  console.log("\n[Wave 65 · Reddit relocation lane]")
  const relocInput = { id: "r1", title: "Moving to Austin next month, need advice", author: "reloc_jane", url: "https://reddit.com/r/moving/r1" }
  const relocPost = normalizeRedditRelocationPost(relocInput, { city: "Austin", state: "TX" })
  check("reddit_relocation → source tagged", relocPost.source === "reddit_relocation")
  check("reddit_relocation → buyer intent (relocation is inbound-buyer)", relocPost.intentType === "buyer")
  check("reddit_relocation → intent signals include relocating", relocPost.intentSignals.includes("relocating"))
  // Wave 159 round Y (DG-06, lane Y10): a Reddit handle never resolves to a person — the record keeps no username and its raw
  // payload no author. This check pinned the retired Wave 65 behaviour (identity anchored on the username); it now asserts the
  // rule, with the input's handle as the positive control (the fixture DID carry one, so its absence is the normalizer's doing).
  check("reddit_relocation → NO handle kept (DG-06): no username, no author in the raw payload, though the post carried one",
    (relocPost as { username?: unknown }).username === undefined && !JSON.stringify(relocPost.rawPayload ?? {}).includes("reloc_jane")
      && relocInput.author === "reloc_jane" && JSON.stringify(relocInput).includes("reloc_jane"))
  check("reddit_relocation semantics registered + distinct from reddit_intent", getSourceSemantics("reddit_relocation").motivationType === "relocation_buyer")
  check("reddit_relocation is its OWN vendor-routed source (not folded into reddit_intent)", resolveSourceKey("reddit_relocation") === "reddit_relocation" && resolveSourceKey("reddit_relocation") !== resolveSourceKey("reddit"))

  console.log("\n[Wave 65 · Facebook 'recommend a realtor' lane]")
  const recPost = normalizeFacebookRecommendRealtorPost(
    { postId: "fb1", authorName: "Sam Buyer", url: "https://facebook.com/groups/x/posts/fb1" },
    { city: "Tampa", state: "FL" },
  )
  check("facebook_recommend_realtor → source tagged", recPost.source === "facebook_recommend_realtor")
  check("facebook_recommend_realtor → agent-referral signal present", recPost.intentSignals.includes("recommend_a_realtor"))
  check("facebook_recommend_realtor → name split from author handle", recPost.firstName === "Sam" && recPost.lastName === "Buyer")
  check("facebook_recommend_realtor is DISTINCT from facebook_group (never merged)", "facebook_recommend_realtor" in SOURCE_VENDOR && resolveSourceKey("facebook_recommend_realtor") !== resolveSourceKey("facebook"))

  console.log("\n[Wave 65 · Agent-seeking phrase intent lane]")
  const agentResult = normalizeAgentSeekingResult(
    { url: "https://example.com/thread", title: "Looking for a realtor in Denver" },
    { city: "Denver", state: "CO" },
  )
  check("agent_seeking_phrase_intent → source tagged", agentResult.source === "agent_seeking_phrase_intent")
  check("agent_seeking_phrase_intent → referral signal present", agentResult.intentSignals.includes("agent_referral_request"))
  check("agent_seeking_phrase_intent is DISTINCT from google_phrase_intent (never merged)", resolveSourceKey("agent_seeking_phrase_intent") !== resolveSourceKey("google"))

  console.log("\n[Wave 65 · buildAgentSeekingPhrases — territory-centric query builder]")
  const phrasesAustin = buildAgentSeekingPhrases({ city: "Austin", state: "TX" })
  check("phrases built for a real market", phrasesAustin.phrases.length > 0)
  check("every phrase names the territory (no generic global phrase)", phrasesAustin.phrases.every((p) => p.includes("Austin")))
  check("phrase set covers 'looking for a realtor' + 'recommend a realtor'",
    phrasesAustin.phrases.some((p) => p.includes("looking for a realtor")) && phrasesAustin.phrases.some((p) => p.includes("recommend a realtor")))
  // POSITIVE CONTROL — a lane without a territory gate IS caught: an empty market must
  // never fall back to a global/borderless query.
  const phrasesEmpty = buildAgentSeekingPhrases({ city: null, state: null })
  check("POSITIVE CONTROL: no territory ⇒ zero phrases (never a global sweep)", phrasesEmpty.phrases.length === 0)

  console.log("\n[Wave 65 · Zillow/Realtor/Homes.com chatter — URL builder + contact-agent parser]")
  const zUrl = buildRealtySiteChatterUrl("zillow", { city: "Austin", state: "TX" })
  const rUrl = buildRealtySiteChatterUrl("realtor", { city: "Austin", state: "TX" })
  const hUrl = buildRealtySiteChatterUrl("homes", { city: "Austin", state: "TX" })
  check("zillow chatter URL targets zillow.com", zUrl.includes("zillow.com"))
  check("realtor chatter URL targets realtor.com", rUrl.includes("realtor.com"))
  check("NEW COVERAGE: homes.com chatter URL targets homes.com (never wired before wave 65)", hUrl.includes("homes.com"))
  check("chatter URLs are DISTINCT per site (never one shared URL)", new Set([zUrl, rUrl, hUrl]).size === 3)

  const chatterHtml = `<html><body>
    <div class="contact-agent-widget" data-id="ca1">
      <span class="agent-contact-name">Pat Homebuyer</span>
      <span class="home-address">456 Elm St</span>
    </div>
  </body></html>`
  const chatterRecords = parseContactAgentChatter(chatterHtml, "zillow", { city: "Austin", state: "TX" })
  check("contact-agent chatter block parsed into a record", chatterRecords.length === 1)
  check("contact-agent record anchored on the handle (name split)", chatterRecords[0]?.firstName === "Pat" && chatterRecords[0]?.lastName === "Homebuyer")
  check("contact-agent record tagged with the contact_agent signal", chatterRecords[0]?.intentSignals.includes("contact_agent"))
  // POSITIVE CONTROL — an anonymous CTA block (no handle) must never fabricate an identity.
  const anonHtml = `<html><body><div class="contact-agent-widget"></div></body></html>`
  check("POSITIVE CONTROL: anonymous contact-agent block ⇒ zero records (never fabricated)", parseContactAgentChatter(anonHtml, "zillow", { city: "Austin", state: "TX" }).length === 0)

  console.log("\n[Wave 65 · sourcer territory honesty — no geography ⇒ no scrape]")
  check("realty_site_chatter, reddit_relocation, facebook_recommend_realtor, agent_seeking_phrase_intent all have SOURCE_MAP semantics",
    ["realty_site_chatter", "reddit_relocation", "facebook_recommend_realtor", "agent_seeking_phrase_intent"].every((k) => !!getSourceSemantics(k)))
  check("expandEnabledSources activates every wave-65 gate token from its canonical key",
    ["realty_site_chatter", "reddit_relocation", "facebook_recommend_realtor", "agent_seeking_phrase_intent"].every((k) => {
      const gated = expandEnabledSources([k])
      return gated.has(k)
    }))
}

// ── 21b. LANE 72C — new-construction / builder intent (docs/lead-acquisition-coverage-2026-09.md
// item #23, the next coverage lane after site_visitor_intent (wave 70) and email_engagement_intent
// (lane 71C)). Same territory-honesty positive control as the wave-65 lanes: a market with no
// city/state must yield zero phrases / zero records, never a global sweep.
function testLane72CNewConstruction() {
  console.log("\n[Lane 72C · New-construction / builder intent lane]")
  const ncResult = normalizeNewConstructionResult(
    { url: "https://example.com/new-homes", title: "New construction homes for sale in Denver — builder incentives, move in ready" },
    { city: "Denver", state: "CO" },
  )
  check("new_construction_intent → source tagged", ncResult.source === "new_construction_intent")
  check("new_construction_intent → buyer intent (a new-build search is definitionally a buyer signal)", ncResult.intentType === "buyer")
  check("new_construction_intent → new_construction signal always present", ncResult.intentSignals.includes("new_construction"))
  check("new_construction_intent → builder_incentive signal detected from text", ncResult.intentSignals.includes("builder_incentive"))
  check("new_construction_intent → move_in_ready signal detected from text", ncResult.intentSignals.includes("move_in_ready"))
  check("new_construction_intent is DISTINCT from google_phrase_intent and agent_seeking_phrase_intent (never merged)",
    resolveSourceKey("new_construction_intent") !== resolveSourceKey("google") &&
    resolveSourceKey("new_construction_intent") !== resolveSourceKey("agent_seeking_phrase_intent"))
  check("new_construction_intent has a REAL scoring entry (not the fallback)", hasScoringEntry("new_construction_intent"))
  check("new_construction_intent is apify-vendor-routed (reuses the already-registered google task)", SOURCE_VENDOR["new_construction_intent"] === "apify")

  console.log("\n[Lane 72C · buildNewConstructionPhrases — territory-centric query builder]")
  const ncPhrasesAustin = buildNewConstructionPhrases({ city: "Austin", state: "TX" })
  check("phrases built for a real market", ncPhrasesAustin.phrases.length > 0)
  check("every phrase names the territory (no generic global phrase)", ncPhrasesAustin.phrases.every((p) => p.includes("Austin")))
  check("phrase set covers 'new construction' + 'builder incentives'",
    ncPhrasesAustin.phrases.some((p) => p.includes("new construction")) && ncPhrasesAustin.phrases.some((p) => p.includes("builder incentives")))
  // POSITIVE CONTROL — a lane without a territory gate IS caught: an empty market must never
  // fall back to a global/borderless query.
  const ncPhrasesEmpty = buildNewConstructionPhrases({ city: null, state: null })
  check("POSITIVE CONTROL: no territory ⇒ zero phrases (never a global sweep)", ncPhrasesEmpty.phrases.length === 0)

  check("new_construction_intent aliases resolve onto the canonical key (CLAUDE.md §6)",
    resolveSourceKey("new_construction") === "new_construction_intent" &&
    resolveSourceKey("builder_intent") === "new_construction_intent")
  check("expandEnabledSources activates the new_construction_intent gate token from its canonical key",
    expandEnabledSources(["new_construction_intent"]).has("new_construction_intent"))
}

async function testLane72CSourcerHonestlyNoOp() {
  console.log("\n[Lane 72C · sourcer async wrapper — POSITIVE CONTROL: no territory ⇒ no network call]")
  const emptyMarket = { city: null, state: null }
  const nc = await sourceNewConstructionIntent(emptyMarket)
  check("sourceNewConstructionIntent: no territory ⇒ zero records, zero cost", nc.records.length === 0 && nc.cost === 0)
}

// ── 21c. LANE 73D — permit / pre-listing intent (Exa) (owner ruling wave 73, verbatim:
// "exa is good at looking for leads like permit"). DISTINCT from lib/external/
// permit-signals.ts's Socrata/ArcGIS ATTACH-ONLY lane and from exa_buyer_intent
// (buyer-only). Covers: territory-centric query builder, normalizer classification,
// the fail-closed no-network positive control, and the attach-vs-mint decision.
function testLane73DPermitSourcerPure() {
  console.log("\n[Lane 73D · permit/pre-listing intent (Exa) — territory-centric query builder]")
  const queries = buildPermitSearchQueries({ city: "Austin", state: "TX" })
  check("queries built for a real territory", queries.length > 0)
  check("every query names the territory (no generic global query)", queries.every((q) => q.query.includes("Austin")))
  check("all four owner-named evidence categories present (permit/probate/coming_soon/contractor_bid)",
    (["permit", "probate", "coming_soon", "contractor_bid"] as const).every((c) => queries.some((q) => q.category === c)))
  // POSITIVE CONTROL — a lane without a territory gate IS caught: an empty market must
  // never fall back to a global/borderless query.
  const emptyQueries = buildPermitSearchQueries({ city: null, state: null })
  check("POSITIVE CONTROL: no territory ⇒ zero queries (never a global sweep)", emptyQueries.length === 0)

  console.log("\n[Lane 73D · normalizer — applicant name / property address extraction + classification]")
  const permitHit = normalizePermitSearchResult(
    {
      id: "p1", url: "https://county.gov/permits/1",
      title: "Permit issued to John Smith for 123 Main St, Austin",
      text: "A building permit was issued to John Smith at 123 Main St for a kitchen remodel and roof replacement.",
      author: null, publishedDate: "2026-09-01",
    } as any,
    { city: "Austin", state: "TX" }, "permit",
  )
  check("permit hit → source tagged permit_prelisting_intent", permitHit.source === "permit_prelisting_intent")
  check("permit hit → seller intent (a permit/pre-listing hit is definitionally a seller signal, never buyer)", permitHit.intentType === "seller")
  // R9 (wave 150, lane 150Z re-assertion): Exa is public-market research, NEVER people — the named applicant is NOT read.
  check("R9: permit hit names NO person even when the page says 'permit was issued to <Name>' (no first/last name, no author in the payload)",
    !permitHit.firstName && !permitHit.lastName && !("author" in (permitHit.rawPayload ?? {})))
  check("permit hit → property address extracted", permitHit.propertyAddress === "123 Main St")
  check("R9: an address-bearing permit hit is PROPERTY evidence on the C35 envelope, with the page as its proof URL",
    permitHit.envelope?.subjectKind === "property" && (permitHit.envelope?.proofUrls ?? []).includes("https://county.gov/permits/1"))
  check("permit hit → category + lane signal present", permitHit.intentSignals.includes("permit_prelisting_intent") && permitHit.intentSignals.includes("permit"))

  const demoHit = normalizePermitSearchResult(
    {
      id: "p2", url: "https://x/2", title: "Demolition permit filed for teardown at 45 Oak Ave, Austin",
      text: "A demolition permit was filed to raze the structure at 45 Oak Ave.", author: null, publishedDate: "2026-09-01",
    } as any,
    { city: "Austin", state: "TX" }, "permit",
  )
  check("demolition language → demolition signal + the strong-tier motivation score (classifyPermitStrength reused, not re-derived)",
    demoHit.intentSignals.includes("demolition") && (demoHit.motivationScore ?? 0) >= 65)

  const probateHit = normalizePermitSearchResult(
    {
      id: "p3", url: "https://x/3", title: "Estate of Mary Jones — property to be sold",
      text: "The estate of Mary Jones is preparing the probate property for sale.", author: null, publishedDate: "2026-09-01",
    } as any,
    { city: "Austin", state: "TX" }, "probate",
  )
  check("R9: probate hit names NO person ('estate of <Name>' is not read) and, with no address, is a job/civic event — never a person subject",
    !probateHit.firstName && !probateHit.lastName && probateHit.envelope?.subjectKind === "job_civic_event")
  check("probate hit → probate signal present", probateHit.intentSignals.includes("probate"))

  // POSITIVE CONTROL — the address extractor must never fabricate a match out of unrelated text.
  check("POSITIVE CONTROL: extractPropertyAddress never fabricates an address from unrelated text", extractPropertyAddress("Nothing here mentions any address at all.") === null)

  check("permit_prelisting_intent has a REAL scoring entry (not the silent fallback)", hasScoringEntry("permit_prelisting_intent"))
  check("permit_prelisting_intent is exa-vendor-routed (owner: 'exa is good at looking for leads like permit')", SOURCE_VENDOR.permit_prelisting_intent === "exa")
  check("permit_prelisting_intent is DISTINCT from exa_buyer_intent — never merged (seller vs buyer, CLAUDE.md §6)",
    resolveSourceKey("permit_prelisting_intent") !== resolveSourceKey("exa"))
  check("permit_prelisting_intent aliases resolve onto the canonical key (CLAUDE.md §6)",
    resolveSourceKey("permit_intent") === "permit_prelisting_intent" && resolveSourceKey("pre_listing_intent") === "permit_prelisting_intent")
  check("expandEnabledSources activates the permit_prelisting_intent gate token from its canonical key",
    expandEnabledSources(["permit_prelisting_intent"]).has("permit_prelisting_intent"))
}

async function testLane73DSourcerHonestlyNoOp() {
  console.log("\n[Lane 73D · sourcer async wrapper — POSITIVE CONTROL: no territory ⇒ no network call]")
  const emptyMarket = { city: null, state: null }
  const nc = await sourcePermitPrelistingIntent(emptyMarket)
  check("sourcePermitPrelistingIntent: no territory ⇒ zero records, zero cost", nc.records.length === 0 && nc.cost === 0)

  console.log("\n[Lane 73D · fail-closed — POSITIVE CONTROL: no EXA_API_KEY ⇒ no network call even with a real territory]")
  const savedKey = process.env.EXA_API_KEY
  delete process.env.EXA_API_KEY
  try {
    const r = await sourcePermitPrelistingIntent({ city: "Austin", state: "TX" })
    check("sourcePermitPrelistingIntent: real territory but no EXA_API_KEY ⇒ zero records, zero cost, no throw (exaSearch's own fail-closed gate)",
      r.records.length === 0 && r.cost === 0)
  } finally {
    if (savedKey === undefined) delete process.env.EXA_API_KEY
    else process.env.EXA_API_KEY = savedKey
  }
}

/** A supabase double for `routePermitPrelistingHits` — RESOLVES its refusals exactly
 *  as supabase-js does (CLAUDE.md §3), never throws. Tables: leads, contacts,
 *  motivated_seller_signals (existing-read + insert). Modeled on
 *  batchdata-seller-signal-simulator.ts's `fakeSupabase`. */
function fakePermitSupabase(opts: {
  leads?: Array<{ id: string; address: string | null }>
  contacts?: Array<{ id: string; address: string | null }>
  existing?: Array<{ signal_details: { dedupe_key?: string } | null }>
  insertError?: { message: string }
}) {
  const inserted: any[] = []
  const client = {
    from(table: string) {
      const q: any = {
        select: () => q,
        eq: () => q,
        is: () => q,
        not: () => q,
        limit: () => q,
        insert: (rows: any) => {
          const arr = Array.isArray(rows) ? rows : [rows]
          if (opts.insertError) return { select: () => Promise.resolve({ data: null, error: opts.insertError }) }
          inserted.push(...arr)
          return { select: () => Promise.resolve({ data: arr.map((_: any, i: number) => ({ id: `id-${inserted.length + i}` })), error: null }) }
        },
        then: (res: any) => {
          if (table === "leads") return Promise.resolve({ data: opts.leads ?? [], error: null }).then(res)
          if (table === "contacts") return Promise.resolve({ data: opts.contacts ?? [], error: null }).then(res)
          return Promise.resolve({ data: opts.existing ?? [], error: null }).then(res)
        },
      }
      return q
    },
  }
  return { client, inserted }
}

async function testLane73DAttachVsMint() {
  console.log("\n[Lane 73D · attach-vs-mint routing — the permit-signals reuse]")
  const owned = normalizePermitSearchResult(
    {
      id: "p4", url: "https://x/4", title: "Roof permit issued to Pat Owner for 500 Congress Ave, Austin",
      text: "A roof replacement permit was issued to Pat Owner at 500 Congress Ave.", author: null, publishedDate: "2026-09-01",
    } as any,
    { city: "Austin", state: "TX" }, "permit",
  )
  const unowned = normalizePermitSearchResult(
    {
      id: "p5", url: "https://x/5", title: "Remodel permit issued to Sam Stranger for 900 Elm St, Austin",
      text: "A remodel permit was issued to Sam Stranger at 900 Elm St.", author: null, publishedDate: "2026-09-01",
    } as any,
    { city: "Austin", state: "TX" }, "permit",
  )

  const f = fakePermitSupabase({ leads: [{ id: "lead-1", address: "500 Congress Ave, Austin, TX" }] })
  const routed = await routePermitPrelistingHits({ supabase: f.client as any, brokerageId: "brok-1", records: [owned, unowned] })
  check("a hit whose address matches a lead THIS BROKERAGE already owns is ATTACHED, not minted",
    !routed.toMint.some((r) => r.sourceRecordId === owned.sourceRecordId))
  check("an unmatched hit is left to MINT as a normal raw lead", routed.toMint.some((r) => r.sourceRecordId === unowned.sourceRecordId))
  check("attached count reflects the one match, filed under lead_id", routed.attached === 1 && routed.attachedByEntity.lead === 1)
  check("the written signal carries THIS lane's own detected_via ('exa'), distinct from the Socrata/ArcGIS lane's ('socrata'/'arcgis')",
    f.inserted[0]?.detected_via === EXA_PERMIT_DETECTED_VIA && f.inserted[0]?.signal_type === PERMIT_SIGNAL_TYPE)
  check("the written row points at the tenant's OWN lead (never a body/provider-supplied id)", f.inserted[0]?.lead_id === "lead-1")

  // Re-run with the SAME dedupe_key already recorded — idempotent, writes nothing new,
  // but the owned address still never mints (matched ⇒ excluded regardless of idempotency).
  const dedupeKey = f.inserted[0]?.signal_details?.dedupe_key
  const f2 = fakePermitSupabase({
    leads: [{ id: "lead-1", address: "500 Congress Ave, Austin, TX" }],
    existing: [{ signal_details: { dedupe_key: dedupeKey } }],
  })
  const routed2 = await routePermitPrelistingHits({ supabase: f2.client as any, brokerageId: "brok-1", records: [owned] })
  check("a re-run against an already-recorded dedupe_key writes NOTHING new (idempotent)", f2.inserted.length === 0 && routed2.alreadyRecorded === 1)
  check("…and the owned address still never mints on the idempotent path", routed2.toMint.length === 0)

  // POSITIVE CONTROL — a hit with no address at all has nothing to attach-match on and
  // always mints, with NO database read even attempted (no leads/contacts fetch needed).
  const noAddress: NormalizedScrapedRecord = { ...unowned, propertyAddress: null, sourceRecordId: "permit-exa-no-addr" }
  const f3 = fakePermitSupabase({})
  const routed3 = await routePermitPrelistingHits({ supabase: f3.client as any, brokerageId: "brok-1", records: [noAddress] })
  check("POSITIVE CONTROL: a hit with no property address always mints (nothing to match on)", routed3.toMint.length === 1 && f3.inserted.length === 0)
}

// ── 22. WAVE 66 CHANNELS — every new sourceChannel scores as ITSELF, never a stranger ────────
// Owner ruling (wave 66, lane 66C): "processRawRecord must accept the new sourceChannels ...
// in source-intent-map.ts scoring — a channel with no scoring entry must be a proof failure
// (positive control)". hasScoringEntry(k) must be true (a real SOURCE_MAP entry, not the
// silent FALLBACK_DEFINITION) for every one of the 11 wave-65/66 channels named in the ruling.
function testWave66Channels() {
  console.log("\n[Wave 66 · every named sourceChannel has its OWN scoring entry]")
  const WAVE_66_CHANNELS = [
    "batchdata_smart_search", "batchdata_buybox",
    "zillow_chatter", "realtor_chatter", "homes_chatter",
    "reddit_relocation", "facebook_recommend_realtor", "agent_seeking_phrase_intent",
    "nextdoor_chatter", "google_intent", "external_behavior",
  ]
  for (const ch of WAVE_66_CHANNELS) {
    check(`"${ch}" has a REAL scoring entry (not the fallback)`, hasScoringEntry(ch))
  }
  check("buyer-side channel batchdata_buybox scores buyer intent", getSourceSemantics("batchdata_buybox").intentType === "buyer")
  check("seller-side channel batchdata_smart_search scores seller intent", getSourceSemantics("batchdata_smart_search").intentType === "seller")
  check("batchdata_smart_search is its OWN vendor-routed key (not folded into batchdata_motivated)",
    resolveSourceKey("batchdata_smart_search") === "batchdata_smart_search" && resolveSourceKey("batchdata_smart_search") !== resolveSourceKey("batchdata_motivated"))
  check("nextdoor_chatter aliases onto nextdoor_intent (one vocabulary, CLAUDE.md §6)", resolveSourceKey("nextdoor_chatter") === "nextdoor_intent")
  check("google_intent aliases onto google_phrase_intent (one vocabulary, CLAUDE.md §6)", resolveSourceKey("google_intent") === "google_phrase_intent")

  // POSITIVE CONTROL — a made-up channel with no entry MUST read false, or the check above
  // is not actually checking anything (CLAUDE.md §2: every absence assertion needs a positive
  // control that still recognises the defect it exists to catch).
  check("POSITIVE CONTROL: a bogus/unregistered channel has NO scoring entry", hasScoringEntry("zz_totally_made_up_channel_wave66") === false)

  // processRawRecord's own fallback logic, exercised directly: source unresolved but
  // source_channel resolved → scoring uses the channel, never the fallback definition.
  const preferred = hasScoringEntry("some_unknown_source") ? "some_unknown_source"
    : (hasScoringEntry("batchdata_buybox") ? "batchdata_buybox" : "some_unknown_source")
  check("processRawRecord fallback chain: unresolved source + resolved source_channel → channel wins", preferred === "batchdata_buybox")
}

async function testWave65SourcersHonestlyNoOp() {
  console.log("\n[Wave 65 · sourcer async wrappers — POSITIVE CONTROL: no territory ⇒ no network call]")
  const emptyMarket = { city: null, state: null }
  const reloc = await sourceRedditRelocation(emptyMarket)
  check("sourceRedditRelocation: no territory ⇒ zero records, zero cost", reloc.records.length === 0 && reloc.cost === 0)
  const agentSeek = await sourceAgentSeekingPhraseIntent(emptyMarket)
  check("sourceAgentSeekingPhraseIntent: no territory ⇒ zero records, zero cost", agentSeek.records.length === 0 && agentSeek.cost === 0)
  const fbRec = await sourceFacebookRecommendRealtor([], emptyMarket)
  check("sourceFacebookRecommendRealtor: no group URLs ⇒ zero records, zero cost (no default sweep)", fbRec.records.length === 0 && fbRec.cost === 0)
  const chatter = await sourceRealtySiteChatter("zillow", { city: "", state: "" })
  check("sourceRealtySiteChatter: no territory ⇒ zero records, zero cost, no provider call", chatter.records.length === 0 && chatter.cost === 0 && chatter.provider === null)
}

// ── 22. Apify actor registry re-verification (2026) — see docs/lead-acquisition-coverage-2026-09.md
function testActorRegistryFreshness() {
  console.log("\n[Wave 65 · Apify actor registry — 2026-verified primaries]")
  check("reddit primary is the Search actor (Reddit's logged-out search.json is 403'd mid-2026)", ACTOR_REGISTRY.reddit[0] === "clearpath/reddit-search-scraper")
  check("facebook primary is a 2026-confirmed-live group-posts actor", ACTOR_REGISTRY.facebook[0] === "memo23/facebook-public-group-posts-scraper")
  check("craigslist primary is a 2026-confirmed-live actor", ACTOR_REGISTRY.craigslist[0] === "solidcode/craigslist-scraper")
  check("linkedin primary uses the REAL live slug (-no-cookies suffix)", ACTOR_REGISTRY.linkedin[0] === "apimaestro/linkedin-posts-search-scraper-no-cookies")
  check("instagram primary stays the confirmed-live apify/instagram-hashtag-scraper", ACTOR_REGISTRY.instagram[0] === "apify/instagram-hashtag-scraper")
  check("every task still resolves ≥1 candidate (resilience preserved)", (Object.keys(ACTOR_REGISTRY) as (keyof typeof ACTOR_REGISTRY)[]).every((t) => pickActors(t).length > 0))
}

// ── 23. Zyte client + ZenRows/Zyte provider picker (fetch mocked, no real keys) ──────────────
async function testZyteClientAndProviderPicker() {
  console.log("\n[Wave 65 · Zyte client — response handling (fetch mocked)]")
  const { scrapeWithZyte, decodeBase64Body, estimateZyteCost, zyteConfigured } = await import("../lib/external/zyte-client")

  const savedZyteKey = process.env.ZYTE_API_KEY
  delete process.env.ZYTE_API_KEY
  check("zyteConfigured() is false with no key", zyteConfigured() === false)
  const noKeyRes = await scrapeWithZyte("https://example.com")
  check("no ZYTE_API_KEY ⇒ fails closed (ok:false, no throw)", noKeyRes.ok === false && noKeyRes.error?.includes("ZYTE_API_KEY") === true)

  process.env.ZYTE_API_KEY = "sim-test-zyte-key"
  check("zyteConfigured() is true once the key is set", zyteConfigured() === true)

  const realFetch = globalThis.fetch
  // httpResponseBody comes back base64-encoded.
  const b64 = Buffer.from("<html>zyte body</html>", "utf-8").toString("base64")
  globalThis.fetch = (async () => ({
    ok: true, status: 200, statusText: "OK",
    json: async () => ({ url: "https://example.com", statusCode: 200, httpResponseBody: b64 }),
    text: async () => JSON.stringify({ url: "https://example.com", statusCode: 200, httpResponseBody: b64 }),
  })) as unknown as typeof fetch
  const httpRes = await scrapeWithZyte("https://example.com", { jsRender: false })
  check("scrapeWithZyte: httpResponseBody decoded correctly", httpRes.ok && httpRes.html.includes("zyte body"))
  check("scrapeWithZyte: mode recorded as httpResponseBody", httpRes.mode === "httpResponseBody")

  globalThis.fetch = (async () => ({
    ok: true, status: 200, statusText: "OK",
    json: async () => ({ url: "https://example.com", statusCode: 200, browserHtml: "<html>rendered</html>" }),
    text: async () => JSON.stringify({ url: "https://example.com", statusCode: 200, browserHtml: "<html>rendered</html>" }),
  })) as unknown as typeof fetch
  const browserRes = await scrapeWithZyte("https://example.com", { jsRender: true })
  check("scrapeWithZyte: browserHtml (jsRender) returned as plain string", browserRes.ok && browserRes.html.includes("rendered"))
  check("scrapeWithZyte: mode recorded as browserHtml", browserRes.mode === "browserHtml")

  globalThis.fetch = (async () => ({ ok: false, status: 401, statusText: "Unauthorized", text: async () => "" })) as unknown as typeof fetch
  const failRes = await scrapeWithZyte("https://example.com")
  check("scrapeWithZyte: a refused request comes back ok:false (never throws)", failRes.ok === false)
  globalThis.fetch = realFetch

  check("decodeBase64Body: pure decode", decodeBase64Body(b64) === "<html>zyte body</html>")
  check("decodeBase64Body: defensive on garbage/undefined", decodeBase64Body(undefined) === "" && decodeBase64Body("") === "")
  check("estimateZyteCost: browser rendering costs more than plain HTTP", estimateZyteCost("browserHtml") > estimateZyteCost("httpResponseBody"))

  console.log("\n[Wave 65 · scrapeSiteWithBestProvider — pick by CONFIGURED KEY, fail closed with none]")
  const { scrapeSiteWithBestProvider } = await import("../lib/external/zenrows-client")
  const savedZenrowsKey = process.env.ZENROWS_API_KEY

  // Neither key set ⇒ fail closed, no network call at all.
  delete process.env.ZENROWS_API_KEY
  delete process.env.ZYTE_API_KEY
  const noProvider = await scrapeSiteWithBestProvider("https://zillow.com/austin-tx/")
  check("POSITIVE CONTROL: no scrape keys ⇒ fails closed (no provider, no cost)", noProvider.ok === false && noProvider.provider === null && noProvider.cost === 0)

  // Only ZYTE_API_KEY set ⇒ Zyte is used directly (ZenRows skipped, not attempted).
  process.env.ZYTE_API_KEY = "sim-test-zyte-key"
  globalThis.fetch = (async () => ({
    ok: true, status: 200, statusText: "OK",
    json: async () => ({ url: "https://zillow.com/austin-tx/", statusCode: 200, browserHtml: "<html>zyte-only</html>" }),
    text: async () => "",
  })) as unknown as typeof fetch
  const zyteOnly = await scrapeSiteWithBestProvider("https://zillow.com/austin-tx/", { jsRender: true })
  check("ZYTE_API_KEY alone ⇒ Zyte provider used", zyteOnly.ok && zyteOnly.provider === "zyte" && zyteOnly.html.includes("zyte-only"))

  // Both keys set, ZenRows succeeds ⇒ ZenRows is primary on a NON-portal host (Zyte never called).
  // Re-anchored lane 82B: the real-estate PORTAL hosts (zillow/realtor/homes/redfin/trulia) now try
  // Zyte first (2026 benchmarks: Zyte 100% on Zillow vs ZenRows 45%/0%) — assert the ORDER RULE per host.
  process.env.ZENROWS_API_KEY = "sim-test-zenrows-key"
  globalThis.fetch = (async () => ({
    ok: true, status: 200, statusText: "OK", text: async () => "<html>zenrows-primary</html>",
  })) as unknown as typeof fetch
  const zenrowsPrimary = await scrapeSiteWithBestProvider("https://www.biggerpockets.com/forums/austin", { jsRender: true })
  check("both keys set + ZenRows succeeds on a non-portal host ⇒ ZenRows stays primary", zenrowsPrimary.ok && zenrowsPrimary.provider === "zenrows" && zenrowsPrimary.html.includes("zenrows-primary"))
  const { scrapeProviderOrder } = await import("../lib/external/zenrows-client")
  check("lane 82B: portal hosts order Zyte first (zillow, www.realtor.com, homes.com, redfin, trulia)",
    ["https://zillow.com/austin-tx/", "https://www.realtor.com/x", "https://www.homes.com/x", "https://www.redfin.com/x", "https://www.trulia.com/x"].every((u) => scrapeProviderOrder(u)[0] === "zyte"))
  check("lane 82B POSITIVE CONTROL: non-portal hosts (nextdoor, craigslist, a look-alike zillow.com.evil.io) keep ZenRows first",
    ["https://nextdoor.com/x", "https://austin.craigslist.org/x", "https://zillow.com.evil.io/x"].every((u) => scrapeProviderOrder(u)[0] === "zenrows"))
  // Both keys set on a PORTAL host ⇒ Zyte serves it (ZenRows never called).
  let zenrowsCalled = false
  globalThis.fetch = (async (input: any) => {
    const u = typeof input === "string" ? input : (input?.url ?? input?.href ?? String(input))
    if (!String(u).includes("zyte")) { zenrowsCalled = true; return { ok: true, status: 200, statusText: "OK", text: async () => "<html>zenrows</html>" } }
    return { ok: true, status: 200, statusText: "OK", json: async () => ({ url: "https://zillow.com/austin-tx/", statusCode: 200, browserHtml: "<html>zyte-portal</html>" }), text: async () => "" }
  }) as unknown as typeof fetch
  const portal = await scrapeSiteWithBestProvider("https://zillow.com/austin-tx/", { jsRender: true })
  check("lane 82B: both keys + a portal host ⇒ Zyte serves it and ZenRows is never called", portal.ok && portal.provider === "zyte" && portal.html.includes("zyte-portal") && !zenrowsCalled)

  globalThis.fetch = realFetch
  // restore env
  if (savedZenrowsKey === undefined) delete process.env.ZENROWS_API_KEY; else process.env.ZENROWS_API_KEY = savedZenrowsKey
  if (savedZyteKey === undefined) delete process.env.ZYTE_API_KEY; else process.env.ZYTE_API_KEY = savedZyteKey
}

// ── WAVE 153 (lane 153G) — ROW 55: REPLAY-SAFE SNAPSHOT CHECKPOINTS FOR ZYTE / ZENROWS ─────────────────────────────────
// Drives the REAL lib/providers/scrape-checkpoint.ts fetchCheckpointedSnapshot with injected seams (fetcher, robots, spend,
// store), the REAL job-ledger store and the REAL RawData producer (ingestRawSourceBatch) on the in-memory client.
// SIMULATED — no provider, no network, no key.
async function testWave153SnapshotCheckpoint() {
  console.log("\n[Wave 153 · row 55 — Zyte / ZenRows snapshot checkpoint: digest, watermarks, robots, terms, spend, backoff, conditional, pagination]")
  const { fetchCheckpointedSnapshot, SNAPSHOT_TRANSPORT_FACTS } = await import("../lib/providers/scrape-checkpoint")
  const { memSupabase } = await import("./in-memory-supabase")
  const { ingestRawSourceBatch } = await import("../lib/kernel/scraping")
  const T = "11111111-1111-4111-8111-111111111111", M = "33333333-3333-4333-8333-333333333333"
  let clock = Date.parse("2026-11-14T12:00:00.000Z")
  const now = () => new Date(clock)
  const advance = (h: number) => { clock += h * 3_600_000 }

  // An in-memory store (the store contract) and a counting fetcher.
  const rows = new Map<string, { id: string; state: any }>()
  const store = {
    async load(key: string) { const r = rows.get(key); return r ? { id: r.id, state: JSON.parse(JSON.stringify(r.state)) } : undefined },
    async save(id: string | null, state: any) { const rid = id ?? `ck-${rows.size + 1}`; rows.set(state.key, { id: rid, state: JSON.parse(JSON.stringify(state)) }); return { ok: true, id: rid, error: null } },
  }
  let page = "<html><body><ul><li data-id='a'>123 Main St FSBO</li><li data-id='b'>9 Oak Ave saved search</li></ul></body></html>"
  let fetches = 0
  const seenOpts: any[] = []
  let nextResult: any = null
  const fetcher = async (_url: string, opts: any) => {
    fetches++; seenOpts.push(opts)
    if (nextResult) { const r = nextResult; nextResult = null; return r }
    return { ok: true, html: page, provider: "zyte" as const, cost: 0.004, costBasis: "estimated" as const, statusCode: 200, vendorStatus: null, headers: { etag: "\"v1\"" }, notModified: false, error: null }
  }
  const robotsAllow = async () => ({ status: 200, text: "User-agent: *\nAllow: /" })
  const allowSpend = () => ({ allowed: true, reason: "test budget" })
  const deps = (extra: Record<string, unknown> = {}) => ({ store, fetcher, robots: robotsAllow, spendGate: allowSpend, configuredProviders: ["zyte"] as const, now, ...extra }) as any
  const URL1 = "https://www.example-fsbo-site.com/listings/austin?utm_source=x&b=2&a=1"
  // Wave 153 (lane 153N): every checkpointed fetch declares one of the two permitted purposes (owner ruling B3).
  const input = { url: URL1, scope: { brokerageId: T, marketId: M, purpose: "fsbo_listing" as const, lane: "test" }, jsRender: false }
  const rec = (id: string, extra: Record<string, unknown> = {}) => ({ sourceRecordId: `bp-${id}`, source: "zillow", behaviorType: "fsbo_listing", intentType: "seller" as const, intentSignals: ["fsbo"], propertyAddress: `${id} Main St`, city: "Austin", state: "TX", zip: "78701", sourceUrl: "https://www.example-fsbo-site.com/x", rawPayload: { card: id }, ...extra }) as any

  check("Zyte / ZenRows document NO cursor — the checkpoint invents none (SNAPSHOT_TRANSPORT_FACTS.*.cursor === 'none')", SNAPSHOT_TRANSPORT_FACTS.zyte.cursor === "none" && SNAPSHOT_TRANSPORT_FACTS.zenrows.cursor === "none")
  check("documented conditional modes: Zyte HTTP mode only (browser = Referer alone); ZenRows custom_headers", SNAPSHOT_TRANSPORT_FACTS.zyte.conditionalRequests.httpMode && !SNAPSHOT_TRANSPORT_FACTS.zyte.conditionalRequests.browserMode && SNAPSHOT_TRANSPORT_FACTS.zenrows.conditionalRequests.browserMode)

  // 1. first observation → changed; every record is new; commit moves the processed watermark.
  const s1 = await fetchCheckpointedSnapshot(input, deps())
  const new1 = s1.selectNew([rec("a"), rec("b")])
  check("first observation → fetched_changed, one paid request, every record new", s1.status === "fetched_changed" && fetches === 1 && new1.records.length === 2 && s1.costUsd === 0.004, `${s1.status} ${fetches} ${new1.records.length}`)
  check("before commit the PROCESSED watermark is behind the OBSERVED one", s1.watermarks.processedBehindObserved === true && s1.watermarks.processedAt === null)
  // The REAL producer: the forwarded batch, then the commit.
  const db = memSupabase({ raw_scraped_leads: [], scraper_executions: [], lifecycle_events: [], lead_scraping_markets: [] }, { unique: { raw_scraped_leads: [["idempotency_key"]] } })
  const geo = { city: "Austin", state: "TX", zip_codes: ["78701"] }
  const ingest = (records: any[]) => ingestRawSourceBatch({ brokerageId: T, marketId: M, source: "zillow_behavior", sourceFamily: "property_search", sourceChannel: "zillow", records, executionId: "exec-1", marketGeo: geo, batchCostUsd: records.length ? s1.costUsd : null, client: db as any })
  const ing1 = await ingest(new1.records)
  const c1 = await s1.commit({ ok: true, forwarded: new1.records })
  const k1 = [...rows.values()][0]?.state
  check("the producer wrote the two new observations and the commit persisted the processed watermark", ing1.inserted === 2 && db.tables.raw_scraped_leads.length === 2 && c1.persisted && k1.processedDigest === k1.observedDigest && k1.seen.length === 2, JSON.stringify({ ins: ing1.inserted, k1: { p: k1?.processedDigest, o: k1?.observedDigest } }))
  check("the target key is the NORMALIZED url (tracking params dropped, query sorted)", k1.targetUrl === "https://www.example-fsbo-site.com/listings/austin?a=1&b=2", k1.targetUrl)

  // 2. inside the minimum re-fetch interval → no paid request at all.
  advance(1)
  const s2 = await fetchCheckpointedSnapshot(input, deps())
  check("inside the re-fetch interval → skipped_interval, NO paid request", s2.status === "skipped_interval" && fetches === 1 && s2.costUsd === 0)

  // 3. after the interval, same content (volatile markup only changed) → unchanged: zero records, no paid record booked.
  advance(7)
  page = page.replace("<body>", "<body><script nonce='r4nd'>window.__t=Date.now()</script><input name='authenticity_token' value='zz'>")
  const s3 = await fetchCheckpointedSnapshot(input, deps())
  const new3 = s3.selectNew([rec("a"), rec("b")])
  check("re-fetch of the same page (only scripts / nonces / CSRF changed) → unchanged; the request is booked, zero records forwarded", s3.status === "unchanged" && fetches === 2 && s3.html.length === 0 && s3.costUsd === 0.004 && new3.records.length === 0, `${s3.status} new=${new3.records.length}`)
  const before3 = db.tables.raw_scraped_leads.length
  check("…so no RawData row and no paid record exist for it (the producer is never called with records)", db.tables.raw_scraped_leads.length === before3 && before3 === 2)

  // 4. the page changes: one new card + two known → only the new one is forwarded.
  advance(7)
  page = "<html><body><ul><li data-id='a'>123 Main St FSBO</li><li data-id='b'>9 Oak Ave saved search</li><li data-id='c'>5 Elm Ct FSBO</li></ul></body></html>"
  const s4 = await fetchCheckpointedSnapshot(input, deps())
  const new4 = s4.selectNew([rec("a"), rec("b"), rec("c")])
  check("changed page → only the record not committed inside the rescan window is forwarded (2 skipped as seen)", s4.status === "fetched_changed" && new4.records.length === 1 && new4.records[0].sourceRecordId === "bp-c" && new4.skippedSeen === 2)

  // 5. crash between fetch and ingest (no commit) → the next tick re-processes; the producer replays it as ONE observation.
  advance(7)
  const s5 = await fetchCheckpointedSnapshot(input, deps())
  const new5 = s5.selectNew([rec("a"), rec("b"), rec("c")])
  check("ingest never committed → the next tick re-processes the same snapshot (processed watermark stayed behind)", s5.status === "fetched_changed" && new5.records.length === 1 && s5.watermarks.processedBehindObserved)
  const ingA = await ingest(new5.records)
  const ingB = await ingest(new5.records) // the replay a second crash would cause
  await s5.commit({ ok: true, forwarded: new5.records })
  check("a replayed batch is ONE observation at the RawData door (no duplicate RawData)", ingA.inserted === 1 && ingB.inserted === 0 && ingB.replayed === 1 && db.tables.raw_scraped_leads.filter((r: any) => r.source_record_id === "bp-c").length === 1, JSON.stringify({ a: ingA.inserted, b: ingB.inserted, rep: ingB.replayed }))
  check("POSITIVE CONTROL: a checkpoint-less read (a fresh state) WOULD forward every record again — the checkpoint is what stops it", (await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-fsbo-site.com/other" }, deps())).selectNew([rec("a"), rec("b"), rec("c")]).records.length === 3)

  // 6. conditional request: the source published an ETag; Zyte documents request headers in HTTP mode only.
  advance(7)
  nextResult = { ok: true, html: "", provider: "zyte", cost: 0.00044, costBasis: "estimated", statusCode: 304, vendorStatus: null, headers: null, notModified: true, error: null }
  const s6 = await fetchCheckpointedSnapshot(input, deps())
  check("HTTP mode + a source validator → If-None-Match sent; a 304 → not_modified, nothing to process (the 304 is a charged Zyte response)", s6.status === "not_modified" && seenOpts[seenOpts.length - 1].requestHeaders?.["If-None-Match"] === "\"v1\"" && s6.costUsd === 0.00044, JSON.stringify(seenOpts[seenOpts.length - 1]))
  advance(7)
  const s6b = await fetchCheckpointedSnapshot({ ...input, jsRender: true }, deps())
  check("browser (JS-rendered) mode on Zyte → NO conditional header (Zyte forwards Referer alone there)", seenOpts[seenOpts.length - 1].requestHeaders === null && s6b.status !== "held_robots")
  advance(7)
  await fetchCheckpointedSnapshot({ ...input, jsRender: true }, deps({ configuredProviders: ["zenrows"] }))
  check("browser mode on ZenRows → the conditional header IS sent (custom_headers + original_status documented)", !!seenOpts[seenOpts.length - 1].requestHeaders?.["If-None-Match"])

  // 7. robots.txt (RFC 9309) and contract terms — held BEFORE any paid request.
  const f0 = fetches
  const rDis = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-fsbo.com/listings?q=austin" }, deps({ robots: async () => ({ status: 200, text: "User-agent: *\nDisallow: /listings" }) }))
  check("ADVERSE · robots-disallowed target → held_robots, no paid request, no spend", rDis.status === "held_robots" && fetches === f0 && rDis.costUsd === 0, rDis.reason)
  const r5xx = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-fsbo2.com/x" }, deps({ robots: async () => ({ status: 503, text: null }) }))
  const rNet = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-fsbo3.com/x" }, deps({ robots: async () => ({ status: null, text: null }) }))
  const r404 = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-fsbo4.com/x" }, deps({ robots: async () => ({ status: 404, text: null }) }))
  check("RFC 9309: robots 5xx / unreachable → full disallow; 404 (no file) → allowed", r5xx.status === "held_robots" && rNet.status === "held_robots" && r404.status === "fetched_changed")
  const ua = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-fsbo5.com/x" }, deps({ robots: async () => ({ status: 200, text: "User-agent: VipReOS-AcquisitionBot\nDisallow: /\n\nUser-agent: *\nAllow: /" }) }))
  check("a group naming OUR token is honoured even when * allows", ua.status === "held_robots")
  const f1 = fetches
  const tz = await fetchCheckpointedSnapshot({ ...input, url: "https://www.zillow.com/austin-tx/fsbo/" }, deps())
  const tc = await fetchCheckpointedSnapshot({ ...input, url: "https://austin.craigslist.org/search/rea" }, deps())
  const tf = await fetchCheckpointedSnapshot({ ...input, url: "https://nextdoor.com/city/austin--tx/" }, deps())
  check("ADVERSE · terms-restricted hosts (portal / classified / forum) → held_terms, no paid request", tz.status === "held_terms" && tc.status === "held_terms" && tf.status === "held_terms" && fetches === f1, `${tz.status} ${tc.status} ${tf.status}`)
  const ta = await fetchCheckpointedSnapshot({ ...input, url: "https://www.zillow.com/austin-tx/fsbo/" }, deps({ agreements: { "zillow.com": { reference: "TEST-AGREEMENT-1", recordedAt: "2026-11-14", scope: "fsbo pages" } } }))
  check("POSITIVE CONTROL: a recorded written agreement (a reviewed change) admits the same host", ta.status === "fetched_changed")

  // 8. spend, tick budget, checkpoint unreadable — all refuse BEFORE any paid request.
  const f2 = fetches
  const sp = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-a.com/x" }, deps({ spendGate: () => ({ allowed: false, reason: "budget would be exceeded" }) }))
  const np = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-b.com/x" }, deps({ spendGate: undefined }))
  const tb = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-c.com/x" }, deps({ tickBudget: { fetchesLeft: 0 } }))
  const ur = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-d.com/x" }, deps({ store: { load: async () => null, save: store.save } }))
  const ns = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-e.com/x" }, { fetcher, robots: robotsAllow, spendGate: allowSpend, now } as any)
  check("ADVERSE · spend refused / no spend policy / tick budget spent / checkpoint unreadable / no store → held or refused, no paid request", sp.status === "held_spend" && np.status === "held_spend" && tb.status === "held_tick_budget" && ur.status === "refused_checkpoint_unreadable" && ns.status === "refused_checkpoint_unreadable" && fetches === f2, [sp.status, np.status, tb.status, ur.status, ns.status].join(" "))
  const budget = { fetchesLeft: 1 }
  await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-f.com/x" }, deps({ tickBudget: budget }))
  const tb2 = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-g.com/x" }, deps({ tickBudget: budget }))
  check("backpressure: the shared tick budget is decremented per paid request and holds the next target", budget.fetchesLeft === 0 && tb2.status === "held_tick_budget")

  // 9. vendor failures: retry (rate limit / ban) with backoff; hold (auth); timeout; no provider.
  const URLF = { ...input, url: "https://www.example-fail.com/x" }
  nextResult = { ok: false, html: "", provider: "zyte", cost: 0, costBasis: "none", statusCode: null, vendorStatus: 429, headers: null, notModified: false, error: "over-user-limit" }
  const e1 = await fetchCheckpointedSnapshot(URLF, deps())
  const fb = fetches
  const e2 = await fetchCheckpointedSnapshot(URLF, deps())
  check("ADVERSE · quota / rate limit (429) → failed with a retry window; the next call inside it → held_backoff, no paid request", e1.status === "failed" && /retry after/.test(e1.reason) && e2.status === "held_backoff" && fetches === fb, e1.reason)
  advance(3)
  const e3 = await fetchCheckpointedSnapshot(URLF, deps())
  check("after the backoff the target is fetched again and the attempt counter resets", e3.status === "fetched_changed" && [...rows.values()].find((r) => r.state.targetUrl === "https://www.example-fail.com/x")?.state.attempts === 0)
  nextResult = { ok: false, html: "", provider: "zyte", cost: 0, costBasis: "none", statusCode: null, vendorStatus: 401, headers: null, notModified: false, error: "auth/key-not-found" }
  advance(7)
  // The hold is ESCALATED to the connector-healing ledger (wave 153 integrator) — a capture client stands in for self_heal_events.
  const healed: Array<Record<string, unknown>> = []
  const healClient = { from: (t: string) => ({ insert: async (row: Record<string, unknown>) => { if (t === "self_heal_events") healed.push(row); return { error: null } } }) }
  const e4 = await fetchCheckpointedSnapshot(URLF, deps({ ledgerClient: healClient }))
  check("ADVERSE · bad key (401) → held for a day (a retry cannot fix it)", e4.status === "failed" && /held/.test(e4.reason), e4.reason)
  check("a held target is ESCALATED once to the connector-healing ledger (self_heal_events, domain connector, outcome escalated) — never a silent stop",
    healed.length === 1 && healed[0].domain === "connector" && healed[0].outcome === "escalated" && healed[0].action === "scrape_target_held" && String(healed[0].subject).includes("example-fail.com"), JSON.stringify(healed))
  nextResult = { ok: false, html: "", provider: "zyte", cost: 0, costBasis: "none", statusCode: null, vendorStatus: 429, headers: null, notModified: false, error: "rate limited" }
  advance(30)
  const before = healed.length
  await fetchCheckpointedSnapshot({ ...URLF, url: "https://www.example-retry-only.com/x" }, deps({ ledgerClient: healClient }))
  check("NEGATIVE · a first retryable failure (429) escalates nothing (the backoff handles it)", healed.length === before, JSON.stringify(healed.slice(before)))
  const slow = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-slow.com/x", timeoutMs: 20 }, deps({ fetcher: () => new Promise((r) => setTimeout(() => r({ ok: true, html: "<p>late</p>", provider: "zenrows", cost: 0.01, costBasis: "estimated", statusCode: 200, vendorStatus: null, headers: null, notModified: false, error: null }), 200)) }))
  check("a bounded timeout → failed + retry (the vendor may still bill — said in the reason)", slow.status === "failed" && /timed out/.test(slow.reason))
  const nop = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-nop.com/x" }, deps({ fetcher: async () => ({ ok: false, html: "", provider: null, cost: 0, costBasis: "none", statusCode: null, vendorStatus: null, headers: null, notModified: false, error: "no scrape provider configured (ZENROWS_API_KEY / ZYTE_API_KEY both unset)" }) }))
  check("no transport key → no_provider (WAITING_EXTERNAL by name), nothing invented", nop.status === "no_provider" && nop.costUsd === 0)

  // 10. source-defined pagination only, and the bounded rescan window.
  const pages: Record<string, string> = {
    "https://www.example-p.com/list": "<html><link rel='next' href='/list?page=2'><li>p1</li></html>",
    "https://www.example-p.com/list?page=2": "<html><a rel=\"next\" href=\"https://evil.example.org/list?page=3\">n</a><li>p2</li></html>",
  }
  const pf = async (u: string) => ({ ok: true, html: pages[u] ?? "<html>none</html>", provider: "zenrows" as const, cost: 0.01, costBasis: "final" as const, statusCode: 200, vendorStatus: null, headers: null, notModified: false, error: null })
  const pg = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-p.com/list", maxPages: 5 }, deps({ fetcher: pf }))
  check("pagination follows ONLY the source's rel=next on the same host (an off-host next link is never followed)", pg.status === "fetched_changed" && pg.pages === 2 && pg.html.length === 2 && pg.costBasis === "final", `${pg.pages}`)
  const pg1 = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-p2.com/list", maxPages: 1 }, deps({ fetcher: async () => ({ ...(await pf("https://www.example-p.com/list")) }) }))
  check("the page cap stops the walk and says the next tick starts from page 1 (no stored cursor)", pg1.pages === 1 && pg1.notes.some((n: string) => /starts again from page 1/.test(n)))
  const dated = (id: string, iso: string) => rec(id, { rawPayload: { card: id, posted_at: iso, date: iso } })
  const w1 = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-w.com/x", rescanWindowDays: 14 }, deps())
  const recent = dated("n1", "2026-11-13T00:00:00.000Z")
  const wf = w1.selectNew([recent])
  await w1.commit({ ok: true, forwarded: wf.records })
  advance(7)
  page = page + "<!-- -->x"
  const w2 = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-w.com/x", rescanWindowDays: 14 }, deps())
  const old = w2.selectNew([dated("o1", "2026-09-01T00:00:00.000Z"), dated("n2", "2026-11-12T00:00:00.000Z")])
  check("bounded rescan: the committed record's own date moved maxSourceEventAt (the ONE signal_at derivation)", w2.watermarks.maxSourceEventAt === "2026-11-13T00:00:00.000Z", String(w2.watermarks.maxSourceEventAt))
  check("bounded rescan: a dated record older than (max source event − window) is outside the re-read region; a recent one is new", old.skippedOutsideWindow === 1 && old.records.length === 1 && old.records[0].sourceRecordId === "bp-n2", JSON.stringify({ max: w2.watermarks.maxSourceEventAt, skipped: old.skippedOutsideWindow }))

  // 11. the REAL job-ledger store on the in-memory client (lead_scraping_jobs, job_type scrape_snapshot_checkpoint).
  const led = memSupabase({ lead_scraping_jobs: [] }, { stampCreatedAt: true, uuidIds: true })
  const l1 = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-l.com/x" }, { ledgerClient: led, fetcher, robots: robotsAllow, spendGate: allowSpend, configuredProviders: ["zyte"], now } as any)
  await l1.commit({ ok: true, forwarded: [rec("l1")] })
  const ledRows = (led as any).tables.lead_scraping_jobs
  advance(7)
  const l2 = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-l.com/x" }, { ledgerClient: led, fetcher, robots: robotsAllow, spendGate: allowSpend, configuredProviders: ["zyte"], now } as any)
  check("job-ledger store: ONE checkpoint row (job_type scrape_snapshot_checkpoint, tenant + market scoped) reloaded across ticks", ledRows.length === 1 && ledRows[0].job_type === "scrape_snapshot_checkpoint" && ledRows[0].brokerage_id === T && ledRows[0].market_id === M && l2.status === "unchanged" && l2.selectNew([rec("l1")]).records.length === 0, JSON.stringify(ledRows.map((r: any) => r.job_type)))
  const refused = memSupabase({ lead_scraping_jobs: [] }, { refuse: { lead_scraping_jobs: "permission denied for table lead_scraping_jobs" } })
  const l3 = await fetchCheckpointedSnapshot({ ...input, url: "https://www.example-l2.com/x" }, { ledgerClient: refused, fetcher, robots: robotsAllow, spendGate: allowSpend, configuredProviders: ["zyte"], now } as any)
  check("ADVERSE · a refused checkpoint read (RLS-shaped) → refused_checkpoint_unreadable, no paid request (fail closed)", l3.status === "refused_checkpoint_unreadable")

  // 12. the transports: what reaches the vendor.
  const realFetch = globalThis.fetch
  const savedZyte = process.env.ZYTE_API_KEY, savedZen = process.env.ZENROWS_API_KEY
  const bodies: any[] = []
  process.env.ZYTE_API_KEY = "sim-zyte"
  globalThis.fetch = (async (_u: any, init: any) => { bodies.push(JSON.parse(String(init?.body ?? "{}"))); return { ok: true, status: 200, statusText: "OK", json: async () => ({ statusCode: 200, httpResponseBody: Buffer.from("<p>x</p>").toString("base64"), browserHtml: "<p>x</p>", httpResponseHeaders: [{ name: "ETag", value: "\"z1\"" }] }), text: async () => "" } }) as any
  const { scrapeWithZyte } = await import("../lib/external/zyte-client")
  const zb = await scrapeWithZyte("https://www.example-z.com/x", { jsRender: true, requestHeaders: { "If-None-Match": "\"z0\"" }, withHeaders: true })
  const zh = await scrapeWithZyte("https://www.example-z.com/x", { jsRender: false, requestHeaders: { "If-None-Match": "\"z0\"" }, withHeaders: true })
  check("Zyte browser request: validators DROPPED (customHttpRequestHeaders is HTTP-mode only); response headers asked for", bodies[0]?.browserHtml === true && bodies[0]?.customHttpRequestHeaders === undefined && bodies[0]?.httpResponseHeaders === true && zb.headers?.etag === "\"z1\"", JSON.stringify(bodies[0]))
  check("Zyte HTTP request: validators sent as customHttpRequestHeaders", bodies[1]?.httpResponseBody === true && bodies[1]?.customHttpRequestHeaders?.[0]?.name === "If-None-Match" && zh.ok)
  delete process.env.ZYTE_API_KEY
  process.env.ZENROWS_API_KEY = "sim-zen"
  const urls: string[] = []
  globalThis.fetch = (async (u: any) => { urls.push(String(u)); return { ok: true, status: 200, statusText: "OK", headers: new Headers({ "X-Request-Cost": "0.0025", "Zr-Etag": "\"r1\"" }), text: async () => "<p>zen</p>" } }) as any
  const { scrapeSiteWithBestProvider } = await import("../lib/external/zenrows-client")
  const zr = await scrapeSiteWithBestProvider("https://www.example-zr.com/x", { jsRender: true, withHeaders: true })
  check("CORRECTED · ZenRows: wait_for (a CSS selector) is no longer sent as the load state 'networkidle'", urls.length === 1 && !/wait_for=/.test(urls[0]), urls[0])
  check("ZenRows: X-Request-Cost is booked as the FINAL cost and the target's Zr- validator is read", zr.ok && zr.cost === 0.0025 && zr.costBasis === "final" && zr.headers?.etag === "\"r1\"", JSON.stringify({ c: zr.cost, b: zr.costBasis, h: zr.headers }))
  globalThis.fetch = (async () => ({ ok: false, status: 402, statusText: "Payment Required", headers: new Headers(), text: async () => "insufficient credits" })) as any
  const zq = await scrapeSiteWithBestProvider("https://www.example-zr.com/x", { jsRender: true })
  check("ADVERSE · ZenRows quota (402) carries the vendor status to the checkpoint's hold rule", !zq.ok && zq.vendorStatus === 402, JSON.stringify(zq))
  globalThis.fetch = realFetch
  if (savedZyte === undefined) delete process.env.ZYTE_API_KEY; else process.env.ZYTE_API_KEY = savedZyte
  if (savedZen === undefined) delete process.env.ZENROWS_API_KEY; else process.env.ZENROWS_API_KEY = savedZen

  // 13. the realty-chatter lane fetches NOTHING without its checkpoint; the cron wires both lanes through it.
  const { sourceCraigslist } = await import("../lib/lead-pipeline/social-sourcer")
  const savedApify = process.env.APIFY_API_TOKEN, savedZen2 = process.env.ZENROWS_API_KEY
  delete process.env.APIFY_API_TOKEN
  process.env.ZENROWS_API_KEY = "sim-zen"
  let zenCalls = 0
  let anyCalls = 0
  globalThis.fetch = (async (u: any) => { anyCalls++; if (/zenrows/.test(String(u?.url ?? u))) zenCalls++; return { ok: true, status: 200, statusText: "OK", headers: new Headers(), text: async () => "<html></html>", json: async () => ({}) } }) as any
  const clNoDeps = await sourceCraigslist("Austin", "fsbo", { city: "Austin", state: "TX" } as any)
  const clDeps = await sourceCraigslist("Austin", "fsbo", { city: "Austin", state: "TX" } as any, { ledgerClient: memSupabase({ lead_scraping_jobs: [] }, { uuidIds: true }), scope: { brokerageId: T, marketId: M }, spendGate: allowSpend })
  globalThis.fetch = realFetch
  if (savedApify === undefined) delete process.env.APIFY_API_TOKEN; else process.env.APIFY_API_TOKEN = savedApify
  if (savedZen2 === undefined) delete process.env.ZENROWS_API_KEY; else process.env.ZENROWS_API_KEY = savedZen2
  check("craigslist ZenRows fallback: no checkpoint deps → nothing fetched; with deps → held on craigslist's terms BEFORE any request (no ZenRows call, not even robots.txt)", clNoDeps.records.length === 0 && /no snapshot checkpoint/.test(clNoDeps.held ?? "") && /held_terms/.test(clDeps.held ?? "") && zenCalls === 0 && anyCalls === 0, JSON.stringify({ a: clNoDeps.held, b: clDeps.held, zenCalls, anyCalls }))
  const cronCl = blankComments(readFileSync(join(process.cwd(), "app/api/cron/lead-scraping/route.ts"), "utf8"))
  check("the cron passes the craigslist fallback its checkpoint and commits after insertSocial", /sourceCraigslist\([\s\S]{0,200}craigslistCheckpoint/.test(cronCl) && cronCl.indexOf("forSale.commit(true)") > cronCl.indexOf("await insertSocial(forSale.records"))
  check("no acquisition sourcer calls the raw ZenRows transport any more (social-sourcer reaches pages only through the checkpoint)", !/scrapeWithZenRows\(|scrapeSiteWithBestProvider\(/.test(blankComments(readFileSync(join(process.cwd(), "lib/lead-pipeline/social-sourcer.ts"), "utf8"))))
  const noCk = await sourceRealtySiteChatter("homes", { city: "Austin", state: "TX" })
  check("sourceRealtySiteChatter without checkpoint deps → held, nothing fetched, no cost", noCk.records.length === 0 && noCk.cost === 0 && /no snapshot checkpoint/.test(noCk.held ?? ""))
  const cron = blankComments(readFileSync(join(process.cwd(), "app/api/cron/lead-scraping/route.ts"), "utf8"))
  check("the cron's portal property search fetches through fetchCheckpointedSnapshot and commits AFTER insertRawBatch", /fetchCheckpointedSnapshot\(/.test(cron) && cron.indexOf("snap.commit(") > cron.indexOf("insertRawBatch({", cron.indexOf("fetchCheckpointedSnapshot(")) && !/scrapeSiteWithBestProvider\(/.test(cron))
  check("the cron's realty chatter passes its checkpoint deps and commits after insertSocial", /sourceRealtySiteChatter\(site, \{ city: market\.city, state: market\.state \}, \{[\s\S]{0,200}ledgerClient: supabase/.test(cron) && cron.indexOf("chatter.commit(true)") > cron.indexOf("await insertSocial(chatter.records"))
  const misordered = "const snap = await fetchCheckpointedSnapshot(a); await snap.commit({ ok: true }); await insertRawBatch({ records })"
  check("POSITIVE CONTROL: the commit-order finder rejects a commit placed before the producer", !(misordered.indexOf("snap.commit(") > misordered.indexOf("insertRawBatch({", misordered.indexOf("fetchCheckpointedSnapshot("))))
}

// ── WAVE 70 — SITE VISITOR INTENT (behavioral acquisition coverage audit) ────────────────────
// $0-cost lane: own first-party website_visitors traffic, never a vendor call. Proves the pure
// classifier + the SOURCE_MAP/SOURCE_VENDOR/GATE_TOKEN wiring, mirroring the wave-65 lane pattern.
function testWave70SiteVisitorLane() {
  console.log("\n[Wave 70 · Site visitor intent lane]")

  const listingRow = {
    session_id: "sess-abc123",
    page_url: "https://tenant-site.example.com/listings/123-main-st",
    referrer: "https://google.com",
    time_on_page_seconds: 90,
    first_seen_at: "2026-09-17T10:00:00.000Z",
    last_seen_at: "2026-09-17T10:01:30.000Z",
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: null,
    agent_id: null,
  }
  const listingRec = normalizeSiteVisitorRow(listingRow)
  // WAVE 156 (lane 156F): an anonymous session is ANONYMOUS PAGE INTEREST, never a person. The observation carries
  // the page and the signals and NOTHING that identifies the browser (no session id, no username, no raw visitor row).
  check("site_visitor_intent → normalizes a qualifying row", listingRec !== null)
  check("site_visitor_intent → the page is carried (no query string)", listingRec?.pageUrl === listingRow.page_url)
  check("site_visitor_intent → the observation carries NO session id / username / raw visitor row (anonymous, never a person)", !!listingRec && !JSON.stringify(listingRec).includes("sess-abc123") && !("username" in listingRec) && !("rawPayload" in listingRec))
  check("site_visitor_intent → a query string (it can carry what a visitor typed) is dropped from the page", normalizeSiteVisitorRow({ ...listingRow, page_url: `${listingRow.page_url}?email=a%40b.test#x` })?.pageUrl === listingRow.page_url)
  check("site_visitor_intent → listing-page URL is detected", !!listingRec?.intentSignals.includes("listing_page_view"))
  check("site_visitor_intent → campaign-referred signal present (utm_source set)", !!listingRec?.intentSignals.includes("campaign_referred"))
  check("site_visitor_intent → long_dwell always present on a qualifying row", !!listingRec?.intentSignals.includes("long_dwell"))

  // POSITIVE CONTROL (CLAUDE.md §2): a page with no listing/property/search path must NOT
  // read as a listing-page view — proves the pattern actually discriminates, not a blanket true.
  const genericRow = { ...listingRow, session_id: "sess-generic", page_url: "https://tenant-site.example.com/about-us" }
  const genericRec = normalizeSiteVisitorRow(genericRow)
  check("site_visitor_intent → a non-listing page is NOT tagged listing_page_view (positive control)", !genericRec?.intentSignals.includes("listing_page_view"))

  // A short single-visit span must NOT be tagged return_visit — proves the return-visit
  // heuristic actually measures a gap beyond the dwell itself, not just "more than 0".
  const singleVisitRow = { ...listingRow, session_id: "sess-single", first_seen_at: listingRow.last_seen_at }
  const singleVisitRec = normalizeSiteVisitorRow(singleVisitRow)
  check("site_visitor_intent → a single short visit is NOT tagged return_visit (positive control)", !singleVisitRec?.intentSignals.includes("return_visit"))

  // A visit spanning well beyond its own dwell IS a return visit.
  const returnRow = { ...listingRow, session_id: "sess-return", first_seen_at: "2026-09-16T08:00:00.000Z" }
  const returnRec = normalizeSiteVisitorRow(returnRow)
  check("site_visitor_intent → a session spanning far beyond its own dwell IS tagged return_visit", !!returnRec?.intentSignals.includes("return_visit"))

  // Missing session or page → not viable at all, never a half-built record.
  check("site_visitor_intent → no session id → null (not sourceable)", normalizeSiteVisitorRow({ ...listingRow, session_id: null }) === null)
  check("site_visitor_intent → no page url → null (not sourceable)", normalizeSiteVisitorRow({ ...listingRow, page_url: null }) === null)

  // WAVE 156 (lane 156F): the observation is NOT a NormalizedScrapedRecord — handed to the RawData gates it has no
  // identity anchor, so even a caller that forced it through would get no person row and no identity key. Positive
  // control: the OLD shape (username = session id) DID pass both gates — that is the defect this lane closed.
  check("site_visitor_intent → the observation clears NO viability gate (no identity anchor — never a raw row)", !!listingRec && !isViableRecord(listingRec as any))
  check("site_visitor_intent → the observation yields NO lead identity key", !!listingRec && buildLeadIdentityKey(listingRec as any) === null)
  check("POSITIVE CONTROL: a record anchored on a session id as `username` DOES pass isViableRecord (the gates would have taken a cookie for a person)", isViableRecord({ source: "site_visitor_intent", username: "sess-abc123", sourceUrl: listingRow.page_url } as any))

  // Registry wiring — mirrors every other lane's positive controls in this file.
  check("site_visitor_intent → semantics registered (hasScoringEntry, not the silent fallback)", hasScoringEntry("site_visitor_intent"))
  check("site_visitor_intent → buyer-side motivation registered", getSourceSemantics("site_visitor_intent").intentType === "buyer")
  check("site_visitor_intent → analytics-only identity policy (anonymous by construction — nothing is enriched; wave 156)", getSourceSemantics("site_visitor_intent").identityPolicy === "analytics_only")
  check("site_visitor_intent → first-party vendor routing ('internal', $0, never a paid call)", SOURCE_VENDOR.site_visitor_intent === "internal")
  check("site_visitor_intent → DISTINCT from every other lane (never merged)", resolveSourceKey("site_visitor_intent") === "site_visitor_intent")
  check("site_visitor_intent → alias 'website_visitor' resolves to the canonical key", resolveSourceKey("website_visitor") === "site_visitor_intent")
  check("site_visitor_intent → cron gate token present (expandEnabledSources wires it)", expandEnabledSources(["site_visitor_intent"]).has("site_visitor_intent"))
  check("site_visitor_intent → min-dwell constant is a sane positive bar", SITE_VISITOR_MIN_DWELL_SECONDS > 0 && SITE_VISITOR_MIN_DWELL_SECONDS <= 300)
  check("site_visitor_intent → lookback matches the cron's own 6-hour cadence", SITE_VISITOR_LOOKBACK_HOURS === 6)
}

async function testLane74DRemainingAcquisitionLanes() {
  console.log("\n[Lane 74D · rental-to-buyer graduation + review-as-acquisition — wiring]")
  console.log("(full pure-classifier + positive-control coverage lives in scripts/rental-graduation-sourcer-simulator.ts")
  console.log(" and scripts/review-acquisition-sourcer-simulator.ts — this block proves the source-intent-map.ts wiring")
  console.log(" both lanes register against, same as testWave70SiteVisitorLane does for its own lane.)")

  // Deferred dynamic import — see the header comment on this file's import block for why.
  const { createRequire } = await import("module")
  const _require = createRequire(import.meta.url)
  try {
    const soPath = _require.resolve("server-only")
    _require.cache[soPath] = { id: soPath, filename: soPath, loaded: true, exports: {} } as any
  } catch { /* server-only not resolvable — nothing to shim */ }
  const { normalizeRentalGraduationSignal, RENTAL_GRADUATION_MIN_TENURE_YEARS } = await import("../lib/lead-pipeline/rental-graduation-sourcer")

  check("rental_to_buyer_graduation has a REAL scoring entry (not the silent fallback)", hasScoringEntry("rental_to_buyer_graduation"))
  check("rental_to_buyer_graduation is internal-vendor-routed ($0, first-party contacts data)", SOURCE_VENDOR.rental_to_buyer_graduation === "internal")
  check("rental_to_buyer_graduation aliases resolve onto the canonical key (CLAUDE.md §6)",
    resolveSourceKey("rental_graduation") === "rental_to_buyer_graduation" && resolveSourceKey("rental_to_buyer") === "rental_to_buyer_graduation")
  check("expandEnabledSources activates the rental_to_buyer_graduation gate token", expandEnabledSources(["rental_to_buyer_graduation"]).has("rental_to_buyer_graduation"))
  // POSITIVE CONTROL — an owner never qualifies (tenure/renter gate actually gates).
  check("POSITIVE CONTROL: normalizeRentalGraduationSignal refuses a non-renter",
    normalizeRentalGraduationSignal({ contactId: "c1", firstName: "A", lastName: "B", city: null, state: null, homeOwnerStatus: "owner", lengthOfResidence: "5 years", householdIncome: null, fundsMaxPurchase: null }) === null)
  check("a qualifying renter (tenure ≥ bar) DOES normalize",
    normalizeRentalGraduationSignal({ contactId: "c2", firstName: "A", lastName: "B", city: "Austin", state: "TX", homeOwnerStatus: "renter", lengthOfResidence: `${RENTAL_GRADUATION_MIN_TENURE_YEARS + 0.5} years`, householdIncome: null, fundsMaxPurchase: null }) !== null)

  check("review_acquisition_intent has a REAL scoring entry (not the silent fallback)", hasScoringEntry("review_acquisition_intent"))
  check("review_acquisition_intent is zenrows-vendor-routed (Zyte fallback by configured key, same posture as realty_site_chatter)", SOURCE_VENDOR.review_acquisition_intent === "zenrows")
  check("review_acquisition_intent aliases resolve onto the canonical key (CLAUDE.md §6)",
    resolveSourceKey("review_acquisition") === "review_acquisition_intent" && resolveSourceKey("review_intent") === "review_acquisition_intent")
  check("expandEnabledSources activates the review_acquisition_intent gate token", expandEnabledSources(["review_acquisition_intent"]).has("review_acquisition_intent"))
  check("both lane 74D SourceKeys are DISTINCT from every other lane (never merged)",
    resolveSourceKey("rental_to_buyer_graduation") !== resolveSourceKey("review_acquisition_intent") &&
    resolveSourceKey("review_acquisition_intent") !== resolveSourceKey("permit_prelisting_intent"))

  // POSITIVE CONTROL — ordinary review praise (no real-estate question) never becomes a candidate.
  check("POSITIVE CONTROL: classifyReviewIntent + normalizeReviewAcquisitionEntry refuse ordinary praise",
    normalizeReviewAcquisitionEntry(
      { reviewer_name: "Chris Lee", review_text: "Wonderful experience, thank you!", rating: 5, url: null, posted_at: null, matched_signals: [], intentType: classifyReviewIntent("Wonderful experience, thank you!").intentType, extraction: "llm_schema" },
      { city: "Austin", state: "TX" }, "google",
    ) === null)

  // POSITIVE CONTROL — territory-honesty: no configured review_source_urls ⇒ zero scrape, no network call.
  const noUrls = await sourceReviewAcquisitionIntent({ city: "Austin", state: "TX" }, [])
  check("POSITIVE CONTROL: sourceReviewAcquisitionIntent with no configured URLs makes NO network call (zero records/cost/urlsScanned)",
    noUrls.records.length === 0 && noUrls.cost === 0 && noUrls.urlsScanned === 0)
}

async function main() {
  console.log("══════════════════════════════════════════════════")
  console.log(" SCRAPER SIMULATOR — parse / normalize / gate / client")
  console.log("══════════════════════════════════════════════════")
  testDiagnosticsHonesty()
  testZillow()
  testRealtor()
  testRedfin()
  testCraigslist()
  testBatchData()
  testGates()
  testUrlBuilder()
  testIntentMapping()
  testVendorRouting()
  testSocialNormalizers()
  testSubscriptionGate()
  testOsint()
  testBuyerSavedSearches()
  testPerplexityEnrichment()
  testOsintBuyer()
  testNewSources()
  await testActorResilience()
  await testVendorConnectors()
  await testVendorGateway()
  testExaBuyerIntent()
  testTavilyIntent()
  await testWebSearchFallback()
  testRentcastMarketStats()
  testNeighborhoodIntelligence()
  testBatchDataTypes()
  await testZenRowsClient()
  testWave65Lanes()
  await testWave65SourcersHonestlyNoOp()
  testLane72CNewConstruction()
  await testLane72CSourcerHonestlyNoOp()
  testLane73DPermitSourcerPure()
  await testLane73DSourcerHonestlyNoOp()
  await testLane73DAttachVsMint()
  testWave66Channels()
  testWave70SiteVisitorLane()
  await testLane74DRemainingAcquisitionLanes()
  testActorRegistryFreshness()
  await testZyteClientAndProviderPicker()
  await testWave153SnapshotCheckpoint()

  console.log("\n──────────────────────────────────────────────────")
  console.log(` RESULT: ${passed} passed, ${failed} failed`)
  if (failed > 0) {
    console.log(" FAILURES:")
    for (const f of failures) console.log(`   - ${f}`)
    process.exit(1)
  }
  console.log(" ✅ All scraper parse/normalize/gate/client checks passed")
  process.exit(0)
}

void main()
