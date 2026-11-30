/**
 * lib/gifting/gift-provider.ts — THE GIFT PROVIDER TRANSPORT (wave 157, lane 157N).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * The ONE place a paid closing-gift order would leave the platform. It is called ONLY from inside the paid-egress
 * composition in lib/gifting/closing-gift-handoff.ts requestPolicyGiftOrder (runPaidEgress: receipt → provider →
 * settle, one idempotency key per deal), after lib/gifting/closing-gift-policy.ts decidePolicyGiftOrder said `allow`.
 *
 * HONEST TODAY: no gift-fulfilment provider is contracted or connected on this platform (owner D30 leaves the provider
 * contract, its API and its price list PENDING OWNER / COMMERCIAL APPROVAL). The account's authorized vendor is a
 * gift_vendors rolodex row (a florist, a basket shop) — a business the brokerage pays directly, with no API here. So
 * `giftProviderFor` answers `null` for every vendor, the door HOLDS with "provider not connected", and nothing is charged.
 * A connected adapter is added here (and only here) when a provider contract exists; its outcome vocabulary is fixed below
 * so the door, the receipt and the delivery-event recorder never change shape.
 */

export type GiftProviderOrderStatus = "ordered" | "confirmed" | "refused"

export interface GiftProviderOrderRequest {
  brokerageId: string
  vendorId: string
  /** The ONE charge key for this deal's gift — the provider must treat a repeat of it as the same order. */
  idempotencyKey: string
  item: { key: string; title: string; personalization: string | null }
  /** The most the provider may charge (the decided amount). */
  maxAmountUsd: number
  recipient: { name: string; address: string }
  /** The requested delivery date (planned around the provider's lead time — never assumed to be closing day). */
  deliverBy: string
  note: string | null
}

export interface GiftProviderOrderResult {
  status: GiftProviderOrderStatus
  /** The provider's own order reference — the receipt's provider_ref and the key delivery events arrive under. */
  orderRef: string | null
  /** What the provider actually charged. */
  actualCostUsd: number | null
  estimatedDelivery: string | null
  error?: string | null
}

export interface GiftProviderAdapter {
  name: string
  placeOrder(req: GiftProviderOrderRequest): Promise<GiftProviderOrderResult>
  /** RECONCILE before any retry: did an order under this key land? `unknown` = the lookup itself failed. */
  findOrder(a: { brokerageId: string; vendorId: string; idempotencyKey: string }): Promise<{ found: true; orderRef: string; actualCostUsd: number | null; status: string } | { found: false } | { unknown: true; error: string }>
  cancelOrder(a: { brokerageId: string; vendorId: string; orderRef: string; reason: string }): Promise<{ cancelled: boolean; refundedUsd: number | null; error?: string | null }>
}

/** The connected adapter for an authorized vendor, or null (no provider integration — the door holds, nothing is charged). */
export async function giftProviderFor(_vendor: { id: string; name: string | null; brokerageId: string }): Promise<GiftProviderAdapter | null> {
  return null
}
