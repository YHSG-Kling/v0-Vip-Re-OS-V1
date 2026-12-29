-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216041629 m1403_one_active_row_per_phone_number; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §44). One documented deviation: STEP 2 ran without CONCURRENTLY inside the migration transaction. — Wave 159
-- (round Y, lane Y7A — the first line above is exactly the packet header scripts/packet-register.ts HEADER reads)
--
-- m1403 — ONE ACTIVE ROW PER PHONE NUMBER, AND EVERY SCOPED LINE NAMES ITS OWNER (gate G159-N26).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane and no integrator
-- applies it. NO LIVE READ WAS MADE BY THIS LANE: the BEFORE reads below decide whether to proceed.
--
-- WHAT THE CODE ALREADY DOES WITHOUT THIS PACKET: every door that adds a number the tenant already holds
-- (app/actions/isa-phone-numbers.ts createIsaPhoneNumber, app/actions/phone-provisioning.ts manuallyAddAgentPhone) goes through
-- lib/voice/number-provisioning.ts attachOwnedNumber: GUARD 1 refuses a number that is active anywhere on the platform, GUARD 2
-- refuses a number that is not in THIS tenant's own telephony account (a port that has not landed included), and the SID is the
-- carrier's, never a typed one. The code also reads 23505 from the insert as "already in use".
-- What it cannot do is close the race between GUARD 1's read and the insert: two tenants adding the same number at once could
-- both pass the read. STEP 2 is the database's half — the unique index the code already answers to.
--
-- ─── BEFORE (read, decide) ──────────────────────────────────────────────────────────────────────────────────────────────────
-- B1  numbers active more than once (must be 0 — if not, the owner decides which row is real and deactivates the other through
--     Settings → ISA Calling; this packet refuses below):
--     select phone_digits, array_agg(brokerage_id), count(*) from public.tenant_phone_numbers
--      where is_active and phone_digits is not null group by 1 having count(*) > 1;
-- B2  scoped lines with no owner (STEP 3 would reject them; must be 0):
--     select id, scope_type from public.tenant_phone_numbers
--      where (scope_type = 'team' and team_id is null) or (scope_type = 'agent' and agent_user_id is null);
-- B3  NOTHING DANGLING ON EXIT — active lines of a tenant that has left (owner review; releasing a carrier number is a provider
--     action through lib/voice/number-provisioning.ts releaseNumber, never SQL):
--     select n.id, n.brokerage_id, b.status, b.deleted_at from public.tenant_phone_numbers n join public.brokerages b on b.id = n.brokerage_id
--      where n.is_active and (b.deleted_at is not null or b.status in ('archived', 'cancelled', 'suspended'));
-- B4  RLS is on: select relrowsecurity from pg_class where oid = 'public.tenant_phone_numbers'::regclass;   -- true

-- STEP 1 — refuse to proceed while B1 has rows (the index build would fail half-way otherwise).
do $$
begin
  if exists (select 1 from public.tenant_phone_numbers where is_active and phone_digits is not null
             group by phone_digits having count(*) > 1) then
    raise exception 'm1403: a phone number is active on more than one row — resolve B1 first';
  end if;
end $$;

-- STEP 2 — one active row per number, platform-wide. CONCURRENTLY: run this statement ON ITS OWN (not inside a transaction).
create unique index concurrently if not exists tenant_phone_numbers_one_active_per_number
  on public.tenant_phone_numbers (phone_digits)
  where is_active and phone_digits is not null;

-- STEP 3 — a team line names its team and an agent line names its agent.
begin;
alter table public.tenant_phone_numbers
  add constraint tenant_phone_numbers_scope_names_owner
  check ((scope_type <> 'team' or team_id is not null) and (scope_type <> 'agent' or agent_user_id is not null)) not valid;
alter table public.tenant_phone_numbers validate constraint tenant_phone_numbers_scope_names_owner;
commit;

-- ─── AFTER (read back) ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- A1  select indexname, indexdef from pg_indexes where schemaname = 'public' and indexname = 'tenant_phone_numbers_one_active_per_number';  -- 1 row, UNIQUE … WHERE is_active
-- A2  select indisvalid from pg_index where indexrelid = 'public.tenant_phone_numbers_one_active_per_number'::regclass;                  -- true
-- A3  select convalidated from pg_constraint where conname = 'tenant_phone_numbers_scope_names_owner';                                    -- true
-- A4  POSITIVE (must insert 1 row, then roll back): the same number stored INACTIVE beside its active row is admitted — history
--     (a released or retired line) is never refused: begin; insert into public.tenant_phone_numbers (brokerage_id, scope_type,
--     phone_number, phone_digits, number_source, is_active) select brokerage_id, 'brokerage', phone_number, phone_digits, number_source, false
--     from public.tenant_phone_numbers where is_active and phone_digits is not null limit 1; rollback;
-- A5  NEGATIVE (must fail 23505, then roll back): the same number stored ACTIVE a second time is refused: begin; insert into
--     public.tenant_phone_numbers (brokerage_id, scope_type, phone_number, phone_digits, number_source, is_active)
--     select brokerage_id, 'brokerage', phone_number, phone_digits, number_source, true
--     from public.tenant_phone_numbers where is_active and phone_digits is not null limit 1; rollback;
-- A6  NEGATIVE (must fail 23514, then roll back): a team line with no team: begin; insert into public.tenant_phone_numbers
--     (brokerage_id, scope_type, phone_number, phone_digits, number_source, is_active) select id, 'team', '+15005550006', '15005550006',
--     'byoc_twilio', false from public.brokerages order by created_at limit 1; rollback;
--     (A4/A5 need one active number on file; with none, B1 was trivially 0 and A5 is shown by A6's shape instead.)
-- After the packet: regenerate the CHECK vocabulary cache (CLAUDE.md §3) — the integrator's step, not this lane's.
--
-- ─── ROLLBACK ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- drop index concurrently if exists public.tenant_phone_numbers_one_active_per_number;
-- alter table public.tenant_phone_numbers drop constraint if exists tenant_phone_numbers_scope_names_owner;
-- After a rollback the code still refuses a number that is not in the tenant's account or already active (GUARD 1 and 2); only
-- the read-then-insert race reopens.
