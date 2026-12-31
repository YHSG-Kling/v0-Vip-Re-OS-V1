-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- m1603 — ONE LIVE LISTING APPOINTMENT PER CALENDAR OWNER (the agent's user) AND START TIME (wave 160 F6).
-- Line 1 states this packet's status. the integrator applies it, with BEFORE and AFTER readbacks.
--
-- CONCURRENT BOOKING IS NOT SAFE UNTIL THIS IS APPLIED. Both doors check the slot before inserting, but two requests arriving
-- together both pass that check and both insert. Only this index refuses the second (23505). It is keyed on agent_user_id
-- because the two writers disagree on entity: the seller door stores the AGENT in entity_id, an AI ISA hold stores the
-- CONTACT; both store the agent's user in agent_user_id.
--
-- status is nullable with no default, so a blank status must count as live: `<>` would leave it out of the index.
--
-- PREFLIGHT (read only) — must return 0 rows, or the index will not build:
--   select agent_user_id, start_at, count(*) from public.calendar_events
--    where event_type = 'listing_appointment' and status is distinct from 'cancelled' and agent_user_id is not null
--    group by 1, 2 having count(*) > 1;
-- AFTER (read only) — must return one row:
--   select indexdef from pg_indexes where schemaname = 'public' and indexname = 'calendar_events_live_listing_appointment_uniq';

drop index if exists public.calendar_events_live_listing_appointment_uniq;
create unique index calendar_events_live_listing_appointment_uniq
  on public.calendar_events (agent_user_id, start_at)
  where event_type = 'listing_appointment' and status is distinct from 'cancelled';
