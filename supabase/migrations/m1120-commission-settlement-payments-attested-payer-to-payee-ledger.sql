-- APPLIED LIVE 2026-11-30 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 157, lane 157F) — applied by the integrator (additive: one new table, its indexes, an append-only trigger and row security, plus one nullable column and its CHECK on commission_distributions; read back: 25 columns, row security on, the trigger present, team_line_role present).
--
-- m1120 — THE COMMISSION SETTLEMENT PAYMENTS LEDGER: WHO ACTUALLY PAID WHOM (owner ruling D15, 2026-11-30: "add setting if the
-- brokerage pays the team and agents or brokerage pays the individual agents and teams and the team pays their agents").
--
-- What is OWED is the waterfall's (lib/commission/engine.ts → commission_distributions, unchanged). This table records the PAYMENTS
-- that discharge it along the settlement-responsibility graph (lib/commission/payout-topology.ts): brokerage → team, brokerage →
-- agent / referral partner, and team → member agent. Every row is an ATTESTED EXTERNAL payment (ACH, check, payroll, wire) — the
-- platform made no transfer, and `origin` admits no other value. A reversal is a NEW row (negative amount, reverses_payment_id),
-- at most one per payment; nothing is edited or deleted.
--
-- WRITER: lib/commission/settlement-ledger.ts recordSettlementPayment / reverseSettlementPayment, reached only through
-- app/actions/commission-policy/payout-topology.ts (session tenant; finance admin for brokerage legs, the paying team's lead for
-- team legs). READERS: the same module's loadSettlementGraph (the finance screens, the payout sweep exclusion in
-- lib/commission/payment-tracker.ts, the team-paid gate in lib/kernel/financial.ts markCommissionPaid / initiateCommissionPayout).
-- On a database this migration has not reached, every reader treats the table as empty and every writer refuses by name.
--
-- Row security: a tenant's finance admins read every row; a team lead reads the rows of the team they lead; an agent reads the rows
-- paid to them. No authenticated write policy: writes go through the gated service client. Owner-privileged: no (ordinary DDL).
-- Rollback (owner SQL, destructive): DROP TABLE public.commission_settlement_payments; DROP FUNCTION public.commission_settlement_payments_append_only();
-- ALTER TABLE public.commission_distributions DROP CONSTRAINT commission_distributions_team_line_role_check, DROP COLUMN team_line_role;

CREATE TABLE IF NOT EXISTS public.commission_settlement_payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- RESTRICT, not CASCADE: an append-only money ledger states that a closing record is never irreversibly deleted under it.
  brokerage_id        uuid NOT NULL REFERENCES public.brokerages(id) ON DELETE RESTRICT,
  transaction_id      uuid NOT NULL REFERENCES public.transactions(id) ON DELETE RESTRICT,
  edge_key            text NOT NULL,
  leg                 text NOT NULL CHECK (leg IN ('brokerage_to_payee', 'brokerage_to_team', 'team_to_member')),
  payer_type          text NOT NULL CHECK (payer_type IN ('brokerage', 'team')),
  payer_id            uuid,
  payee_type          text NOT NULL CHECK (payee_type IN ('agent', 'team', 'referral_partner')),
  payee_id            uuid NOT NULL,
  team_id             uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  method              text NOT NULL CHECK (method IN ('ach', 'check', 'payroll', 'wire', 'other')),
  amount_cents        bigint NOT NULL,
  paid_on             date NOT NULL,
  reference           text,
  proof_url           text,
  verification_status text NOT NULL DEFAULT 'attested' CHECK (verification_status IN ('attested', 'payee_confirmed')),
  entry_type          text NOT NULL DEFAULT 'payment' CHECK (entry_type IN ('payment', 'reversal')),
  reverses_payment_id uuid REFERENCES public.commission_settlement_payments(id),
  origin              text NOT NULL DEFAULT 'external_attested' CHECK (origin = 'external_attested'),
  idempotency_key     text NOT NULL,
  routing             jsonb NOT NULL DEFAULT '{}'::jsonb,
  obligation_keys     text[] NOT NULL DEFAULT '{}',
  note                text,
  recorded_by         uuid NOT NULL REFERENCES public.users(id),
  recorded_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commission_settlement_payments_sign_check CHECK (
    (entry_type = 'payment' AND amount_cents > 0 AND reverses_payment_id IS NULL)
    OR (entry_type = 'reversal' AND amount_cents < 0 AND reverses_payment_id IS NOT NULL)
  ),
  CONSTRAINT commission_settlement_payments_payer_check CHECK ((payer_type = 'brokerage') = (payer_id IS NULL)),
  CONSTRAINT commission_settlement_payments_idem_key UNIQUE (brokerage_id, idempotency_key),
  CONSTRAINT commission_settlement_payments_one_reversal UNIQUE (reverses_payment_id)
);

CREATE INDEX IF NOT EXISTS commission_settlement_payments_txn_idx ON public.commission_settlement_payments (brokerage_id, transaction_id);
CREATE INDEX IF NOT EXISTS commission_settlement_payments_team_idx ON public.commission_settlement_payments (team_id) WHERE team_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS commission_settlement_payments_payee_idx ON public.commission_settlement_payments (payee_type, payee_id);

-- APPEND-ONLY: money that moved is never edited away. The one permitted change is the payee confirming receipt.
CREATE OR REPLACE FUNCTION public.commission_settlement_payments_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'commission_settlement_payments is append-only: record a reversal instead of deleting a payment';
  END IF;
  IF (to_jsonb(NEW) - 'verification_status') IS DISTINCT FROM (to_jsonb(OLD) - 'verification_status')
     OR NOT (OLD.verification_status = 'attested' AND NEW.verification_status IN ('attested', 'payee_confirmed')) THEN
    RAISE EXCEPTION 'commission_settlement_payments is append-only: only attested -> payee_confirmed may change';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS commission_settlement_payments_append_only ON public.commission_settlement_payments;
CREATE TRIGGER commission_settlement_payments_append_only
  BEFORE UPDATE OR DELETE ON public.commission_settlement_payments
  FOR EACH ROW EXECUTE FUNCTION public.commission_settlement_payments_append_only();

ALTER TABLE public.commission_settlement_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS commission_settlement_payments_tenant_select ON public.commission_settlement_payments;
CREATE POLICY commission_settlement_payments_tenant_select ON public.commission_settlement_payments FOR SELECT TO authenticated
  USING (
    brokerage_id = public.current_user_brokerage_id()
    AND (
      public.is_brokerage_finance_admin()
      OR (team_id IS NOT NULL AND team_id = public.current_user_led_team_id())
      OR (payee_type = 'agent' AND payee_id = public.current_user_agent_id())
    )
  );

DROP POLICY IF EXISTS service_role_commission_settlement_payments ON public.commission_settlement_payments;
CREATE POLICY service_role_commission_settlement_payments ON public.commission_settlement_payments FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMENT ON TABLE public.commission_settlement_payments IS
  'Wave 157F (D15): attested EXTERNAL commission payments along the settlement-responsibility graph (brokerage -> team / agent / referral partner, team -> member). Never a platform transfer. Append-only; reversals are new rows. Writer: lib/commission/settlement-ledger.ts.';

-- THE TEAM'S SHARE vs A MEMBER'S OWN SPLIT (wave 157F, item 3). Both are distribution_type 'team_member' and, for a team lead who
-- also sells, both name the lead's agents.id — the persisted row could not tell them apart. The calculator knows
-- (lib/commission/waterfall/08-team-split.ts: the team-lead override vs a team_members split) and now writes which one it is.
-- NULL = a row written before this column (readers fall back, said). Writer: lib/commission/waterfall/11-validate-persist.ts
-- (named only on rows that carry it; before this is applied the insert is retried without it — never a refused calculation).
ALTER TABLE public.commission_distributions ADD COLUMN IF NOT EXISTS team_line_role text;
ALTER TABLE public.commission_distributions DROP CONSTRAINT IF EXISTS commission_distributions_team_line_role_check;
ALTER TABLE public.commission_distributions ADD CONSTRAINT commission_distributions_team_line_role_check
  CHECK (team_line_role IS NULL OR (distribution_type = 'team_member' AND team_line_role IN ('team_share', 'member_split')));
COMMENT ON COLUMN public.commission_distributions.team_line_role IS
  'Wave 157F: team_share = the team-lead override (the TEAM''s share); member_split = a team_members split paid to that agent personally. NULL = written before m1120.';
