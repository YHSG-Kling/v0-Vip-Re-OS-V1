-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216032332 m1398_a_coordinator_reads_only_the_deals_assigned_to_it; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §22). — Wave 159
-- Round Y, lane Y5 (gate G159-N12 — "One TC cannot view/edit the other's unassigned deals by virtue of same-office role alone").
--
-- m1398 — A TRANSACTION COORDINATOR READS ONLY THE DEALS ASSIGNED TO IT.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane and no integrator
-- applies it. One transaction. Run m1399 after it (either order works; neither depends on the other).
--
-- WHY. OC-5 (owner, 2026-12-09 addendum §2C): "transaction coordinators and human isas have access to the contacts, listings and
-- deals they are assigned to" — and G159-N12's negative: Jake Kennedy and Gerald Key, two coordinators of ONE office, must not
-- read or edit each other's unassigned deals by virtue of the same-office role alone.
--   LIVE READ LR18 (docs/operations/WAVE159-LIVE-SECURITY-READBACK.md, 2026-12-04T16:56:32Z): public.transactions has
--   `transactions_brokerage_staff_read` = has_brokerage_access(brokerage_id) AND (can_read_brokerage_books() OR is_tc_role()).
--   The is_tc_role() arm admits EVERY coordinator to EVERY deal of the tenant — Jake reads Gerald's deals through PostgREST
--   whatever the app shows. (LR18 also: no broker/admin UPDATE policy on transactions — the app's coordinator assignment now
--   writes on the service client after its seat gate, lib/transactions/tc-pool.ts writeCoordinatorAssignment.)
--   LIVE READ LR52 (2026-12-07T17:57:58Z): 1 tc seat, 0 transaction_coordinators rows, 0 transaction_assignments rows, 0 deals
--   with a coordinator — so today no coordinator reads anything through the assignment arm this packet adds, and the one tc
--   seat stops reading the tenant's deals the moment it runs (intended, OC-5).
--
-- THE RULE (the same "assigned" the app uses — lib/auth/agent-work-oversight.ts resolveAssignedWork, and m1388's
-- tc_assigned_to_listing): a coordinator reads a deal when an ACTIVE transaction_coordinators row of ITS OWN user, in the deal's
-- tenant, is the deal's coordinator_id OR holds a transaction_assignments row on it that has not ENDED (ended_at IS NULL — m1415;
-- the app's readLiveAssignmentRows ignores an ended row the same way). Lane QS correction, 2026-12-15 (owner R6 ruling: a TC
-- reaches only ASSIGNED deals): the first text admitted a reassigned coordinator through its ended row. APPLY ORDER: after
-- m1415; step 0 refuses without it. A brokerage seat that may read the books
-- (can_read_brokerage_books(): the finance admins and the compliance officer) keeps reading every deal of the tenant. Agents,
-- team leads, vendors and platform staff read through their OWN policies, which this packet does not touch.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT policyname, cmd, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'transactions'
--      AND policyname = 'transactions_brokerage_staff_read';                         -- 1 row, SELECT, qual names is_tc_role()
--   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'tc_assigned_to_transaction';      -- 0
--   SELECT count(*) FROM public.users WHERE user_type = 'tc';                        -- 1 (LR52)
--   SELECT count(*) FROM public.transaction_coordinators;                            -- 0 (LR52)
--   SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments'
--      AND column_name = 'ended_at';                                                 -- 1 (m1415 applied first)
--
-- AFTER (the owner runs these):
--   SELECT qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'transactions'
--      AND policyname = 'transactions_brokerage_staff_read';                         -- names tc_assigned_to_transaction, not is_tc_role
--   SELECT p.prosecdef FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'tc_assigned_to_transaction';      -- t
--   SELECT has_function_privilege('anon', 'public.tc_assigned_to_transaction(uuid, uuid)', 'EXECUTE'),
--          has_function_privilege('authenticated', 'public.tc_assigned_to_transaction(uuid, uuid)', 'EXECUTE');   -- f, t
--   Each of the following inside BEGIN … ROLLBACK, with SET LOCAL ROLE authenticated and
--   SET LOCAL request.jwt.claims = '{"sub":"<the user>","role":"authenticated"}':
--   POSITIVE, as a tc seat whose coordinator row is assigned ONE test deal (service write, then the read):
--     SELECT count(*) FROM public.transactions;                                      -- 1
--   NEGATIVE, as a SECOND tc seat of the same tenant and office with no assignment:
--     SELECT count(*) FROM public.transactions;                                      -- 0
--   NEGATIVE, as that second tc, naming the first one's deal:
--     SELECT count(*) FROM public.transactions WHERE id = '<the first tc''s deal>';  -- 0
--   NEGATIVE, as the first tc after a service write ENDS its assignment row (ended_at = now()) and clears coordinator_id:
--     SELECT count(*) FROM public.transactions;                                      -- 0
--   POSITIVE, as a broker (can_read_brokerage_books): SELECT count(*) FROM public.transactions;   -- every deal of the tenant
--
-- ROLLBACK (exact):
--   BEGIN;
--   ALTER POLICY transactions_brokerage_staff_read ON public.transactions
--     USING (public.has_brokerage_access(brokerage_id) AND (public.can_read_brokerage_books() OR public.is_tc_role()));
--   DROP FUNCTION IF EXISTS public.tc_assigned_to_transaction(uuid, uuid);
--   COMMIT;
--
-- NOT CHANGED HERE (said, not hidden):
--   - `users_insert_transactions` (INSERT) keeps its is_tc_role() arm (LR18): a coordinator can still CREATE a deal in its
--     tenant. Narrowing it is a product decision (who opens a deal file) the owner has not made; it reads nothing.
--   - transaction_documents / transaction_lenders / closing_checklist_items carry their own tc arms (m1348, Packet 2).
--   - The app already refuses a coordinator another coordinator's deal (lib/auth/deal-work-ownership.ts loadDealWorkAccess);
--     this packet closes the same door at the database, for a caller who skips the app.
--
-- RISK: the one tc seat (LR52) reads no deal until an admin assigns it one (Settings → Team → Transaction Coordinators, or the
-- coordinator pool). The coordinator dashboard reads on the service client behind resolveAssignedWork, so it is unaffected.

BEGIN;

-- Step 0 — refuse to run on a database that is not the one LR18 read.
DO $$
DECLARE q text;
BEGIN
  SELECT qual INTO q FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'transactions' AND policyname = 'transactions_brokerage_staff_read';
  IF q IS NULL THEN
    RAISE EXCEPTION 'm1398: policy transactions_brokerage_staff_read not found — the database is not the one LR18 read; nothing changed';
  END IF;
  IF position('is_tc_role' in q) = 0 THEN
    RAISE EXCEPTION 'm1398: transactions_brokerage_staff_read no longer names is_tc_role() (%); re-read before applying', q;
  END IF;
  -- lane QS correction 2026-12-15: an ENDED assignment admits nobody, so the test below reads ended_at (m1415).
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments'
                  AND column_name = 'ended_at') THEN
    RAISE EXCEPTION 'm1398 refused: transaction_assignments.ended_at is missing. Apply m1415 first; nothing changed';
  END IF;
END $$;

-- THE ONE "ASSIGNED" TEST for a deal. Takes the deal and its tenant; reads the caller from auth.uid() only.
CREATE OR REPLACE FUNCTION public.tc_assigned_to_transaction(p_transaction_id uuid, p_brokerage_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND p_transaction_id IS NOT NULL AND p_brokerage_id IS NOT NULL
     AND public.is_tc_role()
     AND EXISTS (
       SELECT 1
         FROM public.transaction_coordinators tc
         JOIN public.transactions t ON t.id = p_transaction_id AND t.brokerage_id = p_brokerage_id
        WHERE tc.user_id = auth.uid() AND tc.brokerage_id = p_brokerage_id AND tc.is_active IS NOT FALSE
          AND (t.coordinator_id = tc.id
               OR EXISTS (SELECT 1 FROM public.transaction_assignments ta
                           WHERE ta.transaction_id = t.id AND ta.coordinator_id = tc.id AND ta.brokerage_id = p_brokerage_id
                             AND ta.ended_at IS NULL))
     )
$$;
REVOKE ALL ON FUNCTION public.tc_assigned_to_transaction(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tc_assigned_to_transaction(uuid, uuid) TO authenticated, service_role;

ALTER POLICY transactions_brokerage_staff_read ON public.transactions
  USING (public.has_brokerage_access(brokerage_id)
         AND (public.can_read_brokerage_books() OR public.tc_assigned_to_transaction(id, brokerage_id)));

COMMIT;
