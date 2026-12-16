-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216035144 m1405_a_legacy_sso_connection_is_quarantined_until_its_domain_is_proven; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §36). Part A and Part B sent as two md5-guarded blocks in one migration. — Wave 159
-- (round Y, lane Y7B; addendum DG-05, owner ruling Q5 — 2026-12-09)
--
-- m1405 — A LEGACY SSO CONNECTION IS QUARANTINED UNTIL ITS DOMAIN IS PROVEN.
--
-- WHO RUNS IT: the OWNER, as postgres, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, right AFTER m1404, after
-- reading docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1405". No lane and no integrator applies it.
-- Two parts, each its own transaction. Part A records the quarantine (no row is deleted). Part B (recommended) ends the live
-- sign-in sessions that a quarantined connection admitted without proof.
--
-- WHAT IS TRUE TODAY: every row of public.tenant_sso_connections was saved before domain ownership had to be proven. A row can
-- be 'active' with a Supabase SSO provider that routes every login on its domain to an identity provider the tenant chose,
-- without ever showing it controls the domain (the R2C-07 exploit). The code of lane Y7B already refuses every such sign-in at
-- /auth/callback (fail closed: no proven domain_proof, no admission) — this packet makes the database SAY so, row by row, and
-- issues each row a fresh one-time challenge so the broker can re-prove it.
--
-- WHAT THIS CHANGES (Part A): for every connection whose domain_proof IS NULL (none can be proven: the column is new in m1404):
--   - domain_proof := { v: 1, primary: { fqdn: email_domain, token: <64 random hex characters, gen_random_uuid() twice>,
--     issued_at: now(), expires_at: now() + 7 days, status: 'pending', …, registered: null }, subdomains: [], checks: [],
--     quarantine: { at: now(), reason: 'legacy_unproven', legacy: { status, provider_id, activated_at, error_detail } as they
--     were, released_at: null } } — the quarantine block only for a row that routed logins or holds a provider (status active or
--     error, or a provider id), the same rule as the code (app/actions/tenant-sso.ts legacyOf);
--   - status 'active' or 'error' → 'pending', and error_detail says in words why and how to re-prove it;
--   - supabase_sso_provider_id is KEPT (once the domain is proven the same provider is adopted, so its users keep their sign-in
--     identities); activated_at is kept inside the quarantine record. Nothing is deleted.
-- HOW A BROKER RE-PROVES IT: Settings → Users → SSO / SAML shows "Paused for re-proof" and the TXT record
--   `_vipagents-sso.<domain>` with its value. The broker publishes it at the domain's own DNS provider and presses Verify. The
--   platform reads the record from the domain's authoritative name servers, stores the evidence, adopts the kept provider when it
--   still answers for the same identity provider (else registers a new one for the proven domain only), pins the issuer and the
--   audience, and sets the row active; the quarantine record gets released_at and stays as history.
-- WHAT THIS CHANGES (Part B, recommended): deletes from auth.sessions the sessions of SSO identities whose provider belongs to a
--   quarantined connection (their refresh tokens go with them, ON DELETE CASCADE). Those people sign in again with a password or
--   a magic link, or by SSO once the domain is proven. Without Part B a session admitted before the quarantine keeps refreshing
--   until it ends on its own — the callback is not on the refresh path.
--
-- BEFORE readback (record each; STOP if the first returns 0 rows):
--   SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_sso_connections'
--      AND column_name = 'domain_proof';                                                                   -- 1 row (m1404 applied)
--   SELECT status, count(*), count(supabase_sso_provider_id), count(domain_proof)
--     FROM public.tenant_sso_connections GROUP BY 1 ORDER BY 1;                                           -- record (the inventory)
--   SELECT id, brokerage_id, email_domain, status, supabase_sso_provider_id, activated_at
--     FROM public.tenant_sso_connections WHERE domain_proof IS NULL ORDER BY created_at;                  -- the rows Part A changes
--   SELECT i.provider, count(DISTINCT s.id) FROM auth.identities i JOIN auth.sessions s ON s.user_id = i.user_id
--    WHERE i.provider LIKE 'sso:%' GROUP BY 1;                                                             -- the sessions Part B ends
-- AFTER readback:
--   - POSITIVE: SELECT count(*) FROM public.tenant_sso_connections WHERE domain_proof IS NULL → 0; the row count is unchanged
--     from BEFORE (nothing deleted); every row that was active/error is now pending with
--     jsonb_typeof(domain_proof -> 'quarantine') = 'object' and (domain_proof -> 'quarantine' -> 'legacy' ->> 'provider_id')
--     equal to its kept supabase_sso_provider_id; each primary token is 64 hex characters and distinct.
--   - NEGATIVE: SELECT count(*) FROM public.tenant_sso_connections WHERE status = 'active' AND
--     ((domain_proof -> 'primary') ->> 'status') IS DISTINCT FROM 'verified' → 0 (no unproven row routes logins); after Part B the
--     session query above returns no row for a quarantined provider; a sign-in by SSO on a quarantined domain lands on
--     /login?sso=refused.
-- ROLLBACK (Part A, exact — restores each row from its own quarantine record; Part B cannot be rolled back: ended sessions
--   are ended, and people sign in again):
--   BEGIN;
--   UPDATE public.tenant_sso_connections c
--      SET status = coalesce(c.domain_proof -> 'quarantine' -> 'legacy' ->> 'status', c.status),
--          error_detail = c.domain_proof -> 'quarantine' -> 'legacy' ->> 'error_detail',
--          domain_proof = NULL, updated_at = now()
--    WHERE (c.domain_proof -> 'quarantine' ->> 'reason') = 'legacy_unproven' AND (c.domain_proof -> 'quarantine' ->> 'released_at') IS NULL
--       OR jsonb_typeof(c.domain_proof -> 'quarantine') = 'null' AND (c.domain_proof -> 'checks') = '[]'::jsonb;
--   COMMIT;
--   (A rolled-back row is still refused at sign-in by the code: no proven domain_proof, no admission.)

-- ═══ Part A — record the quarantine and issue each row a fresh challenge ═══
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenant_sso_connections' AND column_name = 'domain_proof') THEN
    RAISE EXCEPTION 'm1405: run m1404 first (tenant_sso_connections.domain_proof is absent) — STOP';
  END IF;
END $$;

UPDATE public.tenant_sso_connections c
   SET domain_proof = jsonb_build_object(
         'v', 1,
         'primary', jsonb_build_object(
           'fqdn', c.email_domain,
           'token', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
           'issued_at', to_jsonb(now()), 'expires_at', to_jsonb(now() + interval '7 days'), 'status', 'pending',
           'verified_at', NULL, 'last_checked_at', NULL, 'last_verified_at', NULL, 'authoritative_ns', '[]'::jsonb, 'registered', NULL),
         'subdomains', '[]'::jsonb,
         'checks', '[]'::jsonb,
         'quarantine', CASE WHEN c.status IN ('active', 'error') OR c.supabase_sso_provider_id IS NOT NULL THEN jsonb_build_object(
           'at', to_jsonb(now()), 'reason', 'legacy_unproven',
           'legacy', jsonb_build_object('status', c.status, 'provider_id', c.supabase_sso_provider_id, 'activated_at', c.activated_at, 'error_detail', c.error_detail),
           'released_at', NULL) ELSE NULL END),
       status = CASE WHEN c.status IN ('active', 'error') THEN 'pending' ELSE c.status END,
       error_detail = CASE WHEN c.status IN ('active', 'error') OR c.supabase_sso_provider_id IS NOT NULL
         THEN 'Paused: this connection was set up before domain ownership had to be proven, so it signs no one in until you prove you own the domain. Publish the TXT record shown and press Verify.'
         ELSE c.error_detail END,
       updated_at = now()
 WHERE c.domain_proof IS NULL
RETURNING c.id, c.brokerage_id, c.email_domain, c.status, c.supabase_sso_provider_id,
          jsonb_typeof(c.domain_proof -> 'quarantine') = 'object' AS quarantined;   -- save this output: it is the evidence

COMMIT;

-- ═══ Part B (recommended) — end the sessions a quarantined connection admitted without proof ═══
BEGIN;

DELETE FROM auth.sessions s
 USING auth.identities i, public.tenant_sso_connections c
 WHERE i.user_id = s.user_id
   AND c.supabase_sso_provider_id IS NOT NULL
   AND i.provider = 'sso:' || c.supabase_sso_provider_id
   AND jsonb_typeof(c.domain_proof -> 'quarantine') = 'object'
   AND (c.domain_proof -> 'quarantine' ->> 'released_at') IS NULL
RETURNING s.id, s.user_id, i.provider;   -- save this output

COMMIT;
