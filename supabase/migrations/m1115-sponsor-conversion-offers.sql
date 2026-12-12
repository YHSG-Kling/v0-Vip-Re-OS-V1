-- APPLIED LIVE 2026-11-30 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 157, lane 157E) — applied by the integrator (additive: one new table, its CHECKs, indexes and row security; read back: 21 columns, row security on, one SELECT policy admitting platform staff and the subject only).
--
-- m1115 — SPONSOR CONVERSION OFFERS (owner, 2026-11-30: "if the brokerage or team payers decide to cancel the plan, the payers
-- teams/users have a chance to convert to a paying tenant account"; ratified D13 — a 30-calendar-day self-pay conversion
-- opportunity after the sponsorship's PAID-THROUGH date, affirmative agreement before any charge, documented custody of records;
-- D14 — brokerage-owned archives preserved, only consented / authorized portable information moves).
--
-- WHY A TABLE: an offer is a per-person record with its own lifecycle (offered → accepted → converted | declined | expired |
-- withdrawn), its own consent evidence (the sha-256 of the exact terms agreed to) and its own window, read by the PERSON it is
-- addressed to and — status only — by the payer. No existing table carries that: brokerage_transfer_requests (m765) pins
-- brokerage_id = target_brokerage_id and requires a target tenant that does not exist until the person converts; a JSON bag on the
-- payer's brokerages row would be read-modify-write under concurrent decisions and would expose every dependent's terms to the
-- row's readers.
--
-- WRITER: lib/kernel/sponsor-conversion.ts ONLY (issueSponsorConversionOffers, respondToSponsorConversionOffer,
-- activateSponsorConversion, reconcileSponsorReinstatement, runSponsorConversionSweep), on the service client after a session /
-- event gate. READERS: the same module's listMySponsorOffers (the subject), listPayerSponsorOffers (status-only payer view, service
-- client — the payer has no row policy),
-- app/actions/sponsor-conversion.ts and app/dashboard/admin/billing.
--
-- TENANT: brokerage_id is the PAYER (the sponsor tenant whose plan paid for the seat) — the row's owner. converted_brokerage_id is
-- the person's NEW tenant once they convert; it never grants the payer any access to that tenant.
--
-- After applying: regenerate schema-snapshot, live-tables, the FK map AND scripts/check-vocabularies.ts (three new CHECKs:
-- subject_kind, trigger, status).
-- Rollback: DROP TABLE public.sponsor_conversion_offers (owner SQL — destructive; drops the consent evidence).

CREATE TABLE IF NOT EXISTS public.sponsor_conversion_offers (
  id                         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id               uuid        NOT NULL REFERENCES public.brokerages(id) ON DELETE RESTRICT,
  payer_subscription_id      uuid        NULL REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  subject_user_id            uuid        NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  subject_kind               text        NOT NULL
    CONSTRAINT sponsor_conversion_offers_subject_kind_check CHECK (subject_kind IN ('agent', 'team')),
  team_id                    uuid        NULL REFERENCES public.teams(id) ON DELETE SET NULL,
  cycle_key                  text        NOT NULL,
  trigger                    text        NOT NULL
    CONSTRAINT sponsor_conversion_offers_trigger_check CHECK (trigger IN ('cancel_requested', 'nonrenewal', 'payment_suspension', 'sponsorship_removed')),
  paid_through_at            timestamptz NOT NULL,
  window_ends_at             timestamptz NOT NULL,
  status                     text        NOT NULL DEFAULT 'offered'
    CONSTRAINT sponsor_conversion_offers_status_check CHECK (status IN ('offered', 'accepted', 'declined', 'converted', 'expired', 'withdrawn')),
  offered_tier               text        NOT NULL,
  terms                      jsonb       NOT NULL,   -- plan, price (catalogue cents), effective date, window, continues / stops, custody
  terms_digest               text        NOT NULL
    CONSTRAINT sponsor_conversion_offers_terms_digest_check CHECK (terms_digest ~ '^[0-9a-f]{64}$'),
  consent                    jsonb       NULL,       -- { user_id, at, decision, statement, terms_digest, billing_cycle, channel }
  holds                      jsonb       NULL,       -- the arbiter's custody holds / the withdrawal reason
  decided_at                 timestamptz NULL,
  converted_brokerage_id     uuid        NULL REFERENCES public.brokerages(id) ON DELETE SET NULL,
  converted_subscription_id  uuid        NULL REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sponsor_conversion_offers_window_after_paid_through CHECK (window_ends_at > paid_through_at),
  CONSTRAINT sponsor_conversion_offers_converted_has_tenant CHECK (status <> 'converted' OR converted_brokerage_id IS NOT NULL),
  CONSTRAINT sponsor_conversion_offers_converted_elsewhere CHECK (converted_brokerage_id IS NULL OR converted_brokerage_id <> brokerage_id)
);

COMMENT ON TABLE public.sponsor_conversion_offers IS
  'm1115 (wave 157E): one self-pay conversion offer per (payer, person, kind, cycle) when a paying brokerage / team cancels, does not renew, is suspended for non-payment, or stops sponsoring one team / agent. D13 window = 30 calendar days after paid_through_at. Accepting records consent to terms_digest and charges nothing; the person''s own tenant and its ONE billing relationship are opened by createTenantCore (paid, hosted checkout) only on their own activation after the paid-through date. Written only by lib/kernel/sponsor-conversion.ts.';

COMMENT ON COLUMN public.sponsor_conversion_offers.cycle_key IS
  'm1115: <payer subscription id>:<paid-through date>#<generation>. A replay of the same cancellation reuses the generation (nothing re-issued); a cancellation AFTER a reinstatement withdrew the previous generation opens the next one (fresh offers). Written by lib/kernel/sponsor-conversion.ts sponsorCycleKey.';
COMMENT ON COLUMN public.sponsor_conversion_offers.consent IS
  'm1115: the person''s own decision — { user_id, at, decision, statement, terms_digest, billing_cycle, choice: own_plan | join_team | join_other, join_other: { invitation_id, target_brokerage_id } }. Private to the person: the payer has no row policy.';

-- Idempotency: one offer per payer, person, kind and cycle (a re-run issues nothing).
CREATE UNIQUE INDEX IF NOT EXISTS sponsor_conversion_offers_one_per_cycle
  ON public.sponsor_conversion_offers (brokerage_id, subject_user_id, subject_kind, cycle_key);

-- One active payment relationship per seat: at most one CONVERTED own-tenant offer per person per cycle.
CREATE UNIQUE INDEX IF NOT EXISTS sponsor_conversion_offers_one_conversion_per_person
  ON public.sponsor_conversion_offers (subject_user_id, cycle_key)
  WHERE status = 'converted' AND subject_kind = 'agent';

CREATE INDEX IF NOT EXISTS sponsor_conversion_offers_payer_status_idx
  ON public.sponsor_conversion_offers (brokerage_id, status);
CREATE INDEX IF NOT EXISTS sponsor_conversion_offers_subject_idx
  ON public.sponsor_conversion_offers (subject_user_id, status);
CREATE INDEX IF NOT EXISTS sponsor_conversion_offers_open_window_idx
  ON public.sponsor_conversion_offers (window_ends_at)
  WHERE status IN ('offered', 'accepted');

-- RLS. SELECT: platform staff and the PERSON the offer is addressed to — nobody else. The PAYER has NO row access: a row carries the
-- dependent's chosen terms and consent, which are that person's private billing (ruling 4: "avoid showing other dependents' private
-- billing"). The payer's status-only view is served by lib/kernel/sponsor-conversion.ts listPayerSponsorOffers on the service client
-- after the session gate (app/actions/sponsor-conversion.ts getPayerSponsorConversionViewAction) and never returns terms / consent.
-- NO write policy for authenticated: every write goes through the gated server actions on the service client.
ALTER TABLE public.sponsor_conversion_offers ENABLE ROW LEVEL SECURITY;

CREATE POLICY sponsor_conversion_offers_select ON public.sponsor_conversion_offers
  FOR SELECT TO authenticated
  USING (
    is_platform_admin()
    OR subject_user_id = auth.uid()
  );
