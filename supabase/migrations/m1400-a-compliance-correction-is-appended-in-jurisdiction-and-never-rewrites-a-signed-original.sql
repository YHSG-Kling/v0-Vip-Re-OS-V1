-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216034608 m1400_a_compliance_correction_is_appended_in_jurisdiction_and_never_rewrites_a_signed_original; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §33). — Wave 159
-- (round Y, lane Y6) — the header above is the exact first line scripts/packet-register.ts HEADER admits; the round and lane ride here.
-- m1400 — A COMPLIANCE CORRECTION IS APPENDED, INSIDE THE OFFICER'S JURISDICTION, AND NEVER REWRITES A SIGNED ORIGINAL
-- (gate G159-N13; owner addendum 2026-12-09 §2D: "Compliance is not licensed to rewrite an executed contract, alter the original
-- signed document, fabricate a signature … After closing, use append-only correction/addendum/audit history … Ensure
-- corresponding RLS and service-door guards both authorize legitimate compliance work but refuse cross-tenant/cross-location
-- access.")
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
-- APPLY ORDER: after m1349 (every owner of record holds a recorded tenant leadership grant) and m1375. It creates NO table.
--
-- THE CODE ALREADY HOLDS THE RULE (it does not wait for this packet, and nothing in it reads an object this packet creates):
--   - lib/transactions/role-guard.ts decideDealDesk and lib/auth/deal-work-ownership.ts admit a compliance officer on a deal only
--     inside the officer's CURRENT compliance grant (lib/auth/agent-work-oversight.ts complianceGrantReach → placeInGrant);
--   - app/actions/transactions.ts updateTransaction saves a compliance officer's change through withComplianceWrite (reason,
--     version, compare-and-set, audit row) and, after close, writes a `transaction_corrected` line to transaction_timeline with
--     before / after / reason / seat / actor;
--   - app/actions/documents.ts deleteDocument refuses a signed original and any document of a closed or ended deal.
-- THIS PACKET is the database's half, for a write that does not pass through those doors (a signed-in browser's client):
--   (1) a `transaction_corrected` timeline line is never changed and never deleted while its deal exists;
--   (2) a signed original (or any document of a closed / ended deal) is never deleted, and a signed original's file is never
--       swapped, while its deal exists;
--   (3) a RESTRICTIVE update policy on transactions: a compliance_officer seat changes a deal only inside its recorded
--       jurisdiction — the same placement rule as placeInGrant. It NARROWS only the compliance_officer seat; it widens nothing.
--
-- WHAT IT DOES NOT DO (owner decisions, named in reports/159Y6.md): it does not narrow what a compliance officer READS (the
-- reviewer's tenant-wide read stays, R2A-06 / OI-F2-3), and it does not change who approves or signs a CDA (OI-Q-1).

-- ── BEFORE (the owner runs these first and keeps the output) ────────────────────────────────────────────────────────────────
--   SELECT tablename, policyname, permissive, cmd, roles, qual, with_check FROM pg_policies
--    WHERE schemaname = 'public' AND tablename IN ('transactions', 'transaction_timeline', 'transaction_documents') ORDER BY 1, 2;
--   SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public' AND c.relname IN ('transactions', 'transaction_timeline', 'transaction_documents');
--   SELECT tgrelid::regclass, tgname FROM pg_trigger
--    WHERE tgrelid IN ('public.transaction_timeline'::regclass, 'public.transaction_documents'::regclass) AND NOT tgisinternal;
--   SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_documents' AND column_name = 'signature_status';
--   SELECT count(*) FROM public.transaction_timeline WHERE activity_type = 'transaction_corrected';   -- expected 0 before the code ships

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF to_regprocedure('public.current_user_brokerage_id()') IS NULL THEN
    RAISE EXCEPTION 'm1400 refused: public.current_user_brokerage_id() is missing.';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
        AND ((table_name = 'transaction_timeline' AND column_name IN ('activity_type', 'transaction_id'))
          OR (table_name = 'transaction_documents' AND column_name IN ('status', 'signature_status', 'storage_url', 'transaction_id'))
          OR (table_name = 'transactions' AND column_name IN ('status', 'stage', 'agent_id', 'buyer_agent_id', 'seller_agent_id', 'brokerage_id')))) <> 12 THEN
    RAISE EXCEPTION 'm1400 refused: a column this packet reads is missing (expected 12).';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.transactions'::regclass) THEN
    RAISE EXCEPTION 'm1400 refused: row level security is OFF on public.transactions, so a restrictive policy would hold nothing.';
  END IF;
END $$;

BEGIN;

-- (1) A correction line is history: never changed; deleted only by the purge of its own deal (the cascade).
CREATE OR REPLACE FUNCTION public.refuse_rewrite_of_deal_correction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A deal correction is history: it is never changed. Add a new correction instead.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = OLD.transaction_id) THEN
    RAISE EXCEPTION 'A deal correction is history: it is not deleted while its deal exists.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END
$$;
DROP TRIGGER IF EXISTS deal_correction_is_append_only ON public.transaction_timeline;
CREATE TRIGGER deal_correction_is_append_only
  BEFORE UPDATE OR DELETE ON public.transaction_timeline
  FOR EACH ROW WHEN (OLD.activity_type = 'transaction_corrected')
  EXECUTE FUNCTION public.refuse_rewrite_of_deal_correction();

-- (2) A signed original is never deleted or swapped; nothing of a closed or ended deal is deleted (while the deal exists).
CREATE OR REPLACE FUNCTION public.transaction_document_is_signed_original(p_status text, p_signature jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(coalesce(p_status, '')) IN ('signed', 'executed', 'fully_signed')
      OR (jsonb_typeof(p_signature) = 'object' AND lower(coalesce(p_signature ->> 'is_signed', '')) = 'true')
      OR (jsonb_typeof(p_signature) = 'string' AND lower(p_signature #>> '{}') IN ('signed', 'executed', 'completed', 'fully_signed'))
$$;

CREATE OR REPLACE FUNCTION public.refuse_loss_of_signed_original()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_signed boolean := public.transaction_document_is_signed_original(OLD.status::text, to_jsonb(OLD.signature_status));
  v_deal record;
BEGIN
  IF OLD.transaction_id IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  SELECT t.status, t.stage INTO v_deal FROM public.transactions t WHERE t.id = OLD.transaction_id;
  IF NOT FOUND THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;   -- the deal itself is being purged (the cascade)
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF v_signed THEN
      RAISE EXCEPTION 'A signed original is never deleted. Add a correction or an addendum instead.' USING ERRCODE = 'check_violation';
    END IF;
    IF lower(coalesce(v_deal.status, '')) IN ('closed', 'funded', 'lost', 'archived') OR upper(coalesce(v_deal.stage, '')) IN ('CLOSED', 'LOST') THEN
      RAISE EXCEPTION 'A document of a closed or ended deal is never deleted. Add a correction instead.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF v_signed AND NEW.storage_url IS DISTINCT FROM OLD.storage_url THEN
    RAISE EXCEPTION 'A signed original''s file is never replaced. Upload the correction as its own document.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS signed_original_is_kept ON public.transaction_documents;
CREATE TRIGGER signed_original_is_kept
  BEFORE UPDATE OF storage_url OR DELETE ON public.transaction_documents
  FOR EACH ROW EXECUTE FUNCTION public.refuse_loss_of_signed_original();

-- (3) A compliance officer changes a deal only inside its recorded jurisdiction (placeInGrant's rule, for a deal).
CREATE OR REPLACE FUNCTION public.compliance_office_reaches_deal(p_brokerage_id uuid, p_agent_id uuid, p_buyer_agent_id uuid, p_seller_agent_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH me AS (
    SELECT u.id, u.brokerage_id, u.location_id FROM public.users u WHERE u.id = auth.uid()
  ), offices AS (
    SELECT l.id, l.managing_broker_user_id FROM public.locations l
     WHERE l.brokerage_id = p_brokerage_id AND coalesce(l.status, 'active') = 'active'
  ), grants AS (
    SELECT m.scope_kind, m.location_id, m.team_id FROM public.organization_members m, me
     WHERE m.user_id = me.id AND m.brokerage_id = p_brokerage_id AND m.revoked_at IS NULL
  ), primary_agent AS (
    -- the deal's PRIMARY agent places it (agent_id, else the first side): the placement the desk and loadDealWorkAccess use
    SELECT a.id, a.team_id, coalesce(au.location_id, a.location_id) AS office
      FROM public.agents a
      LEFT JOIN public.users au ON au.id = a.user_id AND au.brokerage_id = p_brokerage_id
     WHERE a.id = coalesce(p_agent_id, p_buyer_agent_id, p_seller_agent_id) AND a.brokerage_id = p_brokerage_id
  )
  SELECT EXISTS (
    SELECT 1 FROM me
     WHERE me.brokerage_id = p_brokerage_id
       AND (
         (SELECT count(*) FROM offices) < 2
         OR EXISTS (SELECT 1 FROM grants g WHERE g.scope_kind = 'tenant')
         OR EXISTS (SELECT 1 FROM public.agents a WHERE a.user_id = me.id AND a.brokerage_id = p_brokerage_id
                      AND a.id IN (p_agent_id, p_buyer_agent_id, p_seller_agent_id))
         OR (SELECT office FROM primary_agent) IN (
              SELECT o.id FROM offices o
               WHERE o.id IN (SELECT g.location_id FROM grants g WHERE g.scope_kind = 'location')
                  OR o.managing_broker_user_id = me.id
                  OR o.id = me.location_id)
         OR (SELECT team_id FROM primary_agent) IN (
              SELECT t.id FROM public.teams t WHERE t.team_lead_id = me.id AND t.deleted_at IS NULL AND t.brokerage_id = p_brokerage_id
              UNION SELECT g.team_id FROM grants g WHERE g.scope_kind = 'team')
       )
  )
$$;
REVOKE EXECUTE ON FUNCTION public.compliance_office_reaches_deal(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compliance_office_reaches_deal(uuid, uuid, uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_user_is_compliance_officer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.user_type = 'compliance_officer')
$$;
REVOKE EXECUTE ON FUNCTION public.current_user_is_compliance_officer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_is_compliance_officer() TO authenticated, service_role;

DROP POLICY IF EXISTS compliance_officer_changes_deals_in_jurisdiction ON public.transactions;
CREATE POLICY compliance_officer_changes_deals_in_jurisdiction ON public.transactions AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.current_user_is_compliance_officer() OR public.compliance_office_reaches_deal(brokerage_id, agent_id, buyer_agent_id, seller_agent_id))
  WITH CHECK (NOT public.current_user_is_compliance_officer() OR public.compliance_office_reaches_deal(brokerage_id, agent_id, buyer_agent_id, seller_agent_id));

COMMIT;

-- ── AFTER (the owner runs these; each probe inside BEGIN … ROLLBACK on a TEST tenant) ────────────────────────────────────────
--   SELECT policyname, permissive, cmd, qual, with_check FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'transactions' AND policyname = 'compliance_officer_changes_deals_in_jurisdiction';  -- 1 row, RESTRICTIVE, UPDATE
--   SELECT tgrelid::regclass, tgname FROM pg_trigger WHERE tgname IN ('deal_correction_is_append_only', 'signed_original_is_kept');      -- 2 rows
--   POSITIVE (signed in as a compliance officer granted office A of a two-office test tenant):
--     UPDATE public.transactions SET client_name = client_name WHERE id = '<a deal of office A>' RETURNING id;                       -- 1 row
--   NEGATIVE (the same officer): UPDATE … WHERE id = '<a deal of office B>' RETURNING id;                                             -- 0 rows
--   CONTROL  (a broker_owner with the tenant leadership grant): UPDATE … WHERE id = '<a deal of office B>' RETURNING id;               -- 1 row (unchanged)
--   NEGATIVE (service role): UPDATE public.transaction_timeline SET description = 'x' WHERE activity_type = 'transaction_corrected';  -- ERROR "never changed"
--   NEGATIVE (service role): DELETE FROM public.transaction_documents WHERE id = '<a signed test document of a live deal>';           -- ERROR "never deleted"
--   NEGATIVE (service role): UPDATE public.transaction_documents SET storage_url = 'x' WHERE id = '<the same signed document>';       -- ERROR "never replaced"
--   POSITIVE (service role): DELETE FROM public.transaction_documents WHERE id = '<an unsigned draft of an open deal>' RETURNING id;   -- 1 row
--
-- ── ROLLBACK (exact inverse: this packet only ADDS objects) ─────────────────────────────────────────────────────────────────
--   BEGIN;
--   DROP POLICY IF EXISTS compliance_officer_changes_deals_in_jurisdiction ON public.transactions;
--   DROP FUNCTION IF EXISTS public.current_user_is_compliance_officer();
--   DROP FUNCTION IF EXISTS public.compliance_office_reaches_deal(uuid, uuid, uuid, uuid);
--   DROP TRIGGER IF EXISTS signed_original_is_kept ON public.transaction_documents;
--   DROP FUNCTION IF EXISTS public.refuse_loss_of_signed_original();
--   DROP FUNCTION IF EXISTS public.transaction_document_is_signed_original(text, jsonb);
--   DROP TRIGGER IF EXISTS deal_correction_is_append_only ON public.transaction_timeline;
--   DROP FUNCTION IF EXISTS public.refuse_rewrite_of_deal_correction();
--   COMMIT;
