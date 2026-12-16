-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqrs/REVIEW-independent.md: APPLY) — ledger 20261216170219 m1583_a_vendor_seat_reads_only_the_bookings_of_its_own_tenant; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe are kept outside git (round QZ evidence 12-policy-residue-applied.md). — Wave 159
--
-- m1583 — A VENDOR SEAT READS ONLY THE BOOKINGS OF ITS OWN TENANT (wave 159 round QZ, lane SQ-RS; m1565 independent review
-- finding F7 (a), evidence 05-m1565-independent-review.md).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane applies it. ONE
-- TRANSACTION. APPLY ORDER: before m1585 (m1585's step 0 refuses until this policy reads the text below). Independent of m1584.
--
-- THE FINDING. vendor_bookings_vendor_read_own is `vendor_id IN (the caller's user_role_assignments vendor ids)` with NO tenant
-- predicate. A platform vendor (vendors.brokerage_id NULL — live d0…25) is shared across tenants, so a vendor seat of tenant B
-- linked to it reads every tenant's bookings of that vendor: booked_by, cost, notes, contact_id. Its sibling
-- vendor_bookings_vendor_update_own (m965) already says `(brokerage_id = current_user_brokerage_id()) AND
-- is_current_user_vendor(vendor_id)`, so a vendor could never CHANGE another tenant's booking it could READ.
--
-- THE RULE (CLAUDE.md §4: the tenant comes from the session; §5: a vendor sees only its own): the read takes the update's
-- predicate, word for word — the booking is in the seat's own tenant AND is for one of the seat's vendors.
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; lane SQ-RS evidence 10-sqrs.md §m1583):
--   LR-RS10 pg_policies public.vendor_bookings: vb_brokerage ALL {public} (tenant AND is_tenant_staff_seat(), md5
--           a7405170b6f551c8fda57792150b3ee8); vendor_bookings_vendor_read_own SELECT {public} md5(qual)
--           6d064c8345a863846150440c6a4d1c30; vendor_bookings_vendor_update_own UPDATE {authenticated} qual and with_check md5
--           ba80dc7c5436ddc2ec22a61f556f2cc3.
--   LR-RS11 rows: vendor_bookings 0, user_role_assignments with a vendor 0; vendor seats 4 (3 in b0…01, 1 in 231f4e64…), none
--           without a tenant; vendors 1 (d0…25, brokerage_id NULL). is_current_user_vendor(uuid) md5(pg_get_functiondef)
--           5830c22fa3308b284b6e310dcca8c7c1 (SECURITY DEFINER, search_path pinned).
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT policyname, cmd, roles, md5(qual), md5(with_check) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'vendor_bookings' ORDER BY policyname;
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block with demo rows, evidence 10-sqrs.md):
--   Positive: md5(qual) of vendor_bookings_vendor_read_own = ba80dc7c5436ddc2ec22a61f556f2cc3 (the update policy's own text); a
--     vendor seat reads its vendor's booking in its own tenant (1); a staff seat of that tenant still reads it (vb_brokerage).
--   Negative: a vendor seat of the OTHER tenant, linked to the same shared vendor, reads 0 of that booking.
--   Then: no cache regeneration (no column or CHECK changes).
--
-- ROLLBACK (exact; restores LR-RS10):
--   BEGIN;
--   ALTER POLICY vendor_bookings_vendor_read_own ON public.vendor_bookings
--     USING (vendor_id IN ( SELECT user_role_assignments.vendor_id FROM public.user_role_assignments
--       WHERE ((user_role_assignments.user_id = auth.uid()) AND (user_role_assignments.vendor_id IS NOT NULL))));
--   COMMIT;
--   (Run m1585's rollback FIRST if m1585 is in force.)
--
-- CLOSES: F7 (a).

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendor_bookings'
        AND policyname = 'vendor_bookings_vendor_read_own') IS DISTINCT FROM '6d064c8345a863846150440c6a4d1c30' THEN
    RAISE EXCEPTION 'm1583 refused: vendor_bookings_vendor_read_own is not the LR-RS10 text (drift, or already run).';
  END IF;
  IF md5(pg_get_functiondef('public.is_current_user_vendor(uuid)'::regprocedure)) <> '5830c22fa3308b284b6e310dcca8c7c1' THEN
    RAISE EXCEPTION 'm1583 refused: is_current_user_vendor(uuid) is not the LR-RS11 text.';
  END IF;
END $$;

BEGIN;

ALTER POLICY vendor_bookings_vendor_read_own ON public.vendor_bookings
  USING ((brokerage_id = public.current_user_brokerage_id()) AND public.is_current_user_vendor(vendor_id));

COMMIT;
