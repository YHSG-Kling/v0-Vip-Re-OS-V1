// lib/calculators/agreed-commission.ts
// THE ONE "which listing commission may a net sheet use" reader (wave 157, lane 157R.1, owner ruling D02). Moved verbatim out of
// lib/calculators/artifact.ts (which re-exports it) so the offer / presentation net sheets reach it without the lead-magnet graph.
// A term ON FILE → its rate; nothing configured (a successful, EMPTY read) → null; any other failure — a REFUSED read included,
// which the resolver reports as "could not be read" (CLAUDE.md §3) — is re-thrown and the caller refuses.

import type { AgreedCommission } from "./engine"

/** PURE. The brokerage's default structure → the agreed listing commission the engine prices with (one mapping, two callers). */
export function agreedCommissionFromStructure(s: { grossRateDecimal: number }): AgreedCommission { const pct = Math.round(s.grossRateDecimal * 100 * 10_000) / 10_000; return { listingRatePct: pct, flatAmount: null, label: `${pct}% — the brokerage's default commission structure` } }

/** The two refusals lib/brokerage/get-default-commission-structure.ts throws when NOTHING is configured (its own messages). */
const NO_TERM_ON_FILE = /^\[commission-resolver\] No (default commission structure found|commission rate configured)/

/** The brokerage's verified listing commission, or null when none is ON FILE. Any other failure is re-thrown. */
export async function agreedCommissionOnFile(
  brokerageId: string,
  read?: (brokerageId: string) => Promise<{ grossRateDecimal: number }>,
): Promise<AgreedCommission | null> {
  const reader = read ?? (await import("@/lib/brokerage/get-default-commission-structure")).getDefaultCommissionStructure
  try { return agreedCommissionFromStructure(await reader(brokerageId)) } catch (e) {
    if (NO_TERM_ON_FILE.test((e as Error)?.message ?? "")) return null
    throw e
  }
}

/** WAVE 158 (lane 158F, owner ruling "commission rate should only be for an example"). The commission a deal's net sheet may price
 *  with: the EXECUTED listing agreement on the deal's listing, read under the caller's (SESSION) tenant. No deal, no listing, or no
 *  executed agreement → null (nothing on file; an entered figure is then an example). A refused read is THROWN, never "nothing on
 *  file" (CLAUDE.md §3). The brokerage's default structure (agreedCommissionOnFile above) is NOT a seller's agreement and no net-sheet
 *  door prices with it any more. */
export async function signedCommissionForDeal(brokerageId: string, transactionId: string | null, referencePrice: number): Promise<AgreedCommission | null> {
  if (!transactionId) return null
  const { signedCommissionFromAgreement, EXECUTED_AGREEMENT_COLUMNS } = await import("@/lib/offers/net-sheet-calc")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: deal, error: dealError } = await svc.from("transactions").select("listing_id, purchase_price").eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (dealError) throw new Error(`the deal could not be read (${dealError.message})`)
  const listingId = (deal as { listing_id?: string | null } | null)?.listing_id
  if (!listingId) return null
  const { data: agreement, error: agreementError } = await svc.from("listing_agreements").select(EXECUTED_AGREEMENT_COLUMNS).eq("listing_id", listingId).eq("brokerage_id", brokerageId).not("fully_executed_at", "is", null).order("fully_executed_at", { ascending: false }).limit(1).maybeSingle()
  if (agreementError) throw new Error(`the listing agreement could not be read (${agreementError.message})`)
  const price = Number((deal as { purchase_price?: number | null }).purchase_price ?? referencePrice ?? 0)
  const signed = signedCommissionFromAgreement(agreement as never, price)
  return signed ? { listingRatePct: signed.ratePct, flatAmount: signed.flatAmount, label: signed.label, includesBuyerBroker: signed.includesBuyerBroker } : null
}
