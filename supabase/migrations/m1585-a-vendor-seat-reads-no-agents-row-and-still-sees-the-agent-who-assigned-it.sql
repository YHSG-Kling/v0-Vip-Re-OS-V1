-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqrs/REVIEW-independent.md: APPLY after the vendor portals' agent card moved behind the gate) — ledger 20261216170253 m1585_a_vendor_seat_reads_no_agents_row_and_still_sees_the_agent_who_assigned_it; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe are kept outside git (round QZ evidence 12-policy-residue-applied.md). — Wave 159
--
-- m1585 — A VENDOR SEAT READS NO AGENTS ROW; IT STILL SEES THE AGENT WHO ASSIGNED IT (wave 159 round QZ, lane SQ-RS; m1565
-- independent review finding F7 (c)).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane applies it. ONE
-- TRANSACTION. APPLY ORDER: AFTER m1583 (step 0 refuses until vendor_bookings_vendor_read_own reads m1583's text), because the
-- helper below states m1583's rule for its booker arm.
--
-- THE FINDING. agents_read_brokerage admits every seat whose users.user_type is in a 13-name list to EVERY agents row of its
-- tenant, and the list names 'vendor' (and 'lender', which is no user type at all — CLAUDE.md §4, m603). public.agents carries
-- commission_split, transaction_fee, desk_fee, ytd_gci and the rest of an agent's money. CLAUDE.md §5: "Contacts, lenders and
-- vendors see no financials — only their own." The review saw it live: vendor seats read agents = 4.
--
-- WHO NEEDS IT (comment-stripped census of every `.from("agents")` in app/ lib/ services/ workflows/ components/ hooks/
-- supabase/functions, multi-line chains included: 1,014 sites): no vendor or lender session path reads agents. The vendor /
-- lender portals (app/vendor, app/lender, app/portal/vendor, app/actions/vendor-*.ts) read no agents row and embed none; the
-- vendor-facing helpers that touch agents (lib/kernel/vendors.ts, lib/agents/vendor-loop-producer.ts,
-- lib/vendor-governance/attribution.ts, lib/vendors/vendor-scope.ts) use the service client; app/actions/vendor-marketplace.ts
-- getAgentAssignedVendors reads the caller's OWN agents row (agents_read_own, unchanged).
--
-- THE ONE DEPENDENT: m1565's helper vendor_seat_counterpart_user_ids() copied agents_read_brokerage's list VERBATIM so a vendor
-- seat's users read would keep m964's rule — "the assigned / booking agent for a non-staff seat". Dropping 'vendor' from the
-- policy would silently drop the ASSIGNING agent from what a vendor may see of users. So the helper is restated: the booker arm
-- takes m1583's tenant pin, and the assigner arm pins the assigning agent's tenant directly instead of re-running agents RLS.
-- The users rows a vendor seat reads are the same before and after (users_same_brokerage_select already pins the users row to
-- the seat's tenant); the proof shows it.
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; lane SQ-RS evidence 10-sqrs.md §m1585):
--   LR-RS16 agents_read_brokerage SELECT {public} md5(qual) b3e6f364963c59a3c878a9879392b50b; agents_read_own SELECT {public}
--           (user_id = auth.uid()). authenticated holds table SELECT on public.agents. agents rows: 4 in b0…01, 1 in 231f4e64….
--   LR-RS17 vendor_seat_counterpart_user_ids(): md5(pg_get_functiondef) c40cdc3014f45208f529722d4bd34775, md5(prosrc)
--           662b05ceca4954ed64ea57c83a8282b2 (= m1565's body), ACL postgres / authenticated / service_role EXECUTE.
--   LR-RS18 users_same_brokerage_select (m1565, in the ledger as 20261216064022) calls the helper only under
--           `brokerage_id = current_user_brokerage_id()`.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'agents' AND policyname = 'agents_read_brokerage';
--   SELECT md5(pg_get_functiondef('public.vendor_seat_counterpart_user_ids()'::regprocedure));
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block with demo rows, evidence 10-sqrs.md):
--   Positive: an agent and a broker of the tenant read the same agents rows as before; a vendor seat still reads its own users
--     row, the users row of the person who booked it and of the agent who assigned it in its tenant (same set as before).
--   Negative: a vendor seat reads 0 agents rows (it read every row of its tenant before); its helper no longer returns a booker
--     of another tenant.
--   Then: no cache regeneration (no table, column or CHECK changes).
--
-- ROLLBACK (exact; restores LR-RS16 / LR-RS17 — the helper body is m1565's, byte for byte). Run it BEFORE m1583's rollback:
--   BEGIN;
--   ALTER POLICY agents_read_brokerage ON public.agents
--     USING ((brokerage_id = public.current_user_brokerage_id()) AND (EXISTS ( SELECT 1 FROM public.users
--       WHERE ((users.id = auth.uid()) AND (users.user_type = ANY (ARRAY['agent'::text, 'broker'::text, 'broker_owner'::text,
--         'admin'::text, 'tc'::text, 'transaction_coordinator'::text, 'team_lead'::text, 'team_leader'::text, 'compliance_officer'::text,
--         'compliance_manager'::text, 'isa'::text, 'lender'::text, 'vendor'::text]))))));
--   CREATE OR REPLACE FUNCTION public.vendor_seat_counterpart_user_ids()
--   RETURNS SETOF uuid
--   LANGUAGE sql
--   STABLE
--   SECURITY DEFINER
--   SET search_path = ''
--   AS $fn$
--     -- the people who booked one of the caller's vendors (vendor_bookings_vendor_read_own admits every row asked for here)
--     SELECT vb.booked_by
--       FROM public.vendor_bookings vb
--      WHERE vb.booked_by IS NOT NULL
--        AND vb.vendor_id IN (SELECT ura.vendor_id FROM public.user_role_assignments ura
--                              WHERE ura.user_id = auth.uid() AND ura.vendor_id IS NOT NULL)
--     UNION
--     -- the agents who assigned one of the caller's vendors, under the read policies the caller read those two tables through
--     SELECT a.user_id
--       FROM public.vendor_assignments va
--       JOIN public.agents a ON a.id = va.assigned_by_agent_id
--      WHERE va.vendor_id IN (SELECT ura.vendor_id FROM public.user_role_assignments ura
--                              WHERE ura.user_id = auth.uid() AND ura.vendor_id IS NOT NULL)
--        -- vendor_assignments_tenant_select, verbatim
--        AND va.brokerage_id = public.current_user_brokerage_id()
--        AND (public.is_tenant_staff_seat() OR public.is_current_user_vendor(va.vendor_id))
--        -- agents_read_own OR agents_read_brokerage, verbatim
--        AND (a.user_id = auth.uid()
--             OR (a.brokerage_id = public.current_user_brokerage_id()
--                 AND EXISTS (SELECT 1 FROM public.users me
--                              WHERE me.id = auth.uid()
--                                AND me.user_type = ANY (ARRAY['agent', 'broker', 'broker_owner', 'admin', 'tc', 'transaction_coordinator',
--                                                              'team_lead', 'team_leader', 'compliance_officer', 'compliance_manager',
--                                                              'isa', 'lender', 'vendor']))))
--   $fn$;
--   COMMENT ON FUNCTION public.vendor_seat_counterpart_user_ids() IS
--     'm1565: the users a vendor seat works with (the bookers and assigning agents of its vendors), read without RLS under the exact '
--     'filters the caller''s own read policies applied, so users_same_brokerage_select no longer loops back into users (42P17).';
--   COMMIT;
--
-- CLOSES: F7 (c).

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'agents'
        AND policyname = 'agents_read_brokerage') IS DISTINCT FROM 'b3e6f364963c59a3c878a9879392b50b' THEN
    RAISE EXCEPTION 'm1585 refused: agents_read_brokerage is not the LR-RS16 text (drift, or already run).';
  END IF;
  IF md5(pg_get_functiondef('public.vendor_seat_counterpart_user_ids()'::regprocedure)) <> 'c40cdc3014f45208f529722d4bd34775' THEN
    RAISE EXCEPTION 'm1585 refused: vendor_seat_counterpart_user_ids is not m1565''s text (drift, or already run).';
  END IF;
  IF (SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendor_bookings'
        AND policyname = 'vendor_bookings_vendor_read_own') IS DISTINCT FROM 'ba80dc7c5436ddc2ec22a61f556f2cc3' THEN
    RAISE EXCEPTION 'm1585 refused: m1583 is not in force (vendor_bookings_vendor_read_own still has no tenant predicate). Run m1583 first.';
  END IF;
END $$;

BEGIN;

ALTER POLICY agents_read_brokerage ON public.agents
  USING ((brokerage_id = public.current_user_brokerage_id()) AND (EXISTS ( SELECT 1 FROM public.users
    WHERE ((users.id = auth.uid()) AND (users.user_type = ANY (ARRAY['agent'::text, 'broker'::text, 'broker_owner'::text,
      'admin'::text, 'tc'::text, 'transaction_coordinator'::text, 'team_lead'::text, 'team_leader'::text, 'compliance_officer'::text,
      'compliance_manager'::text, 'isa'::text]))))));

CREATE OR REPLACE FUNCTION public.vendor_seat_counterpart_user_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  -- the people who booked one of the caller's vendors IN THE CALLER'S TENANT (vendor_bookings_vendor_read_own, m1583)
  SELECT vb.booked_by
    FROM public.vendor_bookings vb
   WHERE vb.booked_by IS NOT NULL
     AND vb.vendor_id IN (SELECT ura.vendor_id FROM public.user_role_assignments ura
                           WHERE ura.user_id = auth.uid() AND ura.vendor_id IS NOT NULL)
     AND vb.brokerage_id = public.current_user_brokerage_id()
  UNION
  -- the agents of the caller's tenant who assigned one of the caller's vendors (m964's rule: the ASSIGNING agent)
  SELECT a.user_id
    FROM public.vendor_assignments va
    JOIN public.agents a ON a.id = va.assigned_by_agent_id
   WHERE va.vendor_id IN (SELECT ura.vendor_id FROM public.user_role_assignments ura
                           WHERE ura.user_id = auth.uid() AND ura.vendor_id IS NOT NULL)
     -- vendor_assignments_tenant_select, verbatim
     AND va.brokerage_id = public.current_user_brokerage_id()
     AND (public.is_tenant_staff_seat() OR public.is_current_user_vendor(va.vendor_id))
     -- the assigning agent's own tenant, pinned directly: m1585 took vendor seats out of agents_read_brokerage (a vendor
     -- reads no agents row, CLAUDE.md §5), and the users row this answers is the assigning agent's, not an agents row
     AND a.brokerage_id = public.current_user_brokerage_id()
$fn$;

COMMENT ON FUNCTION public.vendor_seat_counterpart_user_ids() IS
  'm1565, narrowed by m1585: the users a vendor seat works with inside its own tenant (the bookers and the assigning agents of '
  'its vendors), read without RLS so users_same_brokerage_select never loops back into users (42P17).';

COMMIT;
