-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025828 m1380_a_cda_is_approved_and_signed_by_its_approvers_not_its_agent; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §6). — Wave 159
--
-- m1380 — A CDA IS APPROVED AND SIGNED BY ITS APPROVERS, NOT BY ITS AGENT (R2A-13).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1380". No lane and no integrator applies it.
--
-- WHAT IS TRUE TODAY. LIVE READ 2026-12-07T21:20:09Z (pg_policies), 21:20:43Z (column grants), 21:20:56Z (table grants,
-- triggers), 21:21:14Z (row count), 21:25:04Z (CHECKs), 21:25:42Z (fingerprints), 21:29:28Z (column defaults); lane 159B2.
--   - closing_disclosure_agreement_tenant_insert / _update / _delete = is_platform_admin() OR (has_brokerage_access(brokerage_id)
--     AND (is_brokerage_finance_admin() OR agent_id = current_user_agent_id())). Plus _compliance_insert / _compliance_update for
--     is_compliance_officer_role().
--   - anon and authenticated hold table INSERT/UPDATE/DELETE: all 50 columns, status, broker_approved_at,
--     compliance_approved_by/at, signature_check_passed, gross_commission, agent_net, brokerage_net, agent_id and brokerage_id
--     included. 0 triggers. 0 rows.
--   - So the CDA's own agent can PATCH status='approved', broker_approved_at=now(), agent_net=X through PostgREST, and
--     sendCdaToTitleAction (app/actions/cda-portal.ts) reads exactly those columns (lib/transactions/cda-signing-policy.ts
--     canSendCdaToTitle: status = approved AND broker signed) — the disbursement authorization goes to title with X, without a
--     compliance approval or a broker signature. The UPDATE WITH CHECK also never names the deal, so a row can be re-pointed.
--   - Fingerprints:
--       closing_disclosure_agreement_compliance_insert  e26dd40fa63dbcff9aed43c144a2e8f1   (NOT changed)
--       closing_disclosure_agreement_compliance_update  a6a98e4c7538f27f9a1f130e76783043   (NOT changed)
--       closing_disclosure_agreement_tenant_delete      13d33f71b21fb58fb834121c370c75a8
--       closing_disclosure_agreement_tenant_insert      5f85178d864a610cf09f9d4efc27e069
--       closing_disclosure_agreement_tenant_select      240c1f6f190fb0287a14f685255660d6   (NOT changed)
--       closing_disclosure_agreement_tenant_update      4f450261f361edacec1ecfb7fc0c1911
--
-- WHAT THIS CHANGES. The agent still DRAFTS, SUBMITS and attaches documents to their own CDA on their own session — that is
-- the product (app/actions/cda-portal.ts draftOrUpdateCdaAction, submitCdaForApprovalAction). What the agent can no longer do
-- is the approver's part:
--   1. _tenant_delete: the finance seat only (no session code deletes a CDA; the agent arm goes).
--   2. _tenant_insert / _tenant_update WITH CHECK: the row's deal must be a deal of the writer's tenant, and on the agent arm
--      the deal's own agent must be the writer (transactions.agent_id = current_user_agent_id()), so a row cannot be moved to
--      another deal, agent or tenant. USING on _tenant_update is unchanged.
--   3. A BEFORE INSERT OR UPDATE trigger, closing_disclosure_agreement_approval_is_the_approvers(), refuses (42501) a signed-in
--      caller who is NOT an approver (is_platform_admin(), is_brokerage_finance_admin(), is_compliance_officer_role() — the
--      live mirror of CDA_APPROVE_ROLES in lib/transactions/cda-signing-policy.ts) when it:
--        - inserts a CDA in any status other than awaiting_preliminary_cd / pending / drafting, or with any approval,
--          signature-check, override, sent-to-title or closed field already filled;
--        - changes broker_approved_at, broker_id, compliance_approved_at, compliance_approved_by, signature_check_passed,
--          missing_docs, manual_override_at/_by/_reason, changes_requested_at/_by/_notes, sent_to_title_at/_method/_recipient,
--          closed_at, agent_id, brokerage_id or transaction_id;
--        - moves status anywhere but (awaiting_preliminary_cd | pending | drafting | changes_requested | submitted) →
--          (drafting | submitted);
--        - changes gross_commission, agent_net, brokerage_net or commission_breakdown once the CDA has left those draftable
--          statuses (approved, rejected, cancelled).
--      A caller with no signed-in user (auth.uid() IS NULL: the service role, the SQL editor, cron) is not judged — the
--      service-client doors gate in code, and anon loses its write grants below.
--   4. REVOKE INSERT, UPDATE, DELETE ON the table FROM anon. authenticated keeps its grants (one role for every seat; the
--      trigger and the policies are the per-seat rule).
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'closing_disclosure_agreement' ORDER BY 1;   -- the six fingerprints above
--   SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.closing_disclosure_agreement'::regclass AND NOT tgisinternal;  -- 0
--   SELECT count(*) FROM public.closing_disclosure_agreement;                                   -- 0 (record it)
-- AFTER readback:
--   - POSITIVE: the three _compliance_* / _select fingerprints are unchanged; pg_trigger lists
--     closing_disclosure_agreement_approval_is_the_approvers; in a non-production branch, signed in as the deal's agent, the
--     draft door saves money figures on a drafting CDA and submits it; signed in as a broker the approve/sign doors succeed.
--   - NEGATIVE: has_table_privilege('anon', 'public.closing_disclosure_agreement', 'UPDATE') is false; signed in as the deal's
--     agent, PATCH /rest/v1/closing_disclosure_agreement?id=eq.<cda> {"status":"approved","broker_approved_at":"now()"} is
--     refused 42501, and so is {"agent_net": 1} on an approved CDA.
-- ROLLBACK (exact; restores the 2026-12-07 text):
--   BEGIN;
--   DROP TRIGGER IF EXISTS closing_disclosure_agreement_approval_is_the_approvers ON public.closing_disclosure_agreement;
--   DROP FUNCTION IF EXISTS public.closing_disclosure_agreement_approval_is_the_approvers();
--   ALTER POLICY closing_disclosure_agreement_tenant_insert ON public.closing_disclosure_agreement
--     WITH CHECK ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id()))))));
--   ALTER POLICY closing_disclosure_agreement_tenant_update ON public.closing_disclosure_agreement
--     USING ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id()))))))
--     WITH CHECK ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id()))))));
--   ALTER POLICY closing_disclosure_agreement_tenant_delete ON public.closing_disclosure_agreement
--     USING ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id()))))));
--   GRANT INSERT, UPDATE, DELETE ON public.closing_disclosure_agreement TO anon;
--   COMMIT;
--
-- RISK: 0 rows today. Writers (stripped source, lane 159B2): 26 write sites; 21 on the caller's session client
--   (app/actions/cda-portal.ts ×19, app/actions/cda-template-field-actions.ts ×2 — field_values and the generated PDF, columns
--   this packet does not judge), 5 on the service client (app/actions/brokerage-cda-setup.ts:359, :369;
--   lib/commission/cda-correction.ts ×3, every caller passes createServiceClient()). Approver doors (approve, broker
--   sign, request changes, manual override, send to title, close) run as an approver seat and are unaffected. TWO session doors
--   that an AGENT runs are newly refused and are registered as code waiting on this packet:
--     - returnExternallySignedCdaAction (cda-portal.ts:2553) sets status='approved' and broker_approved_at for a brokerage whose
--       broker signs outside the platform. It must move that one write onto the service client after its own gates.
--     - runSignatureCheckForCdaAction (cda-portal.ts:1497) writes signature_check_passed and missing_docs when the agent runs
--       the scan. The scan result must be written by the service client after the desk gate.

BEGIN;

ALTER POLICY closing_disclosure_agreement_tenant_delete ON public.closing_disclosure_agreement
  USING (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin()));

ALTER POLICY closing_disclosure_agreement_tenant_insert ON public.closing_disclosure_agreement
  WITH CHECK (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.brokerage_id = current_user_brokerage_id()) AND (is_brokerage_finance_admin() OR (agent_id IS NOT NULL AND agent_id = current_user_agent_id() AND transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.agent_id = current_user_agent_id())))));

ALTER POLICY closing_disclosure_agreement_tenant_update ON public.closing_disclosure_agreement
  WITH CHECK (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.brokerage_id = current_user_brokerage_id()) AND (is_brokerage_finance_admin() OR (agent_id IS NOT NULL AND agent_id = current_user_agent_id() AND transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.agent_id = current_user_agent_id())))));

CREATE OR REPLACE FUNCTION public.closing_disclosure_agreement_approval_is_the_approvers()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF public.is_platform_admin() OR public.is_brokerage_finance_admin() OR public.is_compliance_officer_role() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF coalesce(NEW.status::text, 'pending') NOT IN ('awaiting_preliminary_cd', 'pending', 'drafting')
       OR NEW.broker_approved_at IS NOT NULL OR NEW.broker_id IS NOT NULL
       OR NEW.compliance_approved_at IS NOT NULL OR NEW.compliance_approved_by IS NOT NULL
       OR NEW.signature_check_passed IS NOT NULL
       OR NEW.manual_override_at IS NOT NULL OR NEW.manual_override_by IS NOT NULL
       OR NEW.sent_to_title_at IS NOT NULL OR NEW.closed_at IS NOT NULL THEN
      RAISE EXCEPTION 'A CDA is created as a draft by its agent; its approval, signature check, override, send and close are written by an approver' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.broker_approved_at IS DISTINCT FROM OLD.broker_approved_at
     OR NEW.broker_id IS DISTINCT FROM OLD.broker_id
     OR NEW.compliance_approved_at IS DISTINCT FROM OLD.compliance_approved_at
     OR NEW.compliance_approved_by IS DISTINCT FROM OLD.compliance_approved_by
     OR NEW.signature_check_passed IS DISTINCT FROM OLD.signature_check_passed
     OR NEW.missing_docs IS DISTINCT FROM OLD.missing_docs
     OR NEW.manual_override_at IS DISTINCT FROM OLD.manual_override_at
     OR NEW.manual_override_by IS DISTINCT FROM OLD.manual_override_by
     OR NEW.manual_override_reason IS DISTINCT FROM OLD.manual_override_reason
     OR NEW.changes_requested_at IS DISTINCT FROM OLD.changes_requested_at
     OR NEW.changes_requested_by IS DISTINCT FROM OLD.changes_requested_by
     OR NEW.changes_requested_notes IS DISTINCT FROM OLD.changes_requested_notes
     OR NEW.sent_to_title_at IS DISTINCT FROM OLD.sent_to_title_at
     OR NEW.sent_to_title_method IS DISTINCT FROM OLD.sent_to_title_method
     OR NEW.sent_to_title_recipient IS DISTINCT FROM OLD.sent_to_title_recipient
     OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
     OR NEW.agent_id IS DISTINCT FROM OLD.agent_id
     OR NEW.brokerage_id IS DISTINCT FROM OLD.brokerage_id
     OR NEW.transaction_id IS DISTINCT FROM OLD.transaction_id THEN
    RAISE EXCEPTION 'Only a CDA approver records its approval, signature check, override, changes request, send to title or close, or moves it to another deal, agent or tenant' USING ERRCODE = '42501';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NOT (coalesce(OLD.status::text, 'pending') IN ('awaiting_preliminary_cd', 'pending', 'drafting', 'changes_requested', 'submitted')
              AND coalesce(NEW.status::text, '') IN ('drafting', 'submitted')) THEN
    RAISE EXCEPTION 'A CDA''s agent moves it only to drafting or submitted; approval, rejection and cancellation are an approver''s' USING ERRCODE = '42501';
  END IF;
  IF (NEW.gross_commission IS DISTINCT FROM OLD.gross_commission
      OR NEW.agent_net IS DISTINCT FROM OLD.agent_net
      OR NEW.brokerage_net IS DISTINCT FROM OLD.brokerage_net
      OR NEW.commission_breakdown IS DISTINCT FROM OLD.commission_breakdown)
     AND coalesce(OLD.status::text, 'pending') NOT IN ('awaiting_preliminary_cd', 'pending', 'drafting', 'changes_requested', 'submitted') THEN
    RAISE EXCEPTION 'A CDA''s money figures are fixed once it has been decided; an approver records any change' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE TRIGGER closing_disclosure_agreement_approval_is_the_approvers
  BEFORE INSERT OR UPDATE ON public.closing_disclosure_agreement
  FOR EACH ROW EXECUTE FUNCTION public.closing_disclosure_agreement_approval_is_the_approvers();

REVOKE INSERT, UPDATE, DELETE ON public.closing_disclosure_agreement FROM anon;

COMMIT;
