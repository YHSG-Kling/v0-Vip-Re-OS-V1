-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216035607 m1407_a_twin_grant_is_never_rewritten_and_its_evidence_is_not_read_tenant_wide; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §38). — Wave 159
-- (round Y, lane Y8) m1407 — A TWIN GRANT IS NEVER REWRITTEN OR ERASED, AND ITS EVIDENCE IS NOT READ TENANT-WIDE (DG-02).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1407". No lane and no integrator applies it. Apply AFTER m1406.
--
-- WHY.
--   1. IMMUTABLE HISTORY (DG-02). Today nothing in the database stops a row of agent_voice_consents being edited or deleted: a
--      service-role write could widen a recorded grant's uses or channels, move it to another person, un-withdraw it, or erase
--      it, and the record would show only the result. The code never does (lib/did/voice-consent.ts writes a NEW row for every
--      grant and supersedes the old one by stamping it withdrawn), but "the code never does" is not evidence. This packet makes
--      the history append-only IN THE DATABASE:
--        · UPDATE may change ONLY the withdrawal stamp (revoked_at, revoked_by_user_id — once, from NULL) and the withdrawal's
--          reach (revocation_reach, m1261). Every other column is frozen; a withdrawal is final.
--        · DELETE is refused, except the cascade from deleting the tenant (brokerages) or the agent (agents) that m1125 declared
--          (ON DELETE CASCADE) — those arrive from the foreign key's own trigger, so pg_trigger_depth() > 1.
--        · TRUNCATE is refused.
--      Writers this keeps working (read 2026-12-09; every write is the service client in lib/did/voice-consent.ts):
--        INSERT — recordVoiceOnlyConsent, writeTwinGrantRow; UPDATE revoked_at/revoked_by_user_id — withdrawRowsById,
--        withdrawVoiceConsent (both `.is("revoked_at", null)`, so never a second stamp); UPDATE revocation_reach —
--        revokeClonedVoiceEverywhere. No code path deletes a row (app/actions/privacy/data-subject-requests.ts:488 only reads).
--   2. THE EVIDENCE STAYS WITH ITS OWNER AND THE TENANT'S STAFF. The m1125 policy agent_voice_consents_tenant_read lets EVERY
--      member of the tenant read EVERY row. After m1406 a row holds the grantor's network address and device (the DG-02 device
--      notice) and staff evidence notes. A signed-in agent could read a colleague's. The policy is re-created: the row's
--      tenant AND (the row's own person — voice owner, consenter, or the agent's own seat — OR a tenant admin seat). The seat
--      list is TENANT_ADMIN_USER_TYPES (lib/auth/resolve-user-role.ts; CLAUDE.md §4): broker, broker_admin, broker_owner,
--      team_lead, admin, compliance_officer. No code reads this table on a session client (every reader is the service client
--      in lib/did/voice-consent.ts or the DSR export), so no working path changes. There is still no insert / update / delete
--      policy, and anon / authenticated lose INSERT, UPDATE, DELETE and TRUNCATE (no policy admits them today; TRUNCATE is not
--      governed by row security at all).
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, cmd, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'agent_voice_consents' ORDER BY 1;
--     -- 1 row: agent_voice_consents_tenant_read · SELECT · (brokerage_id IN ( SELECT user_brokerage_ids() AS user_brokerage_ids))
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.agent_voice_consents'::regclass AND NOT tgisinternal;
--     -- 0 rows
--   SELECT has_table_privilege('authenticated', 'public.agent_voice_consents', 'UPDATE'),
--          has_table_privilege('anon', 'public.agent_voice_consents', 'DELETE');          -- record both
--   SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'agent_voice_consents'
--      AND column_name = 'twin_grant';                                                      -- 1 (m1406 applied first)
--   SELECT count(*) FROM pg_proc WHERE proname IN ('user_brokerage_ids', 'current_user_type', 'current_user_agent_id')
--      AND pronamespace = 'public'::regnamespace;                                            -- 3
--
-- AFTER readback:
--   - The policy query: 1 row, agent_voice_consents_tenant_read · SELECT, naming user_brokerage_ids(), auth.uid(),
--     current_user_agent_id() and current_user_type(). The trigger query: agent_voice_consents_history_is_kept and
--     agent_voice_consents_never_truncated. Both privilege checks: false.
--   - POSITIVE (BEGIN … ROLLBACK, a row <R> that is live):
--       UPDATE public.agent_voice_consents SET revoked_at = now(), revoked_by_user_id = consented_by_user_id WHERE id = '<R>';  -- 1 row
--       UPDATE public.agent_voice_consents SET revocation_reach = '{"x":1}' WHERE id = '<R>';                                   -- 1 row
--       DELETE FROM public.brokerages WHERE id = '<a test tenant with one consent row>';           -- succeeds; its rows cascade
--       signed in (SET LOCAL ROLE authenticated; request.jwt.claims) as the row's own agent: SELECT … WHERE id = '<R>' → 1 row;
--       as a compliance_officer of the same tenant → 1 row.
--   - NEGATIVE (each refused 42501 "agent_voice_consents keeps its history …"):
--       UPDATE … SET allowed_uses = ARRAY['ai_isa_phone'] WHERE id = '<R>';
--       UPDATE … SET twin_grant = twin_grant || '{"channels":["website_embed"]}' WHERE id = '<R>';
--       UPDATE … SET revoked_at = NULL, revoked_by_user_id = NULL WHERE id = '<a withdrawn row>';     (a withdrawal is final)
--       DELETE FROM public.agent_voice_consents WHERE id = '<R>';      TRUNCATE public.agent_voice_consents;
--     and signed in as ANOTHER agent of the same tenant: SELECT … WHERE id = '<R>' → 0 rows.
--
-- ROLLBACK (exact inverse; restores the m1125 policy and the default grants):
--   BEGIN;
--   DROP TRIGGER IF EXISTS agent_voice_consents_never_truncated ON public.agent_voice_consents;
--   DROP TRIGGER IF EXISTS agent_voice_consents_history_is_kept ON public.agent_voice_consents;
--   DROP FUNCTION IF EXISTS public.agent_voice_consents_history_is_kept();
--   DROP POLICY IF EXISTS agent_voice_consents_tenant_read ON public.agent_voice_consents;
--   CREATE POLICY agent_voice_consents_tenant_read ON public.agent_voice_consents
--     FOR SELECT USING (brokerage_id IN (SELECT user_brokerage_ids()));
--   GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.agent_voice_consents TO anon, authenticated;
--   COMMIT;
--   (restore the grants only to the values the BEFORE readback recorded.)

BEGIN;

CREATE OR REPLACE FUNCTION public.agent_voice_consents_history_is_kept()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'agent_voice_consents keeps its history: it is never truncated' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- The tenant's or the agent's own deletion cascades here through the foreign key's trigger (depth > 1). Nothing else deletes.
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'agent_voice_consents keeps its history: a grant is withdrawn (revoked_at), never deleted' USING ERRCODE = '42501';
  END IF;
  -- UPDATE: only the withdrawal stamp and its reach may change.
  IF (to_jsonb(NEW) - ARRAY['revoked_at', 'revoked_by_user_id', 'revocation_reach'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['revoked_at', 'revoked_by_user_id', 'revocation_reach']) THEN
    RAISE EXCEPTION 'agent_voice_consents keeps its history: a recorded grant is never edited — record a new one' USING ERRCODE = '42501';
  END IF;
  IF OLD.revoked_at IS NOT NULL
     AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_by_user_id IS DISTINCT FROM OLD.revoked_by_user_id) THEN
    RAISE EXCEPTION 'agent_voice_consents keeps its history: a withdrawal is final' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS agent_voice_consents_history_is_kept ON public.agent_voice_consents;
CREATE TRIGGER agent_voice_consents_history_is_kept
  BEFORE UPDATE OR DELETE ON public.agent_voice_consents
  FOR EACH ROW EXECUTE FUNCTION public.agent_voice_consents_history_is_kept();

DROP TRIGGER IF EXISTS agent_voice_consents_never_truncated ON public.agent_voice_consents;
CREATE TRIGGER agent_voice_consents_never_truncated
  BEFORE TRUNCATE ON public.agent_voice_consents
  FOR EACH STATEMENT EXECUTE FUNCTION public.agent_voice_consents_history_is_kept();

ALTER TABLE public.agent_voice_consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS agent_voice_consents_tenant_read ON public.agent_voice_consents;
CREATE POLICY agent_voice_consents_tenant_read ON public.agent_voice_consents
  FOR SELECT USING (
    brokerage_id IN (SELECT user_brokerage_ids())
    AND (
      voice_owner_user_id = auth.uid()
      OR consented_by_user_id = auth.uid()
      OR (agent_id IS NOT NULL AND agent_id = public.current_user_agent_id())
      OR coalesce(public.current_user_type(), '') IN ('broker', 'broker_admin', 'broker_owner', 'team_lead', 'admin', 'compliance_officer')
    )
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.agent_voice_consents FROM anon, authenticated;

COMMENT ON TRIGGER agent_voice_consents_history_is_kept ON public.agent_voice_consents IS
  'Wave 159 (Y8, DG-02): the grant ledger is append-only — only the one-time withdrawal stamp and its reach change; a row is deleted only by its tenant''s or agent''s cascade.';

COMMIT;
