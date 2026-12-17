-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216034745 m1401_a_platform_write_to_a_tenants_seller_decisions_needs_an_independently_approved_grant; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §34). Applied with the SQL reviewer's trigger correction. — Wave 159
-- (round Y, lane Y6) — the header above is the exact first line scripts/packet-register.ts HEADER admits; the round and lane ride here.
-- m1401 — A PLATFORM WRITE TO A TENANT'S SELLER DECISIONS NEEDS AN INDEPENDENTLY APPROVED GRANT (gate G159-N25; owner addendum
-- 2026-12-09 DG-09: "use role-appropriate tenant selection and a recorded act-as/support grant, with reason, duration, affected
-- tenant, before/after, audience and approvals. No routine platform-user-type blanket write bypass. Break-glass may exist only
-- with strict logging, bounded expiry, and independent review; a platform staff member cannot self-approve a client's seller
-- decision.")
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
-- APPLY ORDER: any time after m1400. It creates NO table.
--
-- THE CODE ALREADY HOLDS THE RULE (nothing in it reads an object this packet creates):
--   - lib/platform/impersonation.ts decideSupportGrant decides the grant: an active FULL support session in THIS tenant, with a
--     reason and a bounded duration, AND either another staff member's standing approval (audience + reason) or a bounded
--     break-glass by the session's own actor that no independent reviewer has rejected. Self-approval is refused.
--   - app/actions/superadmin/impersonation.ts decideSupportGrantAction / declareBreakGlassAction write the grant rows to
--     superadmin_audit_log (target_type 'impersonation_session', target_id = the session id) and refuse self-approval.
--   - app/actions/seller-decision-governance.ts: a platform staff member's write reaches the seller-decision log ONLY through
--     that grant (the service client is used only after it is decided); the entry carries `acted_as` with before/after, the
--     audience is told, and a refused attempt leaves a `support_grant.write_refused` row. A bare platform role is refused.
-- THIS PACKET is the database's half:
--   (1) a support-grant row is history: never changed, never deleted;
--   (2) an approval or a review of a break-glass is refused when its author is the session's own actor (no self-approval), is not
--       platform staff, or names no session; a break-glass is refused unless its author IS the session's actor;
--   (3) a signed-in browser (role authenticated) writes a `seller.%` activity only into its OWN tenant, and never changes or
--       deletes one — so the only way a platform seat writes a tenant's seller-decision log is the granted server path (service
--       role). RESTRICTIVE policies: they narrow; they widen nothing.

-- ── BEFORE (the owner runs these first and keeps the output) ────────────────────────────────────────────────────────────────
--   SELECT tablename, policyname, permissive, cmd, roles, qual, with_check FROM pg_policies
--    WHERE schemaname = 'public' AND tablename IN ('activities', 'superadmin_audit_log') ORDER BY 1, 2;
--   SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public' AND c.relname IN ('activities', 'superadmin_audit_log', 'platform_impersonation_sessions');
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.superadmin_audit_log'::regclass AND NOT tgisinternal;
--   SELECT action, count(*) FROM public.superadmin_audit_log WHERE action LIKE 'support_grant.%' GROUP BY 1;     -- expected none before the code ships
--   SELECT count(*) FROM public.activities a JOIN public.users u ON u.id = a.agent_user_id
--    WHERE a.activity_type LIKE 'seller.%' AND u.platform_role IS NOT NULL AND u.brokerage_id IS DISTINCT FROM a.brokerage_id;  -- platform writes on record today

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF to_regprocedure('public.current_user_brokerage_id()') IS NULL THEN
    RAISE EXCEPTION 'm1401 refused: public.current_user_brokerage_id() is missing.';
  END IF;
  IF to_regclass('public.platform_impersonation_sessions') IS NULL THEN
    RAISE EXCEPTION 'm1401 refused: public.platform_impersonation_sessions is missing.';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.activities'::regclass) THEN
    RAISE EXCEPTION 'm1401 refused: row level security is OFF on public.activities, so a restrictive policy would hold nothing.';
  END IF;
END $$;

BEGIN;

-- (1) + (2) The grant rows.
CREATE OR REPLACE FUNCTION public.support_grant_row_is_honest()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session_actor uuid;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'A support-grant record is history: it is never changed or deleted.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.action NOT IN ('support_grant.approve', 'support_grant.break_glass', 'support_grant.break_glass_review') THEN
    RETURN NEW;   -- support_grant.write_refused and every other audit row pass unchanged
  END IF;
  IF NEW.target_type IS DISTINCT FROM 'impersonation_session' OR NEW.target_id IS NULL THEN
    RAISE EXCEPTION 'A support grant names the support session it is for.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT s.actor_user_id INTO v_session_actor FROM public.platform_impersonation_sessions s WHERE s.id::text = NEW.target_id::text;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A support grant names a support session that does not exist.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.actor_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.actor_user_id AND u.platform_role IS NOT NULL) THEN
    RAISE EXCEPTION 'A support grant is recorded by a named platform staff member — never a scheduler, a model or a demo row.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.action = 'support_grant.break_glass' THEN
    IF NEW.actor_user_id IS DISTINCT FROM v_session_actor THEN
      RAISE EXCEPTION 'A break-glass is declared by the staff member in the session.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.actor_user_id = v_session_actor THEN
    RAISE EXCEPTION 'A staff member cannot approve or review their own support session.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS support_grant_rows_are_honest_history ON public.superadmin_audit_log;
-- Reviewer correction (2026-12-15, applied before any live run): INSERT OR UPDATE, not INSERT alone. The append-only trigger below keys on
-- OLD.action, so an UPDATE that rewrites some OTHER audit row INTO this family matched neither trigger and bypassed the history rule.
-- Firing on NEW.action for an UPDATE too sends that rewrite into the function, whose first test refuses every UPDATE.
CREATE TRIGGER support_grant_rows_are_honest_history
  BEFORE INSERT OR UPDATE ON public.superadmin_audit_log
  FOR EACH ROW WHEN (NEW.action LIKE 'support_grant.%')
  EXECUTE FUNCTION public.support_grant_row_is_honest();
DROP TRIGGER IF EXISTS support_grant_rows_are_append_only ON public.superadmin_audit_log;
CREATE TRIGGER support_grant_rows_are_append_only
  BEFORE UPDATE OR DELETE ON public.superadmin_audit_log
  FOR EACH ROW WHEN (OLD.action LIKE 'support_grant.%')
  EXECUTE FUNCTION public.support_grant_row_is_honest();

-- (3) A signed-in browser writes a seller decision only into its own tenant, and never rewrites one.
DROP POLICY IF EXISTS seller_decision_written_only_in_own_tenant ON public.activities;
CREATE POLICY seller_decision_written_only_in_own_tenant ON public.activities AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (activity_type NOT LIKE 'seller.%' OR brokerage_id = public.current_user_brokerage_id());
DROP POLICY IF EXISTS seller_decision_never_rewritten ON public.activities;
CREATE POLICY seller_decision_never_rewritten ON public.activities AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (activity_type NOT LIKE 'seller.%')
  WITH CHECK (activity_type NOT LIKE 'seller.%');
DROP POLICY IF EXISTS seller_decision_never_deleted ON public.activities;
CREATE POLICY seller_decision_never_deleted ON public.activities AS RESTRICTIVE FOR DELETE TO authenticated
  USING (activity_type NOT LIKE 'seller.%');

COMMIT;

-- ── AFTER (the owner runs these; each probe inside BEGIN … ROLLBACK) ────────────────────────────────────────────────────────
--   SELECT policyname, permissive, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'activities'
--    AND policyname LIKE 'seller_decision_%';                                                                       -- 3 rows, RESTRICTIVE
--   SELECT tgname FROM pg_trigger WHERE tgname LIKE 'support_grant_rows_%';                                         -- 2 rows
--   NEGATIVE (service role; <S> a test session whose actor is <A>):
--     INSERT INTO public.superadmin_audit_log (action, actor_user_id, target_type, target_id, details)
--       VALUES ('support_grant.approve', '<A>', 'impersonation_session', '<S>', '{}');                          -- ERROR "cannot approve … their own"
--   POSITIVE (service role; <B> another platform staff member): the same row with actor '<B>'                    -- 1 row
--   NEGATIVE (service role): the same row with actor NULL                                                         -- ERROR "named platform staff member"
--   NEGATIVE (service role): UPDATE public.superadmin_audit_log SET details = '{}' WHERE action LIKE 'support_grant.%';  -- ERROR "never changed"
--   NEGATIVE (signed in as a platform staff member whose users.brokerage_id is NOT the listing's tenant):
--     INSERT INTO public.activities (brokerage_id, listing_id, entity_type, entity_id, activity_type, metadata)
--       VALUES ('<the tenant>', '<a listing>', 'listing', '<a listing>', 'seller.decision.transition', '{}');    -- ERROR (row-level security)
--   CONTROL  (signed in as the listing's own agent): the same INSERT                                              -- 1 row (unchanged)
--   NEGATIVE (the same agent): DELETE FROM public.activities WHERE activity_type LIKE 'seller.%' AND listing_id = '<a listing>' RETURNING id;  -- 0 rows
--
-- ── ROLLBACK (exact inverse: this packet only ADDS objects) ─────────────────────────────────────────────────────────────────
--   BEGIN;
--   DROP POLICY IF EXISTS seller_decision_never_deleted ON public.activities;
--   DROP POLICY IF EXISTS seller_decision_never_rewritten ON public.activities;
--   DROP POLICY IF EXISTS seller_decision_written_only_in_own_tenant ON public.activities;
--   DROP TRIGGER IF EXISTS support_grant_rows_are_append_only ON public.superadmin_audit_log;
--   DROP TRIGGER IF EXISTS support_grant_rows_are_honest_history ON public.superadmin_audit_log;
--   DROP FUNCTION IF EXISTS public.support_grant_row_is_honest();
--   COMMIT;
