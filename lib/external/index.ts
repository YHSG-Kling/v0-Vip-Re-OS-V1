// lib/external/index.ts — a re-export map of the external data clients (ZenRows, BatchData, PeopleData, Apify).
//
// ONE IMPORT PATH (wave 159, lane 159P; architectural law 2 "one canonical path", OC-31). Product code imports each client
// from its own module (`@/lib/external/batchdata-client`, ...), as more than 60 files in app/ and lib/ already did. The seven
// that came through this barrel now do too, so an action that needs one class no longer loads all four clients. This file is
// KEPT for scripts and for the two root compatibility shims (lib/zenrows-client.ts, lib/peopledata-client.ts), which nothing
// imports. scripts/wave159-p-guard.ts §5 holds app/ and lib/ off it.

// ─── ZENROWS (web scraping) ───────────────────────────────────────────────────
export type { ZenRowsResponse } from "./zenrows-client"
export { ZenrowsClient, scrapeWithZenRows, retryWithApifyFallback, extractContactsFromHtml } from "./zenrows-client"

// ─── BATCHDATA (motivated seller / property data) ─────────────────────────────
export type { BatchDataRecord } from "./batchdata-client"
// Wave 92 (lane 92B): enrichPropertyWithBatchData left this re-export — deleted at its source
// (survivor: lib/property/rentcast.ts::getRentcastAVM).
export { BatchDataClient, fetchMotivatedSellers, searchProperties, batchDataTriggersFor, BATCHDATA_MOTIVATION_TYPES } from "./batchdata-client"

// ─── PEOPLEDATA (skip trace / enrichment) ─────────────────────────────────────
export type { PeopleDataEnrichment } from "./peopledata-client"
export { PeopleDataClient, skipTraceWithPeopleData } from "./peopledata-client"

// ─── APIFY (social / reddit scraping) ────────────────────────────────────────
export { ApifyClient, runApifyActor, scrapeFacebookGroupPosts, scrapeRedditPosts } from "./apify-client"
