-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216042731 m1511_a_closed_deal_stays_with_the_brokerage_it_closed_in; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §51). — Wave 159
-- round QZ, lane QM2
-- m1511 — A CLOSED DEAL STAYS WITH THE BROKERAGE IT CLOSED IN: THE DATABASE REFUSES TO RE-HOME IT.
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane and no integrator
-- applies it. One transaction. Independent of every other packet.
--
-- WHY. The owner's rule is: "closed deals and their commission attribution stay with the origin (brokerage-transfer must not move
-- CLOSED transactions; commission_splits attribution preserved)". The adoption rail (lib/kernel/brokerage-transfer.ts
-- runBrokerageTransferMigration, data step) used to move EVERY transactions row of the adopted workspace. The commission records
-- keyed to those deals (agent_commissions, commission_splits, commission_distributions) were never a transfer family, so they
-- stayed behind, and the origin's books then named deals that lived in another tenant. The code now keeps every deal whose
-- status is in the pipeline's CLOSED column ('closed', 'funded' — lib/transactions/transaction-status.ts
-- PIPELINE_COLUMN_STATUSES.closed) in the origin, together with its linked rows (planDealRetention / moveFamilyKeeping). The
-- departing-agent rail (decideOpenDealMobility) already retains a closed deal. This packet makes the same rule hold for EVERY
-- writer: an UPDATE that changes a closed or funded deal's brokerage_id is refused (42501), whoever runs it.
--
-- WHAT IT DOES NOT REFUSE:
--   · an open deal's move (the adoption moves those under the person's recorded consent; the mobility rail copies them);
--   · brokerage_id going NULL, and any change made by a foreign key's own action (pg_trigger_depth() > 1). A tenant's removal
--     is never blocked by this trigger;
--   · a deliberate owner repair, inside one transaction that first runs SET LOCAL vip.closed_deal_move = 'owner_repair'.
--     No code sets it.
-- The trigger fires only on UPDATE OF brokerage_id, so no other write to a deal pays for it.
--
-- BEFORE (the owner runs these):
--   1. SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.transactions'::regclass AND NOT tgisinternal ORDER BY tgname;
--      → record the list; it does not contain transactions_closed_deal_stays_home.
--   2. SELECT status, count(*) FROM public.transactions WHERE status IN ('closed', 'funded') GROUP BY status;  -- record it
--   3. SELECT to_regprocedure('public.transactions_closed_deal_stays_home()');                                  -- NULL

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transactions'
        AND column_name IN ('id', 'brokerage_id', 'status')) <> 3 THEN
    RAISE EXCEPTION 'm1511 refused: public.transactions does not carry id, brokerage_id and status.';
  END IF;
END $$;

BEGIN;

CREATE OR REPLACE FUNCTION public.transactions_closed_deal_stays_home()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.brokerage_id IS DISTINCT FROM OLD.brokerage_id
     AND NEW.brokerage_id IS NOT NULL
     AND OLD.status IN ('closed', 'funded')
     AND pg_trigger_depth() = 1
     AND COALESCE(current_setting('vip.closed_deal_move', true), '') <> 'owner_repair' THEN
    RAISE EXCEPTION 'A closed deal stays with the brokerage it closed in: deal % (status %) was not moved.', OLD.id, OLD.status
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.transactions_closed_deal_stays_home() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS transactions_closed_deal_stays_home ON public.transactions;
CREATE TRIGGER transactions_closed_deal_stays_home
  BEFORE UPDATE OF brokerage_id ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.transactions_closed_deal_stays_home();

COMMIT;

-- AFTER (the owner runs these; every probe is inside BEGIN … ROLLBACK, so nothing persists):
--   Positive:
--     a. BEFORE query 1 again → the list now contains transactions_closed_deal_stays_home.
--     b. BEFORE query 2 again → the same counts (nothing was rewritten).
--     c. An OPEN deal still moves:
--        BEGIN;
--        UPDATE public.transactions SET brokerage_id = '<another test brokerage id>'
--         WHERE id = (SELECT id FROM public.transactions WHERE status NOT IN ('closed', 'funded') AND brokerage_id = '<a TEST brokerage id>' LIMIT 1)
--        RETURNING id;                                                                        → 1 row
--        ROLLBACK;
--     d. The owner's deliberate repair still works:
--        BEGIN; SET LOCAL vip.closed_deal_move = 'owner_repair';
--        UPDATE public.transactions SET brokerage_id = '<another test brokerage id>'
--         WHERE id = (SELECT id FROM public.transactions WHERE status IN ('closed', 'funded') AND brokerage_id = '<a TEST brokerage id>' LIMIT 1)
--        RETURNING id;                                                                        → 1 row
--        ROLLBACK;
--   Negative:
--     e. A closed deal does not move:
--        BEGIN;
--        UPDATE public.transactions SET brokerage_id = '<another test brokerage id>'
--         WHERE id = (SELECT id FROM public.transactions WHERE status IN ('closed', 'funded') AND brokerage_id = '<a TEST brokerage id>' LIMIT 1);
--        → ERROR 42501 "A closed deal stays with the brokerage it closed in: …"
--        ROLLBACK;
--     f. A bulk move that includes one closed deal moves nothing (one statement, one refusal):
--        BEGIN;
--        UPDATE public.transactions SET brokerage_id = '<another test brokerage id>' WHERE brokerage_id = '<a TEST brokerage id that has a closed deal>';
--        → ERROR 42501
--        ROLLBACK;
--   Then the integrator: no cache regeneration (no table, column or CHECK changes).
--
-- ROLLBACK (exact):
--   BEGIN;
--   DROP TRIGGER IF EXISTS transactions_closed_deal_stays_home ON public.transactions;
--   DROP FUNCTION IF EXISTS public.transactions_closed_deal_stays_home();
--   COMMIT;
--   The code keeps retaining closed deals without it.
--
-- BLIND SPOTS (published): the rule reads status only. A deal whose status was moved out of the CLOSED column first (to 'archived'
-- or 'lost') can then be re-homed. The deal's linked rows (offers, tasks, documents, attribution credits) are not covered by this
-- trigger; the code retains them with the deal, and scripts/wave159-qm2-guard.ts holds that list against the schema cache.
