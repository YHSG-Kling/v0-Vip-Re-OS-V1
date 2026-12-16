-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqrs/REVIEW-independent.md: APPLY, Step 0 tightened per P2 before the send) — ledger 20261216170211 m1582_an_office_admin_reaches_the_contacts_and_listings_of_its_office_and_never_a_listings_private_terms; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe are kept outside git (round QZ evidence 12-policy-residue-applied.md). — Wave 159
--
-- m1582 — AN OFFICE ADMIN REACHES THE CONTACTS AND LISTINGS OF ITS OFFICE, AND NEVER A LISTING'S PRIVATE TERMS (wave 159 round
-- QZ, lane SQ-RS; N28 rows XT-m1350-POS-B, XT-m1375-POS-B, XT-m1472-POS-B, SE-m1379-contacts-POS-B and the 27 seat-B rows
-- "seat B may write no contacts row of its own tenant").
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane applies it. ONE
-- TRANSACTION. APPLY ORDER: after m1375, m1388 and m1472 (all in the ledger; step 0 checks their live text). Independent of
-- m1580, m1581 and m1583-m1585.
--
-- THE FINDING. A tenant seat typed `admin` or `broker_admin` reads 0 of its own tenant's contacts and listings. N28 after m1565:
-- seat B (user_type admin) "reads its own tenant in contacts: ROWS:0 of 1" and "in listings: ROWS:0 of 1", and may write no
-- contacts row of its own tenant (27 INCONCLUSIVE rows). Live: no listings SELECT policy admits admin or broker_admin, and the
-- contacts office arm m1375 wrote, broker_office_reaches_contact(), admits `me.user_type IN ('broker', 'broker_owner')` only.
-- A tenant OWNER seated as `admin` (m1375's own step 0 counts owners of record typed admin / broker_admin) is shut out of its
-- own book although m1349 gives it the tenant leadership grant that is meant to make it tenant-wide.
--
-- THE RULE, FROM THE CODE AND THE RULINGS (nothing new is decided here):
--   - OC-2 (owner, 2026-12-03, verbatim): "owners should be tenant wide and brokers should be per location".
--   - Wave 158 lane 158A (W157 §9 #10, the same ruling), lib/auth/contact-access.ts RECORD_ADMIN_USER_TYPES: admin / broker_admin,
--     "which it never held (so they were refused outright), are admitted — all four [admin, broker, broker_admin, broker_owner]
--     through the roster below, judged by the ONE office scope" (lib/kernel/resolve-user-office.ts resolveRecordGateScope). The
--     roster is TENANT_ADMIN_USER_TYPES minus team_lead (judged by its team) minus compliance_officer (its own tenant-wide arm).
--   - m1375's header: "THE RULE IS THE CODE'S (… resolveRecordGateScope …)". Its seat arm kept broker / broker_owner only, so the
--     SQL disagreed with the code it names. This packet makes the ONE office predicate, broker_office_reaches_contact(), hold the
--     code's seat set — no new helper, no second spelling of the office rule.
--   - Listings: lib/auth/agent-work-oversight.ts (header) applies the same office scope to "broker / broker admin / owner / admin";
--     m1388 keeps every tenant staff seat on a listing's PUBLIC facts. broker_read_brokerage_listings keeps its broker /
--     broker_owner tenant arm unchanged and gains the office arm, so an admin / broker_admin reads the listings of its office
--     scope (tenant-wide on a leadership grant or in a tenant with fewer than two active offices).
--   - PRIVATE TERMS DO NOT WIDEN. lib/auth/agent-work-oversight.ts PRIVATE_TERMS_OFFICE_SEATS is broker / broker_owner only ("an
--     admin / broker_admin seat … reads a term only of its own listing"). listing_private_terms_reachable() is the one reach rule
--     behind m1388's door; its office arm now names that pair itself, so its answer is unchanged by this packet. m1472's column
--     REVOKE on listings.commission_rate / seller_walkaway_price / showing_instructions is untouched (step 0 and AFTER check it).
--   WHAT WIDENS, said plainly: broker_office_reaches_contact() is the USING of contacts broker_read_brokerage_contacts,
--   broker_update_brokerage_contacts and broker_delete_brokerage_contacts, so an admin / broker_admin may now read, update and
--   delete the contacts of its office scope — exactly what lib/auth/contact-access.ts already lets the same seat do through the
--   server. Contact INSERT (broker_insert_contacts) and listing writes are NOT changed.
--   CORRECTION (wave 159 round QZ, lane SQ-R2, the SQ-RS independent review P2-1 — a comment only; the applied text below is
--   unchanged): the sentence above is incomplete. Two INSERT checks read contacts through an EXISTS that runs under the
--   CALLER's contacts row-level security — offer_intents_insert (m619, md5(with_check) ca83a89c…) and
--   client_portal_activity_insert (md5(with_check) 32eb4bfa…), each `brokerage_id = current_user_brokerage_id() AND EXISTS
--   (SELECT 1 FROM contacts c WHERE c.id = contact_id AND c.brokerage_id = brokerage_id)` — so widening who reads a contact
--   widened who may write those two rows: an admin / broker_admin may now INSERT an offer request or a portal-activity row for
--   any contact of its office scope. offer_intents has no session writer (every insert and update is on the service client):
--   owner packet m1586 takes every session arm off its INSERT check. client_portal_activity has one —
--   app/actions/showings.ts requestShowing inserts it on the SESSION client after requireContactAccess (intent "write"), which
--   admits the same office admins through lib/auth/contact-access.ts — so the widening there is the server gate's own answer;
--   whether a staff seat should write a portal-activity row at all is an OWNER QUESTION (round QZ sqr2/REPORT.md), not packed.
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; lane SQ-RS evidence 10-sqrs.md §m1582):
--   LR-RS6  broker_office_reaches_contact(uuid,uuid,uuid,uuid): md5(pg_get_functiondef) 63f3a5a1337083ce10f59febdc07fbee, md5(prosrc)
--           d02e28c047c0aca649d6da188c75843e (= m1375's body); callers: contacts broker_read / broker_update / broker_delete
--           (qual md5 a9a8abe802a6a1085c1ac20d81562930) and listing_private_terms_reachable(uuid) — nothing else.
--   LR-RS7  listing_private_terms_reachable(uuid): md5(pg_get_functiondef) 86c1d52a48d553bd24319e95351ad9f8, md5(prosrc)
--           fc3faba6a6a4db57c404a7c733338d3a (= m1388's body).
--   LR-RS8  listings broker_read_brokerage_listings SELECT {public} md5(qual) b54e2273bad22c8f2c3c5e50a1c905d1 (broker /
--           broker_owner, own tenant); no listings SELECT policy names admin or broker_admin.
--   LR-RS9  users by type: admin 3, broker 1. Tenant b0…01: 0 offices; tenant 231f4e64…: 1 active office. No organization_members
--           row for either tenant's admin seat. has_column_privilege('authenticated', 'public.listings', 'commission_rate',
--           'SELECT') = f (m1472).
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT md5(pg_get_functiondef('public.broker_office_reaches_contact(uuid,uuid,uuid,uuid)'::regprocedure));   -- 63f3a5a1…
--   SELECT md5(pg_get_functiondef('public.listing_private_terms_reachable(uuid)'::regprocedure));                -- 86c1d52a…
--   SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'listings'
--      AND policyname = 'broker_read_brokerage_listings';                                                          -- b54e2273…
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block with demo rows, evidence 10-sqrs.md):
--   Positive: a tenant admin seat (one office in its tenant) reads its tenant's contact and listing (1 each) and updates the
--     contact (1); an admin pinned to office 1 of a two-office tenant reads office 1's contact and listing; a broker's contact
--     and listing counts are unchanged; a broker still reaches a listing's private terms in its office scope.
--   Negative: that admin reads 0 contacts and 0 listings of the other tenant; the office-1 admin reads 0 of office 2; the admin
--     does NOT reach a listing's private terms (listing_private_terms_reachable = f) unless it is its own listing; authenticated
--     still holds no SELECT on listings.commission_rate (m1472).
--   Then the integrator: scripts/wave159-qr-guard.ts C3 holds PRIVATE_TERMS_OFFICE_SEATS equal to m1375's seat arm text; once
--   this packet is stamped the private-terms seat list lives in listing_private_terms_reachable() here, so C3 should read it from
--   this file. No cache regeneration (no table, column or CHECK changes).
--
-- ROLLBACK (exact; restores LR-RS6 / LR-RS7 / LR-RS8 — the bodies are m1375's and m1388's, byte for byte):
--   BEGIN;
--   CREATE OR REPLACE FUNCTION public.broker_office_reaches_contact(p_brokerage_id uuid, p_location_id uuid, p_team_id uuid, p_agent_id uuid)
--   RETURNS boolean
--   LANGUAGE sql
--   STABLE
--   SECURITY DEFINER
--   SET search_path = public, pg_temp
--   AS $function$
--     WITH me AS (
--       SELECT u.id, u.user_type, u.brokerage_id, u.location_id FROM public.users u WHERE u.id = auth.uid()
--     ), offices AS (
--       SELECT l.id, l.managing_broker_user_id FROM public.locations l
--        WHERE l.brokerage_id = p_brokerage_id AND coalesce(l.status, 'active') = 'active'
--     ), grants AS (
--       SELECT m.scope_kind, m.access_level, m.location_id, m.team_id FROM public.organization_members m, me
--        WHERE m.user_id = me.id AND m.brokerage_id = p_brokerage_id AND m.revoked_at IS NULL AND m.access_level = 'leadership'
--     ), rec AS (
--       SELECT coalesce(
--         p_location_id,
--         (SELECT t.location_id FROM public.teams t WHERE t.id = p_team_id AND t.brokerage_id = p_brokerage_id),
--         (SELECT coalesce(au.location_id, a.location_id) FROM public.agents a
--            LEFT JOIN public.users au ON au.id = a.user_id AND au.brokerage_id = p_brokerage_id
--           WHERE a.id = p_agent_id AND a.brokerage_id = p_brokerage_id)
--       ) AS office
--     )
--     SELECT EXISTS (
--       SELECT 1 FROM me
--        WHERE me.brokerage_id = p_brokerage_id
--          AND me.user_type IN ('broker', 'broker_owner')
--          AND (
--            (SELECT count(*) FROM offices) < 2
--            OR EXISTS (SELECT 1 FROM grants g WHERE g.scope_kind = 'tenant')
--            OR (p_agent_id IS NOT NULL AND p_agent_id IN (SELECT a.id FROM public.agents a WHERE a.user_id = me.id))
--            OR (SELECT office FROM rec) IN (
--                 SELECT o.id FROM offices o
--                  WHERE o.id IN (SELECT g.location_id FROM grants g WHERE g.scope_kind = 'location')
--                     OR o.managing_broker_user_id = me.id
--                     OR o.id = me.location_id)
--            OR (p_team_id IS NOT NULL AND p_team_id IN (
--                 SELECT t.id FROM public.teams t WHERE t.team_lead_id = me.id AND t.deleted_at IS NULL AND t.brokerage_id = p_brokerage_id
--                 UNION SELECT g.team_id FROM grants g WHERE g.scope_kind = 'team'))
--          )
--     )
--   $function$;
--   CREATE OR REPLACE FUNCTION public.listing_private_terms_reachable(p_listing_id uuid)
--   RETURNS boolean
--   LANGUAGE sql
--   STABLE
--   SECURITY DEFINER
--   SET search_path = public, pg_temp
--   AS $function$
--     SELECT auth.uid() IS NOT NULL AND EXISTS (
--       SELECT 1 FROM public.listings l
--        WHERE l.id = p_listing_id
--          AND (
--            public.is_platform_admin()
--            OR (l.brokerage_id IS NOT NULL AND l.brokerage_id = public.current_user_brokerage_id() AND (
--                 l.agent_id IN (SELECT a.id FROM public.agents a WHERE a.user_id = auth.uid() AND a.brokerage_id = l.brokerage_id)
--                 OR EXISTS (SELECT 1 FROM public.teams t
--                             WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL AND t.brokerage_id = l.brokerage_id
--                               AND (t.id = l.team_id OR t.id = public.agent_team_id(l.agent_id)))
--                 OR public.broker_office_reaches_contact(l.brokerage_id, l.location_id, l.team_id, l.agent_id)
--                 OR public.is_compliance_officer_role()
--                 OR public.tc_assigned_to_listing(l.id, l.brokerage_id)
--               ))
--          )
--     )
--   $function$;
--   ALTER POLICY broker_read_brokerage_listings ON public.listings
--     USING (((( SELECT users.user_type FROM public.users WHERE (users.id = auth.uid())) = ANY (ARRAY['broker'::text, 'broker_owner'::text]))
--       AND (brokerage_id = ( SELECT users.brokerage_id FROM public.users WHERE (users.id = auth.uid())))));
--   COMMIT;
--
-- CLOSES: XT-m1350-POS-B, XT-m1375-POS-B, XT-m1472-POS-B, SE-m1379-contacts-POS-B (now READ / WRITTEN by the admin seat), and
-- turns the 27 "seat B may write no contacts row of its own tenant" INCONCLUSIVE rows into determinable probes. NOT closed here:
-- the seat-B listings / transactions write rows (XT-m1472-listings-M-BA / -N-B and the transactions M / N rows) — no ruling
-- gives an admin seat listing or deal WRITE reach through the session, and this packet does not invent one.

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF md5(pg_get_functiondef('public.broker_office_reaches_contact(uuid,uuid,uuid,uuid)'::regprocedure)) <> '63f3a5a1337083ce10f59febdc07fbee' THEN
    RAISE EXCEPTION 'm1582 refused: broker_office_reaches_contact is not m1375''s text (drift, or already run).';
  END IF;
  IF md5(pg_get_functiondef('public.listing_private_terms_reachable(uuid)'::regprocedure)) <> '86c1d52a48d553bd24319e95351ad9f8' THEN
    RAISE EXCEPTION 'm1582 refused: listing_private_terms_reachable is not m1388''s text (drift, or already run).';
  END IF;
  IF (SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'listings'
        AND policyname = 'broker_read_brokerage_listings') IS DISTINCT FROM 'b54e2273bad22c8f2c3c5e50a1c905d1' THEN
    RAISE EXCEPTION 'm1582 refused: broker_read_brokerage_listings is not the LR-RS8 text (drift, or already run).';
  END IF;
  IF has_column_privilege('authenticated', 'public.listings', 'commission_rate', 'SELECT') THEN
    RAISE EXCEPTION 'm1582 refused: authenticated reads listings.commission_rate — m1472 is not in force, so a wider row read would show private terms.';
  END IF;
  -- (added 2026-12-16 by the integrator after the independent review, P2: the other two private-terms columns m1472 revoked)
  IF has_column_privilege('authenticated', 'public.listings', 'seller_walkaway_price', 'SELECT') THEN
    RAISE EXCEPTION 'm1582 refused: authenticated reads listings.seller_walkaway_price — m1472 is not in force, so a wider row read would show private terms.';
  END IF;
  IF has_column_privilege('authenticated', 'public.listings', 'showing_instructions', 'SELECT') THEN
    RAISE EXCEPTION 'm1582 refused: authenticated reads listings.showing_instructions — m1472 is not in force, so a wider row read would show private terms.';
  END IF;
END $$;

BEGIN;

CREATE OR REPLACE FUNCTION public.broker_office_reaches_contact(p_brokerage_id uuid, p_location_id uuid, p_team_id uuid, p_agent_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH me AS (
    SELECT u.id, u.user_type, u.brokerage_id, u.location_id FROM public.users u WHERE u.id = auth.uid()
  ), offices AS (
    SELECT l.id, l.managing_broker_user_id FROM public.locations l
     WHERE l.brokerage_id = p_brokerage_id AND coalesce(l.status, 'active') = 'active'
  ), grants AS (
    SELECT m.scope_kind, m.access_level, m.location_id, m.team_id FROM public.organization_members m, me
     WHERE m.user_id = me.id AND m.brokerage_id = p_brokerage_id AND m.revoked_at IS NULL AND m.access_level = 'leadership'
  ), rec AS (
    SELECT coalesce(
      p_location_id,
      (SELECT t.location_id FROM public.teams t WHERE t.id = p_team_id AND t.brokerage_id = p_brokerage_id),
      (SELECT coalesce(au.location_id, a.location_id) FROM public.agents a
         LEFT JOIN public.users au ON au.id = a.user_id AND au.brokerage_id = p_brokerage_id
        WHERE a.id = p_agent_id AND a.brokerage_id = p_brokerage_id)
    ) AS office
  )
  SELECT EXISTS (
    SELECT 1 FROM me
     WHERE me.brokerage_id = p_brokerage_id
       AND me.user_type IN ('admin', 'broker', 'broker_admin', 'broker_owner')
       AND (
         (SELECT count(*) FROM offices) < 2
         OR EXISTS (SELECT 1 FROM grants g WHERE g.scope_kind = 'tenant')
         OR (p_agent_id IS NOT NULL AND p_agent_id IN (SELECT a.id FROM public.agents a WHERE a.user_id = me.id))
         OR (SELECT office FROM rec) IN (
              SELECT o.id FROM offices o
               WHERE o.id IN (SELECT g.location_id FROM grants g WHERE g.scope_kind = 'location')
                  OR o.managing_broker_user_id = me.id
                  OR o.id = me.location_id)
         OR (p_team_id IS NOT NULL AND p_team_id IN (
              SELECT t.id FROM public.teams t WHERE t.team_lead_id = me.id AND t.deleted_at IS NULL AND t.brokerage_id = p_brokerage_id
              UNION SELECT g.team_id FROM grants g WHERE g.scope_kind = 'team'))
       )
  )
$function$;

CREATE OR REPLACE FUNCTION public.listing_private_terms_reachable(p_listing_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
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
              OR (public.current_user_type() IN ('broker', 'broker_owner')
                  AND public.broker_office_reaches_contact(l.brokerage_id, l.location_id, l.team_id, l.agent_id))
              OR public.is_compliance_officer_role()
              OR public.tc_assigned_to_listing(l.id, l.brokerage_id)
            ))
       )
  )
$function$;

ALTER POLICY broker_read_brokerage_listings ON public.listings
  USING (
    ((( SELECT users.user_type FROM public.users WHERE (users.id = auth.uid())) = ANY (ARRAY['broker'::text, 'broker_owner'::text]))
    AND (brokerage_id = ( SELECT users.brokerage_id FROM public.users WHERE (users.id = auth.uid()))))
    OR public.broker_office_reaches_contact(brokerage_id, location_id, team_id, agent_id)
  );

COMMIT;
