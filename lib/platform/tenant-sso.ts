import "server-only"

// lib/platform/tenant-sso.ts
// ─────────────────────────────────────────────────────────────────────────────
// ENTERPRISE SSO (SAML) — brokerage-tier tenants connect their identity
// provider (Okta, Entra ID, Google Workspace SAML…) so their agents sign in
// with the brokerage's own IdP instead of passwords. This module is the
// server-side half:
//
//   1. PURE validation — the identity domain is normalized to its exact ASCII
//      (punycode) FQDN and refused when it is a public email provider, a PUBLIC
//      SUFFIX (co.uk, github.io …) or a HOMOGRAPH (mixed or look-alike script);
//      metadata-URL checks (https only — IdP metadata carries the signing
//      certificate; we never fetch it over plaintext).
//   2. DOMAIN PROOF BY DNS TXT (owner ruling Q3 / addendum DG-03, 2026-12-09) — see the section below.
//   3. Supabase Auth Admin SSO API client (fetch-based) — register / status /
//      domains / remove against {SUPABASE_URL}/auth/v1/admin/sso/providers with the
//      service-role key. HONEST CAPABILITY BOUNDARY: Supabase SAML SSO
//      requires a Pro-plan project WITH the SAML 2.0 add-on enabled. On a
//      project without it the admin endpoints 404/403 — we surface that as
//      status 'error' + SAML_NOT_ENABLED_DETAIL, never a fake 'active'.
//      A row goes 'active' ONLY when the Admin API returns a provider id.
//   4. SESSION ADMISSION — the SSO callback asks admitSsoSession before it trusts an SSO identity's e-mail for anything.
//
// DB truth lives in tenant_sso_connections (one row per brokerage — brokerage_id UNIQUE, email_domain UNIQUE; status:
// pending → active | disabled | error). The domain proof is the row's domain_proof document (owner SQL packet m1404, NOT
// APPLIED): every read and write of it goes through readSsoConnections / writeSsoDomainProof below, which say in words when
// the column is absent — and an absent proof routes NO login (fail closed). The actions layer (app/actions/tenant-sso.ts)
// owns the row lifecycle and the tenant gate; this module owns validation, the proof, the Supabase wire and admission.

import { createHash, randomBytes } from "node:crypto"
import { domainToASCII, domainToUnicode } from "node:url"
import { Resolver } from "node:dns/promises"
import { isIpv4MappedIpv6, isPublicHostName, isPublicIpAddress } from "@/lib/net/public-address"

// ── PURE: email-domain validation ────────────────────────────────────────────

export type SsoDomainValidation = { ok: true; domain: string } | { ok: false; error: string }

const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

// TOMBSTONE (orphan doctrine §1.3) — this name is no longer exported: PUBLIC_EMAIL_DOMAINS.
// Nothing in the product imported it, and no simulator did either; the
// value is live and unchanged, reached through this module's own exported
// functions, which is where callers already get its effect. Same ruling and same
// reasoning as lib/vendors/appraiser-independence.ts (isAppraiserTrade,
// labelNamesAppraisal): an export with no importer is a public surface nobody
// asked for, and the wire to build is not a second copy of the module's door.
/**
 * Public consumer email providers — an SSO connection claims every login on
 * its domain, so a shared public domain can never belong to one brokerage.
 */
const PUBLIC_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com",
  "yahoo.com", "ymail.com",
  "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "mac.com",
  "aol.com",
])

// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
const PUBLIC_DOMAIN_ERROR = (domain: string) =>
  `${domain} is a public email provider — SSO connects your brokerage's OWN identity provider to a domain ` +
  "your company controls (e.g. yourbrokerage.com). Everyone on a public domain would be claimed by your " +
  "connection, so public inbox domains can't be used."

/**
 * PUBLIC SUFFIXES (DG-03: "forbid public-suffix exploits"). A name under which unrelated parties each register their own
 * domain can never be one tenant's identity domain. Every single-label name is one (com, uk, io …); so is every US state
 * suffix (fl.us); the rest is a curated subset of the Public Suffix List — the ICANN second levels in common use and the
 * shared-hosting suffixes where anyone gets a subdomain. BLIND SPOT, stated: this is not the full list (the `psl` package
 * is only a transitive dependency here, so the product does not import it); the DNS TXT proof below is the boundary that
 * holds regardless — nobody can publish a challenge at `_vipagents-sso.co.uk`.
 */
const PUBLIC_SUFFIXES: ReadonlySet<string> = new Set([
  // ICANN second levels
  "co.uk", "org.uk", "me.uk", "ltd.uk", "plc.uk", "net.uk", "ac.uk", "gov.uk", "sch.uk", "nhs.uk", "police.uk",
  "com.au", "net.au", "org.au", "edu.au", "gov.au", "asn.au", "id.au",
  "co.nz", "net.nz", "org.nz", "govt.nz", "ac.nz", "school.nz",
  "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp", "gr.jp", "ad.jp", "ed.jp", "lg.jp",
  "com.br", "net.br", "org.br", "gov.br", "edu.br",
  "com.mx", "org.mx", "gob.mx", "net.mx", "edu.mx",
  "co.za", "org.za", "gov.za", "net.za", "ac.za",
  "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn",
  "com.tw", "org.tw", "net.tw", "gov.tw", "edu.tw",
  "com.hk", "org.hk", "net.hk", "gov.hk", "edu.hk",
  "com.sg", "org.sg", "net.sg", "gov.sg", "edu.sg",
  "co.in", "net.in", "org.in", "gov.in", "ac.in", "firm.in", "gen.in", "ind.in",
  "co.kr", "or.kr", "go.kr", "ne.kr", "ac.kr",
  "com.ar", "com.co", "com.pe", "com.ve", "com.uy", "com.ec", "com.bo", "com.py",
  "com.tr", "gov.tr", "org.tr", "net.tr",
  "co.il", "org.il", "net.il", "gov.il", "ac.il",
  "com.my", "com.ph", "com.vn", "co.th", "or.th", "in.th", "com.pk", "com.ng", "co.ke", "com.eg", "com.sa",
  "co.id", "or.id", "ac.id", "web.id", "com.ua", "com.ru", "com.pl", "com.es", "com.pt", "com.gr", "co.at", "or.at",
  "qc.ca", "on.ca", "bc.ca", "ab.ca", "mb.ca", "ns.ca", "nb.ca", "nl.ca", "pe.ca", "sk.ca", "yk.ca", "nt.ca", "nu.ca",
  // Shared hosting / developer platforms (PSL private section)
  "github.io", "githubusercontent.com", "gitlab.io", "bitbucket.io", "vercel.app", "now.sh", "netlify.app",
  "herokuapp.com", "blogspot.com", "appspot.com", "web.app", "firebaseapp.com", "pages.dev", "workers.dev",
  "azurewebsites.net", "cloudapp.net", "azurestaticapps.net", "cloudfront.net", "elasticbeanstalk.com",
  "s3.amazonaws.com", "myshopify.com", "onrender.com", "fly.dev", "glitch.me", "ngrok.io", "ngrok-free.app",
  "duckdns.org", "ddns.net", "dyndns.org", "readthedocs.io", "surge.sh", "supabase.co", "repl.co",
])

/** PURE. True when the ASCII FQDN is itself a public suffix (never a tenant's). */
function isPublicSuffix(ascii: string): boolean {
  if (!ascii.includes(".")) return true
  if (/^[a-z]{2}\.us$/.test(ascii) || /^k12\.[a-z]{2}\.us$/.test(ascii)) return true
  return PUBLIC_SUFFIXES.has(ascii)
}

/** Characters of another script that draw as a Latin letter (Cyrillic, Greek, IPA) → that letter. A label made of only
 *  these and ASCII is a WHOLE-SCRIPT HOMOGRAPH of an ASCII name (DG-03 "forbid homograph exploits"). */
const LATIN_LOOKALIKE: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x",
  "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ӏ": "l", "һ": "h", "ԛ": "q",
  "ԝ": "w", "ү": "y", "ԍ": "g", "ɡ": "g", "ɑ": "a", "ı": "i", "ɩ": "i",
  "ο": "o", "α": "a", "ν": "v", "ρ": "p", "κ": "k", "ι": "i", "υ": "u", "τ": "t",
}
const CONFUSABLE_SCRIPTS: Array<[string, RegExp]> = [
  ["Latin", /\p{Script=Latin}/u], ["Cyrillic", /\p{Script=Cyrillic}/u], ["Greek", /\p{Script=Greek}/u],
  ["Armenian", /\p{Script=Armenian}/u], ["Cherokee", /\p{Script=Cherokee}/u],
]

/** PURE. A homograph refusal sentence for an ASCII (punycode) FQDN, or null when every label reads as itself. */
function homographRefusal(ascii: string): string | null {
  const unicode = domainToUnicode(ascii)
  if (!unicode) return "That domain could not be read as a domain name."
  for (const label of unicode.split(".")) {
    if (/^[\x00-\x7f]*$/.test(label)) continue
    const scripts = new Set<string>()
    for (const ch of label) {
      if (/[a-z0-9-]/.test(ch)) { scripts.add("Latin"); continue }
      const hit = CONFUSABLE_SCRIPTS.find(([, re]) => re.test(ch))
      if (hit) scripts.add(hit[0])
    }
    if (scripts.size > 1) {
      return `"${unicode}" mixes letters from different alphabets (${[...scripts].join(" and ")}), so it can be made to look ` +
        "like another company's domain. Single sign-on refuses look-alike domains."
    }
    const chars = [...label]
    if (chars.some((c) => LATIN_LOOKALIKE[c]) && chars.every((c) => /[a-z0-9-]/.test(c) || LATIN_LOOKALIKE[c])) {
      const skeleton = chars.map((c) => LATIN_LOOKALIKE[c] ?? c).join("")
      return `"${unicode}" is written in letters that look like "${skeleton}" but are not, so it can impersonate that ` +
        "domain. Single sign-on refuses look-alike domains."
    }
  }
  return null
}

/**
 * PURE. Normalize to the EXACT FQDN (trim, lowercase, strip a leading "@" and one trailing dot, IDNA → ASCII punycode)
 * and validate it as an SSO identity domain: syntax, no invisible characters, no public email provider, no public
 * suffix, no homograph. The returned `domain` is the only spelling the rest of the module compares — byte for byte,
 * never by suffix.
 */
export function validateSsoEmailDomain(raw: string): SsoDomainValidation {
  let d = (raw ?? "").trim()
  if (d.startsWith("@")) d = d.slice(1)
  if (d.endsWith(".")) d = d.slice(0, -1)
  if (!d) return { ok: false, error: "Enter your email domain, e.g. yourbrokerage.com" }
  if (d.includes("://") || d.includes("/") || d.includes("?") || d.includes("#")) {
    return { ok: false, error: "Enter just the domain — no https:// prefix or path" }
  }
  if (d.includes("@")) return { ok: false, error: "Enter just the domain part — the text after the @ in your email" }
  if (d.includes(":") || /\s/.test(d)) return { ok: false, error: "That doesn't look like a valid email domain" }
  if (/\p{Cf}/u.test(d)) return { ok: false, error: "That domain contains invisible characters — type it again by hand" }
  const ascii = domainToASCII(d.toLowerCase())
  if (!ascii) return { ok: false, error: "That doesn't look like a valid email domain" }
  if (ascii.length > 253) return { ok: false, error: "Domain is too long" }

  const labels = ascii.split(".")
  if (labels.length < 2) return { ok: false, error: "Enter a full domain, e.g. yourbrokerage.com" }
  for (const label of labels) {
    if (!LABEL_RE.test(label)) return { ok: false, error: "That doesn't look like a valid email domain" }
  }
  if (!/[a-z]/.test(labels[labels.length - 1])) {
    return { ok: false, error: "That doesn't look like a valid email domain" }
  }
  if (PUBLIC_EMAIL_DOMAINS.has(ascii)) return { ok: false, error: PUBLIC_DOMAIN_ERROR(ascii) }
  if (isPublicSuffix(ascii)) {
    return {
      ok: false,
      error: `${ascii} is a public suffix — many unrelated organizations register names under it, so it can never be one ` +
        "workspace's sign-in domain. Enter your organization's own domain (e.g. yourbrokerage.co.uk).",
    }
  }
  const homograph = homographRefusal(ascii)
  if (homograph) return { ok: false, error: homograph }
  return { ok: true, domain: ascii }
}

// ── PURE: metadata-URL validation ────────────────────────────────────────────

export type MetadataUrlValidation = { ok: true; url: string } | { ok: false; error: string }

/**
 * PURE. The IdP's SAML metadata URL — https only (it carries the IdP signing
 * certificate; Supabase fetches it server-side, plaintext is never OK).
 */
export function validateMetadataUrl(raw: string): MetadataUrlValidation {
  const trimmed = (raw ?? "").trim()
  if (!trimmed) return { ok: false, error: "Enter your identity provider's SAML metadata URL" }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, error: "That doesn't look like a valid URL" }
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Metadata URL must be https:// — SAML metadata carries your IdP's signing certificate" }
  }
  if (!parsed.hostname || !parsed.hostname.includes(".")) {
    return { ok: false, error: "That doesn't look like a valid metadata URL" }
  }
  return { ok: true, url: parsed.toString() }
}

// ── PURE: extract a login email's domain (for the public availability check) ─

/** The EXACT normalized domain of an e-mail address (IDNA → ASCII, lowercase, no trailing dot), or null. */
export function emailDomainOf(email: string): string | null {
  const e = (email ?? "").trim()
  const at = e.lastIndexOf("@")
  if (at <= 0) return null
  let domain = e.slice(at + 1)
  if (domain.endsWith(".")) domain = domain.slice(0, -1)
  if (!domain || /\p{Cf}|\s/u.test(domain)) return null
  const ascii = domainToASCII(domain.toLowerCase())
  return ascii && ascii.includes(".") ? ascii : null
}

// ── SP endpoints — composed from the project env, shown in setup steps ───────

function supabaseUrlBase(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  if (!url) return null
  return url.replace(/\/+$/, "")
}

/** The Assertion Consumer Service URL the tenant pastes into their IdP. */
export function samlAcsUrl(): string | null {
  const base = supabaseUrlBase()
  return base ? `${base}/auth/v1/sso/saml/acs` : null
}

/** The SP Entity ID (also the SP metadata URL) the tenant pastes into their IdP. */
export function samlEntityId(): string | null {
  const base = supabaseUrlBase()
  return base ? `${base}/auth/v1/sso/saml/metadata` : null
}

// ── Supabase Auth Admin SSO API client (mock-safe) ───────────────────────────

export type SsoAdminConfig =
  | { configured: false }
  | { configured: true; url: string; serviceKey: string }

export function getSsoAdminConfig(): SsoAdminConfig {
  const url = supabaseUrlBase()
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !serviceKey) return { configured: false }
  return { configured: true, url, serviceKey }
}

export const SSO_NOT_CONFIGURED_NOTE =
  "Single sign-on can't be connected on this deployment yet: the platform operator has not finished setting up " +
  "identity-provider registration. The connection stays pending until they do, and password and magic-link sign-in keep working."

/** The honest boundary: SAML lives behind Supabase's Pro plan + SAML add-on. */
export const SAML_NOT_ENABLED_DETAIL =
  "SAML is not enabled on this Supabase project (Pro plan + SAML add-on required)"

export type SsoAdminResult =
  | { configured: false; instructions: string }
  | {
      configured: true
      ok: true
      providerId: string
      /** The IdP's SAML entity ID as the identity backend parsed it from the metadata — the ISSUER every assertion must
       *  carry (DG-03 issuer check). Null when the backend did not return it; such a registration is never activated. */
      idpEntityId?: string | null
      /** The metadata URL the backend holds for the provider (a status read), so a provider is adopted only for the same IdP. */
      metadataUrl?: string | null
    }
  | {
      configured: true
      ok: false
      /** The admin SSO endpoints 404/403 on plans without the SAML add-on. */
      samlNotEnabled: boolean
      errorCode: string | null
      error: string
    }

async function adminFetch(
  cfg: { url: string; serviceKey: string },
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${cfg.url}/auth/v1/admin/sso/providers${path}`, {
    method: init?.method ?? "GET",
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  })
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
}

function adminErrorMessage(json: any, status: number): string {
  const msg = json?.msg ?? json?.message ?? json?.error_description ?? json?.error
  return msg ? String(msg) : `Supabase Auth Admin API error (${status})`
}

/**
 * POST /auth/v1/admin/sso/providers — register a SAML provider for the PROVEN domains (the email domain, plus any
 * subdomain a proven parent explicitly approved). Returns the provider id ONLY when Supabase actually created it — the
 * row goes 'active' on that id and never otherwise — and the IdP entity ID Supabase read from the metadata.
 */
export async function registerSsoProvider(params: {
  metadataUrl: string
  emailDomain: string
  /** Every proven domain to route to this provider; defaults to [emailDomain]. */
  domains?: string[]
}): Promise<SsoAdminResult> {
  const cfg = getSsoAdminConfig()
  if (!cfg.configured) return { configured: false, instructions: SSO_NOT_CONFIGURED_NOTE }
  try {
    const { status, json } = await adminFetch(cfg, "", {
      method: "POST",
      body: {
        type: "saml",
        metadata_url: params.metadataUrl,
        domains: params.domains && params.domains.length > 0 ? params.domains : [params.emailDomain],
      },
    })
    // Plans without the SAML add-on 404 (endpoint hidden) or 403 the admin
    // SSO surface — the ONE honest reading is "SAML isn't enabled here".
    if (status === 404 || status === 403) {
      return { configured: true, ok: false, samlNotEnabled: true, errorCode: `http_${status}`, error: SAML_NOT_ENABLED_DETAIL }
    }
    if (status >= 400) {
      return {
        configured: true, ok: false, samlNotEnabled: false,
        errorCode: `http_${status}`,
        error: adminErrorMessage(json, status),
      }
    }
    const providerId = json?.id ? String(json.id) : null
    if (!providerId) {
      return {
        configured: true, ok: false, samlNotEnabled: false,
        errorCode: "no_provider_id",
        error: "Supabase accepted the request but returned no provider id — the connection was not activated.",
      }
    }
    const entity = json?.saml?.entity_id
    return { configured: true, ok: true, providerId, idpEntityId: typeof entity === "string" && entity.trim() ? entity.trim() : null }
  } catch (e) {
    return {
      configured: true, ok: false, samlNotEnabled: false,
      errorCode: "network_error",
      error: e instanceof Error ? e.message : "Could not reach the Supabase Auth Admin API",
    }
  }
}

/** GET /auth/v1/admin/sso/providers/{id} — does the provider still exist? */
export async function getProviderStatus(providerId: string): Promise<SsoAdminResult> {
  const cfg = getSsoAdminConfig()
  if (!cfg.configured) return { configured: false, instructions: SSO_NOT_CONFIGURED_NOTE }
  try {
    const { status, json } = await adminFetch(cfg, `/${encodeURIComponent(providerId)}`)
    if (status === 404 || status === 403) {
      // Could be a deleted provider OR the add-on turned off — either way the
      // provider is not answering; the caller records error, not active.
      return { configured: true, ok: false, samlNotEnabled: true, errorCode: `http_${status}`, error: SAML_NOT_ENABLED_DETAIL }
    }
    if (status >= 400) {
      return {
        configured: true, ok: false, samlNotEnabled: false,
        errorCode: `http_${status}`,
        error: adminErrorMessage(json, status),
      }
    }
    const id = json?.id ? String(json.id) : null
    if (!id) {
      return {
        configured: true, ok: false, samlNotEnabled: false,
        errorCode: "no_provider_id",
        error: "Provider not found on the Supabase project",
      }
    }
    const entity = json?.saml?.entity_id
    const metadata = json?.saml?.metadata_url
    return {
      configured: true, ok: true, providerId: id,
      idpEntityId: typeof entity === "string" && entity.trim() ? entity.trim() : null,
      metadataUrl: typeof metadata === "string" && metadata.trim() ? metadata.trim() : null,
    }
  } catch (e) {
    return {
      configured: true, ok: false, samlNotEnabled: false,
      errorCode: "network_error",
      error: e instanceof Error ? e.message : "Could not reach the Supabase Auth Admin API",
    }
  }
}

/**
 * PUT /auth/v1/admin/sso/providers/{id} — replace the provider's routed domains with the PROVEN list (a subdomain a
 * proven parent just approved, by name). Nothing else about the provider changes.
 */
export async function updateSsoProviderDomains(
  providerId: string,
  domains: string[],
): Promise<{ configured: boolean; ok: boolean; error: string | null }> {
  const cfg = getSsoAdminConfig()
  if (!cfg.configured) return { configured: false, ok: false, error: SSO_NOT_CONFIGURED_NOTE }
  try {
    const { status, json } = await adminFetch(cfg, `/${encodeURIComponent(providerId)}`, { method: "PUT", body: { domains } })
    if (status >= 400) return { configured: true, ok: false, error: adminErrorMessage(json, status) }
    return { configured: true, ok: true, error: null }
  } catch (e) {
    return { configured: true, ok: false, error: e instanceof Error ? e.message : "Could not reach the Supabase Auth Admin API" }
  }
}

/** DELETE /auth/v1/admin/sso/providers/{id} — best-effort on disable. */
export async function removeSsoProvider(
  providerId: string,
): Promise<{ configured: boolean; ok: boolean; error: string | null }> {
  const cfg = getSsoAdminConfig()
  if (!cfg.configured) return { configured: false, ok: true, error: null }
  try {
    const { status, json } = await adminFetch(cfg, `/${encodeURIComponent(providerId)}`, { method: "DELETE" })
    if (status === 404) return { configured: true, ok: true, error: null } // already gone
    if (status >= 400) {
      return { configured: true, ok: false, error: adminErrorMessage(json, status) }
    }
    return { configured: true, ok: true, error: null }
  } catch (e) {
    return {
      configured: true, ok: false,
      error: e instanceof Error ? e.message : "Could not reach the Supabase Auth Admin API",
    }
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// DOMAIN PROOF BY DNS TXT — owner ruling Q3 / addendum DG-03 (2026-12-09)
// ═════════════════════════════════════════════════════════════════════════════
//
// The platform hosts no tenant domain. A tenant proves it controls its own e-mail domain by publishing a random,
// per-tenant, one-time TXT value under the reserved label `_vipagents-sso` ON THAT EXACT NAME; nothing points the domain
// at us. The proof:
//   · is read from the zone's AUTHORITATIVE name servers (productionSsoDnsResolver — the only resolver the actions and
//     the callback can reach), never from a cache, and every check is stored as evidence (NS set, server, match, token hash);
//   · has a challenge TTL (SSO_CHALLENGE_TTL_MS) — an expired challenge is refused and a new value is issued;
//   · is re-checked: at login when older than SSO_PROOF_RECHECK_MS, by the admin's Verify / Check status, and on an IdP
//     change; it lapses after SSO_PROOF_MAX_AGE_MS without a good check, when the record disappears, when the record name
//     becomes an alias (CNAME), or when the zone's authoritative name servers change (change of control → the value is
//     ROTATED, because a published value is public and a new owner could copy it);
//   · binds exactly one FQDN. A proven parent may approve NAMED subdomains one by one; nothing else under it inherits,
//     and no comparison anywhere is a suffix test on strings;
//   · is held by one tenant per identity domain (there is no federation policy — none is recorded, so none is honoured);
//   · counts only with its evidence: a document that says "verified" without a matching verified check (a demo seed, a
//     hand edit, a legacy row) proves nothing.
// LEGACY (DG-05 / ruling Q5): a connection set up before this proof existed is QUARANTINED — it routes no login, its row
// and provider id are kept as history, and the tenant re-proves through the same TXT flow (owner packet m1405 records the
// quarantine for every legacy row; until then the code treats every unproven row exactly the same way).

const SSO_CHALLENGE_LABEL = "_vipagents-sso"
const SSO_CHALLENGE_PREFIX = "vipagents-sso-verification="
/** A published challenge must be verified within this window, or it is refused and re-issued. */
const SSO_CHALLENGE_TTL_MS = 7 * 24 * 60 * 60 * 1000
/** A proof older than this is re-checked against DNS at the next sign-in / admin check. */
const SSO_PROOF_RECHECK_MS = 24 * 60 * 60 * 1000
/** A proof with no good check for this long routes no login, whatever the reason the checks failed. */
const SSO_PROOF_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
/** Two DNS checks of one domain are at least this far apart (a Verify button is not a DNS cannon). */
const SSO_CHECK_COOLDOWN_MS = 15 * 1000
const SSO_CHECKS_KEPT = 25

export const SSO_PROOF_UNAVAILABLE =
  "Single sign-on is paused on this deployment: proving domain ownership by DNS needs an owner update to the database " +
  "that has not been applied yet. Nothing was changed. Password and magic-link sign-in keep working."

export type SsoProofStatus = "pending" | "verified" | "lapsed"
export type SsoCheckOutcome =
  | "verified" | "not_found" | "expired" | "lapsed" | "ns_changed" | "cname_refused" | "alias_refused" | "address_refused" | "lookup_failed"

export interface SsoRegistrationPin {
  /** The identity backend's provider id this proof was registered under. */
  provider_id: string
  /** The IdP entity ID (issuer) the backend read from the metadata. */
  idp_entity_id: string
  /** The SP entity ID (audience) of THIS deployment at registration. */
  sp_entity_id: string
  at: string
}

export interface SsoPrimaryProof {
  fqdn: string
  token: string
  issued_at: string
  expires_at: string
  status: SsoProofStatus
  verified_at: string | null
  last_checked_at: string | null
  last_verified_at: string | null
  authoritative_ns: string[]
  registered: SsoRegistrationPin | null
}

export interface SsoSubdomainApproval {
  fqdn: string
  status: "verified" | "revoked"
  approved_by: string
  approved_at: string
  registered_provider_id: string | null
}

export interface SsoQuarantine {
  at: string
  reason: "legacy_unproven"
  legacy: { status: string | null; provider_id: string | null; activated_at: string | null; error_detail: string | null }
  released_at: string | null
}

export interface SsoCheckEntry {
  at: string
  fqdn: string
  outcome: SsoCheckOutcome
  record_name: string
  zone: string | null
  authoritative_ns: string[]
  served_by: string | null
  txt_records: number
  matched: boolean
  token_sha256: string | null
  cname: string | null
  host_cname: string | null
  error: string | null
}

/** The connection's domain_proof document (owner packet m1404 adds the column). */
export interface SsoDomainProof {
  v: 1
  primary: SsoPrimaryProof | null
  subdomains: SsoSubdomainApproval[]
  quarantine: SsoQuarantine | null
  checks: SsoCheckEntry[]
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex")
const iso = (ms: number) => new Date(ms).toISOString()
const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN)

/** PURE. The record a tenant publishes for one challenge. */
export function ssoChallengeRecord(fqdn: string, token: string): { name: string; value: string } {
  return { name: `${SSO_CHALLENGE_LABEL}.${fqdn}`, value: `${SSO_CHALLENGE_PREFIX}${token}` }
}

/** A random, single-use token (256 bits). One per challenge; a rotation mints a new one. */
function mintToken(): string {
  return randomBytes(32).toString("base64url")
}

function freshPrimary(fqdn: string, nowMs: number): SsoPrimaryProof {
  return {
    fqdn, token: mintToken(), issued_at: iso(nowMs), expires_at: iso(nowMs + SSO_CHALLENGE_TTL_MS), status: "pending",
    verified_at: null, last_checked_at: null, last_verified_at: null, authoritative_ns: [], registered: null,
  }
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null)
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [])

/** PURE. Read a stored document defensively; anything unreadable reads as "no proof" (never as a proof). */
function parseDomainProof(raw: unknown): SsoDomainProof {
  const empty: SsoDomainProof = { v: 1, primary: null, subdomains: [], quarantine: null, checks: [] }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return empty
  const r = raw as Record<string, any>
  const p = r.primary && typeof r.primary === "object" ? r.primary : null
  const status = ["pending", "verified", "lapsed"].includes(p?.status) ? (p.status as SsoProofStatus) : "pending"
  const reg = p?.registered && typeof p.registered === "object" ? p.registered : null
  const primary: SsoPrimaryProof | null = p && str(p.fqdn) && str(p.token)
    ? {
        fqdn: String(p.fqdn), token: String(p.token), issued_at: str(p.issued_at) ?? iso(0), expires_at: str(p.expires_at) ?? iso(0),
        status, verified_at: str(p.verified_at), last_checked_at: str(p.last_checked_at), last_verified_at: str(p.last_verified_at),
        authoritative_ns: strList(p.authoritative_ns),
        registered: reg && str(reg.provider_id) && str(reg.idp_entity_id) && str(reg.sp_entity_id)
          ? { provider_id: String(reg.provider_id), idp_entity_id: String(reg.idp_entity_id), sp_entity_id: String(reg.sp_entity_id), at: str(reg.at) ?? iso(0) }
          : null,
      }
    : null
  const subdomains: SsoSubdomainApproval[] = (Array.isArray(r.subdomains) ? r.subdomains : [])
    .filter((s: any) => s && str(s.fqdn) && str(s.approved_by) && str(s.approved_at))
    .map((s: any) => ({
      fqdn: String(s.fqdn), status: s.status === "verified" ? "verified" : "revoked",
      approved_by: String(s.approved_by), approved_at: String(s.approved_at), registered_provider_id: str(s.registered_provider_id),
    }))
  const q = r.quarantine && typeof r.quarantine === "object" ? r.quarantine : null
  const quarantine: SsoQuarantine | null = q && str(q.at)
    ? {
        at: String(q.at), reason: "legacy_unproven",
        legacy: {
          status: str(q.legacy?.status), provider_id: str(q.legacy?.provider_id),
          activated_at: str(q.legacy?.activated_at), error_detail: str(q.legacy?.error_detail),
        },
        released_at: str(q.released_at),
      }
    : null
  const checks: SsoCheckEntry[] = (Array.isArray(r.checks) ? r.checks : []).filter((c: any) => c && str(c.at) && str(c.outcome))
  return { v: 1, primary, subdomains, quarantine, checks }
}

/**
 * PURE. Is the connection's primary domain PROVEN right now? Status alone is never enough: the proof must be fresh
 * (a good check within SSO_PROOF_MAX_AGE_MS), name the authoritative servers it was read from, and be backed by a
 * stored check that matched THIS token on THIS name. A seeded or hand-set "verified" proves nothing.
 */
export function primaryIsProven(proof: SsoDomainProof, fqdn: string, nowMs: number): boolean {
  const p = proof.primary
  if (!p || p.fqdn !== fqdn || p.status !== "verified") return false
  const last = ms(p.last_verified_at)
  if (!Number.isFinite(last) || last > nowMs + 60_000 || nowMs - last > SSO_PROOF_MAX_AGE_MS) return false
  if (p.authoritative_ns.length === 0) return false
  const want = sha256(p.token)
  return proof.checks.some((c) => c.outcome === "verified" && c.matched === true && c.fqdn === fqdn && c.token_sha256 === want)
}

/** PURE. `child` is a STRICT subdomain of `parent`, compared label by label on exact normalized names (never a string
 *  suffix test: "evilharbor.example" is not under "harbor.example"). */
export function isStrictSsoSubdomain(child: string, parent: string): boolean {
  const c = child.split("."), p = parent.split(".")
  if (c.length <= p.length) return false
  const tail = c.slice(c.length - p.length)
  return tail.every((label, i) => label === p[i])
}

/** PURE. The ancestors of an FQDN that could be a tenant's domain (never a public suffix), nearest first. */
function ancestorsOf(fqdn: string): string[] {
  const labels = fqdn.split(".")
  const out: string[] = []
  for (let i = 1; i < labels.length - 1; i++) {
    const a = labels.slice(i).join(".")
    if (!isPublicSuffix(a)) out.push(a)
  }
  return out
}

/** PURE. The proven identity domains of one connection row: its primary (when proven) and every subdomain that proven
 *  primary approved by name. `registeredOnly` keeps those routed to the row's CURRENT provider. */
export function provenSsoDomains(row: SsoConnectionRow, nowMs: number, registeredOnly = false): string[] {
  const proof = row.proof
  if (!proof) return []
  const domain = String(row.email_domain ?? "")
  if (!primaryIsProven(proof, domain, nowMs)) return []
  const provider = row.supabase_sso_provider_id
  const out: string[] = []
  if (!registeredOnly || (provider && proof.primary?.registered?.provider_id === provider)) out.push(domain)
  for (const s of proof.subdomains) {
    if (s.status !== "verified" || !isStrictSsoSubdomain(s.fqdn, domain)) continue
    if (registeredOnly && (!provider || s.registered_provider_id !== provider)) continue
    out.push(s.fqdn)
  }
  return out
}

// ── DNS — the resolver seam ─────────────────────────────────────────────────────────────────────────────────────────

export type SsoDnsLookup =
  | {
      ok: true
      recordName: string
      zone: string
      authoritativeNs: string[]
      servedBy: string
      /** Every TXT string at the record name (each record's chunks joined). */
      txt: string[]
      /** The record name is an alias (CNAME) — its data lives in someone else's zone. */
      cname: string | null
      /** The identity FQDN itself is an alias of another host. */
      hostCname: string | null
    }
  /** `refused`: the zone pointed somewhere that is not the public Internet, so nothing was asked there (a decision, not an
   *  outage — it never reads as a transient failure). */
  | { ok: false; recordName: string; error: string; refused?: true }

/** The one capability the proof needs from DNS. Injected for tests; the product passes productionSsoDnsResolver. */
export interface SsoDnsResolver {
  lookupChallenge(fqdn: string): Promise<SsoDnsLookup>
}

const DNS_TIMEOUT_MS = 2500
const ABSENT_DNS = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN", "ENONAME"])
const dnsCode = (e: unknown) => String((e as { code?: unknown })?.code ?? "")
const bare = (h: string) => h.toLowerCase().replace(/\.$/, "")

/**
 * The PRODUCTION resolver: find the zone cut (walking up from the FQDN, never to a public suffix), resolve its NS hosts,
 * then ask those AUTHORITATIVE servers directly for the challenge record (and whether it, or the host, is an alias).
 * Recursive caches are used only to find the servers, never to answer the question.
 */
async function authoritativeChallengeLookup(fqdn: string): Promise<SsoDnsLookup> {
  const recordName = ssoChallengeRecord(fqdn, "").name
  const system = new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 2 })
  let zone: string | null = null
  let ns: string[] = []
  const labels = fqdn.split(".")
  for (let i = 0; i < labels.length - 1; i++) {
    const candidate = labels.slice(i).join(".")
    if (isPublicSuffix(candidate)) break
    try {
      const found = (await system.resolveNs(candidate)).map(bare).filter(Boolean)
      if (found.length > 0) { zone = candidate; ns = [...new Set(found)].sort(); break }
    } catch (e) {
      if (ABSENT_DNS.has(dnsCode(e))) continue
      return { ok: false, recordName, error: `name-server lookup failed (${dnsCode(e) || "error"})` }
    }
  }
  if (!zone || ns.length === 0) return { ok: false, recordName, error: "no authoritative name servers were found for this domain" }

  // EVERY name server's address is resolved and judged BEFORE any question is asked. A zone that names an address off the
  // public Internet — private, loopback, link-local, CGNAT, a cloud metadata address (169.254.169.254, fd00:ec2::254),
  // unique-local, or ANY IPv4-mapped IPv6 address (a name server publishes an A record; an IPv4 dressed as IPv6 is a
  // disguise even when the IPv4 is public) — is refused WHOLE (fail closed): no query is sent to it, or to its siblings.
  const servers: Array<{ host: string; ips: string[] }> = []
  for (const host of ns.slice(0, 4)) {
    let ips: string[] = []
    try { ips = await system.resolve4(host) } catch { try { ips = await system.resolve6(host) } catch { continue } }
    const inward = ips.find((ip) => !isPublicIpAddress(ip) || isIpv4MappedIpv6(ip))
    if (inward) {
      return { ok: false, recordName, refused: true, error: `the name server ${host} has the address ${inward}, which is not on the public Internet, so it was not asked` }
    }
    if (ips.length > 0) servers.push({ host, ips: ips.slice(0, 2) })
  }

  let lastError = "none of the authoritative name servers answered"
  for (const { host, ips } of servers) {
    const auth = new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 })
    auth.setServers(ips)
    const aliasOf = async (name: string): Promise<string | null | "error"> => {
      try { const c = await auth.resolveCname(name); return c[0] ? bare(c[0]) : null }
      catch (e) { return ABSENT_DNS.has(dnsCode(e)) ? null : "error" }
    }
    const cname = await aliasOf(recordName)
    const hostCname = await aliasOf(fqdn)
    if (cname === "error" || hostCname === "error") { lastError = `${host} did not answer`; continue }
    // An alias is never followed; one that points off the public Internet is named as such rather than as a plain alias.
    const inwardAlias = [cname, hostCname].find((t): t is string => !!t && !isPublicHostName(t))
    if (inwardAlias) {
      return { ok: false, recordName, refused: true, error: `an alias points at ${inwardAlias}, which is not on the public Internet, so it was not followed` }
    }
    let txt: string[] = []
    try {
      txt = (await auth.resolveTxt(recordName)).map((chunks) => chunks.join(""))
    } catch (e) {
      if (!ABSENT_DNS.has(dnsCode(e))) { lastError = `${host} did not answer (${dnsCode(e) || "error"})`; continue }
    }
    return { ok: true, recordName, zone, authoritativeNs: ns, servedBy: host, txt, cname, hostCname }
  }
  return { ok: false, recordName, error: lastError }
}

/** The resolver the product uses — the ONLY one app/actions/tenant-sso.ts and the SSO callback pass. */
export const productionSsoDnsResolver: SsoDnsResolver = {
  lookupChallenge: (fqdn: string) => authoritativeChallengeLookup(fqdn),
}

/** The outcome of one proof check, in words a broker can act on. */
const OUTCOME_SENTENCE: Record<SsoCheckOutcome, string> = {
  verified: "Domain ownership is proven — the TXT record was found on your domain's authoritative name servers.",
  not_found: "The TXT record was not found yet on your domain's authoritative name servers. DNS changes can take a while to publish — check the name and value, then try again.",
  expired: "That challenge expired before it was proven, so it can no longer be used. A new value has been issued — publish it instead of the old one.",
  lapsed: "Domain ownership could no longer be confirmed (the TXT record is gone, or the proof is too old), so single sign-on is paused until it is proven again.",
  ns_changed: "Your domain's authoritative name servers changed since it was proven. That can mean the domain changed hands, so single sign-on is paused and a NEW value has been issued — publish it to prove ownership again.",
  cname_refused: "The challenge name is an alias (CNAME) pointing somewhere else. The TXT record must sit directly on the exact name shown, in your own DNS.",
  alias_refused: "This hostname is an alias (CNAME) of another host, so its owner cannot be proven here. Prove the domain your e-mail addresses actually use.",
  address_refused: "Your domain's DNS points at an address that is not on the public Internet (a private, local or cloud-internal network), so it was not asked and nothing is proven. Use public name servers for your domain, then try again.",
  lookup_failed: "Your domain's name servers could not be reached just now. Nothing was changed — try again in a few minutes.",
}

/**
 * Check one connection's primary challenge against DNS through `resolver` and return the next document. No database
 * access: the caller persists it (writeSsoDomainProof) and acts on `outcome`. A check inside the cooldown asks DNS
 * nothing and says so.
 */
export async function runSsoDomainCheck(
  proof: SsoDomainProof,
  resolver: SsoDnsResolver,
  nowMs: number,
): Promise<{ proof: SsoDomainProof; outcome: SsoCheckOutcome | "cooldown" | "no_challenge"; sentence: string; rotated: boolean }> {
  const p = proof.primary
  if (!p) return { proof, outcome: "no_challenge", sentence: "No domain challenge has been issued yet — save your e-mail domain first.", rotated: false }
  const lastChecked = ms(p.last_checked_at)
  if (Number.isFinite(lastChecked) && nowMs - lastChecked < SSO_CHECK_COOLDOWN_MS && nowMs >= lastChecked) {
    return { proof, outcome: "cooldown", sentence: "This domain was checked a moment ago — wait a few seconds and try again.", rotated: false }
  }
  const record = ssoChallengeRecord(p.fqdn, p.token)
  const next: SsoPrimaryProof = { ...p, last_checked_at: iso(nowMs) }
  let outcome: SsoCheckOutcome
  let rotated = false
  const rotate = () => { const f = freshPrimary(p.fqdn, nowMs); next.token = f.token; next.issued_at = f.issued_at; next.expires_at = f.expires_at; rotated = true }
  const lapse = () => { next.status = "lapsed"; next.registered = null; next.expires_at = iso(nowMs + SSO_CHALLENGE_TTL_MS) }

  if (p.status !== "verified" && ms(p.expires_at) <= nowMs) {
    outcome = "expired"
    rotate(); next.status = "pending"
    return finish(null)
  }
  const lookup = await resolver.lookupChallenge(p.fqdn)
  if (!lookup.ok && lookup.refused) {
    // Fail closed: a refusal is a decision about where the zone points, not an outage, so a proven domain lapses at once.
    outcome = "address_refused"
    if (p.status === "verified") lapse()
    return finish(lookup)
  }
  if (!lookup.ok) {
    outcome = "lookup_failed"
    if (p.status === "verified" && !(nowMs - ms(p.last_verified_at) <= SSO_PROOF_MAX_AGE_MS)) { outcome = "lapsed"; lapse() }
    return finish(lookup)
  }
  const matched = lookup.txt.includes(record.value)
  const was = [...p.authoritative_ns].map(bare).sort(), now = [...lookup.authoritativeNs].map(bare).sort()
  const nsChanged = p.status === "verified" && was.length > 0 && (was.length !== now.length || was.some((h, i) => h !== now[i]))
  if (lookup.cname) { outcome = "cname_refused"; if (p.status === "verified") lapse() }
  else if (lookup.hostCname) { outcome = "alias_refused"; if (p.status === "verified") lapse() }
  else if (nsChanged) { outcome = "ns_changed"; lapse(); rotate() }
  else if (!matched) {
    if (p.status === "verified") { outcome = "lapsed"; lapse() } else outcome = "not_found"
  } else {
    outcome = "verified"
    next.status = "verified"
    next.verified_at = p.status === "verified" && p.verified_at ? p.verified_at : iso(nowMs)
    next.last_verified_at = iso(nowMs)
    next.authoritative_ns = lookup.authoritativeNs
  }
  return finish(lookup)

  function finish(lookup: SsoDnsLookup | null) {
    const entry: SsoCheckEntry = {
      at: iso(nowMs), fqdn: p!.fqdn, outcome: outcome!, record_name: record.name,
      zone: lookup && lookup.ok ? lookup.zone : null,
      authoritative_ns: lookup && lookup.ok ? lookup.authoritativeNs : [],
      served_by: lookup && lookup.ok ? lookup.servedBy : null,
      txt_records: lookup && lookup.ok ? lookup.txt.length : 0,
      matched: !!(lookup && lookup.ok && lookup.txt.includes(record.value)) && outcome! === "verified",
      token_sha256: sha256(p!.token),
      cname: lookup && lookup.ok ? lookup.cname : null,
      host_cname: lookup && lookup.ok ? lookup.hostCname : null,
      error: lookup && !lookup.ok ? lookup.error : null,
    }
    const checks = [...proof.checks, entry].slice(-SSO_CHECKS_KEPT)
    return { proof: { ...proof, primary: next, checks }, outcome: outcome!, sentence: OUTCOME_SENTENCE[outcome!], rotated }
  }
}

/**
 * PURE. Start (or keep) the proof for `fqdn`: the existing challenge is kept while it is still usable for that exact
 * name; a new name, an expired or lapsed challenge gets a fresh one. A connection that routed logins (or held a
 * provider) before any proof existed is recorded as QUARANTINED, with what it was, so nothing about it is lost.
 */
export function beginSsoDomainProof(
  current: SsoDomainProof,
  fqdn: string,
  legacy: { status: string | null; provider_id: string | null; activated_at: string | null; error_detail: string | null } | null,
  nowMs: number,
): SsoDomainProof {
  const p = current.primary
  const keep = p && p.fqdn === fqdn && (p.status === "verified" || (p.status === "pending" && ms(p.expires_at) > nowMs))
  const primary = keep ? p! : freshPrimary(fqdn, nowMs)
  const subdomains = keep ? current.subdomains : current.subdomains.map((s) => ({ ...s, status: "revoked" as const }))
  const quarantine = current.quarantine ?? (legacy ? { at: iso(nowMs), reason: "legacy_unproven" as const, legacy, released_at: null } : null)
  return { v: 1, primary, subdomains, quarantine, checks: current.checks }
}

// ── The connection rows — every read and write of domain_proof (owner packet m1404) ─────────────────────────────────

export interface SsoConnectionRow {
  id: string
  brokerage_id: string
  email_domain: string
  provider_type: string | null
  supabase_sso_provider_id: string | null
  metadata_url: string | null
  status: string
  error_detail: string | null
  created_by: string | null
  created_at: string | null
  updated_at: string | null
  activated_at: string | null
  /** null when the proof column is absent on this deployment (packet m1404 not applied) — never a proof. */
  proof: SsoDomainProof | null
}

export type SsoConnectionFilter = { brokerageId: string } | { providerId: string } | { emailDomains: string[] }
export type SsoConnectionsRead =
  | { ok: true; rows: SsoConnectionRow[]; proofAvailable: boolean }
  | { ok: false; error: string }

/** A refusal that means "the domain_proof column is not on this database yet" (42703 on a read, PGRST204 on a write). */
function isAbsentProofColumn(error: { code?: unknown; message?: unknown } | null | undefined): boolean {
  const code = String(error?.code ?? "")
  return (code === "42703" || code === "PGRST204") && /domain_proof/.test(String(error?.message ?? ""))
}

function toRow(r: any, withProof: boolean): SsoConnectionRow {
  return {
    id: String(r.id), brokerage_id: String(r.brokerage_id), email_domain: String(r.email_domain ?? ""),
    provider_type: r.provider_type ?? null, supabase_sso_provider_id: r.supabase_sso_provider_id ?? null,
    metadata_url: r.metadata_url ?? null, status: String(r.status ?? ""), error_detail: r.error_detail ?? null,
    created_by: r.created_by ?? null, created_at: r.created_at ?? null, updated_at: r.updated_at ?? null,
    activated_at: r.activated_at ?? null, proof: withProof ? parseDomainProof(r.domain_proof) : null,
  }
}

/**
 * READ tenant_sso_connections with the proof. When the deployment's database has no domain_proof column yet (owner
 * packet m1404 NOT APPLIED) the rows are re-read without it and `proofAvailable` is false — every caller then routes no
 * login and says SSO_PROOF_UNAVAILABLE. Any other refusal is returned in words (never an empty list).
 */
export async function readSsoConnections(svc: any, filter: SsoConnectionFilter): Promise<SsoConnectionsRead> {
  const narrow = (q: any) =>
    "brokerageId" in filter ? q.eq("brokerage_id", filter.brokerageId)
    : "providerId" in filter ? q.eq("supabase_sso_provider_id", filter.providerId)
    : q.in("email_domain", filter.emailDomains)
  if ("emailDomains" in filter && filter.emailDomains.length === 0) return { ok: true, rows: [], proofAvailable: true }
  const withProof = await narrow(svc.from("tenant_sso_connections")
    .select("id, brokerage_id, email_domain, provider_type, supabase_sso_provider_id, metadata_url, status, error_detail, created_by, created_at, updated_at, activated_at, domain_proof"))
  if (!withProof.error) return { ok: true, proofAvailable: true, rows: ((withProof.data ?? []) as any[]).map((r) => toRow(r, true)) }
  if (!isAbsentProofColumn(withProof.error)) return { ok: false, error: "Your single sign-on settings could not be read just now — nothing was changed. Please try again." }
  const without = await narrow(svc.from("tenant_sso_connections").select(SSO_ROW_COLUMNS))
  if (without.error) return { ok: false, error: "Your single sign-on settings could not be read just now — nothing was changed. Please try again." }
  return { ok: true, proofAvailable: false, rows: ((without.data ?? []) as any[]).map((r) => toRow(r, false)) }
}

/**
 * WRITE one connection's proof document (and, in the same statement, any plain columns in `patch`). Tenant-predicated,
 * conditional on the row not having changed since it was read (`expectUpdatedAt`), and COUNTED: a write that changed no
 * row is a refusal, never a success (CLAUDE.md §3). An absent proof column is said in words (SSO_PROOF_UNAVAILABLE).
 */
export async function writeSsoDomainProof(
  svc: any,
  args: { connectionId: string; brokerageId: string; proof: SsoDomainProof; patch?: Record<string, unknown>; expectUpdatedAt?: string | null; nowMs: number },
): Promise<{ ok: true; row: SsoConnectionRow } | { ok: false; absent: boolean; error: string }> {
  // ONE awaited statement whose { data, error } is read below. The optimistic-concurrency predicate is applied in the same chain:
  // with expectUpdatedAt the row must still carry that stamp; without it the third filter repeats the id (the same rows).
  const { data, error } = await svc.from("tenant_sso_connections")
    .update({ ...(args.patch ?? {}), domain_proof: args.proof, updated_at: iso(args.nowMs) })
    .eq("id", args.connectionId).eq("brokerage_id", args.brokerageId)
    .eq(args.expectUpdatedAt ? "updated_at" : "id", args.expectUpdatedAt ? args.expectUpdatedAt : args.connectionId)
    .select(SSO_ROW_COLUMNS)
  if (error) {
    if (isAbsentProofColumn(error)) return { ok: false, absent: true, error: SSO_PROOF_UNAVAILABLE }
    if (String((error as { code?: unknown }).code ?? "") === "23505") return { ok: false, absent: false, error: "That email domain is already connected to another workspace." }
    return { ok: false, absent: false, error: "The domain proof could not be saved just now — nothing was changed. Please try again." }
  }
  const rows = Array.isArray(data) ? data : []
  if (rows.length !== 1) {
    return { ok: false, absent: false, error: "Your single sign-on settings changed while this was being saved — nothing was changed. Reload and try again." }
  }
  return { ok: true, row: { ...toRow(rows[0], false), proof: args.proof } }
}

/** The connection columns every reader and writer returns (the proof document travels separately — see readSsoConnections). */
const SSO_ROW_COLUMNS =
  "id, brokerage_id, email_domain, provider_type, supabase_sso_provider_id, metadata_url, status, error_detail, created_by, created_at, updated_at, activated_at"

/**
 * Is `fqdn` an identity domain ANOTHER tenant holds — as its proven e-mail domain, or as a subdomain its proven parent
 * approved? One tenant per identity domain (DG-03); no federation policy exists, so none is honoured. A refused read is
 * "held" (fail closed).
 */
export async function identityDomainHeldElsewhere(
  svc: any, brokerageId: string, fqdn: string, nowMs: number,
): Promise<{ held: boolean; error: string | null }> {
  const read = await readSsoConnections(svc, { emailDomains: [fqdn, ...ancestorsOf(fqdn)] })
  if (!read.ok) return { held: true, error: read.error }
  if (!read.proofAvailable) return { held: true, error: SSO_PROOF_UNAVAILABLE }
  const held = read.rows.some((r) => r.brokerage_id !== brokerageId && provenSsoDomains(r, nowMs).includes(fqdn))
  return { held, error: null }
}

/**
 * The public login probe's answer: does this e-mail's EXACT domain route to an active connection whose proof is fresh
 * and registered under its current provider? Never a suffix match; a sibling subdomain nobody approved is "no"; a
 * demo workspace is "no"; an absent proof is "no".
 */
export async function ssoLoginAvailable(svc: any, email: string, nowMs: number): Promise<boolean> {
  const domain = emailDomainOf(email)
  if (!domain) return false
  const read = await readSsoConnections(svc, { emailDomains: [domain, ...ancestorsOf(domain)] })
  if (!read.ok || !read.proofAvailable) return false
  const candidates = read.rows.filter((r) => r.status === "active" && !!r.supabase_sso_provider_id && provenSsoDomains(r, nowMs, true).includes(domain))
  if (candidates.length !== 1) return false
  const demo = await isDemoWorkspace(svc, candidates[0].brokerage_id)
  return demo === false
}

/** brokerages.is_demo — a demo workspace never routes a live sign-in. A refused read counts as demo (fail closed). */
export async function isDemoWorkspace(svc: any, brokerageId: string): Promise<boolean | null> {
  const { data, error } = await svc.from("brokerages").select("id, is_demo").eq("id", brokerageId).maybeSingle()
  if (error || !data) return true
  return data.is_demo === true
}

// ── SESSION ADMISSION — the SSO callback's gate ─────────────────────────────────────────────────────────────────────

export type SsoIdentity = { providerId: string | null; issuer: string | null; email: string | null }
export type SsoAdmission =
  | { sso: false }
  | { sso: true; admitted: true; brokerageId: string; domain: string }
  | { sso: true; admitted: false; reason: string; sentence: string }

/** PURE. The SAML identity of a Supabase auth user, or null for a non-SSO user (password / magic link / OAuth). */
export function ssoIdentityOf(user: any): SsoIdentity | null {
  if (!user || typeof user !== "object") return null
  const identities: any[] = Array.isArray(user.identities) ? user.identities : []
  const sso = identities.find((i) => typeof i?.provider === "string" && i.provider.startsWith("sso:"))
  const appProvider = typeof user.app_metadata?.provider === "string" ? user.app_metadata.provider : ""
  if (!sso && !appProvider.startsWith("sso:") && user.is_sso_user !== true) return null
  const provider = String(sso?.provider ?? (appProvider.startsWith("sso:") ? appProvider : "")).slice(4).trim()
  const data = sso?.identity_data && typeof sso.identity_data === "object" ? sso.identity_data : {}
  const issuer = typeof data.iss === "string" && data.iss.trim() ? data.iss.trim() : null
  const email = typeof user.email === "string" && user.email ? user.email : typeof data.email === "string" ? data.email : null
  return { providerId: provider || null, issuer, email }
}

const REFUSED = "Single sign-on could not admit this sign-in. Use password or magic-link sign-in, or ask your workspace administrator to check the single sign-on settings."

/**
 * May this authenticated user's SSO session stand? Called by the SSO callback BEFORE anything trusts the identity's
 * e-mail (the invitation hook matches invitations by e-mail). Non-SSO users pass straight through ({ sso: false }).
 * An SSO user is admitted only when ALL hold:
 *   · the identity's provider is the CURRENT provider of exactly one ACTIVE connection, in a non-demo workspace;
 *   · the e-mail's EXACT domain is a proven domain of that connection registered under that provider (sibling
 *     subdomains, other tenants' domains and an IdP asserting someone else's e-mail are refused);
 *   · the assertion's ISSUER is the IdP entity ID pinned at registration, and the AUDIENCE pinned then is this
 *     deployment's SP entity ID;
 *   · the proof is fresh — older than SSO_PROOF_RECHECK_MS it is re-checked against DNS right here through `resolver`
 *     (the callback passes productionSsoDnsResolver); a definite failure lapses it, detaches the provider and refuses.
 */
export async function admitSsoSession(svc: any, user: any, resolver: SsoDnsResolver | null, nowMs: number): Promise<SsoAdmission> {
  const identity = ssoIdentityOf(user)
  if (!identity) return { sso: false }
  const refuse = (reason: string): SsoAdmission => ({ sso: true, admitted: false, reason, sentence: REFUSED })
  if (!identity.providerId) return refuse("identity_without_provider")
  const read = await readSsoConnections(svc, { providerId: identity.providerId })
  if (!read.ok) return refuse("connection_read_refused")
  if (!read.proofAvailable) return refuse("proof_unavailable")
  if (read.rows.length !== 1) return refuse(read.rows.length === 0 ? "provider_not_linked" : "provider_linked_twice")
  let row = read.rows[0]
  if (row.status !== "active") return refuse(`connection_${row.status || "unknown"}`)
  if ((await isDemoWorkspace(svc, row.brokerage_id)) !== false) return refuse("demo_workspace")
  const domain = identity.email ? emailDomainOf(identity.email) : null
  if (!domain) return refuse("email_without_domain")
  const proof = row.proof!
  const pin = proof.primary?.registered ?? null
  if (!pin || pin.provider_id !== identity.providerId) return refuse("provider_not_pinned")
  if (!identity.issuer || identity.issuer !== pin.idp_entity_id) return refuse("issuer_mismatch")
  const audience = samlEntityId()
  if (!audience || pin.sp_entity_id !== audience) return refuse("audience_mismatch")

  // Freshness: re-check a proof older than the re-check window, here, before admitting. A caller with no resolver (the request
  // gate in proxy.ts, wave 159 round Y review A3 — it never asks DNS) skips the re-check and judges the stored proof as it stands:
  // provenSsoDomains below still refuses a proof that is not verified or has lapsed.
  const lastGood = ms(proof.primary?.last_verified_at)
  if (resolver && (!Number.isFinite(lastGood) || nowMs - lastGood > SSO_PROOF_RECHECK_MS)) {
    const check = await runSsoDomainCheck(proof, resolver, nowMs)
    if (check.outcome !== "cooldown") {
      const lapsed = check.proof.primary?.status !== "verified"
      const write = await writeSsoDomainProof(svc, {
        connectionId: row.id, brokerageId: row.brokerage_id, proof: check.proof, nowMs, expectUpdatedAt: row.updated_at,
        patch: lapsed ? { status: "pending", supabase_sso_provider_id: null, activated_at: null, error_detail: check.sentence } : undefined,
      })
      // A lapse detaches the provider (a change of control must not leave the old IdP routing the domain) and refuses.
      if (lapsed && row.supabase_sso_provider_id) await removeSsoProvider(row.supabase_sso_provider_id)
      if (lapsed) return refuse(`proof_${check.outcome}`)
      // Not saved because another sign-in saved first: DNS was checked here and now, so the fresh document is the proof.
      row = write.ok ? write.row : { ...row, proof: check.proof }
    }
  }
  if (!provenSsoDomains(row, nowMs, true).includes(domain)) return refuse("email_domain_not_proven_for_connection")
  return { sso: true, admitted: true, brokerageId: row.brokerage_id, domain }
}
