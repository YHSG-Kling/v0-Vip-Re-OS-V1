-- m1609 — ONE LIVE LISTING-SIDE DEAL PER LISTING (wave 160, pilot A). WRITTEN, NOT APPLIED (the integrator applies migrations).
--
-- INTENT. Two different signed offers on one listing, created at the same moment, both pass the creation gate's read
-- (lib/transactions/transaction-creation-gate.ts standingDealsOnListing) and made two live deals. This index makes the database
-- the arbiter: the second listing-side INSERT is refused with 23505 and lib/transactions/offer-bridge.ts holds that offer as a
-- backup. A buyer-side row (deal_type 'buyer') is outside the index, so an in-house deal carried as two rows still works.
-- A deal that closed, was lost or was soft-deleted is outside it too, so a held backup can then be promoted.
--
-- LIVE FACTS (coordinator's read, 2026-12-30): transactions holds 2 rows and no listing has two open deals.
--
-- ROLLBACK: DROP INDEX IF EXISTS public.transactions_one_live_listing_side_uq;

CREATE UNIQUE INDEX IF NOT EXISTS transactions_one_live_listing_side_uq
  ON public.transactions (brokerage_id, listing_id)
  WHERE listing_id IS NOT NULL
    AND deleted_at IS NULL
    AND deal_type IN ('seller', 'dual')
    AND status IN ('under_contract', 'pending', 'clear_to_close');

COMMENT ON INDEX public.transactions_one_live_listing_side_uq IS
  'wave 160 (pilot A): one live listing-side deal per listing; the offer bridge holds the losing offer as a backup on 23505.';
