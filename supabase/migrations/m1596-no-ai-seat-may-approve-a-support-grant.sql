-- OWNER APPROVED AND APPLIED 2026-12-29 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator on the owner's instruction of 2026-12-29 ("Apply m1596"), after the live BEFORE state read back exactly as Step 0 pins (function md5 853f76c0c48ee235ea968784927c2aee, SECURITY DEFINER, search_path public, pg_temp; both m1401 triggers enabled and unchanged; 0 support-grant rows; 0 support sessions; 2 ai_isa_system seats, 1 human staff) — ledger 20261229120349 m1596_no_ai_seat_may_approve_a_support_grant; AFTER readback: function md5 7f29454376d2b6047c59a643261eba7c (the body proven 2026-12-23), the AI-seat rule present, both triggers enabled; one rolled-back live probe block read human approve ACCEPTED, AI approve / break-glass / review REFUSED, a human named as a tenant's AI ISA REFUSED, AI write_refused ACCEPTED, NULL author / self-approval / UPDATE still REFUSED by m1401's rules; afterwards 0 support-grant rows and 0 sessions. The recorded readbacks are transcribed in round QZ evidence 19-m1596-applied.md. — Wave 159
-- (round QZ, Dec 23, lane AU — gate N25, residual F1 of m1401). Written as an owner SQL packet; line 1 is the integrator's stamp
-- (scripts/packet-register.ts APPROVAL); the round and lane ride here.
--
-- m1596 — NO AI SEAT MAY APPROVE A SUPPORT GRANT (architectural law 4, owner: "AI manager → tool → authority → policy →
-- capability → domain service. An AI seat is a MACHINE actor; it executes and never authorises.")
--
-- WHO RUNS IT: the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as
-- postgres. ONE TRANSACTION. APPLY ORDER: after m1401 (on the live database since 2026-12-16); independent of every other packet. It creates NO
-- table, column, policy or trigger: it replaces ONE function body and keeps its name, signature, SECURITY DEFINER and
-- search_path, so both m1401 triggers keep calling it unchanged.
--
-- THE DEFECT (read live 2026-12-23, read-only). public.support_grant_row_is_honest() — the trigger function m1401 put behind
-- public.superadmin_audit_log for the 'support_grant.%' rows — admits the AUTHOR of an approval, a break-glass and a break-glass
-- review with ONE test: `EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.actor_user_id AND u.platform_role IS NOT NULL)`.
-- 'ai_isa_system' is a platform_role (users_platform_role_check), so BOTH live AI ISA seats (user_type 'system', platform_role
-- 'ai_isa_system', each named by a tenant's brokerages.ai_isa_system_user_id) pass it: a row recorded under the machine's id is
-- accepted as "a named platform staff member" approving another staff member's support session. It is the only public function
-- whose staff test is `platform_role IS NOT NULL` (census 2026-12-23: is_platform_staff, is_platform_admin and
-- can_read_tenant_financials each list human roles by name). Live today: 0 'support_grant.%' rows, 0 support sessions — the
-- defect has never been used.
--
-- THE CODE ALREADY HOLDS THE RULE (nothing in it reads anything this packet creates):
--   - app/actions/superadmin/impersonation.ts decideSupportGrantAction / declareBreakGlassAction gate on
--     requirePlatformCapability("impersonate"), which resolves lib/platform/platform-staff-roster.ts resolvePlatformRoleIdentity
--     — it answers null for 'ai_isa_system', so a machine is refused before any row is written;
--   - lib/kernel/approval-authority.ts machineDeciderRefusal (this lane) is the ONE door check for every tenant approval,
--     signature and decision door (a non-human platform_role, the service seat 'system', or any tenant's named AI ISA).
-- THIS PACKET is the database's half: the same refusal for a row written by any path, including the service role.
--
-- WHAT IT DOES: two lines of the function change, nothing else.
--   (1) NEW, before the staff test: a row whose author is an AI seat — users.platform_role = 'ai_isa_system', OR
--       users.user_type = 'system', OR named by ANY tenant's brokerages.ai_isa_system_user_id — is refused with its own message
--       ("An AI seat never approves: …"). Either column is enough: a malformed row that carries only one of them is still not a
--       person, and the answer for an approval is NO.
--   (2) CHANGED: the staff test names the HUMAN staff roles (superadmin, admin, marketing, support — the same four as
--       lib/platform/platform-staff-roster.ts PLATFORM_STAFF_ROLES and public.is_platform_staff()) instead of
--       `platform_role IS NOT NULL`, so a non-human role added later is refused by default (fail closed), never admitted.
-- WHAT IT DOES NOT CHANGE: the history rule (no UPDATE / DELETE of a 'support_grant.%' row), the session check, the self-approval
-- and break-glass author rules, every other audit row (support_grant.write_refused passes as before), the two triggers.
--
-- ROLLBACK (exact, one transaction — m1401's body byte for byte; proven in the rolled-back live probe: the restored
-- pg_get_functiondef md5 is 853f76c0c48ee235ea968784927c2aee, the BEFORE pin of Step 0):
--   BEGIN;
--   CREATE OR REPLACE FUNCTION public.support_grant_row_is_honest()
--   RETURNS trigger
--   LANGUAGE plpgsql
--   SECURITY DEFINER
--   SET search_path = public, pg_temp
--   AS $$
--   DECLARE
--     v_session_actor uuid;
--   BEGIN
--     IF TG_OP IN ('UPDATE', 'DELETE') THEN
--       RAISE EXCEPTION 'A support-grant record is history: it is never changed or deleted.' USING ERRCODE = 'check_violation';
--     END IF;
--     IF NEW.action NOT IN ('support_grant.approve', 'support_grant.break_glass', 'support_grant.break_glass_review') THEN
--       RETURN NEW;   -- support_grant.write_refused and every other audit row pass unchanged
--     END IF;
--     IF NEW.target_type IS DISTINCT FROM 'impersonation_session' OR NEW.target_id IS NULL THEN
--       RAISE EXCEPTION 'A support grant names the support session it is for.' USING ERRCODE = 'check_violation';
--     END IF;
--     SELECT s.actor_user_id INTO v_session_actor FROM public.platform_impersonation_sessions s WHERE s.id::text = NEW.target_id::text;
--     IF NOT FOUND THEN
--       RAISE EXCEPTION 'A support grant names a support session that does not exist.' USING ERRCODE = 'check_violation';
--     END IF;
--     IF NEW.actor_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.actor_user_id AND u.platform_role IS NOT NULL) THEN
--       RAISE EXCEPTION 'A support grant is recorded by a named platform staff member — never a scheduler, a model or a demo row.' USING ERRCODE = 'check_violation';
--     END IF;
--     IF NEW.action = 'support_grant.break_glass' THEN
--       IF NEW.actor_user_id IS DISTINCT FROM v_session_actor THEN
--         RAISE EXCEPTION 'A break-glass is declared by the staff member in the session.' USING ERRCODE = 'check_violation';
--       END IF;
--     ELSIF NEW.actor_user_id = v_session_actor THEN
--       RAISE EXCEPTION 'A staff member cannot approve or review their own support session.' USING ERRCODE = 'check_violation';
--     END IF;
--     RETURN NEW;
--   END
--   $$;
--   COMMIT;
--   (Strip the leading "--   " from each line. The body's lines keep m1401's indentation: two spaces per level, as above.)

begin;

-- Step 0 — refuse unless the live state is exactly what was read 2026-12-23 (the BEFORE pin). Changes nothing on refusal.
do $$
begin
  if to_regprocedure('public.support_grant_row_is_honest()') is null then
    raise exception 'm1596 refused: public.support_grant_row_is_honest() is missing (m1401 not applied?).';
  end if;
  if (select md5(pg_get_functiondef('public.support_grant_row_is_honest()'::regprocedure))) <> '853f76c0c48ee235ea968784927c2aee' then
    raise exception 'm1596 refused: public.support_grant_row_is_honest() is not the m1401 body this packet was written against.';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.support_grant_row_is_honest()'::regprocedure)
     or (select proconfig from pg_proc where oid = 'public.support_grant_row_is_honest()'::regprocedure) is distinct from array['search_path=public, pg_temp'] then
    raise exception 'm1596 refused: the function is no longer SECURITY DEFINER with search_path public, pg_temp.';
  end if;
  if (select count(*) from pg_trigger where tgrelid = 'public.superadmin_audit_log'::regclass and not tgisinternal and tgenabled = 'O'
        and ((tgname = 'support_grant_rows_are_append_only' and md5(pg_get_triggerdef(oid)) = 'bdcc6b158d03c3bf80aac8a2989135f8')
          or (tgname = 'support_grant_rows_are_honest_history' and md5(pg_get_triggerdef(oid)) = '63e1101a85ea76c89a2d9c6430cfcdd7'))) <> 2 then
    raise exception 'm1596 refused: the two m1401 triggers on public.superadmin_audit_log are not both present, enabled and unchanged.';
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.users'::regclass and conname = 'users_platform_role_check'
                  and pg_get_constraintdef(oid) like '%ai_isa_system%') then
    raise exception 'm1596 refused: users_platform_role_check no longer names ai_isa_system — re-read the roles before changing the test.';
  end if;
end $$;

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
  -- m1596 (1): an AI seat never approves, reviews or declares — either identity column, or any tenant naming it as its AI ISA.
  IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.actor_user_id AND (u.platform_role = 'ai_isa_system' OR u.user_type = 'system'))
     OR EXISTS (SELECT 1 FROM public.brokerages b WHERE b.ai_isa_system_user_id = NEW.actor_user_id) THEN
    RAISE EXCEPTION 'An AI seat never approves: a support grant is recorded by a named platform staff member, never a machine.' USING ERRCODE = 'check_violation';
  END IF;
  -- m1596 (2): the HUMAN staff roles by name (platform-staff-roster.ts PLATFORM_STAFF_ROLES, public.is_platform_staff()).
  IF NEW.actor_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.actor_user_id AND u.platform_role IN ('superadmin', 'admin', 'marketing', 'support')) THEN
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

commit;

-- ── AFTER (the owner runs these; every probe inside BEGIN … ROLLBACK, or one DO block ending in RAISE) ──────────────────────
--   SELECT md5(pg_get_functiondef('public.support_grant_row_is_honest()'::regprocedure));   -- no longer 853f76c0…
--   SELECT pg_get_functiondef('public.support_grant_row_is_honest()'::regprocedure) LIKE '%An AI seat never approves%';  -- true
--   SELECT tgname, tgenabled FROM pg_trigger WHERE tgname LIKE 'support_grant_rows_%';                    -- 2 rows, both 'O'
--   With <S> a test support session whose actor is a tenant agent <X>, <H> a human platform staff member, <M> an AI ISA seat:
--   POSITIVE: INSERT INTO public.superadmin_audit_log (action, actor_user_id, target_type, target_id, details)
--               VALUES ('support_grant.approve', '<H>', 'impersonation_session', '<S>', '{}');           -- 1 row (unchanged)
--   NEGATIVE: the same row with actor '<M>'                                                              -- ERROR "An AI seat never approves"
--   NEGATIVE: 'support_grant.break_glass' by '<M>' on a session whose actor IS '<M>'                       -- ERROR "An AI seat never approves"
--   NEGATIVE: '<H>' approving while a tenant names '<H>' as its ai_isa_system_user_id (rolled back)        -- ERROR "An AI seat never approves"
--   CONTROL:  'support_grant.write_refused' by '<M>'                                                     -- 1 row (other audit rows pass)
--   CONTROL:  the m1401 refusals still hold — actor NULL ("named platform staff member"), '<X>' approving its own session
--             ("cannot approve … their own"), UPDATE of a support_grant row ("never changed").
--   The rolled-back live proof of exactly these probes, BEFORE and AFTER and after the ROLLBACK text, is in
--   docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1596".
