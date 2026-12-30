-- m1603 — ONE LIVE LISTING APPOINTMENT PER ENTITY (the agent on the seller door, the contact on an AI ISA hold) AND START TIME (wave 160 F6).
-- WRITTEN, NOT APPLIED: the integrator applies it. The booking door (app/actions/home-value.ts
-- scheduleSellerListingAppointment) already treats 23505 as "that time was just taken", and checks the slot itself before
-- inserting, so the code is safe before this is applied; the index closes the two-requests-at-once window.
--
-- PREFLIGHT (read only) — must return 0 rows, or the index will not build:
--   select entity_id, start_at, count(*) from public.calendar_events
--    where event_type = 'listing_appointment' and status <> 'cancelled' group by 1, 2 having count(*) > 1;

create unique index if not exists calendar_events_live_listing_appointment_uniq
  on public.calendar_events (entity_id, start_at)
  where event_type = 'listing_appointment' and status <> 'cancelled';
