-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- (wave 160, lane LEGAL r3e). The integrator applies it; no lane does. Apply it BEFORE the billing webhook endpoint is
-- subscribed to the refund events (docs/operations/WAVE159-OWNER-ITEMS.md OI-LG-1).
--
-- m1613 — A REFUND IS BOOKED ONCE
--
-- OWNER (2026-12-31): "yes add a refund button inside the OS as we have coupon creation trials, etc." Staff refund a paid invoice
-- from the platform console as a Stripe credit note (app/actions/superadmin/brokerage-management.ts issueRefundAction), and a
-- refund made in the Stripe Dashboard reaches the billing webhook (app/api/billing/webhook/route.ts, refund.* / charge.refunded /
-- credit_note.*). Both book through ONE writer, lib/billing/stripe-subscription-ops.ts recordStripeRefund.
--
-- WHAT WAS MISSING: nothing recorded a refund. The old refund door wrote only an audit row, and no table or column held a
-- refunded amount (scripts/schema-snapshot.ts, 2026-12-31: no refund table, no refund column on billing_invoices).
--
-- WHAT IT CREATES
--   (1) public.billing_refunds — one row per Stripe refund (stripe_key = the refund id), or per credit note's balance credit
--       (stripe_key = the credit-note id) or credit outside Stripe (stripe_key = '<credit-note id>:out_of_band'). The button's write
--       and the webhook's later arrival UPSERT on stripe_key, so they meet on ONE row. Each writer sets only the columns it knows,
--       and a refund's status is always read fresh from Stripe, so the order of arrival does not matter.
--   (2) public.billing_invoices.refunded_cents — the net refunded and credited on the invoice row invoice.paid writes, recomputed
--       from (1) after every booking.
--
-- WHO READS IT: the platform's service client only. RLS is on with NO policy, so a signed-in tenant user reads nothing here (fail
-- closed); the tenant sees the net on billing_invoices under that table's own finance policies (m472).
--
-- AFTER APPLYING: regenerate the schema caches (scripts/schema-snapshot.ts, scripts/live-tables.ts) and, for the two CHECKs below,
-- the vocabulary cache (scripts/check-vocabularies.ts).
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create table if not exists public.billing_refunds (
  id                     uuid primary key default gen_random_uuid(),
  brokerage_id           uuid not null references public.brokerages(id) on delete cascade,
  stripe_key             text not null unique,
  kind                   text not null default 'refund',
  stripe_refund_id       text,
  stripe_credit_note_id  text,
  stripe_invoice_id      text,
  stripe_charge_id       text,
  amount_cents           integer not null default 0 check (amount_cents >= 0),
  currency               text not null default 'usd',
  status                 text not null default 'pending',
  failure_reason         text,
  source                 text not null default 'stripe',
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint billing_refunds_kind_check   check (kind in ('refund', 'balance_credit', 'out_of_band')),
  constraint billing_refunds_status_check check (status in ('pending', 'requires_action', 'succeeded', 'failed', 'canceled', 'voided')),
  constraint billing_refunds_source_check check (source in ('stripe', 'staff_button'))
);

create index if not exists billing_refunds_invoice_idx on public.billing_refunds (brokerage_id, stripe_invoice_id);

alter table public.billing_refunds enable row level security;

comment on table public.billing_refunds is
  'One row per Stripe refund (stripe_key = refund id) or credit-note balance credit (stripe_key = credit-note id). Written only by lib/billing/stripe-subscription-ops.ts recordStripeRefund (staff button and billing webhook). RLS on, no policy: service client only.';

alter table public.billing_invoices add column if not exists refunded_cents integer not null default 0;

comment on column public.billing_invoices.refunded_cents is
  'Net refunded and credited on this invoice (succeeded billing_refunds rows), recomputed by recordStripeRefund after every booking.';

commit;
