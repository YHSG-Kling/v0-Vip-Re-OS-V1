-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025538 m1373_a_user_cannot_rewrite_their_own_role_tenant_or_office; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §1). — Wave 159
--
-- m1373 — A USER CANNOT REWRITE THEIR OWN ROLE, TENANT OR OFFICE (lane 159B, review finding A, P0).
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
--
-- WHAT IS OPEN TODAY (LIVE READS LR61 2026-12-07T20:16:24Z, LR62–LR63 20:17Z, LR73 20:58:37Z, LR79 21:03:23Z; catalog only):
--   1. Policy "Users can update own row" (PERMISSIVE UPDATE, authenticated, USING/WITH CHECK id = auth.uid()) and table-level
--      INSERT/UPDATE/DELETE/TRUNCATE for BOTH authenticated and anon. No trigger on public.users. So any signed-in user can
--      PATCH /rest/v1/users?id=eq.<self> and set platform_role, user_type, brokerage_id, location_id, team_id, role, status.
--   2. Policy "Users can insert own row" (INSERT, authenticated, CHECK id = auth.uid()): a user whose row is absent can insert it
--      with any role and tenant.
--   3. public.repoint_user_identity(p_from, p_to) is SECURITY DEFINER and EXECUTE is granted to anon AND authenticated. It copies
--      p_from's whole users row (platform_role, user_type, brokerage_id included) onto id p_to when p_to has none, repoints every
--      foreign key and deletes p_from: any caller can take over any identity.
--   4. public.handle_new_auth_user() (AFTER INSERT ON auth.users) takes brokerage_id and user_type from raw_user_meta_data, which
--      the PUBLIC sign-up endpoint lets the person choose: a sign-up can name its own tenant and role.
--
-- THE TEST THIS PACKET USES FOR "AN END USER IS WRITING". A statement is an end user's when current_user is authenticated or anon
-- OR the PostgREST JWT role claim is authenticated or anon. The claim half is the point: inside a SECURITY DEFINER function
-- current_user is the function's owner (postgres), so a current_user-only test would let every definer rpc an end user can call
-- rewrite these columns for them. Under this test:
--   - service_role (every server door built on lib/supabase/service.ts) passes: current_user service_role, claim service_role;
--   - pg_cron, the SQL editor and GoTrue (supabase_auth_admin, which runs handle_new_auth_user) pass: no JWT claim at all;
--   - a SECURITY DEFINER rpc owned by postgres, CALLED BY AN END USER through PostgREST, is REFUSED if it changes a privileged
--     column, because the request's claim still says authenticated. The public functions whose bodies write public.users today
--     (LR62): repoint_user_identity (closed below as well), handle_new_auth_user (no claim: passes), and the two invoker
--     self-tests assert_cross_tenant_read_isolation / assert_tenant_isolation, whose users INSERTs run BEFORE they set any claim
--     (LR68 2026-12-07T20:55:37Z), so the owner running them from the SQL editor passes.
--
-- THE ONE LIST. `privileged` below is the only copy of the users columns an end user may not change; scripts/wave159-b-guard.ts
-- parses it, checks every name against scripts/schema-snapshot.ts, and checks that the self-service grant below is exactly the
-- table's other columns. Self-service (the person's own name, phone and preferences) stays writable through the existing policy.
--
-- BEFORE (run first; quote the results; STOP if any differs):
--   SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND NOT tgisinternal;                         -- 0
--   SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users' ORDER BY 1;                 -- 3 rows
--   SELECT has_table_privilege('anon', 'public.users', 'UPDATE'), has_table_privilege('authenticated', 'public.users', 'UPDATE'),
--          has_function_privilege('anon', 'public.repoint_user_identity(uuid, uuid)', 'EXECUTE');                          -- t, t, t
--   SELECT count(*) FROM public.users WHERE platform_role IS NOT NULL;                                                     -- 3 (LR66)

BEGIN;

-- 1. The privileged columns are written only by the server.
CREATE OR REPLACE FUNCTION public.users_privileged_columns_are_server_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  privileged constant text[] := ARRAY['id', 'email', 'user_type', 'role', 'platform_role', 'brokerage_id', 'brokerage', 'location_id', 'team_id', 'status', 'is_contact', 'contact_type', 'contact_persona', 'username', 'password_hash', 'created_by', 'created_at', 'deleted_at'];
  claim_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                              (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role');
  col text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') AND coalesce(claim_role, '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'A users row is created only by the server (sign-up or an invite), never by a signed-in user.'
      USING ERRCODE = '42501';
  END IF;
  FOREACH col IN ARRAY privileged LOOP
    IF (to_jsonb(NEW) -> col) IS DISTINCT FROM (to_jsonb(OLD) -> col) THEN
      RAISE EXCEPTION 'users.% is changed only by the server. You may change your own name, phone and preferences.', col
        USING ERRCODE = '42501';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_privileged_columns_are_server_only ON public.users;
CREATE TRIGGER users_privileged_columns_are_server_only
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.users_privileged_columns_are_server_only();

-- 2. Grants. A column-level REVOKE does nothing while a table-level grant stands (the table grant covers every column), so the
--    table-level write grants go first and the self-service columns are granted back by name. Anon writes nothing.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.users FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.users FROM authenticated;
GRANT UPDATE (first_name, last_name, phone, assistant_wake_name, email_signature, predictive_auto_send_opt_out, personal_website_url, presentation_take, communication_preferences, updated_at, last_dashboard_visit_at) ON public.users TO authenticated;

-- 3. No end-user insert path exists in the code (census: every users INSERT/upsert runs on the service client).
DROP POLICY IF EXISTS "Users can insert own row" ON public.users;

-- 4. Identity repointing is a server act.
REVOKE EXECUTE ON FUNCTION public.repoint_user_identity(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repoint_user_identity(uuid, uuid) TO service_role;

-- 5. A sign-up cannot choose its tenant or role. Only app_metadata (settable by the service role alone) may seed them; every
--    invite door writes the users row itself on the service client (census in the owner section; the invitation re-send,
--    lib/kernel/users.ts redispatchInvitation, was the one that leaned on this seed and now writes the row too). A seat that no
--    server door has typed yet (a self-created account: an OTP sign-in or sign-up with an unknown e-mail) is seeded as the
--    least-privileged type, 'contact', with no tenant — never 'agent' (LR90 2026-12-07T21:44:03Z: users.user_type is NOT NULL
--    with no default, so the trigger must name one).
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  meta_full_name text;
  parsed_first   text;
  parsed_last    text;
BEGIN
  meta_full_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    NULLIF(TRIM(BOTH ' ' FROM
      COALESCE(NEW.raw_user_meta_data->>'first_name','') ||
      ' ' ||
      COALESCE(NEW.raw_user_meta_data->>'last_name','')
    ), '')
  );
  parsed_first := COALESCE(
    NEW.raw_user_meta_data->>'first_name',
    split_part(COALESCE(meta_full_name, ''), ' ', 1)
  );
  parsed_last := COALESCE(
    NEW.raw_user_meta_data->>'last_name',
    NULLIF(
      regexp_replace(COALESCE(meta_full_name, ''), '^\S+\s*', ''),
      ''
    )
  );
  INSERT INTO public.users (
    id, email, first_name, last_name, brokerage_id, user_type, is_contact, created_at, updated_at
  ) VALUES (
    NEW.id, NEW.email,
    COALESCE(NULLIF(parsed_first, ''), ''), COALESCE(NULLIF(parsed_last, ''), ''),
    NULLIF(NEW.raw_app_meta_data->>'brokerage_id', '')::uuid,
    COALESCE(NULLIF(NEW.raw_app_meta_data->>'user_type', ''), 'contact'),
    false, NOW(), NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    email        = EXCLUDED.email,
    first_name   = COALESCE(NULLIF(EXCLUDED.first_name, ''), public.users.first_name),
    last_name    = COALESCE(NULLIF(EXCLUDED.last_name, ''),  public.users.last_name),
    brokerage_id = COALESCE(public.users.brokerage_id, EXCLUDED.brokerage_id),
    user_type    = COALESCE(public.users.user_type, EXCLUDED.user_type),
    updated_at   = NOW();
  RETURN NEW;
END;
$function$;

COMMIT;

-- AFTER (the owner runs these; never a lane):
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND NOT tgisinternal;          -- users_privileged_columns_are_server_only
--   SELECT has_table_privilege('anon', 'public.users', 'UPDATE'), has_table_privilege('authenticated', 'public.users', 'UPDATE'),
--          has_column_privilege('authenticated', 'public.users', 'first_name', 'UPDATE'),
--          has_column_privilege('authenticated', 'public.users', 'platform_role', 'UPDATE'),
--          has_function_privilege('anon', 'public.repoint_user_identity(uuid, uuid)', 'EXECUTE');                          -- f, f, t, f, f
--   POSITIVE, signed in as a test user (SQL editor: SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims',
--     json_build_object('sub', '<test user id>', 'role', 'authenticated')::text, true); inside BEGIN … ROLLBACK):
--     UPDATE public.users SET first_name = first_name WHERE id = '<test user id>';                                     -- 1 row
--   POSITIVE, as service_role (RESET ROLE; SET LOCAL ROLE service_role; inside BEGIN … ROLLBACK):
--     UPDATE public.users SET status = status, team_id = team_id WHERE id = '<test user id>';                           -- 1 row
--   NEGATIVE, as the same signed-in test user: UPDATE public.users SET user_type = 'admin' WHERE id = '<test user id>'; -- 42501
--   NEGATIVE: SELECT public.repoint_user_identity('<a>', '<b>') as authenticated                                       -- 42501
--   NEGATIVE, a public sign-up of a NEW test e-mail sending data {user_type: 'admin', brokerage_id: '<a tenant>'} (Auth API, anon key),
--     then as service_role: SELECT user_type, brokerage_id FROM public.users WHERE email = '<that e-mail>';            -- contact, NULL
--   POSITIVE, an admin invite through the product (Users › Invite) of a NEW test e-mail: the same read                  -- the invited type, the tenant
--
-- ROLLBACK (exact inverse; restores the LR61 / LR73 / LR79 state):
--   BEGIN;
--   DROP TRIGGER IF EXISTS users_privileged_columns_are_server_only ON public.users;
--   DROP FUNCTION IF EXISTS public.users_privileged_columns_are_server_only();
--   REVOKE UPDATE (first_name, last_name, phone, assistant_wake_name, email_signature, predictive_auto_send_opt_out, personal_website_url, presentation_take, communication_preferences, updated_at, last_dashboard_visit_at) ON public.users FROM authenticated;
--   GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.users TO anon, authenticated;
--   CREATE POLICY "Users can insert own row" ON public.users AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (id = auth.uid());
--   GRANT EXECUTE ON FUNCTION public.repoint_user_identity(uuid, uuid) TO PUBLIC, anon, authenticated;
--   -- handle_new_auth_user: re-run its LR79 text (raw_user_meta_data for brokerage_id and user_type; brokerage_id =
--   -- COALESCE(EXCLUDED.brokerage_id, public.users.brokerage_id) on conflict), quoted in full in the owner section.
--   COMMIT;
