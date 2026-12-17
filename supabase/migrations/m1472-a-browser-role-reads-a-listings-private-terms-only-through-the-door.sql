-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after test:wave159-b §H read PART B is READY and test:wave159-qr §A read 0 SESSION readers on the integration head — ledger 20261216144833 m1472_a_browser_role_reads_a_listings_private_terms_only_through_the_door; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 08-m1472-m1369-applied.md). — Wave 159
--
-- m1472 — A BROWSER ROLE READS A LISTING'S PRIVATE TERMS ONLY THROUGH THE DOOR (lane 159W finding R2E-04, P1; formerly m1388
-- Part B, moved into its own file by lane QS on 2026-12-15 on the integrator's decision, so m1388 can be applied and stamped while
-- this column revoke still waits for its code precondition).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1472". No lane and no integrator applies it. ONE TRANSACTION.
-- APPLY ORDER: after m1388 (step 0 below refuses without m1388's read door, public.listing_private_terms(uuid[])), and NOT before
-- the CODE PRECONDITION census below reads 0 BREAKS — scripts/wave159-b-guard.ts section H prints "PART B is READY" for this file
-- only then. Lane QR is moving the breaking sites; this packet waits for that guard to read 0.
--
-- THE OWNER RULINGS: as m1388 (OC-5, CLAUDE.md §5 commission visibility, OC-2, OC-4), quoted in that file's header. This packet
-- adds no rule of its own: it takes the three private terms away from the browser roles so that m1388's reach rule, behind its
-- read door, is the only way an end-user session reads them.
--
-- WHAT IS OPEN TODAY (LIVE READS, lane 159W, project hrvaqgvukzxfskkcrwbt; m1388's header carries the full LR-W list):
--   LR-W2  2026-12-08T01:05:46Z  public.listings has 73 columns; commission_rate, seller_walkaway_price and showing_instructions are
--          the three private terms (marketing_budget, appointment_notes and metadata are NOT restricted — nobody has ruled on them).
--   LR-W3  2026-12-08T01:05:57Z  anon and authenticated hold SELECT (and every other privilege) on public.listings at TABLE level;
--          no column-level grant exists.
--   LR-W5  2026-12-08T01:09:49Z  no policy, public function body, view or materialized view names the three columns, so revoking
--          SELECT on them breaks no database object — only client reads (the census below).
--   LR-W11 2026-12-08T01:09:50Z  has_column_privilege SELECT on the three columns: authenticated t, anon t, service_role t.
--
-- THE MECHANISM. Row security chooses rows, never columns; a column privilege is per role, never per row. A column REVOKE does
-- nothing while the table-level grant stands (the same trap as m1369), so the table grant goes and every OTHER column is granted
-- back by name, the list derived from the catalog at run time, never typed. service_role keeps its grant: every service-client
-- reader is unaffected.
--
-- THE ONE LIST. `restricted` below is the only copy. scripts/wave159-b-guard.ts section H parses it, checks each name against
-- scripts/schema-snapshot.ts, checks that the read door this packet's step 0 refuses without (m1388's listing_private_terms)
-- returns exactly those columns, and re-derives the census in this packet's section of the packets document every run.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT to_regprocedure('public.listing_private_terms(uuid[])') IS NOT NULL;                                         -- t (m1388 applied)
--   SELECT has_column_privilege('authenticated','public.listings','commission_rate','SELECT'),
--          has_column_privilege('anon','public.listings','seller_walkaway_price','SELECT'),
--          has_column_privilege('authenticated','public.listings','showing_instructions','SELECT');                      -- t, t, t
--   SELECT count(*) FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name = 'listings'
--      AND grantee = 'authenticated' AND privilege_type = 'SELECT';                                                      -- 73 (table grant)
--   SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.listings'::regclass AND a.attnum > 0 AND NOT a.attisdropped;   -- 73
--
-- AFTER (the owner runs these):
--   SELECT has_column_privilege('authenticated','public.listings','commission_rate','SELECT'),
--          has_column_privilege('anon','public.listings','seller_walkaway_price','SELECT'),
--          has_column_privilege('authenticated','public.listings','showing_instructions','SELECT'),
--          has_column_privilege('authenticated','public.listings','list_price','SELECT'),
--          has_column_privilege('service_role','public.listings','commission_rate','SELECT');                            -- f, f, f, t, t
--   SELECT count(*) FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name = 'listings'
--      AND grantee = 'authenticated' AND privilege_type = 'SELECT';                                                      -- 70
--   NEGATIVE, as a test agent (SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims = '{"sub":"<test agent user>","role":"authenticated"}'; BEGIN … ROLLBACK):
--     SELECT commission_rate FROM public.listings;                                                                      -- ERROR 42501 permission denied for table listings
--   NEGATIVE, as the same agent: SELECT * FROM public.listings;                                                         -- ERROR 42501 (the code precondition exists for this)
--   POSITIVE, as the same agent: SELECT id, list_price, address FROM public.listings;                                   -- every listing of the tenant (public facts)
--   POSITIVE, as the same agent: SELECT commission_rate FROM public.listing_private_terms(ARRAY['<own listing>']::uuid[]);   -- 1 row
--   POSITIVE, as service_role: SELECT commission_rate FROM public.listings LIMIT 1;                                     -- 1 row
--
-- ROLLBACK (exact; restores the LR-W3 / LR-W11 state). Run it BEFORE m1388's rollback, which drops the door.
--   BEGIN;
--   DO $$ DECLARE c text; BEGIN
--     SELECT string_agg(quote_ident(a.attname), ', ') INTO c FROM pg_attribute a WHERE a.attrelid = 'public.listings'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
--     EXECUTE format('REVOKE SELECT (%s) ON public.listings FROM anon, authenticated', c);
--   END $$;
--   GRANT SELECT ON public.listings TO anon, authenticated;
--   COMMIT;
--
-- CODE PRECONDITION. Census of every session-client (createClient / cookie / browser client) reader of the restricted columns, in
-- app/ lib/ components/ hooks/ supabase/functions/, comment-stripped through scripts/strip-comments.ts (scripts/packet-register.ts
-- restrictedReadsIn; the same chain scanner and client classes as the write-side census of m1373/m1374). A table SELECT with `*` is
-- expanded by the database to every column, so it is refused whole once ONE column is revoked; an embed `listings(*)` inside another
-- table's select is refused the same way. The table, with each file's site count and verdict, is in this packet's section of the
-- packets document; the guard re-derives it every run and fails when a file or a count differs. At the split (2026-12-15) it read
-- 54 sites in 29 files that BREAK and must move first: read the three terms through public.listing_private_terms() (an RPC, one
-- call per set of listing ids) or on the service client behind the existing reach rule (lib/auth/agent-work-oversight.ts
-- assertOverseesAgentWork / assertAssignedWork, tenant from the SESSION), and name public columns instead of `*`.
--
-- RISK:
--   - A column granted by name does not follow a column added later. A NEW public.listings column is unreadable by the session
--     roles until `GRANT SELECT (<column>) ON public.listings TO anon, authenticated;` runs (the same trap m1369 has on its nine
--     tables). anon keeps today's reach on the 70 public columns (no policy admits anon to a row today); dropping anon from the
--     grant is a stronger choice the owner may make.
--   - showing_instructions is on the list because the owner question named it. If the owner rules that a colleague's agent must
--     read it to book a showing, remove it from `restricted` below AND from m1388's door return list before running this packet
--     (section H fails while the two lists differ).

BEGIN;

DO $$
DECLARE
  restricted constant text[] := ARRAY['commission_rate', 'seller_walkaway_price', 'showing_instructions'];
  keep text;
BEGIN
  -- STEP 0 — preconditions (refuses the whole packet, changing nothing).
  IF to_regprocedure('public.listing_private_terms(uuid[])') IS NULL THEN
    RAISE EXCEPTION 'm1472 refused: the read door public.listing_private_terms does not exist. Apply m1388 first.';
  END IF;
  IF (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.listings'::regclass AND a.attnum > 0 AND NOT a.attisdropped
         AND a.attname = ANY (restricted)) <> cardinality(restricted) THEN
    RAISE EXCEPTION 'm1472 refused: a restricted name is not a column of public.listings.';
  END IF;
  SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO keep
    FROM pg_attribute a
   WHERE a.attrelid = 'public.listings'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname <> ALL (restricted);
  -- A column REVOKE does nothing while the table-level grant stands, so the table grant goes and every OTHER column comes back by name.
  REVOKE SELECT ON public.listings FROM anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.listings TO anon, authenticated', keep);
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
