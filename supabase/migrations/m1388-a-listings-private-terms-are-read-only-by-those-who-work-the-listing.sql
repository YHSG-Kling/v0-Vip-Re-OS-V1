-- OWNER SQL PACKET — NOT APPLIED — Wave 159
--
-- m1388 — A LISTING'S PRIVATE TERMS ARE READ ONLY BY THE PEOPLE WHO WORK THE LISTING (lane 159W, finding R2E-04, P1).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1388". No lane and no integrator applies it. TWO PARTS, EACH ITS OWN
-- TRANSACTION. PART A (the reach rule, the read door and the two row policies) can run on its own and changes no column grant, so
-- it breaks no reader. PART B (the column revoke that actually hides the private terms) must NOT run until the CODE PRECONDITION
-- table in the packets document has no BREAKS row left: 55 client sites would be refused whole today (see CODE
-- PRECONDITION below). APPLY ORDER: m1349, then m1375 (Part A's step 0 refuses without it), then m1386 (Part A's step 0 refuses
-- without it: this packet replaces ONE of m1386's policies), and m1415 (Part A's step 0 refuses without
-- transaction_assignments.ended_at), then this packet.
--
-- THE OWNER RULINGS THAT DECIDE THE RULE (quoted):
--   OC-5 (owner, verbatim): "transaction coordinators and human isas have access to the contacts, listings and deals they are
--   assigned to."
--   CLAUDE.md §5: "Commission amounts ARE shown to the agent (their own) and the team lead (their teams') — owner change, wave 153
--   (2026-11-14); never another agent's private payout, never the business's net to every agent." "Leads belong to the
--   BROKERAGE. Agents never claim leads and see CONTACTS only." Contacts, lenders and vendors see no financials but their own.
--   OC-2 (owner, 2026-12-03, verbatim): "owners should be tenant wide and brokers should be per location".
--   OC-4: a compliance officer reviews tenant-wide and may write to fix.  Platform staff see everything.
--
-- WHAT IS OPEN TODAY (LIVE READS, catalog and counts only, project hrvaqgvukzxfskkcrwbt; lane 159W):
--   LR-W1  2026-12-08T01:05:44Z  pg_policies on public.listings: 15 policies. agent_read_own_listings (SELECT) is
--          `user_type = 'agent' AND brokerage_id = <the caller's tenant>` — despite its name, EVERY agent of the tenant reads EVERY
--          listing row. tc_read_brokerage_listings is `is_tc_role() AND has_brokerage_access(brokerage_id)` — a TC reads the whole
--          tenant, where OC-5 says only the listings it is assigned. broker_read_brokerage_listings: broker and broker_owner, whole
--          tenant, no office. compliance_read_brokerage_listings: tenant-wide (OC-4, consistent). team_leader_read_team_listings:
--          the led team only (correct). agent_update_own_listings / agent_delete_own_listings: truly own.
--   LR-W2  2026-12-08T01:05:46Z  public.listings has 73 columns. Among them commission_rate, seller_walkaway_price and
--          showing_instructions (the three private terms; marketing_budget, appointment_notes and metadata are NOT restricted here
--          — nobody has ruled on them, and this packet does not guess).
--   LR-W3  2026-12-08T01:05:57Z  table grants: anon and authenticated hold ALL of SELECT, INSERT, UPDATE, DELETE, TRUNCATE,
--          REFERENCES, TRIGGER on public.listings at TABLE level (no column-level grant exists).
--   LR-W4  2026-12-08T01:06:01Z  3 rows in public.listings; 73 columns selectable by authenticated; 1 trigger; row security ON, not
--          forced.
--   LR-W5  2026-12-08T01:09:49Z (±; the query returned no rows)  NO policy qual or with_check on any public table, NO public function
--          body and NO public view or materialized view names commission_rate, seller_walkaway_price or showing_instructions. So
--          revoking SELECT on them breaks no database object — only client reads (the census below).
--   LR-W6  2026-12-08T01:06:05Z  is_tc_role(), has_brokerage_access(), is_compliance_officer_role(), is_platform_admin() (platform_role
--          = 'superadmin'), current_user_led_team_id(), agent_team_id() are SECURITY DEFINER, pinned search_path where shown.
--   LR-W7  2026-12-08T01:09:33Z  how a coordinator is ASSIGNED: public.transaction_coordinators(id, user_id, brokerage_id, is_active);
--          public.transactions(listing_id, coordinator_id, brokerage_id); public.transaction_assignments(transaction_id,
--          coordinator_id, brokerage_id). This is exactly what lib/auth/agent-work-oversight.ts resolveAssignedWork reads (lane
--          159A3's OC-5 work). listings itself carries NO assignment column and there is no co-agent table (0 of the five candidate
--          table names exist), so "the listing's own agent(s)" is listings.agent_id.
--   LR-W8  2026-12-08T01:09:35Z  broker_office_reaches_contact: 0 functions (m1375 is NOT applied). transaction_coordinators 0 rows,
--          transaction_assignments 0 rows, 2 transactions name a listing.
--   LR-W9  2026-12-08T01:09:36Z  seats by user_type: admin 3, agent 6, broker 1, compliance_officer 1, contact 4, system 2, tc 1,
--          team_lead 1, vendor 4. The one tc seat has no transaction_coordinators row, so under this packet it reads no listing.
--   LR-W10 2026-12-08T01:09:48Z  fingerprints of the 15 listings policies (md5(policyname || cmd || qual || with_check)); the one
--          this packet changes: tc_read_brokerage_listings 658e31ae2a93d58207314f1f203fc6a1.
--   LR-W11 2026-12-08T01:09:50Z  has_column_privilege SELECT on the three columns: authenticated t, anon t, service_role t.
--   LR-W12 2026-12-08T01:12:08Z / 01:12:11Z  public.listing_agreements: 0 rows; carries listing_id, agent_user_id, seller_contact_id
--          and the commission terms (listing_commission_rate, buyer_commission_rate, total_commission_rate, commission_flat_amount,
--          adjustment_*). m1386 (NOT APPLIED) lets every STAFF seat — an agent included — read every agreement of the tenant; this
--          packet narrows that one policy to the same reach as the listing's terms.
--
-- RELATION TO m1386. m1386 restricts the CONTACT and VENDOR seats on listing_agreements and the showing tables, by ALTER POLICY with
-- is_tenant_staff_seat(). It does not touch public.listings, and a staff seat (every agent) still reads every agreement. This packet
-- EXTENDS it in the same style (an ALTER POLICY with a SECURITY DEFINER helper, pinned search_path, as m1375 does) and supersedes
-- exactly one of its eighteen policies, listing_agreements_tenant_select. m1386 is not edited: it stays a correct first step, and
-- this packet runs after it. One reach rule, one place: listing_private_terms_reachable() below. The office arm is m1375's
-- broker_office_reaches_contact(), not a second office resolver.
--
-- THE RULE (who may read a listing's private terms; everyone else in the tenant still reads the listing's public facts):
--   (1) the listing's own agent (listings.agent_id is one of the caller's agents rows);
--   (2) the team lead (teams.team_lead_id = the caller, the listing's team or its agent's team);
--   (3) a broker / broker_owner by office — m1375's rule: tenant-wide on a recorded tenant leadership grant or in a tenant with fewer
--       than two active offices; otherwise the offices and teams a recorded grant names (OC-2);
--   (4) a compliance officer, tenant-wide (OC-4 review);
--   (5) a coordinator (tc / transaction_coordinator / coordinator) ONLY on a listing it is assigned to (OC-5): an active
--       transaction_coordinators row of the caller, on a transaction of the listing, by transactions.coordinator_id or a
--       transaction_assignments row that has not ENDED (ended_at IS NULL — m1415; lane QS correction 2026-12-15, owner R6 ruling:
--       a reassigned coordinator keeps no reach through its ended row). A human ISA has NO listing assignment anywhere in the repo (resolveAssignedWork returns
--       listingIds [] for the ISA seat) and so reads no listing's terms here — fail closed;
--   (6) platform staff (is_platform_admin(), platform_role = 'superadmin' — the existing predicate of platform_admin_read_listings).
-- A contact seat and a vendor seat match none of these. The seat and the tenant come from the SESSION (auth.uid()), never from an
-- argument. A missing fact is no reach.
--
-- THE MECHANISM (why two parts). Row security chooses ROWS, never COLUMNS, and a column privilege is per ROLE, never per row. The
-- rule above is per row. So the private columns are taken away from the end-user roles (Part B, the same shape as m1369: a REVOKE
-- of the table-level SELECT cannot be narrowed by a column REVOKE, so the table grant goes and every other column is granted back)
-- and a reach-gated read door gives them back where the rule allows: public.listing_private_terms(uuid[]), SECURITY DEFINER, which
-- returns a row only for a listing the caller may read the terms of. service_role keeps its grant: every service-client reader is
-- unaffected. There is no end-user test to write (no trigger): the gate is a role grant plus a reach function reading auth.uid().
--
-- THE ONE LIST. `restricted` in Part B is the only copy; scripts/wave159-b-guard.ts section H parses it, checks each name against
-- scripts/schema-snapshot.ts, checks the read door returns exactly those columns, and runs the census below against the code.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'listings' AND policyname = 'tc_read_brokerage_listings';
--       -- 658e31ae2a93d58207314f1f203fc6a1
--   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
--      AND p.proname IN ('listing_private_terms','listing_private_terms_reachable','tc_assigned_to_listing');            -- 0
--   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
--      AND p.proname = 'broker_office_reaches_contact';                                                                  -- 1 (m1375 applied)
--   SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'listing_agreements'
--      AND policyname = 'listing_agreements_tenant_select' AND qual LIKE '%is_tenant_staff_seat%';                      -- 1 (m1386 applied)
--   SELECT has_column_privilege('authenticated','public.listings','commission_rate','SELECT'),
--          has_column_privilege('anon','public.listings','seller_walkaway_price','SELECT'),
--          has_column_privilege('authenticated','public.listings','showing_instructions','SELECT');                      -- t, t, t
--   SELECT count(*) FROM public.listing_agreements;                                                                      -- 0
--   SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments'
--      AND column_name = 'ended_at';                                                                                    -- 1 (m1415 applied)
--
-- AFTER Part A (the owner runs these):
--   SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'listings' ORDER BY 1;     -- 14 fingerprints equal LR-W10; tc_read_brokerage_listings differs
--   SELECT p.proname, p.prosecdef FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
--      AND p.proname IN ('listing_private_terms','listing_private_terms_reachable','tc_assigned_to_listing') ORDER BY 1;   -- 3 rows, all t
--   SELECT has_function_privilege('anon','public.listing_private_terms(uuid[])','EXECUTE'),
--          has_function_privilege('authenticated','public.listing_private_terms(uuid[])','EXECUTE');                    -- f, t
--   POSITIVE, as a test agent (SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims = '{"sub":"<test agent user>","role":"authenticated"}'; BEGIN … ROLLBACK):
--     SELECT count(*) FROM public.listing_private_terms(ARRAY['<that agent's own listing>']::uuid[]);                   -- 1
--   NEGATIVE, as the same agent: SELECT count(*) FROM public.listing_private_terms(ARRAY['<a colleague's listing, same tenant>']::uuid[]);   -- 0
--   NEGATIVE, as a test tc seat with no assignment: SELECT count(*) FROM public.listings;                                -- 0 (OC-5)
--   POSITIVE, as that tc after a service write assigns it a transaction on one test listing: SELECT count(*) FROM public.listings;   -- 1
--   NEGATIVE, as that tc after a service write ENDS that assignment (ended_at = now()): SELECT count(*) FROM public.listings;     -- 0
--   NEGATIVE, as a contact seat and as a vendor seat: SELECT count(*) FROM public.listing_private_terms(ARRAY['<any listing>']::uuid[]);   -- 0
--   NEGATIVE, as a second test agent: SELECT count(*) FROM public.listing_agreements WHERE listing_id = '<the first agent's listing>';   -- 0
-- AFTER Part B:
--   SELECT has_column_privilege('authenticated','public.listings','commission_rate','SELECT'),
--          has_column_privilege('anon','public.listings','seller_walkaway_price','SELECT'),
--          has_column_privilege('authenticated','public.listings','showing_instructions','SELECT'),
--          has_column_privilege('authenticated','public.listings','list_price','SELECT'),
--          has_column_privilege('service_role','public.listings','commission_rate','SELECT');                            -- f, f, f, t, t
--   SELECT count(*) FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name = 'listings'
--      AND grantee = 'authenticated' AND privilege_type = 'SELECT';                                                      -- 70
--   NEGATIVE, as a test agent: SELECT commission_rate FROM public.listings;                                             -- ERROR 42501 permission denied for table listings
--   NEGATIVE, as the same agent: SELECT * FROM public.listings;                                                         -- ERROR 42501 (the code precondition exists for this)
--   POSITIVE, as the same agent: SELECT id, list_price, address FROM public.listings;                                   -- every listing of the tenant (public facts)
--   POSITIVE, as the same agent: SELECT commission_rate FROM public.listing_private_terms(ARRAY['<own listing>']::uuid[]);   -- 1 row
--   POSITIVE, as service_role: SELECT commission_rate FROM public.listings LIMIT 1;                                     -- 1 row
-- ROLLBACK (exact; restores the LR-W1 / LR-W3 / LR-W10 state):
--   -- Part B:
--   BEGIN;
--   DO $$ DECLARE c text; BEGIN
--     SELECT string_agg(quote_ident(a.attname), ', ') INTO c FROM pg_attribute a WHERE a.attrelid = 'public.listings'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
--     EXECUTE format('REVOKE SELECT (%s) ON public.listings FROM anon, authenticated', c);
--   END $$;
--   GRANT SELECT ON public.listings TO anon, authenticated;
--   COMMIT;
--   -- Part A:
--   BEGIN;
--   ALTER POLICY tc_read_brokerage_listings ON public.listings USING ((is_tc_role() AND has_brokerage_access(brokerage_id)));
--   -- listing_agreements_tenant_select back to m1386's text:
--   ALTER POLICY listing_agreements_tenant_select ON public.listing_agreements
--     USING (brokerage_id = current_user_brokerage_id() AND (is_tenant_staff_seat() OR seller_contact_id IN (SELECT c.id FROM public.contacts c WHERE c.contact_user_id = auth.uid())));
--   DROP FUNCTION IF EXISTS public.listing_private_terms(uuid[]);
--   DROP FUNCTION IF EXISTS public.listing_private_terms_reachable(uuid);
--   DROP FUNCTION IF EXISTS public.tc_assigned_to_listing(uuid, uuid);
--   COMMIT;
--
-- CODE PRECONDITION (Part B only; Part A breaks nothing). Census of every session-client (createClient / cookie / browser client)
-- reader of the restricted columns, in app/ lib/ components/ hooks/ supabase/functions/, comment-stripped through
-- scripts/strip-comments.ts (scripts/packet-register.ts restrictedReadsIn; the same chain scanner and client classes as the
-- write-side census of m1373/m1374). A table SELECT with `*` is expanded by the database to every column, so it is refused whole
-- once ONE column is revoked; an embed `listings(*)` inside another table's select is refused the same way. 5,460 files, 78 chains
-- asking for a restricted column or `*` of listings: 15 on the SERVICE client (unaffected); 50 on a SESSION client; 13 whose
-- client the scanner cannot read (resolved by hand below). 37 files are named in the table in the packets document, each with its
-- site count and verdict; the guard re-derives the census every run and fails when a file or a count differs from that table.
-- 30 of the 37 files, 55 sites after hand resolution (the 50 session-client sites plus 5 unresolved ones reached on a session client), BREAK
-- and must move first: read the three terms through public.listing_private_terms() (an RPC, one call per set of listing ids) or
-- on the service client behind the existing reach rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork / assertAssignedWork,
-- tenant from the SESSION), and name public columns instead of `*`. NOT fixed in this lane: moving them blind, with no type-check
-- allowed, would be the larger risk. Sites that keep working: the 15 service-client chains, and the unresolved ones whose every
-- caller passes the service client (listed with their proof in the document).
--
-- RISK (both parts):
--   - Part A: the one tc seat reads no listing until a transaction_coordinators row is assigned a transaction (OC-5, intended).
--     The code already gates coordinators by assignment (lane 159A3), so no page opens a tenant-wide TC listing list. Every agent
--     still reads every listing's PUBLIC facts (showings, co-op, the agent-side lists need that; a rule on rows is a product
--     ruling, not made here). listing_agreements: 0 rows.
--   - Part B: a column granted by name does not follow a column added later. A NEW public.listings column is unreadable by the
--     session roles until `GRANT SELECT (<column>) ON public.listings TO anon, authenticated;` runs (the same trap m1369 has on its
--     nine tables) — the packet's guard section lists the live column count so a new column shows. anon keeps today's reach on the
--     70 public columns (no policy admits anon to a row today); dropping anon from the grant is a stronger choice the owner may make.
--   - Part B: showing_instructions is on the list because the owner question named it. If the owner rules that a colleague's agent
--     must read it to book a showing, remove it from `restricted` below and from the door's return list before running Part B.

-- ═════════════════════════════════════════════════════ PART A ═════════════════════════════════════════════════════
-- STEP 0 — preconditions (refuses the whole of Part A, changing nothing).
DO $$
BEGIN
  IF to_regprocedure('public.broker_office_reaches_contact(uuid, uuid, uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'm1388 refused: public.broker_office_reaches_contact does not exist. Apply m1375 (and m1349) first.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'listing_agreements'
                  AND policyname = 'listing_agreements_tenant_select' AND qual LIKE '%is_tenant_staff_seat%') THEN
    RAISE EXCEPTION 'm1388 refused: listing_agreements_tenant_select is not m1386''s text. Apply m1386 first (this packet replaces that one policy).';
  END IF;
  IF (SELECT md5(policyname || cmd || coalesce(qual, '') || coalesce(with_check, '')) FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'listings' AND policyname = 'tc_read_brokerage_listings')
     IS DISTINCT FROM '658e31ae2a93d58207314f1f203fc6a1' THEN
    RAISE EXCEPTION 'm1388 refused: tc_read_brokerage_listings differs from the 2026-12-08 live read (LR-W10). Read it back and re-draft.';
  END IF;
  -- lane QS correction 2026-12-15: an ENDED assignment admits nobody, so tc_assigned_to_listing reads ended_at (m1415).
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments'
                  AND column_name = 'ended_at') THEN
    RAISE EXCEPTION 'm1388 refused: transaction_assignments.ended_at is missing. Apply m1415 first.';
  END IF;
END $$;

BEGIN;

-- OC-5: is the caller a coordinator ASSIGNED to this listing? Exactly resolveAssignedWork's rule: an ACTIVE coordinator row of the
-- caller (is_active false assigns nothing), on a transaction of the listing, named by transactions.coordinator_id or by a
-- transaction_assignments row that has not ENDED (ended_at IS NULL, m1415 — readLiveAssignmentRows ignores an ended row the same
-- way; lane QS correction 2026-12-15); every row pinned to the listing's tenant. A human ISA is not a listing assignee.
CREATE OR REPLACE FUNCTION public.tc_assigned_to_listing(p_listing_id uuid, p_brokerage_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND p_listing_id IS NOT NULL AND p_brokerage_id IS NOT NULL
     AND public.is_tc_role()
     AND EXISTS (
       SELECT 1
         FROM public.transaction_coordinators tc
         JOIN public.transactions t ON t.brokerage_id = p_brokerage_id AND t.listing_id = p_listing_id
        WHERE tc.user_id = auth.uid() AND tc.brokerage_id = p_brokerage_id AND tc.is_active IS NOT FALSE
          AND (t.coordinator_id = tc.id
               OR EXISTS (SELECT 1 FROM public.transaction_assignments ta
                           WHERE ta.transaction_id = t.id AND ta.coordinator_id = tc.id AND ta.brokerage_id = p_brokerage_id
                             AND ta.ended_at IS NULL))
     )
$$;

-- THE ONE REACH RULE for a listing's private terms (the six arms in the header). Takes the LISTING; reads its tenant, agent, team and
-- office itself, so no caller can pass a different one.
CREATE OR REPLACE FUNCTION public.listing_private_terms_reachable(p_listing_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.listings l
     WHERE l.id = p_listing_id
       AND (
         public.is_platform_admin()
         OR (l.brokerage_id IS NOT NULL AND l.brokerage_id = public.current_user_brokerage_id() AND (
              l.agent_id IN (SELECT a.id FROM public.agents a WHERE a.user_id = auth.uid() AND a.brokerage_id = l.brokerage_id)
              OR EXISTS (SELECT 1 FROM public.teams t
                          WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL AND t.brokerage_id = l.brokerage_id
                            AND (t.id = l.team_id OR t.id = public.agent_team_id(l.agent_id)))
              OR public.broker_office_reaches_contact(l.brokerage_id, l.location_id, l.team_id, l.agent_id)
              OR public.is_compliance_officer_role()
              OR public.tc_assigned_to_listing(l.id, l.brokerage_id)
            ))
       )
  )
$$;

-- THE READ DOOR. The only way an end-user session reads the private terms once Part B runs. One row per listing the caller may read
-- the terms of; a listing it may not read, or that does not exist, returns NO row (the caller counts what came back).
CREATE OR REPLACE FUNCTION public.listing_private_terms(p_listing_ids uuid[])
RETURNS TABLE (listing_id uuid, commission_rate numeric, seller_walkaway_price numeric, showing_instructions text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT l.id, l.commission_rate, l.seller_walkaway_price, l.showing_instructions
    FROM public.listings l
   WHERE l.id = ANY (p_listing_ids)
     AND public.listing_private_terms_reachable(l.id)
$$;

REVOKE EXECUTE ON FUNCTION public.tc_assigned_to_listing(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.listing_private_terms_reachable(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.listing_private_terms(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tc_assigned_to_listing(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.listing_private_terms_reachable(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.listing_private_terms(uuid[]) TO authenticated, service_role;

-- OC-5: a coordinator reads only the listings assigned to it (it read the whole tenant).
ALTER POLICY tc_read_brokerage_listings ON public.listings
  USING (is_tc_role() AND has_brokerage_access(brokerage_id) AND public.tc_assigned_to_listing(id, brokerage_id));

-- The same terms live on the listing agreement: a staff seat reads an agreement only where it may read the listing's terms, or it is
-- the agreement's own agent; the seller's own agreement stays the seller's (m1386's arm, kept verbatim). Replaces m1386's text.
ALTER POLICY listing_agreements_tenant_select ON public.listing_agreements
  USING (brokerage_id = current_user_brokerage_id() AND (
    public.listing_private_terms_reachable(listing_id)
    OR agent_user_id = auth.uid()
    OR seller_contact_id IN (SELECT c.id FROM public.contacts c WHERE c.contact_user_id = auth.uid())));

NOTIFY pgrst, 'reload schema';

COMMIT;

-- ═════════════════════════════════════════════════════ PART B ═════════════════════════════════════════════════════
-- DO NOT RUN until every BREAKS row of the CODE PRECONDITION table in the packets document is cleared (the guard prints the live
-- count). Run as a separate paste, after Part A.
BEGIN;

DO $$
DECLARE
  restricted constant text[] := ARRAY['commission_rate', 'seller_walkaway_price', 'showing_instructions'];
  keep text;
BEGIN
  IF to_regprocedure('public.listing_private_terms(uuid[])') IS NULL THEN
    RAISE EXCEPTION 'm1388 Part B refused: the read door public.listing_private_terms does not exist. Run Part A first.';
  END IF;
  IF (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.listings'::regclass AND a.attnum > 0 AND NOT a.attisdropped
         AND a.attname = ANY (restricted)) <> cardinality(restricted) THEN
    RAISE EXCEPTION 'm1388 Part B refused: a restricted name is not a column of public.listings.';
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
