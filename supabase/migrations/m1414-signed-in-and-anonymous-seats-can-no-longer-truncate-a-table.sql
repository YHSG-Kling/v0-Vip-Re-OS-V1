-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216043543 m1414_signed_in_and_anonymous_seats_can_no_longer_truncate_a_table; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §54). — Wave 159
-- Round Y, lane Y12.
-- m1414 — SIGNED-IN AND ANONYMOUS SEATS CAN NO LONGER TRUNCATE A TABLE (R-8, register OI-08; gate G159-N28, owner sheet Step 7).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as the postgres role, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1414". No lane and no integrator applies it. Nothing in this file
-- has been run; it was only parsed outside the repository.
--
-- WHAT IS TRUE TODAY. LIVE READ LR51 of 2026-12-07T17:56:16Z (docs/operations/WAVE159-LIVE-SECURITY-READBACK.md, LR51):
--   - public has 813 tables; anon holds TRUNCATE on 809 and authenticated on 810; 0 public function bodies name TRUNCATE.
--   - TRUNCATE is not a row-level-security command: no policy can refuse it. A role that holds the privilege empties the table
--     for every tenant at once. The public API exposes no TRUNCATE and no code here sends one (guard scripts/wave159-y12-guard.ts
--     section J scans app/, lib/, scripts/ and supabase/functions), so the privilege is a default nobody uses and a hole if a
--     path to it ever appears.
--   - The default came from the default table privileges of the roles that create tables in public (pg_default_acl), so every
--     new table inherits it again unless those defaults are changed too.
--
-- WHAT THIS CHANGES (one transaction; service_role and postgres are never named, so they keep what they hold):
--   0. STEP 0 reads pg_default_acl and the tables' owners, and REFUSES, changing nothing, when (a) a role other than postgres
--      or supabase_admin hands TRUNCATE on tables to anon, authenticated or PUBLIC by default (it names each such role; it
--      never guesses what to do with one), (b) the person running the file may not act as a role whose default it must change,
--      or (c) a table that exposes TRUNCATE belongs to a role the person running the file may not revoke for (a silent
--      no-op otherwise, which the AFTER read would show as a non-zero count).
--   1. REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated, PUBLIC.
--   2. ALTER DEFAULT PRIVILEGES, for each role step 0 found handing it out in schema public (or globally) that the runner may act
--      as — live, postgres — REVOKE TRUNCATE ON TABLES FROM anon, authenticated, PUBLIC, so a table it creates later does not
--      re-acquire it. supabase_admin's default is the platform's: postgres may not act as it on this project (pg_has_role false,
--      read 2026-12-09), so it is NAMED as a residual (RAISE NOTICE), never refused on and never silently passed.
--   3. A post-check inside the transaction: anon and authenticated hold TRUNCATE on 0 public tables, no default the runner owns
--      grants it in public, and service_role holds it on as many tables as before. Anything else raises, which rolls
--      everything back. Other schemas (storage, graphql, graphql_public, supabase_functions) are the platform's and out of scope.
--   Every other privilege (SELECT, INSERT, UPDATE, DELETE, REFERENCES, TRIGGER) is untouched.
--
-- BEFORE readback (STOP if any value differs; this is LR51's SQL verbatim, with the answer it gave on 2026-12-07 — a table made
-- since will move public_tables and the two counts together, so compare the three counts with each other, not with 813):
--   LR51 SQL:
--   SELECT now() AS read_at, (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')) AS public_tables, (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND has_table_privilege('anon', c.oid, 'TRUNCATE')) AS anon_truncate_tables, (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND has_table_privilege('authenticated', c.oid, 'TRUNCATE')) AS authenticated_truncate_tables, (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prosrc ~* '\mtruncate\M') AS public_functions_mentioning_truncate, (SELECT count(*) FROM public.transaction_documents) AS transaction_documents, (SELECT count(*) FROM public.transaction_lenders) AS transaction_lenders, (SELECT count(*) FROM public.closing_checklist_items) AS closing_checklist_items, (SELECT count(*) FROM public.transactions) AS transactions, (SELECT count(*) FROM public.transaction_participants) + (SELECT count(*) FROM public.transaction_deadlines) + (SELECT count(*) FROM public.transaction_title_escrow) + (SELECT count(*) FROM public.transaction_repair_negotiations) + (SELECT count(*) FROM public.transaction_timeline) AS r6_five_tables_rows, (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND permissive='RESTRICTIVE') AS public_restrictive, (SELECT string_agg(tablename||'.'||policyname, ', ') FROM pg_policies WHERE schemaname='public' AND permissive='RESTRICTIVE') AS restrictive_names
--   Expect on the day: anon_truncate_tables and authenticated_truncate_tables both above 0 (809 and 810 of 813 on 2026-12-07),
--   public_functions_mentioning_truncate 0. Record all three counts. If public_functions_mentioning_truncate is above 0, STOP:
--   a function body names TRUNCATE and the lane must say whether it runs as an anon or authenticated caller.
--   Then read what grants it by default (expect only the grantors named in step 0; STOP on any other). Read-only, by the
--   integrator, 2026-12-09: 12 rows, grantee anon and authenticated each — postgres in public and storage; supabase_admin in
--   public, graphql, graphql_public and supabase_functions. pg_has_role('postgres','supabase_admin','USAGE') = false. All 813
--   public tables are owned by postgres (so step 1 reaches every one of them):
--   SELECT d.defaclrole::regrole::text AS grantor, d.defaclnamespace::regnamespace::text AS in_schema, a.grantee, a.privilege_type
--     FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a WHERE d.defaclobjtype = 'r' AND a.privilege_type = 'TRUNCATE' ORDER BY 1, 2, 3;
--   Save the tables that do NOT hold the privilege today, so a rollback can restore exactly the 2026-12-07 shape:
--   SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
--      AND NOT has_table_privilege('anon', c.oid, 'TRUNCATE') ORDER BY 1;   -- repeat with 'authenticated'; 4 and 3 names on 2026-12-07
-- AFTER readback (the same LR51 SQL, plus the default-privilege read above):
--   - POSITIVE: service_role still holds TRUNCATE on the same number of tables as before; authenticated still holds SELECT, INSERT,
--     UPDATE and DELETE on the same tables as before (counts via has_table_privilege); in a non-production branch a table created
--     in public by the postgres role does NOT give anon or authenticated TRUNCATE (the default no longer grants it), and
--     scripts/n28-live-probe.ts --mode after reports TR-anon and TR-authenticated PASS (this packet is Step 7 of the owner sheet).
--   - NEGATIVE: anon_truncate_tables 0 and authenticated_truncate_tables 0 in the LR51 SQL; the default-privilege read returns no
--     row for grantor postgres in schema public (the rows left are supabase_admin's and the other platform schemas', as above); signed in as a tenant seat, the public API has no TRUNCATE route
--     (nothing to call), and the N28 probe's --truncate-temp-copy run reports every table REFUSED.
-- ROLLBACK (restores the 2026-12-07 shape; GRANT ... ON ALL TABLES also reaches the 4 and 3 tables that never held it, so re-run the
-- two REVOKEs below for the table names saved in the BEFORE step if you want it exact):
--   BEGIN;
--   GRANT TRUNCATE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
--   ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT TRUNCATE ON TABLES TO anon, authenticated;
--   COMMIT;
--
-- RISK: no spend. Writers (stripped source, lane Y12): 0 string literals in app/, lib/ and supabase/functions send a TRUNCATE
--   statement or call a function named for one; the only scripts that hold the word are guards and the probe generator, none of
--   which opens a database client. Whatever runs as service_role or postgres (migrations, the SQL editor, the dashboard) is not
--   touched. RESIDUAL, named: a table that supabase_admin (the platform role) creates in public later still hands TRUNCATE to
--   anon and authenticated, because only the platform can change that role's defaults; none of the 813 is its today, and the
--   N28 probe (TR-anon / TR-authenticated) counts every public table live, so one would show at once.

BEGIN;

-- SCOPE (integrator correction 2026-12-09, from a read-only live read of pg_default_acl): the packet changes the tables in schema
-- public and the default privileges that apply to schema public (global or IN SCHEMA public) of the grantors this runner may act
-- as. Live, those are postgres's. The platform's own defaults are NOT this packet's to change and are named, not refused on:
-- supabase_admin (which postgres may not act as on this project) in public, graphql, graphql_public and supabase_functions, and
-- postgres's in storage. The first version counted every schema and every grantor and so could only ever roll itself back.

-- STEP 0 — preconditions and the "before" count of service_role (refuses the whole packet, changing nothing).
DO $m1414_0$
DECLARE
  bad text;
BEGIN
  SELECT string_agg(DISTINCT x.grantor, ', ' ORDER BY x.grantor) INTO bad
    FROM (SELECT d.defaclrole::regrole::text AS grantor
            FROM pg_default_acl d
           CROSS JOIN LATERAL aclexplode(d.defaclacl) a
           WHERE d.defaclobjtype = 'r' AND a.privilege_type = 'TRUNCATE'
             AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
             AND (a.grantee = 0 OR a.grantee IN (SELECT r.oid FROM pg_roles r WHERE r.rolname IN ('anon', 'authenticated')))) x
   WHERE x.grantor NOT IN ('postgres', 'supabase_admin');
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'm1414 refused: default table privileges of role(s) % hand TRUNCATE to anon, authenticated or PUBLIC in schema public, and this packet only knows postgres and supabase_admin. Name them in the packet first.', bad;
  END IF;
  -- Every grantor but the platform role must be one this runner can act as; otherwise its default would silently survive.
  SELECT string_agg(DISTINCT d.defaclrole::regrole::text, ', ') INTO bad
    FROM pg_default_acl d
   CROSS JOIN LATERAL aclexplode(d.defaclacl) a
   WHERE d.defaclobjtype = 'r' AND a.privilege_type = 'TRUNCATE'
     AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
     AND (a.grantee = 0 OR a.grantee IN (SELECT r.oid FROM pg_roles r WHERE r.rolname IN ('anon', 'authenticated')))
     AND d.defaclrole::regrole::text <> 'supabase_admin'
     AND NOT pg_has_role(current_user, d.defaclrole, 'USAGE');
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'm1414 refused: % may not be acted as by %, so its default privileges cannot be changed. Run the file as a role that can.', bad, current_user;
  END IF;
  SELECT string_agg(DISTINCT pg_get_userbyid(c.relowner)::text, ', ') INTO bad
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
     AND (has_table_privilege('anon', c.oid, 'TRUNCATE') OR has_table_privilege('authenticated', c.oid, 'TRUNCATE'))
     AND NOT pg_has_role(current_user, c.relowner, 'USAGE');
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'm1414 refused: public tables owned by % expose TRUNCATE and % may not revoke on them (the REVOKE would silently change nothing).', bad, current_user;
  END IF;
  PERFORM set_config('m1414.service_role_truncate_before',
    (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND has_table_privilege('service_role', c.oid, 'TRUNCATE'))::text, true);
END
$m1414_0$;

-- STEP 1 — the tables that exist.
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated, PUBLIC;

-- STEP 2 — the tables that will exist: each grantor this runner may act as stops handing TRUNCATE out in schema public.
DO $m1414_2$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT d.defaclrole::regrole::text AS grantor, (d.defaclnamespace <> 0) AS in_schema
      FROM pg_default_acl d
     CROSS JOIN LATERAL aclexplode(d.defaclacl) a
     WHERE d.defaclobjtype = 'r' AND a.privilege_type = 'TRUNCATE'
       AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
       AND (a.grantee = 0 OR a.grantee IN (SELECT o.oid FROM pg_roles o WHERE o.rolname IN ('anon', 'authenticated')))
       AND pg_has_role(current_user, d.defaclrole, 'USAGE')
     ORDER BY 1, 2
  LOOP
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I %s REVOKE TRUNCATE ON TABLES FROM anon, authenticated, PUBLIC',
                   r.grantor, CASE WHEN r.in_schema THEN 'IN SCHEMA public' ELSE '' END);
  END LOOP;
END
$m1414_2$;

-- STEP 3 — post-check; anything unexpected raises and the whole transaction is undone. The platform role's default is NAMED.
DO $m1414_3$
DECLARE
  anon_n int; auth_n int; svc_n int; defaults_n int; platform_n int;
BEGIN
  SELECT count(*) FILTER (WHERE has_table_privilege('anon', c.oid, 'TRUNCATE')),
         count(*) FILTER (WHERE has_table_privilege('authenticated', c.oid, 'TRUNCATE')),
         count(*) FILTER (WHERE has_table_privilege('service_role', c.oid, 'TRUNCATE'))
    INTO anon_n, auth_n, svc_n
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');
  SELECT count(*) FILTER (WHERE pg_has_role(current_user, d.defaclrole, 'USAGE')),
         count(*) FILTER (WHERE NOT pg_has_role(current_user, d.defaclrole, 'USAGE'))
    INTO defaults_n, platform_n
    FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
   WHERE d.defaclobjtype = 'r' AND a.privilege_type = 'TRUNCATE'
     AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
     AND (a.grantee = 0 OR a.grantee IN (SELECT o.oid FROM pg_roles o WHERE o.rolname IN ('anon', 'authenticated')));
  IF anon_n <> 0 OR auth_n <> 0 OR defaults_n <> 0 THEN
    RAISE EXCEPTION 'm1414 refused at the post-check: anon % / authenticated % tables still hold TRUNCATE, % default grants this runner owns remain.', anon_n, auth_n, defaults_n;
  END IF;
  IF svc_n <> current_setting('m1414.service_role_truncate_before')::int THEN
    RAISE EXCEPTION 'm1414 refused at the post-check: service_role held TRUNCATE on % tables before and % after; it must not change.', current_setting('m1414.service_role_truncate_before'), svc_n;
  END IF;
  IF platform_n <> 0 THEN
    RAISE NOTICE 'm1414 residual (not changed, by design): % default entries of a platform role this runner may not act as still hand TRUNCATE to anon/authenticated for a table THAT role creates in public. No public table is owned by it today; scripts/n28-live-probe.ts counts every table live.', platform_n;
  END IF;
END
$m1414_3$;

COMMIT;
