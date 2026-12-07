/**
 * lib/kernel/compliance/unsubscribe-link.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SIGNED UNSUBSCRIBE LINK (WAVE 159, lane 159E2).
 *
 * A recipient with no contact token — a LEAD, or an address-only newsletter subscriber with no contact row — had no working
 * opt-out at base: the lead got an entity-id link (a lookup key, not a credential), the address-only send got NOTHING. This is
 * a stateless credential for both, and for a contact whose token is not on file:
 *
 *   base64url(JSON {v: 1, b: brokerage, k: 'c' contact | 'l' lead | 'e' address | 'p' platform prospect, i: id}) + "." + 16-byte HMAC-SHA256
 *
 * under a purpose-bound subkey of SECRETS_ENCRYPTION_KEY (lib/security/secret-crypto.ts derivedSigningKeys — the current key,
 * then the previous one, so a rotation does not kill a link already sitting in an inbox). No new schema. No key configured →
 * no link, and the dispatcher refuses the commercial send that needed one (fail closed).
 *
 * WRITER: lib/kernel/communications/assemble-email.ts (the footer and the List-Unsubscribe header).
 * READER: app/api/unsubscribe/route.ts (the one no-login opt-out door).
 * Kept apart from check-suppression.ts on purpose: that gate is read before EVERY send, and it has no use for key material.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import { derivedSigningKeys } from '@/lib/security/secret-crypto'

const UNSUBSCRIBE_LINK_LABEL = 'email-unsubscribe-link:v1'
/**
 * WAVE 159 (lane 159I): + 'p' — a PLATFORM prospect (platform_prospects.id) on the platform's own B2B marketing email. Its claim is
 * signed under the platform scope id (lib/platform/platform-providers.ts PLATFORM_SCOPE_ID), never a tenant's, and the route writes
 * only the platform's own opt-out (lib/platform/platform-marketing-loop.ts recordPlatformMarketingOptOut).
 */
export type UnsubscribeLinkKind = 'c' | 'l' | 'e' | 'p'
export interface UnsubscribeLinkClaim { brokerageId: string; kind: UnsubscribeLinkKind; id: string }

function linkSignature(key: Buffer, payload: string): string {
  return createHmac('sha256', key).update(payload).digest().subarray(0, 16).toString('base64url')
}

/** The signed credential for a recipient, or null when no signing key is configured (the caller fails closed). */
export function signUnsubscribeLink(claim: UnsubscribeLinkClaim): string | null {
  const [key] = derivedSigningKeys(UNSUBSCRIBE_LINK_LABEL)
  if (!key || !claim.brokerageId || !claim.id) return null
  const payload = Buffer.from(JSON.stringify({ v: 1, b: claim.brokerageId, k: claim.kind, i: claim.id })).toString('base64url')
  return `${payload}.${linkSignature(key, payload)}`
}

/** Verify a signed credential (constant-time, every configured key). null = forged, malformed or unverifiable. */
export function verifyUnsubscribeLink(signed: string | null | undefined): UnsubscribeLinkClaim | null {
  const raw = String(signed ?? '').trim()
  const dot = raw.lastIndexOf('.')
  if (dot <= 0 || raw.length > 2048) return null
  const payload = raw.slice(0, dot)
  const given = Buffer.from(raw.slice(dot + 1), 'base64url')
  const ok = derivedSigningKeys(UNSUBSCRIBE_LINK_LABEL).some((key) => {
    const want = Buffer.from(linkSignature(key, payload), 'base64url')
    return want.length === given.length && timingSafeEqual(want, given)
  })
  if (!ok) return null
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { v?: unknown; b?: unknown; k?: unknown; i?: unknown }
    if (p.v !== 1 || typeof p.b !== 'string' || typeof p.i !== 'string' || !p.b || !p.i) return null
    if (p.k !== 'c' && p.k !== 'l' && p.k !== 'e' && p.k !== 'p') return null
    return { brokerageId: p.b, kind: p.k, id: p.i }
  } catch {
    return null
  }
}
