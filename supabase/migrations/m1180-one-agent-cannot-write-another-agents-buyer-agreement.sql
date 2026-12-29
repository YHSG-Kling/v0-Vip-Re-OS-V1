-- APPLIED LIVE 2026-11-30 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 157, lane 157R.1) — applied by the integrator (ALTER POLICY bba_tenant_write only — same user types, an agent or team-lead seat narrowed to its own agreements or its own team; the table held 0 rows; read back: USING equals WITH CHECK, three policies on the table).
--
-- m1180 — ONE AGENT CANNOT WRITE (AND SO CANNOT CANCEL) ANOTHER AGENT'S BUYER AGREEMENT (owner ruling D10, 2026-11-30: "One agent
-- cannot cancel another agent's buyer agreement; legally authorized agent/parties/oversight only").
--
-- THE DOOR: the server action app/actions/buyer-broker-agreements.ts cancelBBAAction is now gated in app code (lib/buyer-broker/gate.ts
-- decideBuyerAgreementCancelAuthority). But the table is ALSO writable straight through PostgREST with a signed-in seat's own token:
-- bba_tenant_write (last altered by m781) admits UPDATE/INSERT for ANY seat typed agent or team_lead in the tenant, on ANY row of the
-- tenant — so an agent could PATCH a colleague's agreement to status 'cancelled' with no app code in the way. This narrows exactly the
-- two seat arms that were too wide; the oversight arm (broker, broker_admin, admin) and the tenant predicate are unchanged.
--
-- AFTER: a row is writable by
--   · broker / broker_admin / admin of the tenant (unchanged — brokerage oversight);
--   · an agent / team_lead seat ONLY on a row whose agent_id is their own agents.id (public.current_user_agent_id()), or whose agent
--     is on the team they LEAD (public.agent_team_id(agent_id) = public.current_user_led_team_id() — the team FACT, m431/m473).
-- Every product writer uses the SERVICE client (createBBADraftAction, the signing dispatch, the e-sign webhook finalize-packet, the
-- voice intake), which this policy does not touch.
--
-- Live definition NOT re-read in this lane (no database access in a lane — common brief §1.5): the USING / WITH CHECK below are
-- m781's, narrowed. The policy's command (ALL vs UPDATE) is whatever the live policy carries; ALTER POLICY keeps it.
-- BLIND SPOT: public.current_user_agent_id() takes ONE agents row per user (LIMIT 1); a user with two agents rows writes only one's.
-- Rollback (owner SQL): re-run m781's ALTER POLICY bba_tenant_write statement verbatim.

ALTER POLICY bba_tenant_write ON public.buyer_broker_agreements
  USING (
    (brokerage_id = public.current_user_brokerage_id())
    AND (
      (public.current_user_type() = ANY (ARRAY['broker'::text, 'broker_admin'::text, 'admin'::text]))
      OR (
        (public.current_user_type() = ANY (ARRAY['team_lead'::text, 'agent'::text]))
        AND (
          agent_id = public.current_user_agent_id()
          OR (public.current_user_led_team_id() IS NOT NULL AND public.agent_team_id(agent_id) = public.current_user_led_team_id())
        )
      )
    )
  )
  WITH CHECK (
    (brokerage_id = public.current_user_brokerage_id())
    AND (
      (public.current_user_type() = ANY (ARRAY['broker'::text, 'broker_admin'::text, 'admin'::text]))
      OR (
        (public.current_user_type() = ANY (ARRAY['team_lead'::text, 'agent'::text]))
        AND (
          agent_id = public.current_user_agent_id()
          OR (public.current_user_led_team_id() IS NOT NULL AND public.agent_team_id(agent_id) = public.current_user_led_team_id())
        )
      )
    )
  );

COMMENT ON POLICY bba_tenant_write ON public.buyer_broker_agreements IS
  'm1180 (wave 157, ruling D10): oversight (broker/broker_admin/admin) writes any row of its tenant; an agent/team_lead seat writes only its own agreements or those of an agent on the team it leads. One agent cannot cancel another agent''s buyer agreement.';
