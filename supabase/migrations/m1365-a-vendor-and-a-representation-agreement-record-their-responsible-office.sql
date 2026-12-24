-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216034226 m1365_a_vendor_and_a_representation_agreement_record_their_responsible_office; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §31). — Wave 159
-- m1365 — a vendor records the OFFICE that sponsors it, and a buyer or seller representation agreement records the LOCATION
-- brokerage responsible for it (lane 159A1, the number the integrator allocated to A1 — owner rulings OC-10 and OC-13, ADDENDUM
-- §E/§K; owner canaries 23, 24, 32, 33; part of gate G159-05). Two parts, one transaction; each part stands alone.
--
-- PART 1 — WHY (OC-10): "Vendor earnings are visible at the sponsoring office; owner/finance see the tenant aggregate; the vendor
-- sees only their own; an unrelated office sees nothing." Nothing in the live schema says which office sponsors a vendor.
-- EVIDENCE (LIVE READ 2026-12-07T18:21:24Z, project hrvaqgvukzxfskkcrwbt, information_schema): no column named like location /
-- office / sponsor exists on vendors, vendor_earnings, vendor_payouts, vendor_invoices, vendor_subscriptions or
-- vendor_invitations. vendors carries team_id, invited_by_team_id and invited_by_user_id (m1106) — WHO brought the vendor, not
-- which office. Aggregates the same day: 1 vendor (0 with an inviter user, 0 with an inviter team, 0 with a team); 0
-- vendor_earnings rows; 1 office in 1 tenant. Expected backfill effect today: 0 rows.
-- THE CODE (already written, failing closed until this is applied):
--   writer  app/actions/vendor-invite.ts stampVendorInviteAttribution — the inviter's office (lib/kernel/resolve-user-office.ts
--           resolveRecordOffice: the inviting team's office, else the inviter's agent/user office pin); first sponsor wins.
--   readers lib/vendors/vendor-scope.ts readVendorSponsorOffices → app/actions/vendor-payments.ts getVendorEarningsSummary and
--           app/actions/billing.ts getOfficeBillingViewAction. Column absent (42703) → `recorded: false` → sponsor unknown →
--           only a tenant-wide books seat sees vendor earnings.
--
-- PART 2 — WHY (OC-13): "Buyer and seller representation agreements carry the legally responsible LOCATION brokerage (the agent's
-- office), not the parent tenant — on the draft, the rendered document and the record." The draft and the rendered document
-- already name it (lib/brokerage/compliance-identity.ts resolveResponsibleOfficeBrokerage); the RECORD has nowhere to keep it.
-- EVIDENCE (LIVE READ 2026-12-07T18:35:51Z, information_schema): buyer_broker_agreements carries agent_id and brokerage_id and no
-- location column; listing_agreements carries agent_user_id and brokerage_id and no location column. LIVE READ
-- 2026-12-07T18:35:58Z: 0 buyer_broker_agreements rows, 0 listing_agreements rows, 1 office (0 with a legal name or license
-- recorded). Policies: bba_buyer_read_own, bba_tenant_read, bba_tenant_write; listing_agreements_tenant_select / insert / update
-- / delete — tenant-scoped, unchanged by this packet. Expected backfill effect today: 0 rows.
-- THE CODE (already written): createBBADraftAction (app/actions/buyer-broker-agreements.ts), sendListingAgreementForSignatureAction
-- (app/actions/listings-kernel.ts) and markAgreementSigned (app/actions/seller-listing/execution-engine.ts) write location_id +
-- responsible_brokerage. Until this is applied the columns are absent: a tenant with fewer than two active offices records exactly
-- as before; a MULTI-OFFICE tenant is refused before anything is written or sent (the record could not say which office).
--
-- DRY RUN (read-only; run first, quote the counts):
--   select count(*) as via_team from public.vendors v join public.teams t on t.id = coalesce(v.invited_by_team_id, v.team_id)
--    where t.brokerage_id = v.brokerage_id and t.location_id is not null;
--   select count(*) as via_inviter from public.vendors v join public.users u on u.id = v.invited_by_user_id
--    where u.brokerage_id = v.brokerage_id and u.location_id is not null;
--   select count(*) from public.buyer_broker_agreements;   select count(*) from public.listing_agreements;

begin;

-- ── PART 1: vendors.sponsor_location_id ───────────────────────────────────────────────────────────────────────────────────
alter table public.vendors add column if not exists sponsor_location_id uuid references public.locations(id) on delete set null;
comment on column public.vendors.sponsor_location_id is
  'The office that sponsors this vendor (m1365, wave 159 OC-10): its broker sees the vendor''s earnings. NULL = not recorded — tenant owner / finance only.';
create index if not exists vendors_sponsor_location_id_idx on public.vendors (sponsor_location_id) where sponsor_location_id is not null;

-- The office must be one of the vendor's OWN tenant's offices (a cross-tenant id would hand another tenant's office a vendor).
create or replace function public.vendors_sponsor_location_same_tenant() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sponsor_location_id is not null and not exists (
    select 1 from public.locations l where l.id = new.sponsor_location_id and l.brokerage_id = new.brokerage_id
  ) then
    raise exception 'vendors.sponsor_location_id must be an office of the vendor''s own brokerage' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists vendors_sponsor_location_same_tenant on public.vendors;
create trigger vendors_sponsor_location_same_tenant before insert or update of sponsor_location_id, brokerage_id on public.vendors
  for each row execute function public.vendors_sponsor_location_same_tenant();

-- Backfill from the evidence the vendor row already holds, same tenant only: the inviting (else owning) team's office first,
-- then the inviting user's own office pin. A vendor with neither stays NULL (sponsor unknown — fail closed).
update public.vendors v
   set sponsor_location_id = t.location_id
  from public.teams t
 where v.sponsor_location_id is null
   and t.id = coalesce(v.invited_by_team_id, v.team_id)
   and t.brokerage_id = v.brokerage_id
   and t.location_id is not null;

update public.vendors v
   set sponsor_location_id = u.location_id
  from public.users u
 where v.sponsor_location_id is null
   and u.id = v.invited_by_user_id
   and u.brokerage_id = v.brokerage_id
   and u.location_id is not null;

-- ── PART 2: buyer_broker_agreements / listing_agreements .location_id + .responsible_brokerage ──────────────────────────────
alter table public.buyer_broker_agreements add column if not exists location_id uuid references public.locations(id) on delete restrict;
alter table public.buyer_broker_agreements add column if not exists responsible_brokerage jsonb;
alter table public.listing_agreements add column if not exists location_id uuid references public.locations(id) on delete restrict;
alter table public.listing_agreements add column if not exists responsible_brokerage jsonb;
comment on column public.buyer_broker_agreements.location_id is 'The office (location brokerage) legally responsible for this agreement — the agent''s office at drafting (m1365, wave 159 OC-13).';
comment on column public.buyer_broker_agreements.responsible_brokerage is 'What the agreement named as the responsible brokerage: legal name, license, address, basis, fields taken from the tenant (m1365).';
comment on column public.listing_agreements.location_id is 'The office (location brokerage) legally responsible for this agreement — the listing agent''s office (m1365, wave 159 OC-13).';
comment on column public.listing_agreements.responsible_brokerage is 'What the agreement named as the responsible brokerage: legal name, license, address, basis, fields taken from the tenant (m1365).';
create index if not exists buyer_broker_agreements_location_id_idx on public.buyer_broker_agreements (location_id) where location_id is not null;
create index if not exists listing_agreements_location_id_idx on public.listing_agreements (location_id) where location_id is not null;

-- The office must be one of the agreement's OWN tenant's offices.
create or replace function public.agreement_location_same_tenant() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.location_id is not null and not exists (
    select 1 from public.locations l where l.id = new.location_id and l.brokerage_id = new.brokerage_id
  ) then
    raise exception 'an agreement''s location_id must be an office of its own brokerage' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists buyer_broker_agreements_location_same_tenant on public.buyer_broker_agreements;
create trigger buyer_broker_agreements_location_same_tenant before insert or update of location_id, brokerage_id on public.buyer_broker_agreements
  for each row execute function public.agreement_location_same_tenant();
drop trigger if exists listing_agreements_location_same_tenant on public.listing_agreements;
create trigger listing_agreements_location_same_tenant before insert or update of location_id, brokerage_id on public.listing_agreements
  for each row execute function public.agreement_location_same_tenant();

-- Backfill existing rows the way the code resolves an office (lib/kernel/resolve-user-office.ts pickUserOffice: the person's
-- office pin, then the agent row's), each only when it is an office of the SAME tenant, else the tenant's ONLY active office.
-- A multi-office tenant's agreement whose agent has no office stays NULL — a human names the office; nothing is guessed.
with one_office as (
  select brokerage_id, (array_agg(id))[1] as location_id
    from public.locations where coalesce(status, 'active') = 'active' group by brokerage_id having count(*) = 1
), pick as (
  select b.id, coalesce(
           (select l.id from public.locations l where l.id = u.location_id and l.brokerage_id = b.brokerage_id),
           (select l.id from public.locations l where l.id = a.location_id and l.brokerage_id = b.brokerage_id),
           o.location_id) as location_id
    from public.buyer_broker_agreements b
    join public.agents a on a.id = b.agent_id and a.brokerage_id = b.brokerage_id
    left join public.users u on u.id = a.user_id and u.brokerage_id = b.brokerage_id
    left join one_office o on o.brokerage_id = b.brokerage_id
   where b.location_id is null
)
update public.buyer_broker_agreements b set location_id = p.location_id from pick p where p.id = b.id and p.location_id is not null;

with one_office as (
  select brokerage_id, (array_agg(id))[1] as location_id
    from public.locations where coalesce(status, 'active') = 'active' group by brokerage_id having count(*) = 1
), pick as (
  select la.id, coalesce(
           (select l.id from public.locations l where l.id = u.location_id and l.brokerage_id = la.brokerage_id),
           (select l.id from public.locations l join public.agents a on a.location_id = l.id
             where a.user_id = la.agent_user_id and a.brokerage_id = la.brokerage_id and l.brokerage_id = la.brokerage_id limit 1),
           o.location_id) as location_id
    from public.listing_agreements la
    left join public.users u on u.id = la.agent_user_id and u.brokerage_id = la.brokerage_id
    left join one_office o on o.brokerage_id = la.brokerage_id
   where la.location_id is null
)
update public.listing_agreements la set location_id = p.location_id from pick p where p.id = la.id and p.location_id is not null;

commit;

-- AFTER APPLYING: regenerate scripts/schema-snapshot.ts and the FK map from the live schema — integrator-owned.
--
-- READBACK (quote it):
--   select count(*) filter (where sponsor_location_id is not null) as sponsored, count(*) as vendors from public.vendors;
--   select count(*) as cross_tenant from public.vendors v join public.locations l on l.id = v.sponsor_location_id
--    where l.brokerage_id <> v.brokerage_id;   -- must be 0
--   select count(*) filter (where location_id is not null) as named, count(*) as total from public.buyer_broker_agreements;
--   select count(*) filter (where location_id is not null) as named, count(*) as total from public.listing_agreements;
--
-- ROLLBACK (exact inverse):
--   begin;
--   drop trigger if exists vendors_sponsor_location_same_tenant on public.vendors;
--   drop function if exists public.vendors_sponsor_location_same_tenant();
--   drop index if exists public.vendors_sponsor_location_id_idx;
--   alter table public.vendors drop column if exists sponsor_location_id;
--   drop trigger if exists buyer_broker_agreements_location_same_tenant on public.buyer_broker_agreements;
--   drop trigger if exists listing_agreements_location_same_tenant on public.listing_agreements;
--   drop function if exists public.agreement_location_same_tenant();
--   drop index if exists public.buyer_broker_agreements_location_id_idx;
--   drop index if exists public.listing_agreements_location_id_idx;
--   alter table public.buyer_broker_agreements drop column if exists responsible_brokerage, drop column if exists location_id;
--   alter table public.listing_agreements drop column if exists responsible_brokerage, drop column if exists location_id;
--   commit;
