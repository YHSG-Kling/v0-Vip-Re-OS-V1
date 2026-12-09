// lib/platform/embed-domain-claim.ts — a STATELESS claim on a website host that another workspace's row already holds.
//
// Wave 159 round Y review (A7). tenant_custom_domains.domain is globally unique, so a workspace could never start proving a
// host that another workspace's UNPROVED (or removed) row held: that row blocked the real owner forever (squatting). The
// claimant has no row to keep its challenge on, and writing it onto the holder's row would be a cross-tenant write. So the
// challenge is DERIVED, not stored: the code the claimant must publish is an HMAC over (claimant, host, method, issued-at)
// under a purpose-bound subkey (lib/security/secret-crypto.ts derivedSigningKeys). The handle carries those four facts and a
// signature; nothing is written anywhere until the claimant PROVES control of the host (app/actions/custom-domains.ts), and
// only then is the holder's row taken over — tenant-pinned and counted. No key configured → no claim (fail closed).
//
// No `import "server-only"`: proof scripts load this module through tsx outside webpack.

import { createHmac, timingSafeEqual } from "node:crypto"
import { derivedSigningKeys } from "@/lib/security/secret-crypto"
import {
  DOMAIN_PROOF_METHODS, DOMAIN_PROOF_CHALLENGE_TTL_MS, mintDomainOwnershipChallenge,
  type DomainOwnershipRecord, type DomainProofMethod,
} from "@/lib/platform/custom-domains"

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
