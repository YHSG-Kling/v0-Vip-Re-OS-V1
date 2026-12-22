// lib/contact-pipeline/inbound-sender-match.ts
//
// THE IDENTITY VERDICT FOR AN INBOUND SENDER — pure, no imports, so the provider router (app/api/providers/inbound/route.ts)
// loads it statically without pulling the capture pipeline into its import graph. The review it leads to is
// recordIdentityReview (lib/contact-pipeline/contact-capture.ts), loaded lazily by the router only when identity is held.

/** What the inbound provider router may do with a sender lookup (app/api/providers/inbound/route.ts Steps 3–4). */
export type InboundSenderMatch =
  | { kind: 'match'; id: string }
  | { kind: 'none' }
  | { kind: 'held'; verdict: 'ambiguous' | 'unresolved'; entity: { type: 'contact' | 'lead'; id: string } | null; candidates: Array<{ type: 'contact' | 'lead'; id: string }>; reason: string }

/**
 * PURE — the identity verdict for an INBOUND SENDER (a text or an email arriving with only a number or an address, no name).
 * Wave 159 Dec 22, owner §6: "a shared phone or email is not proof of one person". The router read this with `.maybeSingle()`
 * and never read the error: two records on one household number made the read REFUSE, the refusal read as "nobody", and the
 * sender was minted as a NEW person — a duplicate (CLAUDE.md §3). Exactly one row is that record; two or more is AMBIGUOUS
 * (attach to none, mint nobody, review with candidate ids); a refused read is UNRESOLVED (the same, with no candidates); none
 * is a stranger. The caller reads at most two rows (`.limit(2)`) — two are enough to know it is not one.
 */
export function inboundSenderMatch(
  type: 'contact' | 'lead',
  rows: ReadonlyArray<{ id: unknown }> | null | undefined,
  error: { message?: string } | null | undefined,
): InboundSenderMatch {
  if (error) return { kind: 'held', verdict: 'unresolved', entity: null, candidates: [], reason: `${type} read refused: ${error.message ?? 'unknown error'}` }
  const ids = (rows ?? []).map((r) => String(r.id)).filter((id) => id && id !== 'undefined' && id !== 'null')
  if (ids.length === 0) return { kind: 'none' }
  if (ids.length === 1) return { kind: 'match', id: ids[0] }
  return {
    kind: 'held', verdict: 'ambiguous', entity: { type, id: ids[0] }, candidates: ids.map((id) => ({ type, id })),
    reason: `more than one ${type === 'contact' ? 'contact' : 'open lead'} shares this sender's email or phone`,
  }
}
