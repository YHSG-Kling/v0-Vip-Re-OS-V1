-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216035026 m1404_an_sso_domain_routes_logins_only_once_its_tenant_proves_it_by_dns; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §35). — Wave 159
-- (round Y, lane Y7B; owner ruling Q3, addendum DG-03 — 2026-12-09)
--
-- m1404 — AN SSO DOMAIN ROUTES LOGINS ONLY ONCE ITS TENANT PROVES IT BY DNS.
--
-- WHO RUNS IT: the OWNER, as postgres, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1404". No lane and no integrator applies it. Run m1405 right after.
--
-- WHAT IS TRUE TODAY (repo reading, lane Y7B; no live read was allowed to this lane — the BEFORE readback below is the read):
--   - public.tenant_sso_connections was created live (no repo SQL). Columns per scripts/schema-snapshot.ts: id, brokerage_id,
--     email_domain, provider_type, supabase_sso_provider_id, metadata_url, status, error_detail, created_by, created_at,
--     updated_at, activated_at. brokerage_id is UNIQUE and email_domain is UNIQUE (app/actions/tenant-sso.ts header).
--   - There is NO record of who proved a domain. The only "proof" (wave 159 lane 159F4, R2C-07) was an active custom domain of
--     the same name — which makes a tenant point its website at the platform. The owner ruled (Q3): the platform hosts no tenant
--     domain; a tenant proves it controls its own e-mail domain by DNS TXT and points nothing at us.
--   - Global UNIQUE(email_domain) lets the FIRST tenant to TYPE a domain hold it forever without proving anything (squatting):
--     the real owner can never connect it.
--   - The product writes this table only on the service client (app/actions/tenant-sso.ts, lib/platform/tenant-sso.ts — the
--     only two files that name it, comment-stripped census, lane Y7B). RLS and grants for anon/authenticated are not known to
--     this lane; the BEFORE readback reads them.
--
-- WHAT THIS CHANGES:
--   1. ADD COLUMN domain_proof jsonb — the proof document the code reads and writes through exactly two functions
--      (lib/platform/tenant-sso.ts readSsoConnections / writeSsoDomainProof): the per-tenant one-time TXT challenge (token,
--      issued, expires), its status (pending / verified / lapsed), the authoritative name servers it was read from, the stored
--      evidence of every check (token hash, record name, zone, server, match), the issuer and audience pinned at registration,
--      the subdomains a proven parent approved by name, and the quarantine record of a legacy connection (m1405).
--      A shape CHECK: NULL or an object with v = 1.
--   2. UNIQUE(email_domain) becomes UNIQUE on PROVEN domains only (partial unique index): two tenants may each hold an unproven
--      claim; the first to prove it holds it, and a second proof of the same domain is refused 23505.
--   3. A trigger refuses a write that would give one identity domain (a proven primary, or a subdomain approved by name) to two
--      workspaces — one tenant per identity domain (DG-03; no federation policy exists, so none is honoured).
--   4. A trigger refuses every INSERT, UPDATE and DELETE on the table by anon or authenticated (a signed-in browser): the proof
--      is written by the service client after a DNS check, never by a session that could forge it. No product code is refused
--      (census above).
--
-- BEFORE readback (STOP if any value differs from what you recorded; record each):
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'tenant_sso_connections' AND column_name = 'domain_proof';      -- 0 rows
--   SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
--    WHERE conrelid = 'public.tenant_sso_connections'::regclass AND contype = 'u';    -- expect UNIQUE (brokerage_id), UNIQUE (email_domain)
--   SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'tenant_sso_connections';  -- record
--   SELECT policyname, cmd, roles, qual, with_check FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'tenant_sso_connections';                                           -- record
--   SELECT grantee, privilege_type FROM information_schema.role_table_grants
--    WHERE table_schema = 'public' AND table_name = 'tenant_sso_connections' AND grantee IN ('anon','authenticated'); -- record
--   SELECT status, count(*), count(supabase_sso_provider_id) FROM public.tenant_sso_connections GROUP BY 1 ORDER BY 1; -- record
--   SELECT email_domain, count(*) FROM public.tenant_sso_connections GROUP BY 1 HAVING count(*) > 1;                  -- 0 rows
-- AFTER readback:
--   - POSITIVE: the column query returns domain_proof (jsonb); pg_indexes shows tenant_sso_connections_proven_domain_key with
--     WHERE ((domain_proof -> 'primary'::text) ->> 'status'::text) = 'verified'; pg_constraint no longer shows UNIQUE (email_domain)
--     and still shows UNIQUE (brokerage_id); two triggers, tenant_sso_identity_domain_free and tenant_sso_connections_service_only;
--     as postgres (or service_role), in a transaction you ROLL BACK: two rows of two test brokerages with the same email_domain and
--     domain_proof '{"v":1}' both insert (two unproven claims coexist).
--   - NEGATIVE (same rolled-back transaction): updating BOTH rows to
--     domain_proof = '{"v":1,"primary":{"status":"verified"}}' — the second update is refused 23505; a domain_proof of '[]' or
--     '{"v":2}' is refused 23514; as a signed-in browser (PostgREST, role authenticated), PATCH /rest/v1/tenant_sso_connections
--     with {"domain_proof":{}} and POST with any row are refused 42501.
-- ROLLBACK (exact):
--   BEGIN;
--   DROP TRIGGER IF EXISTS tenant_sso_connections_service_only ON public.tenant_sso_connections;
--   DROP TRIGGER IF EXISTS tenant_sso_identity_domain_free ON public.tenant_sso_connections;
--   DROP FUNCTION IF EXISTS public.tenant_sso_connections_service_only();
--   DROP FUNCTION IF EXISTS public.tenant_sso_identity_domain_free();
--   DROP INDEX IF EXISTS public.tenant_sso_connections_proven_domain_key;
--   ALTER TABLE public.tenant_sso_connections ADD CONSTRAINT tenant_sso_connections_email_domain_key UNIQUE (email_domain);
--     -- (fails if two rows now share a domain: resolve them first; use the constraint NAME you recorded in BEFORE)
--   ALTER TABLE public.tenant_sso_connections DROP CONSTRAINT IF EXISTS tenant_sso_connections_domain_proof_shape;
--   ALTER TABLE public.tenant_sso_connections DROP COLUMN IF EXISTS domain_proof;
--   COMMIT;
--   After a rollback every SSO sign-in is refused again by the code (the proof column is absent: fail closed), which is the
--   state before this packet.
--
-- RISK: the code is written for both states. Before this packet: every SSO sign-in through /auth/callback is refused, the
--   login page offers no SSO, the settings card says the proof is unavailable, and configure saves nothing (the proof column
--   is absent → SSO_PROOF_UNAVAILABLE). After it: SSO works only for domains proven by DNS. Run m1405 next so every legacy row
--   is recorded as quarantined with a fresh challenge (until then the code treats every unproven row as quarantined anyway).

BEGIN;

-- 0. The table is the one the code knows (no other schema of it is assumed).
DO $$
BEGIN
  IF to_regclass('public.tenant_sso_connections') IS NULL THEN
    RAISE EXCEPTION 'm1404: public.tenant_sso_connections does not exist — STOP';
  END IF;
END $$;

-- 1. The proof document.
ALTER TABLE public.tenant_sso_connections ADD COLUMN IF NOT EXISTS domain_proof jsonb;
ALTER TABLE public.tenant_sso_connections DROP CONSTRAINT IF EXISTS tenant_sso_connections_domain_proof_shape;
ALTER TABLE public.tenant_sso_connections ADD CONSTRAINT tenant_sso_connections_domain_proof_shape
  CHECK (domain_proof IS NULL OR (jsonb_typeof(domain_proof) = 'object' AND domain_proof ->> 'v' = '1'));

-- 2. UNIQUE(email_domain) → unique among PROVEN domains only. The constraint (or bare unique index) on email_domain alone is
--    found by its definition, not by a guessed name.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conname FROM pg_constraint c
     WHERE c.conrelid = 'public.tenant_sso_connections'::regclass AND c.contype = 'u'
       AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.tenant_sso_connections'::regclass AND attname = 'email_domain')]
  LOOP
    EXECUTE format('ALTER TABLE public.tenant_sso_connections DROP CONSTRAINT %I', r.conname);
  END LOOP;
  FOR r IN
    SELECT i.indexrelid::regclass::text AS idx FROM pg_index i
     WHERE i.indrelid = 'public.tenant_sso_connections'::regclass AND i.indisunique AND NOT i.indisprimary
       AND i.indkey::int2[] = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.tenant_sso_connections'::regclass AND attname = 'email_domain')]
       AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid)
  LOOP
    EXECUTE format('DROP INDEX %s', r.idx);
  END LOOP;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS tenant_sso_connections_proven_domain_key
  ON public.tenant_sso_connections (email_domain)
  WHERE ((domain_proof -> 'primary') ->> 'status') = 'verified';

-- 3. One tenant per identity domain: a proven primary or an approved subdomain is held by one workspace only.
CREATE OR REPLACE FUNCTION public.tenant_sso_identity_domain_free()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d text;
BEGIN
  FOR d IN
    SELECT NEW.email_domain WHERE ((NEW.domain_proof -> 'primary') ->> 'status') = 'verified'
    UNION
    SELECT s ->> 'fqdn'
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.domain_proof -> 'subdomains') = 'array' THEN NEW.domain_proof -> 'subdomains' ELSE '[]'::jsonb END) s
     WHERE s ->> 'status' = 'verified'
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('tenant_sso_identity:' || d));
    IF EXISTS (
      SELECT 1 FROM public.tenant_sso_connections o
       WHERE o.id <> NEW.id AND o.brokerage_id <> NEW.brokerage_id
         AND ((o.email_domain = d AND ((o.domain_proof -> 'primary') ->> 'status') = 'verified')
           OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.domain_proof -> 'subdomains') = 'array' THEN o.domain_proof -> 'subdomains' ELSE '[]'::jsonb END) os
                       WHERE os ->> 'fqdn' = d AND os ->> 'status' = 'verified'))
    ) THEN
      RAISE EXCEPTION 'identity domain % is already held by another workspace', d USING ERRCODE = '23505';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tenant_sso_identity_domain_free ON public.tenant_sso_connections;
CREATE TRIGGER tenant_sso_identity_domain_free
  BEFORE INSERT OR UPDATE OF domain_proof, email_domain ON public.tenant_sso_connections
  FOR EACH ROW EXECUTE FUNCTION public.tenant_sso_identity_domain_free();

-- 4. A signed-in browser never writes a connection (so it can never forge a proof).
CREATE OR REPLACE FUNCTION public.tenant_sso_connections_service_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'single sign-on connections are written by the platform only' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tenant_sso_connections_service_only ON public.tenant_sso_connections;
CREATE TRIGGER tenant_sso_connections_service_only
  BEFORE INSERT OR UPDATE OR DELETE ON public.tenant_sso_connections
  FOR EACH ROW EXECUTE FUNCTION public.tenant_sso_connections_service_only();

REVOKE ALL ON FUNCTION public.tenant_sso_identity_domain_free() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tenant_sso_connections_service_only() FROM PUBLIC, anon, authenticated;

COMMIT;
