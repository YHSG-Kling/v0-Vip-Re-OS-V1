/**
 * lib/agentic-os/connector-registry.ts
 *
 * Single source of truth for every external connector this codebase uses — vendor docs URL, official
 * GitHub repo, auth shape, and the live base URL. Read by:
 *   - The AI connector healer (lib/agentic-os/connector-healer): when a connector starts failing,
 *     the healer fetches the docs URL via Exa/Tavily, feeds the current code's request shape +
 *     fresh docs to an LLM, and proposes a corrective fix (endpoint change, param rename, new auth
 *     style, etc.) into `connector_healing_proposals`.
 *   - The developer ergonomics layer (future): generating typed clients / request shapes / response
 *     schemas from each vendor's official spec / GitHub examples.
 *
 * NOT used as the runtime config — runtime keys + URLs still flow through environment variables and
 * the existing connector-gateway. This is metadata + docs pointers.
 */
export type AuthStyle = "bearer" | "basic" | "header" | "query" | "none"

export interface ConnectorSpec {
  /** Stable internal name (must match the `connector` field in callConnector requests). */
  connector:  string
  /** Human-readable category — drives docs-search query weighting. */
  category:   "scraper" | "enrichment" | "mls" | "comms" | "ai" | "letters" | "osint" | "other"
  /** Live API base URL. */
  baseUrl:    string
  /** Auth style used by the gateway. */
  auth:       AuthStyle
  /** Environment variable holding the credential. */
  envKey?:    string
  /** Canonical docs URL (the page Exa/Tavily searches start from when healing). */
  docsUrl:    string
  /** Official GitHub repo (when published) — preferred over docs for typed examples. */
  githubUrl?: string
  /** Official npm SDK package name (when published). Set per the vendor GitHub audit so future
   *  tooling can see which vendors have typed clients to consider adopting. ABSENCE means there is
   *  no published TS/Node SDK and we should keep our fetch-via-gateway client. */
  npmSdk?:    string
  /** URL to the vendor's OpenAPI / Swagger spec when published — the healer can reference this
   *  directly for typed shapes instead of free-form doc text. */
  openapiSpec?: string
  /** Set when the vendor publishes a Model Context Protocol server we can call from agentic
   *  contexts (some vendors expose richer / cheaper data through MCP than their REST API). */
  mcpServer?: { url?: string; githubUrl?: string }
  /** Free-form tags for downstream filtering / scoring (`buyer-intent`, `seller-intent`, `mls`, …). */
  tags?:      string[]
  /** Wave 137 (lane 137C): the declared API version is past its vendor deprecation from this date. */
  deprecatedAfter?: string
  /** Wave 137 (lane 137C): KNOWN alternates (a newer version, an endpoint, an MCP route) — CONFIG level
   *  (adoptable by a query/header/base-URL change; the self-healer may apply it) or CODE level (a
   *  different client; only ever a connector_healing_proposal). Read by lib/kernel/provider-adapters.ts
   *  (the adapter declaration) and by connector-gateway.ts loadAppliedAlternate (egress). */
  alternates?: ConnectorAlternate[]
}

export interface ConnectorAlternate {
  id: string
  level: "config" | "code"
  version?: string
  baseUrl?: string
  query?: Record<string, string>
  headers?: Record<string, string>
  /** For a code-level route: the module that would carry it. */
  route?: string
  /** The current declaration is superseded (a deprecation / a newer recommended version). */
  supersedesCurrent?: boolean
  reason: string
}

/**
 * THE QuickBooks Online Accounting API minor version every QBO request carries — ONE constant
 * (wave 139, lane 139D; owner "approve all" (3)). Evidence (researched 2026-10-08, no newer version
 * found): Intuit's QBO release notes added minor versions 74 and 75 (Jan 2025) and deprecated 1–74
 * from 2025-08-01 — a request below 75, or with none, is served as 75
 * (developer.intuit.com/app/developer/qbo/docs/release-notes/general-release-notes; blogs.intuit.com
 * ?p=34635; Codat 250219/250401 qbo-minor-versions-update; MuleSoft QBO connector 2.0.18, 2026-05-15,
 * "QuickBooks API 75"). A leaf constant: this module is the gateway's leaf metadata, so every client,
 * the probe and the adapter declaration read it without pulling a client graph.
 * scripts/provider-adapter-guard.ts (section H) refuses any other `minorversion=<digits>` literal.
 */
export const QBO_MINOR_VERSION = "75"

/**
 * THE Google Ads API version every Ads request speaks — ONE constant (wave 140, lane 140I; owner
 * blocker "Google Ads API v17 past sunset"). Evidence (developers.google.com/google-ads/api/docs/
 * sunset-dates, fetched 2026-10-11): v17 sunset 2025; v22 sunset October 2026 (blog 2026-09-02: Oct 7);
 * RELEASED rows v23 (sunset Feb 2027), v24 (May 2027), v25 (released 2026-07-22, sunset August 2027).
 * v25 is the released major with the longest runway. GOOGLE_ADS_API_SUNSET_AFTER is the first day of
 * the published (tentative) sunset month — the adapter's deprecatedAfter, which decideProviderHeal
 * reads; scripts/provider-adapter-guard.ts (section Q) refuses a literal `/v\d+` Ads pin anywhere else
 * and goes red once the date passes (bump BOTH after re-reading the table — that is the whole point).
 */
export const GOOGLE_ADS_API_VERSION = "v25"
export const GOOGLE_ADS_API_SUNSET_AFTER = "2027-08-01"

/**
 * VENDOR CONTRACTS (wave 140, lane 140I) — ONE base URL per vendor, each verified against the vendor's
 * own documentation / published spec / SDK and CITED (`contractSource`), with the date it was read.
 * The clients, the superadmin connection test and the adapter declaration (lib/kernel/provider-
 * adapters.ts) all read these — a second spelling of any host below is a defect
 * (scripts/provider-adapter-guard.ts section Q scans runtime code for one). A per-connection
 * `config.base_uri` override stays the tenant's (partner-scoped hosts); these are the defaults.
 * Leaf constants, like QBO_MINOR_VERSION: this module imports nothing.
 */
interface VendorContract {
  baseUrl: string
  /** The primary source(s) the base URL was read from — official docs first, SDK/spec second. */
  contractSource: readonly string[]
  verifiedOn: string
  note: string
}
export const VENDOR_CONTRACTS: Readonly<Record<"lofty" | "skyslope" | "brokermint" | "formsimplicity" | "google_ads" | "open_meteo" | "open_meteo_commercial" | "mapbox", VendorContract>> = Object.freeze({
  // Was https://api.lofty.com/v1 (an unversioned guess). Official: base https://api.lofty.com, path
  // prefixes /v1.0/ (current stable) and /v2.0/ (select endpoints); API keys authenticate with the
  // header `Authorization: token <api_key>` (OAuth access tokens with `Bearer`); the CRM entity is LEADS
  // (GET /v1.0/leads → { code, msg, data: { total, list } }); ids are 64-bit integers.
  lofty: { baseUrl: "https://api.lofty.com/v1.0", verifiedOn: "2026-10-11", contractSource: ["https://developer.lofty.com/introduction", "https://developer.lofty.com/quickstart", "https://developer.lofty.com/guides/lead-management"], note: "v1.0 prefix; API key → `token <key>` header; resource is leads" },
  // Was https://api.skyslope.com (no public spec names that host). Official: the SkySlope Partnership
  // API (Files / Auth / Forms / Documents / Envelopes / Contacts …) publishes servers
  // https://forms.skyslope.com/partner/api (production; staging-forms / integ-forms for the others);
  // token POST /ext/token; files under /files, documents /files/{id}/documents, envelopes
  // /files/{id}/envelopes. Docs: forms.skyslope.com/partner/api/docs.
  skyslope: { baseUrl: "https://forms.skyslope.com/partner/api", verifiedOn: "2026-10-11", contractSource: ["https://forms.skyslope.com/partner/api/docs", "https://raw.githubusercontent.com/api-evangelist/skyslope/refs/heads/main/openapi/skyslope-forms-api-openapi.yml", "https://apis.io/apis/skyslope/skyslope-files-api/"], note: "Partnership API production server; the Forms app itself frames from forms.skyslope.com" },
  // Was TWO hosts: https://api.brokermint.com/v1 (provider) and https://brokermint.com + /api/v1 with a
  // bearer header (connection test). Vendor docs (brokermint.com/api → the API Reference article) as
  // restated by every published client: https://my.brokermint.com/api, `api_key` QUERY parameter on
  // every request; transactions under /v2, contacts / commissions / checklists under /v1.
  brokermint: { baseUrl: "https://my.brokermint.com/api", verifiedOn: "2026-10-11", contractSource: ["https://brokermintsupport.zendesk.com/hc/en-us/articles/360055896812-API-Reference", "https://libraries.io/go/github.com%2Fteslashibe%2Fbrokermint-go", "https://mixedanalytics.com/knowledge-base/import-brokermint-data-to-google-sheets/", "https://github.com/dpguthrie/brokermint"], note: "api_key query param; /v2/transactions, /v1/contacts|commissions|checklists" },
  // Was https://api.formsimplicity.com/v1 with REST paths. Official (api.formsimplicity.com/docs):
  // host https://api.formsimplicity.com, OAuth2 client_credentials at /oauth/token, RPC-style POST
  // endpoints /fsforms/listTrans, /fsforms/getTransById, /fsforms/addTrans (and /officeTransactions/*);
  // the dev host is formsapidev.floridarealtors.org. The intro page says the API is "setup for
  // internal use only at this time" — an account is granted through the API agreement page.
  formsimplicity: { baseUrl: "https://api.formsimplicity.com", verifiedOn: "2026-10-11", contractSource: ["https://api.formsimplicity.com/docs/intro", "https://api.formsimplicity.com/docs/fsforms", "https://api.formsimplicity.com/docs/oauth"], note: "no /v1 — paths are /fsforms/*; OAuth2 client_credentials" },
  google_ads: { baseUrl: `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}`, verifiedOn: "2026-10-11", contractSource: ["https://developers.google.com/google-ads/api/docs/sunset-dates", "https://ads-developers.googleblog.com/2026/09/google-ads-api-v22-sunset-reminder.html"], note: `${GOOGLE_ADS_API_VERSION}; sunset after ${GOOGLE_ADS_API_SUNSET_AFTER}` },
  // Open-Meteo: the keyless host is licensed for NON-commercial use only; a subscription issues an API
  // key for customer-api.open-meteo.com — "the API syntax is identical to the free tier — only the
  // domain and key parameter (&apikey=) differ". Plans are a fixed monthly price per call budget
  // (Standard 1M calls / month); the amount is not declared here (unknown stays unknown).
  open_meteo: { baseUrl: "https://api.open-meteo.com/v1", verifiedOn: "2026-10-11", contractSource: ["https://open-meteo.com/en/pricing", "https://open-meteo.com/en/docs"], note: "free host — non-commercial license only" },
  open_meteo_commercial: { baseUrl: "https://customer-api.open-meteo.com/v1", verifiedOn: "2026-10-11", contractSource: ["https://open-meteo.com/en/pricing", "https://open-meteo.com/en/docs"], note: "commercial host; key as the `apikey` query parameter (OPEN_METEO_API_KEY)" },
  // Mapbox (owner: REQUIRED). Static Images API GET https://api.mapbox.com/styles/v1/{username}/
  // {style_id}/static/{overlay}/{lon},{lat},{zoom},{bearing},{pitch}/{width}x{height}{@2x} (token scope
  // styles:tiles; NOT compatible with the Mapbox Standard styles — a classic style id is required);
  // Mapbox GL JS from the Mapbox CDN (install guide, v3.29.0 on 2026-10-11); a map load = one `Map`
  // initialisation. LICENSE (pricing page, "Commercial Application License"): production use of
  // Mapbox services "related to … real estate" requires a Commercial Application License — an owner
  // item recorded in the lane notes, not something code can satisfy.
  mapbox: { baseUrl: "https://api.mapbox.com", verifiedOn: "2026-10-11", contractSource: ["https://docs.mapbox.com/api/maps/static-images/", "https://docs.mapbox.com/mapbox-gl-js/guides/install/", "https://docs.mapbox.com/mapbox-gl-js/guides/pricing/", "https://www.mapbox.com/pricing"], note: "Static Images + GL JS (public pk. token in the browser by design)" },
})
/** The Mapbox GL JS release the heatmap loads from the Mapbox CDN (docs install guide, 2026-10-11). */
export const MAPBOX_GL_JS_VERSION = "3.29.0"
/** The classic Mapbox style the Static Images API renders (Standard styles are not supported there). */
export const MAPBOX_STATIC_STYLE = "mapbox/streets-v12"

export const CONNECTOR_REGISTRY: Readonly<Record<string, ConnectorSpec>> = Object.freeze({
  // ── Enrichment ─────────────────────────────────────────────────────────
  peopledata: {
    connector: "peopledata",
    category:  "enrichment",
    baseUrl:   "https://api.peopledatalabs.com/v5",
    auth:      "header",
    envKey:    "PEOPLEDATA_API_KEY",
    docsUrl:   "https://docs.peopledatalabs.com/",
    githubUrl: "https://github.com/peopledatalabs/peopledatalabs-js",
    npmSdk:    "peopledatalabs",
    tags:      ["person-enrich", "email-validate", "skip-trace"],
  },
  // Wave 137 (lane 137C): the two ROUTED platform providers the registry did not list — every
  // provider lib/kernel/provider-adapters.ts declares as platform-funded must be healable, and
  // proposeConnectorHealing refuses a connector with no spec here ("not in the registry").
  versium: {
    connector: "versium",
    category:  "enrichment",
    baseUrl:   "https://api.versium.com/v2",   // lib/external/versium-client.ts
    auth:      "header",
    envKey:    "VERSIUM_API_KEY",
    docsUrl:   "https://api-documentation.versium.com/",
    tags:      ["person-enrich", "owner-contact", "household-financials"],
  },
  twilio: {
    connector: "twilio",
    category:  "comms",
    baseUrl:   "https://api.twilio.com/2010-04-01",
    auth:      "basic",
    envKey:    "TWILIO_AUTH_TOKEN",
    docsUrl:   "https://www.twilio.com/docs/usage/api",
    githubUrl: "https://github.com/twilio/twilio-node",
    npmSdk:    "twilio",
    tags:      ["sms", "voice", "subaccounts"],
  },
  // ── Real-estate listings (MLS-grade default) ───────────────────────────
  rentcast: {
    connector: "rentcast",
    category:  "mls",
    baseUrl:   "https://api.rentcast.io/v1",
    auth:      "header",
    envKey:    "RENTCAST_API_KEY",
    docsUrl:   "https://developers.rentcast.io/",
    githubUrl: "https://github.com/RentCast",
    // OpenAPI spec — typed shapes the healer can read directly + the source for any future
    // codegen swap (e.g. openapi-typescript) when we want compile-time guarantees.
    openapiSpec: "https://raw.githubusercontent.com/RentCast/api-resources/main/openapi-spec/rentcast_api_openapi_spec_v1.json",
    tags:      ["mls", "listings", "sales", "rentals"],
    alternates: [{ id: "rentcast_mcp", level: "code", route: "lib/external/rentcast-mcp.ts", reason: "RentCast MCP tools — a different client shape; adopting it for a capability is a code change" }],
  },
  // ── Property data / motivated-seller ───────────────────────────────────
  batchdata: {
    connector: "batchdata",
    category:  "scraper",
    baseUrl:   "https://api.batchdata.com/api/v1",
    auth:      "bearer",
    envKey:    "BATCHDATA_API_KEY",
    // Wave 139 (139D): docs.batchdata.com could not be loaded (2026-10-08); the developer site below was.
    docsUrl:   "https://developer.batchdata.com/docs/batchdata/welcome-to-batchdata",
    githubUrl: "https://github.com/batchdataco",
    // BatchData publishes an MCP server (also a Vercel AI SDK demo) — agentic callers can use the
    // MCP for richer tool surfaces than the raw REST API. Recorded so the healer can suggest
    // routing through MCP when REST endpoints drift. Implementation in lib/external/batchdata-mcp.ts;
    // configuration via the BATCHDATA_MCP_URL env var (with optional BATCHDATA_MCP_AUTH bearer).
    mcpServer: { githubUrl: "https://github.com/batchdataco/batchdata-mcp-server" },
    tags:      ["property", "motivated-seller", "off-market", "skip-trace", "has-mcp"],
    alternates: [{ id: "batchdata_mcp", level: "code", route: "lib/external/batchdata-mcp.ts", reason: "BatchData MCP server (mcpServer above) — a different client; a code change" }],
  },
  // ── Web scrapers + AI search ───────────────────────────────────────────
  zenrows: {
    connector: "zenrows",
    category:  "scraper",
    baseUrl:   "https://api.zenrows.com/v1",
    auth:      "query",
    envKey:    "ZENROWS_API_KEY",
    docsUrl:   "https://docs.zenrows.com/",
    // ZenRows is for BOTH buyer-intent profile pages (saved-search / property-alert) AND
    // seller-intent pages (FSBO posts, motivated-seller forums) on forums / social / personal
    // sites — NOT MLS listings (RentCast is the canonical MLS source for actual listing data).
    tags:      ["buyer-intent", "seller-intent", "social", "forum", "no-mls"],
  },
  apify: {
    connector: "apify",
    category:  "scraper",
    baseUrl:   "https://api.apify.com/v2",
    auth:      "bearer",
    envKey:    "APIFY_API_TOKEN",
    docsUrl:   "https://docs.apify.com/",
    githubUrl: "https://github.com/apify",
    npmSdk:    "apify-client",  // HIGH-ROI swap when we touch this area — typed actors/runs/datasets
    tags:      ["scraper", "actor", "social", "search"],
  },
  // Zyte API — automatic-extraction / browser-rendering scraper. Fallback behind ZenRows for
  // Zillow/Realtor.com/Homes.com saved-search + "contact agent" chatter (see
  // docs/lead-acquisition-coverage-2026-09.md for the researched verdict + pricing tiers).
  // lib/external/zyte-client.ts picks it only when ZENROWS_API_KEY is unset or ZenRows fails.
  zyte: {
    connector: "zyte",
    category:  "scraper",
    baseUrl:   "https://api.zyte.com/v1",
    auth:      "basic", // Zyte API uses HTTP Basic with the API key as username, empty password
    envKey:    "ZYTE_API_KEY",
    // Wave 139 (139D): /zyte-api/ answered not-found (2026-10-08); the get-started page below is live.
    docsUrl:   "https://docs.zyte.com/zyte-api/get-started.html",
    githubUrl: "https://github.com/zytedata",
    tags:      ["buyer-intent", "seller-intent", "real-estate", "fallback-scraper"],
  },
  exa: {
    connector: "exa",
    category:  "ai",
    baseUrl:   "https://api.exa.ai",
    auth:      "header",
    envKey:    "EXA_API_KEY",
    docsUrl:   "https://docs.exa.ai/",
    githubUrl: "https://github.com/exa-labs",
    npmSdk:    "exa-js",
    tags:      ["neural-search", "buyer-intent", "natural-language"],
  },
  tavily: {
    connector: "tavily",
    category:  "ai",
    baseUrl:   "https://api.tavily.com",
    auth:      "bearer",
    envKey:    "TAVILY_API_KEY",
    docsUrl:   "https://docs.tavily.com/",
    tags:      ["web-search", "answer", "intent"],
  },
  // ── Direct mail ────────────────────────────────────────────────────────
  lob: {
    connector: "lob",
    category:  "letters",
    baseUrl:   "https://api.lob.com/v1",
    auth:      "basic",
    envKey:    "LOB_API_KEY",
    docsUrl:   "https://docs.lob.com/",
    githubUrl: "https://github.com/lob",
    npmSdk:    "@lob/lob-typescript-sdk",  // ADOPT when direct-mail ships (money-moving + many models)
    tags:      ["direct-mail", "postcard", "letter", "address-verify"],
  },
  // ── AI media (video / voice) ───────────────────────────────────────────
  d_id: {
    connector: "d_id",
    category:  "ai",
    baseUrl:   "https://api.d-id.com",
    auth:      "basic",
    // Wave 143 (lane 143H) — ONE SPELLING (CLAUDE.md §6): this said "D_ID_API_KEY", a name NOTHING reads.
    // Every client, the probe (PLATFORM_PROVIDER_KEYS.did), the tenancy matrix, the launch checklist and
    // .env.example spell it DID_API_KEY, so the adapter declaration (lib/kernel/provider-adapters.ts, derived
    // from this envKey) and the provider-posture env map named a credential variable an operator would
    // never set. Enforced by scripts/operations-docs-guard.ts (a registry envKey must be read or documented).
    envKey:    "DID_API_KEY",
    docsUrl:   "https://docs.d-id.com/",
    githubUrl: "https://github.com/de-id",
    // Typed agents SDK — adopt when we ship the live-avatar conversational surface (browser);
    // the core REST video-generation API can keep the gateway client for batch renders.
    npmSdk:    "@d-id/agents-sdk",
    tags:      ["video", "avatar", "lip-sync"],
  },
  elevenlabs: {
    connector: "elevenlabs",
    category:  "ai",
    baseUrl:   "https://api.elevenlabs.io/v1",
    auth:      "header",
    envKey:    "ELEVENLABS_API_KEY",
    docsUrl:   "https://elevenlabs.io/docs",
    githubUrl: "https://github.com/elevenlabs",
    npmSdk:    "elevenlabs",  // HIGH-ROI when TTS lands — streaming + typed voices
    tags:      ["tts", "voice-clone"],
  },
  // ── Anthropic / OpenAI / Google AI are routed via the AI gateway; listed here for healer ─
  anthropic: {
    connector: "anthropic",
    category:  "ai",
    baseUrl:   "https://api.anthropic.com/v1",
    auth:      "header",
    envKey:    "ANTHROPIC_API_KEY",
    docsUrl:   "https://docs.anthropic.com/",
    tags:      ["llm", "claude"],
  },
  google_ai: {
    connector: "google_ai",
    category:  "ai",
    baseUrl:   "https://generativelanguage.googleapis.com",
    auth:      "query",
    envKey:    "GOOGLE_AI_API_KEY",
    docsUrl:   "https://ai.google.dev/docs",
    githubUrl: "https://github.com/google",
    tags:      ["llm", "gemini"],
  },
  // ── Accounting (tenant OAuth) — registered wave 137 (lane 137C) ──
  // Wave 139 (lane 139D, owner "approve all" (3): QuickBooks minorversion = 75): every QBO path now
  // speaks QBO_MINOR_VERSION (below) — the ONE pin. TOMBSTONE: the config alternate
  // `qbo_minorversion_75` and `deprecatedAfter: "2025-08-01"` (wave 137, 137C) are retired — they
  // patched the old pin (73) at egress; the pin itself is now 75, so the alternate would change
  // nothing and the declared version is no longer past its deprecation. Survivor: QBO_MINOR_VERSION
  // (this file) read by lib/providers/accounting/quickbooks.ts, lib/connections/accounting-scopes.ts,
  // lib/connections/vendor-quickbooks.ts, lib/finance/scoped-accounting-export.ts,
  // lib/agentic-os/connector-probe.ts and lib/kernel/provider-adapters.ts.
  quickbooks: {
    connector: "quickbooks",
    category:  "other",
    baseUrl:   "https://quickbooks.api.intuit.com/v3/company",
    auth:      "bearer",
    envKey:    "QUICKBOOKS_CLIENT_ID",
    docsUrl:   "https://developer.intuit.com/app/developer/qbo/docs/develop",
    tags:      ["accounting", "tenant-oauth"],
  },
  // ── Public city / county open data (Socrata) — permits, code violations, probate filings ──
  socrata: {
    connector: "socrata",
    category:  "scraper",
    baseUrl:   "https://data.austintexas.gov",  // example host; real host is per-call
    auth:      "header",
    envKey:    "SOCRATA_APP_TOKEN",
    docsUrl:   "https://dev.socrata.com/",
    tags:      ["public-records", "permits", "code-violations", "probate", "open-data"],
  },
  // ── Public city / county open data (ArcGIS FeatureServer) — the SECOND permit provider ──
  // Registered 2026-08-20 alongside `socrata`, because a great many county permit and code
  // systems publish an ArcGIS FeatureServer and NOT a Socrata portal — including three markets
  // socrata-market-registry.ts had marked dead for exactly that reason. Read by
  // lib/external/arcgis-permits.ts; first live market is Miami-Dade County.
  //
  // NO envKey, and that is a fact rather than an omission: these are anonymous public layers and
  // there is no token to supply. The healer should not go looking for a credential to rotate.
  //
  // HEALER NOTE — this connector fails UNLIKE every other one in this registry. A FeatureServer
  // answers its own errors with HTTP 200 and an `error` object in the body, so status-code health
  // checks read a deleted layer as a successful empty response. arcgis-permits.ts::readArcgisError
  // is the check that makes a failure legible; anything else probing this connector needs it too.
  arcgis: {
    connector: "arcgis",
    category:  "scraper",
    baseUrl:   "https://services.arcgis.com",  // example host; real layer URL is per-call
    auth:      "none",
    docsUrl:   "https://developers.arcgis.com/rest/services-reference/enterprise/query-feature-service-layer/",
    tags:      ["public-records", "permits", "code-violations", "open-data", "gis"],
  },
})

// ═══ THE SOURCE REGISTRY & CAPABILITY MAP — ONE ROW PER PROVIDER OPERATION (wave 158, lane 158D) ═══════════════════════════════
// Owner (2026-12-03): "check all providers for mcp or the newest way ai is connecting to providers for a saas os for this one
// command center using agentic ai connections." This is that census, as DATA beside the connector specs it extends (a leaf: it
// imports nothing, so every reader — the governed call in lib/ai-isa/property-lookup-rail.ts governProviderToolCall, the two
// copilot tool surfaces, the Command Center console — reads it without a new graph). Evidence: wave158/research/PROVIDER-
// EVIDENCE.md §4 (connection table) and §5 (protocol state), every URL read 2026-12-03 on the provider's OWN page.
//
// RULES the code below enforces (connectionState / mayActivate):
//   · an operation's STATE is DERIVED, never stored as a flag: proposed → verified → activated → suspended.
//   · ONLY an `official` server (read on the provider's own page) can be `verified`. A registry-only or community package stays
//     `proposed` and no declaration can activate it (connectionState ignores an activation row for it).
//   · an MCP adapter written against an EARLIER protocol revision (the installed SDK speaks 2025-11-25) is `proposed` until it
//     is re-checked against MCP_SPEC_LATEST. A dormant contract written now declares MCP_SPEC_LATEST and makes ZERO calls.
//   · `activated` needs a RECORDED HUMAN DECISION (PROVIDER_CONNECTION_ACTIVATIONS — a reviewed declaration, never a runtime flag a
//     model, a tool result or a manager can set; constitution law 4).
//   · a License / legal hold SUSPENDS an operation whatever else is true (BatchData ToS §32: no BatchData data to a third-party
//     AI / agentic system without written approval — an MCP route does not launder it).
//   · `effect` is REQUIRED: docs_only (no account, no customer data — the only kind a model may query freely), read_only,
//     can_spend, can_send, can_move_money. A can-spend / can-send / can-move-money tool reaches a model ONLY through the governed
//     call (tenant grant, ceiling, receipt, readback).
//   · `chosen` is the connection decided per operation on the directive's five measures (latency, breadth, cost predictability,
//     reliability / secret isolation, audit / output schema), each named, with the reason. REST stays authoritative for money-
//     moving, sending and rendering calls; MCP is adopted only where it wins.

/** The latest MCP specification revision (modelcontextprotocol.io/specification/latest, read 2026-12-03): stateless — no
 *  `initialize`, version + capabilities in `_meta`, `Mcp-Session-Id` removed, required `server/discover`. */
export const MCP_SPEC_LATEST = "2026-07-28"
/** The revision the installed @modelcontextprotocol/sdk (1.29.0, LATEST_PROTOCOL_VERSION) speaks — the session model. */
export const MCP_SPEC_INSTALLED_SDK = "2025-11-25"

export type ConnectionKind = "official_mcp" | "rest" | "webhook" | "bulk" | "sdk"
export type OperationEffect = "docs_only" | "read_only" | "can_spend" | "can_send" | "can_move_money"
export type ConnectionState = "proposed" | "verified" | "activated" | "suspended"
/** official = read on the provider's own page; registry_only = an official-registry entry, vendor page not read; community = a
 *  third-party package re-exposing the API with our key; none = no server exists. */
export type ServerEvidence = "official" | "registry_only" | "community" | "none"
export type MeasureWinner = "mcp" | "rest" | "tie" | "n/a"
/** What a grant may let a call touch — one vocabulary for the registry, the grant and the governed call. */
export type ProviderDataScope =
  | "property_facts" | "valuation" | "market_stats" | "contact_pii" | "phone_compliance" | "list_building" | "public_web"
  | "documentation" | "messaging" | "mail" | "payments" | "esign" | "meetings" | "accounting" | "media_render"
/** The existing manager accountable for an operation — ONE per tool call (owner ruling W158-16; no new manager key). */
export type OperationManager = "data_steward" | "finance_manager" | "cron_manager" | "asset_manager" | "deal_coordinator" | "ai_isa" | "shopping_agent" | "campaign_orchestrator"

/** The MCP server a provider publishes, as the evidence recorded it (2026-12-03). null url = none found. */
export interface ProviderMcpServer {
  url: string | null
  transport: "streamable_http" | "http" | "stdio" | null
  auth: "oauth_dcr" | "oauth" | "oauth_pkce_manual_app" | "bearer_or_oauth" | "api_key_header" | "none" | null
  evidence: ServerEvidence
  /** The most dangerous thing a tool on it can do (a docs server = docs_only). */
  effect: OperationEffect
  source: string
}

export interface ProviderOperation {
  /** `provider:operation_class` — the id the governed call, the ledger and the console name. */
  id: string
  provider: string
  operationClass: string
  label: string
  /** The connection DECIDED for this operation class. */
  chosen: ConnectionKind
  decision: { latency: MeasureWinner; breadth: MeasureWinner; costPredictability: MeasureWinner; reliabilitySecretIsolation: MeasureWinner; auditOutputSchema: MeasureWinner; reason: string }
  /** The provider's OWN documentation for this operation, and the day it was read. */
  docsUrl: string
  retrieved: string
  /** The signed host / endpoint the call is allowed to reach (egress allowlist). */
  host: string
  auth: "api_key_header" | "bearer" | "basic" | "query" | "oauth" | "oauth_dcr" | "oauth_pkce_manual_app" | "shared_secret" | "signature" | "none"
  /** Whose authorization the call rides: the platform's server secret, the tenant's own OAuth / key, or none (keyless docs). */
  tenantAuthorization: "platform_secret" | "tenant_oauth" | "tenant_key" | "none"
  dataScopes: readonly ProviderDataScope[]
  effect: OperationEffect
  /** USD per unit at the documented price; null = UNKNOWN (a can-spend call with an unknown price is refused, never guessed). */
  unitUsd: number | null
  /** The argument names whose numeric value is the unit count (take / limit / num_records); none = one unit per call. */
  unitsFrom: readonly string[]
  /** The per-call ceiling; null = owner-held (a can-spend call is refused until the owner writes one). */
  maxSpendUsdPerCall: number | null
  egress: "connector_gateway" | "mcp_sdk_transport" | "inbound_verified" | "none"
  /** The guard that proves this operation's door deterministically (no network). */
  deterministicTest: string
  /** Evidence for the CHOSEN connection's server / API. */
  evidence: ServerEvidence
  /** For an MCP connection: the protocol revision OUR adapter targets (null for non-MCP). */
  specRevision: string | null
  /** What the code wires TODAY (null = nothing — a dormant contract making zero calls). */
  wired: { kind: ConnectionKind; module: string } | null
  /** A model (an LLM tool loop) can invoke it. */
  modelReachable: boolean
  /** The deterministic allowlist of MCP tool names this operation covers (a discovered tool not listed is only a PROPOSAL). */
  mcpTools?: readonly string[]
  /** An inbound webhook's verifier — `file` exports or defines `symbol`, and the route calls it before acting. */
  webhookVerifier?: { file: string; symbol: string }
  /** A License / legal hold — the operation is SUSPENDED while it stands. */
  hold?: string | null
  manager: OperationManager
  /** Environment variables holding the credential — redacted from every tool result (never handed to a model). */
  envKeys: readonly string[]
}

/** A recorded human activation decision. decidedBy is a ROLE (never a person's name in code). */
export interface ConnectionActivation { decidedBy: "owner" | "platform_staff"; decidedOn: string; basis: string }

/** PROOF SEAM for the copilot tool surfaces and the governed call — a guard passes fixtures; production passes nothing. */
export interface CopilotRegistryProof {
  operations?: readonly ProviderOperation[]
  activations?: Readonly<Record<string, ConnectionActivation>>
  /** Fixture written rights (provider → License flag → "permitted" …) in place of PROVIDER_CONTRACTED_RIGHTS. */
  contractedRights?: Readonly<Record<string, Readonly<Record<string, string>>>>
}

const D158 = "2026-12-03"
const MEASURES_REST: ProviderOperation["decision"] = { latency: "rest", breadth: "tie", costPredictability: "rest", reliabilitySecretIsolation: "rest", auditOutputSchema: "rest", reason: "" }
const why = (reason: string, over: Partial<ProviderOperation["decision"]> = {}): ProviderOperation["decision"] => ({ ...MEASURES_REST, ...over, reason })
const NA = { latency: "n/a", breadth: "n/a", costPredictability: "n/a", reliabilitySecretIsolation: "n/a", auditOutputSchema: "n/a" } as const

/** The MCP server each provider publishes (PROVIDER-EVIDENCE.md §4 / Notes F, 2026-12-03). */
export const PROVIDER_MCP_SERVERS: Readonly<Record<string, ProviderMcpServer>> = Object.freeze({
  versium: { url: "https://app.versium.com/mcp/reach", transport: "streamable_http", auth: "oauth_dcr", evidence: "official", effect: "can_spend", source: "reach-help.versium.com/docs/mcp-overview (updated 2026-07-02); append tools spend credits (assumed — not stated)" },
  batchdata: { url: "https://mcp.batchdata.com", transport: "streamable_http", auth: "bearer_or_oauth", evidence: "official", effect: "can_spend", source: "help.batchdata.io 12859677 / 13563710: \"Each tool call counts as a standard API request\"" },
  datafiniti: { url: "https://api.datafiniti.co/v4/mcp", transport: "streamable_http", auth: "api_key_header", evidence: "official", effect: "can_spend", source: "docs.datafiniti.co/mcp-server: df_count / df_get_schema / df_download_status free; search / record / download charged" },
  rentcast: { url: "https://developers.rentcast.io/mcp", transport: "http", auth: "api_key_header", evidence: "official", effect: "can_spend", source: "developers.rentcast.io/reference/ai-tools: with a key it \"can execute live API requests\", billed" },
  exa: { url: "https://mcp.exa.ai/mcp", transport: "streamable_http", auth: "api_key_header", evidence: "official", effect: "can_spend", source: "exa.ai/pricing + registry ai.exa/exa" },
  apify: { url: "https://mcp.apify.com/", transport: "streamable_http", auth: "bearer_or_oauth", evidence: "official", effect: "can_spend", source: "registry com.apify/apify-mcp-server; apify.com/pricing \"the MCP server\" on every plan" },
  twilio: { url: "https://mcp.twilio.com/docs", transport: "streamable_http", auth: "none", evidence: "official", effect: "docs_only", source: "twilio.com/docs/ai/mcp (2026-11-18): read-only, no account, cannot execute API calls" },
  stripe: { url: "https://mcp.stripe.com", transport: "http", auth: "oauth", evidence: "official", effect: "can_move_money", source: "docs.stripe.com/mcp: stripe_api_write, send_money / transfer_money" },
  docusign: { url: "https://mcp.docusign.com/mcp", transport: "http", auth: "oauth", evidence: "official", effect: "can_send", source: "docusign.com developers blog (GA): prepare / send envelopes" },
  zoom: { url: null, transport: "http", auth: "oauth_pkce_manual_app", evidence: "official", effect: "can_send", source: "developers.zoom.us/docs/mcp/servers/connect-to-zoom-mcp-servers: per-product servers, manual app registration, no DCR / CIMD (product URLs not read)" },
  elevenlabs: { url: "https://api.elevenlabs.io/v1/mcp", transport: "streamable_http", auth: "oauth", evidence: "official", effect: "can_spend", source: "elevenlabs.io/docs/eleven-api/resources/mcp-server: \"Generating spends credits\"; apps should use the API / SDKs" },
  d_id: { url: "https://docs.d-id.com/mcp", transport: null, auth: null, evidence: "official", effect: "docs_only", source: "docs.d-id.com/docs/mcp: a docs-host MCP (transport, tools, spend not stated)" },
  zyte: { url: "https://mcp.zyte.com/v1/mcp", transport: "streamable_http", auth: null, evidence: "registry_only", effect: "can_spend", source: "registry com.zyte/mcp — vendor page not read" },
  zenrows: { url: "https://mcp.zenrows.com/mcp", transport: "streamable_http", auth: null, evidence: "registry_only", effect: "can_spend", source: "registry io.github.ZenRows/zenrows-mcp — vendor page not read" },
  peopledata: { url: null, transport: null, auth: null, evidence: "community", effect: "can_spend", source: "community packages only (phxdev1, pipeworx, usefulapi, pipedream) — NOT official" },
  lob: { url: null, transport: null, auth: null, evidence: "community", effect: "can_send", source: "community / third-party only (Zapier, Composio, optimize-overseas/lob-mcp) — NOT official" },
  sendgrid: { url: null, transport: null, auth: null, evidence: "community", effect: "can_send", source: "no official registry entry; community packages only" },
  quickbooks: { url: null, transport: "stdio", auth: null, evidence: "community", effect: "can_move_money", source: "Intuit OSS stdio server + a hosted endpoint seen only on third-party blogs — vendor page NOT reached (unconfirmed)" },
})

const op = (o: Omit<ProviderOperation, "id" | "retrieved" | "unitsFrom" | "hold"> & { unitsFrom?: readonly string[]; hold?: string | null; retrieved?: string }): ProviderOperation =>
  ({ id: `${o.provider}:${o.operationClass}`, retrieved: D158, unitsFrom: [], hold: null, ...o })

/**
 * THE REGISTRY — one row per provider OPERATION CLASS. `wired` says what the code does TODAY; `chosen` is the decision. Where
 * they differ the row says so (a migration the owner / a later lane takes — never silently re-pointed here).
 */
export const PROVIDER_OPERATIONS: readonly ProviderOperation[] = Object.freeze([
  // ── Versium ──
  op({ provider: "versium", operationClass: "record_append", label: "Contact / demographic append (one record)", chosen: "rest", decision: why("REST names the exact output[] and the credit it costs, keeps the platform key server-side and is already wired through the gateway; the MCP is OAuth-per-user (no server credential to isolate per tenant)"), docsUrl: "https://api-documentation.versium.com/reference/demographic-append-api", host: "api.versium.com", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["contact_pii", "property_facts"], effect: "can_spend", unitUsd: 0.05, maxSpendUsdPerCall: 0.15, egress: "connector_gateway", deterministicTest: "test:wave158-c", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/external/versium-client.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["VERSIUM_API_KEY"] }),
  op({ provider: "versium", operationClass: "bulk_list", label: "Bulk upload / list append", chosen: "bulk", decision: why("a file job is the documented path for volume; per-record MCP or REST calls would multiply latency and receipts", { breadth: "rest" }), docsUrl: "https://api-documentation.versium.com/", host: "api.versium.com", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["contact_pii"], effect: "can_spend", unitUsd: 0.05, maxSpendUsdPerCall: null, egress: "none", deterministicTest: "test:wave158-d", evidence: "official", specRevision: null, wired: null, modelReachable: false, manager: "data_steward", envKeys: ["VERSIUM_API_KEY"] }),
  op({ provider: "versium", operationClass: "docs_search", label: "Search Versium documentation", chosen: "official_mcp", decision: { ...NA, breadth: "mcp", reason: "a docs tool needs no account data and MCP exposes the vendor's own search; OAuth-DCR is interactive, so it is a dormant contract until a person connects it" }, docsUrl: "https://reach-help.versium.com/docs/mcp-overview", host: "app.versium.com", auth: "oauth_dcr", tenantAuthorization: "none", dataScopes: ["documentation"], effect: "docs_only", unitUsd: 0, maxSpendUsdPerCall: 0, egress: "none", deterministicTest: "test:wave158-d", evidence: "official", specRevision: MCP_SPEC_LATEST, wired: null, modelReachable: false, mcpTools: ["Search Documentation"], manager: "data_steward", envKeys: [] }),
  // ── BatchData ──
  op({ provider: "batchdata", operationClass: "property_record", label: "Property record / lien datasets (server-side leg)", chosen: "rest", decision: why("charges follow the datasets provisioned on the token, so a dataset-scoped REST token keeps cost predictable; MCP bills every tool call and filtering output does not reduce the charge"), docsUrl: "https://batchdata.io/pricing", host: "api.batchdata.com", auth: "bearer", tenantAuthorization: "platform_secret", dataScopes: ["property_facts"], effect: "can_spend", unitUsd: 0.05, maxSpendUsdPerCall: 0.05, egress: "connector_gateway", deterministicTest: "test:wave158-c", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/external/batchdata-client.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["BATCHDATA_API_KEY", "BATCHDATA_MCP_AUTH"] }),
  op({ provider: "batchdata", operationClass: "dnc_tcpa_scrub", label: "DNC / TCPA / phone verification scrub (server-side compliance gate)", chosen: "rest", decision: why("a compliance gate wants a deterministic request and receipt; evidence §4 recommends REST — the code wires the official MCP today (SDK, protocol 2025-11-25), a migration left to the owner / a later lane"), docsUrl: "https://help.batchdata.io/en/articles/12859677-batchdata-mcp-server-now-available", host: "mcp.batchdata.com", auth: "bearer", tenantAuthorization: "platform_secret", dataScopes: ["phone_compliance"], effect: "can_spend", unitUsd: 0.05, maxSpendUsdPerCall: 0.05, egress: "mcp_sdk_transport", deterministicTest: "test:batchdata-mcp", evidence: "official", specRevision: MCP_SPEC_INSTALLED_SDK, wired: { kind: "official_mcp", module: "lib/external/batchdata-mcp.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["BATCHDATA_API_KEY", "BATCHDATA_MCP_AUTH"] }),
  op({ provider: "batchdata", operationClass: "copilot_tools", label: "Staff copilot BatchData MCP tools (skip trace, DNC, search, buy box)", chosen: "official_mcp", decision: why("ad-hoc agent breadth is where MCP wins; it stays SUSPENDED: the License forbids feeding BatchData data to a hosted AI / agent without written approval", { breadth: "mcp", latency: "tie" }), docsUrl: "https://help.batchdata.io/en/articles/13563710-oauth-authentication-for-mcp-server-january-2026", host: "mcp.batchdata.com", auth: "bearer", tenantAuthorization: "platform_secret", dataScopes: ["contact_pii", "phone_compliance", "list_building", "property_facts"], effect: "can_spend", unitUsd: 0.05, unitsFrom: ["take", "limit"], maxSpendUsdPerCall: 0.5, egress: "mcp_sdk_transport", deterministicTest: "test:wave158-d", evidence: "official", specRevision: MCP_SPEC_INSTALLED_SDK, wired: { kind: "official_mcp", module: "lib/external/batchdata-ai-tools.ts" }, modelReachable: true, mcpTools: ["skip_trace_property", "reverse_skip_trace", "check_dnc_status", "check_tcpa_status", "verify_phone", "search_properties_count", "search_properties_preview", "search_properties_page", "investor_buybox_count", "investor_buybox_preview", "investor_buybox_page"], hold: "BatchData Terms (last updated 2026-11-06) §32: no BatchData data to a third-party AI / agentic system without prior written approval (batchdata.com/ai-request); §6.25 no resale without a Reseller Addendum", manager: "ai_isa", envKeys: ["BATCHDATA_API_KEY", "BATCHDATA_MCP_AUTH"] }),
  // Wave 158 follow-up (158D): the CUSTOMER-conversation persona tools (lib/ai-isa/batchdata-isa-tools.ts — verify_phone /
  // check_dnc_status / check_tcpa_status for an outbound-eligible sphere contact) put BatchData's answer into a MODEL's context:
  // the same §32 question as the copilot. SUSPENDED by the same hold. The deterministic pre-dial gate
  // (lib/communication/tcpa-gate.ts enforceTCPACompliance, lib/compliance/phone-scrub-runner.ts) is code deciding and is NOT this row.
  op({ provider: "batchdata", operationClass: "persona_dnc_tools", label: "Customer-conversation persona tools (verify phone, DNC, TCPA — answer returned to the model)", chosen: "official_mcp", decision: why("kept on the wired MCP adapter for the conversation tools only, behind the governed call; SUSPENDED while the License forbids feeding BatchData data to an AI — the pre-dial compliance gate never depends on it", { breadth: "tie", latency: "tie" }), docsUrl: "https://help.batchdata.io/en/articles/12859677-batchdata-mcp-server-now-available", host: "mcp.batchdata.com", auth: "bearer", tenantAuthorization: "platform_secret", dataScopes: ["phone_compliance"], effect: "can_spend", unitUsd: 0.05, maxSpendUsdPerCall: 0.05, egress: "mcp_sdk_transport", deterministicTest: "test:wave158-d", evidence: "official", specRevision: MCP_SPEC_INSTALLED_SDK, wired: { kind: "official_mcp", module: "lib/ai-isa/batchdata-isa-tools.ts" }, modelReachable: true, mcpTools: ["verify_phone", "check_dnc_status", "check_tcpa_status"], hold: "BatchData Terms (last updated 2026-11-06) §32: no BatchData data to a third-party AI / agentic system without prior written approval (batchdata.com/ai-request)", manager: "ai_isa", envKeys: ["BATCHDATA_API_KEY", "BATCHDATA_MCP_AUTH"] }),
  op({ provider: "batchdata", operationClass: "property_alerts", label: "Smart-search / property subscription delivery", chosen: "webhook", decision: { ...NA, reliabilitySecretIsolation: "rest", auditOutputSchema: "rest", reason: "BatchData async is webhook-only (\"There is no polling endpoint\"); a verified inbound delivery is the receipt" }, docsUrl: "https://batchdata.io/llms.txt", host: "inbound /api/webhooks/batchdata-smart-search", auth: "shared_secret", tenantAuthorization: "platform_secret", dataScopes: ["property_facts"], effect: "read_only", unitUsd: null, maxSpendUsdPerCall: null, egress: "inbound_verified", deterministicTest: "test:wave158-d", evidence: "official", specRevision: null, wired: { kind: "webhook", module: "app/api/webhooks/batchdata-smart-search/route.ts" }, modelReachable: false, webhookVerifier: { file: "app/api/webhooks/batchdata-smart-search/route.ts", symbol: "verifySharedSecret" }, manager: "data_steward", envKeys: [] }),
  // ── Datafiniti ──
  op({ provider: "datafiniti", operationClass: "count_schema", label: "Free count / schema before any paid pull", chosen: "official_mcp", decision: why("count and schema are free on both; the wired client already speaks the MCP endpoint with the same token and credit rules", { latency: "tie", costPredictability: "tie", reliabilitySecretIsolation: "tie", auditOutputSchema: "mcp" }), docsUrl: "https://docs.datafiniti.co/mcp-server", host: "api.datafiniti.co", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["property_facts", "contact_pii"], effect: "read_only", unitUsd: 0, maxSpendUsdPerCall: 0, egress: "connector_gateway", deterministicTest: "test:datafiniti-connector", evidence: "official", specRevision: "unversioned JSON-RPC tools/call (no _meta protocol version, no Mcp-Method header)", wired: { kind: "official_mcp", module: "lib/external/datafiniti-client.ts" }, modelReachable: false, mcpTools: ["df_count", "df_get_schema", "df_download_status"], manager: "data_steward", envKeys: ["DATAFINITI_API_TOKEN"] }),
  op({ provider: "datafiniti", operationClass: "search_record", label: "Paid search / record pull", chosen: "rest", decision: why("REST keeps num_records explicit on the request, so the charge is bounded before the call"), docsUrl: "https://docs.datafiniti.co/docs/how-credits-work-api.md", host: "api.datafiniti.co", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["property_facts", "contact_pii"], effect: "can_spend", unitUsd: null, unitsFrom: ["num_records"], maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:datafiniti-connector", evidence: "official", specRevision: null, wired: { kind: "official_mcp", module: "lib/external/datafiniti-client.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["DATAFINITI_API_TOKEN"] }),
  op({ provider: "datafiniti", operationClass: "bulk_download", label: "Large pull (download job)", chosen: "bulk", decision: why("a download job is billed per record found and delivered as a file — one receipt for the job"), docsUrl: "https://docs.datafiniti.co/mcp-server", host: "api.datafiniti.co", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["property_facts"], effect: "can_spend", unitUsd: null, maxSpendUsdPerCall: null, egress: "none", deterministicTest: "test:datafiniti-connector", evidence: "official", specRevision: null, wired: null, modelReachable: false, manager: "data_steward", envKeys: ["DATAFINITI_API_TOKEN"] }),
  // ── RentCast ──
  op({ provider: "rentcast", operationClass: "property_avm_reads", label: "Property record / AVM / comps / market statistics", chosen: "rest", decision: why("MCP with a key bills identically but loses the request-level budget guard; REST is typed, cached and capped (the platform request ceiling)"), docsUrl: "https://developers.rentcast.io/reference/billing-and-pricing", host: "api.rentcast.io", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["property_facts", "valuation", "market_stats"], effect: "can_spend", unitUsd: 0.074, maxSpendUsdPerCall: 0.074, egress: "connector_gateway", deterministicTest: "test:wave156-g-provider-economics", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/property/rentcast.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["RENTCAST_API_KEY"] }),
  op({ provider: "rentcast", operationClass: "copilot_adhoc", label: "Staff copilot RentCast MCP tools (keyed — every successful call billed)", chosen: "official_mcp", decision: why("kept ONLY for staff-copilot breadth (any endpoint, ad hoc), behind the governed call; REST is authoritative for every scheduled pull. The adapter speaks the 2025-11-25 session model — proposed until re-checked against 2026-07-28", { breadth: "mcp", latency: "tie", reliabilitySecretIsolation: "tie" }), docsUrl: "https://developers.rentcast.io/reference/ai-tools", host: "developers.rentcast.io", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["property_facts", "valuation", "market_stats"], effect: "can_spend", unitUsd: 0.074, maxSpendUsdPerCall: 0.074, egress: "mcp_sdk_transport", deterministicTest: "test:wave158-d", evidence: "official", specRevision: MCP_SPEC_INSTALLED_SDK, wired: { kind: "official_mcp", module: "lib/external/rentcast-ai-tools.ts" }, modelReachable: true, mcpTools: ["search", "fetch", "list-endpoints", "search-endpoints", "get-endpoint", "execute-request"], manager: "shopping_agent", envKeys: ["RENTCAST_API_KEY"] }),
  op({ provider: "rentcast", operationClass: "endpoint_discovery", label: "Endpoint / docs discovery (keyless MCP)", chosen: "official_mcp", decision: { ...NA, breadth: "mcp", costPredictability: "mcp", reason: "WITHOUT a key the server serves documentation only — free, no account data" }, docsUrl: "https://developers.rentcast.io/reference/ai-tools", host: "developers.rentcast.io", auth: "none", tenantAuthorization: "none", dataScopes: ["documentation"], effect: "docs_only", unitUsd: 0, maxSpendUsdPerCall: 0, egress: "none", deterministicTest: "test:wave158-d", evidence: "official", specRevision: MCP_SPEC_LATEST, wired: null, modelReachable: false, mcpTools: ["search-endpoints", "get-endpoint", "list-endpoints"], manager: "data_steward", envKeys: [] }),
  // ── People Data Labs ──
  op({ provider: "peopledata", operationClass: "person_enrich", label: "Person enrichment / skip trace", chosen: "rest", decision: why("no official MCP exists (community packages only — never verified)"), docsUrl: "https://docs.peopledatalabs.com/", host: "api.peopledatalabs.com", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["contact_pii"], effect: "can_spend", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:provider-cost-routing", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/external/peopledata-client.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["PEOPLEDATA_API_KEY"] }),
  // ── Exa ──
  op({ provider: "exa", operationClass: "pipeline_search", label: "Search / contents in pipelines", chosen: "rest", decision: why("per-request price is identical; REST carries deterministic parameters for a pipeline"), docsUrl: "https://exa.ai/pricing", host: "api.exa.ai", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["public_web"], effect: "can_spend", unitUsd: 0.007, maxSpendUsdPerCall: 0.05, egress: "connector_gateway", deterministicTest: "test:connector-gateway", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/external/exa-client.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["EXA_API_KEY"] }),
  op({ provider: "exa", operationClass: "staff_research", label: "Staff-authorized interactive web research (browser-only research tool)", chosen: "official_mcp", decision: why("interactive research is where MCP's tool discovery wins; it is staff-authorized research and never receives customer data to enrich", { breadth: "mcp", latency: "tie", costPredictability: "tie" }), docsUrl: "https://exa.ai/pricing", host: "mcp.exa.ai", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["public_web"], effect: "can_spend", unitUsd: 0.007, maxSpendUsdPerCall: 0.05, egress: "none", deterministicTest: "test:wave158-d", evidence: "official", specRevision: MCP_SPEC_LATEST, wired: null, modelReachable: true, mcpTools: ["web_search_exa", "web_fetch_exa"], manager: "data_steward", envKeys: ["EXA_API_KEY"] }),
  // ── Apify ──
  op({ provider: "apify", operationClass: "actor_runs", label: "Allowlisted actor runs + run-completion webhook", chosen: "rest", decision: why("actor selection must be allowlisted; the MCP exposes the whole Store (actor existence is not source authorization)", { breadth: "mcp" }), docsUrl: "https://apify.com/pricing", host: "api.apify.com", auth: "bearer", tenantAuthorization: "platform_secret", dataScopes: ["public_web"], effect: "can_spend", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:scrapers", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/external/apify-client.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["APIFY_API_TOKEN"] }),
  // ── Twilio ──
  op({ provider: "twilio", operationClass: "messaging_voice", label: "SMS / voice / Lookup", chosen: "rest", decision: why("the official MCP is documentation-only and cannot send by design"), docsUrl: "https://www.twilio.com/docs/usage/api", host: "api.twilio.com", auth: "basic", tenantAuthorization: "platform_secret", dataScopes: ["messaging", "contact_pii"], effect: "can_send", unitUsd: 0.0083, maxSpendUsdPerCall: 0.05, egress: "connector_gateway", deterministicTest: "test:provider-adapter", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/providers/messaging/sms-adapters.ts" }, modelReachable: false, manager: "ai_isa", envKeys: ["TWILIO_AUTH_TOKEN"] }),
  op({ provider: "twilio", operationClass: "delivery_status", label: "Delivery status callbacks", chosen: "webhook", decision: { ...NA, auditOutputSchema: "rest", reason: "the provider's status callback is the delivery receipt" }, docsUrl: "https://www.twilio.com/docs/usage/webhooks", host: "inbound /api/webhooks/twilio-sms-status", auth: "shared_secret", tenantAuthorization: "platform_secret", dataScopes: ["messaging"], effect: "read_only", unitUsd: null, maxSpendUsdPerCall: null, egress: "inbound_verified", deterministicTest: "test:wave158-d", evidence: "official", specRevision: null, wired: { kind: "webhook", module: "app/api/webhooks/twilio-sms-status/route.ts" }, modelReachable: false, webhookVerifier: { file: "app/api/webhooks/twilio-sms-status/route.ts", symbol: "secretsEqual" }, manager: "ai_isa", envKeys: [] }),
  op({ provider: "twilio", operationClass: "docs", label: "Twilio documentation (build-time)", chosen: "official_mcp", decision: { ...NA, breadth: "mcp", reason: "documentation only, no account, no customer data — the one kind a model may query freely" }, docsUrl: "https://www.twilio.com/docs/ai/mcp", host: "mcp.twilio.com", auth: "none", tenantAuthorization: "none", dataScopes: ["documentation"], effect: "docs_only", unitUsd: 0, maxSpendUsdPerCall: 0, egress: "none", deterministicTest: "test:wave158-d", evidence: "official", specRevision: MCP_SPEC_LATEST, wired: null, modelReachable: false, mcpTools: ["twilio__search", "twilio__retrieve"], manager: "data_steward", envKeys: [] }),
  // ── SendGrid / Lob ──
  op({ provider: "sendgrid", operationClass: "email_send", label: "Transactional / marketing email", chosen: "rest", decision: why("no official MCP (community only)"), docsUrl: "https://www.twilio.com/docs/sendgrid", host: "api.sendgrid.com", auth: "bearer", tenantAuthorization: "platform_secret", dataScopes: ["messaging", "contact_pii"], effect: "can_send", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:provider-adapter", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/providers/messaging/index.ts" }, modelReachable: false, manager: "campaign_orchestrator", envKeys: ["SENDGRID_API_KEY"] }),
  op({ provider: "sendgrid", operationClass: "events", label: "Event webhook (delivered / bounce / complaint)", chosen: "webhook", decision: { ...NA, auditOutputSchema: "rest", reason: "provider events are the receipt" }, docsUrl: "https://www.twilio.com/docs/sendgrid/for-developers/tracking-events/event", host: "inbound /api/webhooks/sendgrid-events", auth: "shared_secret", tenantAuthorization: "platform_secret", dataScopes: ["messaging"], effect: "read_only", unitUsd: null, maxSpendUsdPerCall: null, egress: "inbound_verified", deterministicTest: "test:wave158-d", evidence: "official", specRevision: null, wired: { kind: "webhook", module: "app/api/webhooks/sendgrid-events/route.ts" }, modelReachable: false, webhookVerifier: { file: "app/api/webhooks/sendgrid-events/route.ts", symbol: "secretsEqual" }, manager: "campaign_orchestrator", envKeys: [] }),
  op({ provider: "lob", operationClass: "mail_send", label: "Postcards / letters / address verification", chosen: "rest", decision: why("no official MCP (third-party only)"), docsUrl: "https://www.lob.com/pricing/print-mail", host: "api.lob.com", auth: "basic", tenantAuthorization: "platform_secret", dataScopes: ["mail", "contact_pii"], effect: "can_send", unitUsd: 0.905, maxSpendUsdPerCall: 2, egress: "connector_gateway", deterministicTest: "test:provider-adapter", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/direct-mail/orchestrate-send.ts" }, modelReachable: false, manager: "campaign_orchestrator", envKeys: ["LOB_API_KEY"] }),
  op({ provider: "lob", operationClass: "tracking_events", label: "Mail tracking events", chosen: "webhook", decision: { ...NA, auditOutputSchema: "rest", reason: "tracking events are the delivery receipt" }, docsUrl: "https://docs.lob.com/", host: "inbound /api/webhooks/lob-events", auth: "shared_secret", tenantAuthorization: "platform_secret", dataScopes: ["mail"], effect: "read_only", unitUsd: null, maxSpendUsdPerCall: null, egress: "inbound_verified", deterministicTest: "test:wave158-d", evidence: "official", specRevision: null, wired: { kind: "webhook", module: "app/api/webhooks/lob-events/route.ts" }, modelReachable: false, webhookVerifier: { file: "app/api/webhooks/lob-events/route.ts", symbol: "secretsEqual" }, manager: "campaign_orchestrator", envKeys: [] }),
  // ── Stripe ──
  op({ provider: "stripe", operationClass: "payments", label: "Payments / billing", chosen: "rest", decision: why("stripe_api_write reaches any POST / DELETE and two tools move money; tenant money must never hinge on a model's tool choice"), docsUrl: "https://docs.stripe.com/mcp", host: "api.stripe.com", auth: "bearer", tenantAuthorization: "platform_secret", dataScopes: ["payments"], effect: "can_move_money", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:provider-adapter", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/providers/payment/index.ts" }, modelReachable: false, manager: "finance_manager", envKeys: ["STRIPE_SECRET_KEY"] }),
  op({ provider: "stripe", operationClass: "events", label: "Stripe events", chosen: "webhook", decision: { ...NA, auditOutputSchema: "rest", reason: "signed events are the settlement receipt" }, docsUrl: "https://docs.stripe.com/webhooks", host: "inbound /api/webhooks/stripe/vendor", auth: "signature", tenantAuthorization: "platform_secret", dataScopes: ["payments"], effect: "read_only", unitUsd: null, maxSpendUsdPerCall: null, egress: "inbound_verified", deterministicTest: "test:wave158-d", evidence: "official", specRevision: null, wired: { kind: "webhook", module: "app/api/webhooks/stripe/vendor/route.ts" }, modelReachable: false, webhookVerifier: { file: "app/api/webhooks/stripe/vendor/route.ts", symbol: "verifyStripeWebhook" }, manager: "finance_manager", envKeys: [] }),
  op({ provider: "stripe", operationClass: "staff_ops_read", label: "Staff operations lookup (read-only restricted agent key)", chosen: "official_mcp", decision: why("a staff lookup gains MCP's breadth only with a READ-restricted agent key; never wired to a write tool", { breadth: "mcp", latency: "tie" }), docsUrl: "https://docs.stripe.com/mcp", host: "mcp.stripe.com", auth: "oauth", tenantAuthorization: "platform_secret", dataScopes: ["payments"], effect: "read_only", unitUsd: 0, maxSpendUsdPerCall: 0, egress: "none", deterministicTest: "test:wave158-d", evidence: "official", specRevision: MCP_SPEC_LATEST, wired: null, modelReachable: true, mcpTools: ["stripe_api_read"], manager: "finance_manager", envKeys: [] }),
  // ── DocuSign / Zoom ──
  op({ provider: "docusign", operationClass: "envelope_send", label: "Prepare / send envelopes", chosen: "rest", decision: why("the MCP sends real envelopes; audit evidence capture needs deterministic REST and Connect webhooks"), docsUrl: "https://www.docusign.com/blog/developers/docusign-mcp-server-general-availability", host: "docusign.net", auth: "oauth", tenantAuthorization: "tenant_oauth", dataScopes: ["esign", "contact_pii"], effect: "can_send", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:provider-adapter", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/integrations/providers/docusign-provider.ts" }, modelReachable: false, manager: "deal_coordinator", envKeys: [] }),
  op({ provider: "docusign", operationClass: "connect_events", label: "Connect completion / audit events", chosen: "webhook", decision: { ...NA, auditOutputSchema: "rest", reason: "a signed Connect event is the completion receipt" }, docsUrl: "https://www.docusign.com/blog/developers/docusign-mcp-server-general-availability", host: "inbound /api/webhooks/docusign", auth: "signature", tenantAuthorization: "tenant_oauth", dataScopes: ["esign"], effect: "read_only", unitUsd: null, maxSpendUsdPerCall: null, egress: "inbound_verified", deterministicTest: "test:wave158-d", evidence: "official", specRevision: null, wired: { kind: "webhook", module: "app/api/webhooks/docusign/route.ts" }, modelReachable: false, webhookVerifier: { file: "app/api/webhooks/docusign/route.ts", symbol: "verifyDocusignSignature" }, manager: "deal_coordinator", envKeys: [] }),
  op({ provider: "zoom", operationClass: "meetings", label: "Meetings + event webhooks", chosen: "rest", decision: why("manual OAuth app registration fits a governed hub for the assistant later; meetings stay REST + verified webhooks"), docsUrl: "https://developers.zoom.us/docs/mcp/servers/connect-to-zoom-mcp-servers/", host: "api.zoom.us", auth: "oauth", tenantAuthorization: "tenant_oauth", dataScopes: ["meetings"], effect: "can_send", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:provider-adapter", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/connections/zoom.ts" }, modelReachable: false, webhookVerifier: { file: "app/api/webhooks/zoom/route.ts", symbol: "verifyZoomWebhook" }, manager: "deal_coordinator", envKeys: [] }),
  // ── QuickBooks ──
  op({ provider: "quickbooks", operationClass: "accounting", label: "Tenant accounting (QBO)", chosen: "rest", decision: why("the vendor MCP page was not reached (unconfirmed); REST with the tenant's OAuth is wired"), docsUrl: "https://developer.intuit.com/app/developer/qbo/docs/develop", host: "quickbooks.api.intuit.com", auth: "oauth", tenantAuthorization: "tenant_oauth", dataScopes: ["accounting"], effect: "can_move_money", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:provider-adapter", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/providers/accounting/quickbooks.ts" }, modelReachable: false, manager: "finance_manager", envKeys: ["QUICKBOOKS_CLIENT_ID"] }),
  // ── D-ID / ElevenLabs (rendering + voice: REST authoritative) ──
  op({ provider: "d_id", operationClass: "render_clone", label: "Avatar render / voice clone", chosen: "rest", decision: why("REST is authoritative for renders and the spoken-consent audio; the MCP is a docs host"), docsUrl: "https://docs.d-id.com/reference/clonevoice", host: "api.d-id.com", auth: "basic", tenantAuthorization: "platform_secret", dataScopes: ["media_render"], effect: "can_spend", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:wave156-s", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/did/index.ts" }, modelReachable: false, webhookVerifier: { file: "app/api/webhooks/did/route.ts", symbol: "secretMatches" }, manager: "asset_manager", envKeys: ["DID_API_KEY"] }),
  op({ provider: "d_id", operationClass: "docs", label: "D-ID documentation", chosen: "official_mcp", decision: { ...NA, breadth: "mcp", reason: "a docs-host MCP; no customer data" }, docsUrl: "https://docs.d-id.com/docs/mcp", host: "docs.d-id.com", auth: "none", tenantAuthorization: "none", dataScopes: ["documentation"], effect: "docs_only", unitUsd: 0, maxSpendUsdPerCall: 0, egress: "none", deterministicTest: "test:wave158-d", evidence: "official", specRevision: MCP_SPEC_LATEST, wired: null, modelReachable: false, manager: "asset_manager", envKeys: [] }),
  op({ provider: "elevenlabs", operationClass: "tts_clone", label: "TTS / professional voice clone (captcha consent)", chosen: "rest", decision: why("the vendor says apps should use the API and SDKs; the MCP spends workspace credits and the captcha consent must be deterministic and logged"), docsUrl: "https://elevenlabs.io/docs/eleven-api/resources/mcp-server", host: "api.elevenlabs.io", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["media_render"], effect: "can_spend", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:wave156-s", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/voice/elevenlabs-tts.ts" }, modelReachable: false, manager: "asset_manager", envKeys: ["ELEVENLABS_API_KEY"] }),
  // ── Zyte / ZenRows (registry-only MCP: proposed, never activated by code) ──
  op({ provider: "zyte", operationClass: "extraction", label: "Rendered extraction (fallback scraper)", chosen: "rest", decision: why("the MCP is registry-only (vendor page not read); REST is wired"), docsUrl: "https://docs.zyte.com/zyte-api/get-started.html", host: "api.zyte.com", auth: "basic", tenantAuthorization: "platform_secret", dataScopes: ["public_web"], effect: "can_spend", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:scrapers", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/external/zyte-client.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["ZYTE_API_KEY"] }),
  op({ provider: "zyte", operationClass: "mcp_tools", label: "Zyte MCP tools", chosen: "official_mcp", decision: why("listed in the official registry only — PROPOSED; no code path may activate it", { breadth: "mcp" }), docsUrl: "https://registry.modelcontextprotocol.io/", host: "mcp.zyte.com", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["public_web"], effect: "can_spend", unitUsd: null, maxSpendUsdPerCall: null, egress: "none", deterministicTest: "test:wave158-d", evidence: "registry_only", specRevision: null, wired: null, modelReachable: false, manager: "data_steward", envKeys: ["ZYTE_API_KEY"] }),
  op({ provider: "zenrows", operationClass: "scrape", label: "Public-page scraping", chosen: "rest", decision: why("the MCP is registry-only (vendor page not read); REST is wired"), docsUrl: "https://docs.zenrows.com/", host: "api.zenrows.com", auth: "query", tenantAuthorization: "platform_secret", dataScopes: ["public_web"], effect: "can_spend", unitUsd: null, maxSpendUsdPerCall: null, egress: "connector_gateway", deterministicTest: "test:scrapers", evidence: "official", specRevision: null, wired: { kind: "rest", module: "lib/external/zenrows-client.ts" }, modelReachable: false, manager: "data_steward", envKeys: ["ZENROWS_API_KEY"] }),
  op({ provider: "peopledata", operationClass: "community_mcp", label: "Community PDL MCP packages", chosen: "official_mcp", decision: why("community only — NEVER verified, never activated by code"), docsUrl: "https://registry.modelcontextprotocol.io/", host: "(third-party gateways)", auth: "api_key_header", tenantAuthorization: "platform_secret", dataScopes: ["contact_pii"], effect: "can_spend", unitUsd: null, maxSpendUsdPerCall: null, egress: "none", deterministicTest: "test:wave158-d", evidence: "community", specRevision: null, wired: null, modelReachable: false, manager: "data_steward", envKeys: ["PEOPLEDATA_API_KEY"] }),
])

/**
 * RECORDED HUMAN ACTIVATION DECISIONS, keyed by operation id. A reviewed declaration (like PROVIDER_ACTIVATION) — the ONLY way an
 * operation becomes `activated`. Seeded with the connections the owner already put into service before wave 158, each citing
 * where that decision is recorded. NOTHING new is activated by this lane: every MCP connection added here is a dormant contract.
 */
export const PROVIDER_CONNECTION_ACTIVATIONS: Readonly<Record<string, ConnectionActivation>> = Object.freeze({
  "versium:record_append": { decidedBy: "owner", decidedOn: "2026-11-06", basis: "owner stack ruling R9 — PROVIDER_ACTIVATION.versium state active (lib/ai-isa/property-lookup-rail.ts)" },
  "batchdata:property_record": { decidedBy: "owner", decidedOn: "2026-11-06", basis: "PROVIDER_ACTIVATION.batchdata dormant_survivor — unique legs only (D04); field use held by License (wave 158C)" },
  "rentcast:property_avm_reads": { decidedBy: "owner", decidedOn: "2026-11-06", basis: "owner stack ruling R9 — PROVIDER_ACTIVATION.rentcast state active" },
  "rentcast:copilot_adhoc": { decidedBy: "owner", decidedOn: "2026-09-17", basis: "wave 69 owner direction (\"try to use an sdk or mcp if it is provided but keeping pricing in mind\") — manager-registry rentcast_copilot_tools; NOT effective while the adapter is proposed" },
  "peopledata:person_enrich": { decidedBy: "owner", decidedOn: "2026-11-06", basis: "PROVIDER_ACTIVATION.peopledata dormant_survivor (D04)" },
  "exa:pipeline_search": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "connector registry + lib/ai/web-search.ts (wired before wave 158)" },
  "apify:actor_runs": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "connector registry (wired before wave 158)" },
  "twilio:messaging_voice": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "system default SMS / voice provider (lib/kernel/providers.ts)" },
  "twilio:delivery_status": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "status callback route (wired before wave 158)" },
  "sendgrid:email_send": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "system default email provider (lib/kernel/providers.ts)" },
  "sendgrid:events": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "event webhook route (wired before wave 158)" },
  "lob:mail_send": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "direct-mail orchestrator (wired before wave 158)" },
  "lob:tracking_events": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "tracking webhook route (wired before wave 158)" },
  "stripe:payments": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "payment provider (wired before wave 158)" },
  "stripe:events": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "signed vendor webhook (wired before wave 158)" },
  "docusign:envelope_send": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "transaction resolver PROVIDER_CATALOG (tenant OAuth)" },
  "docusign:connect_events": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "Connect webhook route (wired before wave 158)" },
  "zoom:meetings": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "tenant connection (lib/connections/zoom.ts)" },
  "quickbooks:accounting": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "owner \"approve all\" (3), wave 139 — QBO minor version 75" },
  "d_id:render_clone": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "avatar render door (lib/did/index.ts, paid egress)" },
  "elevenlabs:tts_clone": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "TTS door (lib/voice/elevenlabs-tts.ts, paid egress)" },
  "zyte:extraction": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "fallback scraper (wired before wave 158)" },
  "zenrows:scrape": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "scraper (wired before wave 158)" },
  "batchdata:property_alerts": { decidedBy: "owner", decidedOn: "2026-10-08", basis: "smart-search webhook route (wired before wave 158)" },
})

/** PURE — one operation by id (null = not registered; an unregistered tool is never callable, only proposable). */
export function providerOperation(id: string, ops: readonly ProviderOperation[] = PROVIDER_OPERATIONS): ProviderOperation | null {
  return ops.find((o) => o.id === id) ?? null
}

/**
 * PURE — the DERIVED state of an operation, with the reason. Order: a hold suspends; a non-official server is proposed (no
 * activation row can lift it — "a community package can never be activated by code"); an MCP adapter on an earlier protocol
 * revision is proposed until re-checked; a recorded human decision activates; otherwise verified.
 */
export function connectionState(o: ProviderOperation, activations: Readonly<Record<string, ConnectionActivation>> = PROVIDER_CONNECTION_ACTIVATIONS): { state: ConnectionState; reason: string; activation: ConnectionActivation | null } {
  const a = activations[o.id] ?? null
  if (o.hold) return { state: "suspended", reason: `held: ${o.hold}`, activation: a }
  if (o.evidence !== "official") return { state: "proposed", reason: `${o.evidence === "community" ? "a community package" : o.evidence === "registry_only" ? "a registry-only entry (vendor page not read)" : "no server"} — never verified, never activated by code`, activation: null }
  if (o.chosen === "official_mcp" && o.specRevision !== MCP_SPEC_LATEST) return { state: "proposed", reason: `the adapter targets MCP ${o.specRevision ?? "(no revision)"}; the specification is ${MCP_SPEC_LATEST} — proposed until it is re-checked`, activation: null }
  if (a && a.decidedBy && a.decidedOn) return { state: "activated", reason: `activated by the ${a.decidedBy} on ${a.decidedOn}: ${a.basis}`, activation: a }
  return { state: "verified", reason: o.wired ? "official and verified — no recorded activation decision" : "official and verified — a dormant contract (zero calls) until a person records the activation", activation: null }
}

/** PURE — whether a person MAY record an activation for this operation now (the guard holds every declaration to it). */
export function mayActivate(o: ProviderOperation): { ok: boolean; reason: string } {
  const s = connectionState(o, {})
  if (s.state !== "verified") return { ok: false, reason: `state is ${s.state}: ${s.reason}` }
  if ((o.effect === "can_spend" || o.effect === "can_send" || o.effect === "can_move_money") && o.modelReachable && (o.maxSpendUsdPerCall === null || o.unitUsd === null)) return { ok: false, reason: "a model-reachable operation that spends needs a known unit price and a per-call ceiling first" }
  return { ok: true, reason: "official, on the current protocol revision, no hold" }
}

// TOMBSTONE (wave 158 158D second follow-up): `operationForMcpTool` (referenced nowhere) is retired. Survivor: the governed door's
// allowlist check, preflightGovernedProviderCall at lib/ai-isa/property-lookup-rail.ts:3495. That check runs a tool only if it is on
// the operation the CALLER names, and returns a proposal otherwise. The duplicate resolved by provider and took the first row, but
// rows share tools (check_dnc_status is on batchdata:copilot_tools AND batchdata:persona_dnc_tools), so it would have borrowed
// the wrong row's price, ceiling and manager. The surfaces filter discovery against their own row: lib/external/rentcast-ai-tools.ts:93,
// lib/external/batchdata-ai-tools.ts:123.

/** A tool discovered at runtime (listTools) that no registered operation covers — a PROPOSAL, never a callable tool. */
export interface DiscoveredToolProposal { kind: "new_tool"; provider: string; tool: string; state: "proposed"; activatable: boolean; reason: string; nextStep: string }

/**
 * PURE — what dynamic discovery is allowed to do with a tool name: PROPOSE it. An official server's new tool may be activated
 * only by a recorded human decision after it is classified (effect, price, ceiling, scopes); a community / registry-only server's
 * tool can never be. Nothing is added to the registry here — the proposal is returned, never written into a tool map.
 */
export function proposeDiscoveredTool(provider: string, tool: string, servers: Readonly<Record<string, ProviderMcpServer>> = PROVIDER_MCP_SERVERS): DiscoveredToolProposal {
  const s = servers[provider]
  const official = s?.evidence === "official"
  return {
    kind: "new_tool", provider, tool: String(tool).slice(0, 120), state: "proposed", activatable: official,
    reason: official ? `"${tool}" is not on any registered ${provider} operation's allowlist — classified as spending until a person says otherwise` : `${provider}'s MCP server is ${s?.evidence ?? "unknown"} — a tool on it can never be activated by code`,
    nextStep: official ? "a person classifies effect / price / ceiling / scopes, adds it to an operation's mcpTools and records PROVIDER_CONNECTION_ACTIVATIONS" : "none — use the provider's official REST API",
  }
}

/** PURE — the units and the USD a call would spend, from the operation's declared unit arguments only (never a model's claim). */
export function estimateOperationSpend(o: ProviderOperation, args: Readonly<Record<string, unknown>>, unitUsd: number | null = o.unitUsd): { units: number; usd: number | null } {
  let units = 1
  for (const k of o.unitsFrom) {
    const v = args[k]
    const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,9}$/.test(v.trim()) ? Number(v) : NaN
    if (Number.isFinite(n) && n > 0) { units = Math.ceil(n); break }
  }
  return { units, usd: unitUsd === null ? null : Math.round(unitUsd * units * 1e6) / 1e6 }
}

/** PURE — the CONFIG-level alternate a connector declares under this id (never a code-level one). */
export function declaredConnectorAlternate(connector: string, alternateId: string): { spec: ConnectorSpec; alternate: ConnectorAlternate } | null {
  const spec = getConnectorSpec(connector)
  const alternate = spec?.alternates?.find((a) => a.id === alternateId && a.level === "config") ?? null
  return spec && alternate ? { spec, alternate } : null
}

export function getConnectorSpec(name: string): ConnectorSpec | null {
  return (CONNECTOR_REGISTRY as Record<string, ConnectorSpec>)[name] ?? null
}

/** CENSUS NOTE: proof-only by design — scripts/connector-healer-simulator.ts:55-58 pins the
 *  category contract (≥3 ai, ≥1 mls, lob=letters, peopledata=enrichment). No product surface
 *  lists by category (provider-posture groups its OWN rows via resolveCategory).
 *  @proofSeam see CENSUS NOTE above */
export function listConnectorsByCategory(category: ConnectorSpec["category"]): ConnectorSpec[] {
  return Object.values(CONNECTOR_REGISTRY).filter(c => c.category === category)
}
