-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216030726 m1377_a_showing_or_open_house_row_never_leaves_its_tenant; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §20). — Wave 159
--
-- m1377 — A SHOWING OR OPEN-HOUSE ROW NEVER LEAVES ITS TENANT (lane 159B, review finding R2E-02, P1 latent).
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
--
-- WHAT IS OPEN TODAY (LIVE READS LR75 2026-12-07T21:00:34Z, LR82 21:13:25Z, LR84 21:16:15Z, LR85 21:16:54Z, LR86 21:17:03Z):
--   On public.showings, open_house_attendees, showing_feedback_requests and open_house_events:
--   1. <table>_tenant_update and <table>_tenant_delete (roles authenticated) are
--      ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) — no seat predicate, and a NULL-tenant arm.
--   2. <table>_tenant_select is the same on showings, open_house_attendees and showing_feedback_requests (open_house_events
--      SELECT is tenant-only). <table>_tenant_insert carries is_tenant_staff_seat() but keeps the NULL arm.
--   3. authenticated and anon hold table-level UPDATE, so UPDATE(brokerage_id). No trigger; no public function writes them.
--   So any seat of a tenant — vendor and client-portal seats included — can set brokerage_id to NULL on a row, after which
--   every signed-in user of every tenant reads, changes and deletes it (visitor name, e-mail and phone; showing notes and
--   access codes); and without moving it, any vendor or client seat reads every showing and open-house visitor of its tenant.
--   LIVE: 0 rows in all four tables and 0 with brokerage_id NULL (LR75) — latent, so this is the cheapest moment to close it.
--
-- WHAT A NULL brokerage_id WOULD MEAN: an unstamped write. Every insert in the code names brokerage_id (census below); the one
-- historical NULL writer was the ShowingTime sync, fixed in app/actions/seller-showings.ts (it now stamps the listing's tenant).
-- After this packet a NULL row is reachable by no signed-in user at all (only the service role) — never by every tenant.
--
-- THE REACH RULE (one helper, the same predicate for SELECT, UPDATE and DELETE):
--   a staff seat of the row's tenant (is_tenant_staff_seat(): agent, team_lead, broker, broker_admin, broker_owner, admin,
--   compliance_officer, support, …) — EXCEPT that, per owner ruling OC-5, a coordinator (tc) reaches a row only when the row's
--   contact is assigned to it (contacts.tc_user_id = auth.uid(), the column lib/auth/agent-work-oversight.ts reads), and a
--   human ISA reaches none through REST (its assignment column, contacts.isa_user_id, is m1350, a staged packet: fail closed).
--   Vendor and contact seats are not staff. A client-portal seat keeps reading the showings of ITS OWN contact or of the
--   listing it sells (the portal pages read showings on the session client — app/portal/[contactId]/showings/page.tsx,
--   properties/page.tsx, buyer-home.tsx, lib/portal/resolve-seller-context.ts), through the same party test
--   offer_contact_party_visible() already uses for offers (LR86), minus its document_account_active() gate, which today's
--   showings read does not have either (adding it is an owner decision, not this packet's).
--
-- WHY A TRIGGER RATHER THAN REVOKE UPDATE(brokerage_id). app/actions/seller-showings.ts syncShowingTimeShowings upserts on the
-- session client with ON CONFLICT (showingtime_id) DO UPDATE, which names every inserted column, brokerage_id included.
-- Postgres checks column UPDATE privilege for that statement when it is planned, conflict or not, so a column REVOKE would
-- refuse every ShowingTime sync. The trigger refuses a CHANGE of brokerage_id by an end user (same value passes), which is
-- the rule, and it also binds any future SECURITY DEFINER path. Anon loses every write grant.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT 'showings', count(*), count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.showings
--   UNION ALL SELECT 'open_house_attendees', count(*), count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.open_house_attendees
--   UNION ALL SELECT 'showing_feedback_requests', count(*), count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.showing_feedback_requests
--   UNION ALL SELECT 'open_house_events', count(*), count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.open_house_events;  -- 0/0 x4 (LR75)
--   SELECT tablename, policyname, cmd FROM pg_policies WHERE schemaname = 'public'
--    AND tablename IN ('showings','open_house_attendees','showing_feedback_requests','open_house_events') ORDER BY 1, 2;  -- 16 rows (LR84)
-- If any NULL row exists, STOP: stamp it from its listing / event / showing on the service role first, then apply.
-- Rows this packet changes: 0.

BEGIN;

CREATE OR REPLACE FUNCTION public.showing_family_reach(p_brokerage_id uuid, p_contact_id uuid, p_showing_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    p_brokerage_id IS NOT NULL
    AND p_brokerage_id = public.current_user_brokerage_id()
    AND public.is_tenant_staff_seat()
    AND (
      coalesce(public.current_user_type(), '') NOT IN ('tc', 'isa')
      OR (public.current_user_type() = 'tc' AND EXISTS (
            SELECT 1 FROM public.contacts c
             WHERE c.brokerage_id = p_brokerage_id
               AND c.tc_user_id = auth.uid()
               AND c.id = coalesce(p_contact_id,
                                   (SELECT s.contact_id FROM public.showings s
                                     WHERE s.id = p_showing_id AND s.brokerage_id = p_brokerage_id))))
    ), false)
$$;
REVOKE EXECUTE ON FUNCTION public.showing_family_reach(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.showing_family_reach(uuid, uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.showing_contact_party_visible(p_brokerage_id uuid, p_contact_id uuid, p_listing_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(p_brokerage_id IS NOT NULL AND (
       EXISTS (SELECT 1 FROM public.contacts c
                WHERE c.id = p_contact_id AND c.contact_user_id = auth.uid() AND c.brokerage_id = p_brokerage_id)
    OR EXISTS (SELECT 1 FROM public.listings l JOIN public.contacts c ON c.id IN (l.seller_contact_id, l.contact_id)
                WHERE l.id = p_listing_id AND l.brokerage_id = p_brokerage_id AND c.contact_user_id = auth.uid())
  ), false)
$$;
REVOKE EXECUTE ON FUNCTION public.showing_contact_party_visible(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.showing_contact_party_visible(uuid, uuid, uuid) TO authenticated, service_role;

-- The tenant of a row is written by the server: an end user may not change it.
CREATE OR REPLACE FUNCTION public.row_tenant_is_server_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  privileged constant text[] := ARRAY['id', 'brokerage_id', 'created_at'];
  claim_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                              (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role');
  col text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') AND coalesce(claim_role, '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  FOREACH col IN ARRAY privileged LOOP
    IF (to_jsonb(NEW) -> col) IS DISTINCT FROM (to_jsonb(OLD) -> col) THEN
      RAISE EXCEPTION '%.% is set by the server and never moves.', TG_TABLE_NAME, col USING ERRCODE = '42501';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS showings_row_tenant_is_server_only ON public.showings;
CREATE TRIGGER showings_row_tenant_is_server_only BEFORE UPDATE ON public.showings
  FOR EACH ROW EXECUTE FUNCTION public.row_tenant_is_server_only();
DROP TRIGGER IF EXISTS open_house_attendees_row_tenant_is_server_only ON public.open_house_attendees;
CREATE TRIGGER open_house_attendees_row_tenant_is_server_only BEFORE UPDATE ON public.open_house_attendees
  FOR EACH ROW EXECUTE FUNCTION public.row_tenant_is_server_only();
DROP TRIGGER IF EXISTS showing_feedback_requests_row_tenant_is_server_only ON public.showing_feedback_requests;
CREATE TRIGGER showing_feedback_requests_row_tenant_is_server_only BEFORE UPDATE ON public.showing_feedback_requests
  FOR EACH ROW EXECUTE FUNCTION public.row_tenant_is_server_only();
DROP TRIGGER IF EXISTS open_house_events_row_tenant_is_server_only ON public.open_house_events;
CREATE TRIGGER open_house_events_row_tenant_is_server_only BEFORE UPDATE ON public.open_house_events
  FOR EACH ROW EXECUTE FUNCTION public.row_tenant_is_server_only();

-- showings
ALTER POLICY showings_tenant_select ON public.showings
  USING (public.showing_family_reach(brokerage_id, contact_id, NULL) OR public.showing_contact_party_visible(brokerage_id, contact_id, listing_id));
ALTER POLICY showings_tenant_update ON public.showings
  USING (public.showing_family_reach(brokerage_id, contact_id, NULL)) WITH CHECK (public.showing_family_reach(brokerage_id, contact_id, NULL));
ALTER POLICY showings_tenant_delete ON public.showings
  USING (public.showing_family_reach(brokerage_id, contact_id, NULL));
ALTER POLICY showings_tenant_insert ON public.showings
  WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat());

-- open_house_attendees
ALTER POLICY open_house_attendees_tenant_select ON public.open_house_attendees
  USING (public.showing_family_reach(brokerage_id, contact_id, NULL));
ALTER POLICY open_house_attendees_tenant_update ON public.open_house_attendees
  USING (public.showing_family_reach(brokerage_id, contact_id, NULL)) WITH CHECK (public.showing_family_reach(brokerage_id, contact_id, NULL));
ALTER POLICY open_house_attendees_tenant_delete ON public.open_house_attendees
  USING (public.showing_family_reach(brokerage_id, contact_id, NULL));
ALTER POLICY open_house_attendees_tenant_insert ON public.open_house_attendees
  WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat());

-- showing_feedback_requests (its contact is its showing's contact)
ALTER POLICY showing_feedback_requests_tenant_select ON public.showing_feedback_requests
  USING (public.showing_family_reach(brokerage_id, NULL, showing_id));
ALTER POLICY showing_feedback_requests_tenant_update ON public.showing_feedback_requests
  USING (public.showing_family_reach(brokerage_id, NULL, showing_id)) WITH CHECK (public.showing_family_reach(brokerage_id, NULL, showing_id));
ALTER POLICY showing_feedback_requests_tenant_delete ON public.showing_feedback_requests
  USING (public.showing_family_reach(brokerage_id, NULL, showing_id));
ALTER POLICY showing_feedback_requests_tenant_insert ON public.showing_feedback_requests
  WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat());

-- open_house_events (no contact: a coordinator is assigned no open house, so it reaches none)
ALTER POLICY open_house_events_tenant_select ON public.open_house_events
  USING (public.showing_family_reach(brokerage_id, NULL, NULL));
ALTER POLICY open_house_events_tenant_update ON public.open_house_events
  USING (public.showing_family_reach(brokerage_id, NULL, NULL)) WITH CHECK (public.showing_family_reach(brokerage_id, NULL, NULL));
ALTER POLICY open_house_events_tenant_delete ON public.open_house_events
  USING (public.showing_family_reach(brokerage_id, NULL, NULL));
ALTER POLICY open_house_events_tenant_insert ON public.open_house_events
  WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat());

-- Anon writes none of the four; nobody signed in truncates them.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.showings, public.open_house_attendees, public.showing_feedback_requests, public.open_house_events FROM anon;
REVOKE TRUNCATE ON public.showings, public.open_house_attendees, public.showing_feedback_requests, public.open_house_events FROM authenticated;

COMMIT;

-- AFTER (the owner runs these):
--   SELECT tablename, policyname, qual FROM pg_policies WHERE schemaname = 'public'
--    AND tablename IN ('showings','open_house_attendees','showing_feedback_requests','open_house_events') AND qual ILIKE '%IS NULL%';  -- 0 rows
--   SELECT count(*) FROM pg_trigger WHERE tgname LIKE '%row_tenant_is_server_only' AND NOT tgisinternal;               -- 4
--   POSITIVE, a test agent of tenant T (SET LOCAL ROLE authenticated + request.jwt.claims; BEGIN … ROLLBACK; a test showing
--     written first by the service role): SELECT count(*) FROM public.showings WHERE id = '<test showing>';           -- 1
--     UPDATE public.showings SET notes = notes WHERE id = '<test showing>';                                             -- 1 row
--   POSITIVE, the client-portal seat whose contact_user_id is the showing's contact: SELECT count(*) … WHERE id = '<test showing>';  -- 1
--   NEGATIVE, the same test agent: UPDATE public.showings SET brokerage_id = NULL WHERE id = '<test showing>';           -- 42501
--   NEGATIVE, a vendor seat of tenant T: SELECT count(*) FROM public.open_house_attendees;                             -- 0
--   NEGATIVE, a client-portal seat of tenant T, not the showing's party: SELECT count(*) FROM public.showings;           -- 0
--   NEGATIVE, a tc seat of tenant T with the showing's contact NOT assigned to it: SELECT count(*) FROM public.showings; -- 0
--   NEGATIVE, a test agent of ANOTHER tenant, after the service role sets one test row's brokerage_id NULL: SELECT count(*) … -- 0
--
-- ROLLBACK (exact inverse; restores the LR84 text):
--   BEGIN;
--   DROP TRIGGER IF EXISTS showings_row_tenant_is_server_only ON public.showings;
--   DROP TRIGGER IF EXISTS open_house_attendees_row_tenant_is_server_only ON public.open_house_attendees;
--   DROP TRIGGER IF EXISTS showing_feedback_requests_row_tenant_is_server_only ON public.showing_feedback_requests;
--   DROP TRIGGER IF EXISTS open_house_events_row_tenant_is_server_only ON public.open_house_events;
--   ALTER POLICY showings_tenant_select ON public.showings USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showings_tenant_update ON public.showings USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showings_tenant_delete ON public.showings USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showings_tenant_insert ON public.showings WITH CHECK (((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) AND is_tenant_staff_seat());
--   ALTER POLICY open_house_attendees_tenant_select ON public.open_house_attendees USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY open_house_attendees_tenant_update ON public.open_house_attendees USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY open_house_attendees_tenant_delete ON public.open_house_attendees USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY open_house_attendees_tenant_insert ON public.open_house_attendees WITH CHECK (((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) AND is_tenant_staff_seat());
--   ALTER POLICY showing_feedback_requests_tenant_select ON public.showing_feedback_requests USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_feedback_requests_tenant_update ON public.showing_feedback_requests USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_feedback_requests_tenant_delete ON public.showing_feedback_requests USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_feedback_requests_tenant_insert ON public.showing_feedback_requests WITH CHECK (((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) AND is_tenant_staff_seat());
--   ALTER POLICY open_house_events_tenant_select ON public.open_house_events USING (brokerage_id = current_user_brokerage_id());
--   ALTER POLICY open_house_events_tenant_update ON public.open_house_events USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY open_house_events_tenant_delete ON public.open_house_events USING ((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY open_house_events_tenant_insert ON public.open_house_events WITH CHECK (((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) AND is_tenant_staff_seat());
--   DROP FUNCTION IF EXISTS public.row_tenant_is_server_only();
--   DROP FUNCTION IF EXISTS public.showing_contact_party_visible(uuid, uuid, uuid);
--   DROP FUNCTION IF EXISTS public.showing_family_reach(uuid, uuid, uuid);
--   GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.showings, public.open_house_attendees, public.showing_feedback_requests, public.open_house_events TO anon;
--   GRANT TRUNCATE ON public.showings, public.open_house_attendees, public.showing_feedback_requests, public.open_house_events TO authenticated;
--   COMMIT;
