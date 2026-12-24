-- OWNER APPROVED AND APPLIED 2026-12-23 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's wave 159 authorization for reviewed security packets, after the independent review (APPLY AFTER FIXES, no P1; every fix made before apply) and with its code half committed in the tree the guard chain certifies — ledger 20261223022050 m1595_a_vendor_rating_is_written_only_by_the_server; Step 0 and the body ran in one transaction; the dry run and AFTER probe are kept outside git (round QZ evidence 15-m1591-m1595-applied.md). — Wave 159
-- BEFORE (rolled back, 2026-12-22): a vendor seat inserted an approved 5-star review of its own vendor and a rollup row.
-- DRY RUN of this exact body (rolled back, 2026-12-23): server write ok; seat review insert / update, rollup insert / delete
-- all refused 42501; seat reads its brokerage's 1 review and 1 rollup; policies vr_brokerage_read:SELECT,
-- vrev_brokerage_read:SELECT; afterwards 0 rows and the original ALL policies and grants were back.
-- AFTER (live, read back): one SELECT policy per table to {authenticated}; anon and authenticated hold SELECT only on both.
-- AFTER probe (rolled back): server write ok; seat review insert, rollup update, review delete refused 42501; seat reads 1 and
-- 1; an unknown seat reads 0; 0 probe rows remain.
--
-- m1595 — A VENDOR'S RATING AND REVIEWS ARE WRITTEN ONLY BY THE SERVER (vendor_ratings, vendor_reviews).
--
-- WHO RUNS IT: the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as
-- postgres. ONE TRANSACTION. APPLY ORDER: after the code half ships; independent of every other packet.
--
-- THE DEFECT (read live 2026-12-22). Each table had ONE policy, `ALL` to {public}, `brokerage_id = current_user_brokerage_id()`,
-- and anon + authenticated held INSERT / UPDATE / DELETE (ACL arwdxtm — no TRUNCATE; the revoke below names it anyway, a no-op,
-- so a later grant cannot slip past this packet's intent). current_user_brokerage_id() is the caller's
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
--   (Independent review 2026-12-23 re-ran the census: every writer is on the service client; no session-client writer, no
--   trigger, function, view or publication on either table; no column grants.)
--   vendor_ratings — recomputeVendorReviewStats (service client); recalculateVendorRatingsCore
--     (lib/vendor-marketplace/vendor-ratings.ts) from rateVendorBooking (service client after this change) and
--     contact-vendor-booking.ts rateVendorBookingAsClient (service client, gated on isContactSelf).
-- So after this, the server (service_role, which bypasses RLS and keeps its grants) is the only writer, and every browser
-- seat keeps exactly the READ it had: rows of its own brokerage.
--
-- WHAT IT DOES: replaces each `ALL` policy with a SELECT-only policy (same predicate, to authenticated — anon never matched:
-- its current_user_brokerage_id() is null) and revokes INSERT / UPDATE / DELETE / TRUNCATE / TRIGGER / REFERENCES from anon
-- and authenticated. WHAT IT DOES NOT CHANGE: which rows any seat can read; service_role; any column, CHECK or other table;
-- MAINTAIN (PostgreSQL 17's VACUUM/ANALYZE right, which writes no row) and SELECT stay with anon and authenticated.
--
-- NOT CLOSED HERE (independent review P2, an owner item): the live policy vendor_bookings_vendor_update_own lets a vendor
-- seat set agent_rating / client_rating on its own bookings from a browser, and the next server recompute copies those into
-- avg_agent_rating and five_star_count. review_avg — the star shown and the auto-book floor — is computed from vendor_reviews
-- only and is NOT reached by it.
--
-- ROLLBACK (exact, one transaction): drop policy vr_brokerage_read on public.vendor_ratings; drop policy vrev_brokerage_read
-- on public.vendor_reviews; create policy vr_brokerage on public.vendor_ratings for all to public using (brokerage_id =
-- public.current_user_brokerage_id()) with check (brokerage_id = public.current_user_brokerage_id()); the same for
-- vrev_brokerage on public.vendor_reviews; grant insert, update, delete, references, trigger on both tables to anon,
-- authenticated.

begin;

-- Step 0 — refuse unless the live state is exactly what was read.
do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'vendor_ratings') <> 1
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vendor_ratings'
                    and policyname = 'vr_brokerage' and cmd = 'ALL'
                    and qual ilike '%brokerage_id = current_user_brokerage_id()%') then
    raise exception 'm1595 refused: vendor_ratings policies are not the one ALL policy vr_brokerage read live';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'vendor_reviews') <> 1
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vendor_reviews'
                    and policyname = 'vrev_brokerage' and cmd = 'ALL'
                    and qual ilike '%brokerage_id = current_user_brokerage_id()%') then
    raise exception 'm1595 refused: vendor_reviews policies are not the one ALL policy vrev_brokerage read live';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.vendor_ratings'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.vendor_reviews'::regclass) then
    raise exception 'm1595 refused: row level security is not on for both tables';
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

-- AFTER (read back): one SELECT policy per table; anon/authenticated hold no INSERT / UPDATE / DELETE / TRUNCATE / TRIGGER /
-- REFERENCES (SELECT and MAINTAIN remain). A rolled-back probe as a vendor seat
-- shows its INSERT refused (42501) and its own-brokerage SELECT still answering; as service_role the write still lands.
