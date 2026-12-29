-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216032308 m1348_three_more_deal_tables_take_a_row_only_onto_a_deal_the_writer_is_on; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §21). — Wave 159
--
-- m1348 — THREE MORE DEAL TABLES TAKE A ROW ONLY ONTO A DEAL THE WRITER IS ON (the §R.6 shape, outside the WAVE156 packet).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, Packet 2. No lane and no integrator applies it. It is meant to go WITH or AFTER
-- the WAVE156 §R.6 packet (docs/operations/WAVE156-R6-DEAL-TABLE-POLICY-PACKET.md). That packet is still HELD and is not
-- applied: LR04 re-read its BEFORE text unchanged on 2026-12-04. APPLY ORDER: after m1415 (transaction_assignments.ended_at);
-- step 0 refuses, changing nothing, without it.
--
-- WHAT IS TRUE TODAY. LR29 in $S/wave159/live/LIVE-READS-159B.md, read 2026-12-04 17:14 UTC.
--   - On closing_checklist_items, transaction_lenders and transaction_documents, the `trx_agent_<t>` WITH CHECK is the same
--     tenant-only text the WAVE156 packet fixes on five other tables: `(brokerage_id = current_user_brokerage_id())`.
--   - That CHECK never names the deal. Any signed-in seat with a tenant can therefore INSERT a row onto ANY transaction_id, a
--     contact or vendor seat included and another tenant's deal included. On UPDATE, a row the writer can see may be
--     re-pointed to any deal.
--   - RLS-ADJUDICATION.tsv marks the doors this reaches as NOT_CONFINED: rows 224 225 227 229 231 235 (transaction_documents)
--     and row 590 (transaction_lenders).
--   - Fingerprints (md5 of policyname||cmd||qual||with_check):
--       trx_agent_closing_checklist_items   661d0f78f20bd64963089c673ea40f33
--       trx_broker_closing_checklist_items  76197bd93fd6d36018d91562964de6e3
--       trx_agent_transaction_lenders       271508dc18a45b1cc2f6b389a0587258
--       trx_broker_transaction_lenders      5074ce042a7dfd95a86e70637b07db82
--       trx_agent_transaction_documents     83b4d9ad3621fe3d3ce9c85e2926b98f
--   - trx_broker_transaction_documents (92f84699…) is ALREADY deal-bound through document_staff_on_transaction() and is NOT
--     changed.
--
-- WHAT THIS CHANGES. The agent statements are the WAVE156 §R.6 text, applied to three more tables (one vocabulary,
-- CLAUDE.md §6). The broker statements follow it except for the OC-5 tc arm below.
--   - The agent policy's WITH CHECK also requires the row's deal to be in the writer's own brokerage and the writer to be an
--     agent ON it.
--   - The broker policy (checklist and lenders only) names the deal desk's brokerage tier: broker, broker_owner, broker_admin,
--     admin and compliance_officer. It drops the dead name super_admin, and on write it also requires the deal to be in the
--     tenant.
--   - A `tc` seat is NOT in that tier (owner correction OC-5, 2026-12-07: a transaction coordinator reaches only the deals
--     explicitly assigned to them — not tenant-wide, not refused outright). A tc reaches a row only when its deal names the tc,
--     the rule lib/auth/deal-work-ownership.ts already applies in code:
--       - transactions.coordinator_id → transaction_coordinators.user_id = auth.uid(), or
--       - a transaction_assignments row → transaction_coordinators.user_id = auth.uid().
--     The coordinator row must be ACTIVE (is_active is not false) and in the caller's tenant, and the assignment row in the
--     caller's tenant and NOT ENDED (ended_at is null, m1415) — exactly resolveAssignedWork / readLiveAssignmentRows
--     (lib/auth/agent-work-oversight.ts) and m1398's tc_assigned_to_transaction. Lane QS correction, 2026-12-15 (owner R6
--     ruling: a TC reaches only ASSIGNED deals): the first text admitted an inactive coordinator and an ended assignment.
--     Both tables are readable by every seat of their tenant (policies tc_brokerage and tca_brokerage, LR52 2026-12-07; after
--     m1399, tc_tenant_select and tca_tenant_select), so the arm can see the caller's own assignment.
--   - USING is unchanged on every agent policy, so nothing anyone can read today disappears.
--   - ALTER POLICY keeps each policy's name, command and roles. No row, grant or column is touched.
--
-- BEFORE readback (expect exactly the five fingerprints above; STOP if any differs):
--   SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename IN ('closing_checklist_items','transaction_lenders','transaction_documents')
--      AND policyname LIKE 'trx\_%' ORDER BY 1;
--   SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments'
--      AND column_name = 'ended_at';                                                     -- 1 (m1415 applied first)
-- AFTER readback (the same SELECT, with with_check):
--   - The three trx_agent_* with_checks name `transaction_id in (select t.id from public.transactions t where t.brokerage_id = …`.
--   - The two trx_broker_* policies name the five desk seats, and `tc` only inside the assigned-deal arm.
--   - trx_broker_transaction_documents still reads 92f8469918a08193d54504f9e9f52e33.
--   - Then, signed in as a contact seat and as a vendor seat of a test tenant, an INSERT into each table must be refused (42501).
--   - Signed in as a tc seat, an INSERT onto a deal assigned to that tc must succeed. An INSERT onto an unassigned deal of the
--     same tenant must be refused (42501), and the tc must read no checklist or lender row of an unassigned deal (OC-5).
--   - The same tc after its assignment row is ENDED (ended_at set, as lib/transactions/tc-pool.ts does on reassignment), and a tc
--     whose transaction_coordinators row is is_active = false: the INSERT onto that deal is refused (42501) and no row is read.
-- ROLLBACK (exact; restores the LR29 text):
--   BEGIN;
--   ALTER POLICY trx_agent_closing_checklist_items ON public.closing_checklist_items WITH CHECK (brokerage_id = current_user_brokerage_id());
--   ALTER POLICY trx_agent_transaction_lenders ON public.transaction_lenders WITH CHECK (brokerage_id = current_user_brokerage_id());
--   ALTER POLICY trx_agent_transaction_documents ON public.transaction_documents WITH CHECK (brokerage_id = current_user_brokerage_id());
--   ALTER POLICY trx_broker_closing_checklist_items ON public.closing_checklist_items
--     USING ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])))
--     WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])));
--   ALTER POLICY trx_broker_transaction_lenders ON public.transaction_lenders
--     USING ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])))
--     WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])));
--   COMMIT;
--   Rolling back reopens cross-tenant inserts. Do it only to undo a measured breakage, and re-apply the moment it is fixed.
--
-- RISK: these are policy-only changes, and no row moves. The team lead route stays in the application, as WAVE156 §3 says:
--   - A team lead writing onto a team member's deal goes through the gated server doors.
--   - transaction_documents keeps its led-team arm through document_staff_on_transaction.
--   - checklist and lender rows written by a team lead's own session client onto a member's deal are refused after this change.
--     They are refused today too, by USING, for any row they cannot already see.
--   - A deal-less transaction_documents row (transaction_id NULL) can no longer be inserted by a plain agent through
--     trx_agent. The broker policy still admits it for the deal desk's admins and tc. LR30 (2026-12-04) counted 0 deal-less
--     rows, 0 rows on transaction_documents, 1 on transaction_lenders and 0 on closing_checklist_items.
--   - OC-5: the tc seat loses tenant-wide reach on checklist and lender rows and keeps only its assigned deals. LR52
--     (2026-12-07) counted 1 tc seat, 0 transaction_coordinators rows, 0 transaction_assignments rows and 0 deals with a
--     coordinator. So today that seat reaches no checklist or lender row by its own session until a deal is assigned to it.
--     That is the owner's rule, not a lockout of a legitimate assignment.
--   - transaction_documents is NOT changed for tc here: trx_broker_transaction_documents goes through
--     document_staff_on_transaction(). The WAVE156 §R.6 packet still lists `tc` in its broker tier on five more deal tables;
--     that is the owner's held text and is flagged in docs/operations/WAVE159-OWNER-SQL-PACKETS.md, not edited here.

BEGIN;

-- Step 0 — refuse, changing nothing, unless m1415 has run. The coordinator arm reads transaction_assignments.ended_at: an ENDED
-- assignment admits nobody (lane QS correction 2026-12-15; owner R6 ruling — a coordinator reaches only the deals ASSIGNED to it).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments'
                  AND column_name = 'ended_at') THEN
    RAISE EXCEPTION 'm1348 refused: transaction_assignments.ended_at is missing. Apply m1415 first.';
  END IF;
END $$;

ALTER POLICY trx_agent_closing_checklist_items ON public.closing_checklist_items
  WITH CHECK (brokerage_id = current_user_brokerage_id() and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.buyer_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.seller_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()))));
ALTER POLICY trx_broker_closing_checklist_items ON public.closing_checklist_items
  USING (brokerage_id = current_user_brokerage_id() and (current_user_type() = any (array['broker','broker_owner','broker_admin','admin','compliance_officer']) or (current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false and ta.brokerage_id = current_user_brokerage_id() and ta.ended_at is null))))))
  WITH CHECK (brokerage_id = current_user_brokerage_id() and ((current_user_type() = any (array['broker','broker_owner','broker_admin','admin','compliance_officer']) and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id())) or (current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false and ta.brokerage_id = current_user_brokerage_id() and ta.ended_at is null))))));

ALTER POLICY trx_agent_transaction_lenders ON public.transaction_lenders
  WITH CHECK (brokerage_id = current_user_brokerage_id() and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.buyer_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.seller_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()))));
ALTER POLICY trx_broker_transaction_lenders ON public.transaction_lenders
  USING (brokerage_id = current_user_brokerage_id() and (current_user_type() = any (array['broker','broker_owner','broker_admin','admin','compliance_officer']) or (current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false and ta.brokerage_id = current_user_brokerage_id() and ta.ended_at is null))))))
  WITH CHECK (brokerage_id = current_user_brokerage_id() and ((current_user_type() = any (array['broker','broker_owner','broker_admin','admin','compliance_officer']) and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id())) or (current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false and ta.brokerage_id = current_user_brokerage_id() and ta.ended_at is null))))));

ALTER POLICY trx_agent_transaction_documents ON public.transaction_documents
  WITH CHECK (brokerage_id = current_user_brokerage_id() and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.buyer_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.seller_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()))));

COMMIT;
