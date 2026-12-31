/**
 * lib/esign/docusign-platform-account.ts — THE PLATFORM'S OWN DOCUSIGN ACCOUNT (lane 89A).
 *
 * Owner (wave 89): "the platforms defualt esign is no longer google but we decided on docusign
 * instead since it will embed in our platform window." The default must work for a tenant that has
 * connected NOTHING, so the platform holds one DocuSign account (an ISV integration key + an
 * impersonated API user, JWT Grant) and every unconfigured tenant's envelope is carried by it — the
 * agent still picks the contact, places the signature fields and presses Send inside OUR window
 * through DocuSign's embedded sender view (viewAccess "envelope" scopes that one-time URL to the
 * one envelope, so the platform's account is never exposed).
 *
 * PRECEDENCE (lib/integrations/resolve-esign-provider.ts): a tenant's own DocuSign credential
 * (agent → team → brokerage → platform_credentials owner_type 'platform') is tried FIRST; this env
 * account is the last rung, and only for the DEFAULT provider — never for a tenant that SELECTED
 * another vendor.
 *
 * COST: the platform pays per envelope on its developer/API plan (DocuSign developer plans are
 * priced on API envelope volume — ecom.docusign.com/plans-and-pricing/developer). That is the
 * owner's ruling; lane notes carry the number.
 *
 * Tokens are minted through the connector gateway (form-encoded, no SDK) and cached in-process
 * until a minute before expiry. Refusals are returned as values, never thrown.
 */

import "server-only"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { createSign } from "node:crypto"

// TOMBSTONE: lib/esign/docusign-jwt.ts merged here (its one importer); this file is the survivor.
/**
 * lib/esign/docusign-jwt.ts — the PURE half of the platform's DocuSign account (lane 89A).
 *
 * DocuSign's JWT Grant (developers.docusign.com/platform/auth/jwt): the integration signs a
 * RS256 JWT — iss = integration key, sub = the impersonated API user's GUID, aud = the OAuth host
 * (account.docusign.com / account-d.docusign.com, NO scheme), scope "signature impersonation" —
 * and exchanges it at POST https://{aud}/oauth/token for a bearer token (≤ 1 h). No SDK is
 * needed for that; Node's crypto signs RS256. This module builds and inspects the assertion and
 * reads the env shape; the token exchange (egress) lives in docusign-platform-account.ts.
 *
 * No I/O, no server-only marker — the proof exercises it with a throwaway RSA key.
 */

export const DOCUSIGN_JWT_SCOPE = "signature impersonation"
const DOCUSIGN_JWT_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:jwt-bearer"

/** The env the platform DocuSign account needs. Named here once; .env.example documents them. */
export const PLATFORM_DOCUSIGN_ENV = [
  "DOCUSIGN_INTEGRATION_KEY",
  "DOCUSIGN_JWT_USER_ID",
  "DOCUSIGN_RSA_PRIVATE_KEY",
  "DOCUSIGN_PLATFORM_ACCOUNT_ID",
] as const

interface PlatformDocusignEnvStatus {
  configured: boolean
  /** The env names that are empty — named so the refusal says what to set. */
  missing: string[]
  oauthHost: string
  baseUri: string
}

/** PURE: the REST base URI that pairs with an OAuth host — demo ↔ demo, production ↔ production.
 *  Module-private: read through platformDocusignEnvStatus (its `baseUri`). */
function docusignBaseUriForOauthHost(oauthHost: string, explicitBaseUri?: string | null): string {
  if (explicitBaseUri && explicitBaseUri.trim()) return explicitBaseUri.trim().replace(/\/$/, "")
  return /account-d\./i.test(oauthHost) ? "https://demo.docusign.net" : "https://www.docusign.net"
}

/** PURE: is the platform DocuSign account configured, and which variables are missing? */
export function platformDocusignEnvStatus(env: Record<string, string | undefined>): PlatformDocusignEnvStatus {
  const missing = PLATFORM_DOCUSIGN_ENV.filter((k) => !(env[k] ?? "").trim())
  const oauthHost = (env.DOCUSIGN_OAUTH_HOST ?? "").trim() || "account.docusign.com"
  return { configured: missing.length === 0, missing, oauthHost, baseUri: docusignBaseUriForOauthHost(oauthHost, env.DOCUSIGN_BASE_URI) }
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")
}

/** PURE: an env value may carry the PEM with literal "\n" (Vercel / dotenv) — restore real newlines. */
export function normalizePem(pem: string): string {
  return pem.includes("\\n") ? pem.replace(/\\n/g, "\n") : pem
}

interface DocusignJwtInput {
  integrationKey: string
  /** The impersonated API user's GUID (DOCUSIGN_JWT_USER_ID). */
  userId: string
  /** OAuth host WITHOUT a scheme (account.docusign.com / account-d.docusign.com). */
  oauthHost: string
  privateKeyPem: string
  /** Seconds since epoch; injectable so the proof can pin it. */
  nowSec?: number
  /** Lifetime in seconds — DocuSign caps the assertion at 1 hour. */
  ttlSec?: number
}

/** PURE: build the signed RS256 assertion DocuSign's JWT Grant exchanges for an access token. */
export function buildDocusignJwtAssertion(input: DocusignJwtInput): string {
  const now = input.nowSec ?? Math.floor(Date.now() / 1000)
  const ttl = Math.min(Math.max(input.ttlSec ?? 3600, 60), 3600)
  const header = { typ: "JWT", alg: "RS256" }
  const claims = {
    iss: input.integrationKey,
    sub: input.userId,
    aud: input.oauthHost.replace(/^https?:\/\//, "").replace(/\/$/, ""),
    iat: now,
    exp: now + ttl,
    scope: DOCUSIGN_JWT_SCOPE,
  }
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`
  const signer = createSign("RSA-SHA256")
  signer.update(signingInput)
  const signature = signer.sign(normalizePem(input.privateKeyPem))
  return `${signingInput}.${b64url(signature)}`
}

/** PURE: the form body of the token exchange. */
export function docusignTokenExchangeBody(assertion: string): Record<string, string> {
  return { grant_type: DOCUSIGN_JWT_GRANT_TYPE, assertion }
}


export interface PlatformDocusignCredential {
  /** The bearer token (the DocusignProvider's `apiKey`). */
  apiKey: string
  /** The platform DocuSign account id (the DocusignProvider's `profileId`). */
  profileId: string
  baseUri: string
  expiresAt: number
}

export type PlatformDocusignResolution =
  | { ok: true; credential: PlatformDocusignCredential }
  | { ok: false; configured: boolean; error: string }

let cached: PlatformDocusignCredential | null = null

/**
 * Mint (or reuse) the platform DocuSign bearer token. `ok:false` names the missing env when the
 * account is not configured, or DocuSign's refusal (a consent not yet granted for the impersonated
 * user is the common one: the API user must grant "signature impersonation" once).
 */
export async function resolvePlatformDocusignCredential(): Promise<PlatformDocusignResolution> {
  const env = process.env as Record<string, string | undefined>
  const status = platformDocusignEnvStatus(env)
  if (!status.configured) {
    return { ok: false, configured: false, error: `The platform DocuSign account is not configured (missing ${status.missing.join(", ")}).` }
  }
  if (cached && cached.expiresAt - 60_000 > Date.now()) return { ok: true, credential: cached }

  let assertion: string
  try {
    assertion = buildDocusignJwtAssertion({
      integrationKey: env.DOCUSIGN_INTEGRATION_KEY as string,
      userId: env.DOCUSIGN_JWT_USER_ID as string,
      oauthHost: status.oauthHost,
      privateKeyPem: normalizePem(env.DOCUSIGN_RSA_PRIVATE_KEY as string),
    })
  } catch (err) {
    return { ok: false, configured: true, error: `The platform DocuSign RSA key could not sign the JWT assertion: ${err instanceof Error ? err.message : String(err)}` }
  }

  const res = await callConnector<{ access_token?: string; expires_in?: number; error?: string; error_description?: string }>({
    connector: "docusign-oauth",
    baseUrl: `https://${status.oauthHost}`,
    path: "/oauth/token",
    method: "POST",
    bodyType: "form",
    body: docusignTokenExchangeBody(assertion),
    auth: { style: "none" },
    timeoutMs: 20_000,
  })
  if (!res.ok || !res.data?.access_token) {
    const detail = res.data?.error_description ?? res.data?.error ?? res.error ?? `HTTP ${res.status}`
    return { ok: false, configured: true, error: `DocuSign refused the platform account's JWT grant: ${detail}` }
  }
  cached = {
    apiKey: res.data.access_token,
    profileId: env.DOCUSIGN_PLATFORM_ACCOUNT_ID as string,
    baseUri: status.baseUri,
    expiresAt: Date.now() + Math.max(60, res.data.expires_in ?? 3600) * 1000,
  }
  return { ok: true, credential: cached }
}
