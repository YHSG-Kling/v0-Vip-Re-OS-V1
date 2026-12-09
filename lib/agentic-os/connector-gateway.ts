// lib/agentic-os/connector-gateway.ts
// THE SINGLE EGRESS PATH. Per the architecture rule, every outbound api / oauth / mcp call
// leaves the app through this one function, and every response comes back IN through
// connector-shape.adaptResponse (so a vendor field rename self-heals + is reported as drift).
// New connectors are a SPEC over this gateway (a base URL, an auth style, a response shape) —
// never a bespoke fetch scattered across feature code (the /ecc:api-connector-builder rule).
//
// The auth-header builder is pure + exported so it is unit-tested without a network.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { adaptResponse, type ConnectorShapeSpec, type ShapeDrift } from "./connector-shape"
import { retryAsync } from "@/lib/errors"
import { declaredConnectorAlternate, getConnectorSpec, type ConnectorAlternate } from "./connector-registry"
import { isIpv4MappedIpv6, isPublicHostName } from "@/lib/net/public-address"

export type GatewayAuth =
  | { style: "bearer"; token: string }                       // Authorization: Bearer <token>
  | { style: "basic"; username: string; password: string }  // Authorization: Basic base64(u:p)
  | { style: "header"; name: string; value: string }         // custom header (e.g. accesskey)
  | { style: "query"; name: string; value: string }          // ?<name>=<value>
  | { style: "none" }

export interface GatewayRequest {
  /** Connector id, for logging/drift attribution. */
  connector: string
  /** Base URL — required UNLESS `url` is set (the override). */
  baseUrl?: string
  /** Path — required UNLESS `url` is set. */
  path?: string
  /** Absolute URL override. When set, baseUrl/path are ignored and this exact URL is used —
   *  for dynamic targets a connector spec can't express: signed asset-download URLs and the
   *  resumable-upload URLs vendors hand back in a response header. Query/auth/headers still apply. */
  url?: string
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  query?: Record<string, string>
  body?: unknown
  /** Extra vendor-required headers (e.g. an API version header). Merged after auth. */
  headers?: Record<string, string>
  /** Optional — defaults to `{style:"none"}` when omitted, so public probes / health checks
   *  don't need to spell out anonymous auth. */
  auth?: GatewayAuth
  /** Optional response shape — when present, the response is adapted + drift is reported. */
  shape?: ConnectorShapeSpec
  /** "json" (default) parses the body as JSON; "text" returns the raw string (HTML scrapers);
   *  "arraybuffer" returns the raw bytes as a Buffer (binary responses, e.g. TTS audio). */
  responseType?: "json" | "text" | "arraybuffer"
  /** How the request body is encoded. "json" (default) → JSON.stringify; "form" →
   *  application/x-www-form-urlencoded (Stripe, Intuit-style APIs); "binary" → the body is sent
   *  as-is (Buffer/Uint8Array) and Content-Type is taken from `headers` (resumable byte uploads).
   *  Body must be a flat string/number map when "form" (nested keys pre-flattened, e.g. "metadata[id]"). */
  /** "multipart" → the body is a FormData and is passed through untouched, with
   *  NO Content-Type set so fetch supplies the multipart boundary itself (a
   *  hand-set multipart Content-Type without the generated boundary is rejected
   *  by every vendor). Declared explicitly rather than smuggled through
   *  "binary": that mode documents Buffer/Uint8Array, and FormData only worked
   *  there because BodyInit happens to accept it. */
  bodyType?: "json" | "form" | "binary" | "multipart"
  timeoutMs?: number
  /** Wave 139 (139B) — TENANT SCOPE. The brokerage this call is made FOR (resolved by the caller
   *  from the session / the tenant-owned row — never from a request body). It lands on the call's
   *  api_response_logs row, so per-tenant usage and provider health are attributable. Omitted =
   *  a platform-scope call (brokerage_id null), exactly as before. */
  brokerageId?: string | null
  /** Wave 139 (139B) — false turns the GET transient retry off (a caller with a hard latency budget,
   *  e.g. a chat turn, takes one attempt). Default: GET retries once, other methods never. */
  retry?: boolean
  /** Wave 139 (139B) — HEALTH STATE at the egress. true = consult the derived provider health
   *  (loadProviderHealth: api_response_logs + the newest platform probe) and, when the provider is
   *  in a `failing` cool-down (routeAround), refuse WITHOUT egress (status null, error
   *  `provider_failing: …`). For a provider with no alternate this is fail-fast instead of every
   *  caller waiting out a dead vendor; a skipped call writes no outcome row, so the cool-down still
   *  expires into `fallback` and the next real call probes it (the half-open design below). */
  skipWhenFailing?: boolean
  /** Wave 159 (lane 159X3, R2D-P2e): the target is a URL a tenant typed (a feed). The host rule (publicFetchUrlRefusal) is applied
   *  at FETCH time to the address, to every address its name resolves to, and to every redirect hop (followed by hand). Always on
   *  for the `rss` connector. */
  publicHostOnly?: boolean
}

/**
 * R2D-P2e (wave 159, lane 159X3) — THE ONE HOST RULE for a URL a tenant supplies. Moved here from app/actions/content-intel/
 * sources.ts (lane 159F5's save-time check, which now calls this) so the SAVE door and the FETCH apply the same rule: a URL naming
 * this machine, a private network, a link-local / cloud-metadata address, a multicast or reserved range, a bare intranet name, or
 * carrying credentials is refused. PURE. Returns the refusal in plain words, or null when the URL names a public host.
 */
export function publicFetchUrlRefusal(raw: string): string | null {
  const refusal = "That feed address points at a private or internal network, so it was not saved. Use the feed's public web address."
  let u: URL
  try { u = new URL(raw) } catch { return "That feed address is not a valid web address, so it was not saved." }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "That feed address must start with http:// or https://, so it was not saved."
  if (u.username || u.password) return "A feed address cannot carry a username or password, so it was not saved."
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  return privateHostRefusal(host) ? refusal : null
}

/** PURE — true when a host name or address literal is not a public internet host (the rule publicFetchUrlRefusal applies).
 *  Wave 159 round Y (integrator): the address and name tests that lived here were a second, weaker copy of THE one public-address
 *  rule — they read IPv4-compatible / NAT64 / Teredo IPv6, documentation and benchmark ranges, and every non-`::`-prefixed
 *  spelling of a mapped loopback as public. Survivor: lib/net/public-address.ts isPublicHostName (:99) → isPublicIpAddress (:50).
 *  Kept here, on top of it: an IPv4-mapped IPv6 literal is refused outright (as before), and a numeric or hex spelling that is
 *  not a canonical IP literal is refused (fail closed). */
function privateHostRefusal(hostIn: string): boolean {
  const host = hostIn.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "")
  if (!isPublicHostName(host) || isIpv4MappedIpv6(host)) return true
  return !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && !host.includes(":") && (/^[\d.]+$/.test(host) || /^0x/i.test(host))
}

/** The FETCH-time check: the host rule on the URL, then on every address its name resolves to (a public name that resolves to a
 *  private address — DNS rebinding — is refused). A name that cannot be resolved refuses (fail closed). */
async function publicFetchRefusal(raw: string): Promise<string | null> {
  const ruled = publicFetchUrlRefusal(raw)
  if (ruled) return ruled
  const host = new URL(raw).hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (/^[\d.]+$/.test(host) || host.includes(":")) return null // an address literal: already judged above
  try {
    const { lookup } = await import("node:dns/promises")
    const addrs: Array<{ address: string }> = await lookup(host, { all: true, verbatim: true })
    if (addrs.length === 0 || addrs.some((a) => privateHostRefusal(a.address))) return "That feed address resolves to a private or internal network, so it was not fetched."
    return null
  } catch {
    return "That feed address could not be resolved, so it was not fetched."
  }
}

/** Fetch with the host rule on EVERY hop: redirects are not followed by fetch (`redirect: "manual"`) but here, each Location
 *  re-judged by publicFetchRefusal before it is requested. At most five hops. */
async function fetchPublicHops(url: string, init: RequestInit): Promise<Response> {
  let current: string = url
  for (let hop = 0; hop <= 5; hop++) {
    const res = await fetch(current, { ...init, redirect: "manual" })
    const loc = res.headers?.get?.("location") ?? null
    if (![301, 302, 303, 307, 308].includes(res.status) || !loc) return res
    const next: string = new URL(loc, current).toString()
    const refused = await publicFetchRefusal(next)
    if (refused) throw new Error(`redirect refused: ${refused}`)
    current = next
  }
  throw new Error("too many redirects — the feed was not fetched")
}

export interface GatewayResponse<T = any> {
  ok: boolean
  status: number | null
  data: T | null
  /** Lowercased response headers — some vendors return the result identifier (SendGrid
   *  x-message-id) or the next-step URL (resumable-upload Location) only in a header. */
  headers: Record<string, string>
  /** Shape drift detected on the response (vendor renamed/dropped fields), when a shape was given. */
  drift: ShapeDrift | null
  error: string | null
  /** Wave 139 (139B) — on a non-2xx JSON answer, the vendor's parsed error body (a client wrapped
   *  onto the gateway keeps reading its own error envelope: Vercel `error.code`, OpenAI Ads
   *  `error.code`, Vibe `error.detail`). Absent on success and on transport failures. */
  errorBody?: unknown
}

/** Pure: build the request URL + headers for an auth style. Exported for tests. */
export function buildAuthedRequest(req: GatewayRequest): { url: string; headers: Record<string, string> } {
  if (!req.url && (!req.baseUrl || req.path === undefined)) {
    throw new Error("GatewayRequest requires either `url` OR both `baseUrl` and `path`")
  }
  const url = req.url
    ? new URL(req.url)
    : new URL((req.path as string).replace(/^\//, ""), (req.baseUrl as string).endsWith("/") ? req.baseUrl as string : `${req.baseUrl}/`)
  for (const [k, v] of Object.entries(req.query ?? {})) url.searchParams.set(k, v)

  const headers: Record<string, string> = { Accept: "application/json", ...(req.headers ?? {}) }
  if (req.body !== undefined && req.bodyType !== "binary" && req.bodyType !== "multipart") {
    headers["Content-Type"] = req.bodyType === "form" ? "application/x-www-form-urlencoded" : "application/json"
  }
  // binary: Content-Type is whatever the caller put in `headers` (e.g. video/*); never overridden.
  // multipart: NO Content-Type at all — fetch generates it with the boundary.

  // auth is optional — when omitted, no auth header is added (callers like public probes /
  // self-healer pings don't need auth). Without this guard the `.style` access throws and the
  // "never throws" contract in callConnector is violated.
  const auth = req.auth ?? { style: "none" as const }
  switch (auth.style) {
    case "bearer":
      headers.Authorization = `Bearer ${auth.token}`
      break
    case "basic":
      headers.Authorization = `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString("base64")}`
      break
    case "header":
      headers[auth.name] = auth.value
      break
    case "query":
      url.searchParams.set(auth.name, auth.value)
      break
    case "none":
      break
  }
  return { url: url.toString(), headers }
}

/**
 * The one outbound call. Real fetch → adapt the response shape → structured result. Never
 * throws: a thrown fetch / timeout returns ok:false with status null. This is the only place
 * feature code should reach an external HTTP vendor.
 *
 * TELEMETRY (burn-down round 6): because this IS the single egress choke, it is
 * also the one honest source of per-call latency/status — every call lands a
 * best-effort api_response_logs row (the System Health SLA panel read that
 * table for months with no writer). Fire-and-forget; telemetry never delays or
 * fails a vendor call.
 *
 * TRANSIENT RETRY (orphan burn-down, lane O — retryAsync WIRED). This gateway
 * already CLASSIFIED a failure as rate_limited (429) / provider_error (5xx) /
 * network_or_timeout for the SLA panel, and then did nothing about any of them:
 * one blip on one vendor call failed the whole feature. `retryAsync`
 * (lib/errors) is the in-process backoff ladder that was written for exactly
 * this and had no caller.
 *
 * SCOPED TO GET, DELIBERATELY. Replaying a POST through this gateway is
 * replaying a Stripe charge, an SMS send, a CRM contact create or a social
 * publish — the gateway cannot know which of its connectors treat a repeated
 * POST as idempotent, and guessing wrong duplicates money or messages. GET is
 * idempotent by definition, so it is the only method retried here. Anything
 * else keeps today's exact behaviour: one attempt, structured result.
 *
 * A retried attempt is a REAL attempt and gets its own api_response_logs row,
 * so the SLA panel still sees the 429 that was recovered from rather than a
 * silently-healed gap.
 */

/** Carries a transient GatewayResponse out through retryAsync's throw protocol. */
class TransientGatewayFailure extends Error {
  constructor(public readonly result: GatewayResponse<any>) {
    super(result.error ?? "transient gateway failure")
    this.name = "TransientGatewayFailure"
  }
}

/** 429, any 5xx, or a null status (thrown fetch / AbortSignal timeout). */
function isTransient(result: GatewayResponse<any>): boolean {
  if (result.ok) return false
  return result.status === null || result.status === 429 || result.status >= 500
}

// ─── APPLIED DECLARED ALTERNATE (wave 137, lane 137C — provider self-healing) ─────────────────────
// When the healer applied a CONFIG-level alternate the connector DECLARES (CONNECTOR_REGISTRY[*].alternates
// — a newer API version query/header or a declared endpoint; the provider adapter declaration in
// lib/kernel/provider-adapters.ts reads the same list), every call to that connector carries it from
// then on. The config comes from the CODE declaration, never from the row. One bounded read per
// connector per minute; an unreadable answer is "none applied" — the request goes out as written.
// The registry is a leaf module: this edge adds nothing to any bundle that already reaches the gateway.

type AlternateReadClient = { from: (table: string) => any }
type AppliedAlternate = { alternate: ConnectorAlternate; currentBaseUrl: string }

/**
 * The alternate currently APPLIED for a connector (newest applied `declared_alternate` row in
 * connector_healing_proposals), resolved back through the registry declaration — an alternate the
 * declaration no longer lists is ignored. Read here at egress and by connector-healer.ts (already
 * applied → never re-applied). Never throws; an unreadable table is "none applied", logged (§3).
 */
export async function loadAppliedAlternate(connector: string, client?: AlternateReadClient): Promise<AppliedAlternate | null> {
  try {
    const svc = client ?? (await import("@/lib/supabase/service")).createServiceClient()
    const { data, error } = await svc.from("connector_healing_proposals")
      .select("proposal_payload, applied_at")
      .eq("connector", connector).eq("proposal_kind", "declared_alternate").eq("status", "applied")
      .order("applied_at", { ascending: false }).limit(1).maybeSingle()
    if (error) { console.error(`[connector-gateway] applied-alternate read refused for ${connector}: ${error.message}`); return null }
    const id = (data?.proposal_payload as { alternate_id?: string } | null)?.alternate_id
    if (!id) return null
    const declared = declaredConnectorAlternate(connector, id)
    return declared ? { alternate: declared.alternate, currentBaseUrl: declared.spec.baseUrl } : null
  } catch {
    return null
  }
}

/** PURE — a gateway request with an applied DECLARED alternate merged in: query + headers override,
 *  the base URL swaps only when the request targets the declared current endpoint.
 *  @proofSeam scripts/provider-adapter-guard.ts builds the egress URL through it; production reader:
 *  withAppliedAlternate below. */
export function applyAlternateToRequest(req: GatewayRequest, alt: ConnectorAlternate, currentBaseUrl: string): GatewayRequest {
  const next: GatewayRequest = { ...req }
  if (alt.query) next.query = { ...(req.query ?? {}), ...alt.query }
  if (alt.headers) next.headers = { ...(req.headers ?? {}), ...alt.headers }
  if (alt.baseUrl && req.baseUrl && currentBaseUrl && req.baseUrl.startsWith(currentBaseUrl)) next.baseUrl = alt.baseUrl + req.baseUrl.slice(currentBaseUrl.length)
  return next
}

const appliedAlternateCache = new Map<string, { value: AppliedAlternate | null; expiresAt: number }>()
async function withAppliedAlternate(req: GatewayRequest): Promise<GatewayRequest> {
  // Only a connector that DECLARES a config alternate can have one applied — no read for any other.
  if (!getConnectorSpec(req.connector)?.alternates?.some((a) => a.level === "config")) return req
  try {
    let hit = appliedAlternateCache.get(req.connector)
    if (!hit || hit.expiresAt <= Date.now()) {
      hit = { value: await loadAppliedAlternate(req.connector), expiresAt: Date.now() + 60_000 }
      appliedAlternateCache.set(req.connector, hit)
    }
    return hit.value ? applyAlternateToRequest(req, hit.value.alternate, hit.value.currentBaseUrl) : req
  } catch {
    return req
  }
}

/** PURE — the refusal a `skipWhenFailing` call gets when its provider is in a failing cool-down
 *  (null = go ahead). Only `routeAround` (the router's own skip signal) refuses: degraded,
 *  rate_limited, fallback and recovered all still egress. (Module-private: scripts/provider-adapter-guard.ts
 *  section N proves both arms BEHAVIOURALLY through callConnector — failing → no egress, healthy → one.) */
function healthGateRefusal(connector: string, health: Pick<ProviderHealth, "state" | "routeAround" | "reason"> | null): string | null {
  if (!health?.routeAround) return null
  return `provider_failing: ${connector} is ${health.state} (${health.reason}) — skipped without egress`
}

export async function callConnector<T = any>(original: GatewayRequest): Promise<GatewayResponse<T>> {
  if (original.skipWhenFailing) {
    const refusal = healthGateRefusal(original.connector, await loadProviderHealth(original.connector).catch(() => null))
    if (refusal) return { ok: false, status: null, data: null, headers: {}, drift: null, error: refusal } as GatewayResponse<T>
  }
  // SIGN ON READ (wave 154, lane 154M): a row stores a private document as a `docref://` reference, never a link. A
  // server-side consumer that hands one to the gateway (the AI offer extractor, the OCR reader, the e-sign adapters) gets
  // it resolved HERE, at use time, to a signed URL that lives DOC_FETCH_TTL_SECONDS (2 min — the fetch happens now). A
  // refused signer is a refusal with its reason; nothing falls back to a public link and the stored token of a legacy
  // signed URL is never needed (lib/storage/signed-doc-url.ts resolveDocumentLink).
  if (original.url && original.url.startsWith("docref://")) {
    const { resolveDocumentLink, DOC_FETCH_TTL_SECONDS } = await import("@/lib/storage/signed-doc-url")
    const { createServiceClient } = await import("@/lib/supabase/service")
    const link = await resolveDocumentLink(createServiceClient() as never, original.url, DOC_FETCH_TTL_SECONDS)
    if (!link.ok) return { ok: false, status: null, data: null, headers: {}, drift: null, error: link.reason } as GatewayResponse<T>
    original = { ...original, url: link.url }
  }
  const req = await withAppliedAlternate(original)
  const attempt = async (): Promise<GatewayResponse<T>> => {
    const startedAt = Date.now()
    const result = await executeConnector<T>(req)
    void logApiResponse(req, result, Date.now() - startedAt)
    return result
  }

  const method = req.method ?? (req.body !== undefined ? "POST" : "GET")
  if (method !== "GET" || req.retry === false) return attempt()

  try {
    // maxRetries 2 = two attempts total, one 400ms retry. Bounded on purpose:
    // the per-attempt timeout defaults to 15s, and a serverless invocation that
    // spends a minute laddering a dead vendor is a worse failure than the one
    // it is trying to hide.
    return await retryAsync(async () => {
      const result = await attempt()
      if (isTransient(result)) throw new TransientGatewayFailure(result)
      return result
    }, { maxRetries: 2, delayMs: 400, backoff: true })
  } catch (err) {
    // Honor this function's "never throws" contract: hand back the LAST real
    // response rather than an invented one, so the caller still sees the
    // vendor's own status and message.
    if (err instanceof TransientGatewayFailure) return err.result as GatewayResponse<T>
    return {
      ok: false, status: null, data: null, headers: {}, drift: null,
      error: err instanceof Error ? err.message : String(err),
    } as GatewayResponse<T>
  }
}

/** PURE — the one api_response_logs row a gateway attempt lands. Wave 139 (139B): the row carries
 *  the call's TENANT (req.brokerageId; null = platform scope) so per-tenant usage and health are
 *  attributable; the endpoint never carries a query string (keys/PII), and a `url` override logs
 *  its HOST only (a signed/presigned URL's token AND its object path stay out of the ledger).
 *  Module-private: scripts/provider-adapter-guard.ts section N proves tenant + redaction on the rows
 *  logApiResponse actually posts (fetch stubbed). */
function apiResponseLogRow(req: GatewayRequest, result: Pick<GatewayResponse<unknown>, "ok" | "status">, elapsedMs: number, now: Date = new Date()) {
  let endpoint = (req.path ?? "").split("?")[0]
  if (!req.path && req.url) { try { endpoint = new URL(req.url).host } catch { endpoint = "" } }
  return {
    brokerage_id: req.brokerageId ?? null,
    service_key: req.connector,
    endpoint: endpoint.slice(0, 300),
    method: req.method ?? (req.body !== undefined ? "POST" : "GET"),
    response_time_ms: elapsedMs,
    status_code: result.status,
    is_error: !result.ok,
    error_type: result.ok ? null : (result.status == null ? "network_or_timeout" : result.status === 429 ? "rate_limited" : result.status >= 500 ? "provider_error" : "request_rejected"),
    recorded_at: now.toISOString(),
  }
}

async function logApiResponse(req: GatewayRequest, result: GatewayResponse<any>, elapsedMs: number): Promise<void> {
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    await sentinelWrite(svc, svc.from("api_response_logs").insert(apiResponseLogRow(req, result, elapsedMs)),
      { table: "api_response_logs", flow: "api_response_logs_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
  } catch { /* telemetry is best-effort by contract */ }
}

async function executeConnector<T = any>(req: GatewayRequest): Promise<GatewayResponse<T>> {
  // buildAuthedRequest can throw on malformed baseUrl/path (new URL) — honor the "never throws"
  // contract by surfacing the failure as a structured ok:false instead.
  let url: string, headers: Record<string, string>
  try {
    ({ url, headers } = buildAuthedRequest(req))
  } catch (err) {
    return {
      ok: false, status: null, data: null, headers: {}, drift: null,
      error: `Request build failed: ${err instanceof Error ? err.message : String(err)}`,
    } as GatewayResponse<T>
  }
  const serializedBody = req.body === undefined
    ? undefined
    : req.bodyType === "form"
      ? (() => {
          // Array values become REPEATED keys (Twilio's array params, e.g.
          // MessageSamples, require MessageSamples=a&MessageSamples=b — the
          // plain URLSearchParams(record) constructor comma-joins them, which
          // vendors reject). Scalars keep the original behavior; null/undefined
          // entries are skipped instead of serializing as "undefined".
          const p = new URLSearchParams()
          for (const [k, v] of Object.entries(req.body as Record<string, unknown>)) {
            if (v === undefined || v === null) continue
            if (Array.isArray(v)) for (const item of v) p.append(k, String(item))
            else p.append(k, String(v))
          }
          return p.toString()
        })()
      : req.bodyType === "binary" || req.bodyType === "multipart"
        ? (req.body as BodyInit)
        : JSON.stringify(req.body)
  // R2D-P2e (159X3): a tenant-typed target (every `rss` call) is judged at FETCH time, not only when it was saved.
  const publicOnly: boolean = req.publicHostOnly === true || req.connector === "rss"
  if (publicOnly) {
    const refused = await publicFetchRefusal(url)
    if (refused) return { ok: false, status: null, data: null, headers: {}, drift: null, error: refused } as GatewayResponse<T>
  }
  try {
    const init: RequestInit = {
      method: req.method ?? (req.body !== undefined ? "POST" : "GET"),
      headers,
      ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      signal: AbortSignal.timeout(req.timeoutMs ?? 15_000),
    }
    const res = publicOnly ? await fetchPublicHops(url, init) : await fetch(url, init)
    const respHeaders: Record<string, string> = {}
    if (res.headers && typeof res.headers.forEach === "function") {
      res.headers.forEach((v, k) => { respHeaders[k.toLowerCase()] = v })
    }
    // Text responses (HTML scrapers) bypass JSON parsing + shape adaptation.
    if (req.responseType === "text") {
      const text = await res.text().catch(() => "")
      if (!res.ok) return { ok: false, status: res.status, data: null, headers: respHeaders, drift: null, error: `HTTP ${res.status}` }
      return { ok: true, status: res.status, data: text as unknown as T, headers: respHeaders, drift: null, error: null }
    }
    // Binary responses (e.g. TTS audio, asset downloads) → raw bytes as a Buffer. On failure the
    // (text) error body is surfaced so callers can map provider error codes.
    if (req.responseType === "arraybuffer") {
      if (!res.ok) {
        const errText = await res.text().catch(() => "")
        return { ok: false, status: res.status, data: null, headers: respHeaders, drift: null, error: errText || `HTTP ${res.status}` }
      }
      const ab = await res.arrayBuffer().catch(() => null)
      return { ok: true, status: res.status, data: (ab ? Buffer.from(ab) : null) as unknown as T, headers: respHeaders, drift: null, error: null }
    }
    const raw = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      // Prefer a structured message; otherwise surface the raw error body (a JSON snippet) so
      // providers with non-standard error envelopes (e.g. QuickBooks `{Fault:{Error:[…]}}`) keep
      // their diagnostic detail instead of collapsing to a bare "HTTP <status>".
      const structured = (raw?.error as any)?.message || (raw?.message as string)
      const snippet = structured || (raw && Object.keys(raw).length ? JSON.stringify(raw) : "")
      const msg = snippet ? `${snippet}` : `HTTP ${res.status}`
      return { ok: false, status: res.status, data: null, headers: respHeaders, drift: null, error: String(msg).slice(0, 300), errorBody: raw }
    }
    let data: any = raw
    let drift: ShapeDrift | null = null
    if (req.shape) {
      const adapted = adaptResponse(raw, req.shape)
      data = adapted.value
      drift = adapted.drift
    }
    return { ok: true, status: res.status, data: data as T, headers: respHeaders, drift, error: null }
  } catch (err) {
    return { ok: false, status: null, data: null, headers: {}, drift: null, error: err instanceof Error ? err.message : String(err) }
  }
}

// ─── PROVIDER HEALTH STATE (wave 98, lane 98C — owner blueprint "provider health / failover state") ──
// DERIVED, never stored: the state is a pure function of the outcomes this gateway already ledgers
// (api_response_logs, written by logApiResponse above — the ONE per-call record of every vendor
// answer). No new vendor call, no new table. Only PROVIDER faults count (network_or_timeout,
// provider_error, rate_limited); a request_rejected 4xx is the caller's request, not the provider's
// health, so it neither counts as a fault nor as a success that clears one.
//   healthy      — no provider fault in the window (or no traffic: no evidence either way, said so).
//   degraded     — some faults, under the failing streak.
//   rate_limited — the newest outcome is a 429 (under the failing streak).
//   failing      — ≥ failingStreak consecutive newest faults, the newest inside the cool-down →
//                  the capability router ROUTES AROUND it to the next provider for the cool-down.
//   fallback     — the streak still stands but the cool-down has elapsed with no newer call: the
//                  router stops skipping and lets the next real call probe the provider (half-open);
//                  a fresh fault puts it back in `failing` with a fresh cool-down.
//   recovered    — the newest call succeeded after a failing streak inside the window.
export type ProviderHealthState = "healthy" | "degraded" | "rate_limited" | "failing" | "fallback" | "recovered"

export const PROVIDER_HEALTH_POLICY = Object.freeze({
  windowMs: 30 * 60_000,
  failingStreak: 3,
  cooldownMs: 10 * 60_000,
  degradedFaultRate: 0.2,
  maxSamples: 50,
})

const PROVIDER_FAULT_TYPES: ReadonlySet<string> = new Set(["network_or_timeout", "provider_error", "rate_limited"])

export interface ProviderOutcome { at: string | Date; ok: boolean; errorType: string | null }

export interface ProviderHealth {
  state: ProviderHealthState
  /** true ONLY in `failing` — the router skips this provider until cooldownUntil. */
  routeAround: boolean
  reason: string
  calls: number
  faults: number
  streak: number
  cooldownUntil: string | null
}

/** PURE — the health state from recent outcomes (any order; sorted newest-first here). */
export function deriveProviderHealth(outcomes: readonly ProviderOutcome[], now: Date = new Date()): ProviderHealth {
  const P = PROVIDER_HEALTH_POLICY
  const t = (o: ProviderOutcome) => new Date(o.at).getTime()
  const isFault = (o: ProviderOutcome) => !o.ok && PROVIDER_FAULT_TYPES.has(o.errorType ?? "")
  // request_rejected (and any non-provider error) is neutral — dropped before the streak is read.
  const counted = outcomes
    .filter((o) => Number.isFinite(t(o)) && now.getTime() - t(o) <= P.windowMs && (o.ok || isFault(o)))
    .sort((a, b) => t(b) - t(a))
    .slice(0, P.maxSamples)
  const faults = counted.filter(isFault).length
  const base = { calls: counted.length, faults, cooldownUntil: null as string | null }
  if (counted.length === 0) {
    return { ...base, state: "healthy", routeAround: false, streak: 0, reason: `no provider outcome in the last ${P.windowMs / 60_000} min — no evidence either way` }
  }
  let streak = 0
  while (streak < counted.length && isFault(counted[streak])) streak++
  if (streak >= P.failingStreak) {
    const until = t(counted[0]) + P.cooldownMs
    if (now.getTime() < until) {
      return { ...base, state: "failing", routeAround: true, streak, cooldownUntil: new Date(until).toISOString(),
        reason: `${streak} consecutive provider faults (newest ${counted[0].errorType}) — routed around until ${new Date(until).toISOString()}` }
    }
    return { ...base, state: "fallback", routeAround: false, streak,
      reason: `${streak} consecutive faults but the ${P.cooldownMs / 60_000} min cool-down has elapsed — the next call probes the provider` }
  }
  if (streak === 0) {
    let run = 0
    for (const o of counted) {
      run = isFault(o) ? run + 1 : 0
      if (run >= P.failingStreak) return { ...base, state: "recovered", routeAround: false, streak, reason: "the newest call succeeded after a failing streak in the window" }
    }
  }
  if (streak > 0 && counted[0].errorType === "rate_limited") {
    return { ...base, state: "rate_limited", routeAround: false, streak, reason: `newest call was rate limited (429), ${streak} in a row` }
  }
  if (faults > 0 && (streak > 0 || faults / counted.length >= P.degradedFaultRate)) {
    return { ...base, state: "degraded", routeAround: false, streak, reason: `${faults}/${counted.length} provider faults in the window` }
  }
  return { ...base, state: "healthy", routeAround: false, streak, reason: `${counted.length} call(s), ${faults} fault(s) in the window` }
}

/** A live-probe verdict (connector-health cron → self_heal_events action provider_probe). */
interface ProbeVerdictRow { status: string; at: string; ref: string | null }

/** The probe statuses that mean the provider is DOWN (auth_failed / shape_drift mean it is UP). */
const PROBE_DOWN: ReadonlySet<string> = new Set(["unreachable"])

/**
 * PURE (wave 138, lane 138A — closes 137C open loop 2: "the router routes around only on derived
 * health in api_response_logs, so the probe writes no row there"). A live probe that found the
 * provider UNREACHABLE inside the cool-down puts it in `failing` with routeAround, so routeCapability
 * SKIPS it and its skipped[] reason cites the probe's evidence row. A derived `failing` is never
 * softened, an older probe is ignored, and an UP verdict (auth_failed / shape_drift) never routes.
 * @proofSeam scripts/provider-adapter-guard.ts drives it into routeCapability; production reader:
 * loadProviderHealth below.
 */
export function foldProbeVerdict(h: ProviderHealth, probe: ProbeVerdictRow | null, now: Date = new Date()): ProviderHealth {
  if (!probe || h.routeAround || !PROBE_DOWN.has(probe.status)) return h
  const at = new Date(probe.at).getTime()
  if (!Number.isFinite(at) || now.getTime() - at > PROVIDER_HEALTH_POLICY.cooldownMs || at > now.getTime()) return h
  const until = new Date(at + PROVIDER_HEALTH_POLICY.cooldownMs).toISOString()
  return { ...h, state: "failing", routeAround: true, cooldownUntil: until,
    reason: `live probe ${probe.status} at ${probe.at} (evidence self_heal_events ${probe.ref ?? "?"}) — routed around until ${until}` }
}

const providerHealthCache = new Map<string, { value: ProviderHealth; expiresAt: number }>()
const PROVIDER_HEALTH_TTL_MS = 30_000

/**
 * I/O — the health of one connector (api_response_logs.service_key) from its recent outcomes.
 * One bounded read, cached 30s in-process. An UNREADABLE ledger is read and logged (§3) and returns
 * `healthy` with that reason: routing every call to the dearer provider because the ledger is down
 * would be a spend change nobody decided. Never throws.
 */
export async function loadProviderHealth(serviceKey: string, now: Date = new Date()): Promise<ProviderHealth> {
  const hit = providerHealthCache.get(serviceKey)
  if (hit && hit.expiresAt > Date.now()) return hit.value
  const unreadable = (why: string): ProviderHealth =>
    ({ state: "healthy", routeAround: false, reason: `health ledger unreadable (${why}) — not routed around`, calls: 0, faults: 0, streak: 0, cooldownUntil: null })
  let value: ProviderHealth
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { data, error } = await createServiceClient()
      .from("api_response_logs")
      .select("recorded_at, is_error, error_type")
      .eq("service_key", serviceKey)
      .gte("recorded_at", new Date(now.getTime() - PROVIDER_HEALTH_POLICY.windowMs).toISOString())
      .order("recorded_at", { ascending: false })
      .limit(PROVIDER_HEALTH_POLICY.maxSamples)
    if (error) {
      console.warn(`[connector-gateway] provider health read refused for ${serviceKey}: ${error.message} — not routed around`)
      value = unreadable(error.message)
    } else {
      value = deriveProviderHealth(((data ?? []) as Array<{ recorded_at: string; is_error: boolean; error_type: string | null }>)
        .map((r) => ({ at: r.recorded_at, ok: r.is_error !== true, errorType: r.error_type })), now)
      // Wave 138 (138A): the newest PLATFORM probe verdict inside the cool-down (connector-health cron).
      // A refused read is logged and leaves the derived health as-is — never a reason to route around.
      const probeRes = await createServiceClient()
        .from("self_heal_events")
        .select("id, created_at, detail")
        .eq("action", "provider_probe")
        .eq("subject", `platform_provider:${serviceKey}`)
        .is("brokerage_id", null)
        .gte("created_at", new Date(now.getTime() - PROVIDER_HEALTH_POLICY.cooldownMs).toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
      if (probeRes.error) console.warn(`[connector-gateway] probe verdict read refused for ${serviceKey}: ${probeRes.error.message} — derived health only`)
      const row = ((probeRes.data ?? []) as Array<{ id: string; created_at: string; detail: { status?: string } | null }>)[0]
      value = foldProbeVerdict(value, row ? { status: String(row.detail?.status ?? ""), at: row.created_at, ref: row.id } : null, now)
    }
  } catch (e) {
    value = unreadable(e instanceof Error ? e.message : String(e))
  }
  providerHealthCache.set(serviceKey, { value, expiresAt: Date.now() + PROVIDER_HEALTH_TTL_MS })
  return value
}
