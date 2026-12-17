-- APPLIED LIVE 2026-12-03 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 158, lane 158A) — applied by the integrator and AWAITING OWNER ACCEPTANCE (additive: one new table, its CHECKs, indexes, row security and one trigger; no existing table, row, policy or storage object changed; the read policy was narrowed before applying; read back the same hour: 22 columns, row security on, 0 rows, 6 CHECKs, 6 indexes, 2 policies, 1 trigger).
--
-- m1201 — DEAL MOBILITY CASES (owner, 2026-12: "there are times where the agent can leave with their open deal to their new
-- brokerage and/or team"; directive W158 §A; W157 §9 #12).
--
-- WHY A TABLE: a departing agent's open deal is decided ONE DEAL AT A TIME, by two brokerages, with its own evidence: the former
-- and the new broker's person-made attestations, the client's authorization when the contract is executed, the decision and the
-- lineage between the archived source deal and the new controlling deal. No existing table carries it:
--   * brokerage_transfer_requests (m765) adopts a WHOLE independent tenant and pins brokerage_id = target;
--   * sponsor_conversion_offers (m1115) is about who PAYS for a seat, never about a deal (T06: the two are not conflated);
--   * a JSON bag on transactions would be written by two tenants under concurrent decisions and read by the deal's vendors.
--
-- DECISIONS: transfer_as_active | split_archived_copy_and_new_active_case | retain_at_former_brokerage | held_for_approval.
-- The SOURCE deal, its commission lines, CDAs, documents and payouts NEVER leave the former brokerage (it keeps lawful immutable
-- evidence and earned payouts — T04). On execution the source row is archived and a NEW deal is written in the destination; the
-- case records both ids. One open/held/executed/reconcile case per source deal at most, so a deal has ONE active controlling
-- case.
--
-- WRITER: lib/kernel/brokerage-transfer.ts §6 ONLY (openDealMobilityCase, attestDealMobility,
-- recordDealMobilityClientAuthorization, evaluateDealMobility), on the service client after a session gate. READERS: the same
-- module's listDealMobilityCases.
--
-- TENANT: brokerage_id = source_brokerage_id (the former brokerage OWNS the case — it holds the deal it is about). The destination
-- reads the row through the SELECT policy below; neither tenant reads the other's deal through it.
--
-- After applying: regenerate schema-snapshot, live-tables, the FK map AND scripts/check-vocabularies.ts (two new CHECKs:
-- status, decision).
-- Rollback: DROP TABLE public.deal_mobility_cases (owner SQL — destructive; drops the attestation evidence and the lineage).

CREATE TABLE IF NOT EXISTS public.deal_mobility_cases (
  id                       uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id             uuid        NOT NULL REFERENCES public.brokerages(id) ON DELETE RESTRICT,
  source_brokerage_id      uuid        NOT NULL REFERENCES public.brokerages(id) ON DELETE RESTRICT,
  target_brokerage_id      uuid        NOT NULL REFERENCES public.brokerages(id) ON DELETE RESTRICT,
  subject_user_id          uuid        NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  source_transaction_id    uuid        NOT NULL REFERENCES public.transactions(id) ON DELETE RESTRICT,
  source_agent_id          uuid        NULL REFERENCES public.agents(id) ON DELETE SET NULL,
  target_transaction_id    uuid        NULL REFERENCES public.transactions(id) ON DELETE RESTRICT,
  transfer_request_id      uuid        NULL REFERENCES public.brokerage_transfer_requests(id) ON DELETE SET NULL,
  status                   text        NOT NULL DEFAULT 'open'
    CONSTRAINT deal_mobility_cases_status_check CHECK (status IN ('open', 'held', 'executed', 'retained', 'reconcile_required')),
  decision                 text        NOT NULL DEFAULT 'held_for_approval'
    CONSTRAINT deal_mobility_cases_decision_check CHECK (decision IN ('transfer_as_active', 'split_archived_copy_and_new_active_case', 'retain_at_former_brokerage', 'held_for_approval')),
  facts                    jsonb       NULL,   -- the facts snapshot the last decision was made on (counts, never amounts of another tenant)
  attestations             jsonb       NULL,   -- { former: {...}, new: {...} } — person-made (method = 'session'), never model-authored
  client_authorization     jsonb       NULL,   -- { user_id, at, evidence_ref }
  reasons                  jsonb       NULL,   -- the plain sentences behind the decision
  referrals                jsonb       NULL,   -- [{ manager: finance_manager | compliance_officer, reason }]
  lineage                  jsonb       NULL,   -- { source_transaction_id, target_transaction_id, decision, archived_status_was, at }
  notices                  jsonb       NULL,   -- receipts: how many people were told, per audience
  created_by_user_id       uuid        NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  executed_at              timestamptz NULL,
  CONSTRAINT deal_mobility_cases_owner_is_source CHECK (brokerage_id = source_brokerage_id),
  CONSTRAINT deal_mobility_cases_moves_somewhere CHECK (target_brokerage_id <> source_brokerage_id),
  CONSTRAINT deal_mobility_cases_executed_has_target CHECK (status <> 'executed' OR target_transaction_id IS NOT NULL),
  CONSTRAINT deal_mobility_cases_new_deal_is_new CHECK (target_transaction_id IS NULL OR target_transaction_id <> source_transaction_id)
);

COMMENT ON TABLE public.deal_mobility_cases IS
  'm1201 (wave 158A): one case per departing agent''s open deal. The former brokerage keeps the source deal (archived on execution) with its commission lines, CDAs, documents and payouts; the destination gets a NEW controlling deal. Decisions: transfer_as_active | split_archived_copy_and_new_active_case | retain_at_former_brokerage | held_for_approval. Written only by lib/kernel/brokerage-transfer.ts §6.';

-- ONE ACTIVE CONTROLLING CASE PER DEAL: a second open/held/executed/reconcile case for the same source deal is refused by the
-- database, not only by the module's read-then-insert.
CREATE UNIQUE INDEX IF NOT EXISTS deal_mobility_cases_one_live_per_source
  ON public.deal_mobility_cases (source_transaction_id)
  WHERE status IN ('open', 'held', 'executed', 'reconcile_required');

-- A destination deal is the product of at most one case.
CREATE UNIQUE INDEX IF NOT EXISTS deal_mobility_cases_one_case_per_target
  ON public.deal_mobility_cases (target_transaction_id)
  WHERE target_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS deal_mobility_cases_source_status_idx ON public.deal_mobility_cases (source_brokerage_id, status);
CREATE INDEX IF NOT EXISTS deal_mobility_cases_target_status_idx ON public.deal_mobility_cases (target_brokerage_id, status);
CREATE INDEX IF NOT EXISTS deal_mobility_cases_subject_idx       ON public.deal_mobility_cases (subject_user_id);

-- LINEAGE IS IMMUTABLE ONCE SET: the source/target deal ids, the two tenants and the subject never change after they are written,
-- and an executed case is never re-opened. This is the evidence the former brokerage keeps (T04).
CREATE OR REPLACE FUNCTION public.deal_mobility_cases_lineage_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.source_transaction_id IS DISTINCT FROM OLD.source_transaction_id
     OR NEW.source_brokerage_id IS DISTINCT FROM OLD.source_brokerage_id
     OR NEW.target_brokerage_id IS DISTINCT FROM OLD.target_brokerage_id
     OR NEW.subject_user_id     IS DISTINCT FROM OLD.subject_user_id
     OR NEW.brokerage_id        IS DISTINCT FROM OLD.brokerage_id THEN
    RAISE EXCEPTION 'deal_mobility_cases: the deal, tenants and subject of a case never change (m1201)';
  END IF;
  IF OLD.target_transaction_id IS NOT NULL AND NEW.target_transaction_id IS DISTINCT FROM OLD.target_transaction_id THEN
    RAISE EXCEPTION 'deal_mobility_cases: the destination deal of a case never changes once written (m1201)';
  END IF;
  IF OLD.status = 'executed' AND NEW.status <> 'executed' THEN
    RAISE EXCEPTION 'deal_mobility_cases: an executed case is final (m1201)';
  END IF;
  IF OLD.lineage IS NOT NULL AND NEW.lineage IS DISTINCT FROM OLD.lineage THEN
    RAISE EXCEPTION 'deal_mobility_cases: lineage is immutable once written (m1201)';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS deal_mobility_cases_lineage_immutable ON public.deal_mobility_cases;
CREATE TRIGGER deal_mobility_cases_lineage_immutable
  BEFORE UPDATE ON public.deal_mobility_cases
  FOR EACH ROW EXECUTE FUNCTION public.deal_mobility_cases_lineage_immutable();

-- RLS. SELECT: the former and the new brokerage (the two parties to the case) and platform staff. NO write policy for
-- authenticated: every write goes through the gated module on the service client.
ALTER TABLE public.deal_mobility_cases ENABLE ROW LEVEL SECURITY;

CREATE POLICY deal_mobility_cases_select ON public.deal_mobility_cases
  FOR SELECT TO authenticated
  USING (
    -- NARROWED BY THE INTEGRATOR BEFORE APPLYING (wave 158): the first draft admitted EVERY seat of either brokerage, which
    -- would have let a client or vendor seat read that an agent is leaving, the brokers' attestations and the client's
    -- authorization straight through the API. The product never reads this table as `authenticated` (listDealMobilityCases
    -- uses the service client behind a session gate), so the policy is defence in depth and admits only the case's own
    -- people: platform staff, the agent the case is about, and an ADMIN of the former or the new brokerage.
    is_platform_admin()
    OR subject_user_id = auth.uid()
    OR (
      is_brokerage_admin()
      AND (source_brokerage_id = current_user_brokerage_id() OR target_brokerage_id = current_user_brokerage_id())
    )
  );

CREATE POLICY deal_mobility_cases_service ON public.deal_mobility_cases
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);
