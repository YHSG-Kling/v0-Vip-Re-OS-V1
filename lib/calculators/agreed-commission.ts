// lib/calculators/agreed-commission.ts
// THE ONE "which listing commission may a net sheet use" reader: signedCommissionForDeal below.
//
// TOMBSTONE (wave 158, lane 158F; retired by the integrator): agreedCommissionFromStructure and agreedCommissionOnFile lived here
// (wave 157, lane 157R.1, ruling D02). They mapped the BROKERAGE's default commission structure onto a seller's net sheet as if it
// were that seller's agreed term. The owner's wave 158 ruling ("commission rate should only be for an example") ended that: a
// brokerage default is not a seller's agreement, lane 158F moved every net-sheet door off it, and nothing in the product called
// either function afterwards. SURVIVOR: signedCommissionForDeal (this file, below) — the EXECUTED listing agreement on the deal's
// listing, or null, with a refused read thrown. The resolver they read (lib/brokerage/get-default-commission-structure.ts
// getDefaultCommissionStructure) is untouched: the commission engine still uses it, and it still tells a refused read from an empty
// one (scripts/wave157-r1-guard.ts D02 R5 drives it directly).

import type { AgreedCommission } from "./engine"

/** WAVE 158 (lane 158F, owner ruling "commission rate should only be for an example"). The commission a deal's net sheet may price
 *  with: the EXECUTED listing agreement on the deal's listing, read under the caller's (SESSION) tenant. No deal, no listing, or no
 *  executed agreement → null (nothing on file; an entered figure is then an example). A refused read is THROWN, never "nothing on
 *  file" (CLAUDE.md §3). The brokerage's default structure is NOT a seller's agreement and no net-sheet door prices with it (the reader that
 *  did is retired — see the tombstone at the top of this file). */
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
  return signed ? { listingRatePct: signed.ratePct, flatAmount: signed.flatAmount, label: signed.label, includesBuyerBroker: signed.includesBuyerBroker, lessFlat: signed.lessFlat, concessionNote: signed.concessionNote } : null
}
