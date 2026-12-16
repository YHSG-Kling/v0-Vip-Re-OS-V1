-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216041134 m1360_an_email_handed_to_the_provider_is_not_a_delivery; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §42). — Wave 159
--
-- m1360 — AN E-MAIL HANDED TO THE PROVIDER IS NOT A DELIVERY: email_campaigns gets a column for the number the mail provider
-- ACCEPTED, so that number never again has to live in delivered_count.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies this
-- file. The code written by lane 159K2 (follow-up 2) works BEFORE and AFTER this packet:
--   - The campaign sender (lib/marketing/email-campaign-sender.ts sendCampaignNow) NO LONGER writes delivered_count. It used to
--     write the number of messages the provider ACCEPTED there, and the Command Center read `delivered_count > 0` as "Delivered".
--   - delivered_count is written ONLY from the provider's own delivery events: app/api/webhooks/sendgrid-events →
--     lib/outcomes/provider-event-fanout.ts rollUpEmailCampaignDelivery, which COUNTS the campaign's confirmed outcome claims
--     (outcome_reconciliations, entity_type 'email_campaign', entity_id = the campaign; opened by lib/providers/dispatch.ts through
--     lib/outcomes/reconciliation.ts emailClaimEntity).
--   - Until this column exists, the ACCEPTED number is DERIVED from the same ledger: every claim the campaign opened (any verdict).
--     It is returned by rollUpEmailCampaignDelivery and by the send itself (CampaignSendResult.sent); it is stored nowhere.
--
-- WHAT IS TRUE TODAY. Read live on 2026-12-07 by lane 159K2, catalog and count reads only:
--   - email_campaigns has delivered_count and recipient_count, and NO column for the accepted (handed-over) number.
--   - email_campaigns holds 0 rows, so no stored delivered_count carries an old accepted number. The backfill below is expected
--     to touch 0 rows today; it is written anyway, because a campaign can be sent between this read and the owner's apply.
--   - No function or trigger in public writes delivered_count (pg_proc search for the name: none).
--   - outcome_reconciliations.entity_type is text with no CHECK; entity_id is a nullable uuid.
--
-- AFTER IT IS APPLIED, the integrator:
--   - regenerates scripts/schema-snapshot.ts from live (CLAUDE.md §3);
--   - lets the sender write `accepted_count: sent` in the same update that writes recipient_count (one line), and lets the
--     Command Center's handed-over words quote it. delivered_count stays the provider's confirmed count — never the sender's.

-- ═══ BEFORE ══════════════════════════════════════════════════════════════════════════════════════════════════════════
SELECT column_name, data_type, is_nullable, column_default
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'email_campaigns'
   AND column_name IN ('delivered_count', 'recipient_count', 'accepted_count')
 ORDER BY column_name;
SELECT count(*) AS campaigns_sent FROM public.email_campaigns WHERE status = 'sent';

-- ═══ DO ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
BEGIN;

-- 1. The handed-over number gets its own home. NULL means "not recorded" (a campaign sent before this column), never zero.
ALTER TABLE public.email_campaigns ADD COLUMN IF NOT EXISTS accepted_count integer;
ALTER TABLE public.email_campaigns DROP CONSTRAINT IF EXISTS email_campaigns_accepted_count_nonnegative;
ALTER TABLE public.email_campaigns ADD CONSTRAINT email_campaigns_accepted_count_nonnegative
  CHECK (accepted_count IS NULL OR accepted_count >= 0);
COMMENT ON COLUMN public.email_campaigns.accepted_count IS
  'Messages the mail provider ACCEPTED (handed over). Not a delivery: delivered_count is the provider''s confirmed count, written only from its delivery events.';

-- 2. Backfill what the ledger already proves was handed over: one claim per message the provider accepted for the campaign.
--    Only messages SendGrid carried opened a claim; a campaign with none keeps NULL ("not recorded"), not a guessed zero.
UPDATE public.email_campaigns ec
   SET accepted_count = c.n
  FROM (SELECT brokerage_id, entity_id, count(*) AS n
          FROM public.outcome_reconciliations
         WHERE channel = 'email' AND entity_type = 'email_campaign' AND entity_id IS NOT NULL
         GROUP BY brokerage_id, entity_id) c
 WHERE ec.id = c.entity_id
   AND ec.brokerage_id = c.brokerage_id
   AND ec.accepted_count IS NULL;

COMMIT;

-- ═══ AFTER ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
-- Expect: accepted_count integer, nullable, no default.
SELECT column_name, data_type, is_nullable, column_default
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'email_campaigns' AND column_name = 'accepted_count';
-- Expect: CHECK (((accepted_count IS NULL) OR (accepted_count >= 0)))
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'email_campaigns_accepted_count_nonnegative';
-- Expect: 0 — no campaign claims more confirmed deliveries than the ledger holds claims for it.
SELECT count(*) AS delivered_exceeds_ledger
  FROM public.email_campaigns ec
 WHERE coalesce(ec.delivered_count, 0) > (SELECT count(*) FROM public.outcome_reconciliations r
                                           WHERE r.channel = 'email' AND r.entity_type = 'email_campaign'
                                             AND r.entity_id = ec.id AND r.brokerage_id = ec.brokerage_id);

-- ═══ ROLLBACK ════════════════════════════════════════════════════════════════════════════════════════════════════════
-- Nothing else reads or writes accepted_count until the integrator wires it (see AFTER), so dropping it loses only the backfill,
-- which the ledger can recompute at any time.
-- BEGIN;
-- ALTER TABLE public.email_campaigns DROP CONSTRAINT IF EXISTS email_campaigns_accepted_count_nonnegative;
-- ALTER TABLE public.email_campaigns DROP COLUMN IF EXISTS accepted_count;
-- COMMIT;
