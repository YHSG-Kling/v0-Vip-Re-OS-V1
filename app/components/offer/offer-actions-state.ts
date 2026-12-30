/**
 * An `offers` row → the agent action toolbar's state. A plain module: the offer page calls it on the server, so it cannot live
 * in the "use client" component file it feeds.
 */
import type { OfferAgentActionsState } from "./offer-agent-actions"

export function offerRowToActionsState(o: {
  buyer_signed_at?: string | null
  seller_response_type?: "accepted" | "countered" | "rejected" | null
  fully_signed_contract_received_at?: string | null
  compliance_passed_at?: string | null
  transaction_id?: string | null
  buyer_commission_acknowledged_at?: string | null
  metadata?: unknown
}): OfferAgentActionsState {
  return {
    buyer_signed:                  !!o.buyer_signed_at,
    seller_response_type:          (o.seller_response_type as any) ?? null,
    fully_signed_contract_on_file: !!o.fully_signed_contract_received_at,
    compliance_passed:             !!o.compliance_passed_at,
    transaction_id:                (o.transaction_id as string | null) ?? null,
    commission_acknowledged:       !!o.buyer_commission_acknowledged_at,
    // a fully signed offer held in line behind a standing contract (recordBackupPosition)
    held_backup:                   Number((o.metadata as { backup?: { position?: number } } | null | undefined)?.backup?.position ?? 0) > 1 && !o.transaction_id,
  }
}
