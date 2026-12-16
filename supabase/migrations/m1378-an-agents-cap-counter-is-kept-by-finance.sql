-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025845 m1378_an_agents_cap_counter_is_kept_by_finance; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §8). — Wave 159
--
-- m1378 — AN AGENT'S CAP COUNTER IS KEPT BY FINANCE, NOT BY THE AGENT OR THEIR TEAM LEAD (R2A-02).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1378". No lane and no integrator applies it.
--
-- WHAT IS TRUE TODAY. LIVE READ 2026-12-07T21:20:09Z (pg_policies), 21:20:43Z (column grants), 21:20:56Z (table grants,
-- triggers, RLS flags), 21:21:14Z (row count), 21:25:42Z (fingerprints); lane 159B2.
--   - agent_cap_tracking_tenant_insert and _tenant_update admit, beside the finance seat, `agent_id = current_user_agent_id()`
--     (the agent's own cap row) and a row whose agent is on the caller's led team. _tenant_delete admits the team lead.
--   - anon and authenticated hold table INSERT, UPDATE and DELETE (so every column, cap_amount and cap_paid_to_date included).
--     No trigger. RLS enabled, not forced. 4 rows.
--   - The sink: lib/kernel/financial.ts createCommissionRecord reads cap_amount and cap_paid_to_date; once the cap reads as met
--     the agent is paid the brokerage's share. An agent who PATCHes their own row through PostgREST raises their own payout.
--   - Fingerprints (md5 of policyname||cmd||qual||with_check):
--       agent_cap_tracking_tenant_delete  53b576d0cff3e0190c77fd0baea3a5ce
--       agent_cap_tracking_tenant_insert  abeecf06da9f65b6e1d0ce10824147b7
--       agent_cap_tracking_tenant_select  8db1e5cb68fe17f5e420414345e0d7c2   (NOT changed)
--       agent_cap_tracking_tenant_update  c3cefeb95580ce09ad09c7e0b358ee4d
--
-- WHAT THIS CHANGES (policies keep their names, commands and roles; no row moves):
--   - INSERT, UPDATE and DELETE are the brokerage's finance seat only: is_brokerage_finance_admin() (admin, broker,
--     broker_admin, broker_owner, the same seats by user_role_assignments, and the principal team lead of a one-team tenant —
--     CLAUDE.md §4's finance tier, BROKERAGE_FINANCE_ADMIN_USER_TYPES). The agent arm and the led-team arm are removed.
--   - WITH CHECK also requires the row's agent to be an agent of the writer's own tenant, so a row cannot be pointed at
--     another tenant's agent.
--   - anon loses INSERT, UPDATE and DELETE outright (no signed-out caller has any business writing a cap).
--   - authenticated KEEPS its table grants. Every signed-in seat is the one database role `authenticated`, so a column REVOKE
--     would bind the finance seat too; the per-seat rule is the policy.
--   - SELECT is unchanged: the agent and team lead still READ the cap (commission amounts are shown to the agent and the team
--     lead, CLAUDE.md §5).
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'agent_cap_tracking' ORDER BY 1;          -- the four fingerprints above
--   SELECT has_table_privilege('anon', 'public.agent_cap_tracking', 'UPDATE');             -- true
--   SELECT count(*) FROM public.agent_cap_tracking;                                         -- 4 (record it)
-- AFTER readback:
--   - POSITIVE: the same fingerprint SELECT shows _select unchanged; the three changed policies' text names
--     is_brokerage_finance_admin() and NOT current_user_agent_id() or current_user_led_team_id();
--     has_table_privilege('authenticated', 'public.agent_cap_tracking', 'UPDATE') is still true; the row count is the BEFORE one.
--   - NEGATIVE: has_table_privilege('anon', 'public.agent_cap_tracking', 'UPDATE') is false; in a non-production branch,
--     signed in as an agent, PATCH /rest/v1/agent_cap_tracking?agent_id=eq.<own agent id> {"cap_paid_to_date": 999999}
--     returns 200 with [] (zero rows matched — row security refused), and the same as a team lead on a member's row.
-- ROLLBACK (exact; restores the 2026-12-07 text):
--   BEGIN;
--   ALTER POLICY agent_cap_tracking_tenant_insert ON public.agent_cap_tracking
--     WITH CHECK ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id())) OR ((agent_id IS NOT NULL) AND (agent_team_id(agent_id) IS NOT NULL) AND (agent_team_id(agent_id) = current_user_led_team_id()))))));
--   ALTER POLICY agent_cap_tracking_tenant_update ON public.agent_cap_tracking
--     USING ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id())) OR ((agent_id IS NOT NULL) AND (agent_team_id(agent_id) IS NOT NULL) AND (agent_team_id(agent_id) = current_user_led_team_id()))))))
--     WITH CHECK ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_id = current_user_agent_id())) OR ((agent_id IS NOT NULL) AND (agent_team_id(agent_id) IS NOT NULL) AND (agent_team_id(agent_id) = current_user_led_team_id()))))));
--   ALTER POLICY agent_cap_tracking_tenant_delete ON public.agent_cap_tracking
--     USING ((is_platform_admin() OR (has_brokerage_access(brokerage_id) AND (is_brokerage_finance_admin() OR ((agent_id IS NOT NULL) AND (agent_team_id(agent_id) IS NOT NULL) AND (agent_team_id(agent_id) = current_user_led_team_id()))))));
--   GRANT INSERT, UPDATE, DELETE ON public.agent_cap_tracking TO anon;
--   COMMIT;
--
-- RISK: policy and anon-grant changes only. Writers today (stripped source, lane 159B2): 7 write sites. 6 run on the service
--   client (lib/kernel/financial.ts:1079, :2106, :3249; lib/commission/waterfall/11-validate-persist.ts:928, :948;
--   lib/commission/cap-resolver.ts:616 through app/actions/agents.ts:401 and app/actions/team-branding.ts:1119) and are not
--   judged by row security. ONE runs on the caller's session client: lib/application/transactions.ts:1411
--   (calculateCommissions, through actingWriteContext), which today SWALLOWS a refusal in a try/catch. After this packet an
--   agent or team lead who runs it has their cap update refused and still told nothing — it is registered as code waiting on
--   this packet (lane 159F1 is moving it onto the deal-desk service context).

BEGIN;

ALTER POLICY agent_cap_tracking_tenant_insert ON public.agent_cap_tracking
  WITH CHECK (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin() AND agent_id IN (SELECT a.id FROM public.agents a WHERE a.brokerage_id = current_user_brokerage_id())));

ALTER POLICY agent_cap_tracking_tenant_update ON public.agent_cap_tracking
  USING (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin()))
  WITH CHECK (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin() AND agent_id IN (SELECT a.id FROM public.agents a WHERE a.brokerage_id = current_user_brokerage_id())));

ALTER POLICY agent_cap_tracking_tenant_delete ON public.agent_cap_tracking
  USING (is_platform_admin() OR (has_brokerage_access(brokerage_id) AND is_brokerage_finance_admin()));

REVOKE INSERT, UPDATE, DELETE ON public.agent_cap_tracking FROM anon;

COMMIT;
