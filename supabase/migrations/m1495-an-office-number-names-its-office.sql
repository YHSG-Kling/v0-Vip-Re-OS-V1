-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216042358 m1495_an_office_number_names_its_office; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §48). Applied with the SQL reviewer's correction (same-tenant office FK). — Wave 159
-- round QZ, lane QC2
--
-- m1495 — AN OFFICE'S TELEPHONE NUMBER NAMES ITS OFFICE (gate QZ08; owner: "their users (agents or team leads) get websites
-- and number options and each branch location too").
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. One transaction. No lane and
-- no integrator applies it. NO LIVE READ WAS MADE BY THIS LANE: the BEFORE reads below decide whether to proceed.
-- INDEPENDENT of every other packet (m1403's "a scoped line names its owner" CHECK is a different constraint; either order).
--
-- WHY. tenant_phone_numbers carries agent_user_id (an agent's line) and team_id (a team's line), but nothing that names an
-- OFFICE (locations.id). A branch office's number can only be stored as a plain 'brokerage' line, so the presence board
-- (lib/kernel/tenant-creation.ts buildPresenceBoard) lists it as the brokerage's main number and the office reads "no
-- number". This packet adds the missing half — ONE column. An office's number STAYS a 'brokerage' line (scope_type is not
-- widened): every reader of scope_type (inbound routing, carrier registration, the voice lane) keeps treating it as the
-- brokerage's line, which is what an office line is; location_id only says which office it answers for.
--
-- WHAT THE CODE DOES UNTIL IT IS APPLIED (fails closed, visibly):
--   · lib/kernel/tenant-creation.ts readPresenceFacts probes tenant_phone_numbers.location_id; an absent column (42703 /
--     PGRST204) reads as "office numbers not switched on" and every office's Telephone line is ON HOLD with the sentence
--     that names this packet as still waiting (OFFICE_NUMBER_HELD in lib/kernel/tenant-creation.ts; quoted there, not here, so
--     this header carries the not-yet-run phrase once — on its first line).
--   · lib/kernel/tenant-creation.ts requestPresenceNumber records an office's request HELD with that sentence (never pending).
--   · lib/voice/number-provisioning.ts provisionNumber refuses an office (locationId) BEFORE any purchase (packetPending
--     'm1495'), so a number is never bought and then refused by the save (PGRST204 refuses the whole insert).
--
-- ─── BEFORE (read, decide) ──────────────────────────────────────────────────────────────────────────────────────────────────
-- B1  the column is absent (expect 0 rows):
--     select column_name from information_schema.columns
--      where table_schema = 'public' and table_name = 'tenant_phone_numbers' and column_name = 'location_id';
-- B2  the office CHECK is absent (expect 0 rows):
--     select conname from pg_constraint where conname = 'tenant_phone_numbers_office_line_is_brokerage';
-- B3  row security is on (expect true), and the referenced table exists (expect 'public.locations'):
--     select relrowsecurity from pg_class where oid = 'public.tenant_phone_numbers'::regclass;
--     select to_regclass('public.locations');

begin;

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
do $$
begin
  if to_regclass('public.tenant_phone_numbers') is null or to_regclass('public.locations') is null then
    raise exception 'm1495 refused: public.tenant_phone_numbers or public.locations is missing.';
  end if;
end $$;

-- Reviewer correction (round QZ SQL review, 2026-12-15, made in this file before any live run): the single-column foreign key
-- proved only that the office exists SOMEWHERE, and the live UPDATE policy admits any authenticated seat of the brokerage, so a
-- seat could point its own brokerage's line at ANOTHER tenant's office. STEP 1 now holds the office to THIS row's brokerage with
-- the composite foreign key the house already uses for this column (m957 teams_location_same_tenant_fkey; locations_id_brokerage_key
-- UNIQUE (id, brokerage_id) is live), and STEP 2's CHECK also requires brokerage_id, because MATCH SIMPLE skips the foreign key
-- when brokerage_id is null.

-- STEP 1 — the column that names the office, held to an office of THIS row's brokerage (the m957 house pattern:
-- teams_location_same_tenant_fkey). A deleted office leaves its number as the brokerage's line (SET NULL on location_id only).
alter table public.tenant_phone_numbers add column if not exists location_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tenant_phone_numbers_location_same_tenant_fkey') then
    alter table public.tenant_phone_numbers add constraint tenant_phone_numbers_location_same_tenant_fkey
      foreign key (location_id, brokerage_id) references public.locations (id, brokerage_id) on delete set null (location_id);
  end if;
end $$;
comment on column public.tenant_phone_numbers.location_id is
  'The office (locations.id) a scope_type=''brokerage'' line answers for — wave 159 QZ, lane QC2, packet m1495. Null = the brokerage''s own line. The office is of the same brokerage: the composite foreign key tenant_phone_numbers_location_same_tenant_fkey holds it.';
create index if not exists tenant_phone_numbers_location_id_idx
  on public.tenant_phone_numbers (location_id) where location_id is not null;

-- STEP 2 — only a brokerage's own line names an office (never an agent's, a team's, or a line without a brokerage: MATCH SIMPLE
-- skips the foreign key when brokerage_id is null, so the CHECK closes that door).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tenant_phone_numbers_office_line_is_brokerage') then
    alter table public.tenant_phone_numbers add constraint tenant_phone_numbers_office_line_is_brokerage
      check (location_id is null or (scope_type = 'brokerage' and brokerage_id is not null)) not valid;
  end if;
end $$;
alter table public.tenant_phone_numbers validate constraint tenant_phone_numbers_office_line_is_brokerage;

-- Row security is unchanged: no new table, no new policy. The existing tenant_phone_numbers policies already pin every read and
-- write to the caller's brokerage; the new column rides them.

commit;

-- ─── AFTER (read back) ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- A1  select data_type, is_nullable from information_schema.columns
--      where table_schema = 'public' and table_name = 'tenant_phone_numbers' and column_name = 'location_id';     -- uuid, YES
-- A2  select confdeltype from pg_constraint where conrelid = 'public.tenant_phone_numbers'::regclass and contype = 'f'
--      and pg_get_constraintdef(oid) like '%location_id%';                                                       -- 'n' (SET NULL)
-- A3  select convalidated from pg_constraint where conname = 'tenant_phone_numbers_office_line_is_brokerage';     -- true
-- A4  select relrowsecurity from pg_class where oid = 'public.tenant_phone_numbers'::regclass;                    -- true (unchanged)
-- A5  POSITIVE (must insert 1 row, then roll back): a brokerage line naming an office of the same brokerage:
--     begin; insert into public.tenant_phone_numbers (brokerage_id, scope_type, location_id, phone_number, phone_digits, number_source, is_active)
--       select l.brokerage_id, 'brokerage', l.id, '+15005550006', '+15005550006', 'byoc_twilio', false from public.locations l limit 1; rollback;
-- A6  NEGATIVE (must fail 23514, then roll back): an agent's line cannot name an office:
--     begin; insert into public.tenant_phone_numbers (brokerage_id, scope_type, agent_user_id, location_id, phone_number, phone_digits, number_source, is_active)
--       select l.brokerage_id, 'agent', u.id, l.id, '+15005550006', '+15005550006', 'byoc_twilio', false
--         from public.locations l join public.users u on u.brokerage_id = l.brokerage_id limit 1; rollback;
-- A7  NEGATIVE (must fail 23503, then roll back): an office that does not exist:
--     begin; insert into public.tenant_phone_numbers (brokerage_id, scope_type, location_id, phone_number, phone_digits, number_source, is_active)
--       select id, 'brokerage', '00000000-0000-4000-8000-000000000000', '+15005550006', '+15005550006', 'byoc_twilio', false from public.brokerages limit 1; rollback;
-- A8  NEGATIVE (must fail 23503, then roll back): an office of ANOTHER brokerage:
--     begin; insert into public.tenant_phone_numbers (brokerage_id, scope_type, location_id, phone_number, phone_digits, number_source, is_active)
--       select b.id, 'brokerage', l.id, '+15005550006', '+15005550006', 'byoc_twilio', false
--         from public.locations l join public.brokerages b on b.id <> l.brokerage_id limit 1; rollback;
-- THEN the integrator regenerates the schema caches — scripts/schema-snapshot.ts (the column) and scripts/schema-fk-map.ts (the
-- foreign key); scripts/check-vocabularies.ts does not change (no IN / ANY vocabulary is declared) — and removes the m1495 rows
-- from the register.
--
-- ─── ROLLBACK (safe at any time: an office line becomes the brokerage's line again) ──────────────────────────────────────────
-- begin;
-- alter table public.tenant_phone_numbers drop constraint if exists tenant_phone_numbers_location_same_tenant_fkey;
-- alter table public.tenant_phone_numbers drop constraint if exists tenant_phone_numbers_office_line_is_brokerage;
-- drop index if exists public.tenant_phone_numbers_location_id_idx;
-- alter table public.tenant_phone_numbers drop column if exists location_id;
-- commit;
-- After a rollback the code holds again: every office line reads "not switched on yet", and an office purchase is refused
-- before anything is bought. Numbers already bought for an office stay as brokerage lines and keep answering.
