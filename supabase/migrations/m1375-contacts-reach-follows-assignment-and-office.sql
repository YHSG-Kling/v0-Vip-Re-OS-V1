-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216033806 m1375_contacts_reach_follows_assignment_and_office; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §27). — Wave 159
--
-- m1375 — A CONTACT IS REACHED BY ASSIGNMENT AND BY OFFICE, NOT BY SEAT TYPE (lane 159B, review finding C, P1; owner rulings
-- OC-5 and OC-2).
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
-- APPLY ORDER: after m1349 (every owner of record holds a recorded tenant leadership grant). Step 0 refuses to run otherwise, so a
-- tenant owner is never narrowed to one office for want of the grant row. It does not use m1350 (contacts.isa_user_id): a human
-- ISA has no contacts policy today and gets none here (fail closed; the ISA's doors read through the service client).
--
-- WHAT IS OPEN TODAY (LIVE READ LR69 2026-12-07T20:55:45Z):
--   - tc_read_brokerage_contacts: a seat typed tc / transaction_coordinator reads EVERY contact of its tenant. OC-5: a coordinator
--     reaches only what it is assigned (contacts.tc_user_id — the column lib/auth/agent-work-oversight.ts resolveAssignedWork reads).
--   - broker_read_brokerage_contacts, broker_update_brokerage_contacts, broker_delete_brokerage_contacts: a seat typed broker or
--     broker_owner reads, changes and deletes every contact of its tenant. OC-2: an owner is tenant-wide on recorded evidence; an
--     office broker reaches its own office.
--
-- THE RULE IS THE CODE'S (lib/kernel/resolve-user-office.ts resolveRecordGateScope + resolveHierarchyScope + resolveRecordOffice +
-- recordInScope, which lib/auth/contact-access.ts asks). For a broker / broker_owner seat of the contact's tenant, the contact is in
-- reach when ANY of:
--   (a) the tenant has fewer than two ACTIVE offices — nothing to narrow (resolveRecordGateScope);
--   (b) the seat holds an active tenant LEADERSHIP grant in organization_members (m1349 records it for every owner of record);
--   (c) it is the seat's own work (the contact's agent is the seat's agents row);
--   (d) the contact's office — its own location_id, else its team's office, else its agent's office (the agent's user's
--       location_id, then agents.location_id: pickUserOffice's order) — is an active office the seat holds by an office leadership
--       grant, as the office's managing broker, or as the seat's own users.location_id;
--   (e) the contact's team is one the seat leads (teams.team_lead_id) or holds a team leadership grant for.
-- Everything else: no row. A refused or missing fact is no reach (fail closed).

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT count(*) FROM public.brokerages b
        JOIN public.users u ON u.id::text = b.billing_metadata->'provisioning'->>'owner_user_id' AND u.brokerage_id = b.id
       WHERE b.deleted_at IS NULL AND u.user_type IN ('admin','broker','broker_owner','broker_admin')
         AND NOT EXISTS (SELECT 1 FROM public.organization_members m WHERE m.brokerage_id = b.id AND m.user_id = u.id
                           AND m.scope_kind = 'tenant' AND m.access_level = 'leadership' AND m.revoked_at IS NULL)) > 0 THEN
    RAISE EXCEPTION 'm1375 refused: an owner of record holds no tenant leadership grant. Apply m1349 first.';
  END IF;
END $$;

BEGIN;

CREATE OR REPLACE FUNCTION public.broker_office_reaches_contact(p_brokerage_id uuid, p_location_id uuid, p_team_id uuid, p_agent_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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
       AND me.user_type IN ('broker', 'broker_owner')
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
$$;
REVOKE EXECUTE ON FUNCTION public.broker_office_reaches_contact(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.broker_office_reaches_contact(uuid, uuid, uuid, uuid) TO authenticated, service_role;

-- OC-5: a coordinator reads only the contacts assigned to it.
ALTER POLICY tc_read_brokerage_contacts ON public.contacts
  USING ((brokerage_id = current_user_brokerage_id()) AND (tc_user_id = auth.uid()) AND (EXISTS ( SELECT 1 FROM users WHERE ((users.id = auth.uid()) AND (users.user_type = ANY (ARRAY['tc'::text, 'transaction_coordinator'::text]))))));

-- OC-2: a broker reaches by office; an owner by recorded grant.
ALTER POLICY broker_read_brokerage_contacts ON public.contacts
  USING (public.broker_office_reaches_contact(brokerage_id, location_id, team_id, agent_id));
ALTER POLICY broker_update_brokerage_contacts ON public.contacts
  USING (public.broker_office_reaches_contact(brokerage_id, location_id, team_id, agent_id))
  WITH CHECK (public.broker_office_reaches_contact(brokerage_id, location_id, team_id, agent_id));
ALTER POLICY broker_delete_brokerage_contacts ON public.contacts
  USING (public.broker_office_reaches_contact(brokerage_id, location_id, team_id, agent_id));

COMMIT;

-- AFTER (the owner runs these):
--   SELECT policyname, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'contacts'
--    AND policyname IN ('tc_read_brokerage_contacts','broker_read_brokerage_contacts','broker_update_brokerage_contacts','broker_delete_brokerage_contacts');
--   POSITIVE (a single-office test tenant, signed in as its broker, BEGIN … ROLLBACK): SELECT count(*) FROM public.contacts;  -- every contact of the tenant
--   POSITIVE (a coordinator seat, after a service write sets tc_user_id on one test contact): SELECT count(*) FROM public.contacts;  -- 1
--   NEGATIVE: the same coordinator, no contact assigned                                                                    -- 0
--   NEGATIVE (a two-office test tenant): a broker pinned to office A reads a contact of office B                            -- 0 rows
--   NEGATIVE: a seat typed broker_owner with NO tenant leadership grant, pinned to office A, reads office B's contact     -- 0 rows (own office only)
--   POSITIVE: the same seat after the grant row is written                                                                 -- the row is read
--
-- ROLLBACK (exact inverse; restores the LR69 text):
--   BEGIN;
--   ALTER POLICY tc_read_brokerage_contacts ON public.contacts
--     USING ((brokerage_id = current_user_brokerage_id()) AND (EXISTS ( SELECT 1 FROM users WHERE ((users.id = auth.uid()) AND (users.user_type = ANY (ARRAY['tc'::text, 'transaction_coordinator'::text]))))));
--   ALTER POLICY broker_read_brokerage_contacts ON public.contacts
--     USING (((( SELECT users.user_type FROM users WHERE (users.id = auth.uid())) = ANY (ARRAY['broker'::text, 'broker_owner'::text])) AND (brokerage_id = ( SELECT users.brokerage_id FROM users WHERE (users.id = auth.uid())))));
--   ALTER POLICY broker_update_brokerage_contacts ON public.contacts
--     USING (((( SELECT users.user_type FROM users WHERE (users.id = auth.uid())) = ANY (ARRAY['broker'::text, 'broker_owner'::text])) AND (brokerage_id = ( SELECT users.brokerage_id FROM users WHERE (users.id = auth.uid())))));
--   -- LR69 read broker_update_brokerage_contacts with NO WITH CHECK (it fell back to USING). ALTER POLICY cannot remove a WITH CHECK,
--   -- so the exact inverse drops and recreates it:
--   DROP POLICY broker_update_brokerage_contacts ON public.contacts;
--   CREATE POLICY broker_update_brokerage_contacts ON public.contacts AS PERMISSIVE FOR UPDATE TO public
--     USING (((( SELECT users.user_type FROM users WHERE (users.id = auth.uid())) = ANY (ARRAY['broker'::text, 'broker_owner'::text])) AND (brokerage_id = ( SELECT users.brokerage_id FROM users WHERE (users.id = auth.uid())))));
--   ALTER POLICY broker_delete_brokerage_contacts ON public.contacts
--     USING (((( SELECT users.user_type FROM users WHERE (users.id = auth.uid())) = ANY (ARRAY['broker'::text, 'broker_owner'::text])) AND (brokerage_id = ( SELECT users.brokerage_id FROM users WHERE (users.id = auth.uid())))));
--   DROP FUNCTION IF EXISTS public.broker_office_reaches_contact(uuid, uuid, uuid, uuid);
--   COMMIT;
