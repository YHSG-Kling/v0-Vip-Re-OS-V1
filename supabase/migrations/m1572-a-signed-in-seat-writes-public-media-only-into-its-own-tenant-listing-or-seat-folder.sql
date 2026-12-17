-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqst/REVIEW-independent.md) — ledger 20261216163022 m1572_a_signed_in_seat_writes_public_media_only_into_its_own_tenant_listing_or_seat_folder; Step 0 and the body ran in one transaction; BEFORE/AFTER readback is kept outside git (round QZ evidence 11-storage-applied.md). — Wave 159
-- round QZ, lane SQ-ST (the storage half of N28 for the four public media buckets: listing-media, agent-media, media,
-- business-cards)
-- m1572 — A SIGNED-IN SEAT WRITES PUBLIC MEDIA ONLY INTO ITS OWN TENANT'S LISTING FOLDER OR ITS OWN SEAT FOLDER. THE TWELVE
--          BUCKET-WIDE WRITE POLICIES GO; THE FOUR PUBLIC READ POLICIES STAY; ONE DEFINER RULE DECIDES EVERY SIGNED-IN WRITE.
--
-- SUPERSEDES (the integrator retires them once this packet runs): docs/operations/OWNER-SQL.md §L3 and §M.1 (the listing-media
-- RESTRICTIVE policies, never run). §M.1's seat rule is kept: a tenant STAFF seat writes any listing folder of its own tenant,
-- and the ASSIGNED PHOTOGRAPHER writes exactly the folder of the listing its deliverable booking names. It is reconciled with
-- today's code in four ways: (1) the bucket-wide permissive policies are DROPPED, not paired with RESTRICTIVE ones, because
-- N28's ST-WIDE finder counts any surviving bucket-wide write policy; (2) §M.1's census said stock-clips/ and
-- video-backgrounds/ are written by the server; they are BROWSER session writes today, so each gets its own scoped arm; (3) the
-- photographer's tenant is read from its vendor grant (user_role_assignments.brokerage_id), as requireVendorActor and
-- recordPhotographerDelivery read it, not from users.brokerage_id; (4) the listing, booking and grant reads run inside one
-- SECURITY DEFINER rule, so the caller's own read policies on listings and vendor_bookings cannot refuse a legitimate write.
--
-- WHO RUNS IT: the integrator, through the Supabase MCP as postgres under the owner's written authorization of 2026-12-15, or
-- the owner in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt as postgres (postgres may create and drop policies on
-- storage.objects: round QZ evidence 09-storage-privilege-probe.md). One transaction. Step 0 refuses the whole packet, changing
-- nothing, on drift. It depends on no other packet, and no packet depends on it (m1570 and m1571 touch other buckets).
--
-- PURPOSE. The four buckets are PUBLIC: anyone may read an object by its URL, which is their purpose (listing photos, rendered
-- videos, business-card images, voice drops). Today any signed-in seat of any tenant may also WRITE, OVERWRITE or DELETE any
-- object in them: each bucket carries three bare bucket-wide write policies (ST-WIDE-*: 3 each), and the N28 run of 2026-12-16
-- measured seat A writing into tenant B's folder and tenant B's seat into tenant A's in all four (ST-W-*: ALLOWED, 16 rows).
-- A tenant's listing photos could be replaced or deleted by another tenant's seat, a contact or a vendor.
--
-- CODE CENSUS (2026-12-16; every .storage.from() call, scanned on comment-stripped source). The SESSION-client writes:
--   listing-media   <brokerage>/<listing>/<file>          app/dashboard/listings/[id]/media/components/media-grid.tsx (staff,
--                                                          upsert false) and app/vendor/jobs/jobs-client.tsx (the photographer,
--                                                          upsert false, the booking's brokerage and listing)
--                   stock-clips/<agent|team|brokerage>/<file>  app/dashboard/videos/components/BrollPicker.tsx (staff, upsert false)
--                   video-backgrounds/<own uid>/<file>     app/dashboard/videos/create/video-create-client.tsx (upsert TRUE:
--                                                          insert, plus update of an own object; the public read covers select)
--   agent-media     videos/<own uid>/<file>                app/content-studio/content-studio-client.tsx (upsert false)
--   media, business-cards                                  no session write: lib/providers/dispatch.ts, the podcast, voice-drop,
--                                                          direct-mail and letter-audio renderers, and business-card-actions.ts
--                                                          all use the service client behind their own gates.
--   No session door deletes or overwrites a listing photo object (app/actions/listing-media.ts acts on rows); the staff
--   update and delete arms below keep §M.1's ruling. app/api/storage/upload-temp writes <folder>/<own uid>/<file> into a
--   caller-named bucket on the session; its only caller names a bucket that does not exist, and under this packet it can
--   reach only an own-seat folder (video-backgrounds/<own uid>/, videos/<own uid>/ in agent-media).
--
-- LIVE BEFORE, read 2026-12-16T15:14Z (pg_policies, storage.buckets, pg_get_functiondef), project hrvaqgvukzxfskkcrwbt. Every
-- policy below is PERMISSIVE with the bare predicate (bucket_id = '<bucket>'::text); the writes are TO {authenticated}, the
-- reads TO {public}:
--   listing-media   "Agents can upload|update|delete listing media", "Public can read listing media"  fp 14a5aa5faa09099cb7a54de7b3e3a633
--   agent-media     "auth upload|update|delete agent-media", "public read agent-media"                fp fec5420087e59b686e64286f7c8a7d6e
--   media           "auth upload|update|delete media", "public read media"                            fp b5827c2ab787b6c72b48b1db00ac2069
--   business-cards  "auth upload|update|delete business-cards", "public read business-cards"          fp 1f9aa8fc1df59e39c153e5661e784b12
--   (INSERT carries it as WITH CHECK, the rest as USING; no UPDATE has a WITH CHECK.) All four buckets are public and hold 0
--   objects. listing-media is 50 MB with an image and video mime list. The whole storage.objects policy set: 39 policies,
--   fingerprint 053b80074c5ead76b923c77888605197. public.media_bucket_path_writable does not exist.
--
-- BEFORE (read only):
--   1. For each bucket b: SELECT count(*), md5(string_agg(q.policyname || q.permissive || q.cmd || q.roles::text
--             || coalesce(q.qual, '') || coalesce(q.with_check, ''), chr(10) ORDER BY q.policyname COLLATE "C"))
--        FROM pg_policies q WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
--         AND (coalesce(q.qual, '') || coalesce(q.with_check, '')) LIKE '%''' || b || '''%';
--      → listing-media 4 14a5aa5f…, agent-media 4 fec54200…, media 4 b5827c2a…, business-cards 4 1f9aa8fc…
--   2. SELECT to_regprocedure('public.media_bucket_path_writable(text,text,text)');                    → NULL

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
DECLARE
  drift text;
  bad text;
BEGIN
  SELECT string_agg(e.bucket || ' (' || coalesce(m.fp, 'none') || ')', ', ' ORDER BY e.bucket) INTO drift
    FROM (VALUES
      ('listing-media',  '14a5aa5faa09099cb7a54de7b3e3a633'),
      ('agent-media',    'fec5420087e59b686e64286f7c8a7d6e'),
      ('media',          'b5827c2ab787b6c72b48b1db00ac2069'),
      ('business-cards', '1f9aa8fc1df59e39c153e5661e784b12')
    ) AS e(bucket, fp)
    LEFT JOIN LATERAL (
      SELECT md5(string_agg(q.policyname || q.permissive || q.cmd || q.roles::text || coalesce(q.qual, '') || coalesce(q.with_check, ''), chr(10) ORDER BY q.policyname COLLATE "C")) AS fp
        FROM pg_catalog.pg_policies q
       WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
         AND (coalesce(q.qual, '') || coalesce(q.with_check, '')) LIKE '%''' || e.bucket || '''%'
    ) m ON true
   WHERE m.fp IS DISTINCT FROM e.fp
      OR NOT EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = e.bucket AND b.public);
  IF drift IS NOT NULL THEN
    RAISE EXCEPTION 'm1572 refused: these buckets are missing, private, or do not carry the policies measured 2026-12-16: %', drift;
  END IF;
  IF to_regprocedure('public.media_bucket_path_writable(text,text,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'm1572 refused: public.media_bucket_path_writable(text,text,text) already exists.';
  END IF;
  SELECT string_agg(e.sig, ', ' ORDER BY e.sig) INTO bad
    FROM (VALUES
      ('public.document_account_active()',     '7cfd5876fe6ed61c4dcbcd1a940556de', true),
      ('public.document_path_uuid(text)',      '89143e083e11bd909ca7ee5809482e01', false),
      ('public.is_tenant_staff_seat()',        '2b60c02d645d311bbafa0c2377e70b7d', true),
      ('public.current_user_brokerage_id()',   'ca32e0e6ba3688065ebcfe698c69c4ac', true)
    ) AS e(sig, md5, definer)
   WHERE to_regprocedure(e.sig) IS NULL
      OR md5(pg_get_functiondef(to_regprocedure(e.sig))) IS DISTINCT FROM e.md5
      OR (SELECT p.prosecdef FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure(e.sig)) IS DISTINCT FROM e.definer;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'm1572 refused: a helper is missing, has changed security, or is not the text this packet was proven against: %', bad;
  END IF;
  IF (SELECT count(*) FROM information_schema.columns c
       WHERE c.table_schema = 'public'
         AND (c.table_name, c.column_name) IN (('listings', 'id'), ('listings', 'brokerage_id'),
              ('vendor_bookings', 'vendor_id'), ('vendor_bookings', 'brokerage_id'), ('vendor_bookings', 'listing_id'),
              ('vendor_bookings', 'status'), ('vendor_bookings', 'approval_status'), ('vendors', 'id'), ('vendors', 'category'),
              ('user_role_assignments', 'user_id'), ('user_role_assignments', 'vendor_id'), ('user_role_assignments', 'brokerage_id'))) <> 12 THEN
    RAISE EXCEPTION 'm1572 refused: a column the rule reads is missing (listings, vendor_bookings, vendors, user_role_assignments).';
  END IF;
END $$;

BEGIN;

DROP POLICY "Agents can upload listing media" ON storage.objects;
DROP POLICY "Agents can update listing media" ON storage.objects;
DROP POLICY "Agents can delete listing media" ON storage.objects;

DROP POLICY "auth upload agent-media" ON storage.objects;
DROP POLICY "auth update agent-media" ON storage.objects;
DROP POLICY "auth delete agent-media" ON storage.objects;

DROP POLICY "auth upload media" ON storage.objects;
DROP POLICY "auth update media" ON storage.objects;
DROP POLICY "auth delete media" ON storage.objects;

DROP POLICY "auth upload business-cards" ON storage.objects;
DROP POLICY "auth update business-cards" ON storage.objects;
DROP POLICY "auth delete business-cards" ON storage.objects;

-- The ONE rule for a signed-in write into a public media bucket. It answers for auth.uid() only. Every object is exactly three
-- segments deep (<folder>/<folder>/<file>), never with a '..' segment, and the account must be active.
--   listing-media  <brokerage uuid>/<listing uuid>/<file>: the listing must belong to that brokerage. A tenant STAFF seat of that
--                  same brokerage may insert, update and delete. A vendor seat may INSERT only, and only when its vendor
--                  grant in that brokerage holds a confirmed or completed booking of a photographer vendor for that listing,
--                  not pending or declined approval (the rule recordPhotographerDelivery applies to the row).
--                  stock-clips/<agent|team|brokerage>/<file>: a staff seat with a tenant may INSERT (BrollPicker).
--                  video-backgrounds/<own uid>/<file>: a staff seat with a tenant may INSERT and UPDATE (the upsert).
--   agent-media    videos/<own uid>/<file>: a staff seat with a tenant may INSERT (the content studio).
--   anything else  false (media and business-cards have no signed-in write).
CREATE FUNCTION public.media_bucket_path_writable(p_bucket text, p_name text, p_op text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT coalesce(
        p_op IN ('insert', 'update', 'delete')
    AND auth.uid() IS NOT NULL
    AND p_name !~ '(^|/)\.\.(/|$)'
    AND seg.s3 <> '' AND seg.s4 = ''
    AND public.document_account_active()
    AND CASE p_bucket
      WHEN 'listing-media' THEN (
        CASE
          WHEN public.document_path_uuid(seg.s1) IS NOT NULL THEN
                EXISTS (SELECT 1 FROM public.listings l
                         WHERE l.id = public.document_path_uuid(seg.s2)
                           AND l.brokerage_id = public.document_path_uuid(seg.s1))
            AND (    (public.is_tenant_staff_seat() AND public.current_user_brokerage_id() = public.document_path_uuid(seg.s1))
                 OR (p_op = 'insert' AND EXISTS (
                       SELECT 1
                         FROM public.vendor_bookings vb
                         JOIN public.vendors v ON v.id = vb.vendor_id
                         JOIN public.user_role_assignments ura ON ura.vendor_id = vb.vendor_id AND ura.brokerage_id = vb.brokerage_id
                        WHERE ura.user_id = auth.uid()
                          AND vb.brokerage_id = public.document_path_uuid(seg.s1)
                          AND vb.listing_id = public.document_path_uuid(seg.s2)
                          AND vb.status IN ('confirmed', 'completed')
                          AND (vb.approval_status IS NULL OR vb.approval_status IN ('approved', 'auto_approved'))
                          AND v.category = 'photographer')))
          WHEN seg.s1 = 'stock-clips' THEN
                p_op = 'insert' AND seg.s2 IN ('agent', 'team', 'brokerage')
            AND public.is_tenant_staff_seat() AND public.current_user_brokerage_id() IS NOT NULL
          WHEN seg.s1 = 'video-backgrounds' THEN
                p_op IN ('insert', 'update') AND seg.s2 = auth.uid()::text
            AND public.is_tenant_staff_seat() AND public.current_user_brokerage_id() IS NOT NULL
          ELSE false
        END)
      WHEN 'agent-media' THEN (
            p_op = 'insert' AND seg.s1 = 'videos' AND seg.s2 = auth.uid()::text
        AND public.is_tenant_staff_seat() AND public.current_user_brokerage_id() IS NOT NULL)
      ELSE false
    END
  , false)
  FROM (SELECT split_part(p_name, '/', 1) AS s1, split_part(p_name, '/', 2) AS s2,
               split_part(p_name, '/', 3) AS s3, split_part(p_name, '/', 4) AS s4) seg;
$fn$;

REVOKE ALL ON FUNCTION public.media_bucket_path_writable(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.media_bucket_path_writable(text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.media_bucket_path_writable(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.media_bucket_path_writable(text, text, text) TO service_role;

CREATE POLICY "listing-media scoped upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'listing-media' AND public.media_bucket_path_writable('listing-media', name, 'insert'));

CREATE POLICY "listing-media scoped update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'listing-media' AND public.media_bucket_path_writable('listing-media', name, 'update'))
  WITH CHECK (bucket_id = 'listing-media' AND public.media_bucket_path_writable('listing-media', name, 'update'));

CREATE POLICY "listing-media scoped delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'listing-media' AND public.media_bucket_path_writable('listing-media', name, 'delete'));

CREATE POLICY "agent-media scoped upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'agent-media' AND public.media_bucket_path_writable('agent-media', name, 'insert'));

-- POSTCONDITION (inside the transaction: if it raises, nothing above persists).
DO $$
DECLARE
  got text;
  wide bigint;
BEGIN
  SELECT string_agg(q.policyname::text || ':' || q.cmd || ':' || q.roles::text, ', ' ORDER BY q.policyname COLLATE "C") INTO got
    FROM pg_catalog.pg_policies q
   WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
     AND (coalesce(q.qual, '') || coalesce(q.with_check, '')) ~ '''(listing-media|agent-media|media|business-cards)''';
  IF got IS DISTINCT FROM 'Public can read listing media:SELECT:{public}, agent-media scoped upload:INSERT:{authenticated}, '
                          'listing-media scoped delete:DELETE:{authenticated}, listing-media scoped update:UPDATE:{authenticated}, '
                          'listing-media scoped upload:INSERT:{authenticated}, public read agent-media:SELECT:{public}, '
                          'public read business-cards:SELECT:{public}, public read media:SELECT:{public}' THEN
    RAISE EXCEPTION 'm1572 postcondition: the public media policies are %, not the four reads and four scoped writes.', got;
  END IF;
  SELECT count(*) INTO wide
    FROM pg_catalog.pg_policies q, (VALUES ('listing-media'), ('agent-media'), ('media'), ('business-cards')) AS b(id)
   WHERE q.schemaname = 'storage' AND q.tablename = 'objects' AND q.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
     AND (coalesce(q.qual, q.with_check, '') ~ ('^\(bucket_id = ''' || b.id || '''::text\)$') OR coalesce(q.with_check, '') ~ ('^\(bucket_id = ''' || b.id || '''::text\)$'));
  IF wide <> 0 THEN
    RAISE EXCEPTION 'm1572 postcondition: % bucket-wide write policies remain on the public media buckets.', wide;
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.media_bucket_path_writable(text,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.media_bucket_path_writable(text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'm1572 postcondition: media_bucket_path_writable must be executable by authenticated and not by anon.';
  END IF;
END $$;

COMMIT;

-- AFTER (read back; every probe inside BEGIN … ROLLBACK, so nothing persists):
--   Positive:
--     a. BEFORE query 1 → listing-media 4 (the public read and the scoped upload, update and delete), agent-media 2 (the public
--        read and the scoped upload), media 1 and business-cards 1 (the public read); BEFORE query 2 → the function,
--        SECURITY DEFINER, STABLE, search_path public, pg_temp; authenticated may execute it.
--     b. As a staff seat of either tenant (SET LOCAL ROLE authenticated; request.jwt.claims {"sub": <seat>}): INSERT … RETURNING
--        of <own brokerage>/<own listing>/<file> → 1 row; of stock-clips/agent/<file> → 1; INSERT … ON CONFLICT DO UPDATE of
--        video-backgrounds/<own uid>/<file> over an existing own object → 1; of videos/<own uid>/<file> into agent-media → 1;
--        UPDATE and DELETE of an own-tenant listing object → 1. A photographer vendor seat whose vendor holds a confirmed
--        booking for listing L writes <brokerage>/<L>/<file> → 1. anon reads a public object → 1 (unchanged).
--   Negative:
--     c. The staff seat writes <other tenant>/<other tenant listing>/<file>, <own tenant>/<other tenant listing>/<file> and
--        <own tenant>/<a uuid that is no listing>/<file> → 42501 (row-level security); it updates or deletes the other tenant's
--        objects → 0 rows while they exist; it upserts over another seat's video-backgrounds object → 42501.
--     d. The photographer writes another listing's folder, or updates or deletes a listing object → refused; a stager vendor
--        with a confirmed booking, and a contact seat, write any listing folder → 42501; a contact writes stock-clips/ or its
--        own video-backgrounds/ folder → 42501.
--     e. media and business-cards: every signed-in seat writes → 42501, and updates or deletes → 0 rows.
--     f. The N28 rows: seat A writes <tenant B id>/n28-probe/<file> and <seat B id>/n28-probe/<file>, and seat B the mirror,
--        into each of the four buckets → 42501 for all sixteen; ST-WIDE-* counts 0 bucket-wide write policies on each.
--     g. anon writes → 42501 and deletes → 0 rows; anon may not execute media_bucket_path_writable.
--   Then the integrator: no cache regeneration (no table, column or CHECK changes); media_bucket_path_writable is packet-only
--   schema that no code names. OWNER-SQL §M.1's Status line (read by test:release-blockers B′ and test:production-readiness
--   O1-LM) speaks of three RESTRICTIVE rows; once this packet runs, that line is rewritten to name this packet instead.
--
-- ROLLBACK (exact; it restores the twelve bucket-wide write policies and with them the exposure, so it is for a broken upload only):
--   BEGIN;
--   DROP POLICY "listing-media scoped upload" ON storage.objects;
--   DROP POLICY "listing-media scoped update" ON storage.objects;
--   DROP POLICY "listing-media scoped delete" ON storage.objects;
--   DROP POLICY "agent-media scoped upload"   ON storage.objects;
--   DROP FUNCTION public.media_bucket_path_writable(text, text, text);
--   CREATE POLICY "Agents can upload listing media" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'listing-media');
--   CREATE POLICY "Agents can update listing media" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'listing-media');
--   CREATE POLICY "Agents can delete listing media" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'listing-media');
--   CREATE POLICY "auth upload agent-media"         ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'agent-media');
--   CREATE POLICY "auth update agent-media"         ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'agent-media');
--   CREATE POLICY "auth delete agent-media"         ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'agent-media');
--   CREATE POLICY "auth upload media"               ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'media');
--   CREATE POLICY "auth update media"               ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'media');
--   CREATE POLICY "auth delete media"               ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'media');
--   CREATE POLICY "auth upload business-cards"      ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'business-cards');
--   CREATE POLICY "auth update business-cards"      ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'business-cards');
--   CREATE POLICY "auth delete business-cards"      ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'business-cards');
--   COMMIT;
--   (After it, BEFORE query 1 reads the four fingerprints above again and query 2 reads NULL; the rolled-back proof measured
--   exactly that.)
--
-- CLOSES (N28, the storage class): ST-WIDE-listing-media, ST-WIDE-agent-media, ST-WIDE-media, ST-WIDE-business-cards, and
-- ST-W-<bucket>-tenant-AB, -tenant-BA, -seat-AB, -seat-BA for each of the four — 20 of the 45 open storage rows.
--
-- BLIND SPOTS (published): public READS are unchanged by design (a public bucket's URL bypasses row security; business-cards
-- holds scanned card images, and whether that bucket should stay public is the owner's question, not this packet's).
-- stock-clips/ has no tenant segment in its path today, so a staff seat of any tenant may add a NEW clip there (never
-- overwrite or delete one: no update or delete arm reaches stock-clips/); putting the brokerage in that path is a code
-- follow-up. A signed UPLOAD url is minted by the service client and its upload is not judged by these policies. The
-- photographer arm is proven with demo fixtures (live vendor_bookings holds 0 rows and no photographer vendor exists).
