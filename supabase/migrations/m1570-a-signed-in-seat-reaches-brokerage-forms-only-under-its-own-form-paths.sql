-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqst/REVIEW-independent.md) — ledger 20261216162905 m1570_a_signed_in_seat_reaches_brokerage_forms_only_under_its_own_form_paths; Step 0 and the body ran in one transaction; BEFORE/AFTER readback is kept outside git (round QZ evidence 11-storage-applied.md). — Wave 159
-- round QZ, lane SQ-ST (the storage half of N28: ST-WIDE-brokerage-forms, ST-W-brokerage-forms-{tenant,seat}-{AB,BA})
-- m1570 — A SIGNED-IN SEAT REACHES THE brokerage-forms BUCKET ONLY UNDER ITS OWN FORM PATHS. THE FOUR BUCKET-WIDE POLICIES
--          GO, AND FOUR PATH-SCOPED POLICIES ASK THE LIVE brokerage_forms_* RULES INSTEAD.
--
-- SUPERSEDES (the integrator retires them once this packet runs): supabase/migrations/m855-brokerage-forms-storage-policies-owner.sql
-- (the same four policies, staged since wave 145 with a stale header and no drift check), docs/operations/OWNER-SQL.md §F (route
-- A/B, which restates m855) and §Q.2 (its rollback). The four CREATE POLICY statements below are m855's, word for word. This
-- packet adds a Step 0 checked against the live catalog of 2026-12-16, a postcondition inside the transaction, and a rollback
-- proven to restore the measured state.
--
-- WHO RUNS IT: the integrator, through the Supabase MCP as postgres under the owner's written authorization of 2026-12-15, or
-- the owner in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt as postgres. postgres may create and drop policies on
-- storage.objects (round QZ evidence 09-storage-privilege-probe.md). One transaction. Step 0 refuses the whole packet,
-- changing nothing, on drift. It depends on no other packet, and no packet depends on it (m1571 and m1572 touch other buckets).
--
-- PURPOSE. brokerage-forms is a PRIVATE, document-class bucket: broker transaction paperwork and, under filled/, the FILLED
-- offer forms that carry a buyer's name, price and terms. Today any signed-in seat of any tenant (a contact, a vendor, anyone
-- with an account) may read, write, overwrite or delete every object in it. The N28 run of 2026-12-16 measured it: seat A
-- wrote into tenant B's folder and tenant B's seat into tenant A's (ST-W-brokerage-forms-*: ALLOWED, 4 rows), and the bucket
-- carries 4 bucket-wide policies (ST-WIDE-brokerage-forms).
--
-- CODE CENSUS (2026-12-16; every .storage.from() call in app/ lib/ services/ workflows/ components/ hooks/ supabase/functions/
-- packages/, scanned on comment-stripped source). The only SESSION-client calls on this bucket are in
-- app/components/form-wizard/FormWizard.tsx: loadStep2 lists and signs agents/<own uid>/ and agents/<own uid>/uploads/, and
-- handleUpload uploads (upsert false) and signs agents/<own uid>/uploads/<file>. Every other reader and writer
-- (lib/forms/tenant-form-packets.ts, lib/forms/platform-form-packets.ts, app/actions/buyer-offer/prefill-storage-form.ts,
-- lib/esign/dispatch-packet.ts, lib/forms/form-directory-intake.ts, app/api/forms/document-read, the form-packets routes)
-- uses the service client behind its own gate, which row security does not see. test:transfer-classification (146 passed on
-- this tree) holds that census. brokerage_forms_path_writable admits exactly agents/<auth.uid()>/<file>; path_readable admits
-- that folder, plus the tenant's brokerage/ and team folders, registered packets and filled/ copies of the tenant's offers.
--
-- LIVE BEFORE, read 2026-12-16T15:14Z (pg_policies, storage.buckets, pg_get_functiondef), project hrvaqgvukzxfskkcrwbt:
--   four PERMISSIVE policies TO {authenticated}, each the bare predicate (bucket_id = 'brokerage-forms'::text):
--     "auth read brokerage-forms"   SELECT  USING
--     "auth upload brokerage-forms" INSERT  WITH CHECK
--     "auth update brokerage-forms" UPDATE  USING (no WITH CHECK)
--     "auth delete brokerage-forms" DELETE  USING
--   bucket fingerprint (formula in BEFORE query 1) 30ef4750143d76bacece65c2ad23f7c1; the bucket is private and holds 0 objects.
--   The whole storage.objects policy set: 39 policies, fingerprint 053b80074c5ead76b923c77888605197.
--   The rule functions are live (they came from m854, which is not in the ledger by that name) with these md5(pg_get_functiondef):
--     brokerage_forms_seat_active() 3b320b0b3b221b973bae393bc60f51c1, brokerage_forms_path_readable(text)
--     588f907620748f5ddbb15d39a45273ce, brokerage_forms_path_writable(text) 1f786b0534a1a6133c0d1b2062e72c53,
--     brokerage_forms_registered_packet_readable(text) d462706b544c48547ced46901d7c774a; and the helpers they call:
--     is_platform_admin() ce372af0145d800b229e383c135a91b6, current_user_brokerage_id() ca32e0e6ba3688065ebcfe698c69c4ac,
--     is_brokerage_admin() 521166fc1c8c277019e726928cb2a6c2, current_user_type() cd8d4fdf2d3e76629281aa61a6f4ac24,
--     resolve_team_id(uuid,uuid) ba92fa0a9b75bbad8d4da3b9f7022bc5; storage_bucket_policy_readiness() 986f049ae142fa2d2ff4ce48d36784fc.
--
-- BEFORE (read only):
--   1. SELECT count(*), md5(string_agg(q.policyname || q.permissive || q.cmd || q.roles::text || coalesce(q.qual, '')
--             || coalesce(q.with_check, ''), chr(10) ORDER BY q.policyname COLLATE "C"))
--        FROM pg_policies q WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
--         AND (coalesce(q.qual, '') || coalesce(q.with_check, '')) LIKE '%''brokerage-forms''%';
--      → 4, 30ef4750143d76bacece65c2ad23f7c1
--   2. SELECT verdict FROM public.storage_bucket_policy_readiness() WHERE bucket_id = 'brokerage-forms';           → open
--   3. SELECT public FROM storage.buckets WHERE id = 'brokerage-forms';                                              → false

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
DECLARE
  fp text;
  n bigint;
  bad text;
BEGIN
  SELECT count(*), md5(string_agg(q.policyname || q.permissive || q.cmd || q.roles::text || coalesce(q.qual, '') || coalesce(q.with_check, ''), chr(10) ORDER BY q.policyname COLLATE "C"))
    INTO n, fp
    FROM pg_catalog.pg_policies q
   WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
     AND (coalesce(q.qual, '') || coalesce(q.with_check, '')) LIKE '%''brokerage-forms''%';
  IF fp IS DISTINCT FROM '30ef4750143d76bacece65c2ad23f7c1' THEN
    RAISE EXCEPTION 'm1570 refused: the brokerage-forms policies are not the four bucket-wide policies measured 2026-12-16 (% policies, fingerprint %).', n, coalesce(fp, 'none');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'brokerage-forms' AND NOT b.public) THEN
    RAISE EXCEPTION 'm1570 refused: bucket brokerage-forms is missing or public.';
  END IF;
  SELECT string_agg(e.sig, ', ' ORDER BY e.sig) INTO bad
    FROM (VALUES
      ('public.brokerage_forms_seat_active()',                     '3b320b0b3b221b973bae393bc60f51c1'),
      ('public.brokerage_forms_path_readable(text)',               '588f907620748f5ddbb15d39a45273ce'),
      ('public.brokerage_forms_path_writable(text)',               '1f786b0534a1a6133c0d1b2062e72c53'),
      ('public.brokerage_forms_registered_packet_readable(text)',  'd462706b544c48547ced46901d7c774a'),
      ('public.is_platform_admin()',                               'ce372af0145d800b229e383c135a91b6'),
      ('public.current_user_brokerage_id()',                       'ca32e0e6ba3688065ebcfe698c69c4ac'),
      ('public.is_brokerage_admin()',                              '521166fc1c8c277019e726928cb2a6c2'),
      ('public.current_user_type()',                               'cd8d4fdf2d3e76629281aa61a6f4ac24'),
      ('public.resolve_team_id(uuid,uuid)',                        'ba92fa0a9b75bbad8d4da3b9f7022bc5'),
      ('public.storage_bucket_policy_readiness()',                 '986f049ae142fa2d2ff4ce48d36784fc')
    ) AS e(sig, md5)
   WHERE to_regprocedure(e.sig) IS NULL
      OR md5(pg_get_functiondef(to_regprocedure(e.sig))) IS DISTINCT FROM e.md5
      OR NOT (SELECT p.prosecdef FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure(e.sig));
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'm1570 refused: a rule function is missing, is not SECURITY DEFINER, or is not the text this packet was proven against: %', bad;
  END IF;
END $$;

BEGIN;

DROP POLICY "auth read brokerage-forms"   ON storage.objects;
DROP POLICY "auth upload brokerage-forms" ON storage.objects;
DROP POLICY "auth update brokerage-forms" ON storage.objects;
DROP POLICY "auth delete brokerage-forms" ON storage.objects;

CREATE POLICY "brokerage-forms owner read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'brokerage-forms' AND public.brokerage_forms_path_readable(name));

CREATE POLICY "brokerage-forms owner upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'brokerage-forms' AND public.brokerage_forms_path_writable(name));

CREATE POLICY "brokerage-forms owner update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'brokerage-forms' AND public.brokerage_forms_path_writable(name))
  WITH CHECK (bucket_id = 'brokerage-forms' AND public.brokerage_forms_path_writable(name));

CREATE POLICY "brokerage-forms owner delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'brokerage-forms' AND public.brokerage_forms_path_writable(name));

-- POSTCONDITION (inside the transaction: if it raises, nothing above persists).
DO $$
DECLARE
  names text[];
  wide bigint;
  verdict text;
BEGIN
  SELECT array_agg(q.policyname::text || ':' || q.cmd || ':' || q.roles::text ORDER BY q.policyname COLLATE "C") INTO names
    FROM pg_catalog.pg_policies q
   WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
     AND (coalesce(q.qual, '') || coalesce(q.with_check, '')) LIKE '%''brokerage-forms''%';
  IF names IS DISTINCT FROM ARRAY['brokerage-forms owner delete:DELETE:{authenticated}', 'brokerage-forms owner read:SELECT:{authenticated}',
                                  'brokerage-forms owner update:UPDATE:{authenticated}', 'brokerage-forms owner upload:INSERT:{authenticated}'] THEN
    RAISE EXCEPTION 'm1570 postcondition: the brokerage-forms policies are %, not the four owner policies.', names;
  END IF;
  SELECT count(*) INTO wide
    FROM pg_catalog.pg_policies q
   WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
     AND (coalesce(q.qual, q.with_check, '') ~ '^\(bucket_id = ''brokerage-forms''::text\)$' OR coalesce(q.with_check, '') ~ '^\(bucket_id = ''brokerage-forms''::text\)$');
  IF wide <> 0 THEN
    RAISE EXCEPTION 'm1570 postcondition: % bucket-wide brokerage-forms policies remain.', wide;
  END IF;
  SELECT r.verdict INTO verdict FROM public.storage_bucket_policy_readiness() r WHERE r.bucket_id = 'brokerage-forms';
  IF verdict IS DISTINCT FROM 'owner_scoped' THEN
    RAISE EXCEPTION 'm1570 postcondition: storage_bucket_policy_readiness reads % for brokerage-forms, not owner_scoped.', verdict;
  END IF;
END $$;

COMMIT;

-- AFTER (read back; every probe inside BEGIN … ROLLBACK, so nothing persists):
--   Positive:
--     a. BEFORE query 1 → 4 policies: "brokerage-forms owner delete|read|update|upload", each TO {authenticated}, each naming
--        public.brokerage_forms_path_readable or _writable; BEFORE query 2 → owner_scoped.
--     b. As an agent seat of either tenant (SET LOCAL ROLE authenticated; request.jwt.claims {"sub": <seat>}):
--        INSERT … RETURNING of agents/<own uid>/uploads/<file> → 1 row (FormWizard handleUpload); SELECT of that object → 1
--        (createSignedUrl); the agents/<own uid>/ prefix lists its own objects (loadStep2); UPDATE and DELETE of an own object → 1.
--   Negative:
--     c. The same seat writes agents/<a seat of the other tenant>/… → 42501 (row-level security); reads, updates or deletes
--        the other tenant's object → 0 rows while it exists.
--     d. The N28 rows: seat A writes <tenant B id>/n28-probe/<file> and <seat B id>/n28-probe/<file>, and seat B the mirror
--        → 42501 for all four; ST-WIDE-brokerage-forms counts 0 bucket-wide policies.
--     e. A contact seat writes agents/<own uid>/<file> → 42501 (brokerage_forms_seat_active admits staff seats only);
--        anon writes → 42501 and reads → 0 rows.
--   Then the integrator: no cache regeneration (no table, column or CHECK changes); the readiness function now reads
--   owner_scoped for brokerage-forms, and OWNER-SQL §J's "exactly 11 owner policies" counts these 4 with m1571's 7.
--
-- ROLLBACK (exact; it restores the four bucket-wide policies and with them the exposure, so it is for a broken form flow only):
--   BEGIN;
--   DROP POLICY "brokerage-forms owner read"   ON storage.objects;
--   DROP POLICY "brokerage-forms owner upload" ON storage.objects;
--   DROP POLICY "brokerage-forms owner update" ON storage.objects;
--   DROP POLICY "brokerage-forms owner delete" ON storage.objects;
--   CREATE POLICY "auth read brokerage-forms"   ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'brokerage-forms');
--   CREATE POLICY "auth upload brokerage-forms" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'brokerage-forms');
--   CREATE POLICY "auth update brokerage-forms" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'brokerage-forms');
--   CREATE POLICY "auth delete brokerage-forms" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'brokerage-forms');
--   COMMIT;
--   (After it, BEFORE query 1 reads 4, 30ef4750143d76bacece65c2ad23f7c1 again; the rolled-back proof measured exactly that.)
--
-- CLOSES (N28, the storage class): ST-WIDE-brokerage-forms, ST-W-brokerage-forms-tenant-AB, ST-W-brokerage-forms-tenant-BA,
-- ST-W-brokerage-forms-seat-AB, ST-W-brokerage-forms-seat-BA — 5 of the 45 open storage rows.
--
-- BLIND SPOTS (published): a signed UPLOAD url (app/api/storage/signed-upload, lib/storage/signed-upload-url.ts) is minted by
-- the service client and its upload is not judged by these policies; the gate in front of that route is the control there.
-- The platform-admin read arm of brokerage_forms_path_readable is unchanged (platform staff read every form). The rule
-- functions are asserted by md5 in Step 0 but not re-proven here beyond the probes listed above; any later change to them
-- changes what these policies admit without changing the policies.
