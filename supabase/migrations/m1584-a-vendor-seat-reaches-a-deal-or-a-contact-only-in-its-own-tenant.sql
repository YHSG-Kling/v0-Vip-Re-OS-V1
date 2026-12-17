-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqrs/REVIEW-independent.md: APPLY) — ledger 20261216170231 m1584_a_vendor_seat_reaches_a_deal_or_a_contact_only_in_its_own_tenant; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe are kept outside git (round QZ evidence 12-policy-residue-applied.md). — Wave 159
--
-- m1584 — A VENDOR SEAT REACHES A DEAL OR A CONTACT ONLY IN ITS OWN TENANT (wave 159 round QZ, lane SQ-RS; m1565 independent
-- review finding F7 (b), and its twin on contacts found by this lane).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane applies it. ONE
-- TRANSACTION. APPLY ORDER: independent of every other packet.
--
-- THE FINDING. transactions_vendor_scoped_read is `current_user_type() = 'vendor' AND vendor_has_transaction_access(id)` with no
-- outer tenant predicate, and the function pins each arm to the DEAL's tenant, never the SEAT's: the vendor_assignments arm says
-- `va.brokerage_id = (the deal's brokerage)`, the vendor_contact_assignments arm names no tenant at all, and the full-access arm
-- compares the VENDOR's tenant with the deal's. The review saw it live: a tenant-B vendor seat linked to the shared platform
-- vendor read a tenant-A deal through tenant A's assignment row (seat ed040b05: transactions = 1). contacts_vendor_scoped_read and
-- vendor_has_contact_access are the same shape (no outer tenant pin; the vca arm names no tenant), and that function also runs
-- with no pinned search_path. documents_tenant_select calls vendor_has_transaction_access too, but under an outer
-- `brokerage_id = current_user_brokerage_id()`, so it is not open — and is unchanged by this packet.
--
-- THE RULE (CLAUDE.md §4: the tenant comes from the session — never from the row being asked about): each function first asks
-- that the deal / the contact is in the SEAT's own tenant (current_user_brokerage_id(), from auth.uid()), then keeps every
-- existing arm exactly as it is. vendor_has_contact_access gains `SET search_path = public, pg_temp`, as its sibling has.
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; lane SQ-RS evidence 10-sqrs.md §m1584):
--   LR-RS12 vendor_has_transaction_access(uuid): md5(pg_get_functiondef) 41ff964f3b659ac471ac7a4f214ef755, md5(prosrc)
--           972b6523097d699eae3e7f8605378542 (= m965's body); callers: transactions_vendor_scoped_read, documents_tenant_select.
--   LR-RS13 vendor_has_contact_access(uuid): md5(pg_get_functiondef) 74b9e7295e25ab16fccf55f0753d9322, md5(prosrc)
--           6e8a39e5f26fa9f3832995318788908b, proconfig NULL; caller: contacts_vendor_scoped_read.
--   LR-RS14 transactions_vendor_scoped_read SELECT {authenticated} md5(qual) 50b3aa94a8ded06146868e72fb7b74ba;
--           contacts_vendor_scoped_read SELECT {public} md5(qual) 85dcd508bc3c10c54f92c7a07a0f2615.
--   LR-RS15 rows: vendor_assignments 0, vendor_contact_assignments 0, user_role_assignments with a vendor 0; transactions 2.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT p.proname, md5(pg_get_functiondef(p.oid)), p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname IN ('vendor_has_transaction_access', 'vendor_has_contact_access');
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block with demo rows, evidence 10-sqrs.md):
--   Positive: a vendor seat of tenant A linked to the shared vendor reads tenant A's deal through tenant A's assignment (1), and
--     tenant A's contact through its active contact grant (1); a tenant-A vendor with brokerage_full_access still reads its own
--     tenant's deal (1).
--   Negative: a vendor seat of tenant B linked to the same vendor reads 0 of that deal and 0 of that contact; a tenant-B seat of
--     the tenant-A full-access vendor reads 0 of tenant A's deal.
--   Then: no cache regeneration (no table, column or CHECK changes).
--
-- ROLLBACK (exact; restores LR-RS12 / LR-RS13 — the bodies are the live prosrc, byte for byte; the contact function's rollback
-- carries no SET clause, so its search_path is unpinned again, as LR-RS13 reads):
--   BEGIN;
--   CREATE OR REPLACE FUNCTION public.vendor_has_transaction_access(p_transaction_id uuid)
--   RETURNS boolean
--   LANGUAGE sql
--   STABLE
--   SECURITY DEFINER
--   SET search_path = public, pg_temp
--   AS $function$
--     WITH v AS (
--       SELECT vendor_id FROM public.user_role_assignments
--        WHERE user_id = auth.uid() AND vendor_id IS NOT NULL LIMIT 1
--     ),
--     ven AS (
--       SELECT id, brokerage_id, access_level FROM public.vendors WHERE id = (SELECT vendor_id FROM v)
--     ),
--     t AS (SELECT brokerage_id FROM public.transactions WHERE id = p_transaction_id)
--     SELECT p_transaction_id IS NOT NULL AND (
--       EXISTS (
--         SELECT 1 FROM public.vendor_contact_assignments vca
--          WHERE vca.transaction_id = p_transaction_id
--            AND vca.vendor_id = (SELECT vendor_id FROM v)
--            AND vca.status = 'active'
--            AND (vca.expires_at IS NULL OR vca.expires_at > now())
--       )
--       OR EXISTS (
--         SELECT 1 FROM public.vendor_assignments va
--          WHERE va.transaction_id = p_transaction_id
--            AND va.vendor_id = (SELECT vendor_id FROM v)
--            AND va.status IS DISTINCT FROM 'cancelled'
--            AND va.brokerage_id = (SELECT brokerage_id FROM t)
--       )
--       OR (
--         (SELECT access_level FROM ven) = 'brokerage_full_access'
--         AND (SELECT brokerage_id FROM ven) = (SELECT brokerage_id FROM t)
--       )
--     )
--   $function$;
--   CREATE OR REPLACE FUNCTION public.vendor_has_contact_access(p_contact_id uuid)
--   RETURNS boolean
--   LANGUAGE sql
--   STABLE
--   SECURITY DEFINER
--   AS $function$
--     WITH v AS (
--       SELECT vendor_id FROM public.user_role_assignments
--       WHERE user_id = auth.uid() AND vendor_id IS NOT NULL LIMIT 1
--     ),
--     ven AS (
--       SELECT id, brokerage_id, access_level FROM public.vendors WHERE id = (SELECT vendor_id FROM v)
--     ),
--     c AS (SELECT brokerage_id FROM public.contacts WHERE id = p_contact_id)
--     SELECT
--       EXISTS (
--         SELECT 1 FROM public.vendor_contact_assignments vca
--         WHERE vca.contact_id = p_contact_id
--           AND vca.vendor_id = (SELECT vendor_id FROM v)
--           AND vca.status = 'active'
--           AND (vca.expires_at IS NULL OR vca.expires_at > now())
--       )
--       OR (
--         (SELECT access_level FROM ven) = 'brokerage_full_access'
--         AND (SELECT brokerage_id FROM ven) = (SELECT brokerage_id FROM c)
--       )
--   $function$;
--   COMMIT;
--
-- CLOSES: F7 (b), and the same hole on contacts.
-- NOT CHANGED (reported): is_assigned_vendor_on_transaction(uuid) also names no tenant. Its two callers, read 2026-12-16:
-- documents_tenant_select calls it under an outer `brokerage_id = current_user_brokerage_id()` (pinned, not open);
-- transaction_milestones_tenant_insert's WITH CHECK is `((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()))
-- AND (is_tenant_staff_seat() OR (transaction_id IS NOT NULL AND is_assigned_vendor_on_transaction(transaction_id)))` — the
-- null-tenant arm plus an unpinned helper, so by its text a vendor seat of one tenant could insert a tenant-less milestone on
-- another tenant's deal assigned to its shared vendor (read from the policy, NOT probed by this lane). That write needs its
-- own probe, writer census and packet; this one does not touch it.

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF md5(pg_get_functiondef('public.vendor_has_transaction_access(uuid)'::regprocedure)) <> '41ff964f3b659ac471ac7a4f214ef755' THEN
    RAISE EXCEPTION 'm1584 refused: vendor_has_transaction_access is not the LR-RS12 text (drift, or already run).';
  END IF;
  IF md5(pg_get_functiondef('public.vendor_has_contact_access(uuid)'::regprocedure)) <> '74b9e7295e25ab16fccf55f0753d9322' THEN
    RAISE EXCEPTION 'm1584 refused: vendor_has_contact_access is not the LR-RS13 text (drift, or already run).';
  END IF;
END $$;

BEGIN;

CREATE OR REPLACE FUNCTION public.vendor_has_transaction_access(p_transaction_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH v AS (
    SELECT vendor_id FROM public.user_role_assignments
     WHERE user_id = auth.uid() AND vendor_id IS NOT NULL LIMIT 1
  ),
  ven AS (
    SELECT id, brokerage_id, access_level FROM public.vendors WHERE id = (SELECT vendor_id FROM v)
  ),
  t AS (SELECT brokerage_id FROM public.transactions WHERE id = p_transaction_id)
  SELECT p_transaction_id IS NOT NULL
    -- the deal is in the SEAT's own tenant (m1584): every arm below is read inside it, never across it
    AND (SELECT brokerage_id FROM t) = public.current_user_brokerage_id()
    AND (
    EXISTS (
      SELECT 1 FROM public.vendor_contact_assignments vca
       WHERE vca.transaction_id = p_transaction_id
         AND vca.vendor_id = (SELECT vendor_id FROM v)
         AND vca.status = 'active'
         AND (vca.expires_at IS NULL OR vca.expires_at > now())
    )
    OR EXISTS (
      SELECT 1 FROM public.vendor_assignments va
       WHERE va.transaction_id = p_transaction_id
         AND va.vendor_id = (SELECT vendor_id FROM v)
         AND va.status IS DISTINCT FROM 'cancelled'
         AND va.brokerage_id = (SELECT brokerage_id FROM t)
    )
    OR (
      (SELECT access_level FROM ven) = 'brokerage_full_access'
      AND (SELECT brokerage_id FROM ven) = (SELECT brokerage_id FROM t)
    )
  )
$function$;

CREATE OR REPLACE FUNCTION public.vendor_has_contact_access(p_contact_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH v AS (
    SELECT vendor_id FROM public.user_role_assignments
    WHERE user_id = auth.uid() AND vendor_id IS NOT NULL LIMIT 1
  ),
  ven AS (
    SELECT id, brokerage_id, access_level FROM public.vendors WHERE id = (SELECT vendor_id FROM v)
  ),
  c AS (SELECT brokerage_id FROM public.contacts WHERE id = p_contact_id)
  SELECT p_contact_id IS NOT NULL
    -- the contact is in the SEAT's own tenant (m1584): every arm below is read inside it, never across it
    AND (SELECT brokerage_id FROM c) = public.current_user_brokerage_id()
    AND (
    EXISTS (
      SELECT 1 FROM public.vendor_contact_assignments vca
      WHERE vca.contact_id = p_contact_id
        AND vca.vendor_id = (SELECT vendor_id FROM v)
        AND vca.status = 'active'
        AND (vca.expires_at IS NULL OR vca.expires_at > now())
    )
    OR (
      (SELECT access_level FROM ven) = 'brokerage_full_access'
      AND (SELECT brokerage_id FROM ven) = (SELECT brokerage_id FROM c)
    )
    )
$function$;

COMMIT;
