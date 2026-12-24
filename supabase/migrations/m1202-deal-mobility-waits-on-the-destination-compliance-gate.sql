-- APPLIED LIVE 2026-12-03 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 158, lane 158A follow-up) — applied by the integrator AFTER m1201 and AWAITING OWNER ACCEPTANCE (additive on m1201: one nullable column, one CHECK widened, one partial unique index recreated, on a table holding 0 rows; read back: staged_evidence present, the status CHECK and the index both name awaiting_destination_compliance, 23 columns).
--
-- m1202 — A MOVED DEAL EXISTS IN THE DESTINATION ONLY AFTER THE DESTINATION'S CREATION GATE ALLOWED IT.
--
-- Wave 156's rule: a `transactions` row exists only after lib/transactions/transaction-creation-gate.ts
-- assertTransactionCreationAllowed allowed it (fully executed offer, compliance passed, required documents present, every signature
-- and initial). The deal-mobility execution (lib/kernel/brokerage-transfer.ts executeDealMobility) now runs that ONE gate for the
-- DESTINATION tenant before it inserts. The gate reads its evidence inside the tenant it is given, so the former deal's governing
-- executed offer and the documents of its accepted sequence are copied to the destination as immutable, lineage-stamped rows
-- (metadata.carried_from names the source brokerage, record and case) — WITHOUT the compliance stamp: only the destination's own
-- compliance review may write offers.compliance_passed_at and its audit event. Until the gate allows, the case waits in the
-- named state below, with the gate's own refusal reasons on the case.
--
--   staged_evidence  { offer_id, source_offer_id, source_brokerage_id, document_ids, source_document_ids, not_carried[], staged_at,
--                      staged_by_user_id, withdrawn_at, withdrawn } — the destination's copy and where each row came from.
--   status           + 'awaiting_destination_compliance'
--
-- After applying: regenerate schema-snapshot, live-tables and scripts/check-vocabularies.ts (the status CHECK changed).
-- Rollback (owner SQL): restore the m1201 CHECK and index, then DROP COLUMN staged_evidence (drops the copy's lineage record).

ALTER TABLE public.deal_mobility_cases ADD COLUMN IF NOT EXISTS staged_evidence jsonb NULL;

ALTER TABLE public.deal_mobility_cases DROP CONSTRAINT IF EXISTS deal_mobility_cases_status_check;
ALTER TABLE public.deal_mobility_cases ADD CONSTRAINT deal_mobility_cases_status_check
  CHECK (status IN ('open', 'held', 'awaiting_destination_compliance', 'executed', 'retained', 'reconcile_required'));

-- One active controlling case per deal still holds while the case waits on the destination.
DROP INDEX IF EXISTS public.deal_mobility_cases_one_live_per_source;
CREATE UNIQUE INDEX IF NOT EXISTS deal_mobility_cases_one_live_per_source
  ON public.deal_mobility_cases (source_transaction_id)
  WHERE status IN ('open', 'held', 'awaiting_destination_compliance', 'executed', 'reconcile_required');

COMMENT ON COLUMN public.deal_mobility_cases.staged_evidence IS
  'm1202 (wave 158A): the destination''s lineage-stamped copy of the executed contract (offer + documents) that its creation gate judges. Never carries a compliance stamp or a brokerage-party agreement.';
