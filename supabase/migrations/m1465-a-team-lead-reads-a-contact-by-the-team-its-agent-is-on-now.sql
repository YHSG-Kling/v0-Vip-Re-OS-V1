-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216032405 m1465_a_team_lead_reads_a_contact_by_the_team_its_agent_is_on_now; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §24). — Wave 159
-- Round Z, lane ZA2 (team transfer: the integrator's two reach defects). The first line is exactly the packet header the admission rule reads (scripts/packet-register.ts HEADER).
-- m1465 — A TEAM LEAD READS A CONTACT BY THE TEAM ITS AGENT IS ON NOW, NOT BY THE TEAM STAMPED ON IT AT CONVERSION.
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
-- APPLY ORDER: after m963 (live since 2026-11-09 — the policy this rewrites) and m431 (public.agent_team_id()). Step 0
-- refuses to run, changing nothing, when either is missing.
--
-- WHAT IS OPEN TODAY (the m963 predicate, read back in docs/operations/WAVE159-LIVE-SECURITY-READBACK.md):
--   contacts.team_lead_read_team_contacts admits a row to a team lead when (a) its team_id is a team they lead, OR (b) its
--   agent_id is an agent whose agents.team_id is a led team (or the lead's own agents row), OR (c) its agent_id has an ACTIVE
--   team_members row on a led team. Two defects follow, both reproduced in memory by test:wave159-za2:
--     1. (a) admits on the STAMP alone. After an agent moves teams, the OLD team's lead still reads every contact the agent
--        had been stamped with, while the app's gate (lib/auth/contact-access.ts) refuses them.
--     2. (c) admits on a STALE roster row. The transfer writers (app/actions/admin/agent-profile.ts, lib/kernel/users.ts
--        assignUserToTeam) set users.team_id and agents.team_id and deliberately leave the old team_members row active (it
--        carries the commission split terms; public.resolve_team_id() puts users.team_id ABOVE it), so the union keeps the
--        old lead's reach.
--   A team_lead seat has no other SELECT policy on contacts, so every session-client read it makes (the CRM list's own
--   browser reads included) follows this predicate.
--
-- THE RULE IS THE CODE'S (lib/auth/lead-visibility.ts teamContactInScope / teamContactOrFilter, over the roster
-- lib/kernel/resolve-user-team.ts resolveTenantAgentTeams — the app twin of public.resolve_team_id()). For a team lead of the
-- contact's tenant, the contact is in reach when ANY of:
--   (p) the caller is the tenant principal (m526 is_tenant_principal_team_lead()) — unchanged: the team IS the tenant;
--   (a) its agent is the lead's OWN agents row (their own book);
--   (b) its agent is on a led team NOW — public.agent_team_id(agent), the ONE precedence rule (you lead it > your own user
--       record > a current team_members row > the agents row);
--   (c) its stamped team_id is a led team AND its agent is not on some OTHER team now (unassigned, on no team, or not an agent
--       of this tenant at all).
-- Everything else: no row. A missing fact is no reach (fail closed). The policy NAME and the tenant pin are kept.
--
-- PERFORMANCE: (a), (b) and (c)'s agent sets are UNCORRELATED subqueries (they read the tenant's agents, never the contact
-- row), so the planner evaluates public.agent_team_id() once per tenant agent per statement — not once per contact row.

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF to_regprocedure('public.agent_team_id(uuid)') IS NULL THEN
    RAISE EXCEPTION 'm1465 refused: public.agent_team_id(uuid) (m431) is not installed.';
  END IF;
  IF to_regprocedure('public.is_tenant_principal_team_lead()') IS NULL THEN
    RAISE EXCEPTION 'm1465 refused: public.is_tenant_principal_team_lead() (m526) is not installed.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'contacts' AND policyname = 'team_lead_read_team_contacts') THEN
    RAISE EXCEPTION 'm1465 refused: contacts.team_lead_read_team_contacts (m963) is not present.';
  END IF;
END $$;

BEGIN;

ALTER POLICY team_lead_read_team_contacts ON public.contacts
  USING (
    (brokerage_id = public.current_user_brokerage_id())
    AND (
      public.is_tenant_principal_team_lead()
      OR (
        -- the team-lead FACT: this person leads at least one live team of this tenant
        EXISTS (
          SELECT 1 FROM public.teams t
           WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL
             AND t.brokerage_id = public.current_user_brokerage_id()
        )
        AND (
          -- (a) the team lead's OWN agents row (their own book)
          agent_id IN (
            SELECT a.id FROM public.agents a
             WHERE a.brokerage_id = public.current_user_brokerage_id() AND a.user_id = auth.uid()
          )
          -- (b) its agent is on a led team NOW (the ONE precedence rule, m431)
          OR agent_id IN (
            SELECT a.id FROM public.agents a
             WHERE a.brokerage_id = public.current_user_brokerage_id()
               AND public.agent_team_id(a.id) IN (
                 SELECT t.id FROM public.teams t
                  WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL
                    AND t.brokerage_id = public.current_user_brokerage_id()
               )
          )
          -- (c) the stamp decides only a contact whose agent is not on another team now
          OR (
            team_id IN (
              SELECT t.id FROM public.teams t
               WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL
                 AND t.brokerage_id = public.current_user_brokerage_id()
            )
            AND (
              agent_id IS NULL
              OR agent_id NOT IN (
                SELECT a.id FROM public.agents a
                 WHERE a.brokerage_id = public.current_user_brokerage_id()
                   AND public.agent_team_id(a.id) IS NOT NULL
                   AND public.agent_team_id(a.id) NOT IN (
                     SELECT t.id FROM public.teams t
                      WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL
                        AND t.brokerage_id = public.current_user_brokerage_id()
                   )
              )
            )
          )
        )
      )
    )
  );

COMMIT;

-- AFTER (the owner runs these):
--   SELECT policyname, regexp_replace(qual, '\s+', ' ', 'g') FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'contacts' AND policyname = 'team_lead_read_team_contacts';
--   → the qual names agent_team_id and is_tenant_principal_team_lead(), and no longer names team_members.
-- PROBES (read-only; each BEGIN … ROLLBACK, scripts/cross-tenant-read-simulator.ts's set_config pattern, on a TEST tenant with
-- two teams T1 (lead L1) and T2 (lead L2) and an agent A whose contact C was stamped team_id = T1):
--   begin;
--   update public.users set team_id = '<T2>' where id = '<A user id>';  update public.agents set team_id = '<T2>' where id = '<A>';
--   -- (leave A's team_members row on T1 ACTIVE — the stale roster row)
--   select set_config('request.jwt.claims', json_build_object('sub', '<L1>', 'role', 'authenticated')::text, true);
--   set local role authenticated;
--   select count(*) from public.contacts where id = '<C>';   -- NEGATIVE: 0 (the old lead, the stamp and the stale row refused)
--   reset role;
--   select set_config('request.jwt.claims', json_build_object('sub', '<L2>', 'role', 'authenticated')::text, true);
--   set local role authenticated;
--   select count(*) from public.contacts where id = '<C>';   -- POSITIVE: 1 (the new lead)
--   rollback;
--   POSITIVE CONTROL (same tenant, no move): L1 reads C (1 row); an UNASSIGNED contact stamped T1 is read by L1 (1) and not by L2 (0).
--
-- ROLLBACK (exact inverse; restores the m963 text):
--   BEGIN;
--   ALTER POLICY team_lead_read_team_contacts ON public.contacts
--     USING (
--       (brokerage_id = public.current_user_brokerage_id())
--       AND (
--         public.is_tenant_principal_team_lead()
--         OR (
--           EXISTS (SELECT 1 FROM public.teams t WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL AND t.brokerage_id = public.current_user_brokerage_id())
--           AND (
--             team_id IN (SELECT t.id FROM public.teams t WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL AND t.brokerage_id = public.current_user_brokerage_id())
--             OR agent_id IN (SELECT a.id FROM public.agents a WHERE a.brokerage_id = public.current_user_brokerage_id()
--                               AND (a.user_id = auth.uid() OR a.team_id IN (SELECT t.id FROM public.teams t WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL AND t.brokerage_id = public.current_user_brokerage_id())))
--             OR agent_id IN (SELECT tm.agent_id FROM public.team_members tm JOIN public.teams t ON t.id = tm.team_id
--                              WHERE t.team_lead_id = auth.uid() AND t.deleted_at IS NULL AND t.brokerage_id = public.current_user_brokerage_id() AND tm.is_active = true)
--           )
--         )
--       )
--     );
--   COMMIT;
--
-- BLIND SPOTS (published): public.resolve_team_id() is not tenant-pinned — its lead link takes any live team the person leads
-- (LIMIT 1, no order) and its membership step also reads the person's OTHER agents rows; the app twin pins all four sources to
-- the tenant and takes the earliest-created led team. They differ only for a person with rows in two tenants.
