-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- round QZ, lane QP
-- m1500 — A SUPPORT VIEW OF A CUSTOMER'S BUSINESS IS ON THE RECORD, AND THE RECORD IS HISTORY (gate QZ06; EVAL-SPEC EV-PRIV-01,
-- EV-PRIV-02). Platform support reads a customer's business only under a recorded grant that names a purpose and a case, every
-- view leaves a row, and a row is never rewritten or removed afterwards.
--
-- WHO RUNS IT: the owner, as postgres, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator
-- applies it.
-- APPLY ORDER: any time. Independent of m1401 (both add BEFORE triggers to superadmin_audit_log; their WHEN clauses never
-- overlap: support_grant.% there, tenant_access.% and tenant_directory.view here). It creates NO table, NO column, NO policy.
--
-- THE CODE ALREADY HOLDS THE RULE (nothing in it reads an object this packet creates; it works the same before and after):
--   - app/actions/superadmin/brokerage-management.ts openTenantSupportGrantFormAction writes the tenant_access.grant row (purpose,
--     case kind, a case proven to be this tenant's, a note of at least 10 characters, expiry 60 minutes ahead) after the
--     platform 'tenants' capability gate; getBrokerageDetailAction and compareTenantUserViewAction write a tenant_access.view row
--     naming the grant BEFORE any tenant row is read, and refuse to show anything when that write fails;
--     endTenantSupportGrantFormAction appends a tenant_access.end row (the grant row is never changed); listBrokeragesAction writes
--     tenant_directory.view first; every panel door on the view writes its view row (requireTenantSupportGrant). All only INSERT.
--   - lib/platform/impersonation.ts (TENANT_ACCESS_* constants, loadTenantAccessGrant and the rule it applies) is the one
--     vocabulary: the five purposes and four case kinds below are copied from it.
-- THIS PACKET is the database's half:
--   (1) every tenant_access.* and tenant_directory.view row is history: never changed, never deleted;
--   (2) a tenant_access.grant row is written by a named, tenantless platform staff member, names one brokerage, one of the five
--       purposes, one of the four case kinds, a case reference, a note of at least 10 characters, and an expiry in the future no
--       more than 61 minutes away (60 plus one minute of clock slack);
--   (3) a tenant_access.view row names a grant this same staff member opened on this same brokerage, still unexpired and not
--       ended; a tenant_access.end row names a grant this same staff member opened on this same brokerage;
--   (4) a tenant_directory.view row is written by a named, tenantless platform staff member.
-- The platform staff list ('superadmin','admin','marketing','support') is the one public.is_platform_staff() reads (readback
-- WAVE159-LIVE-SECURITY-READBACK.md line 556) and lib/platform/platform-staff-roster.ts CAPS holds.

-- ── BEFORE (the owner runs these first and keeps the output) ────────────────────────────────────────────────────────────────
--   SELECT tgname, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid = 'public.superadmin_audit_log'::regclass AND NOT tgisinternal;
--   SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.superadmin_audit_log'::regclass;
--   SELECT action, count(*) FROM public.superadmin_audit_log
--    WHERE action LIKE 'tenant_access.%' OR action = 'tenant_directory.view' GROUP BY 1;                           -- none before the code ships
--   SELECT id, platform_role, brokerage_id FROM public.users
--    WHERE platform_role IN ('superadmin','admin','marketing','support') AND brokerage_id IS NOT NULL;           -- expected 0 rows (STEP 0 stops otherwise)

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF to_regclass('public.superadmin_audit_log') IS NULL THEN
    RAISE EXCEPTION 'm1500 refused: public.superadmin_audit_log is missing.';
  END IF;
  IF to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'm1500 refused: public.users is missing.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE platform_role IN ('superadmin','admin','marketing','support') AND brokerage_id IS NOT NULL) THEN
    RAISE EXCEPTION 'm1500 refused: a platform staff account is attached to a brokerage. Platform staff accounts belong to none (the staff door writes brokerage_id null); re-save that account through the platform staff page, then run this packet.';
  END IF;
END $$;

BEGIN;

CREATE OR REPLACE FUNCTION public.tenant_access_row_is_honest_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_grant public.superadmin_audit_log%ROWTYPE;
  v_expires timestamptz;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'A record of platform access to a customer''s business is history: it is never changed or deleted.' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.actor_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.users u
     WHERE u.id = NEW.actor_user_id AND u.platform_role IN ('superadmin','admin','marketing','support') AND u.brokerage_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Access to a customer''s business is recorded by a named platform staff member who belongs to no brokerage.' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.action = 'tenant_directory.view' THEN
    RETURN NEW;
  END IF;

  IF NEW.target_type IS DISTINCT FROM 'brokerage' OR NEW.target_id IS NULL THEN
    RAISE EXCEPTION 'A record of access to a customer''s business names that one brokerage.' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.action = 'tenant_access.grant' THEN
    IF coalesce(NEW.details->>'purpose', '') NOT IN ('troubleshoot','billing_question','security_review','onboarding_help','data_question') THEN
      RAISE EXCEPTION 'A support grant states one of the five purposes.' USING ERRCODE = 'check_violation';
    END IF;
    IF coalesce(NEW.details->>'case_kind', '') NOT IN ('support_ticket','platform_finding','system_error','customer_contact')
       OR length(btrim(coalesce(NEW.details->>'case_id', ''))) = 0 THEN
      RAISE EXCEPTION 'A support grant names the case it is for.' USING ERRCODE = 'check_violation';
    END IF;
    IF length(btrim(coalesce(NEW.details->>'note', ''))) < 10 THEN
      RAISE EXCEPTION 'A support grant carries a note of at least 10 characters.' USING ERRCODE = 'check_violation';
    END IF;
    v_expires := (NEW.details->>'expires_at')::timestamptz;
    IF v_expires IS NULL OR v_expires <= now() OR v_expires > now() + interval '61 minutes' THEN
      RAISE EXCEPTION 'A support grant ends within 60 minutes of being opened.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.action IN ('tenant_access.view', 'tenant_access.end') THEN
    SELECT g.* INTO v_grant FROM public.superadmin_audit_log g
     WHERE g.id::text = NEW.details->>'grant_id' AND g.action = 'tenant_access.grant';
    IF NOT FOUND OR v_grant.actor_user_id IS DISTINCT FROM NEW.actor_user_id OR v_grant.target_id::text IS DISTINCT FROM NEW.target_id::text THEN
      RAISE EXCEPTION 'A view or a close names a support grant this staff member opened on this brokerage.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.action = 'tenant_access.view' THEN
      IF (v_grant.details->>'expires_at')::timestamptz <= now() THEN
        RAISE EXCEPTION 'This support grant has expired; open a new one from the case.' USING ERRCODE = 'check_violation';
      END IF;
      IF EXISTS (SELECT 1 FROM public.superadmin_audit_log e
                  WHERE e.action = 'tenant_access.end' AND e.details->>'grant_id' = v_grant.id::text) THEN
        RAISE EXCEPTION 'This support grant was closed; open a new one from the case.' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unknown kind of platform access record: %.', NEW.action USING ERRCODE = 'check_violation';
END
$$;

REVOKE ALL ON FUNCTION public.tenant_access_row_is_honest_history() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tenant_access_rows_are_honest ON public.superadmin_audit_log;
-- Reviewer correction (2026-12-15, applied before any live run): INSERT OR UPDATE, not INSERT alone. The append-only trigger below keys on
-- OLD.action, so an UPDATE that rewrites some OTHER audit row INTO this family matched neither trigger and bypassed the history rule.
-- Firing on NEW.action for an UPDATE too sends that rewrite into the function, whose first test refuses every UPDATE.
CREATE TRIGGER tenant_access_rows_are_honest
  BEFORE INSERT OR UPDATE ON public.superadmin_audit_log
  FOR EACH ROW WHEN (NEW.action LIKE 'tenant_access.%' OR NEW.action = 'tenant_directory.view')
  EXECUTE FUNCTION public.tenant_access_row_is_honest_history();
DROP TRIGGER IF EXISTS tenant_access_rows_are_append_only ON public.superadmin_audit_log;
CREATE TRIGGER tenant_access_rows_are_append_only
  BEFORE UPDATE OR DELETE ON public.superadmin_audit_log
  FOR EACH ROW WHEN (OLD.action LIKE 'tenant_access.%' OR OLD.action = 'tenant_directory.view')
  EXECUTE FUNCTION public.tenant_access_row_is_honest_history();

COMMIT;

-- ── AFTER (the owner runs these; each probe inside BEGIN … ROLLBACK, as postgres or the service role) ───────────────────────
--   SELECT tgname FROM pg_trigger WHERE tgname LIKE 'tenant_access_rows_%';                                         -- 2 rows
--   <P> a tenantless platform staff user id; <T> a tenant user id (platform_role null); <B> a brokerage id.
--   POSITIVE: INSERT INTO public.superadmin_audit_log (action, actor_user_id, target_type, target_id, details)
--     VALUES ('tenant_access.grant', '<P>', 'brokerage', '<B>', jsonb_build_object('purpose','troubleshoot','case_kind',
--       'customer_contact','case_id','Call 2291','note','Customer called about a missing listing',
--       'expires_at', (now() + interval '60 minutes')::text)) RETURNING id;                                         -- 1 row (call it <G>)
--   POSITIVE: the same staff member views under it:
--     INSERT INTO public.superadmin_audit_log (action, actor_user_id, target_type, target_id, details)
--       VALUES ('tenant_access.view', '<P>', 'brokerage', '<B>', jsonb_build_object('grant_id','<G>'));             -- 1 row
--   POSITIVE: INSERT … ('tenant_directory.view', '<P>', 'platform', NULL, '{}');                                    -- 1 row
--   NEGATIVE: the grant row with actor '<T>'                                                                          -- ERROR "named platform staff member"
--   NEGATIVE: the grant row with purpose 'curiosity', or with note 'look', or with expires_at now() + 1 day           -- ERROR each
--   NEGATIVE: a view naming '<G>' by another staff member, or on another brokerage, or after an end row for '<G>'      -- ERROR each
--   NEGATIVE: UPDATE public.superadmin_audit_log SET details = '{}' WHERE id = '<G>';                                -- ERROR "never changed or deleted"
--   NEGATIVE: DELETE FROM public.superadmin_audit_log WHERE action = 'tenant_access.view';                            -- ERROR "never changed or deleted"
--   CONTROL:  an unrelated audit row (action 'brokerage.suspended') inserts, updates and deletes exactly as before.
--   ROLLBACK;
--
-- ── ROLLBACK (exact inverse: this packet only ADDS objects) ─────────────────────────────────────────────────────────────────
--   BEGIN;
--   DROP TRIGGER IF EXISTS tenant_access_rows_are_append_only ON public.superadmin_audit_log;
--   DROP TRIGGER IF EXISTS tenant_access_rows_are_honest ON public.superadmin_audit_log;
--   DROP FUNCTION IF EXISTS public.tenant_access_row_is_honest_history();
--   COMMIT;
