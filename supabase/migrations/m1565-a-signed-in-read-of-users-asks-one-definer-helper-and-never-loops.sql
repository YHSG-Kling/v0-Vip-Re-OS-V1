-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after its independent review (APPLY AS IS) — ledger 20261216064022 m1565_a_signed_in_read_of_users_asks_one_definer_helper_and_never_loops; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 06-m1565-applied.md). — Wave 159
-- round QZ, live-SQL lane (the P0 the N28 AFTER run found: round QZ evidence 02-applies.md §55, 03-n28-after.md)
-- m1565 — A SIGNED-IN READ OF USERS NO LONGER LOOPS BACK INTO USERS (42P17). THE USERS READ POLICY ASKS ONE DEFINER HELPER
--          FOR A VENDOR SEAT'S COUNTERPARTS INSTEAD OF READING FOUR TABLES AS THE CALLER. IT ADMITS EXACTLY THE SAME ROWS.
--
-- WHO RUNS IT: nobody yet. It runs only after the independent review the integrator ordered passes, and then by the integrator
-- through the Supabase MCP as postgres under the owner's written authorization of 2026-12-15 (§10), or by the owner in the
-- Supabase SQL editor of project hrvaqgvukzxfskkcrwbt as postgres. One transaction. Step 0 refuses the whole packet on drift.
--
-- WHY. users.users_same_brokerage_select (m964) reads vendor_bookings, user_role_assignments and vendor_assignments JOIN agents
-- AS THE CALLER, so their own read policies run inside it, and two of them read users again:
--   agents.agents_read_brokerage                       → EXISTS (SELECT 1 FROM users WHERE users.id = auth.uid() AND …)
--   user_role_assignments.user_role_assignments_select_brokerage → brokerage_id IN (SELECT users.brokerage_id FROM users …)
--   vendor_bookings.vendor_bookings_vendor_read_own    → user_role_assignments → its brokerage policy → users
-- PostgreSQL sees the loop when it plans the query and refuses with 42P17 "infinite recursion detected in policy for relation
-- users" before any row is judged, whichever arm would have matched. Every read policy that asks users for the caller's type
-- (contacts, listings, transactions, showing_requests, listing_agreements, agents …) inherits the loop. The N28 AFTER run of
-- 2026-12-16 measured it: 21 of 21 signed-in reads ERR on three product seats (agent …0005, admin …0001, broker …0002) over
-- users (own row), agents, contacts, listings, listing_agreements, transactions and showing_requests. It fails CLOSED, so no
-- row leaks, but every browser-session read of those tables breaks.
--
-- THE CHANGE. One SECURITY DEFINER helper, public.vendor_seat_counterpart_user_ids(): STABLE, search_path pinned to '', no
-- parameter (it answers for auth.uid() and nobody else), EXECUTE revoked from PUBLIC and anon and granted to authenticated.
-- It returns the two sets the policy used to compute inline: the people who booked one of the caller's vendors, and the agents
-- who assigned one of the caller's vendors. The policy keeps its name, command (SELECT), role ({authenticated}) and every other
-- arm; only the two inline subqueries become `id IN (SELECT public.vendor_seat_counterpart_user_ids())`. A definer function
-- owned by postgres reads its tables without RLS, so planning the users policy no longer reaches another policy that reads users.
--
-- WHY THE ADMITTED ROWS ARE EXACTLY THE SAME. Run as the caller, each inner read was filtered by that table's own SELECT
-- policies (live 2026-12-16, no RESTRICTIVE policy on any of the five tables). The helper keeps every filter that could drop a row:
--   · user_role_assignments: the subquery asks only for rows with user_id = auth.uid(); user_role_assignments_select_own admits
--     every one of them. No filter lost; none added.
--   · vendor_bookings: the subquery asks only for rows of the caller's vendors; vendor_bookings_vendor_read_own admits exactly
--     those (vb_brokerage only adds rows the subquery then discards). No filter lost; none added.
--   · vendor_assignments: its one SELECT policy, vendor_assignments_tenant_select, admits a row only when
--     brokerage_id = current_user_brokerage_id() AND (is_tenant_staff_seat() OR is_current_user_vendor(vendor_id)). Kept verbatim.
--   · agents: agents_read_own (user_id = auth.uid()) OR agents_read_brokerage (brokerage_id = current_user_brokerage_id() AND the
--     caller's own users row has one of its 13 types). Both kept verbatim. The one users row agents_read_brokerage reads is the
--     caller's own, which the users policy always admitted (id = auth.uid()), so reading it without RLS changes nothing.
-- Every helper the new text calls is SECURITY DEFINER and names its tables schema-qualified (public.users …), so each runs the
-- same under the helper's empty search_path.
--
-- LIVE DEFINITIONS READ 2026-12-16 (pg_policies / pg_get_functiondef). This is the rollback text.
--   users.users_same_brokerage_select — PERMISSIVE, SELECT, {authenticated}, md5(qual) 72ce6331db3522c67685c60223a832f3:
--     (is_platform_staff() OR (id = auth.uid()) OR ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat()) OR
--     ((brokerage_id = current_user_brokerage_id()) AND (is_own_agent_user_id(id) OR (id IN ( SELECT vb.booked_by
--        FROM vendor_bookings vb WHERE ((vb.booked_by IS NOT NULL) AND (vb.vendor_id IN ( SELECT ura.vendor_id
--        FROM user_role_assignments ura WHERE ((ura.user_id = auth.uid()) AND (ura.vendor_id IS NOT NULL))))))) OR (id IN ( SELECT
--        a.user_id FROM (vendor_assignments va JOIN agents a ON ((a.id = va.assigned_by_agent_id))) WHERE (va.vendor_id IN ( SELECT
--        ura.vendor_id FROM user_role_assignments ura WHERE ((ura.user_id = auth.uid()) AND (ura.vendor_id IS NOT NULL)))))))))
--   users."Users can update own row" — UPDATE, {authenticated}: (id = auth.uid()) / (id = auth.uid()). Not in the loop; untouched.
--   agents.agents_read_brokerage — SELECT, {public}: ((brokerage_id = current_user_brokerage_id()) AND (EXISTS ( SELECT 1 FROM users
--     WHERE ((users.id = auth.uid()) AND (users.user_type = ANY (ARRAY['agent','broker','broker_owner','admin','tc',
--     'transaction_coordinator','team_lead','team_leader','compliance_officer','compliance_manager','isa','lender','vendor']))))))
--   agents.agents_read_own — SELECT, {public}: (user_id = auth.uid())
--   user_role_assignments.user_role_assignments_select_brokerage — SELECT, {public}: (brokerage_id IN ( SELECT users.brokerage_id
--     FROM users WHERE ((users.id = auth.uid()) AND (users.user_type = ANY (ARRAY['admin','broker'])))))
--   user_role_assignments.user_role_assignments_select_own — SELECT, {public}: (user_id = auth.uid())
--   vendor_bookings.vb_brokerage — ALL, {public}: ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat())
--   vendor_bookings.vendor_bookings_vendor_read_own — SELECT, {public}: (vendor_id IN ( SELECT user_role_assignments.vendor_id
--     FROM user_role_assignments WHERE ((user_role_assignments.user_id = auth.uid()) AND (user_role_assignments.vendor_id IS NOT NULL))))
--   vendor_assignments.vendor_assignments_tenant_select — SELECT, {authenticated}: ((brokerage_id = current_user_brokerage_id())
--     AND (is_tenant_staff_seat() OR is_current_user_vendor(vendor_id)))
--   Functions (all STABLE SECURITY DEFINER, owner postgres; md5 of pg_get_functiondef):
--     current_user_brokerage_id() ca32e0e6ba3688065ebcfe698c69c4ac · current_user_type() cd8d4fdf2d3e76629281aa61a6f4ac24 ·
--     is_platform_staff() 69416ad96d0a5e56e86e69838c0c9021 · is_tenant_staff_seat() 2b60c02d645d311bbafa0c2377e70b7d ·
--     is_own_agent_user_id(uuid) a6c3b4583dff3d87e4423e0ec576cf5c · is_current_user_vendor(uuid) 5830c22fa3308b284b6e310dcca8c7c1.
--     current_user_brokerage_id() and current_user_type() pin no search_path, but their bodies name public.users and auth.uid().
--   public.vendor_seat_counterpart_user_ids() does not exist.
--   Tables users, agents, user_role_assignments, vendor_bookings, vendor_assignments: owner postgres, RLS on, not FORCED.
--
-- BEFORE (read only):
--   1. SELECT policyname, cmd, roles, md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users' ORDER BY 1;
--      → "Users can update own row" UPDATE {authenticated}; users_same_brokerage_select SELECT {authenticated} 72ce6331db3522c67685c60223a832f3.
--   2. SELECT to_regprocedure('public.vendor_seat_counterpart_user_ids()');                                        → NULL
--   3. As a signed-in seat, inside BEGIN … ROLLBACK:
--        SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims', '{"sub":"<a product seat id>"}', true);
--        SELECT count(*) FROM public.users WHERE id = auth.uid();       → ERROR 42P17 (this packet's reason)

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users'
        AND policyname = 'users_same_brokerage_select' AND cmd = 'SELECT' AND permissive = 'PERMISSIVE'
        AND roles = '{authenticated}'::name[]) IS DISTINCT FROM '72ce6331db3522c67685c60223a832f3' THEN
    RAISE EXCEPTION 'm1565 refused: users.users_same_brokerage_select is not the m964 text this packet was proven against (drift).';
  END IF;
  IF to_regprocedure('public.vendor_seat_counterpart_user_ids()') IS NOT NULL THEN
    RAISE EXCEPTION 'm1565 refused: public.vendor_seat_counterpart_user_ids() already exists.';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
        AND p.oid IN (to_regprocedure('public.current_user_brokerage_id()'), to_regprocedure('public.is_platform_staff()'),
                      to_regprocedure('public.is_tenant_staff_seat()'), to_regprocedure('public.is_own_agent_user_id(uuid)'),
                      to_regprocedure('public.is_current_user_vendor(uuid)'))) <> 5 THEN
    RAISE EXCEPTION 'm1565 refused: a helper the policy calls is missing or is not SECURITY DEFINER.';
  END IF;
END $$;

BEGIN;

CREATE FUNCTION public.vendor_seat_counterpart_user_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  -- the people who booked one of the caller's vendors (vendor_bookings_vendor_read_own admits every row asked for here)
  SELECT vb.booked_by
    FROM public.vendor_bookings vb
   WHERE vb.booked_by IS NOT NULL
     AND vb.vendor_id IN (SELECT ura.vendor_id FROM public.user_role_assignments ura
                           WHERE ura.user_id = auth.uid() AND ura.vendor_id IS NOT NULL)
  UNION
  -- the agents who assigned one of the caller's vendors, under the read policies the caller read those two tables through
  SELECT a.user_id
    FROM public.vendor_assignments va
    JOIN public.agents a ON a.id = va.assigned_by_agent_id
   WHERE va.vendor_id IN (SELECT ura.vendor_id FROM public.user_role_assignments ura
                           WHERE ura.user_id = auth.uid() AND ura.vendor_id IS NOT NULL)
     -- vendor_assignments_tenant_select, verbatim
     AND va.brokerage_id = public.current_user_brokerage_id()
     AND (public.is_tenant_staff_seat() OR public.is_current_user_vendor(va.vendor_id))
     -- agents_read_own OR agents_read_brokerage, verbatim
     AND (a.user_id = auth.uid()
          OR (a.brokerage_id = public.current_user_brokerage_id()
              AND EXISTS (SELECT 1 FROM public.users me
                           WHERE me.id = auth.uid()
                             AND me.user_type = ANY (ARRAY['agent', 'broker', 'broker_owner', 'admin', 'tc', 'transaction_coordinator',
                                                           'team_lead', 'team_leader', 'compliance_officer', 'compliance_manager',
                                                           'isa', 'lender', 'vendor']))))
$fn$;

COMMENT ON FUNCTION public.vendor_seat_counterpart_user_ids() IS
  'm1565: the users a vendor seat works with (the bookers and assigning agents of its vendors), read without RLS under the exact '
  'filters the caller''s own read policies applied, so users_same_brokerage_select no longer loops back into users (42P17).';

REVOKE ALL ON FUNCTION public.vendor_seat_counterpart_user_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vendor_seat_counterpart_user_ids() TO authenticated;

ALTER POLICY users_same_brokerage_select ON public.users
  USING (
    public.is_platform_staff()
    OR (id = auth.uid())
    OR ((brokerage_id = public.current_user_brokerage_id()) AND public.is_tenant_staff_seat())
    OR (
      (brokerage_id = public.current_user_brokerage_id())
      AND (
        -- a contact seat: the agent assigned to its own contact row(s)
        public.is_own_agent_user_id(id)
        -- a vendor seat: the people who booked or assigned its vendor company (m1565 helper, no policy loop)
        OR (id IN (SELECT public.vendor_seat_counterpart_user_ids()))
      )
    )
  );

COMMIT;

-- AFTER (read back; every probe inside BEGIN … ROLLBACK, so nothing persists):
--   Positive:
--     a. BEFORE query 1 → users_same_brokerage_select still SELECT {authenticated}, its qual now names
--        vendor_seat_counterpart_user_ids and no longer names vendor_bookings, vendor_assignments or agents.
--     b. BEFORE query 2 → the function; prosecdef = t, provolatile = 's', proconfig = {search_path=""}, pronargs = 0;
--        has_function_privilege('authenticated', 'public.vendor_seat_counterpart_user_ids()', 'EXECUTE') = t.
--     c. As each product seat (BEFORE query 3), each of users (own row → 1), agents, contacts, listings, listing_agreements,
--        transactions and showing_requests returns a count, not 42P17.
--     d. For EVERY users row taken as the seat: the ids the seat now reads from public.users equal the ids the m964 predicate,
--        evaluated verbatim as that seat with its inner reads under the caller's own RLS, admits. Same set, every seat.
--     e. A vendor seat with a booking and an assignment of its own vendor reads exactly its own row, the booker and the
--        assigning agent of its own tenant.
--   Negative:
--     f. has_function_privilege('anon', 'public.vendor_seat_counterpart_user_ids()', 'EXECUTE') = f.
--     g. A tenant-A seat reads 0 rows of tenant B in users, agents, contacts, listings, listing_agreements, transactions and
--        showing_requests, and updates or deletes 0 of tenant B's rows; tenant B's seat the same against tenant A.
--     h. An office-pinned broker with no tenant leadership grant reads, updates and deletes 0 contacts of a sibling office.
--     i. The vendor seat does not read a tenant-B person who booked, or a tenant-B agent who assigned, the same vendor.
--   Then the integrator: no cache regeneration (no table, column or CHECK changes); the function is packet-only schema.
--
-- ROLLBACK (exact; it restores the 42P17 loop, so it is for a wrong row set only):
--   BEGIN;
--   ALTER POLICY users_same_brokerage_select ON public.users USING (public.is_platform_staff() OR (id = auth.uid()) OR
--     ((brokerage_id = public.current_user_brokerage_id()) AND public.is_tenant_staff_seat()) OR ((brokerage_id =
--     public.current_user_brokerage_id()) AND (public.is_own_agent_user_id(id) OR (id IN ( SELECT vb.booked_by FROM
--     public.vendor_bookings vb WHERE ((vb.booked_by IS NOT NULL) AND (vb.vendor_id IN ( SELECT ura.vendor_id FROM
--     public.user_role_assignments ura WHERE ((ura.user_id = auth.uid()) AND (ura.vendor_id IS NOT NULL))))))) OR (id IN ( SELECT
--     a.user_id FROM (public.vendor_assignments va JOIN public.agents a ON ((a.id = va.assigned_by_agent_id))) WHERE (va.vendor_id
--     IN ( SELECT ura.vendor_id FROM public.user_role_assignments ura WHERE ((ura.user_id = auth.uid()) AND (ura.vendor_id IS NOT
--     NULL)))))))));
--   DROP FUNCTION public.vendor_seat_counterpart_user_ids();
--   COMMIT;
--   (The text is the LIVE DEFINITIONS qual above with each name schema-qualified; PostgreSQL stores the same expression.
--   After it, BEFORE query 1 reads md5(qual) 72ce6331db3522c67685c60223a832f3 again.)
--
-- BLIND SPOTS (published): the other read policies that ask users for the caller's type (agents_read_brokerage,
-- user_role_assignments_select_brokerage, contacts and listings policies) still read users as the caller. With this packet,
-- the users policy ends in definer helpers, so those reads end too. A FUTURE users policy that reads another table as the
-- caller would bring the loop back: put such a read in a definer helper. The proof's fixtures are demo rows written and rolled
-- back inside one transaction: live tenant A has no office, and live vendor tables hold 0 rows.
