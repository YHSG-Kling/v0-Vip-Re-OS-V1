-- Pilot A live-database proof (rolled back). Integrator runs it; NOT run by the builder lane (NOT PROVEN until it is).
-- Run the whole file in one session (psql or SQL editor). Nothing is committed: the block ends in ROLLBACK.
-- It borrows an existing brokerage's agent, contact and admin, and another brokerage's agent; it writes only the rows below,
-- all marked 'PILOT-A-PROOF'. If an INSERT is refused for a NOT NULL column, the transaction aborts and nothing remains.
-- Expected: BEFORE 0/0 | first insert 1 row | second refused 23505 | admin_sees 1 | foreign_agent_sees 0 | AFTER 1/1 | LEFTOVER 0/0.

-- BEFORE
select (select count(*) from public.offers where property_address like 'PILOT-A-PROOF%') as offers_before,
       (select count(*) from public.transactions where property_address like 'PILOT-A-PROOF%') as deals_before,
       (select indexdef from pg_indexes where schemaname='public' and tablename='transactions' and indexdef ilike '%unique%offer_id%' limit 1) as one_deal_per_offer_index;

begin;

create temp table pa_who on commit drop as
select a.brokerage_id, a.id as agent_id,
       (select c.id from public.contacts c where c.brokerage_id = a.brokerage_id limit 1) as contact_id,
       (select u.id from public.users u where u.brokerage_id = a.brokerage_id and u.user_type in ('broker_owner','broker','broker_admin','admin') and u.deleted_at is null limit 1) as admin_user_id,
       (select x.user_id from public.agents x join public.users xu on xu.id = x.user_id
          where x.brokerage_id <> a.brokerage_id and xu.brokerage_id = x.brokerage_id and xu.user_type = 'agent' and xu.platform_role is null limit 1) as foreign_agent_user_id
from public.agents a
where exists (select 1 from public.contacts c where c.brokerage_id = a.brokerage_id)
  and exists (select 1 from public.users u where u.brokerage_id = a.brokerage_id and u.user_type in ('broker_owner','broker','broker_admin','admin') and u.deleted_at is null)
limit 1;
grant select on pa_who to authenticated;
select * from pa_who;  -- every column must be non-null, or the proof is void

create temp table pa_offer on commit drop as
with o as (
  insert into public.offers (brokerage_id, agent_id, contact_id, property_address, offer_price, status, buyer_signed_at, seller_signed_at, fully_signed_contract_received_at, compliance_passed_at)
  select brokerage_id, agent_id, contact_id, 'PILOT-A-PROOF 1 Sample Way', 415000, 'accepted', now(), now(), now(), now() from pa_who
  returning id)
select id from o;
grant select on pa_offer to authenticated;

-- THE INSERT PAIR
insert into public.transactions (brokerage_id, agent_id, contact_id, offer_id, property_address, purchase_price, status, stage, deal_type)
select w.brokerage_id, w.agent_id, w.contact_id, o.id, 'PILOT-A-PROOF 1 Sample Way', 415000, 'under_contract', 'UNDER_CONTRACT', 'buyer' from pa_who w, pa_offer o;

do $$
begin
  insert into public.transactions (brokerage_id, agent_id, contact_id, offer_id, property_address, purchase_price, status, stage, deal_type)
  select w.brokerage_id, w.agent_id, w.contact_id, o.id, 'PILOT-A-PROOF 1 Sample Way', 415000, 'under_contract', 'UNDER_CONTRACT', 'buyer' from pa_who w, pa_offer o;
  raise exception 'FAIL: a second deal was accepted for the same offer';
exception when unique_violation then
  raise notice 'PASS: second deal refused (23505)';
end $$;

-- WHO SEES IT (row level security, as the authenticated role)
select set_config('request.jwt.claims', json_build_object('sub', admin_user_id, 'role', 'authenticated')::text, true) from pa_who;
set local role authenticated;
select count(*) as admin_sees from public.transactions where offer_id in (select id from pa_offer);
reset role;
select set_config('request.jwt.claims', json_build_object('sub', foreign_agent_user_id, 'role', 'authenticated')::text, true) from pa_who;
set local role authenticated;
select count(*) as foreign_agent_sees from public.transactions where offer_id in (select id from pa_offer);
reset role;

-- AFTER (inside the block)
select (select count(*) from public.offers where property_address like 'PILOT-A-PROOF%') as offers_after,
       (select count(*) from public.transactions where property_address like 'PILOT-A-PROOF%') as deals_after;

rollback;

-- LEFTOVER
select (select count(*) from public.offers where property_address like 'PILOT-A-PROOF%') as offers_left,
       (select count(*) from public.transactions where property_address like 'PILOT-A-PROOF%') as deals_left;
