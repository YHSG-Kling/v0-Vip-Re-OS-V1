-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025714 m1376_a_vendor_row_is_changed_only_by_tenant_staff; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §3). — Wave 159
--
-- m1376 — A VENDOR ROW IS CHANGED ONLY BY TENANT STAFF (lane 159B, review finding R2E-01, P0).
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
--
-- WHAT IS OPEN TODAY (LIVE READS LR72 2026-12-07T20:58:06Z, LR73 20:58:37Z, LR82 21:13:25Z, LR83 21:15:44Z, LR84 21:16:15Z,
-- LR86 21:17:03Z; catalog and counts only):
--   1. vendors_tenant_update (UPDATE, roles public, USING/WITH CHECK brokerage_id = current_user_brokerage_id()) and
--      vendors_tenant_delete (DELETE, roles public, same USING) carry NO seat predicate. vendors_tenant_insert does
--      (is_tenant_staff_seat()).
--   2. authenticated AND anon hold table-level INSERT/UPDATE/DELETE/TRUNCATE, so column UPDATE on every column (LR83: all 29).
--   3. No trigger on public.vendors, and no public function writes it (LR82).
--   So a vendor seat PATCHes its OWN row to access_level = the paid tenant-wide level, after which
--   vendor_has_contact_access() is true for every contact of the tenant and listVendorAssignedContactsAction
--   (app/actions/vendor-contact-access.ts) lists up to 500 of them; and any seat of the tenant (a client-portal seat
--   included) can do the same for any vendor, flip a paid placement, re-categorise a vendor as a lender, or delete it.
--
-- is_tenant_staff_seat() (LR86) admits users.user_type IN agent, isa, tc, team_lead, broker, broker_admin, broker_owner,
-- admin, compliance_officer, title_agent, support, superadmin. It does NOT admit vendor or contact seats. ('title_agent' left
-- the user_type CHECK in m307 and no live row is 'superadmin' — both are dead arms of that function, not widened here.)
--
-- DECISION — does a vendor keep UPDATE on its own profile? NO, not through REST. No code path lets a vendor seat edit its
-- vendors row (census: 19 writers, every one on the service client or the agent-side rating rollup), and the vendor's
-- self-described profile lives in vendor_marketplace_profiles. A vendor-profile editor, when one is built, is a server door.
--
-- THE ONE LIST. `privileged` below is the only copy of the vendors columns no signed-in user may change; the GRANT UPDATE
-- list is the staff-curation columns. scripts/wave159-b-guard.ts checks the two lists are disjoint and together are exactly
-- the table's columns in scripts/schema-snapshot.ts. vendors.sponsor_location_id (m1365, a staged packet) is in neither: with
-- the table-level grant gone it is granted to no end user, whichever of m1365 / m1376 lands first.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.vendors'::regclass AND NOT tgisinternal;                       -- 0
--   SELECT policyname, cmd, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendors' ORDER BY 1;          -- 4 rows (LR84)
--   SELECT has_column_privilege('authenticated', 'public.vendors', 'access_level', 'UPDATE'),
--          has_column_privilege('anon', 'public.vendors', 'access_level', 'UPDATE');                                     -- t, t
--   SELECT access_level, count(*) FROM public.vendors GROUP BY 1;                                                         -- transaction_only 1 (LR75)
-- Rows this packet changes: 0 (it changes policies, grants and adds a trigger; it writes no row).

BEGIN;

CREATE OR REPLACE FUNCTION public.vendors_privileged_columns_are_server_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  privileged constant text[] := ARRAY['id', 'created_at', 'brokerage_id', 'category', 'access_level', 'access_expires_at', 'status', 'ai_verification_score', 'verification_flags', 'verified_at', 'verified_by', 'compliance_credentials', 'invited_by_user_id', 'invited_by_team_id', 'team_id', 'platform_vendor_id', 'preferred', 'display_priority', 'visible_in_portal'];
  claim_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                              (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role');
  col text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') AND coalesce(claim_role, '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  FOREACH col IN ARRAY privileged LOOP
    IF (to_jsonb(NEW) -> col) IS DISTINCT FROM (to_jsonb(OLD) -> col) THEN
      RAISE EXCEPTION 'vendors.% is changed only by the brokerage through its vendor door (access, placement, verification).', col
        USING ERRCODE = '42501';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS vendors_privileged_columns_are_server_only ON public.vendors;
CREATE TRIGGER vendors_privileged_columns_are_server_only
  BEFORE UPDATE ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION public.vendors_privileged_columns_are_server_only();

-- Only tenant staff of the vendor's tenant change or delete a vendor row.
ALTER POLICY vendors_tenant_update ON public.vendors
  USING ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat())
  WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat());
ALTER POLICY vendors_tenant_delete ON public.vendors
  USING ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat());

-- Grants. A column-level REVOKE does nothing while a table-level grant stands, so the table grants go and the curation
-- columns come back by name. Anon writes nothing. Staff may still create a vendor naming its tenant and category (the
-- insert policy pins the tenant); access_level and status then take their defaults (transaction_only, active, LR83).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.vendors FROM anon;
REVOKE INSERT, UPDATE, TRUNCATE ON public.vendors FROM authenticated;
GRANT UPDATE (name, email, phone, website, rating, notes, updated_at, estimated_turnaround_days, audience_tags, stage_tags) ON public.vendors TO authenticated;
GRANT INSERT (name, category, brokerage_id, email, phone, website, rating, notes, updated_at, estimated_turnaround_days, audience_tags, stage_tags) ON public.vendors TO authenticated;

COMMIT;

-- AFTER (the owner runs these):
--   SELECT policyname, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendors' AND cmd IN ('UPDATE','DELETE');  -- both name is_tenant_staff_seat()
--   SELECT has_column_privilege('authenticated', 'public.vendors', 'access_level', 'UPDATE'),
--          has_column_privilege('authenticated', 'public.vendors', 'notes', 'UPDATE'),
--          has_table_privilege('anon', 'public.vendors', 'UPDATE');                                                      -- f, t, f
--   POSITIVE, signed in as a test agent of the vendor's tenant (SET LOCAL ROLE authenticated + request.jwt.claims sub/role,
--     BEGIN … ROLLBACK): UPDATE public.vendors SET notes = notes WHERE id = '<test vendor>';                            -- 1 row
--   POSITIVE, as service_role (BEGIN … ROLLBACK): UPDATE public.vendors SET access_level = access_level WHERE id = '<test vendor>';  -- 1 row
--   NEGATIVE, as the vendor's own seat: UPDATE public.vendors SET access_level = 'brokerage_full_access' WHERE id = '<its vendor>';  -- 42501
--   NEGATIVE, as the vendor's own seat: UPDATE public.vendors SET notes = 'x' WHERE id = '<its vendor>';                 -- 0 rows (not staff)
--   NEGATIVE, as a test agent: UPDATE public.vendors SET preferred = true WHERE id = '<test vendor>';                    -- 42501
--   NEGATIVE, as a client-portal seat: DELETE FROM public.vendors WHERE id = '<test vendor>' RETURNING id;               -- 0 rows
--
-- ROLLBACK (exact inverse; restores the LR83 / LR84 state):
--   BEGIN;
--   DROP TRIGGER IF EXISTS vendors_privileged_columns_are_server_only ON public.vendors;
--   DROP FUNCTION IF EXISTS public.vendors_privileged_columns_are_server_only();
--   ALTER POLICY vendors_tenant_update ON public.vendors
--     USING (brokerage_id = current_user_brokerage_id()) WITH CHECK (brokerage_id = current_user_brokerage_id());
--   ALTER POLICY vendors_tenant_delete ON public.vendors USING (brokerage_id = current_user_brokerage_id());
--   REVOKE UPDATE (name, email, phone, website, rating, notes, updated_at, estimated_turnaround_days, audience_tags, stage_tags) ON public.vendors FROM authenticated;
--   REVOKE INSERT (name, category, brokerage_id, email, phone, website, rating, notes, updated_at, estimated_turnaround_days, audience_tags, stage_tags) ON public.vendors FROM authenticated;
--   GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.vendors TO anon, authenticated;
--   COMMIT;
