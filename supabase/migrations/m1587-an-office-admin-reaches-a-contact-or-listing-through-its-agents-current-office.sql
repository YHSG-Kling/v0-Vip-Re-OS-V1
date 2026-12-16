-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqr2/REVIEW-independent.md: APPLY, no P1) — ledger 20261216195302 m1587_an_office_admin_reaches_a_contact_or_listing_through_its_agents_current_office; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe against the live rule (19/19, two offices) are kept outside git (round QZ evidence 14-m1586-m1589-applied.md). — Wave 159
--
-- m1587 — AN OFFICE ADMIN REACHES A CONTACT OR LISTING THROUGH ITS AGENT'S CURRENT OFFICE (wave 159 round QZ, lane SQ-R2; the
-- SQ-RS independent review, finding P2-2, round QZ sqrs/REVIEW-independent.md).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, or the integrator through the
-- Supabase MCP under the owner's §10 authorization. No lane applies it. ONE TRANSACTION. APPLY ORDER: after m1582 (applied; step 0
-- checks its live text). Independent of m1586, m1588 and m1589.
--
-- THE FINDING. broker_office_reaches_contact() — m1582's one office predicate — places a record by its STAMP first:
-- `rec = coalesce(p_location_id, the stamped team's office, the agent's office)`. The server gate does the opposite.
-- lib/auth/contact-access.ts (the Z11 office transfer, wave 159 round Z, lane ZL) judges an ASSIGNED contact by the office its
-- agent works out of NOW; the stamp (contacts.location_id, written at conversion) is history and decides only an unassigned
-- contact, or one whose agent has no office and no team on record. So after an agent moves offices the database keeps the OLD
-- office's admin on every one of that agent's contacts (read, update, delete) and shuts the NEW office's admin out, while the
-- server says the reverse — two answers to one question (CLAUDE.md §6). The team arm differs too: m1582 judges only the
-- STAMPED team against the teams the seat leads or holds a grant for; the code judges the record's team (its agent's team) and
-- counts every team located in an office of the seat's scope (resolveHierarchyScope).
--
-- THE RULE IS THE CODE'S (the survivor, CLAUDE.md §1 law 1; nothing new is decided here). Lifted in the same commit into ONE
-- kernel function, lib/kernel/resolve-user-office.ts resolveAssignedRecordOffice, which the contact gate and the listing
-- private-terms door (lib/auth/agent-work-oversight.ts readListingPrivateTerms) both ask. Arm for arm:
--   agent_now      = resolveRecordOffice({ agentId }): the agent's PERSON's office (users.location_id, read inside the tenant),
--                    else the agents row's office (pickUserOffice); the agents row's team. The agents row is read inside the tenant.
--   rec            = agent_now when it names an office or a team; otherwise the stamp: the record's office, else its stamped
--                    team's office (tenant-pinned), with the stamped team.
--   scope_offices  = the active offices an office leadership grant names, the offices the seat is managing broker of, and the
--                    seat's own office pin (users.location_id) — resolveHierarchyScope; the pin is OFFICE_PIN_USER_TYPES, which
--                    holds all four seats below.
--   scope_teams    = the live teams of the tenant the seat leads (teams.team_lead_id), holds a team leadership grant for, or
--                    that sit in a scope office — resolveHierarchyScope's teamIds.
--   tenant-wide    = fewer than two ACTIVE offices (resolveRecordGateScope's precondition) or a tenant leadership grant.
--   own work       = the record's agent is one of the seat's own agents rows.
--   KEPT from m1582 word for word: the seat set (`admin`, `broker`, `broker_admin`, `broker_owner` — contact-access.ts
--   RECORD_ADMIN_USER_TYPES), every tenant pin (`me.brokerage_id = p_brokerage_id`; agents, users, teams and grants read with
--   p_brokerage_id), the signature, SECURITY DEFINER, `SET search_path = public, pg_temp`, and every caller's text.
--
-- WHAT MOVES, said plainly (the function is the USING of five policies and one helper):
--   (1) contacts broker_read_brokerage_contacts / broker_update_brokerage_contacts / broker_delete_brokerage_contacts — an
--       assigned contact now follows its agent's current office and team, as the server gate already does;
--   (2) listings broker_read_brokerage_listings — an admin / broker_admin reads a listing by its agent's current office (a broker /
--       broker_owner keeps its unchanged tenant arm); the code's listing list scope (agentWorkInListScope) already judges a
--       listing by its owner agent;
--   (3) listing_private_terms_reachable() (→ listing_agreements_tenant_select and the RPC listing_private_terms(uuid[])) — its
--       broker / broker_owner office arm follows the agent too; the service door readListingPrivateTerms moves to the same
--       rule in the same commit. An admin / broker_admin still reads no private term of a listing that is not its own.
--   (4) the team arm judges the record's team (above) and counts the teams located in a scope office; a team grant counts only
--       for a live team of the tenant (narrower: a grant naming a deleted team no longer reaches).
--   No live tenant has two active offices (LR-R2-10), so every live answer is tenant-wide before and after; the change is
--   observable only on a multi-office tenant, which the proof builds inside its rolled-back block.
-- NOT CLOSED HERE, reported (round QZ sqr2/REPORT.md): the code's OWNER-OF-RECORD tenant arm (brokerages.billing_metadata
-- .provisioning.owner_user_id, isOwnerOfRecord) has no SQL twin, as in m1375 and m1582 — the database is narrower there (fails
-- closed), not wider. lib/auth/agent-work-oversight.ts placeInGrant (kind "contact") still places a contact by its stamp first —
-- grant placement, not reach.
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; round QZ evidence sqr2/REPORT.md §P2-2):
--   LR-R2-9  broker_office_reaches_contact(uuid,uuid,uuid,uuid): md5(pg_get_functiondef) aeb8e280b6424fbca886a9cec1cfdf19,
--            md5(prosrc) 170f3565a04b92b4e708463a5b90641b (= m1582's body), proconfig {search_path=public, pg_temp}. Callers:
--            contacts broker_read_brokerage_contacts SELECT, broker_update_brokerage_contacts UPDATE (qual and with_check),
--            broker_delete_brokerage_contacts DELETE — md5 a9a8abe802a6a1085c1ac20d81562930; listings
--            broker_read_brokerage_listings SELECT md5(qual) b2127aaaefd294f54e1152dccb165c97; listing_private_terms_reachable(uuid)
--            md5(pg_get_functiondef) 2ee427556096fcef2e7cc52f6ceccc5e, md5(prosrc) aa97bad3bdb9aa1978b79739beae7e54 (= m1582's).
--            listing_private_terms_reachable's callers: listing_agreements_tenant_select md5(qual) f88e603a3a436b944298a26cd4c93654,
--            listing_private_terms(uuid[]) md5(pg_get_functiondef) 029217654dc558ae26c080d5377afaac. Nothing else.
--   LR-R2-10 tenant b0…01: 0 offices, 1 team (no office), organization_members 0; tenant 231f4e64…: 1 active office.
--            has_column_privilege('authenticated', 'public.listings', c, 'SELECT') = f for commission_rate,
--            seller_walkaway_price, showing_instructions (m1472).
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT md5(pg_get_functiondef('public.broker_office_reaches_contact(uuid,uuid,uuid,uuid)'::regprocedure));   -- aeb8e280…
--   SELECT md5(pg_get_functiondef('public.listing_private_terms_reachable(uuid)'::regprocedure));                -- 2ee42755…
--   SELECT tablename, policyname, md5(qual), md5(with_check) FROM pg_policies WHERE schemaname = 'public'
--      AND (qual LIKE '%broker_office_reaches_contact%' OR with_check LIKE '%broker_office_reaches_contact%');      -- LR-R2-9
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block with two fixture offices in tenant b0…01,
-- round QZ sqr2/proof-m1587.sql):
--   Positive: md5(pg_get_functiondef) = cc261286def2327a02b6fb690a3d1d09 (the proof's A0), SECURITY DEFINER and proconfig
--     {search_path=public, pg_temp} unchanged; on a two-office tenant, an office
--     broker whose office the agent now works out of reads and updates that agent's contact stamped with the OLD office (1);
--     reaches the agent's listing's private terms (t); reaches a contact whose agent has only a team, when that team sits in its
--     office (1); an unassigned contact and a contact whose agent has no office or team are still placed by their stamp (1 to the
--     stamp's office). An admin pinned to the new office reads the listing row (1).
--   Negative: the OLD office's admin reads 0 and updates 0 of the moved agent's contact, reads 0 of its listing; an admin still
--     reaches no listing's private terms (f); the other tenant's admin reads 0; authenticated still holds no SELECT on the three
--     m1472 columns.
--   Then: no cache regeneration (no table, column or CHECK changes).
--
-- ROLLBACK (exact; restores LR-R2-9 — the body is m1582's, byte for byte):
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
--          AND me.user_type IN ('admin', 'broker', 'broker_admin', 'broker_owner')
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
--   COMMIT;
--
-- CLOSES: P2-2.

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF md5(pg_get_functiondef('public.broker_office_reaches_contact(uuid,uuid,uuid,uuid)'::regprocedure)) <> 'aeb8e280b6424fbca886a9cec1cfdf19' THEN
    RAISE EXCEPTION 'm1587 refused: broker_office_reaches_contact is not m1582''s text (drift, or already run).';
  END IF;
  IF md5(pg_get_functiondef('public.listing_private_terms_reachable(uuid)'::regprocedure)) <> '2ee427556096fcef2e7cc52f6ceccc5e' THEN
    RAISE EXCEPTION 'm1587 refused: listing_private_terms_reachable is not m1582''s text — its broker / broker_owner pin must stand before the office rule moves.';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'contacts'
        AND policyname IN ('broker_read_brokerage_contacts', 'broker_update_brokerage_contacts', 'broker_delete_brokerage_contacts')
        AND md5(qual) = 'a9a8abe802a6a1085c1ac20d81562930'
        AND (with_check IS NULL OR md5(with_check) = 'a9a8abe802a6a1085c1ac20d81562930')) <> 3 THEN
    RAISE EXCEPTION 'm1587 refused: the three contacts office policies are not the LR-R2-9 text.';
  END IF;
  IF (SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'listings'
        AND policyname = 'broker_read_brokerage_listings') IS DISTINCT FROM 'b2127aaaefd294f54e1152dccb165c97' THEN
    RAISE EXCEPTION 'm1587 refused: broker_read_brokerage_listings is not m1582''s text.';
  END IF;
  IF has_column_privilege('authenticated', 'public.listings', 'commission_rate', 'SELECT')
     OR has_column_privilege('authenticated', 'public.listings', 'seller_walkaway_price', 'SELECT')
     OR has_column_privilege('authenticated', 'public.listings', 'showing_instructions', 'SELECT') THEN
    RAISE EXCEPTION 'm1587 refused: authenticated reads a listings private-terms column — m1472 is not in force.';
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
  ), agent_now AS (
    -- resolveRecordOffice({ agentId }): the agent's person's office, else the agents row's; the agents row's team
    SELECT coalesce(au.location_id, a.location_id) AS office, a.team_id AS team FROM public.agents a
      LEFT JOIN public.users au ON au.id = a.user_id AND au.brokerage_id = p_brokerage_id
     WHERE a.id = p_agent_id AND a.brokerage_id = p_brokerage_id
  ), rec AS (
    -- resolveAssignedRecordOffice: the agent's current placement when it names one; otherwise the stamp
    SELECT CASE WHEN n.office IS NOT NULL OR n.team IS NOT NULL THEN n.office
                ELSE coalesce(p_location_id,
                       (SELECT t.location_id FROM public.teams t WHERE t.id = p_team_id AND t.brokerage_id = p_brokerage_id))
           END AS office,
           CASE WHEN n.office IS NOT NULL OR n.team IS NOT NULL THEN n.team ELSE p_team_id END AS team
      FROM (SELECT 1) AS one LEFT JOIN agent_now n ON true
  ), scope_offices AS (
    SELECT o.id FROM offices o, me
     WHERE o.id IN (SELECT g.location_id FROM grants g WHERE g.scope_kind = 'location')
        OR o.managing_broker_user_id = me.id
        OR o.id = me.location_id
  ), scope_teams AS (
    SELECT t.id FROM public.teams t, me
     WHERE t.brokerage_id = p_brokerage_id AND t.deleted_at IS NULL
       AND (t.team_lead_id = me.id
            OR t.id IN (SELECT g.team_id FROM grants g WHERE g.scope_kind = 'team')
            OR t.location_id IN (SELECT so.id FROM scope_offices so))
  )
  SELECT EXISTS (
    SELECT 1 FROM me
     WHERE me.brokerage_id = p_brokerage_id
       AND me.user_type IN ('admin', 'broker', 'broker_admin', 'broker_owner')
       AND (
         (SELECT count(*) FROM offices) < 2
         OR EXISTS (SELECT 1 FROM grants g WHERE g.scope_kind = 'tenant')
         OR (p_agent_id IS NOT NULL AND p_agent_id IN (SELECT a.id FROM public.agents a WHERE a.user_id = me.id))
         OR (SELECT r.office FROM rec r) IN (SELECT so.id FROM scope_offices so)
         OR (SELECT r.team FROM rec r) IN (SELECT st.id FROM scope_teams st)
       )
  )
$function$;

COMMIT;
