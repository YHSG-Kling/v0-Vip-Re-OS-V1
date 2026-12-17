-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216032350 m1399_the_coordinator_roster_and_deal_assignments_are_written_by_admins; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §23). — Wave 159
-- Round Y, lane Y5 (gate G159-N12 — a coordinator cannot hand itself another coordinator's deal).
--
-- m1399 — THE COORDINATOR ROSTER AND DEAL ASSIGNMENTS ARE WRITTEN BY THE BROKERAGE'S ADMINS.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane and no integrator
-- applies it. One transaction. Independent of m1398.
--
-- WHY. LIVE READ LR52 (docs/operations/WAVE159-LIVE-SECURITY-READBACK.md, 2026-12-07T17:57:58Z): the two tables carry ONE policy
-- each — `transaction_assignments.tca_brokerage` and `transaction_coordinators.tc_brokerage`, both ALL, PERMISSIVE, `{public}`,
-- qual `(brokerage_id = current_user_brokerage_id())`. So ANY signed-in seat of a tenant — an agent, a coordinator, a contact
-- seat of the tenant — can INSERT a transaction_assignments row naming itself on any deal, or edit the roster, through PostgREST,
-- whatever the app's gate says. G159-N12: Jake Kennedy (a coordinator) could take Gerald Key's unassigned deal by writing one row.
-- The app now assigns only through lib/transactions/tc-pool.ts (authorizeTcAssigner → writeCoordinatorAssignment, service client),
-- and the roster's own page writes behind isAdminOrBroker (TENANT_ADMIN_USER_TYPES) — public.is_brokerage_admin() is that
-- roster's SQL mirror (m602), so the database and the app now agree on who writes.
-- LR52 counts: 0 coordinators, 0 assignments — no row is orphaned or hidden by this change.
--
-- THE RULE: every seat of the tenant still READS both tables (the deal page names its coordinator; the coordinator finds its own
-- row). Only a brokerage admin of the row's tenant (is_brokerage_admin()) INSERTs, UPDATEs or DELETEs. The service role is
-- unaffected (RLS does not bind it): the pool sweep and seat provisioning (lib/kernel/users.ts) keep working.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT tablename, policyname, cmd, permissive, roles::text, qual, with_check FROM pg_policies
--    WHERE schemaname = 'public' AND tablename IN ('transaction_coordinators','transaction_assignments') ORDER BY 1, 2;
--     -- exactly 2 rows: tca_brokerage (ALL) and tc_brokerage (ALL), PERMISSIVE, {public}, qual AND with_check both
--     -- (brokerage_id = current_user_brokerage_id())  (re-read 2026-12-15, lane QS)
--   SELECT (SELECT count(*) FROM public.transaction_coordinators), (SELECT count(*) FROM public.transaction_assignments);   -- 0, 0
--
-- AFTER (the owner runs these):
--   The same pg_policies query — exactly 4 rows: tc_tenant_select (SELECT), tc_admin_write (ALL), tca_tenant_select (SELECT),
--   tca_admin_write (ALL); the two *_admin_write rows name is_brokerage_admin() in both USING and WITH CHECK.
--   Each of the following inside BEGIN … ROLLBACK, SET LOCAL ROLE authenticated, SET LOCAL request.jwt.claims for the seat:
--   NEGATIVE, as a tc seat: INSERT INTO public.transaction_assignments (transaction_id, coordinator_id, brokerage_id, is_primary)
--     VALUES ('<a deal of its tenant>', '<its own coordinator row>', '<its tenant>', true);   -- ERROR 42501 (row-level security)
--   NEGATIVE, as an agent seat: UPDATE public.transaction_coordinators SET max_active_deals = 99 RETURNING id;   -- 0 rows
--   POSITIVE, as a tc seat: SELECT count(*) FROM public.transaction_coordinators WHERE user_id = auth.uid();   -- its own row (1)
--   POSITIVE, as a broker seat: the same INSERT as above, naming a coordinator of its tenant, RETURNING id;   -- 1 row
--
-- ROLLBACK (exact):
--   BEGIN;
--   DROP POLICY IF EXISTS tca_tenant_select ON public.transaction_assignments;
--   DROP POLICY IF EXISTS tca_admin_write ON public.transaction_assignments;
--   DROP POLICY IF EXISTS tc_tenant_select ON public.transaction_coordinators;
--   DROP POLICY IF EXISTS tc_admin_write ON public.transaction_coordinators;
--   CREATE POLICY tca_brokerage ON public.transaction_assignments FOR ALL USING (brokerage_id = public.current_user_brokerage_id())
--     WITH CHECK (brokerage_id = public.current_user_brokerage_id());
--   CREATE POLICY tc_brokerage ON public.transaction_coordinators FOR ALL USING (brokerage_id = public.current_user_brokerage_id())
--     WITH CHECK (brokerage_id = public.current_user_brokerage_id());
--   (Lane QS correction, 2026-12-15: the live read of 2026-12-15 shows BOTH policies carry
--   with_check (brokerage_id = current_user_brokerage_id()); the first rollback text omitted it, and a FOR ALL policy re-created
--   without WITH CHECK falls back to its USING — the same expression here, so the effect was equal, but the text now restores the
--   catalog byte-equivalent. After a rollback, the BEFORE query must again show qual AND with_check on both rows.)
--   COMMIT;
--
-- CODE PRECONDITION (session-client writers of the two tables; scanned by `rg` over app/ and lib/, 2026-12-09, this lane):
--   app/dashboard/settings/team/tc/tc-actions.ts — create / update / delete coordinator, unassign: SESSION client, behind
--     requireTcAdmin (isAdminOrBroker = TENANT_ADMIN_USER_TYPES = is_brokerage_admin()'s roster) → keeps working for those seats.
--   lib/transactions/tc-pool.ts — assign, demote, upsert: SERVICE client → unaffected.
--   lib/kernel/users.ts — seat provisioning inserts the coordinator row: SERVICE client → unaffected.
--   Nothing else writes either table. A seat the app already refuses is now refused by the database too.
--
-- RISK: a tenant admin whose admin-ness comes only from a role GRANT (user_role_assignments) passes is_brokerage_admin() (m466)
-- and the app's isAdminOrBroker reads users.user_type only — such a seat is refused by the app first; nothing new is admitted.

BEGIN;

-- Step 0 — refuse to run on a database that is not the one LR52 read.
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pg_policies
   WHERE schemaname = 'public' AND tablename IN ('transaction_coordinators','transaction_assignments');
  IF n <> 2 THEN
    RAISE EXCEPTION 'm1399: expected the 2 policies LR52 read on the coordinator tables, found % — re-read before applying; nothing changed', n;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'transaction_assignments' AND policyname = 'tca_brokerage')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'transaction_coordinators' AND policyname = 'tc_brokerage') THEN
    RAISE EXCEPTION 'm1399: tca_brokerage / tc_brokerage not found as LR52 read them; nothing changed';
  END IF;
END $$;

ALTER TABLE public.transaction_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_coordinators ENABLE ROW LEVEL SECURITY;

DROP POLICY tca_brokerage ON public.transaction_assignments;
CREATE POLICY tca_tenant_select ON public.transaction_assignments
  FOR SELECT TO authenticated
  USING (brokerage_id = public.current_user_brokerage_id());
CREATE POLICY tca_admin_write ON public.transaction_assignments
  FOR ALL TO authenticated
  USING (brokerage_id = public.current_user_brokerage_id() AND public.is_brokerage_admin())
  WITH CHECK (brokerage_id = public.current_user_brokerage_id() AND public.is_brokerage_admin());

DROP POLICY tc_brokerage ON public.transaction_coordinators;
CREATE POLICY tc_tenant_select ON public.transaction_coordinators
  FOR SELECT TO authenticated
  USING (brokerage_id = public.current_user_brokerage_id());
CREATE POLICY tc_admin_write ON public.transaction_coordinators
  FOR ALL TO authenticated
  USING (brokerage_id = public.current_user_brokerage_id() AND public.is_brokerage_admin())
  WITH CHECK (brokerage_id = public.current_user_brokerage_id() AND public.is_brokerage_admin());

COMMIT;
