// lib/security/secret-crypto.ts
// ─────────────────────────────────────────────────────────────────────────────
// AT-REST ENCRYPTION for per-tenant secrets (smtp_password, provider api_key/api_secret,
// OAuth access/refresh tokens). AES-256-GCM (authenticated encryption) keyed by
// SECRETS_ENCRYPTION_KEY.
//
// Three properties:
//   • BACKWARD-COMPATIBLE READS — encryptSecret writes a self-describing `enc:v1:…` envelope;
//     decryptSecret returns any value that is NOT that envelope verbatim, so a legacy plaintext
//     row keeps working. A read NEVER rewrites, re-encrypts or "repairs" the stored value.
//     Legacy plaintext is REPORTED by the posture census (lib/security/credential-rotation.ts
//     reportSecretStoragePosture — a count of non-envelope values per store column).
//   • FAIL-CLOSED WRITES (owner, wave 139: "secrets FAIL CLOSED when SECRETS_ENCRYPTION_KEY … is
//     absent — refuse NEW writes … never plaintext") — with no key, encryptSecret THROWS the typed
//     SecretStorageRefusedError. It never returns the plaintext, never silently downgrades. The
//     refusal carries no part of the secret. Callers turn it into a typed refusal of the write and
//     raise the platform incident (credential-rotation.ts raiseSecretStorageIncident).
//     WAS: "FAIL-SAFE — with no key, encryptSecret is a NO-OP (returns plaintext)". That stored new
//     tenant secrets in plaintext and reported success (finding R-2, wave 138F).
//   • DUAL-KEY READ (rotation) — encrypt always uses the CURRENT key. decrypt tries the current key,
//     then SECRETS_ENCRYPTION_KEY_PREVIOUS. The envelope carries no key id, so the GCM auth tag is
//     what tells the keys apart: a wrong key fails authentication and the next key is tried, never a
//     garbled plaintext. Same current+previous shape as the webhook-secret rotation survivor
//     (lib/platform/tenant-webhooks-core.ts activeWebhookSecrets). Rotation = set the new key as
//     current, the old one as previous; existing envelopes keep decrypting. This is not a KMS.
//
// Pure + deterministic given the key (except the random IV).

import { createCipheriv, createDecipheriv, randomBytes, createHash, createHmac, timingSafeEqual } from "node:crypto"

const PREFIX = "enc:v1:"

function parseKey(raw: string | undefined): Buffer | null {
  if (!raw) return null
  // Accept a raw 32-byte hex/base64 key, or derive 32 bytes from any passphrase via SHA-256.
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex")
  try { const b = Buffer.from(raw, "base64"); if (b.length === 32) return b } catch { /* not base64 */ }
  return createHash("sha256").update(raw).digest()
}

function keyBytes(): Buffer | null {
  return parseKey(process.env.SECRETS_ENCRYPTION_KEY)
}

/** Keys a READ may try, current first. The previous key is read-only: nothing encrypts with it. */
function readKeys(): Array<{ key: Buffer; which: "current" | "previous" }> {
  const out: Array<{ key: Buffer; which: "current" | "previous" }> = []
  const current = keyBytes()
  if (current) out.push({ key: current, which: "current" })
  const previous = parseKey(process.env.SECRETS_ENCRYPTION_KEY_PREVIOUS)
  if (previous && !(current && previous.equals(current))) out.push({ key: previous, which: "previous" })
  return out
}

/** Why a NEW secret write was refused. One code per cause; the incident names it. */
export type SecretStorageRefusalCode = "secrets_key_missing"

/**
 * The typed refusal of a NEW secret write. Its message names the missing configuration and NEVER
 * any part of the secret, so it is safe to log, return to a caller, or put in an incident.
 */
class SecretStorageRefusedError extends Error {
  readonly code: SecretStorageRefusalCode
  constructor(code: SecretStorageRefusalCode) {
    super("Secret storage refused: SECRETS_ENCRYPTION_KEY is not configured, so a new secret cannot be stored encrypted (and is never stored in plaintext).")
    this.name = "SecretStorageRefusedError"
    this.code = code
  }
}

export function isSecretStorageRefused(e: unknown): e is SecretStorageRefusedError {
  return e instanceof SecretStorageRefusedError
}

/**
 * WAVE 159 (159E2): PURPOSE-BOUND SIGNING SUBKEYS derived from the same configured key(s) — HMAC-SHA256(key, label), current
 * first, then the previous key (rotation: a link signed before the rotation still verifies). The label binds the subkey to ONE
 * use, so a signature made for one purpose can never verify for another, and the encryption key itself never signs anything.
 * Empty when no key is configured: a caller that needs a signature then FAILS CLOSED (it has no way to make one).
 */
export function derivedSigningKeys(label: string): Buffer[] {
  return readKeys().map(({ key }) => createHmac("sha256", key).update(`vip-subkey:${label}`).digest())
}

/**
 * WAVE 159 (159E1, review R-07): A SHORT-LIVED, SINGLE-PURPOSE CREDENTIAL for a URL this platform writes and a provider calls back
 * (a Twilio call leg's TwiML or callback URL). Same construction as the signed unsubscribe link
 * (lib/kernel/compliance/unsubscribe-link.ts): a subkey from derivedSigningKeys above, a 16-byte HMAC-SHA256 over a base64url
 * JSON payload, checked in constant time against every configured key. Two additions: the PURPOSE inside the signed payload (and
 * in the subkey's label, so a token minted for one purpose never verifies for another), and an EXPIRY in minutes. The unsubscribe
 * link keeps its own claim because it sits in an inbox and must not expire.
 * No key configured → no token, and the caller refuses the action (fail closed). Nothing here ever falls back to a shared platform
 * secret: before this, the warm-transfer URLs carried RELAY_SHARED_SECRET, or CRON_SECRET when that was unset, in their query
 * string, which a tenant's own Twilio account logs.
 */
const PURPOSE_TOKEN_MAX_TTL_SECONDS = 60 * 60

/**
 * WAVE 159 round QZ (lane QM2, integrator ruling on the 157E open item): THE DEPARTING AGENT'S OWN-PLAN OFFER LINK. A person whose
 * seat was switched off cannot sign in (app/actions/auth.ts rejectIfSuspended), yet the offer to continue on their own plan is
 * theirs, not the tenant's. It reaches them as THIS purpose's token in the offer e-mail: bound to their user id, the offer id and
 * the offer's state when it was minted (lib/kernel/sponsor-conversion.ts sponsorOfferLink / verifySponsorOfferLink).
 */
export const SPONSOR_OFFER_LINK_PURPOSE = "sponsor-conversion-offer-link:v1"
/**
 * The ONLY purposes allowed past the hour, each with its own ceiling — a link that has to sit in an inbox. Everything else keeps
 * the one-hour ceiling. A Map, never an object literal: an inherited key ("constructor", "__proto__") must not read as a ceiling.
 * The offer link's ceiling is the longest window an offer can stay open: a sponsor's annual period (366 days) plus the 30-day
 * conversion window. The minting caller bounds every token by THAT offer's own window end, so most live 30 to 60 days.
 */
const PURPOSE_TOKEN_TTL_CEILINGS: ReadonlyMap<string, number> = new Map([[SPONSOR_OFFER_LINK_PURPOSE, (366 + 30) * 24 * 60 * 60]])

function purposeTokenSignature(key: Buffer, payload: string): string {
  return createHmac("sha256", key).update(payload).digest().subarray(0, 16).toString("base64url")
}

/** Mint a token for `purpose` carrying string `claims`, valid for `ttlSeconds` (at most an hour, or the purpose's named ceiling
 *  above). null = no signing key (refuse). */
export function signPurposeToken(purpose: string, claims: Record<string, string>, opts: { ttlSeconds: number; now?: number }): string | null {
  const [key] = derivedSigningKeys(`purpose-token:${purpose}`)
  const ttl = Math.floor(opts.ttlSeconds)
  const ceiling = PURPOSE_TOKEN_TTL_CEILINGS.get(purpose) ?? PURPOSE_TOKEN_MAX_TTL_SECONDS
  if (!key || !purpose || !(ttl > 0) || ttl > ceiling) return null
  if (Object.values(claims).some((v) => typeof v !== "string")) return null
  const exp = Math.floor((opts.now ?? Date.now()) / 1000) + ttl
  const payload = Buffer.from(JSON.stringify({ v: 1, p: purpose, x: exp, c: claims })).toString("base64url")
  return `${payload}.${purposeTokenSignature(key, payload)}`
}

/** Verify a token for `purpose`: its claims, or null when it is forged, tampered, minted for another purpose, expired or malformed. */
export function verifyPurposeToken(purpose: string, token: string | null | undefined, opts: { now?: number } = {}): Record<string, string> | null {
  const raw = String(token ?? "").trim()
  const dot = raw.lastIndexOf(".")
  if (!purpose || dot <= 0 || raw.length > 4096) return null
  const payload = raw.slice(0, dot)
  const given = Buffer.from(raw.slice(dot + 1), "base64url")
  const signed = derivedSigningKeys(`purpose-token:${purpose}`).some((key) => {
    const want = Buffer.from(purposeTokenSignature(key, payload), "base64url")
    return want.length === given.length && timingSafeEqual(want, given)
  })
  if (!signed) return null
  try {
    const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { v?: unknown; p?: unknown; x?: unknown; c?: unknown }
    if (p.v !== 1 || p.p !== purpose || typeof p.x !== "number" || !Number.isFinite(p.x)) return null
    if (p.x <= Math.floor((opts.now ?? Date.now()) / 1000)) return null
    if (!p.c || typeof p.c !== "object" || Array.isArray(p.c)) return null
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(p.c as Record<string, unknown>)) {
      if (typeof v !== "string") return null
      out[k] = v
    }
    return out
  } catch {
    return null
  }
}

/** Is an encryption key configured? A caller may ask BEFORE a side effect it cannot undo
 *  (an OAuth refresh exchange, a provider handshake) so it never obtains a secret it cannot store. */
export function isEncryptionConfigured(): boolean {
  return keyBytes() !== null
}

/** Is this value already an encrypted envelope? */
export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(PREFIX)
}

/** Encrypt a NEW secret to `enc:v1:<iv_b64>:<tag_b64>:<ct_b64>`. Empty / already-encrypted values
 *  pass through. With no key it THROWS SecretStorageRefusedError — FAIL CLOSED, never plaintext.
 *  `undefined` stays `undefined` (wave 140H): supabase-js DROPS an undefined key from an update
 *  payload, so `{ refresh_token: encryptSecret(maybe) }` must not turn "provider sent no new refresh
 *  token" into "set refresh_token = null" — that would destroy the stored one. */
export function encryptSecret(plaintext: string): string
export function encryptSecret(plaintext: string | null): string | null
export function encryptSecret(plaintext: string | null | undefined): string | null | undefined
export function encryptSecret(plaintext: string | null | undefined): string | null | undefined {
  if (plaintext === undefined) return undefined
  if (plaintext === null || plaintext === "") return plaintext
  if (isEncrypted(plaintext)) return plaintext
  const key = keyBytes()
  if (!key) throw new SecretStorageRefusedError("secrets_key_missing")
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${ct.toString("base64")}`
}

/** Decrypt a stored secret. A NON-envelope value is returned verbatim (legacy plaintext keeps
 *  working; nothing is rewritten). An envelope is opened with the current key, then the previous
 *  one. Throws when no key opens it (tampered, or neither key is the one it was sealed with) —
 *  a silent corruption can't pass. */
export function decryptSecret(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  if (!isEncrypted(value)) return value // plaintext passthrough
  const keys = readKeys()
  if (keys.length === 0) throw new Error("SECRETS_ENCRYPTION_KEY required to decrypt an encrypted secret")
  const [, , ivB64, tagB64, ctB64] = value.split(":")
  const iv = Buffer.from(ivB64 ?? "", "base64")
  const tag = Buffer.from(tagB64 ?? "", "base64")
  const ct = Buffer.from(ctB64 ?? "", "base64")
  for (const { key } of keys) {
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8")
    } catch { /* GCM auth failed under this key — try the next */ }
  }
  throw new Error(`encrypted secret did not authenticate under ${keys.map((k) => k.which).join(" or ")} SECRETS_ENCRYPTION_KEY (tampered, or sealed with a key no longer configured)`)
}

/**
 * Decrypt the named secret columns of ONE store row (wave 140H — every reader of
 * agent_api_credentials / integration_credentials / platform_credentials / social_media_accounts
 * decrypts through here or decryptSecret before the value is used as a credential). Returns a
 * shallow copy; a null row stays null; a plaintext value passes through verbatim (legacy rows keep
 * working until the migration job re-seals them). Never rewrites the stored value.
 */
export function decryptSecretFields<T extends object>(row: T, keys: ReadonlyArray<keyof T & string>): T
export function decryptSecretFields<T extends object>(row: T | null | undefined, keys: ReadonlyArray<keyof T & string>): T | null
export function decryptSecretFields<T extends object>(row: T | null | undefined, keys: ReadonlyArray<keyof T & string>): T | null {
  if (!row) return null
  const out: Record<string, unknown> = { ...(row as Record<string, unknown>) }
  for (const k of keys) {
    const v = out[k]
    if (typeof v === "string") out[k] = decryptSecret(v)
  }
  return out as T
}
