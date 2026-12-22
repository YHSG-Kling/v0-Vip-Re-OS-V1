-- WRITTEN, NOT APPLIED (wave 159 Dec 22, integrator). Applied by the integrator under the owner's wave authorization for
-- security packets, AFTER the code half (app/actions/vendor-marketplace.ts rateVendorBooking on the service client) is in
-- the certified tree. This header is changed to APPLIED in the same commit that records the apply.
--
-- m1595 — A VENDOR'S RATING AND REVIEWS ARE WRITTEN ONLY BY THE SERVER (vendor_ratings, vendor_reviews).
--
-- WHO RUNS IT: the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as
-- postgres. ONE TRANSACTION. APPLY ORDER: after the code half ships; independent of every other packet.
--
-- THE DEFECT (read live 2026-12-22). Each table had ONE policy, `ALL` to {public}, `brokerage_id = current_user_brokerage_id()`,
-- and anon + authenticated held INSERT / UPDATE / DELETE / TRUNCATE. current_user_brokerage_id() is the caller's
-- users.brokerage_id — and VENDOR seats (4 live) and CLIENT seats (4 live) carry their brokerage there. So any signed-in seat
-- of a tenant, from a browser, could:
--   • insert an APPROVED 5-star review of its own vendor, or delete / reject another vendor's reviews (vendor_reviews), and
--   • overwrite any vendor's rollup row directly (vendor_ratings: review_avg, avg_agent_rating, one_star_count …).
-- Since lane VR, vendor_ratings.review_avg is the ONE star a vendor shows and the floor auto-booking selects on
-- (marketing-package-automation.ts isAutoBookable); lib/kernel/vendor-rating-governance.ts suppresses vendors off the same
-- rows. A forged row benches a competitor or auto-books the forger.
--
-- WHO WRITES THEM (census 2026-12-22, app/ lib/ hooks/ services/; no DB function touches either table):
--   vendor_reviews — app/actions/vendor-marketplace.ts: rateVendorBooking (moved to the service client in this change, behind
--     requireStaffCaller + a booking read scoped to the caller's brokerage), submitVendorReview / respondToVendorReview /
--     flagVendorReview / moderateVendorReview (already service client, each behind its own gate).
--   vendor_ratings — recomputeVendorReviewStats (service client); recalculateVendorRatingsCore
--     (lib/vendor-marketplace/vendor-ratings.ts) from rateVendorBooking (service client after this change) and
--     contact-vendor-booking.ts rateVendorBookingAsClient (service client, gated on isContactSelf).
-- So after this, the server (service_role, which bypasses RLS and keeps its grants) is the only writer, and every browser
-- seat keeps exactly the READ it had: rows of its own brokerage.
--
-- WHAT IT DOES: replaces each `ALL` policy with a SELECT-only policy (same predicate, to authenticated — anon never matched:
-- its current_user_brokerage_id() is null) and revokes INSERT / UPDATE / DELETE / TRUNCATE / TRIGGER / REFERENCES from anon
-- and authenticated. WHAT IT DOES NOT CHANGE: which rows any seat can read; service_role; any column, CHECK or other table.

begin;

-- Step 0 — refuse unless the live state is exactly what was read.
do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'vendor_ratings') <> 1
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vendor_ratings'
                    and policyname = 'vr_brokerage' and cmd = 'ALL') then
    raise exception 'm1595 refused: vendor_ratings policies are not the one ALL policy vr_brokerage read live';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'vendor_reviews') <> 1
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vendor_reviews'
                    and policyname = 'vrev_brokerage' and cmd = 'ALL') then
    raise exception 'm1595 refused: vendor_reviews policies are not the one ALL policy vrev_brokerage read live';
  end if;
end $$;

drop policy vr_brokerage on public.vendor_ratings;
create policy vr_brokerage_read on public.vendor_ratings for select to authenticated
  using (brokerage_id = public.current_user_brokerage_id());

drop policy vrev_brokerage on public.vendor_reviews;
create policy vrev_brokerage_read on public.vendor_reviews for select to authenticated
  using (brokerage_id = public.current_user_brokerage_id());

revoke insert, update, delete, truncate, trigger, references on public.vendor_ratings from anon, authenticated;
revoke insert, update, delete, truncate, trigger, references on public.vendor_reviews from anon, authenticated;

commit;

-- AFTER (read back): one SELECT policy per table; anon/authenticated hold SELECT only. A rolled-back probe as a vendor seat
-- shows its INSERT refused (42501) and its own-brokerage SELECT still answering; as service_role the write still lands.
