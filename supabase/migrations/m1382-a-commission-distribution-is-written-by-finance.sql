-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025841 m1382_a_commission_distribution_is_written_by_finance; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §7). — Wave 159
--
-- m1382 — A COMMISSION DISTRIBUTION (WHO GETS PAID, HOW MUCH) IS WRITTEN BY FINANCE (R2A-15).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1382". No lane and no integrator applies it.
--
-- WHAT IS TRUE TODAY. LIVE READ 2026-12-07T21:20:09Z (pg_policies), 21:20:34Z (is_tenant_staff body), 21:20:43Z (column
-- grants), 21:20:56Z (table grants, triggers), 21:21:14Z (row count), 21:21:24Z (trigger body), 21:25:42Z (fingerprints);
-- lane 159B2.
--   - commission_distributions_tenant_insert / _update / _delete = is_platform_admin() OR (has_brokerage_access(brokerage_id)
--     AND is_tenant_staff()). is_tenant_staff() is true for admin, broker, broker_owner, broker_admin, agent, team_lead,
--     team_leader, tc, transaction_coordinator, coordinator, isa, compliance_officer, system.
--   - anon and authenticated hold table INSERT/UPDATE/DELETE: agent_id, brokerage_id, distribution_type, paid_at,
--     referral_partner_id, status, calculated_amount included. One trigger, commission_distribution_posted_is_append_only
--     (BEFORE UPDATE OR DELETE: refuses changing or deleting a row once status = 'paid'). 0 rows.
--   - So any agent, ISA or TC can insert a 'referral' or 'team_member' payee row on ANY deal of the tenant naming themselves or
--     a partner, or zero / delete the real payee while it is still pending — and the CDA disburse instruction
--     (app/actions/cda-portal.ts), settlement-ledger.ts, reconcile-tracking.ts, agent-concession.ts and commission-term-change.ts
--     read it as a payee.
--   - Fingerprints:
--       commission_distributions_tenant_delete  95c5a9a461642e0c6714ea25ff09a43e
--       commission_distributions_tenant_insert  bd7fe3c4bd2e8c0b174cdd57c41cbed3
--       commission_distributions_tenant_select  8dc2c265ea46fc79eab6c08dd8cf5c80   (NOT changed)
--       commission_distributions_tenant_update  e006930b3d1f2d016de871904c47afc1
--
-- WHAT THIS CHANGES (policies keep names, commands and roles; no row moves; the append-only trigger is untouched):
--   - INSERT, UPDATE and DELETE: the finance seat only, is_brokerage_finance_admin() (CLAUDE.md §4: the brokerage's books are
--     kept by admin, broker, broker_admin, broker_owner — not team_lead, not compliance_officer, who reads the books and never
--     keeps them).
--   - WITH CHECK also requires the row's deal (when it names one) to be a deal of the writer's tenant and its agent (when it
--     names one) to be an agent of the writer's tenant, so a row cannot be moved to another tenant's deal or agent.
--   - anon loses INSERT, UPDATE and DELETE. authenticated keeps its grants (one role for every seat).
--   - SELECT is unchanged.
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'commission_distributions' ORDER BY 1;      -- the four fingerprints above
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.commission_distributions'::regclass AND NOT tgisinternal;
--                                                                -- commission_distribution_posted_is_append_only, alone
--   SELECT count(*) FROM public.commission_distributions;                                    -- 0 (record it)
-- AFTER readback:
--   - POSITIVE: _select's fingerprint and the trigger are unchanged; the three changed policies name
--     is_brokerage_finance_admin() and not is_tenant_staff(); in a non-production branch the finance doors (service client)
--     still write distributions, and a broker's session insert onto a deal of their tenant succeeds.
--   - NEGATIVE: has_table_privilege('anon', 'public.commission_distributions', 'INSERT') is false; signed in as an agent, an
--     ISA and a TC, POST /rest/v1/commission_distributions {"transaction_id":"<deal>","brokerage_id":"<tenant>",
--     "distribution_type":"referral", ...} is refused 42501, and PATCH ?id=eq.<pending row> {"calculated_amount":0} returns [].
-- ROLLBACK (exact; restores the 2026-12-07 text):
--   BEGIN;
--   ALTER POLICY commission_distributions_tenant_insert ON public.commission_distributions
--     WITH CHECK ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_tenant_staff())));
--   ALTER POLICY commission_distributions_tenant_update ON public.commission_distributions
--     USING ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_tenant_staff())))
--     WITH CHECK ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_tenant_staff())));
--   ALTER POLICY commission_distributions_tenant_delete ON public.commission_distributions
--     USING ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_tenant_staff())));
--   GRANT INSERT, UPDATE, DELETE ON public.commission_distributions TO anon;
--   COMMIT;
--
-- RISK: 0 rows today. Writers: lane 159F1's list ($S/wave159/reports/159F1-money-writers.md, three rows re-verified by lane
--   159B2): 11 app writer rows on this table (its rows #2, #6–#9, #11–#15, #18); 9 on the service client (not judged). TWO run on the caller's session client and are
--   registered as code waiting on this packet:
--     - lib/application/transactions.ts:1396 calculateCommissions (actingWriteContext) inserts the distributions for any seat
--       app/actions/transactions.ts lets through (no finance gate there) and SWALLOWS a refusal. After this packet a non-finance
--       seat's run writes no distribution and says nothing. Lane 159F1 is moving it to the deal-desk service context.
--     - app/dashboard/transactions/[id]/cda/cda-workflow-client.tsx:958, the browser "mark agent paid" button, shown to broker,
--       admin and compliance_officer. A compliance officer's click is refused after this packet (the error is shown). The button
--       must be hidden from compliance_officer or route through the finance door (lib/commission/payment-tracker.ts).

BEGIN;

ALTER POLICY commission_distributions_tenant_insert ON public.commission_distributions
  WITH CHECK (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin() AND (transaction_id IS NULL OR transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.brokerage_id = current_user_brokerage_id())) AND (agent_id IS NULL OR agent_id IN (SELECT a.id FROM public.agents a WHERE a.brokerage_id = current_user_brokerage_id()))));

ALTER POLICY commission_distributions_tenant_update ON public.commission_distributions
  USING (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin()))
  WITH CHECK (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin() AND (transaction_id IS NULL OR transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.brokerage_id = current_user_brokerage_id())) AND (agent_id IS NULL OR agent_id IN (SELECT a.id FROM public.agents a WHERE a.brokerage_id = current_user_brokerage_id()))));

ALTER POLICY commission_distributions_tenant_delete ON public.commission_distributions
  USING (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin()));

REVOKE INSERT, UPDATE, DELETE ON public.commission_distributions FROM anon;

COMMIT;
