-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216030338 m1381_an_agent_does_not_mark_their_own_fee_paid; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §14). — Wave 159
--
-- m1381 — AN AGENT DOES NOT MARK THEIR OWN BROKERAGE FEE PAID, WAIVED OR SMALLER (R2A-14).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1381". No lane and no integrator applies it.
--
-- WHAT IS TRUE TODAY. LIVE READ 2026-12-07T21:20:09Z (pg_policies), 21:20:43Z (column grants), 21:20:56Z (table grants,
-- triggers), 21:21:14Z (row count), 21:25:04Z (CHECKs), 21:25:42Z (fingerprints); lane 159B2.
--   - agent_fee_charges_tenant_insert / _update / _delete = is_platform_admin() OR (has_brokerage_access(brokerage_id) AND
--     (is_brokerage_finance_admin() OR agent_id = current_user_agent_id())).
--   - anon and authenticated hold table INSERT/UPDATE/DELETE: status, paid_at, amount, agent_id, brokerage_id included.
--     One trigger, trg_agent_fee_charges_updated_at (BEFORE UPDATE, stamps updated_at only). 0 rows.
--   - So an agent PATCHes their own charge to status='paid' (or 'waived', or amount=0) around the finance doors
--     (app/actions/brokerage-fees.ts markChargePaid / waiveCharge), and getMyOpenCharges, the CDA outstanding-fee deduction and
--     the books all read it. An agent can also DELETE their own charge.
--   - Fingerprints:
--       agent_fee_charges_tenant_delete  087a40e840ca4ce707db125ab30ceda8
--       agent_fee_charges_tenant_insert  0377e8b4bb390fb7afb91cc87db55ebc
--       agent_fee_charges_tenant_select  3aad1fad3f23341041ff6ba9969f0594   (NOT changed)
--       agent_fee_charges_tenant_update  ed1a06b4f74361635fc9b0c0a7111e20
--
-- WHAT THIS CHANGES (policies keep names, commands and roles; no row moves):
--   - INSERT, UPDATE and DELETE: the finance seat only (is_brokerage_finance_admin(); CLAUDE.md §4 finance tier). The agent arm
--     is removed. WITH CHECK also requires the charged agent to be an agent of the writer's own tenant.
--   - anon loses INSERT, UPDATE and DELETE. authenticated keeps its grants (one role for every seat; the policy is the rule).
--   - SELECT is unchanged: the agent still reads their own charges.
--   - No column stays writable by the charged agent: no agent-side door writes this table (see RISK).
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'agent_fee_charges' ORDER BY 1;              -- the four fingerprints above
--   SELECT has_table_privilege('anon', 'public.agent_fee_charges', 'UPDATE');               -- true
--   SELECT count(*) FROM public.agent_fee_charges;                                           -- 0 (record it)
-- AFTER readback:
--   - POSITIVE: _select's fingerprint unchanged; the three changed policies name is_brokerage_finance_admin() and not
--     current_user_agent_id(); has_table_privilege('authenticated', 'public.agent_fee_charges', 'UPDATE') is still true; in a
--     non-production branch the broker's markChargePaid door still marks a charge paid.
--   - NEGATIVE: has_table_privilege('anon', 'public.agent_fee_charges', 'UPDATE') is false; signed in as the charged agent,
--     PATCH /rest/v1/agent_fee_charges?id=eq.<charge> {"status":"paid","paid_at":"now()"} returns [] (zero rows — refused), and
--     DELETE /rest/v1/agent_fee_charges?id=eq.<charge> returns [].
-- ROLLBACK (exact; restores the 2026-12-07 text):
--   BEGIN;
--   ALTER POLICY agent_fee_charges_tenant_insert ON public.agent_fee_charges
--     WITH CHECK ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id()))))));
--   ALTER POLICY agent_fee_charges_tenant_update ON public.agent_fee_charges
--     USING ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id()))))))
--     WITH CHECK ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id()))))));
--   ALTER POLICY agent_fee_charges_tenant_delete ON public.agent_fee_charges
--     USING ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id()))))));
--   GRANT INSERT, UPDATE, DELETE ON public.agent_fee_charges TO anon;
--   COMMIT;
--
-- RISK: none to a working door. Writers (stripped source, lane 159B2): 3 write sites, all on the service client —
--   app/actions/brokerage-fees.ts:327 (markChargePaid) and :354 (waiveCharge), lib/billing/brokerage-fee-charges.ts:83 (the cron
--   generator). Row security judges none of them. 0 rows today.

BEGIN;

ALTER POLICY agent_fee_charges_tenant_insert ON public.agent_fee_charges
  WITH CHECK (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin() AND agent_id IN (SELECT a.id FROM public.agents a WHERE a.brokerage_id = current_user_brokerage_id())));

ALTER POLICY agent_fee_charges_tenant_update ON public.agent_fee_charges
  USING (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin()))
  WITH CHECK (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin() AND agent_id IN (SELECT a.id FROM public.agents a WHERE a.brokerage_id = current_user_brokerage_id())));

ALTER POLICY agent_fee_charges_tenant_delete ON public.agent_fee_charges
  USING (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin()));

REVOKE INSERT, UPDATE, DELETE ON public.agent_fee_charges FROM anon;

COMMIT;
