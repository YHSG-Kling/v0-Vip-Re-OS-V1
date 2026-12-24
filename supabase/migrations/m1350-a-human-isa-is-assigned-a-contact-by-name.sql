-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216033949 m1350_a_human_isa_is_assigned_a_contact_by_name; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §28). — Wave 159
--
-- m1350 — a HUMAN ISA is assigned a Contact explicitly (contacts.isa_user_id).
-- OWNER SQL PACKET · owner-held (wave 159, lane 159A0 — owner ruling OC-5, ADDENDUM §E:
-- "A named transaction coordinator and human ISA may read/work the Contacts, Listings and Deals explicitly assigned to them,
-- no adjacent team/office").
--
-- LIVE READ 2026-12-07 (project hrvaqgvukzxfskkcrwbt, information_schema): a coordinator's assignment is recorded
-- (contacts.tc_user_id → users; transactions.coordinator_id and transaction_assignments.coordinator_id → transaction_coordinators,
-- whose user_id is the person). A HUMAN ISA's is NOT: contacts, listings and leads carry no ISA user column (leads.assigned_owner /
-- ai_isa_owner describe the AI ISA's lead pipeline, not a person). Until this is applied,
-- lib/auth/agent-work-oversight.ts resolveAssignedWork REFUSES an ISA seat (the read names a column the database lacks →
-- PostgREST 42703 → { ok: false }): no assigned Contact is shown, and the ISA is told why — never a tenant-wide list, never a
-- silently empty "nothing found".
--
-- The assignee must be a user of the SAME tenant: the trigger below refuses a cross-tenant assignee (23503).

begin;

alter table public.contacts add column if not exists isa_user_id uuid references public.users(id) on delete set null;
create index if not exists contacts_isa_user_id_idx on public.contacts (brokerage_id, isa_user_id) where isa_user_id is not null;

create or replace function public.contacts_isa_user_same_tenant() returns trigger language plpgsql as $$
begin
  if new.isa_user_id is not null and not exists (
       select 1 from public.users u where u.id = new.isa_user_id and u.brokerage_id = new.brokerage_id) then
    raise exception 'contacts.isa_user_id must be a user of the same brokerage' using errcode = '23503';
  end if;
  return new;
end $$;

drop trigger if exists contacts_isa_user_same_tenant on public.contacts;
create trigger contacts_isa_user_same_tenant before insert or update of isa_user_id, brokerage_id on public.contacts
  for each row execute function public.contacts_isa_user_same_tenant();

commit;

-- READBACK: select column_name, data_type from information_schema.columns where table_schema='public' and table_name='contacts' and column_name='isa_user_id';
--           select tgname from pg_trigger where tgrelid='public.contacts'::regclass and tgname='contacts_isa_user_same_tenant';
-- After applying, regenerate scripts/schema-snapshot.ts (integrator) so the column is known to the schema guards.
--
-- ROLLBACK:
--   begin;
--   drop trigger if exists contacts_isa_user_same_tenant on public.contacts;
--   drop function if exists public.contacts_isa_user_same_tenant();
--   drop index if exists public.contacts_isa_user_id_idx;
--   alter table public.contacts drop column if exists isa_user_id;
--   commit;
