-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025644 m1374_an_agent_cannot_rewrite_their_own_split_fees_team_or_office; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §2). — Wave 159
--
-- m1374 — AN AGENT CANNOT REWRITE THEIR OWN SPLIT, FEES, TEAM OR OFFICE (lane 159B, review finding B, P0).
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
--
-- WHAT IS OPEN TODAY (LIVE READS LR61 2026-12-07T20:16:24Z, LR65 20:54:55Z, LR66 20:55:17Z, LR73 20:58:37Z; catalog and counts):
--   1. Policy agents_update_own (PERMISSIVE UPDATE, roles public, USING/WITH CHECK user_id = auth.uid()) and table-level
--      INSERT/UPDATE/DELETE/TRUNCATE for authenticated AND anon. The only triggers are agents_gamification_points_server_only
--      (guards gamification_points alone, and lets any statement with auth.uid() NULL through) and agents_start_date_from_agreement
--      (validates start_date). So an agent can PATCH their own row and set commission_split, every fee, team_id, location_id,
--      brokerage_id, is_active.
--   2. Policy agents_insert_own (INSERT, roles public, CHECK user_id = auth.uid()) with agents.user_id UNIQUE (LR65): any signed-in
--      user with no agents row can insert ONE, naming any brokerage_id and any split. LR66 counts 18 of 23 live users with no agents
--      row, among them 4 contact seats and 4 vendor seats.
--
-- THE END-USER TEST is the one m1373 uses, for the same reason (a current_user-only test lets SECURITY DEFINER rpcs through):
-- current_user authenticated/anon OR the JWT role claim authenticated/anon. Public functions whose bodies write public.agents
-- (LR62): award_agent_points (SECURITY DEFINER, EXECUTE service_role only, LR67) — reached only from lib/gamification/award-points.ts
-- on the service client, so its claim is service_role and it passes; award_agent_points_once calls it the same way; the invoker
-- self-test assert_cross_tenant_read_isolation inserts its agents rows before it sets any claim (LR68).
--
-- THE ONE LIST. `privileged` below is the only copy; scripts/wave159-b-guard.ts parses it, checks each name against
-- scripts/schema-snapshot.ts and checks the self-service grant is exactly the table's other columns.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.agents'::regclass AND NOT tgisinternal ORDER BY 1;   -- 2 rows (above)
--   SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'agents' ORDER BY 1;     -- 4 rows
--   SELECT has_table_privilege('anon', 'public.agents', 'UPDATE'), has_table_privilege('authenticated', 'public.agents', 'INSERT');  -- t, t

BEGIN;

CREATE OR REPLACE FUNCTION public.agents_privileged_columns_are_server_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  privileged constant text[] := ARRAY['id', 'user_id', 'brokerage_id', 'team_id', 'location_id', 'is_active', 'onboarding_status', 'commission_split', 'transaction_fee', 'desk_fee', 'technology_fee', 'eo_insurance_fee', 'royalty_percent', 'fees_autopay_enabled', 'default_payment_method_id', 'stripe_customer_id', 'anniversary_date', 'start_date', 'start_date_source', 'career_tier', 'tier_updated_at', 'gamification_points', 'ytd_gci', 'ytd_transactions', 'total_sales_lifetime', 'listings_active', 'transactions_ytd', 'ethics_completed_at', 'ethics_due_date', 'ce_hours_required', 'ce_hours_completed', 'ce_cycle_end_date', 'covering_agent_id', 'coverage_until', 'conv_ai_agent_id', 'voice_id', 'avatar_id', 'assistant_voice_id', 'assistant_avatar_id', 'prospect_voice_id', 'voice_preference', 'public_slug', 'created_at'];
  claim_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                              (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role');
  col text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') AND coalesce(claim_role, '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'An agents row is created only by the server (a provisioning door), never by a signed-in user.'
      USING ERRCODE = '42501';
  END IF;
  FOREACH col IN ARRAY privileged LOOP
    IF (to_jsonb(NEW) -> col) IS DISTINCT FROM (to_jsonb(OLD) -> col) THEN
      RAISE EXCEPTION 'agents.% is changed only by the brokerage, through its own door. You may change your own profile details.', col
        USING ERRCODE = '42501';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS agents_privileged_columns_are_server_only ON public.agents;
CREATE TRIGGER agents_privileged_columns_are_server_only
  BEFORE INSERT OR UPDATE ON public.agents
  FOR EACH ROW EXECUTE FUNCTION public.agents_privileged_columns_are_server_only();

-- A column-level REVOKE does nothing while the table-level grant stands, so the table grant goes and the self-service columns
-- come back by name.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.agents FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.agents FROM authenticated;
GRANT UPDATE (license_number, license_state, license_expiry, phone_mobile, phone_office, bio, profile_image_url, photo_url, languages, specializations, years_experience, widget_embed_enabled, widget_position, direct_mail_size_prefs, notification_preferences, updated_at) ON public.agents TO authenticated;

-- No end-user insert path exists in the code (census: both agents INSERTs run on the service client).
DROP POLICY IF EXISTS agents_insert_own ON public.agents;

COMMIT;

-- AFTER (the owner runs these):
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.agents'::regclass AND NOT tgisinternal ORDER BY 1;     -- 3 rows
--   SELECT has_table_privilege('authenticated', 'public.agents', 'INSERT'),
--          has_column_privilege('authenticated', 'public.agents', 'bio', 'UPDATE'),
--          has_column_privilege('authenticated', 'public.agents', 'commission_split', 'UPDATE'),
--          has_table_privilege('anon', 'public.agents', 'UPDATE');                                                 -- f, t, f, f
--   POSITIVE, signed in as a test agent (SET LOCAL ROLE authenticated + request.jwt.claims sub/role, BEGIN … ROLLBACK):
--     UPDATE public.agents SET bio = bio WHERE user_id = '<test user id>';                                       -- 1 row
--   POSITIVE, as service_role (BEGIN … ROLLBACK): UPDATE public.agents SET commission_split = commission_split WHERE user_id = '<test user id>';  -- 1 row
--   NEGATIVE, as the signed-in test agent: UPDATE public.agents SET commission_split = 100 WHERE user_id = '<test user id>';  -- 42501
--   NEGATIVE, as a signed-in contact seat with no agents row: INSERT INTO public.agents (user_id, brokerage_id) VALUES ('<seat>', '<any>');  -- 42501
--
-- ROLLBACK (exact inverse; restores the LR61 / LR73 state):
--   BEGIN;
--   DROP TRIGGER IF EXISTS agents_privileged_columns_are_server_only ON public.agents;
--   DROP FUNCTION IF EXISTS public.agents_privileged_columns_are_server_only();
--   REVOKE UPDATE (license_number, license_state, license_expiry, phone_mobile, phone_office, bio, profile_image_url, photo_url, languages, specializations, years_experience, widget_embed_enabled, widget_position, direct_mail_size_prefs, notification_preferences, updated_at) ON public.agents FROM authenticated;
--   GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.agents TO anon, authenticated;
--   CREATE POLICY agents_insert_own ON public.agents AS PERMISSIVE FOR INSERT TO public WITH CHECK (user_id = auth.uid());
--   COMMIT;
