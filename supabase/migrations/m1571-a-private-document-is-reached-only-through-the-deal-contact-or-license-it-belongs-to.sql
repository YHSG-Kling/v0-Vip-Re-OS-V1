-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqst/REVIEW-independent.md) — ledger 20261216162940 m1571_a_private_document_is_reached_only_through_the_deal_contact_or_license_it_belongs_to; Step 0 and the body ran in one transaction; BEFORE/AFTER readback is kept outside git (round QZ evidence 11-storage-applied.md). — Wave 159
-- round QZ, lane SQ-ST (the storage half of N28 for client-documents, transaction-documents, agent-documents, offer-documents)
-- m1571 — A PRIVATE DOCUMENT IS REACHED ONLY THROUGH THE DEAL, CONTACT OR LICENSE IT BELONGS TO. THE FIFTEEN BUCKET-WIDE
--          POLICIES ON THE FOUR DOCUMENT BUCKETS GO; SEVEN PATH-SCOPED POLICIES ASK THE LIVE document_bucket_* RULES.
--          offer-documents keeps NO signed-in policy at all (service only).
--
-- SUPERSEDES (the integrator retires them once this packet runs): supabase/migrations/m875-document-bucket-storage-policies-owner.sql
-- (the same seven policies, staged since wave 146 with no drift check) and docs/operations/OWNER-SQL.md §G (which restates m875,
-- with its Verify queries and Rollback). The seven CREATE POLICY statements below are m875's, word for word. This packet adds
-- a Step 0 checked against the live catalog of 2026-12-16, a postcondition inside the transaction, and a rollback proven to
-- restore the measured state.
--
-- WHO RUNS IT: the integrator, through the Supabase MCP as postgres under the owner's written authorization of 2026-12-15, or
-- the owner in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt as postgres (postgres may create and drop policies on
-- storage.objects: round QZ evidence 09-storage-privilege-probe.md). One transaction. Step 0 refuses the whole packet, changing
-- nothing, on drift. It depends on no other packet, and no packet depends on it (m1570 and m1572 touch other buckets).
--
-- PURPOSE. These four PRIVATE buckets hold client documents (pre-approvals, IDs, W-9s), deal files, offer files and license /
-- E&O certificates. Today any signed-in seat of any tenant may read, write, overwrite or delete every object in them: each
-- bucket carries bare bucket-wide policies (ST-WIDE-*: 4, 4, 3 and 4 of them), and the N28 run of 2026-12-16 measured seat A
-- writing into tenant B's folder and tenant B's seat into tenant A's in all four (ST-W-*: ALLOWED, 16 rows).
--
-- CODE CENSUS (2026-12-16; every .storage.from() call, scanned on comment-stripped source; held by test:transfer-classification
-- section C, 146 passed on this tree). The SESSION-client doors and the arm of document_bucket_path_access each one meets:
--   transaction-documents  transactions/<tx>/documents/<file> (the transactions page, put-and-sign + compensation remove),
--                          transactions/<tx>/<kind>/<file> (CDA workflow), transactions/<tx>/title|lender/<file> (the title
--                          and lender portals), vendor-jobs/<brokerage>/<tx>/<file> (vendor portal) → the deal-team arm, the
--                          title/lender party arm, the vendor arm; the documents.ts delete → "owner delete" (deal team).
--   client-documents       transactions/<tx>/<file>, contacts/<contact>/<file> (documents.ts), avatars/<contact>-<file>
--                          (portal settings), vendors/<vendor>/w9/<file> (vendor W-9) → the contact, deal, avatar, vendor arms.
--   agent-documents        <own uid>/license/<file>, <own uid>/eo-insurance/<file> (license intake, browser) → the owner arm;
--                          brokerage admins (not team_lead) read their own tenant's seats' files.
--   offer-documents        no session door: offers/upload and inbound-mail offer intake use the service client.
-- No session door uses upsert, so no UPDATE policy is needed on these buckets.
--
-- LIVE BEFORE, read 2026-12-16T15:14Z (pg_policies, storage.buckets, pg_get_functiondef), project hrvaqgvukzxfskkcrwbt. Every
-- policy below is PERMISSIVE, TO {authenticated}, with the bare predicate (bucket_id = '<bucket>'::text):
--   client-documents       "auth read|upload|update|delete client-documents"       fingerprint ab8782aec8e1830c877bb6814afc031c
--   offer-documents        "auth read|upload|update|delete offer-documents"        fingerprint 3c0c28836be62251803352356d19a0d3
--   transaction-documents  "auth read|upload|update|delete transaction-documents"  fingerprint c8085cedca2890430f615425ed835f0c
--   agent-documents        "auth read|upload|update agent-documents" (no delete)   fingerprint 8a142b01fb7fc1d9c3ede09a83f028cc
--   (SELECT, UPDATE and DELETE carry it as USING, INSERT as WITH CHECK; no UPDATE has a WITH CHECK.) All four buckets are
--   private and hold 0 objects. The whole storage.objects policy set: 39 policies, fingerprint 053b80074c5ead76b923c77888605197.
--   The rule functions are live (they came from m874, which is not in the ledger by that name); md5(pg_get_functiondef) in Step 0.
--
-- BEFORE (read only):
--   1. For each bucket b: SELECT count(*), md5(string_agg(q.policyname || q.permissive || q.cmd || q.roles::text
--             || coalesce(q.qual, '') || coalesce(q.with_check, ''), chr(10) ORDER BY q.policyname COLLATE "C"))
--        FROM pg_policies q WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
--         AND (coalesce(q.qual, '') || coalesce(q.with_check, '')) LIKE '%''' || b || '''%';
--      → client-documents 4 ab8782ae…, offer-documents 4 3c0c2883…, transaction-documents 4 c8085ced…, agent-documents 3 8a142b01…
--   2. SELECT bucket_id, verdict FROM public.storage_bucket_policy_readiness();   → these four buckets read open

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
DECLARE
  drift text;
  bad text;
BEGIN
  SELECT string_agg(e.bucket || ' (' || coalesce(m.fp, 'none') || ')', ', ' ORDER BY e.bucket) INTO drift
    FROM (VALUES
      ('client-documents',      'ab8782aec8e1830c877bb6814afc031c'),
      ('offer-documents',       '3c0c28836be62251803352356d19a0d3'),
      ('transaction-documents', 'c8085cedca2890430f615425ed835f0c'),
      ('agent-documents',       '8a142b01fb7fc1d9c3ede09a83f028cc')
    ) AS e(bucket, fp)
    LEFT JOIN LATERAL (
      SELECT md5(string_agg(q.policyname || q.permissive || q.cmd || q.roles::text || coalesce(q.qual, '') || coalesce(q.with_check, ''), chr(10) ORDER BY q.policyname COLLATE "C")) AS fp
        FROM pg_catalog.pg_policies q
       WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
         AND (coalesce(q.qual, '') || coalesce(q.with_check, '')) LIKE '%''' || e.bucket || '''%'
    ) m ON true
   WHERE m.fp IS DISTINCT FROM e.fp
      OR NOT EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = e.bucket AND NOT b.public);
  IF drift IS NOT NULL THEN
    RAISE EXCEPTION 'm1571 refused: these buckets are missing, public, or do not carry the bucket-wide policies measured 2026-12-16: %', drift;
  END IF;
  SELECT string_agg(e.sig, ', ' ORDER BY e.sig) INTO bad
    FROM (VALUES
      ('public.document_bucket_path_access(text,text,text)',                                       '3f66792cc48465e9e33237a6feef4188', true),
      ('public.document_bucket_path_readable(text,text)',                                          'c2807b96bde81d87a0bc38dd0d200c83', true),
      ('public.document_bucket_path_writable(text,text)',                                          '82626ce0757bfe646799de838c4bbe26', true),
      ('public.document_bucket_object_deletable(text,text,text,timestamp with time zone)',         'cb5a108c78cc7b3ce9209e4e94820bd9', true),
      ('public.document_staff_on_transaction(uuid)',                                               'af5648001827334bc5347f6ce0535ba5', true),
      ('public.document_staff_on_contact(uuid)',                                                   '68157de52b78766248008bec32c133ad', true),
      ('public.document_contact_self(uuid)',                                                       '9fe5668fb51d6895523525e3924185bc', true),
      ('public.document_contact_party_on_transaction(uuid)',                                       '3a6fd41273d20fc5f58b3f2c7e7f03a6', true),
      ('public.document_external_party_on_transaction(uuid,text)',                                 '35716b31d8f79fd83015e2849fe285ce', true),
      ('public.document_transaction_file_held(uuid)',                                              '9bb12ab5903a969071562947ab974b52', true),
      ('public.document_account_active()',                                                         '7cfd5876fe6ed61c4dcbcd1a940556de', true),
      ('public.document_path_uuid(text)',                                                          '89143e083e11bd909ca7ee5809482e01', false),
      ('public.brokerage_forms_seat_active()',                                                     '3b320b0b3b221b973bae393bc60f51c1', true),
      ('public.is_current_user_vendor(uuid)',                                                      '5830c22fa3308b284b6e310dcca8c7c1', true),
      ('public.can_read_brokerage_books()',                                                        'dd5639b4c27e194a9c9b92797f5051b5', true),
      ('public.is_brokerage_admin()',                                                              '521166fc1c8c277019e726928cb2a6c2', true),
      ('public.is_tc_role()',                                                                      '1215354da653dcf4c891ef1e6867b581', true),
      ('public.current_user_type()',                                                               'cd8d4fdf2d3e76629281aa61a6f4ac24', true),
      ('public.current_user_agent_id()',                                                           '65b6e0938aa39aee9130d42fb1e9c65b', true),
      ('public.current_user_brokerage_id()',                                                       'ca32e0e6ba3688065ebcfe698c69c4ac', true),
      ('public.current_user_led_team_id()',                                                        '23ce59b6dae35e3d413c1b95b1932523', true),
      ('public.agent_team_id(uuid)',                                                               '4fe5fb0082e7f57a9989dfa9ba50c18b', true),
      ('public.storage_bucket_policy_readiness()',                                                 '986f049ae142fa2d2ff4ce48d36784fc', true)
    ) AS e(sig, md5, definer)
   WHERE to_regprocedure(e.sig) IS NULL
      OR md5(pg_get_functiondef(to_regprocedure(e.sig))) IS DISTINCT FROM e.md5
      OR (SELECT p.prosecdef FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure(e.sig)) IS DISTINCT FROM e.definer;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'm1571 refused: a rule function is missing, has changed security, or is not the text this packet was proven against: %', bad;
  END IF;
END $$;

BEGIN;

DROP POLICY "auth read client-documents"   ON storage.objects;
DROP POLICY "auth upload client-documents" ON storage.objects;
DROP POLICY "auth update client-documents" ON storage.objects;
DROP POLICY "auth delete client-documents" ON storage.objects;

DROP POLICY "auth read offer-documents"   ON storage.objects;
DROP POLICY "auth upload offer-documents" ON storage.objects;
DROP POLICY "auth update offer-documents" ON storage.objects;
DROP POLICY "auth delete offer-documents" ON storage.objects;

DROP POLICY "auth read transaction-documents"   ON storage.objects;
DROP POLICY "auth upload transaction-documents" ON storage.objects;
DROP POLICY "auth update transaction-documents" ON storage.objects;
DROP POLICY "auth delete transaction-documents" ON storage.objects;

DROP POLICY "auth read agent-documents"   ON storage.objects;
DROP POLICY "auth upload agent-documents" ON storage.objects;
DROP POLICY "auth update agent-documents" ON storage.objects;

CREATE POLICY "client-documents owner read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'client-documents' AND public.document_bucket_path_readable('client-documents', name));

CREATE POLICY "client-documents owner upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'client-documents' AND public.document_bucket_path_writable('client-documents', name));

CREATE POLICY "transaction-documents owner read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'transaction-documents' AND public.document_bucket_path_readable('transaction-documents', name));

CREATE POLICY "transaction-documents owner upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'transaction-documents' AND public.document_bucket_path_writable('transaction-documents', name));

CREATE POLICY "transaction-documents owner delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'transaction-documents' AND public.document_bucket_object_deletable('transaction-documents', name, owner_id, created_at));

CREATE POLICY "agent-documents owner read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'agent-documents' AND public.document_bucket_path_readable('agent-documents', name));

CREATE POLICY "agent-documents owner upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'agent-documents' AND public.document_bucket_path_writable('agent-documents', name));

-- POSTCONDITION (inside the transaction: if it raises, nothing above persists).
DO $$
DECLARE
  got text;
  wide bigint;
  verdicts text;
BEGIN
  SELECT string_agg(q.policyname::text || ':' || q.cmd || ':' || q.roles::text, ', ' ORDER BY q.policyname COLLATE "C") INTO got
    FROM pg_catalog.pg_policies q
   WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
     AND (coalesce(q.qual, '') || coalesce(q.with_check, '')) ~ '''(client|offer|transaction|agent)-documents''';
  IF got IS DISTINCT FROM 'agent-documents owner read:SELECT:{authenticated}, agent-documents owner upload:INSERT:{authenticated}, '
                          'client-documents owner read:SELECT:{authenticated}, client-documents owner upload:INSERT:{authenticated}, '
                          'transaction-documents owner delete:DELETE:{authenticated}, transaction-documents owner read:SELECT:{authenticated}, '
                          'transaction-documents owner upload:INSERT:{authenticated}' THEN
    RAISE EXCEPTION 'm1571 postcondition: the document-bucket policies are %, not the seven owner policies.', got;
  END IF;
  SELECT count(*) INTO wide
    FROM pg_catalog.pg_policies q, (VALUES ('client-documents'), ('offer-documents'), ('transaction-documents'), ('agent-documents')) AS b(id)
   WHERE q.schemaname = 'storage' AND q.tablename = 'objects'
     AND (coalesce(q.qual, q.with_check, '') ~ ('^\(bucket_id = ''' || b.id || '''::text\)$') OR coalesce(q.with_check, '') ~ ('^\(bucket_id = ''' || b.id || '''::text\)$'));
  IF wide <> 0 THEN
    RAISE EXCEPTION 'm1571 postcondition: % bucket-wide document-bucket policies remain.', wide;
  END IF;
  SELECT string_agg(r.bucket_id || '=' || r.verdict, ', ' ORDER BY r.bucket_id) INTO verdicts
    FROM public.storage_bucket_policy_readiness() r
   WHERE r.bucket_id IN ('client-documents', 'offer-documents', 'transaction-documents', 'agent-documents');
  IF verdicts IS DISTINCT FROM 'agent-documents=owner_scoped, client-documents=owner_scoped, offer-documents=service_only, transaction-documents=owner_scoped' THEN
    RAISE EXCEPTION 'm1571 postcondition: storage_bucket_policy_readiness reads %.', verdicts;
  END IF;
END $$;

COMMIT;

-- AFTER (read back; every probe inside BEGIN … ROLLBACK, so nothing persists):
--   Positive:
--     a. BEFORE query 1 → client-documents 2 (owner read, owner upload), transaction-documents 3 (owner delete, read, upload),
--        agent-documents 2 (owner read, owner upload), offer-documents 0; BEFORE query 2 → owner_scoped, owner_scoped,
--        owner_scoped, service_only.
--     b. As the deal's agent and as a brokerage admin of either tenant (SET LOCAL ROLE authenticated; request.jwt.claims
--        {"sub": <seat>}): INSERT … RETURNING of transactions/<own deal>/documents/<file> into transaction-documents → 1 row;
--        of contacts/<own contact>/<file> and transactions/<own deal>/<file> into client-documents → 1; of
--        <own uid>/license/<file> and <own uid>/eo-insurance/<file> into agent-documents → 1; SELECT and prefix list of an own
--        object → 1; the deal's agent deletes its deal's transaction-documents object → 1; a brokerage admin reads an agent's
--        license of its own tenant → 1.
--   Negative:
--     c. The same seats write into the other tenant's deal, contact or seat folder → 42501 (row-level security), and read,
--        list or delete the other tenant's objects → 0 rows while they exist. An agent who is not on the deal writes into it
--        → 42501; an agent reads another agent's license → 0.
--     d. offer-documents: every signed-in seat, of either tenant, writes → 42501 and reads its own tenant's offer file → 0.
--     e. The N28 rows: seat A writes <tenant B id>/n28-probe/<file> and <seat B id>/n28-probe/<file>, and seat B the mirror,
--        into each of the four buckets → 42501 for all sixteen; ST-WIDE-* counts 0 bucket-wide policies on each.
--     f. anon writes → 42501 and reads → 0 rows on all four.
--   Then the integrator: no cache regeneration (no table, column or CHECK changes); OWNER-SQL §J's "exactly 11 owner
--   policies" counts these 7 with m1570's 4.
--
-- ROLLBACK (exact; it restores the fifteen bucket-wide policies and with them the exposure, so it is for a broken document flow only):
--   BEGIN;
--   DROP POLICY "client-documents owner read"        ON storage.objects;
--   DROP POLICY "client-documents owner upload"      ON storage.objects;
--   DROP POLICY "transaction-documents owner read"   ON storage.objects;
--   DROP POLICY "transaction-documents owner upload" ON storage.objects;
--   DROP POLICY "transaction-documents owner delete" ON storage.objects;
--   DROP POLICY "agent-documents owner read"         ON storage.objects;
--   DROP POLICY "agent-documents owner upload"       ON storage.objects;
--   CREATE POLICY "auth read client-documents"        ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'client-documents');
--   CREATE POLICY "auth upload client-documents"      ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'client-documents');
--   CREATE POLICY "auth update client-documents"      ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'client-documents');
--   CREATE POLICY "auth delete client-documents"      ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'client-documents');
--   CREATE POLICY "auth read offer-documents"         ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'offer-documents');
--   CREATE POLICY "auth upload offer-documents"       ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'offer-documents');
--   CREATE POLICY "auth update offer-documents"       ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'offer-documents');
--   CREATE POLICY "auth delete offer-documents"       ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'offer-documents');
--   CREATE POLICY "auth read transaction-documents"   ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'transaction-documents');
--   CREATE POLICY "auth upload transaction-documents" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'transaction-documents');
--   CREATE POLICY "auth update transaction-documents" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'transaction-documents');
--   CREATE POLICY "auth delete transaction-documents" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'transaction-documents');
--   CREATE POLICY "auth read agent-documents"         ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'agent-documents');
--   CREATE POLICY "auth upload agent-documents"       ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'agent-documents');
--   CREATE POLICY "auth update agent-documents"       ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'agent-documents');
--   COMMIT;
--   (After it, BEFORE query 1 reads the four fingerprints above again; the rolled-back proof measured exactly that.)
--
-- CLOSES (N28, the storage class): ST-WIDE-client-documents, ST-WIDE-offer-documents, ST-WIDE-transaction-documents,
-- ST-WIDE-agent-documents, and ST-W-<bucket>-tenant-AB, -tenant-BA, -seat-AB, -seat-BA for each of the four — 20 of the 45
-- open storage rows.
--
-- BLIND SPOTS (published): a signed UPLOAD url (app/api/storage/signed-upload) is minted by the service client and its upload
-- is not judged by these policies. No UPDATE policy exists on the four buckets, so a session upsert or move is refused; the
-- census found none (document-autofile's move runs on the service client from its cron). The rule functions are asserted by
-- md5 in Step 0, not re-proven beyond the probes listed above. The rolled-back proof exercises the deal-team, the contact's
-- agent, the brokerage-admin license read and the own-license arms; the contact-self, title/lender/vendor party, avatar and
-- vendor W-9 arms are not exercised by a positive probe there. test:transfer-classification holds their door-to-arm census.
