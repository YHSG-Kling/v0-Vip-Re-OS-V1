-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025758 m1370_a_lead_score_is_moved_only_by_staff_of_the_contacts_tenant; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §4). — Wave 159
--
-- m1370 — A LEAD SCORE IS MOVED ONLY BY STAFF OF THE CONTACT'S TENANT (lane 159B, from the catalog sweep, P0).
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
--
-- WHAT IS OPEN TODAY (LIVE READS LR82 2026-12-07T21:13:25Z, LR89 21:13:33Z, LR92 22:20:20Z; catalog and counts only):
--   public.adjust_lead_score(p_contact_id uuid, p_adjustment integer, p_reason text) is SECURITY DEFINER, owned by postgres,
--   with NO search_path setting, and EXECUTE is granted to PUBLIC, anon, authenticated and service_role. Its whole body is
--     UPDATE public.contacts SET engagement_score = COALESCE(engagement_score, 0) + p_adjustment, updated_at = NOW()
--      WHERE id = p_contact_id;
--   with no tenant, seat or reach check. Running as postgres, it is not held by any contacts policy. So anyone with the
--   project's public anon key — signed in or not — can POST /rest/v1/rpc/adjust_lead_score and move any tenant's contact
--   score by any amount. engagement_score feeds lead ranking and routing. 1 overload; 0 public functions call it; 4 contacts,
--   all 4 with a score (LR92).
--
-- CALLERS IN THE REPOSITORY (comment-stripped search of app/ lib/ components/ hooks/ supabase/functions/ services/):
--   1. app/actions/ai-showing-management.ts:1047, aiAnalyzeShowingFeedback — supabase.rpc("adjust_lead_score", …) on the
--      SESSION client (createClient, the signed-in user). The contact id comes from a showing_feedback_requests row the
--      caller just read through RLS. Today the refusal is not read (no { error } is destructured).
--   That is the only caller. No cron, webhook or service-role path calls it. scripts/555-create-advanced-ai-systems-schema.sql
--   is a script, not a caller.
--
-- WHAT THE PACKET DOES (the smallest change):
--   - EXECUTE is revoked from PUBLIC and anon. authenticated and service_role keep it.
--   - The body now refuses an END-USER caller (the same test the Wave 159 reach packets use: current_user or the JWT role
--     claim is authenticated / anon) unless the caller is a tenant staff seat (is_tenant_staff_seat(), LR86: agent, isa, tc,
--     team_lead, broker, broker_admin, broker_owner, admin, compliance_officer, title_agent, support, superadmin — no vendor,
--     no contact) AND the contact belongs to the caller's tenant (contacts.brokerage_id = current_user_brokerage_id()).
--     A refusal is 42501 and names no other tenant's row. service_role and the SQL editor are not end users and pass.
--     Inside a SECURITY DEFINER function current_user is the owner (postgres), so it is the JWT role claim that marks an end
--     user here: PostgREST sets it on every request, 'anon' for the public key and 'authenticated' for a signed-in seat.
--   - search_path is pinned (pg_catalog, public), as every SECURITY DEFINER function here should be.
--   The signature, return type and arithmetic are unchanged, so the one caller keeps working for a staff seat of the tenant.
--
-- WHAT THE CALLER SEES AFTER: an agent analysing feedback on a contact of their own tenant — unchanged. A seat that is not
-- tenant staff, or a contact of another tenant — the rpc is refused with 42501; aiAnalyzeShowingFeedback does not read that
-- refusal today, so the score is silently not moved while the analysis is still returned (listed in this packet's section of
-- the packets document as a code follow-up: the caller should read { error }).
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT p.prosecdef, p.proconfig, p.proacl::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'adjust_lead_score';                    -- t | NULL | {=X/postgres,…,anon=X/postgres,authenticated=X/postgres,…}
--   SELECT has_function_privilege('anon', 'public.adjust_lead_score(uuid,integer,text)', 'EXECUTE');   -- t
--   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'adjust_lead_score';                    -- 1
-- Rows this packet changes: 0 (it replaces a function body and changes grants; it writes no row).

BEGIN;

CREATE OR REPLACE FUNCTION public.adjust_lead_score(p_contact_id uuid, p_adjustment integer, p_reason text DEFAULT NULL::text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  claim_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                              (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role');
  end_user boolean := current_user IN ('authenticated', 'anon') OR coalesce(claim_role, '') IN ('authenticated', 'anon');
BEGIN
  IF end_user THEN
    IF auth.uid() IS NULL OR NOT public.is_tenant_staff_seat() THEN
      RAISE EXCEPTION 'A lead score is moved only by staff of the contact''s brokerage.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = p_contact_id AND c.brokerage_id = public.current_user_brokerage_id()) THEN
      RAISE EXCEPTION 'That contact is not in your brokerage.' USING ERRCODE = '42501';
    END IF;
  END IF;
  UPDATE public.contacts
     SET engagement_score = COALESCE(engagement_score, 0) + p_adjustment,
         updated_at       = NOW()
   WHERE id = p_contact_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.adjust_lead_score(uuid, integer, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.adjust_lead_score(uuid, integer, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.adjust_lead_score(uuid, integer, text) TO authenticated, service_role;

COMMIT;

-- AFTER (the owner runs these):
--   SELECT has_function_privilege('anon', 'public.adjust_lead_score(uuid,integer,text)', 'EXECUTE'),
--          has_function_privilege('authenticated', 'public.adjust_lead_score(uuid,integer,text)', 'EXECUTE'),
--          has_function_privilege('service_role', 'public.adjust_lead_score(uuid,integer,text)', 'EXECUTE');      -- f, t, t
--   SELECT p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'adjust_lead_score';                    -- {"search_path=pg_catalog, public"}
--   POSITIVE, signed in as a test agent of tenant A (BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims =
--     '{"sub":"<agent user id>","role":"authenticated"}'; … ROLLBACK): SELECT public.adjust_lead_score('<tenant A contact>', 1);   -- returns; the score moved by 1
--   POSITIVE, as service_role (BEGIN … ROLLBACK): SELECT public.adjust_lead_score('<any contact>', 0);                          -- returns
--   NEGATIVE, as anon (SET LOCAL ROLE anon): SELECT public.adjust_lead_score('<tenant A contact>', 5);                          -- permission denied (42501)
--   NEGATIVE, as a test agent of tenant B: SELECT public.adjust_lead_score('<tenant A contact>', 5);                            -- 42501 "not in your brokerage"
--   NEGATIVE, as a client-portal (contact) or vendor seat of tenant A: SELECT public.adjust_lead_score('<tenant A contact>', 5); -- 42501
--
-- ROLLBACK (exact inverse; restores the LR92 state, body quoted from it):
--   BEGIN;
--   CREATE OR REPLACE FUNCTION public.adjust_lead_score(p_contact_id uuid, p_adjustment integer, p_reason text DEFAULT NULL::text)
--    RETURNS void
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--   AS $function$
--   BEGIN
--     UPDATE public.contacts
--        SET engagement_score = COALESCE(engagement_score, 0) + p_adjustment,
--            updated_at       = NOW()
--      WHERE id = p_contact_id;
--   END;
--   $function$;
--   ALTER FUNCTION public.adjust_lead_score(uuid, integer, text) RESET search_path;
--   GRANT EXECUTE ON FUNCTION public.adjust_lead_score(uuid, integer, text) TO PUBLIC, anon, authenticated, service_role;
--   COMMIT;
