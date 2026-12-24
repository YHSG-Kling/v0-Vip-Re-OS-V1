-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216030343 m1383_a_transaction_commission_is_written_by_finance; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §15). — Wave 159
--
-- m1383 — A TRANSACTION'S COMMISSION LINES ARE WRITTEN BY FINANCE (R2A-08).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1383". No lane and no integrator applies it.
--
-- WHAT IS TRUE TODAY. LIVE READ 2026-12-07T21:20:09Z (pg_policies), 21:20:43Z (column grants), 21:20:56Z (table grants,
-- triggers), 21:21:14Z (row count), 21:25:04Z (CHECKs), 21:25:42Z (fingerprints); lane 159B2.
--   - trx_agent_transaction_commissions is FOR ALL, roles public: USING = the row's deal names the caller as agent, buyer agent
--     or seller agent; WITH CHECK = (brokerage_id = current_user_brokerage_id()) only — it never names the deal.
--   - trx_broker_transaction_commissions is FOR ALL, roles public: tenant AND current_user_type() in broker, admin,
--     super_admin, tc — for reads AND writes, tenant-wide.
--   - anon and authenticated hold table INSERT/UPDATE/DELETE on every column. No column default on brokerage_id, no trigger.
--     0 rows.
--   - So a deal's agent (or any tc) writes the commission lines — recipient, rate, calculated_amount, status='paid' — that
--     lib/commission/ledger-sync.ts and the reconcile read. The agent's WITH CHECK also lets a row be inserted onto any deal.
--   - Fingerprints:
--       trx_agent_transaction_commissions   ea9a9e01722eb81de6886ac2ae9696fb
--       trx_broker_transaction_commissions  ebd81ef9441d378ab165ac4c76777d17
--
-- WHAT THIS CHANGES. A policy's command cannot be altered, so each FOR ALL policy is dropped and re-created FOR SELECT — the
-- agent's USING byte for byte, the broker tier's USING with only the tc name narrowed to assigned deals (below) — and the writes
-- get their own three policies:
--   - trx_agent_transaction_commissions → FOR SELECT, same USING. The deal's agent keeps READING their deal's lines
--     (commission amounts are shown to the agent, CLAUDE.md §5).
--   - trx_broker_transaction_commissions → FOR SELECT. broker / admin and the dead `super_admin` name keep today's tenant-wide
--     read unchanged. The tenant-wide `tc` name is REPLACED by the assigned-deal arm m1348 uses (lane QS correction, 2026-12-15,
--     owner R6 ruling "a TC reaches only ASSIGNED deals", OC-5): a tc reads the lines of a deal only when an ACTIVE
--     transaction_coordinators row of its own user in the deal's tenant is the deal's coordinator_id or holds a transaction_assignments
--     row on it that has not ENDED (ended_at IS NULL — m1415). The first text re-created the tenant-wide tc read verbatim; under §5
--     ("never another agent's private payout") a tc reading every agent's commission lines in the tenant was the wider defect.
--     OWNER QUESTION left open: whether an assigned tc should read its deal's commission lines at all (§5); this text is strictly
--     narrower than today and the owner may drop the arm entirely.
--     APPLY ORDER: after m1415; step 0 refuses without it.
--   - transaction_commissions_finance_insert / _update / _delete: is_platform_admin() OR (the row's tenant AND
--     is_brokerage_finance_admin()); WITH CHECK also requires the row's deal to be a deal of the writer's tenant.
--   - anon loses INSERT, UPDATE and DELETE. authenticated keeps its grants (one role for every seat).
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, cmd, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'transaction_commissions' ORDER BY 1;       -- the two fingerprints above, ALL
--   SELECT count(*) FROM public.transaction_commissions;                                      -- 0 (record it)
--   SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments'
--      AND column_name = 'ended_at';                                                          -- 1 (m1415 applied first)
-- AFTER readback:
--   - POSITIVE: five policies — trx_agent_* now cmd SELECT with the SAME qual as before and no with_check; trx_broker_* cmd SELECT,
--     no with_check, its qual naming transaction_assignments and ended_at and no longer 'tc'::text in the ARRAY;
--     transaction_commissions_finance_insert / _update / _delete naming is_brokerage_finance_admin(); in a non-production
--     branch the finance door markCommissionPaid (service client) and a broker's session insert onto a deal of their tenant
--     succeed, and the deal's agent still reads the deal's lines.
--   - NEGATIVE: has_table_privilege('anon', 'public.transaction_commissions', 'INSERT') is false; signed in as the deal's agent
--     and as a tc, POST /rest/v1/transaction_commissions {"transaction_id":"<deal>","brokerage_id":"<tenant>", ...} is refused
--     42501 and PATCH ?id=eq.<line> {"status":"paid"} returns [].
--   - NEGATIVE (OC-5): as a tc seat with no active coordinator row, or whose only assignment row is ENDED,
--     SELECT count(*) FROM public.transaction_commissions;                                    -- 0
--   - POSITIVE (OC-5): as a tc whose active coordinator row is the coordinator_id of one test deal, the same count is that deal's
--     lines and no other deal's.
-- ROLLBACK (exact; restores the 2026-12-07 text):
--   BEGIN;
--   DROP POLICY IF EXISTS transaction_commissions_finance_delete ON public.transaction_commissions;
--   DROP POLICY IF EXISTS transaction_commissions_finance_update ON public.transaction_commissions;
--   DROP POLICY IF EXISTS transaction_commissions_finance_insert ON public.transaction_commissions;
--   DROP POLICY IF EXISTS trx_agent_transaction_commissions ON public.transaction_commissions;
--   CREATE POLICY trx_agent_transaction_commissions ON public.transaction_commissions FOR ALL TO public
--     USING ((transaction_id IN ( SELECT transactions.id FROM transactions WHERE ((transactions.agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid()))) OR (transactions.buyer_agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid()))) OR (transactions.seller_agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid())))))))
--     WITH CHECK ((brokerage_id = current_user_brokerage_id()));
--   DROP POLICY IF EXISTS trx_broker_transaction_commissions ON public.transaction_commissions;
--   CREATE POLICY trx_broker_transaction_commissions ON public.transaction_commissions FOR ALL TO public
--     USING (((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text]))))
--     WITH CHECK (((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text]))));
--   GRANT INSERT, UPDATE, DELETE ON public.transaction_commissions TO anon;
--   COMMIT;
--   (pg_policies shows the deparsed expression, not the characters typed. After a rollback, re-run the BEFORE SELECT: expect
--   the two BEFORE fingerprints; if either differs, compare the qual text with the 2026-12-07 text quoted above.)
--
-- RISK: 0 rows today. Writers: lane 159F1's list ($S/wave159/reports/159F1-money-writers.md, three rows re-verified by lane
--   159B2): 7 app writer rows on this table (its rows #1, #3, #4, #5, #10, #16, #17); 5 on the service client (not judged).
--   TWO run on the caller's session client (actingWriteContext) with NO finance gate in app/actions/transactions.ts and are
--   registered as code waiting on this packet:
--     - lib/application/transactions.ts:1264 addCommission — the deal's agent or a tc adding a line is refused 42501 after this
--       packet (the error is returned to the caller).
--     - lib/application/transactions.ts:1437 calculateCommissions — the recalculated amount is refused for the same seats (the
--       error is returned).
--   Lane 159F1 is moving both onto the deal-desk service context behind the finance tier, after which neither is judged here.

BEGIN;

-- Step 0 — refuse, changing nothing, unless m1415 has run: the tc arm below reads transaction_assignments.ended_at.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments'
                  AND column_name = 'ended_at') THEN
    RAISE EXCEPTION 'm1383 refused: transaction_assignments.ended_at is missing. Apply m1415 first.';
  END IF;
END $$;

DROP POLICY trx_agent_transaction_commissions ON public.transaction_commissions;
CREATE POLICY trx_agent_transaction_commissions ON public.transaction_commissions FOR SELECT TO public
  USING ((transaction_id IN ( SELECT transactions.id FROM transactions WHERE ((transactions.agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid()))) OR (transactions.buyer_agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid()))) OR (transactions.seller_agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid())))))));

DROP POLICY trx_broker_transaction_commissions ON public.transaction_commissions;
CREATE POLICY trx_broker_transaction_commissions ON public.transaction_commissions FOR SELECT TO public
  USING (brokerage_id = current_user_brokerage_id() and ((current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text])) or (current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false and ta.brokerage_id = current_user_brokerage_id() and ta.ended_at is null))))));

CREATE POLICY transaction_commissions_finance_insert ON public.transaction_commissions FOR INSERT TO authenticated
  WITH CHECK (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND is_brokerage_finance_admin() AND transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.brokerage_id = current_user_brokerage_id())));

CREATE POLICY transaction_commissions_finance_update ON public.transaction_commissions FOR UPDATE TO authenticated
  USING (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND is_brokerage_finance_admin()))
  WITH CHECK (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND is_brokerage_finance_admin() AND transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.brokerage_id = current_user_brokerage_id())));

CREATE POLICY transaction_commissions_finance_delete ON public.transaction_commissions FOR DELETE TO authenticated
  USING (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND is_brokerage_finance_admin()));

REVOKE INSERT, UPDATE, DELETE ON public.transaction_commissions FROM anon;

COMMIT;
