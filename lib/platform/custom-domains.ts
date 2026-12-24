// lib/platform/custom-domains.ts
// ─────────────────────────────────────────────────────────────────────────────
// WHITE-LABEL CUSTOM DOMAINS — brokerage-tier tenants point www.theirbrokerage.com
// at their /site/[slug] storefront. This module is the server-side half:
//
//   1. PURE validation/normalization — domain syntax only, no scheme/path/port,
//      never *.vercel.app, never the platform's own hosts (env-derived — the
//      product domain is a setting, never hardcoded; see product-brand.ts).
//      Hosts are kept EXACT (lowercased, trailing dot stripped) — apex and www
//      are DISTINCT rows, we never fold one into the other.
//   2. Vercel Domains API client (fetch-based, edge-safe) — add / status /
//      remove against the project. MOCK-SAFE: without VERCEL_TOKEN +
//      VERCEL_PROJECT_ID every call returns { configured: false, instructions }
//      and rows stay 'pending_dns'; the tenant still gets Vercel's STANDARD
//      DNS targets (A 76.76.21.21 for apex, CNAME cname.vercel-dns.com for
//      subdomains) so nothing about the flow lies. When live, any challenge
//      records the API returns (e.g. _vercel TXT for cross-account claims)
//      are surfaced alongside the standard targets.
//
// DB truth lives in tenant_custom_domains (status: pending_dns → verifying →
// active | error | removed); the actions layer (app/actions/custom-domains.ts)
// owns the row lifecycle, this module owns validation + the Vercel wire.

import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { domainToUnicode } from "node:url"
import { DEFAULT_PRODUCT_BRAND } from "@/lib/platform/product-brand"
import { derivedSigningKeys } from "@/lib/security/secret-crypto"
import type { PinnedTransport } from "@/lib/assets/screenshot-capture"

// ── DNS targets (Vercel's standard, documented targets) ──────────────────────

export const VERCEL_APEX_A_TARGET = "76.76.21.21"
export const VERCEL_CNAME_TARGET = "cname.vercel-dns.com"

export interface DnsRecordInstruction {
  type: "A" | "CNAME" | "TXT"
  /** The record NAME as the tenant types it at their DNS provider. */
  name: string
  value: string
  note: string
}

export interface VercelVerificationChallenge {
  type: string
  domain: string
  value: string
  reason?: string
}

// ── PURE: syntax validation + normalization ──────────────────────────────────

export type DomainValidation = { ok: true; domain: string } | { ok: false; error: string }

const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

/**
 * PURE. Normalize (lowercase, trim, strip one trailing dot) and validate a
 * bare hostname. We deliberately do NOT strip "www." — apex and www are
 * distinct hosts and distinct rows; the tenant connects each explicitly.
 */
export function validateCustomDomain(raw: string, reservedHosts: readonly string[] = []): DomainValidation {
  let d = (raw ?? "").trim().toLowerCase()
  if (d.endsWith(".")) d = d.slice(0, -1)
  if (!d) return { ok: false, error: "Enter a domain, e.g. www.yourbrokerage.com" }
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(d) || d.includes("://")) {
    return { ok: false, error: "Enter just the host — no https:// prefix" }
  }
  if (d.includes("/") || d.includes("?") || d.includes("#")) {
    return { ok: false, error: "Enter just the host — no path or query" }
  }
  if (d.includes(":")) return { ok: false, error: "Enter just the host — no port" }
  if (d.includes("@") || /\s/.test(d)) return { ok: false, error: "That doesn't look like a valid domain" }
  if (d.length > 253) return { ok: false, error: "Domain is too long" }

  const labels = d.split(".")
  if (labels.length < 2) return { ok: false, error: "Enter a full domain, e.g. yourbrokerage.com" }
  for (const label of labels) {
    if (!LABEL_RE.test(label)) return { ok: false, error: "That doesn't look like a valid domain" }
  }
  const tld = labels[labels.length - 1]
  if (!/[a-z]/.test(tld)) return { ok: false, error: "That doesn't look like a valid domain" }

  if (d === "vercel.app" || d.endsWith(".vercel.app")) {
    return { ok: false, error: "vercel.app domains can't be connected — use a domain you own" }
  }
  // WAVE 159 (lane Y7A — G159-N16): a public suffix is nobody's website, and a look-alike spelling is somebody else's.
  const refusal = domainHostRefusal(d)
  if (refusal) return { ok: false, error: refusal }
  for (const reserved of reservedHosts) {
    const r = reserved.trim().toLowerCase()
    if (!r) continue
    if (d === r || d.endsWith(`.${r}`)) {
      return { ok: false, error: "That domain belongs to the platform — connect a domain you own" }
    }
  }
  return { ok: true, domain: d }
}

/**
 * The platform's OWN hosts — a tenant may never claim these. Env-derived
 * (NEXT_PUBLIC_APP_URL / Vercel deployment hosts) plus the product brand's
 * marketing origin (product-brand.ts is the product-domain source; its
 * DEFAULT ctaUrl is the only compiled-in candidate and is itself a setting).
 */
export function platformReservedHosts(): string[] {
  const out = new Set<string>(["localhost", "127.0.0.1"])
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null,
    DEFAULT_PRODUCT_BRAND.ctaUrl,
  ]
  for (const c of candidates) {
    if (!c) continue
    try {
      const h = new URL(c).hostname.toLowerCase()
      out.add(h)
      // Reserve the www/apex twin too — both point at the same property.
      out.add(h.startsWith("www.") ? h.slice(4) : `www.${h}`)
    } catch {
      /* unparseable env value — skip */
    }
  }
  return Array.from(out)
}

/** PURE: apex = exactly two labels (foo.com). Multi-label hosts get CNAME advice. */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function isApexDomain(domain: string): boolean {
  return domain.split(".").length === 2
}

/**
 * PURE: the DNS records the tenant must create for this host. These are
 * Vercel's standard targets; when the Vercel API is live it may ADD challenge
 * records (surfaced separately from tenant_custom_domains.verification).
 */
export function dnsInstructionsFor(domain: string): DnsRecordInstruction[] {
  if (isApexDomain(domain)) {
    return [{
      type: "A",
      name: "@",
      value: VERCEL_APEX_A_TARGET,
      note: `Root/apex record for ${domain} (Vercel's standard apex target)`,
    }]
  }
  const [firstLabel] = domain.split(".")
  return [{
    type: "CNAME",
    name: firstLabel,
    value: VERCEL_CNAME_TARGET,
    note: `Subdomain record for ${domain} (Vercel's standard CNAME target)`,
  }]
}

// ── PER-PROVIDER DNS GUIDES (wave 141G) ──────────────────────────────────────
//
// Owner ruling (wave 141): VIPAgents does NOT sell, register or host domains. The
// tenant connects a domain THEY own at THEIR DNS provider (GoDaddy, Cloudflare,
// Namecheap, Squarespace Domains, any other DNS). The VALUES are identical at every
// provider (the standard targets above); what differs is the console path, the
// name convention and the provider-specific trap that makes verification fail.
// Pure: a guide is derived from the host + the provider key, never stored.

export const DNS_PROVIDERS = ["godaddy", "cloudflare", "namecheap", "squarespace", "other"] as const
type DnsProviderKey = (typeof DNS_PROVIDERS)[number]

export interface DnsProviderGuide {
  provider: DnsProviderKey
  label: string
  /** Where in that console the records are entered. */
  consolePath: string
  /** Ordered steps for THIS host at THIS provider. */
  steps: string[]
  /** The records exactly as that console expects them (name convention applied). */
  records: DnsRecordInstruction[]
  /** Provider traps that keep a correct value from verifying. */
  cautions: string[]
}

const DNS_PROVIDER_LABELS: Record<DnsProviderKey, string> = {
  godaddy: "GoDaddy",
  cloudflare: "Cloudflare",
  namecheap: "Namecheap",
  squarespace: "Squarespace Domains",
  other: "Another DNS provider",
}

/**
 * PURE: the console-specific guide for connecting `domain` at `provider`. Values come
 * from dnsInstructionsFor (one source); every guide carries at least one step, the
 * exact record(s), and the provider's known trap. An unknown provider key gets the
 * generic guide — never a refusal, the tenant can always read the raw records.
 */
export function dnsProviderGuide(provider: string | null | undefined, domain: string): DnsProviderGuide {
  const key: DnsProviderKey = (DNS_PROVIDERS as readonly string[]).includes(provider ?? "") ? (provider as DnsProviderKey) : "other"
  const base = dnsInstructionsFor(domain)
  const apex = isApexDomain(domain)
  const rec = base[0]
  const hostLabel = apex ? "@" : rec.name
  const records: DnsRecordInstruction[] = base.map((r) => ({ ...r, name: apex ? "@" : r.name }))
  const typeWord = rec.type === "A" ? "an A record" : "a CNAME record"
  const ttlStep = "Leave TTL at the provider default (or 1 hour) and save."
  const existingStep = `If a record already exists for "${hostLabel}" (a parked page, a forwarding rule or a previous site), edit it to the value below — don't add a second one.`

  switch (key) {
    case "godaddy":
      return {
        provider: key, label: DNS_PROVIDER_LABELS[key],
        consolePath: "GoDaddy → My Products → Domains → (your domain) → DNS → Manage DNS",
        steps: [
          `Open Manage DNS for ${domain.split(".").slice(-2).join(".")} and choose Add New Record.`,
          `Add ${typeWord} with Name "${hostLabel}" and the Value shown below.`,
          existingStep, ttlStep,
        ],
        records,
        cautions: [
          "Turn OFF Domain Forwarding for this host — a forwarding rule overrides the record and verification never completes.",
          "GoDaddy's default \"Parked\" A record for @ must be replaced, not kept alongside the new one.",
        ],
      }
    case "cloudflare":
      return {
        provider: key, label: DNS_PROVIDER_LABELS[key],
        consolePath: "Cloudflare dashboard → (your domain) → DNS → Records",
        steps: [
          "Click Add record.",
          `Choose ${rec.type}, set Name to "${hostLabel}" and Target/Content to the value below.`,
          "Set Proxy status to DNS only (the grey cloud), then Save.",
          existingStep,
        ],
        records,
        cautions: [
          "The record MUST be DNS only (grey cloud). A proxied (orange cloud) record hides the target, so verification and the SSL certificate cannot complete.",
          "If SSL/TLS mode is Full (strict) for other hosts, leave it — this host is served by the platform's own certificate once verified.",
        ],
      }
    case "namecheap":
      return {
        provider: key, label: DNS_PROVIDER_LABELS[key],
        consolePath: "Namecheap → Domain List → Manage → Advanced DNS → Host Records",
        steps: [
          "Confirm Nameservers (Domain tab) is Namecheap BasicDNS or Namecheap Web Hosting DNS — if the domain uses custom nameservers, add the record at THAT DNS host instead.",
          `Add New Record: Type ${rec.type}${rec.type === "A" ? " Record" : " Record"}, Host "${hostLabel}", Value as shown below.`,
          existingStep, ttlStep,
        ],
        records,
        cautions: [
          "Remove any URL Redirect Record for the same host — a redirect record and the new record cannot coexist.",
          "Namecheap's default parking CNAME for www must be replaced when you connect www.",
        ],
      }
    case "squarespace":
      return {
        provider: key, label: DNS_PROVIDER_LABELS[key],
        consolePath: "Squarespace → Domains → (your domain) → DNS → DNS Settings → Custom records",
        steps: [
          "Open Custom records and click Add record.",
          `Set Host to "${hostLabel}", Type to ${rec.type}, and Data to the value below, then Save.`,
          existingStep,
        ],
        records,
        cautions: [
          "If this domain was pointed at a Squarespace website, delete Squarespace's own preset records for the same host (the Squarespace defaults block the new record).",
          "Domain forwarding in Squarespace must be off for this host.",
        ],
      }
    default:
      return {
        provider: "other", label: DNS_PROVIDER_LABELS.other,
        consolePath: "Your DNS provider's DNS / zone / host-records page for the domain",
        steps: [
          `Add ${typeWord} for ${apex ? "the root (shown as @, blank, or the bare domain depending on the provider)" : `the host "${hostLabel}"`} with the value below.`,
          existingStep, ttlStep,
          "If your provider proxies or forwards traffic (a CDN or redirect feature), turn it off for this host.",
        ],
        records,
        cautions: ["Only one record may exist for this host name; replace any parked, forwarding or previous-site record."],
      }
  }
}

// ── DNS PROBE — immediate, fail-closed feedback (wave 141G) ──────────────────
//
// The tenant sets a record and wants to know NOW whether it is visible, not after
// a day. The probe asks public DNS for the host's A / CNAME and compares against
// the standard targets. It is FEEDBACK, never the verdict: only the routing layer's
// verified flag flips a row to active (nextCustomDomainStatus). FAIL CLOSED: a
// resolver that cannot answer (timeout, SERVFAIL, no resolver in this runtime)
// reports checked:false + matches:false with its reason — never "looks fine".

/** File-local by design (the proof types its fixture structurally) — the seam is the `resolver` option. */
interface DnsProbeResolver {
  resolve4(host: string): Promise<string[]>
  resolveCname(host: string): Promise<string[]>
}

export interface DnsProbe {
  /** false = the lookup itself could not run (not "no record") — fail closed. */
  checked: boolean
  /** true only when an observed record carries a standard target. */
  matches: boolean
  observed: { a: string[]; cname: string[] }
  expected: DnsRecordInstruction
  /** Tenant-safe sentence (names the host and the expected value, never a provider or an env key). */
  reason: string
  checkedAt: string
}

/** Error codes that mean "the name has no such record", which is an ANSWER, not a failure. */
const DNS_NO_RECORD_CODES: ReadonlySet<string> = new Set(["ENODATA", "ENOTFOUND", "ENOTIMP"])

async function defaultDnsResolver(): Promise<DnsProbeResolver | null> {
  try {
    const { promises } = await import("node:dns")
    return { resolve4: (h) => promises.resolve4(h), resolveCname: (h) => promises.resolveCname(h) }
  } catch {
    return null // edge / unsupported runtime — the caller fails closed
  }
}

export async function probeDomainDns(
  domain: string,
  opts: { resolver?: DnsProbeResolver; now?: Date } = {},
): Promise<DnsProbe> {
  const expected = dnsInstructionsFor(domain)[0]
  const checkedAt = (opts.now ?? new Date()).toISOString()
  const resolver = opts.resolver ?? (await defaultDnsResolver())
  const empty = { a: [] as string[], cname: [] as string[] }
  if (!resolver) {
    return { checked: false, matches: false, observed: empty, expected, reason: `The DNS check could not run from here — the ${expected.type} record for ${domain} was not verified.`, checkedAt }
  }
  type Look = { ok: true; v: string[] } | { ok: false; code: string }
  const look = async (p: Promise<string[]>): Promise<Look> => {
    try { return { ok: true, v: (await p).map((s) => String(s).toLowerCase().replace(/\.$/, "")) } }
    catch (e) { return { ok: false, code: String((e as { code?: string })?.code ?? "lookup_failed") } }
  }
  const [cname, a] = await Promise.all([look(resolver.resolveCname(domain)), look(resolver.resolve4(domain))])
  const observed = { a: a.ok ? a.v : [], cname: cname.ok ? cname.v : [] }
  const lookupBroken = !a.ok && !cname.ok && !(DNS_NO_RECORD_CODES.has(a.code) && DNS_NO_RECORD_CODES.has(cname.code))
  if (lookupBroken) {
    return { checked: false, matches: false, observed, expected, reason: `DNS for ${domain} could not be read right now — try the check again in a minute. Nothing was changed.`, checkedAt }
  }
  // Either standard target satisfies routing (a CNAME to the platform, or the apex A target).
  const matches = observed.cname.includes(VERCEL_CNAME_TARGET) || observed.a.includes(VERCEL_APEX_A_TARGET)
  if (matches) {
    return { checked: true, matches: true, observed, expected, reason: `The DNS record for ${domain} is visible and points at the platform.`, checkedAt }
  }
  const seen = [...observed.cname.map((v) => `CNAME ${v}`), ...observed.a.map((v) => `A ${v}`)]
  const reason = seen.length === 0
    ? `No DNS record is visible yet for ${domain}. Add the ${expected.type} record (${expected.name} → ${expected.value}) at your provider; changes usually show within minutes, sometimes up to a few hours.`
    : `${domain} currently resolves to ${seen.join(", ")} — it needs ${expected.type} ${expected.name} → ${expected.value}. Replace the existing record at your provider, then check again.`
  return { checked: true, matches: false, observed, expected, reason, checkedAt }
}

// ── THE ROW STATE MACHINE (wave 141G) — one transition table, pure ───────────
//
// tenant_custom_domains.status (live CHECK): pending_dns → verifying → active |
// error | removed. The actions layer used to inline every transition; the table is
// here so the lifecycle is PROVABLE and so nothing but a verified signal can reach
// `active` (fail closed: routing unavailable never promotes).

/** @proofSeam the proof walks the whole status × signal table and holds it to the live CHECK vocabulary */
export const CUSTOM_DOMAIN_STATUSES = ["pending_dns", "verifying", "active", "error", "removed"] as const
export type CustomDomainStatus = (typeof CUSTOM_DOMAIN_STATUSES)[number]

export type CustomDomainSignal =
  | "attach_ok_verified"   // attached to the project and already verified
  | "attach_ok_unverified" // attached; DNS / challenge still outstanding
  | "attach_failed"        // the routing layer refused the attach
  | "check_verified"       // a status check saw the domain verified
  | "check_unverified"     // a status check saw it attached but not verified
  | "check_failed"         // the status check itself was refused
  | "routing_unavailable"  // no routing layer configured — nothing can be verified
  | "remove"               // the tenant detached it
  | "revive"               // the tenant re-added a removed host

export function nextCustomDomainStatus(current: CustomDomainStatus, signal: CustomDomainSignal): CustomDomainStatus {
  if (current === "removed") return signal === "revive" ? "pending_dns" : "removed"
  switch (signal) {
    case "attach_ok_verified":
    case "check_verified":      return "active"
    case "attach_ok_unverified": return "pending_dns"
    case "check_unverified":    return "verifying"
    case "attach_failed":
    case "check_failed":        return "error"
    case "remove":              return "removed"
    case "routing_unavailable": return current // never promotes, never demotes — nothing was learned
    case "revive":              return current // only meaningful from removed
  }
}

/** The statuses a CONNECT may leave a row in — exactly the set reachable from pending_dns by an
 *  attach signal (or no routing): the immediate post-condition the action re-reads for. The proof
 *  DERIVES this from the table above and refuses a drift. */
export const CONNECT_POST_CONDITION_STATUSES: ReadonlySet<CustomDomainStatus> = new Set(["pending_dns", "active", "error"])

// ── TENANT-SAFE MESSAGES (wave 141G) ─────────────────────────────────────────
//
// The routing layer's raw error (code + message) is PLATFORM evidence: it stays in
// tenant_custom_domains.error_detail / verification.error_code for staff and the
// self-heal ledger. The tenant sees a capability sentence — no provider name, no
// API code, no env key, no credential (wave 141 PROVIDER VISIBILITY ruling).

const TENANT_DOMAIN_MESSAGES: Record<string, string> = {
  domain_taken:          "This domain is attached to another account. If you own it, remove it there (or ask whoever set it up to), then check again.",
  domain_already_in_use: "This domain is attached to another account. If you own it, remove it there (or ask whoever set it up to), then check again.",
  conflict:              "This domain is attached to another account. If you own it, remove it there (or ask whoever set it up to), then check again.",
  invalid_domain:        "This domain can't be connected as entered. Check the spelling and that it's a domain you own.",
  bad_request:           "This domain can't be connected as entered. Check the spelling and that it's a domain you own.",
  forbidden:             "This domain can't be connected from this workspace. If you believe you own it, contact support.",
  not_found:             "The domain isn't attached to routing yet — run Check status to attach it again.",
  network_error:         "The routing service couldn't be reached — nothing changed. Try again in a few minutes; the platform team has been notified.",
}
const TENANT_DOMAIN_MESSAGE_PENDING  = "Verification isn't complete yet. Confirm the DNS record below at your provider, then check again."
const TENANT_DOMAIN_MESSAGE_ERROR    = "Verification hit a problem on the routing side — nothing changed. Try Check status again in a few minutes; the platform team has been notified."
const TENANT_DOMAIN_MESSAGE_ACTIVE   = "Live — this domain serves your website."

/**
 * PURE. The one sentence a tenant sees for a row's state. `errorCode` is the routing layer's
 * code (stored, never shown); an unknown code in status 'error' gets the generic error line.
 * Output NEVER contains a provider name, an env key, an HTTP code or a credential.
 */
export function tenantFacingDomainMessage(status: string, errorCode?: string | null): string {
  if (status === "active") return TENANT_DOMAIN_MESSAGE_ACTIVE
  const code = (errorCode ?? "").trim().toLowerCase()
  // Declared further down (beside the routing client) — resolved at call time, never at module load.
  if (code === "routing_unavailable") return ROUTING_UNAVAILABLE_TENANT_NOTE
  if (code && TENANT_DOMAIN_MESSAGES[code]) return TENANT_DOMAIN_MESSAGES[code]
  if (status === "error") return TENANT_DOMAIN_MESSAGE_ERROR
  return TENANT_DOMAIN_MESSAGE_PENDING
}

// ── Vercel Domains API client (mock-safe) ────────────────────────────────────

export interface VercelDomainsConfig {
  configured: boolean
  token?: string
  projectId?: string
  teamId?: string
}

/** No existing Vercel API usage in the repo — canonical names are
 *  VERCEL_TOKEN + VERCEL_PROJECT_ID (+ optional VERCEL_TEAM_ID). */
export function getVercelDomainsConfig(): VercelDomainsConfig {
  const token = process.env.VERCEL_TOKEN?.trim()
  const projectId = process.env.VERCEL_PROJECT_ID?.trim()
  const teamId = process.env.VERCEL_TEAM_ID?.trim()
  if (!token || !projectId) return { configured: false }
  return { configured: true, token, projectId, teamId: teamId || undefined }
}

/**
 * STAFF / SYSTEM note (wave 141G) — names the env keys so an operator can fix the deployment.
 * NEVER shown to a tenant (wave 141 ruling: a tenant sees sanitized capability status only,
 * never internal provider configuration). "Attachment", not "registration": the platform never
 * registers, sells or hosts a domain — it attaches a domain the tenant owns to the routing layer.
 * Module-private since wave 141G: its only reader is this module's `instructions` field (the
 * actions layer forwards ROUTING_UNAVAILABLE_TENANT_NOTE instead); the proof reads it from source.
 */
const VERCEL_NOT_CONFIGURED_NOTE =
  "Automatic domain attachment isn't configured on this deployment (VERCEL_TOKEN / VERCEL_PROJECT_ID are not set). " +
  "The domain stays in Pending DNS: the tenant sets the standard DNS records shown, and a platform operator must also " +
  "attach the domain to the Vercel project before it can go live."

/** TENANT note for the same state — capability status only, no provider, no env key, no credential. */
export const ROUTING_UNAVAILABLE_TENANT_NOTE =
  "Custom-domain routing isn't switched on for this workspace yet. Your website stays live at its platform address; " +
  "the DNS records below are the right ones and will take effect once routing is enabled — nothing to redo."

export type VercelDomainResult =
  | { configured: false; instructions: string }
  | {
      configured: true
      ok: boolean
      /** Vercel considers the domain verified (attached + ownership proven). */
      verified: boolean
      /** Extra challenge records Vercel wants (e.g. _vercel TXT). */
      challenges: VercelVerificationChallenge[]
      /** Vercel error code when !ok (e.g. domain_taken, not_found). */
      errorCode: string | null
      error: string | null
    }

const VERCEL_API = "https://api.vercel.com"

function vercelUrl(cfg: VercelDomainsConfig, path: string): string {
  const qs = cfg.teamId ? `?teamId=${encodeURIComponent(cfg.teamId)}` : ""
  return `${VERCEL_API}${path}${qs}`
}

/** The ONE Vercel control-plane egress — through the connector gateway (wave 139, lane 139B: was a
 *  raw fetch published as "infrastructure, outside the rails"; being infrastructure is no technical
 *  reason to skip the single egress). The gateway adds the timeout, the GET retry, and the outcome
 *  row (Vercel's derived health; platform scope — the Vercel account is the platform's). A transport failure
 *  (no status) still rejects, exactly as the bare fetch did, so callers' `.catch` paths hold. */
async function vercelFetch(
  cfg: VercelDomainsConfig,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; json: any }> {
  const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
  const res = await callConnector({
    connector: "vercel", url: vercelUrl(cfg, path),
    method: (init?.method ?? "GET") as "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    auth: { style: "bearer", token: cfg.token ?? "" }, // callers gate on cfg.configured first
    ...(init?.body !== undefined ? { body: init.body } : {}),
  })
  if (res.status == null) throw new Error(res.error ?? "Vercel API unreachable")
  return { status: res.status, json: (res.ok ? res.data : res.errorBody) ?? {} }
}

function parseChallenges(raw: any): VercelVerificationChallenge[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((c) => c && typeof c === "object")
    .map((c) => ({
      type: String(c.type ?? "TXT"),
      domain: String(c.domain ?? ""),
      value: String(c.value ?? ""),
      reason: c.reason ? String(c.reason) : undefined,
    }))
    .filter((c) => c.domain && c.value)
}

/** POST /v10/projects/{id}/domains — attach the domain to the project. */
export async function addDomainToProject(domain: string): Promise<VercelDomainResult> {
  const cfg = getVercelDomainsConfig()
  if (!cfg.configured) return { configured: false, instructions: VERCEL_NOT_CONFIGURED_NOTE }
  try {
    const { status, json } = await vercelFetch(cfg, `/v10/projects/${cfg.projectId}/domains`, {
      method: "POST",
      body: { name: domain },
    })
    if (status >= 400) {
      const code = json?.error?.code ? String(json.error.code) : `http_${status}`
      // "already added to this project" is success-shaped — fall through to a status read.
      if (code === "domain_already_in_use" || code === "conflict") {
        return getDomainStatus(domain)
      }
      return {
        configured: true, ok: false, verified: false, challenges: [],
        errorCode: code,
        error: json?.error?.message ? String(json.error.message) : `Vercel API error (${status})`,
      }
    }
    return {
      configured: true, ok: true,
      verified: json?.verified === true,
      challenges: parseChallenges(json?.verification),
      errorCode: null, error: null,
    }
  } catch (e) {
    return {
      configured: true, ok: false, verified: false, challenges: [],
      errorCode: "network_error",
      error: e instanceof Error ? e.message : "Could not reach the Vercel API",
    }
  }
}

/**
 * GET /v9/projects/{id}/domains/{domain} — verified flag + open challenges.
 * When challenges are pending we also POST …/verify (best-effort) so a
 * check-now click can complete verification in one round trip.
 */
export async function getDomainStatus(domain: string): Promise<VercelDomainResult> {
  const cfg = getVercelDomainsConfig()
  if (!cfg.configured) return { configured: false, instructions: VERCEL_NOT_CONFIGURED_NOTE }
  try {
    const base = `/v9/projects/${cfg.projectId}/domains/${encodeURIComponent(domain)}`
    let { status, json } = await vercelFetch(cfg, base)
    if (status === 404) {
      return {
        configured: true, ok: false, verified: false, challenges: [],
        errorCode: "not_found",
        error: "Domain is not attached to the Vercel project",
      }
    }
    if (status >= 400) {
      return {
        configured: true, ok: false, verified: false, challenges: [],
        errorCode: json?.error?.code ? String(json.error.code) : `http_${status}`,
        error: json?.error?.message ? String(json.error.message) : `Vercel API error (${status})`,
      }
    }
    let verified = json?.verified === true
    let challenges = parseChallenges(json?.verification)
    if (!verified && challenges.length > 0) {
      // Nudge verification — Vercel re-checks the challenge records on demand.
      const attempt = await vercelFetch(cfg, `${base}/verify`, { method: "POST" }).catch(() => null)
      if (attempt && attempt.status < 400) {
        verified = attempt.json?.verified === true
        challenges = parseChallenges(attempt.json?.verification)
      }
    }
    return { configured: true, ok: true, verified, challenges, errorCode: null, error: null }
  } catch (e) {
    return {
      configured: true, ok: false, verified: false, challenges: [],
      errorCode: "network_error",
      error: e instanceof Error ? e.message : "Could not reach the Vercel API",
    }
  }
}

// ── Rail outcomes → the governed manager bus + the self-heal ledger ──────────
//
// The actions layer (app/actions/custom-domains.ts) owns the row LIFECYCLE, so it
// reports the transitions; this module owns the EMISSION so the custom-domain rail
// has one bus voice. Everything here is best-effort (dynamic imports, swallowed
// failures) — reporting never fails the user action or the Vercel wire.

export type CustomDomainOutcome = "connected" | "verified" | "error"

/**
 * Report a custom-domain transition onto the governed bus (+ ledger the failure)
 * AND the kernel event ledger (wave 141G — lane B's rule: validate → execute →
 * IMMEDIATE post-condition → emit event → owner/service picks up).
 *
 *   connected (post-condition passed on add) → KernelEvent.CUSTOM_DOMAIN_CONNECTED
 *     only — the tenant just clicked and sees the result; a feed line would be noise.
 *   verified (status→active) → 'custom_domain_verified' (feed_only, registered in
 *     SIGNAL_REGISTRY): Data Steward (tenant_custom_domains owner) announces the
 *     completed state change to the Campaign Orchestrator (brand owner)
 *     + KernelEvent.CUSTOM_DOMAIN_VERIFIED (read by the tenant webhook catalogue's
 *     website.domain_verified).
 *   error → 'custom_domain_error' (feed_only alert): the human fixes DNS/ownership
 *     at their DNS provider — nothing in-OS can change third-party DNS. The Vercel
 *     API failure ALSO ledgers self_heal_events (flow 'custom_domain_vercel',
 *     connector domain) so recurring wire failures surface to platform staff
 *     + KernelEvent.CUSTOM_DOMAIN_ERROR.
 *
 * Both signals are idempotent per open (domain row) via the bus dedupe.
 * `announce: false` = ledger only (e.g. a failed detach on remove — the row is
 * already 'removed'; there is no state change worth a feed line).
 */
export async function reportCustomDomainOutcome(params: {
  brokerageId: string
  domainRowId: string
  domain: string
  outcome: CustomDomainOutcome
  /** Which wire call failed/succeeded — for the ledger detail. */
  phase: "add" | "verify" | "remove"
  /** The row status AFTER the post-condition re-read (carried on the kernel event). */
  status?: string | null
  /** The immediate DNS probe verdict, when one ran. */
  dns?: Pick<DnsProbe, "checked" | "matches"> | null
  errorCode?: string | null
  errorDetail?: string | null
  /** users.id of the human who clicked (lifecycle_events.actor_user_id). */
  actorUserId?: string | null
  /** The verified client the command writes through (emitKernelEvent client seam). */
  client?: unknown
  announce?: boolean
}): Promise<void> {
  // THE KERNEL EVENT — an audit row with lineage (auditOnly: the reactor has no rule; the
  // readers are the tenant webhook catalogue and the bus lines below). Raw provider text
  // never rides the event: the code is enough for staff to find the ledger row.
  try {
    const [{ emitKernelEvent }, { KernelEvent }] = await Promise.all([
      import("@/lib/kernel/emit"),
      import("@/lib/kernel/events"),
    ])
    const event = params.outcome === "connected" ? KernelEvent.CUSTOM_DOMAIN_CONNECTED
      : params.outcome === "verified" ? KernelEvent.CUSTOM_DOMAIN_VERIFIED
      : KernelEvent.CUSTOM_DOMAIN_ERROR
    await emitKernelEvent({
      event,
      brokerageId: params.brokerageId,
      entityType: "tenant_custom_domain",
      entityId: params.domainRowId,
      actorUserId: params.actorUserId ?? null,
      source: params.actorUserId ? "ui" : "system",
      metadata: {
        domain: params.domain,
        status: params.status ?? null,
        phase: params.phase,
        outcome: params.outcome,
        error_code: params.errorCode ?? null,
        dns_checked: params.dns?.checked ?? null,
        dns_matches: params.dns?.matches ?? null,
      },
      dedupeKey: `${params.outcome}:${params.phase}:${params.status ?? ""}`,
      dedupeWindowSec: 5,
      auditOnly: true,
      client: params.client,
    })
  } catch { /* the event ledger is additive — the row transition already landed */ }

  if (params.outcome !== "connected" && params.announce !== false) {
    try {
      const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
      await publishManagerSignal({
        brokerageId: params.brokerageId,
        fromManager: "data_steward",
        toManager: "campaign_orchestrator", // m618: survivor of the retired marketing_agent seat
        signalType: params.outcome === "verified" ? "custom_domain_verified" : "custom_domain_error",
        message: params.outcome === "verified"
          ? `Custom domain ${params.domain} is verified and LIVE — the white-label site now serves on it.`
          : `Custom domain ${params.domain} hit a verification error` +
            `${params.errorDetail ? `: ${params.errorDetail.slice(0, 200)}` : ""} — ` +
            `check the DNS records under Settings → Branding, then run Check status again.`,
        entityType: "tenant_custom_domain",
        entityId: params.domainRowId,
        payload: {
          domain: params.domain,
          outcome: params.outcome,
          phase: params.phase,
          error_code: params.errorCode ?? null,
          error_detail: params.errorDetail ? params.errorDetail.slice(0, 300) : null,
        },
      })
    } catch { /* visibility is best-effort — the row transition already landed */ }
  }
  if (params.outcome === "error") {
    try {
      const [{ recordSelfHeal }, { createServiceClient }] = await Promise.all([
        import("@/lib/kernel/self-heal-ledger"),
        import("@/lib/supabase/service"),
      ])
      await recordSelfHeal(createServiceClient(), {
        brokerageId: params.brokerageId,
        domain: "connector",
        subject: `custom_domain_vercel:${params.domain}`,
        action: "verify_custom_domain",
        // Announced errors route the human in via the feed alert; a silent
        // (announce:false) failure is recorded as a plain failure.
        outcome: params.announce !== false ? "escalated" : "failed",
        detail: {
          flow: "custom_domain_vercel",
          domain: params.domain,
          phase: params.phase,
          error_code: params.errorCode ?? null,
          error_detail: params.errorDetail ? params.errorDetail.slice(0, 300) : null,
        },
      })
    } catch { /* the ledger is additive — never fail the action on it */ }
  }
}

/** DELETE /v9/projects/{id}/domains/{domain} — detach (best-effort on remove). */
export async function removeDomainFromProject(
  domain: string,
): Promise<{ configured: boolean; ok: boolean; error: string | null }> {
  const cfg = getVercelDomainsConfig()
  if (!cfg.configured) return { configured: false, ok: true, error: null }
  try {
    const { status, json } = await vercelFetch(
      cfg,
      `/v9/projects/${cfg.projectId}/domains/${encodeURIComponent(domain)}`,
      { method: "DELETE" },
    )
    if (status === 404) return { configured: true, ok: true, error: null } // already gone
    if (status >= 400) {
      return {
        configured: true, ok: false,
        error: json?.error?.message ? String(json.error.message) : `Vercel API error (${status})`,
      }
    }
    return { configured: true, ok: true, error: null }
  } catch (e) {
    return { configured: true, ok: false, error: e instanceof Error ? e.message : "Could not reach the Vercel API" }
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// DOMAIN OWNERSHIP PROOF, AND GRANTS OF A PROVED DOMAIN (wave 159, round Y, lane Y7A — G159-N16 / N19 / N26)
//
// The platform hosts no tenant website and no tenant DNS (owner, wave 141). A tenant embeds the text or live widget on a
// site it runs elsewhere — so before the agent's live voice, face or clone runs on that site, the tenant must PROVE it
// controls the exact host. One registry, not a second one (law 2): the proof lives on the tenant's tenant_custom_domains row
// for that host, under `verification.ownership`; the grants of that host to an agent or a team under `verification.grants`.
// A host connected only for embeds carries `verification.site_routing: false`: it is never attached to the routing project,
// never counted against the storefront cap and never served (only 'active' is served, and an embed-only row never gets there).
//
// HOW A HOST IS PROVED — either, on the EXACT host, never a parent, a sibling or a suffix:
//   · a TXT record at `_embed-verification.<host>` whose value is `embed-verification=<token>`, or
//   · the same line served at `https://<host>/.well-known/embed-verification.txt` (no redirect followed — a redirect is
//     where a host it does not control would answer for it).
// Both lookups go through injectable seams (`resolver`, `fetcher`), so a guard proves the rule with no internet. The record
// and file names are neutral (no product name — host branding stays the tenant's).
//
// WHAT COUNTS AS PROVED (ownershipIsLive — fail closed): state 'proved', a proof time, the PERSON who ran the check
// (users.id — never a scheduler, a model or a seed row), evidence of the same method, not revoked, and not lapsed. A proof
// lapses DOMAIN_PROOF_VALID_MS after it was made: a domain that changed hands stops working instead of working forever.
// Status 'removed' kills it too (the caller reads only non-removed rows).
//
// GRANTS (liveDomainGrant): a brokerage-wide widget is the tenant's own configuration and needs none. An agent's or a team's
// widget needs a live grant of that host to THAT agent (agents.id) or team (teams.id) carrying the scope the use needs —
// 'voice' for the live agent. Grants are appended, never edited; a revocation stamps `revoked_at`/`revoked_by_user_id` and
// keeps the row (history kept). Every grant expires (at most DOMAIN_GRANT_MAX_MS).
// ═════════════════════════════════════════════════════════════════════════════

export const DOMAIN_PROOF_RECORD_LABEL = "_embed-verification"
export const DOMAIN_PROOF_WELL_KNOWN_PATH = "/.well-known/embed-verification.txt"
/** A challenge not proved within a week is dead; the tenant creates a new one. */
export const DOMAIN_PROOF_CHALLENGE_TTL_MS = 7 * 24 * 60 * 60 * 1000
/** A proof is re-checked at least this often or it lapses (a domain can change hands). */
export const DOMAIN_PROOF_VALID_MS = 90 * 24 * 60 * 60 * 1000
/** No grant outlives a year without being granted again. */
export const DOMAIN_GRANT_MAX_MS = 365 * 24 * 60 * 60 * 1000

export const DOMAIN_PROOF_METHODS = ["dns_txt", "well_known"] as const
export type DomainProofMethod = (typeof DOMAIN_PROOF_METHODS)[number]

/** @proofSeam the vocabulary the grant action and the embed session judge against */
export const DOMAIN_GRANT_SCOPES = ["marketing", "website", "voice", "callback", "inbox_routing", "a2p"] as const
export type DomainGrantScope = (typeof DOMAIN_GRANT_SCOPES)[number]
export const DOMAIN_GRANT_SCOPE_LABELS: Record<DomainGrantScope, string> = {
  marketing: "Marketing pages",
  website: "Website chat",
  voice: "Live voice and video",
  callback: "Callback requests",
  inbox_routing: "Inbox routing",
  a2p: "Business texting registration",
}

export interface DomainOwnershipRecord {
  method: DomainProofMethod
  token: string
  issued_at: string
  challenge_expires_at: string
  state: "pending" | "proved" | "revoked"
  proved_at: string | null
  /** users.id of the person who ran the successful check — never a system or model actor. */
  proved_by_user_id: string | null
  evidence: { method: DomainProofMethod; observed_sha256: string; checked_at: string } | null
  lapses_at: string | null
  revoked_at: string | null
  revoked_by_user_id: string | null
}

export interface DomainGrant {
  id: string
  grantee_kind: "agent" | "team"
  /** agents.id for an agent, teams.id for a team. */
  grantee_id: string
  scopes: DomainGrantScope[]
  granted_by_user_id: string
  granted_at: string
  expires_at: string
  revoked_at: string | null
  revoked_by_user_id: string | null
}

// ── PURE: host refusal (public suffix, look-alike spelling) ──────────────────

/**
 * Hosts that are a PUBLIC SUFFIX — a registry or a shared host under which anyone can register a name. Proving one would
 * "prove" every site under it. CURATED, NOT THE FULL PUBLIC SUFFIX LIST (no dependency is added for it): the single-label
 * TLDs are already refused by the two-label minimum, and this list carries the common multi-label registries and the shared
 * hosting suffixes. BLIND SPOT, published: a public suffix not on this list is not refused here — but proof is per EXACT
 * host, so proving such a suffix still grants nothing under it.
 */
const PUBLIC_SUFFIX_HOSTS: ReadonlySet<string> = new Set([
  "co.uk", "org.uk", "me.uk", "ltd.uk", "plc.uk", "net.uk", "ac.uk", "gov.uk", "sch.uk",
  "com.au", "net.au", "org.au", "id.au", "asn.au", "co.nz", "net.nz", "org.nz", "co.za", "org.za",
  "com.br", "com.mx", "com.ar", "com.co", "com.pe", "co.jp", "ne.jp", "or.jp", "co.in", "net.in", "org.in",
  "co.kr", "com.cn", "com.hk", "com.sg", "com.my", "com.ph", "com.tw", "co.il", "com.tr", "com.pl", "co.at",
  "us.com", "uk.com", "eu.com", "gb.net", "us.org",
  "github.io", "gitlab.io", "netlify.app", "netlify.com", "pages.dev", "workers.dev", "herokuapp.com", "vercel.app",
  "azurewebsites.net", "cloudapp.net", "cloudfront.net", "amazonaws.com", "s3.amazonaws.com", "elasticbeanstalk.com",
  "firebaseapp.com", "web.app", "appspot.com", "blogspot.com", "wordpress.com", "wixsite.com", "squarespace.com",
  "weebly.com", "webflow.io", "myshopify.com", "godaddysites.com", "glitch.me", "repl.co", "onrender.com", "fly.dev",
  "surge.sh", "ngrok.io", "ngrok-free.app", "trycloudflare.com", "duckdns.org", "no-ip.org", "ddns.net", "carrd.co",
])

/** Letters of non-Latin alphabets that read as Latin letters (the common homograph set — a curated, published list). */
const LATIN_LOOKALIKES = new Set(Array.from("аеорсухіјѕԁԛԝһӏүвкмнтьαοριυνκτχβεηօսհոզ"))

function letterScript(ch: string): "latin" | "cyrillic" | "greek" | "armenian" | "cherokee" | "other" | null {
  const c = ch.codePointAt(0) ?? 0
  if ((c >= 0x30 && c <= 0x39) || ch === "-") return null
  if ((c >= 0x61 && c <= 0x7a) || (c >= 0xc0 && c <= 0x24f)) return "latin"
  if (c >= 0x400 && c <= 0x52f) return "cyrillic"
  if (c >= 0x370 && c <= 0x3ff) return "greek"
  if (c >= 0x530 && c <= 0x58f) return "armenian"
  if ((c >= 0x13a0 && c <= 0x13ff) || (c >= 0xab70 && c <= 0xabbf)) return "cherokee"
  return "other"
}

/**
 * PURE. Why this exact host may not be connected or proved, or null. (1) It IS a public suffix. (2) A punycode label that
 * does not decode, that is not in its normalized form, that mixes alphabets, or that is spelled entirely in letters which
 * imitate Latin ones (the homograph that reads as a real brokerage's name). Labels are compared EXACTLY — never a suffix
 * test against another tenant's host.
 */
function domainHostRefusal(host: string): string | null {
  const h = String(host ?? "").trim().toLowerCase().replace(/\.$/, "")
  if (PUBLIC_SUFFIX_HOSTS.has(h)) {
    return "That is a shared address that many websites sit under, not a website of your own — enter your site's full address, e.g. www.yourbrokerage.com"
  }
  for (const label of h.split(".")) {
    if (!label.startsWith("xn--")) continue
    const unicode = domainToUnicode(label)
    if (!unicode || unicode === label || unicode.normalize("NFKC") !== unicode) {
      return "That domain uses an encoded spelling that could not be checked — enter the address exactly as your website shows it."
    }
    const scripts = new Set<string>()
    let letters = 0, lookalikes = 0
    for (const ch of Array.from(unicode)) {
      const s = letterScript(ch)
      if (!s) continue
      scripts.add(s)
      letters++
      if (LATIN_LOOKALIKES.has(ch)) lookalikes++
    }
    if (scripts.size > 1) {
      return "That domain mixes letters from different alphabets, a common way to imitate another website's name — it can't be connected."
    }
    if (scripts.has("cherokee") || (letters > 0 && lookalikes === letters && !scripts.has("latin"))) {
      return "That domain is spelled in letters that imitate another website's name — it can't be connected."
    }
  }
  return null
}

/**
 * PURE. The exact host of an embedding page's origin, for an EXACT comparison (no suffix match, ever), or null. HTTPS only:
 * a live agent never runs on a page that could be rewritten in transit. No port, no credentials, no IP literal, no localhost.
 */
export function embedOriginHost(origin: string | null | undefined): string | null {
  if (!origin) return null
  let u: URL
  try { u = new URL(origin) } catch { return null }
  if (u.protocol !== "https:" || u.port || u.username || u.password) return null
  const host = u.hostname.toLowerCase().replace(/\.$/, "")
  if (!host || host === "localhost" || /^[0-9.]+$/.test(host) || host.startsWith("[")) return null
  return host
}

export function domainProofRecordName(host: string): string {
  return `${DOMAIN_PROOF_RECORD_LABEL}.${host}`
}
export function domainProofFileUrl(host: string): string {
  return `https://${host}${DOMAIN_PROOF_WELL_KNOWN_PATH}`
}
export function domainProofExpectedValue(token: string): string {
  return `embed-verification=${token}`
}

/** PURE. A new, unproved challenge. The caller supplies the random token (server-side `randomBytes`). */
export function mintDomainOwnershipChallenge(method: DomainProofMethod, token: string, now: Date): DomainOwnershipRecord {
  return {
    method, token,
    issued_at: now.toISOString(),
    challenge_expires_at: new Date(now.getTime() + DOMAIN_PROOF_CHALLENGE_TTL_MS).toISOString(),
    state: "pending", proved_at: null, proved_by_user_id: null, evidence: null, lapses_at: null,
    revoked_at: null, revoked_by_user_id: null,
  }
}

/** PURE. The record as stored, or null when it is not one (a malformed or hand-typed blob counts as nothing). */
export function readDomainOwnership(raw: unknown): DomainOwnershipRecord | null {
  if (!raw || typeof raw !== "object") return null
  const o = raw as Record<string, unknown>
  if (!DOMAIN_PROOF_METHODS.includes(o.method as DomainProofMethod) || typeof o.token !== "string" || o.token.length < 16) return null
  if (o.state !== "pending" && o.state !== "proved" && o.state !== "revoked") return null
  return o as unknown as DomainOwnershipRecord
}

const PERSON_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** PURE. Is this host's ownership proved NOW — by a person, with evidence, not revoked, not lapsed? Fail closed. */
export function ownershipIsLive(raw: unknown, now: Date): boolean {
  const o = readDomainOwnership(raw)
  if (!o || o.state !== "proved" || o.revoked_at) return false
  if (!o.proved_at || !o.lapses_at || !o.proved_by_user_id || !PERSON_ID_RE.test(o.proved_by_user_id)) return false
  if (!o.evidence || o.evidence.method !== o.method || !/^[0-9a-f]{64}$/.test(String(o.evidence.observed_sha256 ?? ""))) return false
  const lapses = Date.parse(o.lapses_at)
  return Number.isFinite(lapses) && lapses > now.getTime()
}

/** PURE. The stored grants, malformed entries dropped. */
export function readDomainGrants(raw: unknown): DomainGrant[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((g): g is DomainGrant => !!g && typeof g === "object"
    && (g.grantee_kind === "agent" || g.grantee_kind === "team") && typeof g.grantee_id === "string"
    && Array.isArray(g.scopes) && typeof g.granted_by_user_id === "string" && typeof g.expires_at === "string")
}

/** PURE. The live grant of this host to this agent / team carrying this scope, or null (revoked, expired or absent). */
export function liveDomainGrant(
  rawGrants: unknown, grantee: { kind: "agent" | "team"; id: string | null | undefined }, scope: DomainGrantScope, now: Date,
): DomainGrant | null {
  if (!grantee.id) return null
  for (const g of readDomainGrants(rawGrants)) {
    if (g.grantee_kind !== grantee.kind || g.grantee_id !== grantee.id || g.revoked_at) continue
    if (!g.scopes.includes(scope)) continue
    const exp = Date.parse(g.expires_at)
    if (Number.isFinite(exp) && exp > now.getTime()) return g
  }
  return null
}

// ── THE CHECK — injectable seams, fail closed ────────────────────────────────

/** The seam a guard replaces: TXT answers as node:dns returns them (each record a list of chunks). */
export interface DomainProofResolver {
  resolveTxt(host: string): Promise<string[][]>
}
export type DomainProofFetch = (url: string, init: RequestInit) => Promise<Response>

export interface DomainProofResult {
  /** false = the check itself could not run (no resolver, a broken lookup, the site unreachable) — never "proved". */
  checked: boolean
  proved: boolean
  /** Tenant-safe sentence. */
  reason: string
  evidence: { method: DomainProofMethod; observed_sha256: string; checked_at: string } | null
}

async function defaultTxtResolver(): Promise<DomainProofResolver | null> {
  try {
    const { promises } = await import("node:dns")
    return { resolveTxt: (h) => promises.resolveTxt(h) }
  } catch {
    return null
  }
}

const PROOF_FILE_MAX_BYTES = 4096

/**
 * The default well-known fetch: THE platform's public-network fetch (lib/assets/screenshot-capture.ts fetchPinned — law 2, one
 * canonical path, never a second SSRF guard). The host is a name a TENANT typed, so the server must never be steered at a private
 * address: the URL rule runs first, every address the name resolves to must be public, and the connection is made to that ONE
 * pinned address (no second lookup to rebind), with redirects not followed. A refusal is a lookup that could not run (checked:false).
 */
async function defaultPinnedProofFetch(
  lookupHost?: (host: string) => Promise<string[]>,
  transport?: PinnedTransport,
): Promise<DomainProofFetch | null> {
  try {
    const { fetchPinned, createHostPinner } = await import("@/lib/assets/screenshot-capture")
    const lookup = lookupHost ?? (async (h: string) => {
      const { promises } = await import("node:dns")
      return (await promises.lookup(h, { all: true })).map((a) => a.address)
    })
    const pin = createHostPinner(lookup)
    return async (url: string) => {
      const r = await fetchPinned(url, { pin, transport, method: "GET", headers: { accept: "text/plain" }, timeoutMs: 8000 })
      if (!r.ok) throw new Error(r.reason)
      const { status, headers, body } = r.response
      return new Response(status === 200 ? body.subarray(0, PROOF_FILE_MAX_BYTES).toString("utf8") : null, { status, headers })
    }
  } catch {
    return null
  }
}

/**
 * Run the ownership check for THIS host and THIS challenge. Exactly one name is asked: the TXT record under the host itself,
 * or the file on the host itself over HTTPS with redirects refused (through the pinned public-network fetch above). A lookup that
 * cannot run reports checked:false. `fetcher` replaces the whole well-known fetch; `lookupHost` / `transport` replace only the
 * pinned fetch's DNS answers and connection (guards drive the private-address refusal through them).
 */
export async function proveDomainOwnership(
  host: string,
  rawOwnership: unknown,
  opts: {
    resolver?: DomainProofResolver; fetcher?: DomainProofFetch; now?: Date
    lookupHost?: (host: string) => Promise<string[]>; transport?: PinnedTransport
  } = {},
): Promise<DomainProofResult> {
  const now = opts.now ?? new Date()
  const checkedAt = now.toISOString()
  const o = readDomainOwnership(rawOwnership)
  if (!o || o.state === "revoked") {
    return { checked: false, proved: false, reason: "There is no verification code for this website yet — create one first.", evidence: null }
  }
  if (o.state === "pending" && Date.parse(o.challenge_expires_at) <= now.getTime()) {
    return { checked: false, proved: false, reason: "This verification code has expired — create a new one and add it again.", evidence: null }
  }
  const expected = domainProofExpectedValue(o.token)
  const seal = (observed: string) => ({ method: o.method, observed_sha256: createHash("sha256").update(observed, "utf8").digest("hex"), checked_at: checkedAt })

  if (o.method === "dns_txt") {
    const resolver = opts.resolver ?? (await defaultTxtResolver())
    const name = domainProofRecordName(host)
    if (!resolver) return { checked: false, proved: false, reason: `The DNS check could not run from here — ${name} was not checked.`, evidence: null }
    let records: string[][]
    try {
      records = await resolver.resolveTxt(name)
    } catch (e) {
      const code = String((e as { code?: string })?.code ?? "")
      if (DNS_NO_RECORD_CODES.has(code)) {
        return { checked: true, proved: false, reason: `No TXT record is visible yet at ${name}. Add it at your DNS provider, then check again.`, evidence: null }
      }
      return { checked: false, proved: false, reason: `DNS for ${host} could not be read right now — try again in a minute. Nothing was changed.`, evidence: null }
    }
    const values = (records ?? []).map((chunks) => (Array.isArray(chunks) ? chunks.join("") : String(chunks)).trim())
    if (values.includes(expected)) return { checked: true, proved: true, reason: `The TXT record at ${name} matches — ${host} is verified.`, evidence: seal(expected) }
    return { checked: true, proved: false, reason: `A TXT record at ${name} is visible, but it does not carry this website's code. Copy the value shown here exactly.`, evidence: null }
  }

  const fetcher: DomainProofFetch | null = opts.fetcher ?? (await defaultPinnedProofFetch(opts.lookupHost, opts.transport))
  const url = domainProofFileUrl(host)
  if (!fetcher) return { checked: false, proved: false, reason: `The website check could not run from here — ${url} was not checked.`, evidence: null }
  let res: Response
  try {
    res = await fetcher(url, { method: "GET", redirect: "manual", headers: { accept: "text/plain" }, signal: AbortSignal.timeout(8000) })
  } catch {
    return { checked: false, proved: false, reason: `${host} could not be reached over HTTPS right now — try again in a minute. Nothing was changed.`, evidence: null }
  }
  if (res.status >= 300 && res.status < 400) {
    return { checked: true, proved: false, reason: `${url} redirects somewhere else. The file must be served at exactly that address, with no redirect.`, evidence: null }
  }
  if (res.status !== 200) {
    return { checked: true, proved: false, reason: `${url} is not there yet (the site answered ${res.status}). Upload the file, then check again.`, evidence: null }
  }
  const text = (await res.text().catch(() => "")).slice(0, PROOF_FILE_MAX_BYTES)
  const firstLine = text.split(/\r?\n/)[0]?.trim() ?? ""
  if (firstLine === expected) return { checked: true, proved: true, reason: `The file at ${url} matches — ${host} is verified.`, evidence: seal(expected) }
  return { checked: true, proved: false, reason: `The file at ${url} does not carry this website's code. Its first line must be exactly the value shown here.`, evidence: null }
}

/** PURE. The stored record after a check run by the person `userId`: proved (with evidence and a lapse date) or as it was. */
export function settleDomainOwnership(rawOwnership: unknown, result: DomainProofResult, userId: string, now: Date): DomainOwnershipRecord | null {
  const o = readDomainOwnership(rawOwnership)
  if (!o) return null
  if (!result.proved || !result.evidence) return o
  return {
    ...o,
    state: "proved",
    proved_at: now.toISOString(),
    proved_by_user_id: userId,
    evidence: result.evidence,
    lapses_at: new Date(now.getTime() + DOMAIN_PROOF_VALID_MS).toISOString(),
    revoked_at: null,
    revoked_by_user_id: null,
  }
}

/** PURE. A row connected for embeds only — never attached to routing, never served, never counted against the storefront cap. */
export function isEmbedOnlyDomainRow(row: { verification?: unknown } | null | undefined): boolean {
  const v = row?.verification
  return !!v && typeof v === "object" && (v as Record<string, unknown>).site_routing === false
}

// ─── A STATELESS CLAIM ON A HOST ANOTHER WORKSPACE'S ROW ALREADY HOLDS (wave 159 round Y review, A7) ─────────────────────
// tenant_custom_domains.domain is globally unique, so a workspace could never start proving a host that another workspace's
// UNPROVED (or removed) row held: that row blocked the real owner forever (squatting). The claimant has no row to keep its
// challenge on, and writing it onto the holder's row would be a cross-tenant write. So the challenge is DERIVED, not stored:
// the code the claimant must publish is an HMAC over (claimant, host, method, issued-at) under a purpose-bound subkey
// (lib/security/secret-crypto.ts derivedSigningKeys). The handle carries those four facts and a signature; nothing is written
// anywhere until the claimant PROVES control of the host (app/actions/custom-domains.ts), and only then is the holder's row
// taken over — tenant-pinned and counted. No key configured → no claim (fail closed).
// (Written as lib/platform/embed-domain-claim.ts by review lane RA and merged here by the integrator — the one domain
// registry — so the app's first-party module union stays within its budget; behaviour unchanged.)

const CLAIM_LABEL = "embed-domain-claim:v1"
export const EMBED_CLAIM_PREFIX = "claim."

export function isEmbedDomainClaimHandle(id: unknown): id is string {
  return typeof id === "string" && id.startsWith(EMBED_CLAIM_PREFIX)
}

function mac(key: Buffer, purpose: string, payload: string): Buffer {
  return createHmac("sha256", key).update(`${purpose}|${payload}`).digest()
}

/** The claim handle and the challenge it stands for, or null when no signing key is configured. */
export function mintEmbedDomainClaim(input: { brokerageId: string; host: string; method: DomainProofMethod; now: Date }): { handle: string; challenge: DomainOwnershipRecord } | null {
  const [key] = derivedSigningKeys(CLAIM_LABEL)
  if (!key || !input.brokerageId || !input.host || !DOMAIN_PROOF_METHODS.includes(input.method)) return null
  const payload = Buffer.from(JSON.stringify({ b: input.brokerageId, h: input.host, m: input.method, i: input.now.getTime() })).toString("base64url")
  const sig = mac(key, "sig", payload).subarray(0, 18).toString("base64url")
  const token = mac(key, "token", payload).toString("base64url")
  return { handle: `${EMBED_CLAIM_PREFIX}${payload}.${sig}`, challenge: mintDomainOwnershipChallenge(input.method, token, input.now) }
}

/** The claim this handle names, for THIS brokerage, not expired — or null. Constant-time; the previous key still verifies. */
export function readEmbedDomainClaim(handle: unknown, brokerageId: string, now: Date): { host: string; method: DomainProofMethod; challenge: DomainOwnershipRecord } | null {
  if (!isEmbedDomainClaimHandle(handle)) return null
  const body = handle.slice(EMBED_CLAIM_PREFIX.length)
  const dot = body.lastIndexOf(".")
  if (dot <= 0) return null
  const payload = body.slice(0, dot)
  const given = Buffer.from(body.slice(dot + 1), "utf8")
  const keys = derivedSigningKeys(CLAIM_LABEL)
  const key = keys.find((k) => {
    const expected = Buffer.from(mac(k, "sig", payload).subarray(0, 18).toString("base64url"), "utf8")
    return expected.length === given.length && timingSafeEqual(expected, given)
  })
  if (!key) return null
  let c: { b?: unknown; h?: unknown; m?: unknown; i?: unknown }
  try { c = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) } catch { return null }
  if (c.b !== brokerageId || typeof c.h !== "string" || typeof c.i !== "number" || !DOMAIN_PROOF_METHODS.includes(c.m as DomainProofMethod)) return null
  if (c.i + DOMAIN_PROOF_CHALLENGE_TTL_MS <= now.getTime() || c.i > now.getTime() + 60_000) return null
  const token = mac(key, "token", payload).toString("base64url")
  return { host: c.h, method: c.m as DomainProofMethod, challenge: mintDomainOwnershipChallenge(c.m as DomainProofMethod, token, new Date(c.i)) }
}

/** Wave 159 (lane R4): the same state, said BEFORE any domain is entered — ROUTING_UNAVAILABLE_TENANT_NOTE speaks of "the DNS records below",
 *  which do not exist until a domain row does, so a tenant with no domain was pointed at nothing. */
export const ROUTING_UNAVAILABLE_BEFORE_DOMAIN_NOTE =
  "Custom-domain routing isn't switched on for this workspace yet. Enter your domain below and the DNS records to add appear " +
  "here; they take effect once routing is enabled. Your website stays live at its platform address meanwhile."
