// lib/content-intel/topic-themes.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE PURE HALF OF TOPIC INTELLIGENCE (wave 145, lane 145G — owner ruling 22). The source census, the theme vocabulary and the
// extractors that turn each survivor's rows into THEMES with their evidence (source, timestamp, the accessible engagement
// evidence and its basis, confidence) — never a competitor's creative, never a customer's words, never a private metric.
// No I/O: the pass that reads the tables and files the themes in the ONE pool is lib/content-intel/topic-intelligence.ts
// (runTopicIntelligencePass); the competitor-ad promoter (lib/competitive-intel/promote-to-topic-bank.ts) files
// competitorAdTheme; the TV lane (lib/marketing/ctv-lane.ts) reads TopicEvidence. The full ruling text and the NEVER list are
// in topic-intelligence.ts's header. Pure / I-O split as in lib/lead-magnets/book-publishing.ts + book-publishing-produce.ts.

import { EXCLUDED_TOPIC_RULES } from "./local-intel"

// ── The census ────────────────────────────────────────────────────────────────────────────────────

export const TOPIC_SOURCE_CLASSES = [
  "competitor_ad", "competitor_post", "viral_pattern", "local_event", "local_news", "property_value_trend", "market_change",
  "customer_question", "education_gap", "ai_search_gap", "community_interest", "tenant_performance", "public_market_research",
] as const
export type TopicSourceClass = (typeof TOPIC_SOURCE_CLASSES)[number]

/** Every ruling-22 source → the survivor that feeds the ONE pool (file:function). */
export const TOPIC_SOURCE_CENSUS: Readonly<Record<TopicSourceClass, { writer: string; reads: string; since: string }>> = Object.freeze({
  competitor_ad:        { writer: "lib/competitive-intel/promote-to-topic-bank.ts promoteCompetitorAdsToTopicBank", reads: "competitor_ads", since: "wave 36" },
  competitor_post:      { writer: "lib/content-intel/topic-intelligence.ts runTopicIntelligencePass", reads: "competitor_content (detected_topics)", since: "wave 145" },
  viral_pattern:        { writer: "lib/content-intel/topic-intelligence.ts runTopicIntelligencePass", reads: "competitor_content (format + hook vs the competitor's own typical post)", since: "wave 145" },
  local_event:          { writer: "lib/content-intel/local-intel.ts runLocalIntelPass", reads: "web_search / NewsAPI.ai / tenant calendar feeds", since: "wave 144" },
  local_news:           { writer: "lib/content-intel/local-intel.ts runLocalIntelPass", reads: "web_search / NewsAPI.ai / tenant RSS feeds", since: "wave 144" },
  property_value_trend: { writer: "lib/content-intel/topic-intelligence.ts runTopicIntelligencePass", reads: "market_data (price trends)", since: "wave 145" },
  market_change:        { writer: "lib/content-intel/topic-intelligence.ts runTopicIntelligencePass", reads: "market_data (months of supply, 90-day trend)", since: "wave 145" },
  customer_question:    { writer: "lib/content-intel/topic-intelligence.ts runTopicIntelligencePass", reads: "messages (inbound) + listing_inquiries — themes and counts only", since: "wave 145" },
  education_gap:        { writer: "lib/content-intel/topic-intelligence.ts runTopicIntelligencePass", reads: "customer questions × learning_modules coverage", since: "wave 145" },
  ai_search_gap:        { writer: "lib/content-intel/topic-intelligence.ts runTopicIntelligencePass", reads: "ai_search_citation_observations", since: "wave 145" },
  community_interest:   { writer: "app/api/cron/content-intel-reddit/route.ts (and the rss / apify / exa twins) + lib/competitive-intel/brand-listening.ts + lib/content-intel/topic-intelligence.ts runTopicIntelligencePass (Reddit trends)", reads: "public chatter, feeds, brand mentions; Reddit trends count the filed threads' labels week over week", since: "waves 18-143" },
  tenant_performance:   { writer: "lib/content-intel/performance-aggregator.ts (content_topic_bank.performance_score)", reads: "content_topic_uses × engagement", since: "wave 19" },
  public_market_research: { writer: "lib/content-intel/topic-intelligence.ts runTopicIntelligencePass", reads: "raw_scraped_leads subject_kind market / job_civic_event / anonymous_question (Exa cited public pages through the ONE RawData producer — lib/lead-pipeline/exa-sourcer.ts), within their TTL", since: "wave 150" },
})

// ── WAVE 159 (lane 159G) — THE DISCOVERY SOURCE LADDER: every way to learn what a community is asking, with its rights ──────
// Owner: "if we can't use nextdoor and facebook groups then we need to find the same info some other way as well as tracking."
// Directive (159G): "Inspect each source's access/robots/terms, copyright/usage and latency. If unauthorized, hold it and run the
// next legal source; never block content intelligence simply because Facebook/Nextdoor is unavailable."
// This is the CENSUS above, extended per SOURCE with what a person needs to decide: how we reach it, the rights a topic from it
// carries at the ONE intake, its public terms and robots as READ (with the date; "NOT REACHED" when the page could not be read —
// never guessed), the usage limit, how fresh it is, the survivor that produces from it, and its status today. A HELD row names
// `next` — the legal source that runs instead (nextLegalTopicSource follows it). The two collection doors that touch a held
// platform (content-intel-community, content-intel-apify) refuse through THE ONE SOURCE-RIGHTS GATE
// (lib/intent/movement-source-registry.ts sourceRightsDecision) — this table describes, the gate decides.
// Rights/robots discipline applied from plugins/ecc/skills/data-scraper-agent ("Respect crawl rules; use public APIs when
// available"): a row whose robots disallows us is never a scrape row; an official API is preferred where one exists.

export type DiscoverySourceStatus = "live" | "terms_unverified" | "not_connected" | "owner_held" | "held_unauthorized" | "manual_only"

export interface DiscoverySourceRow {
  key: string
  /** Plain English — what a person reads. */
  label: string
  /** The directive's own words for the rung. */
  directiveRung: string
  access: string
  /** The rights a topic from this source carries at the ONE intake (topic-intake.ts TopicRights). */
  rights: "licensed" | "own_content" | "public_read_reworded" | "public_citation" | "first_party" | "none"
  terms: { url: string | null; read: string; summary: string }
  robots: string
  usage: string
  latency: string
  /** The survivor that produces from it (file + function), or null when nothing is built. */
  producer: string | null
  /** The scheduled door it runs in (a CRON_REGISTRY path), or null (an action, or nothing scheduled). */
  cron: string | null
  topicKinds: string[]
  status: DiscoverySourceStatus
  statusReason: string
  /** For a held row: the source that runs instead. */
  next: string | null
  /** The SOURCE_AUTHORIZATION_REQUIRED key the gate checks, when the source is gated. */
  authorizationKey?: string
  /** WAVE 159 ROUND Z (ZD1): the EXACT owner or tenant action that opens this source where it does not run today — plain English,
   *  shown on the ladder. Absent = it already runs for every tenant with nothing to grant. */
  ownerAction?: string
}

export const DISCOVERY_STATUS_LABELS: Readonly<Record<DiscoverySourceStatus, string>> = Object.freeze({
  live: "Running", terms_unverified: "Running — terms not yet verified (listed for the owner's review)", not_connected: "Not connected",
  owner_held: "Waiting on an owner grant", held_unauthorized: "Held — no recorded authorization", manual_only: "Manual notes only — never collected automatically",
})

const READ_0412 = "2026-12-04"

export const TOPIC_DISCOVERY_LADDER: ReadonlyArray<DiscoverySourceRow> = Object.freeze([
  { key: "google_trends", label: "Google search interest (aggregate)", directiveRung: "Google Trends (aggregate intent)", access: "official API (alpha)",
    rights: "licensed", terms: { url: "https://developers.google.com/search/apis/trends", read: READ_0412, summary: "alpha, by application only; consistently scaled interest, rolling five years, daily to yearly, by country and sub-region" },
    robots: "not applicable — API only; trends.google.com is never scraped", usage: "a relative index stays relative (never a search count)", latency: "daily",
    producer: "lib/content-intel/search-demand.ts trendsProducer", cron: "/api/cron/content-intel-scan", topicKinds: ["google_trends"],
    status: "owner_held", statusReason: "Google's Trends API is an application-only alpha and no grant is on record", next: "search_console", ownerAction: "The platform owner applies for Google's Trends API and records the grant; until then nothing is requested." },
  { key: "search_console", label: "Your site's Google search queries (aggregate)", directiveRung: "Search Console (aggregate intent)", access: "official API (OAuth, the tenant's own verified site)",
    rights: "first_party", terms: { url: "https://developers.google.com/webmaster-tools/limits", read: READ_0412, summary: "per-site and per-user query limits (1,200 queries a minute per site); the tenant's own data" },
    robots: "not applicable — API only", usage: "anonymized-query and row-truncation caveats ride every idea", latency: "two to three days behind",
    producer: "lib/content-intel/search-demand.ts searchConsoleProducer", cron: "/api/cron/content-intel-scan", topicKinds: ["search_demand_search_console"],
    status: "owner_held", statusReason: "no Search Console adapter or read-only grant exists for any tenant yet", next: "first_party_questions", ownerAction: "The office connects its own verified site to Google Search Console with read-only access; no adapter is built yet, so this is also a build request." },
  { key: "youtube_video_search", label: "YouTube video search", directiveRung: "authorized Google/YouTube video search", access: "official API (YouTube Data API, a key)",
    rights: "public_citation", terms: { url: "https://developers.google.com/youtube/terms/developer-policies", read: READ_0412, summary: "refresh or delete stored API data within 30 days (III.E.4); no scraping (III.E.6); no derived metrics (III.E.4.h)" },
    robots: "not applicable — API only", usage: "titles cited and linked, never copied; stored data refreshed within the policy window", latency: "same day",
    producer: null, cron: null, topicKinds: [], status: "not_connected", statusReason: "no YouTube Data API producer is built; the legacy 'YouTube search' source type runs licensed web search (below)", next: "local_news_calendars", ownerAction: "The platform owner records a YouTube Data API key and asks for the producer to be built under the 30-day refresh rule." },
  { key: "local_news_calendars", label: "Local news and community calendars", directiveRung: "public local newspaper/community calendars", access: "licensed search provider + the tenant's own RSS / iCal feeds",
    rights: "public_citation", terms: { url: null, read: READ_0412, summary: "search results arrive as title + snippet + link from the licensed provider; a feed is a syndication document the publisher offers" },
    robots: "checked before every feed fetch (lib/assets/screenshot-capture.ts isRobotsAllowed)", usage: "title ≤ 200 and excerpt ≤ 280 characters, source credited and linked — never a body", latency: "twice daily",
    producer: "lib/content-intel/local-intel.ts runLocalIntelPass", cron: "/api/cron/local-intel", topicKinds: ["local_fact", "news_article"],
    status: "live", statusReason: "runs for every tenant with an active territory", next: null },
  { key: "civic_agendas", label: "City and county events, zoning and agendas", directiveRung: "official city/county events and zoning agendas", access: "the tenant's own city / county RSS or iCal feeds + cited public research",
    rights: "public_citation", terms: { url: null, read: READ_0412, summary: "official public notices; each fact keeps its publisher and link" },
    robots: "checked before every feed fetch", usage: "facts with date, place and source — never a full notice", latency: "twice daily",
    producer: "lib/content-intel/local-intel.ts runLocalIntelPass", cron: "/api/cron/local-intel", topicKinds: ["local_fact"],
    status: "live", statusReason: "runs where the tenant added its city or county feed", next: null, ownerAction: "The office adds its city or county's own public events or agenda feed (RSS or iCal) under Topic sources; each feed is fetched only where its robots rules allow." },
  { key: "community_market_updates", label: "Community-level market figures", directiveRung: "MLS-compliant community-level market updates", access: "the tenant's own market statistics (market_data)",
    rights: "first_party", terms: { url: null, read: READ_0412, summary: "aggregate community figures the tenant already holds — never a single listing's or a person's data" },
    robots: "not applicable — own records", usage: "a market statistic is never a home's value", latency: "as the tenant's market data refreshes",
    producer: "lib/content-intel/topic-intelligence.ts runTopicIntelligencePass", cron: "/api/cron/local-intel", topicKinds: ["topic_intelligence"],
    status: "live", statusReason: "runs daily in the first-party topic sweep", next: null },
  { key: "first_party_questions", label: "Questions your own visitors and clients ask", directiveRung: "first-party website search/chat FAQs and support questions", access: "the tenant's own chat widget, portal, consented search statements, site and portal search log (counted, never read), messages, inquiries and support tickets",
    rights: "first_party", terms: { url: null, read: READ_0412, summary: "the tenant's own records — counted, never quoted" },
    robots: "not applicable — own records", usage: "a theme only once three different people asked it; the asker's words and identity never leave the counter", latency: "same day (chat) to daily (sweep)",
    producer: "lib/customer-intelligence/website-question-topics.ts considerCustomerQuestion; lib/content-intel/topic-intelligence.ts runTopicIntelligencePass; lib/content-intel/search-demand.ts firstPartyDemandProducer; lib/content-intel/search-demand.ts siteSearchDemandProducer", cron: "/api/cron/local-intel", topicKinds: ["website_question", "topic_intelligence", "search_demand_first_party"],
    status: "live", statusReason: "runs for every tenant", next: null },
  { key: "first_party_engagement", label: "What your audience engaged with (QR scans, email clicks, posts)", directiveRung: "tracking (first-party engagement)", access: "the tenant's own QR scans, newsletter clicks and published-post engagement",
    rights: "first_party", terms: { url: null, read: READ_0412, summary: "the tenant's own measurements, aggregated per topic" },
    robots: "not applicable — own records", usage: "distinct scanners and click rates per topic — never who scanned or clicked", latency: "daily",
    producer: "lib/content-intel/performance-aggregator.ts aggregatePerformance; lib/repurpose/refurbish-run.ts produceOwnContentWinnerTopics", cron: "/api/cron/content-performance-aggregator", topicKinds: ["own_content_winner", "own_content_outcome"],
    status: "live", statusReason: "runs daily for every topic that seeded a piece", next: null },
  // WAVE 159 ROUND Y (lane Y10 — owner ruling DG-06, 2026-12-09, superseding the 2026-12-07 "Reddit stays" row): HELD for the whole
  // platform until the platform's data/licensing owner records Reddit's commercial data agreement and a second staff member
  // co-signs it (lib/content-intel/reddit-scraper.ts decideRedditAccess — the one platform gate). The adapter stays dormant-ready;
  // the next legal source below runs instead (the alternate pipeline already wired in /api/cron/local-intel).
  { key: "reddit_public", label: "Public Reddit discussions", directiveRung: "permitted public Reddit discussions/FAQs", access: "Reddit's data API, only under a recorded platform agreement (none on record)",
    rights: "public_read_reworded", terms: { url: "https://redditinc.com/policies/data-api-terms", read: `NOT REACHED ${READ_0412}`, summary: "could not be read from this environment (redditinc.com and reddit.com/robots.txt unreachable) — not guessed; the owner's ruling requires Reddit's own commercial agreement before any automated read" },
    robots: `NOT REACHED ${READ_0412}`, usage: "once an agreement is recorded: topics reworded, never copied; no author kept and no poster identified; a thread deleted at Reddit is retired here; nothing kept past the agreement's retention", latency: "daily once authorized",
    producer: "lib/content-intel/reddit-scraper.ts readRedditTopThreads", cron: "/api/cron/content-intel-reddit", topicKinds: ["reddit_thread"],
    status: "held_unauthorized", statusReason: "held for the whole platform until Reddit's commercial data agreement is recorded by the platform's licensing owner and co-signed by a second staff member; a community moderator's permission alone never opens it", next: "first_party_questions", ownerAction: "The platform's licensing owner records Reddit's commercial data agreement (license, permitted endpoints, retention, rate limit) and a second staff member co-signs it." },
  { key: "permit_dashboards", label: "Public permit counts", directiveRung: "public city permitting dashboards", access: "public permit data through the evidence path (counts, never an address or owner)",
    rights: "public_citation", terms: { url: null, read: READ_0412, summary: "official public records, counted in two equal windows" },
    robots: "per dashboard — the evidence path's own checks", usage: "a trend of counts; never an outreach list", latency: "as the dashboard publishes",
    producer: "lib/intent/movement-signals.ts referEvidenceSignal", cron: "/api/cron/permit-signal-scan", topicKinds: ["local_permit_trend"],
    status: "live", statusReason: "runs where a public permit source is configured for the territory", next: null, ownerAction: "The office's territory city must have its public permit dataset in the open-data registry; a city that is not registered is named in the daily coverage report and never scraped." },
  { key: "events_organizations", label: "Visitor bureau, chamber and community-organization events", directiveRung: "Eventbrite/visitor bureau/chamber/community organizations", access: "the organization's own RSS / iCal feed (Eventbrite's API is not connected)",
    rights: "public_citation", terms: { url: "https://www.eventbrite.com/help/en-us/articles/833731/eventbrite-api-terms-of-use/", read: `NOT REACHED ${READ_0412}`, summary: "Eventbrite's API terms could not be read (refused) — its API stays unconnected; organizations' own feeds are used" },
    robots: "checked before every feed fetch", usage: "event facts with date, place and source", latency: "twice daily",
    producer: "lib/content-intel/local-intel.ts runLocalIntelPass", cron: "/api/cron/local-intel", topicKinds: ["local_fact"],
    status: "live", statusReason: "runs where the tenant added an organization's feed", next: null, ownerAction: "The office adds a visitor bureau's, chamber's or community organization's own public events feed (RSS or iCal); Eventbrite stays unconnected until its terms can be read and accepted." },
  { key: "licensed_news", label: "Licensed local news", directiveRung: "licensed syndicated local news", access: "the owner-selected news provider (NewsAPI.ai / Event Registry)",
    rights: "licensed", terms: { url: null, read: READ_0412, summary: "provider license on the platform key or the tenant's own key" },
    robots: "not applicable — licensed API", usage: "headline credited and linked — never the article", latency: "twice daily",
    producer: "lib/content-intel/local-intel.ts runLocalIntelPass", cron: "/api/cron/local-intel", topicKinds: ["news_article"],
    status: "live", statusReason: "runs when a news key is present; without one the leg is a published blind spot", next: null, ownerAction: "The office or the platform adds a news provider key; without one this source stays a published blind spot." },
  { key: "audience_questions", label: "Anonymous questions your team hears", directiveRung: "tenant-supplied anonymous audience questions", access: "a note the team saves on the content intelligence page",
    rights: "own_content", terms: { url: null, read: READ_0412, summary: "the tenant's own observation — no name, no contact detail (refused at intake)" },
    robots: "not applicable — own notes", usage: "reworded topic only", latency: "immediate",
    producer: "lib/content-intel/public-chatter-topics.ts saveManualTopicObservation", cron: null, topicKinds: ["own_observation", "manual_link"],
    status: "live", statusReason: "available to every tenant", next: null },
  { key: "network_patterns", label: "What worked for other offices (anonymized, opt-in)", directiveRung: "measurable successful tenant-created campaigns shared with opt-in/aggregation", access: "the network benchmark cells (opt-in, at least five tenants and thirty events per cell)",
    rights: "first_party", terms: { url: null, read: READ_0412, summary: "strategy PATTERNS only — never another tenant's leads, emails, identities or private assets" },
    robots: "not applicable — aggregate", usage: "a published cell needs five contributing tenants, thirty events and no tenant above 60% of it", latency: "per aggregation run",
    producer: "lib/intelligence/network-benchmarks.ts publishBenchmarkCells", cron: null, topicKinds: [],
    status: "live", statusReason: "a tenant contributes only after opting in (off by default)", next: null, ownerAction: "The office opts in to sharing anonymized campaign patterns (off by default)." },
  // WAVE 159 ROUND Z (lane ZD1, directive §13.1 "permissioned newsletters"): a publisher's newsletter the team subscribed to WITH the
  // publisher's permission to learn from it. Ideas only — reworded, never quoted, never a contact list. No producer is built, so it is
  // listed NOT CONNECTED (a person may save what they read as an anonymous note through audience_questions) and names its live next.
  { key: "permissioned_newsletters", label: "Newsletters you subscribe to with the publisher's permission", directiveRung: "permissioned newsletters", access: "a newsletter the team receives with the publisher's written permission to learn from it",
    rights: "public_read_reworded", terms: { url: null, read: "2026-12-13", summary: "each publisher's own permission, recorded by the team — no permission, no use" },
    robots: "not applicable — received by email, never crawled", usage: "the idea only, reworded; never a quote, a subscriber or a contact", latency: "as each newsletter arrives",
    producer: null, cron: null, topicKinds: [], status: "not_connected", statusReason: "no newsletter reader is built; a person may save what they learned as an anonymous note", next: "first_party_questions", ownerAction: "The office records each publisher's written permission, and a newsletter reader is built; until then a person may save what they learned as an anonymous note." },
  // ── HELD: the platforms the owner named. Nothing here is collected automatically; each names the source that runs instead. ──
  { key: "nextdoor", label: "Nextdoor", directiveRung: "(replaced) Nextdoor neighborhood posts", access: "login-only neighborhood network",
    rights: "none", terms: { url: "https://nextdoor.com/member_agreement/", read: `NOT REACHED ${READ_0412}`, summary: "member agreement could not be read (503); the registry's own license row says manual collection only" },
    robots: `nextdoor.com/robots.txt read ${READ_0412}: every agent disallowed site-wide except two preview paths`, usage: "a person may note what they saw by hand — never collected automatically", latency: "—",
    producer: "lib/content-intel/public-chatter-topics.ts researchCommunityPostTopics (refused by the gate)", cron: "/api/cron/content-intel-community", topicKinds: ["community_post"],
    status: "manual_only", statusReason: "its terms allow manual collection only — no authorization can open it", next: "first_party_questions", authorizationKey: "nextdoor_intent", ownerAction: "None can open it: its terms allow manual collection only. A person may note what they saw by hand." },
  { key: "facebook_groups", label: "Facebook groups", directiveRung: "(ideas only) Facebook group questions", access: "a public group, through the existing Apify fabric",
    rights: "public_read_reworded", terms: { url: "https://www.facebook.com/terms", read: "2026-12-03", summary: "§3.2: no automated access or collection without Meta's prior permission (effective 2025-01-01)" },
    robots: "facebook.com/robots.txt read 2026-12-03: automated collection prohibited without express written permission; every agent disallowed", usage: "ideas only, reworded; never a member, never a lead", latency: "daily once authorized",
    producer: "lib/content-intel/public-chatter-topics.ts normalizeFacebookGroupItems", cron: "/api/cron/content-intel-apify", topicKinds: ["facebook_group_question"],
    status: "held_unauthorized", statusReason: "held for every group until a tenant admin records an authorization for that public group (basis, reference, logged-out check)", next: "first_party_questions", authorizationKey: "facebook_group", ownerAction: "An office admin records an authorization for that public group (basis, reference and a logged-out check)." },
  { key: "meta_ad_library", label: "Meta Ad Library (competitor ads)", directiveRung: "(ideas only) competitor ads — a public ad library route with proper rights", access: "Meta's official Ad Library API (housing ads) — or the Apify actor once an authorization is recorded",
    rights: "public_read_reworded", terms: { url: "https://developers.facebook.com/docs/graph-api/reference/ads_archive/", read: READ_0412, summary: "official API: ad_type HOUSING_ADS returns housing ads; an access token is required; non-EU ads return only when political or issue ads" },
    robots: "facebook.com/robots.txt read 2026-12-03: every agent disallowed", usage: "concepts only — no ad wording, no borrowed metric", latency: "daily once authorized",
    producer: "lib/content-intel/public-chatter-topics.ts normalizeMetaAdItems", cron: "/api/cron/content-intel-apify", topicKinds: ["meta_ad_creative"],
    status: "held_unauthorized", statusReason: "held until a tenant admin records an Ad Library authorization (normally the official API contract)", next: "local_news_calendars", authorizationKey: "meta_ad_library", ownerAction: "An office admin records an Ad Library authorization, normally Meta's official API contract." },
] as DiscoverySourceRow[])

/** PURE — the source to run when `key` is held: follow `next` to the first RUNNING row (cycle-safe). null = none named.
 *  WAVE 159 ROUND Z (lane ZD1, PUNCHLIST P20): with MEASURED yields, the running source with the best measured yield is chosen instead
 *  of the static `next` (rankTopicSourcesByYield); without enough measurement the static `next` stands — the choice says which. */
export function nextLegalTopicSource(key: string, yields?: readonly TopicSourceYield[] | null): DiscoverySourceRow | null {
  const byKey = new Map(TOPIC_DISCOVERY_LADDER.map((r) => [r.key, r]))
  if (yields && yields.length) {
    const ranked = rankTopicSourcesByYield(yields)
    if (ranked.choice && ranked.choice.key !== key) return byKey.get(ranked.choice.key) ?? null
  }
  const seen = new Set<string>()
  let row = byKey.get(key)
  while (row && !seen.has(row.key)) {
    seen.add(row.key)
    if (row.key !== key && row.status === "live") return row
    row = row.next ? byKey.get(row.next) : undefined
  }
  return null
}

/** One running source's MEASURED yield over a window: topics it filed, how many seeded a piece, and — where delivery evidence was read —
 *  how many of those pieces were delivered (null = delivery not measured; never a zero). Counts only (no person, no private record). */
export interface TopicSourceYield { key: string; filed: number; used: number; delivered: number | null }
/** P20 policy — a PRODUCT CHOICE, said so it never reads as evidence: a source needs this many filed topics before its yield is
 *  compared; fewer and the ladder's static order stands. */
export const TOPIC_SOURCE_YIELD_POLICY = Object.freeze({ minFiled: 5 })

/** PURE (P20) — per-kind counts → per-ladder-source yields (a kind counts toward every LIVE row that lists it; said in the note). */
export function topicSourceYieldsFromKinds(kinds: ReadonlyArray<{ kind: string; filed: number; used: number; delivered?: number | null }>): TopicSourceYield[] {
  return TOPIC_DISCOVERY_LADDER.filter((r) => r.status === "live" && r.topicKinds.length).map((r) => {
    const mine = kinds.filter((k) => r.topicKinds.includes(k.kind))
    const deliveredKnown = mine.length > 0 && mine.every((k) => typeof k.delivered === "number")
    return { key: r.key, filed: mine.reduce((n, k) => n + (Number(k.filed) || 0), 0), used: mine.reduce((n, k) => n + (Number(k.used) || 0), 0), delivered: deliveredKnown ? mine.reduce((n, k) => n + (Number(k.delivered) || 0), 0) : null }
  }).filter((y) => y.filed > 0)
}

/** PURE (P20) — rank the LIVE ladder sources by measured yield: delivered ÷ filed where delivery was measured, else used ÷ filed (and
 *  said so). A source under the sample floor is "too few to compare" and never chosen on yield; a held or unknown key never at all. */
export function rankTopicSourcesByYield(yields: readonly TopicSourceYield[]): { choice: { key: string; label: string; why: string } | null; ranked: Array<{ key: string; label: string; filed: number; used: number; delivered: number | null; yield: number | null; basis: "delivered" | "used" | "too_few"; note: string }> } {
  const live = new Map(TOPIC_DISCOVERY_LADDER.filter((r) => r.status === "live").map((r) => [r.key, r]))
  const ranked = yields.filter((y) => live.has(y.key)).map((y) => {
    const filed = Math.max(0, Math.floor(Number(y.filed) || 0)), used = Math.max(0, Math.floor(Number(y.used) || 0))
    const delivered = typeof y.delivered === "number" && Number.isFinite(y.delivered) ? Math.max(0, Math.floor(y.delivered)) : null
    const enough = filed >= TOPIC_SOURCE_YIELD_POLICY.minFiled
    const basis: "delivered" | "used" | "too_few" = !enough ? "too_few" : delivered !== null ? "delivered" : "used"
    const value = basis === "delivered" ? delivered! / filed : basis === "used" ? used / filed : null
    return { key: y.key, label: live.get(y.key)!.label, filed, used, delivered, yield: value === null ? null : Math.round(value * 1000) / 1000, basis,
      note: basis === "too_few" ? `${filed} filed — too few to compare (needs ${TOPIC_SOURCE_YIELD_POLICY.minFiled})`
        : basis === "delivered" ? `${delivered} delivered of ${filed} filed (${used} used)` : `${used} of ${filed} filed seeded a piece (delivery not measured)` }
  }).sort((a, b) => (b.yield ?? -1) - (a.yield ?? -1) || b.filed - a.filed)
  const best = ranked.find((r) => r.yield !== null && r.yield > 0) ?? null
  return { choice: best ? { key: best.key, label: best.label, why: `chosen by measured yield: ${best.note}` } : null, ranked }
}

/** PURE — the ladder row a gated authorization key belongs to (the doors name it in a refusal). */
export function discoveryRowForAuthorizationKey(authorizationKey: string): DiscoverySourceRow | null {
  return TOPIC_DISCOVERY_LADDER.find((r) => r.authorizationKey === authorizationKey) ?? null
}

/** What a topic can become (ruling 22: posts, lead magnets, education, local market content, property-value commentary, video, podcast, books, TV). */
export const TOPIC_FEEDS = ["social_post", "lead_magnet", "education", "local_market", "property_value_commentary", "video", "podcast", "book", "ctv_ad"] as const
export type TopicFeed = (typeof TOPIC_FEEDS)[number]

/** The evidence every intelligence topic carries (content_topic_bank.raw_data.topic_evidence). */
export interface TopicEvidence {
  source_class: TopicSourceClass
  /** The table / provider the evidence was read from. */
  source: string
  /** When the source last observed it (ISO). */
  observed_at: string
  window_days: number
  engagement: {
    /** public_counts = counts anyone can see on the post; search_rank_proxy = the search provider's ranking score (documented, NOT engagement);
     *  internal_count = this tenant's own records; observation_count = monitor observations; none = no engagement evidence. */
    basis: "public_counts" | "search_rank_proxy" | "internal_count" | "observation_count" | "none"
    metrics: Record<string, number>
  }
  confidence: number
  confidence_basis: string
  theme_key: string
  /** Always true: a theme, never creative. */
  theme_only: true
  /** Always false: nothing here is a competitor's private metric. */
  private_metrics: false
  feeds: TopicFeed[]
  /** Facts the writer may state (figures from the tenant's own market data, with source + date) — nothing else. */
  facts?: string[]
  /** WAVE 159 ROUND Z (lane ZD1): a TREND theme's signal quality (assessTrendSignal) — present only where the producer claims a trend. */
  signal?: TrendSignal
  /** ZD1 (brief from evidence): what the trend's own observations keep returning to — single TERMS counted across the reworded
   *  consumer questions (a term in ≥ 2 of them), never a phrase or a sentence — with the question count, the communities and the
   *  communities that are the tenant's own territory. The campaign brief (topic-intake.ts composeTrendCampaignBrief) is built from it. */
  recurring?: { terms: string[]; question_threads: number; threads: number; communities: string[]; places: string[] }
}

// ── The theme vocabulary (pure) ───────────────────────────────────────────────────────────────────

interface ThemeRule { key: string; label: string; re: RegExp; categories: string[]; feeds: TopicFeed[] }

/**
 * The real-estate question themes — a TOPIC label each, mapped to the categories the pool's readers already filter on
 * (buyer_advice / seller_advice / finance / market_education / neighborhood / home_improvement / regulation). Deliberately
 * absent: schools, safety, demographics, places of worship (steering — screened again by EXCLUDED_TOPIC_RULES).
 */
export const REAL_ESTATE_THEMES: ReadonlyArray<ThemeRule> = [
  { key: "closing_costs", label: "Closing costs — what they are and who pays them", re: /\bclosing costs?\b|\bcash to close\b|\bclosing fees?\b/i, categories: ["buyer_advice", "finance"], feeds: ["social_post", "lead_magnet", "education", "video", "podcast", "book"] },
  { key: "mortgage_rates", label: "Mortgage rates and what they mean for a payment", re: /\b(?:mortgage|interest) rates?\b|\brates? (?:going|drop|rise|coming down)\b/i, categories: ["finance", "buyer_advice"], feeds: ["social_post", "education", "video", "podcast"] },
  { key: "down_payment", label: "Down payments and assistance programs", re: /\bdown ?payments?\b|\bdown payment assistance\b/i, categories: ["finance", "buyer_advice"], feeds: ["social_post", "lead_magnet", "education", "video", "book"] },
  { key: "pre_approval", label: "Getting pre-approved before you shop", re: /\bpre-?approv\w*|\bpre-?qualif\w*/i, categories: ["finance", "buyer_advice"], feeds: ["social_post", "education", "video"] },
  { key: "credit", label: "Credit and qualifying for a mortgage", re: /\bcredit (?:score|report|history)\b/i, categories: ["finance", "buyer_advice"], feeds: ["education", "video", "podcast"] },
  { key: "home_inspection", label: "Home inspections — what they find and what happens next", re: /\binspections?\b|\binspector\b/i, categories: ["buyer_advice", "home_improvement"], feeds: ["social_post", "lead_magnet", "education", "video"] },
  { key: "appraisal", label: "Appraisals and what happens when one comes in low", re: /\bapprais\w*/i, categories: ["buyer_advice", "seller_advice", "finance"], feeds: ["education", "video", "podcast"] },
  { key: "home_value", label: "What a home is worth — and how the market sets it", re: /\bwhat(?:'s| is) (?:my|our) (?:home|house) worth\b|\bhome(?:'s)? (?:value|worth)\b|\bhouse value\b|\bcomps?\b/i, categories: ["seller_advice", "market_education"], feeds: ["lead_magnet", "property_value_commentary", "video", "local_market"] },
  { key: "property_taxes", label: "Property taxes and exemptions", re: /\bproperty tax\w*|\bhomestead\b/i, categories: ["finance", "regulation"], feeds: ["education", "video", "podcast"] },
  { key: "insurance", label: "Homeowners and flood insurance", re: /\b(?:homeowners?|flood|wind|hazard) insurance\b|\binsurance (?:premium|rates?|costs?)\b/i, categories: ["finance", "regulation"], feeds: ["education", "video", "podcast"] },
  { key: "hoa", label: "HOAs and condo associations", re: /\bhoa\b|\bhomeowners? association\b|\bcondo (?:fees?|association)\b/i, categories: ["buyer_advice", "regulation"], feeds: ["education", "video"] },
  { key: "pricing_strategy", label: "Pricing a home to sell", re: /\blist(?:ing)? price\b|\bpric(?:e|ing) (?:my|our|your|the) (?:home|house)\b|\boverpric\w*/i, categories: ["seller_advice", "market_education"], feeds: ["social_post", "lead_magnet", "video", "book"] },
  { key: "home_prep", label: "Preparing a home for sale", re: /\bstag(?:e|ing)\b|\bdeclutter\w*|\bcurb appeal\b|\brepairs? before (?:listing|selling)\b/i, categories: ["seller_advice", "home_improvement"], feeds: ["social_post", "lead_magnet", "video", "book"] },
  { key: "selling_timeline", label: "How long it takes to sell — and the best time to list", re: /\bhow long (?:does it take |will it take )?to sell\b|\bdays on market\b|\bbest time to (?:sell|list|buy)\b/i, categories: ["seller_advice", "market_education"], feeds: ["social_post", "video", "local_market"] },
  { key: "buying_process", label: "How buying a home works, step by step", re: /\bfirst[- ]time (?:home ?)?buyers?\b|\bhow (?:do i|to) buy\b|\bbuying process\b/i, categories: ["buyer_advice"], feeds: ["lead_magnet", "education", "video", "book"] },
  { key: "offers_negotiation", label: "Offers, contingencies and negotiation", re: /\bmultiple offers\b|\bbidding wars?\b|\bcounter ?offers?\b|\bnegotiat\w*|\bcontingenc\w*/i, categories: ["buyer_advice", "seller_advice"], feeds: ["social_post", "education", "video", "podcast"] },
  { key: "escrow_title", label: "Earnest money, escrow and title", re: /\bearnest money\b|\bescrow\b|\btitle (?:company|insurance|search)\b/i, categories: ["buyer_advice", "regulation"], feeds: ["education", "video"] },
  { key: "new_construction", label: "Buying new construction", re: /\bnew construction\b|\bnew builds?\b|\bbuilder incentives?\b/i, categories: ["buyer_advice", "market_education"], feeds: ["social_post", "video", "local_market"] },
  { key: "relocation", label: "Relocating to the area", re: /\brelocat\w*|\bmoving (?:here|to the area|to town)\b/i, categories: ["buyer_advice", "neighborhood"], feeds: ["lead_magnet", "video", "local_market"] },
  { key: "investment_property", label: "Buying an investment or rental property", re: /\b(?:rental|investment) propert\w*|\bcash flow\b|\blandlord\b/i, categories: ["market_education", "finance"], feeds: ["education", "video", "podcast", "book"] },
  { key: "equity_refinance", label: "Home equity and refinancing", re: /\brefinanc\w*|\bhome equity\b|\bheloc\b|\bcash[- ]out\b/i, categories: ["finance"], feeds: ["education", "video", "podcast", "property_value_commentary"] },
  { key: "market_conditions", label: "What the local market is doing", re: /\bhousing market\b|\bmarket (?:update|crash|correction|conditions?)\b|\b(?:buyer|seller)'?s market\b|\binventory\b/i, categories: ["market_education"], feeds: ["social_post", "video", "podcast", "local_market", "ctv_ad"] },
  { key: "agent_compensation", label: "How agent compensation works", re: /\bcommissions?\b|\bagent fees?\b|\bbuyer(?:'s)? agent (?:fee|compensation)\b/i, categories: ["regulation", "buyer_advice", "seller_advice"], feeds: ["education", "video"] },
  { key: "renovation_permits", label: "Renovations and permits", re: /\bpermits?\b|\brenovat\w*|\bremodel\w*/i, categories: ["home_improvement", "regulation"], feeds: ["social_post", "video"] },
  { key: "hazard_risk", label: "Flood zones, storms and disclosures", re: /\bflood zones?\b|\bhurricane\w*|\bwind mitigation\b|\bwildfires?\b/i, categories: ["regulation", "home_improvement"], feeds: ["education", "video", "lead_magnet"] },
]

/** PURE. The themes a text touches (a topic label each — the text itself is never kept). */
function themesOf(text: string): ThemeRule[] {
  const t = String(text ?? "")
  return REAL_ESTATE_THEMES.filter((r) => r.re.test(t))
}

/** PURE. The steering reason a text is excluded for, or null (the ONE list — local-intel's). */
function excludedTopicReason(text: string): string | null {
  for (const r of EXCLUDED_TOPIC_RULES) if (r.pattern.test(String(text ?? ""))) return r.reason
  return null
}

/** PURE. Is a message a QUESTION? A question mark, or an interrogative opening. */
export function isQuestion(text: string): boolean {
  const t = String(text ?? "").trim()
  return /\?/.test(t) || /^(?:how|what|when|where|why|who|which|can|could|should|would|is|are|do|does|did|will)\b/i.test(t)
}

/** Fewer distinct askers than this and a question theme stays private (one person's question never becomes public content). */
export const MIN_DISTINCT_ASKERS = 3
/** A competitor post at or above this many times the competitor's own median ranking/engagement is a high-engagement pattern. */
export const VIRAL_MULTIPLE = 2

const clamp01 = (n: number) => Math.max(0, Math.min(1, Math.round(n * 100) / 100))
const slug = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80)
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length === 0 ? 0 : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2 }

/** A theme ready for the pool (pure output of the extractors). */
export interface IntelTheme {
  title: string
  valueAngle: string
  categories: string[]
  engagementScore: number
  sourceUrl: string | null
  topicPostedAt: string
  expiresDays: number
  geo: { cities?: string[]; states?: string[]; zip_codes?: string[] } | null
  evidence: TopicEvidence
}

// ── Extractors (pure) ─────────────────────────────────────────────────────────────────────────────

export interface CompetitorContentRow {
  competitor_id: string | null; platform: string | null; content_type: string | null; content_url: string | null
  detected_topics: string[] | null; hook_type: string | null; engagement_rate: number | null; is_high_performing: boolean | null
  likes_count: number | null; comments_count: number | null; shares_count: number | null; views_count: number | null
  observed_at: string | null; posted_at: string | null
}

/** PURE. Competitor PUBLIC POST themes (detected topic labels only — never the caption) with the accessible engagement evidence. */
export function competitorPostThemes(rows: readonly CompetitorContentRow[], now: Date): { themes: IntelTheme[]; dropped: Record<string, number> } {
  const dropped: Record<string, number> = {}
  const byTopic = new Map<string, { label: string; posts: CompetitorContentRow[] }>()
  for (const r of rows) {
    for (const raw of r.detected_topics ?? []) {
      const label = String(raw ?? "").replace(/\s+/g, " ").trim()
      if (label.length < 3) continue
      const why = excludedTopicReason(label)
      if (why) { dropped[`excluded_topic:${why}`] = (dropped[`excluded_topic:${why}`] ?? 0) + 1; continue }
      const k = slug(label)
      const cur = byTopic.get(k) ?? { label, posts: [] }
      cur.posts.push(r)
      byTopic.set(k, cur)
    }
  }
  const themes: IntelTheme[] = []
  for (const [k, { label, posts }] of byTopic) {
    if (posts.length < 2) { dropped.single_post = (dropped.single_post ?? 0) + 1; continue }
    const counted = posts.filter((p) => [p.likes_count, p.comments_count, p.shares_count].some((x) => typeof x === "number"))
    const publicTotal = counted.reduce((s, p) => s + (p.likes_count ?? 0) + (p.comments_count ?? 0) + (p.shares_count ?? 0), 0)
    const proxy = posts.map((p) => (typeof p.engagement_rate === "number" ? p.engagement_rate : 0))
    const basis: TopicEvidence["engagement"]["basis"] = counted.length > 0 ? "public_counts" : proxy.some((x) => x > 0) ? "search_rank_proxy" : "none"
    const newest = posts.map((p) => p.observed_at ?? p.posted_at ?? "").filter(Boolean).sort().pop() ?? now.toISOString()
    const competitors = new Set(posts.map((p) => p.competitor_id).filter(Boolean)).size
    const engagementScore = basis === "public_counts" ? Math.min(100, Math.round(25 * Math.log10(1 + publicTotal))) : Math.min(100, Math.round(median(proxy)))
    const theme = themesOf(label)[0]
    themes.push({
      title: `Competitors are posting about: ${label}`.slice(0, 200),
      valueAngle: `${posts.length} public competitor posts (${competitors} competitor${competitors === 1 ? "" : "s"}) covered this in the window — make the clearer, local, original version. Use your own words; never reuse their wording, images or hooks.`,
      categories: [...new Set([...(theme?.categories ?? ["market_education"]), "competitor_intel", "topic_intelligence"])],
      engagementScore,
      sourceUrl: posts.find((p) => p.content_url)?.content_url ?? null,
      topicPostedAt: newest,
      expiresDays: 14,
      geo: null,
      evidence: {
        source_class: "competitor_post", source: "competitor_content", observed_at: newest, window_days: 30,
        engagement: { basis, metrics: basis === "public_counts" ? { public_interactions: publicTotal, posts_with_counts: counted.length, posts: posts.length } : { posts: posts.length, median_rank_score: median(proxy), high_ranked: posts.filter((p) => p.is_high_performing).length } },
        confidence: clamp01(0.4 + 0.1 * Math.min(4, posts.length) + (competitors > 1 ? 0.1 : 0)),
        confidence_basis: `${posts.length} posts, ${competitors} competitor(s)${basis === "search_rank_proxy" ? "; engagement is the search provider's ranking proxy, not interactions (platform counts need the competitor's own authorisation)" : ""}`,
        theme_key: `competitor_post:${k}`, theme_only: true, private_metrics: false,
        feeds: theme?.feeds ?? ["social_post", "video"],
      },
    })
  }
  return { themes, dropped }
}

/** PURE. HIGH-ENGAGEMENT PATTERNS: a format + opening hook that outperformed the competitor's own typical post (a pattern, not creative). */
export function viralPatternThemes(rows: readonly CompetitorContentRow[], now: Date): IntelTheme[] {
  const byCompetitor = new Map<string, CompetitorContentRow[]>()
  for (const r of rows) {
    const k = r.competitor_id ?? "unknown"
    byCompetitor.set(k, [...(byCompetitor.get(k) ?? []), r])
  }
  const patterns = new Map<string, { contentType: string; hook: string; platform: string; lifts: number[]; posts: number; newest: string }>()
  for (const posts of byCompetitor.values()) {
    const score = (p: CompetitorContentRow) => (typeof p.likes_count === "number" || typeof p.comments_count === "number" ? (p.likes_count ?? 0) + (p.comments_count ?? 0) + (p.shares_count ?? 0) : (p.engagement_rate ?? 0))
    const base = median(posts.map(score))
    if (posts.length < 3 || base <= 0) continue
    for (const p of posts) {
      const lift = score(p) / base
      if (lift < VIRAL_MULTIPLE) continue
      const contentType = p.content_type ?? "post", hook = p.hook_type ?? "unclassified", platform = p.platform ?? "social"
      const k = `${slug(platform)}:${slug(contentType)}:${slug(hook)}`
      const cur = patterns.get(k) ?? { contentType, hook, platform, lifts: [], posts: 0, newest: "" }
      cur.lifts.push(lift); cur.posts++
      cur.newest = [cur.newest, p.observed_at ?? p.posted_at ?? ""].sort().pop() ?? ""
      patterns.set(k, cur)
    }
  }
  return [...patterns.entries()].map(([k, v]) => {
    const lift = Math.round(median(v.lifts) * 10) / 10
    return {
      title: `What is outperforming: ${v.contentType.replace(/_/g, " ")} on ${v.platform} that opens with a ${v.hook.replace(/_/g, " ")} hook`.slice(0, 200),
      valueAngle: `${v.posts} competitor post(s) of this shape drew about ${lift}× that competitor's own typical post. Use the SHAPE (format and opening) for your own original topic — never their words, footage or offer. No result is promised.`,
      categories: ["market_education", "viral_pattern", "topic_intelligence"],
      engagementScore: Math.min(100, Math.round(60 + 10 * (lift - VIRAL_MULTIPLE))),
      sourceUrl: null,
      topicPostedAt: v.newest || now.toISOString(),
      expiresDays: 14,
      geo: null,
      evidence: {
        source_class: "viral_pattern" as const, source: "competitor_content", observed_at: v.newest || now.toISOString(), window_days: 30,
        engagement: { basis: "search_rank_proxy" as const, metrics: { posts: v.posts, median_lift: lift } },
        confidence: clamp01(0.5 + 0.1 * Math.min(3, v.posts)),
        confidence_basis: `lift measured against each competitor's OWN median (${v.posts} post(s)); a pattern, never a guarantee`,
        theme_key: `viral_pattern:${k}`, theme_only: true as const, private_metrics: false as const,
        feeds: ["social_post", "video", "ctv_ad"] as TopicFeed[],
      },
    }
  })
}

/** `channel` (wave 154, lane 154G1): "support" = a user_to_brokerage support ticket's subject + description. A ticket is a
 *  request, not always phrased as a question, so it counts without the question test; like every row here it yields only a
 *  theme LABEL and a distinct-asker COUNT — the ticket's text never leaves this function (directive G2 / G6 support canary). */
export interface QuestionRow { contact_key: string | null; text: string | null; at: string | null; channel?: "message" | "inquiry" | "support" }

/** PURE. CUSTOMER QUESTION themes — counts per theme of distinct askers; never the words, never who. */
export function customerQuestionThemes(rows: readonly QuestionRow[], now: Date): { themes: IntelTheme[]; askersByTheme: Map<string, number>; dropped: Record<string, number> } {
  const dropped: Record<string, number> = {}
  const askers = new Map<string, Set<string>>()
  const newest = new Map<string, string>()
  const supportThemes = new Set<string>()
  for (const r of rows) {
    const text = String(r.text ?? "")
    if (r.channel !== "support" && !isQuestion(text)) continue
    const why = excludedTopicReason(text)
    if (why) { dropped[`excluded_topic:${why}`] = (dropped[`excluded_topic:${why}`] ?? 0) + 1; continue }
    // Wave 155 (lane 155F, PRIV-003 — "minimum distinct askers enforced"): a row with NO asker key cannot be proven a DIFFERENT
    // person. It used to count as a fresh asker each time (`anon:${set.size}`), so three anonymous rows — possibly one person —
    // cleared the floor and one private question could become public content. It is now not counted, and said.
    if (!r.contact_key) { if (themesOf(text).length > 0) dropped.unidentified_asker = (dropped.unidentified_asker ?? 0) + 1; continue }
    for (const t of themesOf(text)) {
      if (r.channel === "support") supportThemes.add(t.key)
      const set = askers.get(t.key) ?? new Set<string>()
      set.add(r.contact_key)
      askers.set(t.key, set)
      newest.set(t.key, [newest.get(t.key) ?? "", r.at ?? ""].sort().pop() ?? "")
    }
  }
  const askersByTheme = new Map<string, number>()
  const themes: IntelTheme[] = []
  for (const rule of REAL_ESTATE_THEMES) {
    const n = askers.get(rule.key)?.size ?? 0
    if (n === 0) continue
    askersByTheme.set(rule.key, n)
    if (n < MIN_DISTINCT_ASKERS) { dropped.too_few_askers = (dropped.too_few_askers ?? 0) + 1; continue }
    const at = newest.get(rule.key) || now.toISOString()
    themes.push({
      title: `Your clients keep asking: ${rule.label}`,
      valueAngle: `${n} different people asked about this in your own messages and inquiries in the last 30 days — answer it once, clearly, in your voice. (Counts only: no client's words or identity are stored.)`,
      categories: [...new Set([...rule.categories, "customer_question", "topic_intelligence"])],
      engagementScore: Math.min(100, 20 * n),
      sourceUrl: null,
      topicPostedAt: at,
      expiresDays: 30,
      geo: null,
      evidence: {
        source_class: "customer_question", source: supportThemes.has(rule.key) ? "messages (inbound) + listing_inquiries + support_tickets (user_to_brokerage) — counts only" : "messages (inbound) + listing_inquiries", observed_at: at, window_days: 30,
        engagement: { basis: "internal_count", metrics: { distinct_askers: n } },
        confidence: clamp01(0.5 + 0.1 * Math.min(4, n - MIN_DISTINCT_ASKERS + 1)),
        confidence_basis: `${n} distinct askers (threshold ${MIN_DISTINCT_ASKERS})`,
        theme_key: `customer_question:${rule.key}`, theme_only: true, private_metrics: false, feeds: rule.feeds,
      },
    })
  }
  return { themes, askersByTheme, dropped }
}

export interface ModuleRow { title: string | null; summary: string | null; gap_tags: string[] | null; status: string | null }

/** PURE. EDUCATION GAPS — question themes (asked by enough people) that no published education module covers. */
export function educationGapThemes(askersByTheme: ReadonlyMap<string, number>, modules: readonly ModuleRow[], now: Date): IntelTheme[] {
  // Only a PUBLISHED module reaches a client (learning_modules.status CHECK: draft / pending_review / published / archived / rejected).
  const live = modules.filter((m) => m.status === "published")
  const covered = (rule: ThemeRule) => live.some((m) => rule.re.test(`${m.title ?? ""} ${m.summary ?? ""} ${(m.gap_tags ?? []).join(" ")}`))
  const out: IntelTheme[] = []
  for (const rule of REAL_ESTATE_THEMES) {
    const n = askersByTheme.get(rule.key) ?? 0
    if (n < MIN_DISTINCT_ASKERS || covered(rule)) continue
    out.push({
      title: `Education gap: ${rule.label}`,
      valueAngle: `${n} clients asked about this and none of your ${live.length} education module(s) covers it — a guide, a short video or a module closes the gap.`,
      categories: [...new Set([...rule.categories, "education_gap", "topic_intelligence"])],
      engagementScore: Math.min(100, 20 * n + 10),
      sourceUrl: null,
      topicPostedAt: now.toISOString(),
      expiresDays: 30,
      geo: null,
      evidence: {
        source_class: "education_gap", source: "customer questions × learning_modules", observed_at: now.toISOString(), window_days: 30,
        engagement: { basis: "internal_count", metrics: { distinct_askers: n, modules_checked: live.length } },
        confidence: 0.6, confidence_basis: "a theme match against module titles, summaries and gap tags (a module may cover it in other words)",
        theme_key: `education_gap:${rule.key}`, theme_only: true, private_metrics: false,
        feeds: [...new Set<TopicFeed>(["education", "lead_magnet", ...rule.feeds])],
      },
    })
  }
  return out
}

export interface CitationRow { query: string | null; outcome: string | null; competitors_cited: string[] | null; platform: string | null; observed_at: string | null }

/** PURE. AI-SEARCH GAPS — the questions the monitor asks where answers name competitors and not the tenant. */
export function aiSearchGapThemes(rows: readonly CitationRow[], now: Date): IntelTheme[] {
  const byQuery = new Map<string, { query: string; observed: number; missed: number; competitorCites: number; platforms: Set<string>; newest: string }>()
  for (const r of rows) {
    const q = String(r.query ?? "").replace(/\s+/g, " ").trim()
    if (!q || r.outcome === "not_checked") continue
    if (excludedTopicReason(q)) continue
    const k = slug(q)
    const cur = byQuery.get(k) ?? { query: q, observed: 0, missed: 0, competitorCites: 0, platforms: new Set<string>(), newest: "" }
    cur.observed++
    if (r.outcome === "not_cited") { cur.missed++; cur.competitorCites += (r.competitors_cited ?? []).length }
    if (r.platform) cur.platforms.add(r.platform)
    cur.newest = [cur.newest, r.observed_at ?? ""].sort().pop() ?? ""
    byQuery.set(k, cur)
  }
  const out: IntelTheme[] = []
  for (const [k, v] of byQuery) {
    if (v.missed === 0 || v.competitorCites === 0) continue
    const theme = themesOf(v.query)[0]
    out.push({
      title: `AI search answers this without you: "${v.query}"`.slice(0, 200),
      valueAngle: `${v.missed} of ${v.observed} AI-search answers to this question named ${v.competitorCites} competitor citation(s) and not you — publish the clearest answer (FAQ, article, short video). Visibility is never promised.`,
      categories: [...new Set([...(theme?.categories ?? ["market_education"]), "ai_search_gap", "topic_intelligence"])],
      engagementScore: Math.min(100, 15 * v.missed + 10 * v.competitorCites),
      sourceUrl: null,
      topicPostedAt: v.newest || now.toISOString(),
      expiresDays: 30,
      geo: null,
      evidence: {
        source_class: "ai_search_gap", source: "ai_search_citation_observations", observed_at: v.newest || now.toISOString(), window_days: 30,
        engagement: { basis: "observation_count", metrics: { observations: v.observed, not_cited: v.missed, competitor_citations: v.competitorCites, platforms: v.platforms.size } },
        confidence: clamp01(0.5 + 0.1 * Math.min(4, v.observed)),
        confidence_basis: `${v.observed} monitor observation(s) on ${v.platforms.size} platform(s)`,
        theme_key: `ai_search_gap:${k}`, theme_only: true, private_metrics: false,
        feeds: [...new Set<TopicFeed>(["education", "social_post", "video", ...(theme?.feeds ?? [])])],
      },
    })
  }
  return out
}

export interface MarketDataRow {
  zip_code: string | null; city: string | null; state: string | null; market_area: string | null; data_date: string | null; source_type: string | null
  median_sale_price: number | null; price_trend_pct_1yr: number | null
  months_of_inventory: number | null; avg_days_on_market: number | null
}
// NOT read: price_trend_pct_90d (no writer — the ONE market_data writer, lib/intelligence/market-insight-generator.ts, never
// sets it) and price_trend_pct_30d (that writer stores a constant 0). The 90-day move is DERIVED from the tenant's own
// median_sale_price history instead (two written columns, two dated rows) — never a column nobody fills.

/**
 * The market classification by months of supply — `.claude/skills/realestate-market` "Market Type Criteria" (Strong Seller's
 * < 2, Seller's 2-3, Balanced 4-6, Buyer's 6-8, Strong Buyer's > 8). The gaps the table leaves (3-4) read as the nearer band.
 */
function marketClassFromSupply(months: number): "strong_sellers" | "sellers" | "balanced" | "buyers" | "strong_buyers" {
  if (months < 2) return "strong_sellers"
  if (months < 4) return "sellers"
  if (months <= 6) return "balanced"
  if (months <= 8) return "buyers"
  return "strong_buyers"
}

const MARKET_STALE_DAYS = 90

/**
 * CANARY 17 (wave 150, lane 150KLMO): what market_data.median_sale_price MEASURES depends on the tier that wrote it. RentCast
 * `/markets` (and a scraped listing page) publish the median ASKING price of homes listed for sale — the column name is
 * historical; only an MLS / IDX feed or a manual import of closed sales is a SALE price. An agents' CMA average is an opinion of
 * value, never market data (lib/market-reports/research.ts says the same) — such a row is dropped, counted.
 */
function priceBasisOf(sourceType: string | null | undefined): { word: string; trendWord: string } | null {
  switch (sourceType) {
    case "mls_feed": case "idx_broker": case "manual_import": return { word: "Median sale price", trendWord: "Median sale-price trend" }
    case "cma_aggregate": return null
    default: return { word: "Median asking price of listed homes", trendWord: "Median asking-price trend (listings)" }
  }
}

/** The theme a cited civic / job event takes when it names no housing topic (a market-level label, never a person). */
const LOCAL_ECONOMY_THEME: ThemeRule = { key: "local_economy", label: "Local jobs and projects — what they mean for housing here", re: /$^/, categories: ["market_education", "neighborhood"], feeds: ["social_post", "video", "podcast", "local_market"] }

/** A cited public-market observation (raw_scraped_leads, C35 evidence subject) as the topic pass reads it. */
export interface PublicResearchRow {
  subject_kind: string | null
  source_record_id: string | null
  proof_urls: string[] | null
  ttl_expires_at: string | null
  observed_at: string | null
  city: string | null
  state: string | null
  raw_data: { title?: unknown; excerpt?: unknown; publisher?: unknown; published?: unknown; url?: unknown } | null
}

/**
 * PURE. PUBLIC-MARKET RESEARCH → themes (wave 150, lane 150KLMO — directive 150L, canary 8). Each Exa observation that entered
 * THE ONE producer as a market fact, a civic / job event or an anonymous question becomes a THEME label (the vocabulary above)
 * with its CITATION (url, publisher, published date) as the only facts — never the page's words beyond its title, never a
 * person, never an account. Expired observations (past their C35 TTL), steering topics and pages with no openable URL are
 * dropped and counted.
 */
export function publicResearchThemes(rows: readonly PublicResearchRow[], now: Date): { themes: IntelTheme[]; dropped: Record<string, number> } {
  const dropped: Record<string, number> = {}
  const drop = (k: string) => { dropped[k] = (dropped[k] ?? 0) + 1 }
  const byTheme = new Map<string, { rule: ThemeRule; rows: PublicResearchRow[]; urls: string[] }>()
  for (const r of rows) {
    if (!["market", "job_civic_event", "anonymous_question"].includes(String(r.subject_kind))) { drop("not_an_evidence_subject"); continue }
    if (r.ttl_expires_at && Date.parse(r.ttl_expires_at) < now.getTime()) { drop("expired_observation"); continue }
    const url = [...(r.proof_urls ?? []), typeof r.raw_data?.url === "string" ? r.raw_data.url : ""].find((u) => /^https?:\/\//i.test(u))
    if (!url) { drop("no_citation"); continue }
    const text = `${String(r.raw_data?.title ?? "")} ${String(r.raw_data?.excerpt ?? "")}`
    if (excludedTopicReason(text)) { drop("steering_topic"); continue }
    // A civic / job event (an employer expansion, a WARN closure, a base or campus project, a rezoning) rarely uses a housing
    // word — it is still housing-relevant market evidence, so it takes the local-economy theme when no housing theme matches.
    const rule = themesOf(text)[0] ?? (r.subject_kind === "job_civic_event" ? LOCAL_ECONOMY_THEME : null)
    if (!rule) { drop("no_real_estate_theme"); continue }
    const area = [r.city, r.state].filter(Boolean).join(", ") || "the market"
    const key = `${rule.key}:${slug(area)}`
    const e = byTheme.get(key) ?? { rule, rows: [], urls: [] }
    e.rows.push(r); if (!e.urls.includes(url)) e.urls.push(url)
    byTheme.set(key, e)
  }
  const themes: IntelTheme[] = []
  for (const [key, e] of byTheme) {
    const first = e.rows[0]
    const area = [first.city, first.state].filter(Boolean).join(", ") || "the market"
    const newest = e.rows.map((r) => r.observed_at ?? "").sort().pop() || now.toISOString()
    const facts = e.rows.slice(0, 5).map((r) => `"${String(r.raw_data?.title ?? "untitled").slice(0, 160)}" — ${String(r.raw_data?.publisher ?? "public page")}${r.raw_data?.published ? `, published ${String(r.raw_data.published).slice(0, 10)}` : ""} (${(r.proof_urls ?? [])[0] ?? String(r.raw_data?.url ?? "")})`)
    themes.push({
      title: `${e.rule.label} — ${area}`.slice(0, 200),
      valueAngle: `Explain what these cited public sources mean for neighbours in ${area}, naming each source — ${facts.join("; ")}. State only what the sources say; never name or describe a person, never identify who asked, never present a source's claim as this brokerage's own figure.`,
      categories: [...e.rule.categories, "public_market_research", "topic_intelligence"],
      engagementScore: Math.min(100, 40 + e.rows.length * 10),
      sourceUrl: e.urls[0] ?? null,
      topicPostedAt: newest,
      expiresDays: 30,
      geo: { ...(first.city ? { cities: [first.city] } : {}), ...(first.state ? { states: [first.state] } : {}) },
      evidence: {
        source_class: "public_market_research", source: "raw_scraped_leads (Exa public-market research, cited)", observed_at: newest, window_days: 120,
        engagement: { basis: "observation_count", metrics: { observations: e.rows.length, sources: e.urls.length } }, confidence: clamp01(0.4 + 0.1 * e.urls.length),
        confidence_basis: `${e.urls.length} cited public page(s); a page's claim is the page's, not verified market data`,
        theme_key: `public_market_research:${key}`, theme_only: true, private_metrics: false, feeds: e.rule.feeds, facts,
      },
    })
  }
  return { themes, dropped }
}

/** PURE. PROPERTY-VALUE TRENDS and MARKET CHANGES from the tenant's own market statistics (facts with source + date; never a valuation). */
export function marketThemes(rows: readonly MarketDataRow[], now: Date): { themes: IntelTheme[]; dropped: Record<string, number> } {
  const dropped: Record<string, number> = {}
  const latest = new Map<string, MarketDataRow>()
  const history = new Map<string, MarketDataRow[]>()
  for (const r of rows) {
    const area = r.zip_code ?? r.market_area ?? r.city
    if (!area || !r.data_date) continue
    const k = slug(area)
    const cur = latest.get(k)
    if (!cur || (cur.data_date ?? "") < r.data_date) latest.set(k, r)
    history.set(k, [...(history.get(k) ?? []), r])
  }
  /** The ~90-day move in the median sale price: the row 60–120 days before the latest one, nearest to 90 (both prices written). */
  const move90Of = (k: string, r: MarketDataRow): { pct: number; from: MarketDataRow } | null => {
    if (typeof r.median_sale_price !== "number" || r.median_sale_price <= 0) return null
    const t = Date.parse(r.data_date as string)
    let best: { row: MarketDataRow; off: number } | null = null
    for (const h of history.get(k) ?? []) {
      if (typeof h.median_sale_price !== "number" || h.median_sale_price <= 0 || !h.data_date) continue
      const back = (t - Date.parse(h.data_date)) / 86_400_000
      if (back < 60 || back > 120) continue
      const off = Math.abs(back - 90)
      if (!best || off < best.off) best = { row: h, off }
    }
    if (!best) return null
    return { pct: Math.round(((r.median_sale_price - (best.row.median_sale_price as number)) / (best.row.median_sale_price as number)) * 1000) / 10, from: best.row }
  }
  const themes: IntelTheme[] = []
  for (const [k, r] of latest) {
    const ageDays = (now.getTime() - Date.parse(r.data_date as string)) / 86_400_000
    if (!(ageDays <= MARKET_STALE_DAYS)) { dropped.stale_market_data = (dropped.stale_market_data ?? 0) + 1; continue }
    const basis = priceBasisOf(r.source_type)
    if (!basis) { dropped.opinion_not_market_data = (dropped.opinion_not_market_data ?? 0) + 1; continue }
    const area = r.zip_code ? `ZIP ${r.zip_code}` : (r.market_area ?? [r.city, r.state].filter(Boolean).join(", "))
    const asOf = String(r.data_date).slice(0, 10)
    const src = `market_data (${r.source_type ?? "source unrecorded"}, as of ${asOf})`
    const geo = { ...(r.zip_code ? { zip_codes: [r.zip_code] } : {}), ...(r.city ? { cities: [r.city] } : {}), ...(r.state ? { states: [r.state] } : {}) }
    const confidence = ageDays <= 35 ? 0.8 : 0.6
    const base = { sourceUrl: null, topicPostedAt: String(r.data_date), expiresDays: 30, geo }
    if (typeof r.price_trend_pct_1yr === "number") {
      const pct = Math.round(r.price_trend_pct_1yr * 10) / 10
      const facts = [`${basis.trendWord} over 12 months in ${area}: ${pct > 0 ? "+" : ""}${pct}% (${src})`]
      if (typeof r.median_sale_price === "number") facts.push(`${basis.word} in ${area}: $${Math.round(r.median_sale_price).toLocaleString("en-US")} (${src})`)
      themes.push({
        ...base,
        title: `Home values in ${area}: ${pct > 0 ? "up" : pct < 0 ? "down" : "flat"} ${Math.abs(pct)}% over 12 months`,
        valueAngle: `Explain what the 12-month trend means for owners and buyers in ${area}, stating only these figures with their source and date — ${facts.join("; ")}. Market statistics describe the area — never the value of any one home (that takes a CMA or an appraisal).`,
        categories: ["market_education", "neighborhood", "property_value_trend", "topic_intelligence"],
        engagementScore: Math.min(100, Math.round(40 + Math.abs(pct) * 5)),
        evidence: {
          source_class: "property_value_trend", source: src, observed_at: String(r.data_date), window_days: 365,
          engagement: { basis: "none", metrics: {} }, confidence, confidence_basis: `the tenant's own market statistics, ${Math.round(ageDays)} day(s) old`,
          theme_key: `property_value_trend:${k}`, theme_only: true, private_metrics: false,
          feeds: ["property_value_commentary", "local_market", "video", "podcast", "social_post", "ctv_ad"], facts,
        },
      })
    }
    // The refresher writes 0 for "not observed" (RentCast exposes no sold counts) — a 0 is UNKNOWN, never a strong seller's market.
    const supply = typeof r.months_of_inventory === "number" && r.months_of_inventory > 0 ? r.months_of_inventory : null
    const cls = supply !== null ? marketClassFromSupply(supply) : null
    const derived = move90Of(k, r)
    const move90 = derived ? derived.pct : null
    if ((cls && cls !== "balanced") || (move90 !== null && Math.abs(move90) >= 2)) {
      const facts = [
        ...(supply !== null ? [`Months of supply in ${area}: ${Math.round(supply * 10) / 10} (${src})`] : []),
        ...(derived ? [`${basis.word} in ${area}: $${Math.round(derived.from.median_sale_price as number).toLocaleString("en-US")} on ${String(derived.from.data_date).slice(0, 10)} → $${Math.round(r.median_sale_price as number).toLocaleString("en-US")} on ${asOf}, ${derived.pct > 0 ? "+" : ""}${derived.pct}% (market_data (${r.source_type ?? "source unrecorded"}), two dated rows)`] : []),
        ...(typeof r.avg_days_on_market === "number" ? [`Average days on market in ${area}: ${Math.round(r.avg_days_on_market)} (${src})`] : []),
      ]
      const label = cls ? cls.replace(/_/g, " ").replace("sellers", "seller's").replace("buyers", "buyer's") : null
      themes.push({
        ...base,
        title: `Market shift in ${area}${label ? `: reading as a ${label} market` : ""}${move90 !== null ? ` (${move90 > 0 ? "+" : ""}${move90}% in 90 days)` : ""}`.slice(0, 200),
        valueAngle: `What changed in ${area} and what it means for anyone deciding now — state only these figures with their source and date: ${facts.join("; ")}. The market label follows the months-of-supply bands (realestate-market criteria), never a prediction.`,
        categories: ["market_education", "market_change", "topic_intelligence"],
        engagementScore: Math.min(100, Math.round(50 + Math.abs(move90 ?? 0) * 5)),
        evidence: {
          source_class: "market_change", source: src, observed_at: String(r.data_date), window_days: 90,
          engagement: { basis: "none", metrics: {} }, confidence, confidence_basis: `the tenant's own market statistics, ${Math.round(ageDays)} day(s) old; classification by months of supply`,
          theme_key: `market_change:${k}`, theme_only: true, private_metrics: false,
          feeds: ["local_market", "property_value_commentary", "video", "podcast", "social_post", "ctv_ad"], facts,
        },
      })
    }
  }
  return { themes, dropped }
}

/**
 * PURE. A competitor AD's THEME — the topic label(s) the ad touches, never its headline or copy. For the competitor-ad writer
 * (lib/competitive-intel/promote-to-topic-bank.ts) so its topic rows carry a theme instead of the rival's words (ruling 22:
 * "extract themes, never copy creative").
 */
export function competitorAdTheme(headline: string | null | undefined, copy: string | null | undefined): { title: string; valueAngle: string; themeKeys: string[] } | null {
  const text = `${headline ?? ""} ${copy ?? ""}`
  if (excludedTopicReason(text)) return null
  const themes = themesOf(text)
  if (themes.length === 0) return null
  return {
    title: `Competitors are advertising on: ${themes.slice(0, 2).map((t) => t.label.split(" — ")[0]).join(" and ")}`.slice(0, 120),
    valueAngle: "A competitor is paying to reach people on this topic — answer it better, in your own words and locally. Never reuse their headline, copy, images or offer.",
    themeKeys: themes.map((t) => t.key),
  }
}

/**
 * PURE (wave 154, lane 154C — owner R1 "reword before storing"). The RULE-DERIVED, category-level topic for a piece of
 * untrusted source text (a public community post, a Facebook group question, an ad): the theme label(s) the text touches and
 * an original question shape — never a word of the source beyond the theme vocabulary's own labels. This is the production
 * rewording whenever no rewording model is wired (lib/content-intel/public-chatter-topics.ts); null when the text touches no
 * real-estate theme or hits a steering exclusion (the ONE list, EXCLUDED_TOPIC_RULES) — such an item is held, never stored.
 */
export function ruleDerivedTopic(text: string, geoLabel: string | null | undefined): { title: string; angle: string; consumerQuestion: string; categories: string[]; themeKeys: string[]; feeds: TopicFeed[] } | { held: string } {
  const steering = excludedTopicReason(text)
  if (steering) return { held: `steering_exclusion:${steering}` }
  const themes = themesOf(text)
  if (themes.length === 0) return { held: "no_real_estate_theme" }
  const top = themes.slice(0, 2)
  const where = geoLabel && geoLabel.trim() ? geoLabel.trim().slice(0, 60) : null
  const short = top.map((t) => t.label.split(" — ")[0])
  const subject = short.join(" and ")
  return {
    title: `${subject}: what ${where ? `${where} ` : "local "}neighbors are asking right now`.slice(0, 160),
    angle: "Neighbors are raising this right now. Answer it with a sourced, local guide written in your own words: verified facts, no quotes, names or examples from the original discussion.",
    consumerQuestion: `What should ${where ? `${where} ` : ""}homeowners and buyers know about ${subject.toLowerCase()}?`,
    categories: [...new Set(top.flatMap((t) => t.categories))],
    themeKeys: themes.map((t) => t.key),
    feeds: [...new Set(top.flatMap((t) => t.feeds))],
  }
}

// ── REDDIT TRENDS (owner, 2026-12-11: "we can use this github idea [k5rs4n/reddit-trends-tracker] and instead of tracking ai, track
//    competitors/real estate"). The idea's three readings — keyword frequency, subreddit activity, top threads — set over the
//    threads the ONE gated Reddit read already filed (app/api/cron/content-intel-reddit: license-gated, reworded, retention-bound).
//    ZERO new Reddit requests: this reads content_topic_bank. A thread's own words were never stored, so the cron tags each
//    thread with LABELS only at read time — theme_keys (the theme rules) and competitor_keys (this lexicon) — and this producer
//    counts labels: this week against last week (the tracker's growth, which its README claimed and its code never computed).
//    A competitor is a topic people are asking about, never a target: the angle forbids disparaging or misstating anyone.

/** The brands and platforms a real-estate conversation names: national portals, iBuyers, brokerages and agent CRMs. */
export const REDDIT_COMPETITOR_LEXICON: ReadonlyArray<{ key: string; label: string; re: RegExp }> = Object.freeze([
  { key: "zillow", label: "Zillow", re: /\bzillow\b|\bzestimate\b/i },
  { key: "redfin", label: "Redfin", re: /\bredfin\b/i },
  { key: "realtor_com", label: "Realtor.com", re: /\brealtor\.com\b/i },
  { key: "homes_com", label: "Homes.com", re: /\bhomes\.com\b/i },
  { key: "trulia", label: "Trulia", re: /\btrulia\b/i },
  { key: "opendoor", label: "Opendoor", re: /\bopen ?door\b(?! policy)/i },
  { key: "offerpad", label: "Offerpad", re: /\bofferpad\b/i },
  { key: "homelight", label: "HomeLight", re: /\bhomelight\b/i },
  { key: "compass", label: "Compass", re: /\bcompass (?:real estate|agent|realty|brokerage)\b/i },
  { key: "exp_realty", label: "eXp Realty", re: /\bexp realty\b|\bexp agent/i },
  { key: "keller_williams", label: "Keller Williams", re: /\bkeller williams\b|\bkw agent/i },
  { key: "remax", label: "RE/MAX", re: /\bre\/?max\b/i },
  { key: "coldwell_banker", label: "Coldwell Banker", re: /\bcoldwell banker\b/i },
  { key: "century_21", label: "Century 21", re: /\bcentury ?21\b/i },
  { key: "berkshire_hathaway", label: "Berkshire Hathaway HomeServices", re: /\bberkshire hathaway home ?services\b|\bbhhs\b/i },
  { key: "sothebys", label: "Sotheby's International Realty", re: /\bsotheby'?s (?:international )?realty\b/i },
  { key: "flat_fee", label: "Flat-fee and discount brokers", re: /\bflat[- ]fee (?:mls|broker|listing)|\bdiscount broker/i },
  { key: "fsbo", label: "For sale by owner", re: /\bfsbo\b|\bfor sale by owner\b/i },
])

/** PURE — the competitor labels a thread names (keys only; the words are discarded by the caller). */
export function competitorKeysOf(fenced: { text: string }): string[] {
  const t = String(fenced?.text ?? "")
  return REDDIT_COMPETITOR_LEXICON.filter((c) => c.re.test(t)).map((c) => c.key)
}

/** A Reddit topic the cron filed — labels and public counts only. */
export interface RedditTopicRow {
  topic_posted_at: string | null; source_url: string | null
  /** The pool row's status and retention bound: a thread deleted or removed at source, or past its licence's retention, is not counted. */
  status?: string | null; expires_at?: string | null
  raw_data: { theme_keys?: unknown; competitor_keys?: unknown; subreddit?: unknown; evidence?: { value?: unknown } | null; provenance?: unknown; source_removals?: unknown; creative_brief?: { consumer_question?: unknown } | null; consumer_question?: unknown } | null
}

/** Words that carry no subject of their own — left out when a trend's recurring question TERMS are counted (ZD1). */
const QUESTION_TERM_STOP = new Set(("about above after again also anyone anything around because been before being best better between both could does doing done during each " +
  "even ever every from getting have having here how into just know like make making many more most much must need needs other over people " +
  "really same should since some someone something still such sure take than that their them then there these they thing things think this " +
  "those through time under until very want wants what when where which while will with without worth would year years your yours home house " +
  "question questions help comes come happen happens does anybody okay guys thanks ask asking").split(" "))
/** The distinct subject TERMS of one reworded consumer question (lower-case words of 4+ letters, minus the stop list and the theme's own words). */
function questionTerms(q: string, exclude: ReadonlySet<string>): string[] {
  return [...new Set(String(q ?? "").toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && w.length <= 30 && !QUESTION_TERM_STOP.has(w) && !exclude.has(w)))]
}
/** The reworded consumer question a filed thread carries — the intake keeps it in creative_brief (an older shape kept it at the top). */
function threadQuestion(raw: RedditTopicRow["raw_data"]): string | null {
  const q = raw?.creative_brief?.consumer_question ?? raw?.consumer_question
  return typeof q === "string" && q.trim().length > 0 ? q.trim() : null
}

/**
 * PURE — REDDIT TRENDS as themes for the ONE pool: (a) every competitor named in ≥ 2 threads this week, and (b) every real-estate
 * theme RISING (≥ 3 threads this week and at least 1.5× last week, or new this week). Counts, subreddits and public engagement are
 * the evidence; no thread's words, no author. Window: 7 days against the 7 before.
 */
const redditTrendWindowMs = (opts: { windowDays?: number }) => Math.max(1, opts.windowDays ?? 7) * 86_400_000
/** Where the Reddit trend read starts: this window and the one before it — the two windows redditTrendThemes compares. */
export function redditTrendReadStart(now: Date, opts: { windowDays?: number } = {}): Date {
  return new Date(now.getTime() - 2 * redditTrendWindowMs(opts))
}
export function redditTrendThemes(rows: readonly RedditTopicRow[], now: Date, opts: { windowDays?: number; territories?: readonly string[] } = {}): { themes: IntelTheme[]; dropped: Record<string, number> } {
  const W = redditTrendWindowMs(opts)
  const dropped: Record<string, number> = {}
  const drop = (k: string) => { dropped[k] = (dropped[k] ?? 0) + 1 }
  type Tally = { cur: number; prev: number; engagement: number; subs: Set<string>; url: string | null; newest: string; questions: number; measured: number; terms: Map<string, number> }
  // The read's own engagement BASELINE (ZD1 signal quality): public upvotes + comments per thread across every counted thread this window.
  const base = { threads: 0, engagement: 0 }
  const tally = new Map<string, Tally>()
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[a-z0-9_]{2,60}$/.test(x)) : [])
  for (const r of rows) {
    // DG-06: a thread deleted or removed at Reddit, or past its licence's retention, leaves the count with its link. The intake
    // (topic-intake reevaluateRemovedTopicSource) retires the row (`rejected` / `stale`) or empties its provenance; `expires_at`
    // is the retention bound the read set. A row kept as `used` keeps its status, so an emptied provenance after a removal also
    // leaves (review, 2026-12-11).
    if (r.status === "rejected" || r.status === "stale") { drop("removed_at_source"); continue }
    const removals = Array.isArray(r.raw_data?.source_removals) ? r.raw_data!.source_removals as unknown[] : []
    if (removals.length > 0 && !(Array.isArray(r.raw_data?.provenance) && (r.raw_data!.provenance as unknown[]).length > 0)) { drop("removed_at_source"); continue }
    const exp = Date.parse(r.expires_at ?? "")
    if (Number.isFinite(exp) && exp <= now.getTime()) { drop("past_retention"); continue }
    const at = Date.parse(r.topic_posted_at ?? "")
    if (!Number.isFinite(at)) { drop("no_posted_at"); continue }
    const age = now.getTime() - at
    if (age < 0 || age >= 2 * W) { drop("outside_window"); continue }
    const keys = [...strs(r.raw_data?.theme_keys).map((k) => `theme:${k}`), ...strs(r.raw_data?.competitor_keys).map((k) => `competitor:${k}`)]
    if (!keys.length) { drop("no_labels"); continue }
    const sub = typeof r.raw_data?.subreddit === "string" ? r.raw_data.subreddit.slice(0, 40) : null
    const eng = Number(r.raw_data?.evidence?.value)
    const question = threadQuestion(r.raw_data)
    const asks = question !== null
    if (age < W) { base.threads++; if (Number.isFinite(eng) && eng > 0) base.engagement += eng }
    for (const k of new Set(keys)) {
      const t = tally.get(k) ?? { cur: 0, prev: 0, engagement: 0, subs: new Set<string>(), url: null, newest: "", questions: 0, measured: 0, terms: new Map<string, number>() }
      if (age < W) {
        t.cur++
        if (asks) t.questions++
        // ZD1 (brief from evidence): each question's subject TERMS, counted once per thread — never its wording.
        if (question) for (const w of questionTerms(question, new Set(k.split(":").pop()!.split("_")))) t.terms.set(w, (t.terms.get(w) ?? 0) + 1)
        if (Number.isFinite(eng) && eng > 0) { t.engagement += eng; t.measured++ }
        if (sub) t.subs.add(sub)
        const iso = new Date(at).toISOString()
        if (iso > t.newest) { t.newest = iso; t.url = r.source_url && /^https:\/\//.test(r.source_url) ? r.source_url : t.url }
      } else t.prev++
      tally.set(k, t)
    }
  }
  const themes: IntelTheme[] = []
  const days = Math.round(W / 86_400_000)
  for (const [key, t] of tally) {
    const [kind, k] = key.split(":") as ["theme" | "competitor", string]
    const competitor = kind === "competitor" ? REDDIT_COMPETITOR_LEXICON.find((c) => c.key === k) : null
    if (kind === "competitor" && !competitor) { drop("unknown_competitor"); continue }
    const rising = t.cur >= 3 && (t.prev === 0 || t.cur >= 1.5 * t.prev)
    if (competitor ? t.cur < 2 : !rising) { drop(competitor ? "competitor_quiet" : "theme_not_rising"); continue }
    const label = competitor ? competitor.label : k.replace(/_/g, " ")
    const subs = [...t.subs].sort().slice(0, 5)
    const growth = t.prev ? `${Math.round(((t.cur - t.prev) / t.prev) * 100)}% on the week before (${t.prev})` : "new this week"
    const facts = [`${t.cur} public Reddit thread(s) in the last ${days} days (${growth})`, subs.length ? `in ${subs.map((s) => `r/${s}`).join(", ")}` : "subreddit not recorded", `${Math.round(t.engagement)} public upvotes plus comments`, ...(t.url ? [`newest thread: ${t.url}`] : [])]
    themes.push({
      title: (competitor ? `${label} in the conversation — what people are asking` : `Rising on Reddit: ${label}`).slice(0, 200),
      valueAngle: competitor
        ? `People are discussing ${label} (${facts.slice(0, 3).join("; ")}). Answer the questions buyers and sellers raise about it with facts you can document. Never disparage, misstate or mock any company; compare only what you can show.`
        : `A real-estate question is rising in public conversation (${facts.slice(0, 3).join("; ")}). Explain it plainly for your market, with sourced facts — never a person, never a protected trait.`,
      categories: [competitor ? "competitor_intel" : "market_pulse", "reddit_trends", "topic_intelligence"],
      engagementScore: Math.min(100, 30 + t.cur * 8 + (t.prev ? Math.min(20, Math.round(((t.cur - t.prev) / t.prev) * 10)) : 10)),
      // NO source URL: a thread's permalink is that thread's own row in the pool (the intake would merge this theme INTO it).
      // The newest thread is cited in the facts instead.
      sourceUrl: null,
      topicPostedAt: t.newest || now.toISOString(),
      expiresDays: 14,
      geo: null,
      evidence: {
        source_class: "community_interest", source: "content_topic_bank (Reddit threads the license-gated read filed — labels and public counts only)",
        observed_at: t.newest || now.toISOString(), window_days: 2 * days,
        engagement: { basis: "public_counts", metrics: { threads_this_window: t.cur, threads_prior_window: t.prev, upvotes_plus_comments: Math.round(t.engagement), subreddits: t.subs.size } },
        confidence: clamp01(0.3 + 0.05 * t.cur + 0.05 * t.subs.size),
        confidence_basis: `${t.cur} thread(s) across ${t.subs.size} subreddit(s); public chatter shows interest, not market fact`,
        theme_key: `reddit_trend:${key.replace(":", "_")}`, theme_only: true, private_metrics: false,
        feeds: competitor ? ["social_post", "education", "video"] : ["social_post", "local_market", "education", "video"], facts,
        recurring: {
          terms: [...t.terms].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([w]) => w),
          question_threads: t.questions, threads: t.cur, communities: subs,
          places: opts.territories && opts.territories.length ? subs.filter((s) => opts.territories!.some((p) => normPlace(p) === normPlace(s))) : [],
        },
        // ZD1 — the trend's signal quality, from these same counts (no new read): velocity with its sample, question share, the
        // engagement per thread against this read's own baseline, the territory match, freshness and community diversity. Other
        // source families corroborate in the pass (corroborateTrendThemes); here a theme stands on Reddit alone.
        signal: assessTrendSignal({
          claimsTrend: true, competitorOnly: !!competitor, subjectKey: k, current: t.cur, prior: t.prev, communities: t.subs.size,
          questionShare: t.cur ? t.questions / t.cur : null,
          engagementPerObservation: t.measured ? t.engagement / t.measured : null,
          engagementBaseline: base.threads && base.engagement > 0 ? base.engagement / base.threads : null,
          engagementBasis: t.measured ? "measured" : "none",
          audienceRelevant: !competitor || REAL_ESTATE_THEMES.some((rule) => rule.key === k),
          geoMatch: opts.territories && opts.territories.length ? subs.some((s) => opts.territories!.some((p) => normPlace(p) === normPlace(s))) : null,
          newestAgeDays: t.newest ? (now.getTime() - Date.parse(t.newest)) / 86_400_000 : null, windowDays: days, corroboratingSources: [],
        }),
      },
    })
  }
  themes.sort((a, b) => b.engagementScore - a.engagementScore)
  return { themes: themes.slice(0, 12), dropped }
}

const normPlace = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")

// ── WAVE 159 ROUND Z (lane ZD1, directive §13 signal quality; RA06) — IS THIS TREND STRONG ENOUGH TO ACT ON? (PURE) ──────────────────
// A trend is a CLAIM that interest is growing. It earns an original campaign only when the claim is backed: a sample big enough to
// mean something, growth against the window before, at least two INDEPENDENT sources (two communities, or another source family such
// as the tenant's own visitors' questions), a consumer audience (a company named in a thread is competitor intelligence, not a buyer's
// or seller's question), and freshness. A weak sample or a stale trend stays EXPLORATORY or HELD — filed, visible, never routed to a
// writer. Engagement is LABELLED: measured public counts against this read's own baseline, or none — never inferred into a number.
// Standards applied (social-media-manager-social-analytics: benchmark against your own baseline, never an industry average;
// community-manager:analyze-sentiment: weight by volume, not vehemence — one loud thread is n = 1).

export type TrendSignalTier = "actionable" | "exploratory" | "held" | "not_a_trend"
export interface TrendSignalInput {
  claimsTrend: boolean
  /** The theme is a company named in the conversation, with no consumer theme of its own. */
  competitorOnly: boolean
  subjectKey?: string | null
  current: number
  prior: number
  /** Distinct communities (subreddits / hosts) this window. */
  communities: number
  /** Share of this window's observations that carry a consumer question; null = not recorded. */
  questionShare: number | null
  engagementPerObservation: number | null
  engagementBaseline: number | null
  engagementBasis: "measured" | "inferred" | "none"
  audienceRelevant: boolean
  /** A community or place in the tenant's own territory; null = no territory to compare. */
  geoMatch: boolean | null
  newestAgeDays: number | null
  windowDays: number
  /** OTHER source families that observed the same subject (e.g. "Questions your own visitors and clients ask"). */
  corroboratingSources: string[]
}
export interface TrendSignal {
  version: 1
  claims_trend: boolean
  tier: TrendSignalTier
  /** May a consumer writer (newsletter, podcast, farm mail, video, lead magnet) take it from the pool? */
  consumer_pool: boolean
  velocity: { current: number; prior: number; growth_pct: number | null; sample: number; basis: string }
  question_frequency: number | null
  audience_relevance: "consumer" | "competitor_intelligence"
  engagement: { per_observation: number | null; baseline: number | null; ratio: number | null; label: "measured" | "inferred" | "none" }
  geo_relevance: "in_territory" | "outside_territory" | "unknown"
  freshness: { newest_age_days: number | null; window_days: number; fresh: boolean }
  corroboration: { independent_sources: number; sources: string[]; corroborated: boolean }
  diversity: { communities: number }
  reasons: string[]
  policy: string
}
/** THE TREND POLICY — product choices, published as such (never a measurement): a trend needs this many observations this window,
 *  this many independent sources, growth of at least this factor over the window before (or new this window), and its newest
 *  observation inside the window. */
export const TREND_SIGNAL_POLICY = Object.freeze({ minSample: MIN_DISTINCT_ASKERS, minIndependentSources: 2, minGrowth: 1.5 })

/** @proofSeam scripts/wave159-zd1-guard.ts (wave 159 round Z) drives assessTrendSignal directly on fixture inputs; its production caller is in this file. */
export function assessTrendSignal(i: TrendSignalInput): TrendSignal {
  const current = Math.max(0, Math.floor(Number(i.current) || 0)), prior = Math.max(0, Math.floor(Number(i.prior) || 0))
  const communities = Math.max(0, Math.floor(Number(i.communities) || 0))
  const others = [...new Set((i.corroboratingSources ?? []).filter((s) => typeof s === "string" && s.trim()))]
  const independent = Math.max(communities, 1) + others.length
  const growth = prior > 0 ? Math.round(((current - prior) / prior) * 100) : null
  const growing = prior === 0 ? current > 0 : current >= TREND_SIGNAL_POLICY.minGrowth * prior
  const fresh = i.newestAgeDays !== null && Number.isFinite(i.newestAgeDays) && i.newestAgeDays >= 0 && i.newestAgeDays < i.windowDays
  const ratio = i.engagementBasis !== "none" && i.engagementPerObservation !== null && i.engagementBaseline !== null && i.engagementBaseline > 0
    ? Math.round((i.engagementPerObservation / i.engagementBaseline) * 100) / 100 : null
  const reasons: string[] = []
  let tier: TrendSignalTier
  if (!i.claimsTrend) tier = "not_a_trend"
  else {
    if (current < 2) reasons.push(`${current} observation(s) this window — too few to call a trend`)
    if (!fresh) reasons.push(i.newestAgeDays === null ? "no dated observation — freshness unknown" : `newest observation is ${Math.round(i.newestAgeDays)} day(s) old — outside the ${i.windowDays}-day window`)
    if (current >= 2 && current < TREND_SIGNAL_POLICY.minSample) reasons.push(`a sample of ${current} — under the ${TREND_SIGNAL_POLICY.minSample} distinct observations a trend needs`)
    if (!growing) reasons.push(`${current} this window against ${prior} before — not growing by ${TREND_SIGNAL_POLICY.minGrowth}×`)
    if (independent < TREND_SIGNAL_POLICY.minIndependentSources) reasons.push(`seen in ${independent} independent source(s) — needs ${TREND_SIGNAL_POLICY.minIndependentSources} (another community or another source family)`)
    if (!i.audienceRelevant || i.competitorOnly) reasons.push("a company named in the conversation is competitor intelligence, not a buyer's or seller's question — never a consumer writer's topic")
    tier = current < 2 || !fresh ? "held"
      : current >= TREND_SIGNAL_POLICY.minSample && growing && independent >= TREND_SIGNAL_POLICY.minIndependentSources && fresh ? "actionable" : "exploratory"
  }
  return {
    version: 1, claims_trend: i.claimsTrend, tier,
    consumer_pool: tier === "not_a_trend" ? !i.competitorOnly : tier === "actionable" && i.audienceRelevant && !i.competitorOnly,
    velocity: { current, prior, growth_pct: growth, sample: current, basis: `${current} observation(s) this window vs ${prior} the window before` },
    question_frequency: i.questionShare === null || !Number.isFinite(i.questionShare) ? null : Math.round(Math.max(0, Math.min(1, i.questionShare)) * 100) / 100,
    audience_relevance: i.audienceRelevant && !i.competitorOnly ? "consumer" : "competitor_intelligence",
    engagement: { per_observation: i.engagementPerObservation === null ? null : Math.round(i.engagementPerObservation * 10) / 10, baseline: i.engagementBaseline === null ? null : Math.round(i.engagementBaseline * 10) / 10, ratio, label: i.engagementBasis },
    geo_relevance: i.geoMatch === null ? "unknown" : i.geoMatch ? "in_territory" : "outside_territory",
    freshness: { newest_age_days: i.newestAgeDays === null ? null : Math.round(i.newestAgeDays * 10) / 10, window_days: i.windowDays, fresh },
    corroboration: { independent_sources: independent, sources: others, corroborated: independent >= TREND_SIGNAL_POLICY.minIndependentSources },
    diversity: { communities },
    reasons,
    policy: `sample ≥ ${TREND_SIGNAL_POLICY.minSample}, ≥ ${TREND_SIGNAL_POLICY.minIndependentSources} independent sources, growth ≥ ${TREND_SIGNAL_POLICY.minGrowth}× (or new), newest inside the window — a product policy, not a statistical test`,
  }
}

/** Plain-English names of the source classes that can corroborate a trend (a person never reads a key). */
const CORROBORATING_CLASS_LABELS: Readonly<Partial<Record<TopicSourceClass, string>>> = Object.freeze({
  customer_question: "Questions your own visitors and clients ask", education_gap: "Questions your own visitors and clients ask",
  ai_search_gap: "AI search answers that skip you", public_market_research: "Cited public research", market_change: "Your own market figures",
  property_value_trend: "Your own market figures", local_news: "Local news", local_event: "Local events",
})

/** PURE (ZD1) — a trend theme is CORROBORATED when another source family in the same pass observed the same subject (the theme rule
 *  key after the class prefix). Returns the themes with each trend's signal re-assessed; non-trend themes are untouched. */
export function corroborateTrendThemes(themes: readonly IntelTheme[]): IntelTheme[] {
  const bySubject = new Map<string, Set<string>>()
  for (const t of themes) {
    if (t.evidence.signal?.claims_trend) continue
    const subject = String(t.evidence.theme_key ?? "").split(":").slice(1).join(":")
    const label = CORROBORATING_CLASS_LABELS[t.evidence.source_class]
    if (!subject || !label) continue
    const s = bySubject.get(subject) ?? new Set<string>()
    s.add(label)
    bySubject.set(subject, s)
  }
  return themes.map((t) => {
    const sig = t.evidence.signal
    if (!sig?.claims_trend) return t
    const subject = String(t.evidence.theme_key ?? "").replace(/^reddit_trend:(?:theme|competitor)_/, "")
    const others = [...(bySubject.get(subject) ?? [])]
    if (!others.length) return t
    const m = t.evidence.engagement.metrics
    const re = assessTrendSignal({
      claimsTrend: true, competitorOnly: sig.audience_relevance === "competitor_intelligence", subjectKey: subject,
      current: sig.velocity.current, prior: sig.velocity.prior, communities: sig.diversity.communities, questionShare: sig.question_frequency,
      engagementPerObservation: sig.engagement.per_observation, engagementBaseline: sig.engagement.baseline, engagementBasis: sig.engagement.label,
      audienceRelevant: sig.audience_relevance === "consumer", geoMatch: sig.geo_relevance === "unknown" ? null : sig.geo_relevance === "in_territory",
      newestAgeDays: sig.freshness.newest_age_days, windowDays: sig.freshness.window_days || Number(m?.window_days) || 7, corroboratingSources: others,
    })
    return { ...t, evidence: { ...t.evidence, signal: re } }
  })
}
