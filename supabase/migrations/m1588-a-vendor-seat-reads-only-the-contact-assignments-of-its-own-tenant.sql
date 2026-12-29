-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqr2/REVIEW-independent.md: APPLY, no P1; E-1 — the server half, the vendor contact list and the assignment gate pinned to the seat's tenant — closed in code before apply) — ledger 20261216195307 m1588_a_vendor_seat_reads_only_the_contact_assignments_of_its_own_tenant; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe against the live rule (13/13) are kept outside git (round QZ evidence 14-m1586-m1589-applied.md). — Wave 159
--
-- m1588 — A VENDOR SEAT READS ONLY THE CONTACT ASSIGNMENTS OF ITS OWN TENANT (wave 159 round QZ, lane SQ-R2; the SQ-RS
-- independent review, finding P2-4 (a), round QZ sqrs/REVIEW-independent.md; docs/operations/WAVE159-OWNER-RULING-MATRIX.md P2-4).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, or the integrator through the
-- Supabase MCP under the owner's §10 authorization. No lane applies it. ONE TRANSACTION. APPLY ORDER: independent of every other
-- packet (m1583 and m1584 are applied; this packet does not depend on them).
--
-- THE FINDING. vca_vendor_read_own on public.vendor_contact_assignments is `vendor_id IN (the caller's user_role_assignments
-- vendor ids)` with NO tenant predicate — the exact shape m1583 removed from vendor_bookings (F7 (a)). A platform vendor
-- (vendors.brokerage_id NULL — live d0…25) is shared across tenants, so a vendor seat of tenant B linked to it reads tenant A's
-- assignment rows of that vendor: which contact, which deal, the scope (pii_basic … financial), notes and who assigned it.
--
-- THE RULE (CLAUDE.md §4: the tenant comes from the session; §5: a vendor sees only its own). The table has no vendor UPDATE
-- sibling to copy, so the packet takes the predicate m1583 gave vendor_bookings_vendor_read_own, word for word — the row is in the
-- seat's own tenant AND is for one of the seat's vendors: `(brokerage_id = current_user_brokerage_id()) AND
-- is_current_user_vendor(vendor_id)`. is_current_user_vendor(v) is `v IS NOT NULL AND EXISTS (user_role_assignments of auth.uid()
-- naming v)` — the same vendor set the old subquery named, read by one SECURITY DEFINER helper with a pinned search_path.
-- The database agrees: m1584 (applied) already holds contacts_vendor_scoped_read and transactions_vendor_scoped_read to the
-- seat's own tenant; this is the last vendor read of the assignment table that still names no tenant.
--
-- WHAT IT DOES NOT CHANGE: vca_tenant_read and vca_tenant_write (staff), the grants, the table, any column or CHECK. Every code
-- reader of the table is on the SERVICE client (app/actions/vendor-contact-access.ts, lib/vendor/assignment-access.ts), so no
-- page changes. The SERVER half is a code fix, not this packet, and it is CLOSED in the same round (SQ-RS review E-1): app/actions/
-- vendor-contact-access.ts listVendorAssignedContactsAction and lib/vendor/assignment-access.ts readVendorContactAccessFacts used
-- to read the table by vendor_id on the service client with no tenant pin, so a shared vendor's seat listed and opened every
-- tenant's assigned contacts through the server; both now read the seat's users.brokerage_id first and stop at it (a seat with no
-- brokerage opens nothing) — the same rule this packet gives the database (test:wave159-a1 T66, test:vendor-service-area A7b–d).
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; round QZ evidence sqr2/REPORT.md §P2-4):
--   LR-R2-5 pg_policies public.vendor_contact_assignments: vca_tenant_read SELECT {public} md5(qual) 80e27ca236e0d9b30c68f056fd488a05;
--           vca_tenant_write ALL {public} qual 3f0deee7cc2ab4f23de135ba2e4a4b9d / with_check 6b93af7bee101bafb26857a5d28e15b2;
--           vca_vendor_read_own SELECT {public} md5(qual) 6d064c8345a863846150440c6a4d1c30.
--   LR-R2-6 rows: vendor_contact_assignments 0 (brokerage_id NOT NULL); RLS enabled. is_current_user_vendor(uuid)
--           md5(pg_get_functiondef) 5830c22fa3308b284b6e310dcca8c7c1; current_user_brokerage_id() ca32e0e6ba3688065ebcfe698c69c4ac.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT policyname, cmd, roles, md5(qual), md5(with_check) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'vendor_contact_assignments' ORDER BY policyname;
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block with demo rows, round QZ sqr2/proof-m1588.sql):
--   Positive: md5(qual) of vca_vendor_read_own = ba80dc7c5436ddc2ec22a61f556f2cc3 (m1583's vendor_bookings text); a vendor seat
--     reads its vendor's assignment in its own tenant (1); a staff seat of that tenant still reads it (vca_tenant_read).
--   Negative: a vendor seat of the OTHER tenant, linked to the same shared vendor, reads 0 of that assignment; a vendor seat with
--     no link to the vendor reads 0.
--   Then: no cache regeneration (no column or CHECK changes).
--
-- ROLLBACK (exact; restores LR-R2-5):
--   BEGIN;
--   ALTER POLICY vca_vendor_read_own ON public.vendor_contact_assignments
--     USING (vendor_id IN ( SELECT user_role_assignments.vendor_id FROM public.user_role_assignments
--       WHERE ((user_role_assignments.user_id = auth.uid()) AND (user_role_assignments.vendor_id IS NOT NULL))));
--   COMMIT;
--
-- CLOSES: P2-4 (a).

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendor_contact_assignments'
        AND policyname = 'vca_vendor_read_own') IS DISTINCT FROM '6d064c8345a863846150440c6a4d1c30' THEN
    RAISE EXCEPTION 'm1588 refused: vca_vendor_read_own is not the LR-R2-5 text (drift, or already run).';
  END IF;
  IF md5(pg_get_functiondef('public.is_current_user_vendor(uuid)'::regprocedure)) <> '5830c22fa3308b284b6e310dcca8c7c1' THEN
    RAISE EXCEPTION 'm1588 refused: is_current_user_vendor(uuid) is not the LR-R2-6 text.';
  END IF;
  IF md5(pg_get_functiondef('public.current_user_brokerage_id()'::regprocedure)) <> 'ca32e0e6ba3688065ebcfe698c69c4ac' THEN
    RAISE EXCEPTION 'm1588 refused: current_user_brokerage_id() is not the LR-R2-6 text.';
  END IF;
END $$;

BEGIN;

ALTER POLICY vca_vendor_read_own ON public.vendor_contact_assignments
  USING ((brokerage_id = public.current_user_brokerage_id()) AND public.is_current_user_vendor(vendor_id));

COMMIT;
