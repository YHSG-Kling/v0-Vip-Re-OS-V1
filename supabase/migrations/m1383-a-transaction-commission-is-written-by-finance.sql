-- OWNER SQL PACKET — NOT APPLIED — Wave 159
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
-- WHAT THIS CHANGES. A policy's command cannot be altered, so each FOR ALL policy is dropped and re-created FOR SELECT with
-- its USING text byte for byte (every read anyone has today stays), and the writes get their own three policies:
--   - trx_agent_transaction_commissions → FOR SELECT, same USING. The deal's agent keeps READING their deal's lines
--     (commission amounts are shown to the agent, CLAUDE.md §5).
--   - trx_broker_transaction_commissions → FOR SELECT, same USING. Its tenant-wide `tc` and dead `super_admin` names are left
--     exactly as they read today (narrowing tc's READ is the OC-5 question, not this packet's; see the packets document).
--   - transaction_commissions_finance_insert / _update / _delete: is_platform_admin() OR (the row's tenant AND
--     is_brokerage_finance_admin()); WITH CHECK also requires the row's deal to be a deal of the writer's tenant.
--   - anon loses INSERT, UPDATE and DELETE. authenticated keeps its grants (one role for every seat).
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, cmd, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'transaction_commissions' ORDER BY 1;       -- the two fingerprints above, ALL
--   SELECT count(*) FROM public.transaction_commissions;                                      -- 0 (record it)
-- AFTER readback:
--   - POSITIVE: five policies — trx_agent_* and trx_broker_* now cmd SELECT with the SAME qual as before and no with_check;
--     transaction_commissions_finance_insert / _update / _delete naming is_brokerage_finance_admin(); in a non-production
--     branch the finance door markCommissionPaid (service client) and a broker's session insert onto a deal of their tenant
--     succeed, and the deal's agent still reads the deal's lines.
--   - NEGATIVE: has_table_privilege('anon', 'public.transaction_commissions', 'INSERT') is false; signed in as the deal's agent
--     and as a tc, POST /rest/v1/transaction_commissions {"transaction_id":"<deal>","brokerage_id":"<tenant>", ...} is refused
--     42501 and PATCH ?id=eq.<line> {"status":"paid"} returns [].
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

DROP POLICY trx_agent_transaction_commissions ON public.transaction_commissions;
CREATE POLICY trx_agent_transaction_commissions ON public.transaction_commissions FOR SELECT TO public
  USING ((transaction_id IN ( SELECT transactions.id FROM transactions WHERE ((transactions.agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid()))) OR (transactions.buyer_agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid()))) OR (transactions.seller_agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid())))))));

DROP POLICY trx_broker_transaction_commissions ON public.transaction_commissions;
CREATE POLICY trx_broker_transaction_commissions ON public.transaction_commissions FOR SELECT TO public
  USING (((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text]))));

CREATE POLICY transaction_commissions_finance_insert ON public.transaction_commissions FOR INSERT TO authenticated
  WITH CHECK (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND is_brokerage_finance_admin() AND transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.brokerage_id = current_user_brokerage_id())));

CREATE POLICY transaction_commissions_finance_update ON public.transaction_commissions FOR UPDATE TO authenticated
  USING (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND is_brokerage_finance_admin()))
  WITH CHECK (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND is_brokerage_finance_admin() AND transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.brokerage_id = current_user_brokerage_id())));

CREATE POLICY transaction_commissions_finance_delete ON public.transaction_commissions FOR DELETE TO authenticated
  USING (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND is_brokerage_finance_admin()));

REVOKE INSERT, UPDATE, DELETE ON public.transaction_commissions FROM anon;

COMMIT;
