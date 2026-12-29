-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- round QZ, lane QM2
-- m1510 — A ROSTER ROW LEFT BEHIND BY A TEAM MOVE IS ENDED, NOT DELETED, AND ITS SPLIT TERMS ARE KEPT.
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane and no integrator
-- applies it. One transaction. Independent of every other packet; it complements m1465 (the team lead's contact policy).
-- Step 0 refuses the whole packet, changing nothing, when a column it reads is missing.
--
-- WHY. public.team_members is the commission roster: each row carries split_percent and source_of_funds. Before wave 159 round QZ,
-- the three team writers (app/actions/admin/agent-profile.ts, lib/kernel/users.ts assignUserToTeam and
-- app/actions/admin/update-user.ts) moved users.team_id and agents.team_id and LEFT the old team's roster row active.
-- lib/kernel/sponsor-conversion.ts moved a person to another brokerage and left their old tenant's roster row active too, and
-- lib/agents/agent-deactivation.ts switched an agent off and left their roster rows active.
-- The code now ends that row in the same action (lib/kernel/tenant-creation.ts moveSeatToTeam, sponsor-conversion's
-- team_members step, and executeAgentDeactivation's). Rows left behind BEFORE that change are still active, and these
-- readers keep giving the OLD team's lead reach through them:
--   · public.agent_team_id() and public.resolve_team_id() (m431): the membership step wins when users.team_id is NULL;
--   · lib/kernel/approval-authority.ts approverFor: the old lead stays a permitted approver of the agent's work;
--   · app/actions/admin/team-members.ts: the old team's member list still shows the agent with live split terms.
--
-- WHAT IS ENDED. This is the same rule the code applies: a row is stale when its person is on ANOTHER team now, or has left.
-- It covers an ACTIVE row (is_active = true) when any of these holds:
--   (s1) the agent row is gone from the row's tenant (no agents row with that id in that brokerage);
--   (s2) the agent's person now belongs to ANOTHER tenant (users.brokerage_id is set and differs);
--   (s3) the agent's person leads a live team of the row's tenant, and the row's team is not one of them (the lead link wins);
--   (s4) the agent's person leads no live team of the tenant, and users.team_id names ANOTHER team;
--   (s5) the agent row is switched off (agents.is_active = false) — the agent left, or stopped producing.
-- "Ended" means exactly what removeTeamMember and moveSeatToTeam write: is_active = false, and effective_to = today (or the
-- earlier date already there). Nothing is deleted. split_percent, source_of_funds, role and effective_from are untouched, so
-- the commission history on the row stays readable.
--
-- NOT ENDED. These are left for the owner and listed by BEFORE query 3:
--   · an active row whose person has users.team_id NULL and leads no team. That is a roster-only membership:
--     app/actions/admin/team-members.ts addTeamMember writes exactly that, and it is the precedence's third step;
--   · an active row on a soft-deleted team;
--   · an active row left behind by an ADOPTION: its team and its agent both moved to the adopting brokerage
--     (lib/kernel/brokerage-transfer.ts moves teams as a unit and does not move team_members). That row is the team's live
--     roster sitting in the wrong tenant, not a stale membership; whether it moves is the owner's call (BEFORE query 3b).
--
-- ROLLBACK EVIDENCE: every row this packet ends is first copied into public.team_members_ended_by_m1510. That table is for
-- the service role only: row security is on, it has no policy, and anon and authenticated hold no privilege on it. No code
-- names it. The rollback restores exactly those rows.
--
-- BEFORE (the owner runs these; STOP and send the output back if a count is not what you expect):
--   1. How many active rows each rule would end (read only):
--      WITH c AS (
--        SELECT tm.id,
--               CASE WHEN rt.brokerage_id IS DISTINCT FROM tm.brokerage_id AND rt.brokerage_id = ra.brokerage_id THEN NULL
--                    WHEN a.id IS NULL THEN 's1_agent_gone_from_tenant'
--                    WHEN u.brokerage_id IS NOT NULL AND u.brokerage_id <> tm.brokerage_id THEN 's2_person_left_tenant'
--                    WHEN a.is_active = false THEN 's5_agent_switched_off'
--                    WHEN led.any_led AND NOT led.leads_row_team THEN 's3_leads_another_team'
--                    WHEN NOT led.any_led AND u.team_id IS NOT NULL AND u.team_id <> tm.team_id THEN 's4_on_another_team'
--               END AS reason
--          FROM public.team_members tm
--          LEFT JOIN public.teams rt ON rt.id = tm.team_id
--          LEFT JOIN public.agents ra ON ra.id = tm.agent_id
--          LEFT JOIN public.agents a ON a.id = tm.agent_id AND a.brokerage_id = tm.brokerage_id
--          LEFT JOIN public.users u ON u.id = a.user_id
--          LEFT JOIN LATERAL (SELECT COALESCE(bool_or(true), false) AS any_led, COALESCE(bool_or(t.id = tm.team_id), false) AS leads_row_team
--                               FROM public.teams t
--                              WHERE u.id IS NOT NULL AND t.team_lead_id = u.id AND t.deleted_at IS NULL AND t.brokerage_id = tm.brokerage_id) led ON true
--         WHERE tm.is_active = true)
--      SELECT reason, count(*) FROM c WHERE reason IS NOT NULL GROUP BY reason ORDER BY reason;
--   2. SELECT count(*) FROM public.team_members WHERE is_active = true;                       -- record it
--   3. The rows left for the owner (read only):
--      SELECT tm.id, tm.brokerage_id, tm.team_id, tm.agent_id, t.deleted_at IS NOT NULL AS team_deleted
--        FROM public.team_members tm
--        JOIN public.agents a ON a.id = tm.agent_id AND a.brokerage_id = tm.brokerage_id
--        LEFT JOIN public.users u ON u.id = a.user_id
--        LEFT JOIN public.teams t ON t.id = tm.team_id
--       WHERE tm.is_active = true
--         AND (t.deleted_at IS NOT NULL
--              OR (u.team_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.teams l WHERE l.team_lead_id = u.id AND l.deleted_at IS NULL AND l.brokerage_id = tm.brokerage_id)));
--   3b. The rows left behind by an adoption (read only; not ended):
--      SELECT tm.id, tm.brokerage_id AS row_tenant, rt.brokerage_id AS team_now_in, tm.team_id, tm.agent_id
--        FROM public.team_members tm
--        JOIN public.teams rt ON rt.id = tm.team_id
--        JOIN public.agents ra ON ra.id = tm.agent_id
--       WHERE tm.is_active = true AND rt.brokerage_id <> tm.brokerage_id AND rt.brokerage_id = ra.brokerage_id;
--   4. SELECT to_regclass('public.team_members_ended_by_m1510');                                -- NULL (or the table from a
--      previous run of this packet, which is idempotent)

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'team_members'
        AND column_name IN ('id', 'brokerage_id', 'team_id', 'agent_id', 'is_active', 'effective_to', 'split_percent')) <> 7 THEN
    RAISE EXCEPTION 'm1510 refused: public.team_members does not carry the columns this packet reads.';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'agents'
        AND column_name IN ('id', 'brokerage_id', 'user_id', 'is_active')) <> 4 THEN
    RAISE EXCEPTION 'm1510 refused: public.agents does not carry the columns this packet reads.';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users'
        AND column_name IN ('brokerage_id', 'team_id')) <> 2 THEN
    RAISE EXCEPTION 'm1510 refused: public.users.brokerage_id / team_id are missing.';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'teams'
        AND column_name IN ('team_lead_id', 'deleted_at', 'brokerage_id')) <> 3 THEN
    RAISE EXCEPTION 'm1510 refused: public.teams.team_lead_id / deleted_at / brokerage_id are missing.';
  END IF;
END $$;

BEGIN;

CREATE TABLE IF NOT EXISTS public.team_members_ended_by_m1510 (
  team_member_id      uuid PRIMARY KEY,
  brokerage_id        uuid,
  team_id             uuid,
  agent_id            uuid,
  effective_to_before date,
  split_percent_before numeric,
  reason              text NOT NULL,
  ended_at            timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.team_members_ended_by_m1510 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_members_ended_by_m1510 FROM anon, authenticated;

WITH c AS (
  SELECT tm.id, tm.brokerage_id, tm.team_id, tm.agent_id, tm.effective_to, tm.split_percent,
         CASE WHEN rt.brokerage_id IS DISTINCT FROM tm.brokerage_id AND rt.brokerage_id = ra.brokerage_id THEN NULL
              WHEN a.id IS NULL THEN 's1_agent_gone_from_tenant'
              WHEN u.brokerage_id IS NOT NULL AND u.brokerage_id <> tm.brokerage_id THEN 's2_person_left_tenant'
              WHEN a.is_active = false THEN 's5_agent_switched_off'
              WHEN led.any_led AND NOT led.leads_row_team THEN 's3_leads_another_team'
              WHEN NOT led.any_led AND u.team_id IS NOT NULL AND u.team_id <> tm.team_id THEN 's4_on_another_team'
         END AS reason
    FROM public.team_members tm
    LEFT JOIN public.teams rt ON rt.id = tm.team_id
    LEFT JOIN public.agents ra ON ra.id = tm.agent_id
    LEFT JOIN public.agents a ON a.id = tm.agent_id AND a.brokerage_id = tm.brokerage_id
    LEFT JOIN public.users u ON u.id = a.user_id
    LEFT JOIN LATERAL (SELECT COALESCE(bool_or(true), false) AS any_led, COALESCE(bool_or(t.id = tm.team_id), false) AS leads_row_team
                         FROM public.teams t
                        WHERE u.id IS NOT NULL AND t.team_lead_id = u.id AND t.deleted_at IS NULL AND t.brokerage_id = tm.brokerage_id) led ON true
   WHERE tm.is_active = true
), saved AS (
  INSERT INTO public.team_members_ended_by_m1510 (team_member_id, brokerage_id, team_id, agent_id, effective_to_before, split_percent_before, reason)
  SELECT id, brokerage_id, team_id, agent_id, effective_to, split_percent, reason FROM c WHERE reason IS NOT NULL
  ON CONFLICT (team_member_id) DO NOTHING
  RETURNING team_member_id
)
UPDATE public.team_members tm
   SET is_active = false,
       effective_to = LEAST(COALESCE(tm.effective_to, CURRENT_DATE), CURRENT_DATE)
  FROM saved
 WHERE tm.id = saved.team_member_id
   AND tm.is_active = true;

COMMIT;

-- AFTER (the owner runs these):
--   Positive:
--     a. SELECT reason, count(*) FROM public.team_members_ended_by_m1510 GROUP BY reason ORDER BY reason;
--        → the same counts as BEFORE query 1.
--     b. SELECT count(*) FROM public.team_members tm JOIN public.team_members_ended_by_m1510 e ON e.team_member_id = tm.id
--         WHERE tm.is_active = false;                                                       → the total of (a)
--     c. The split terms are kept: SELECT count(*) FROM public.team_members tm JOIN public.team_members_ended_by_m1510 e
--         ON e.team_member_id = tm.id WHERE tm.split_percent IS DISTINCT FROM e.split_percent_before;   → 0
--     d. The roster-only rows of BEFORE query 3 and the adopted rows of 3b are still active (run both again: the same rows).
--   Negative:
--     e. BEFORE query 1 again → 0 rows (no active stale row is left).
--     f. No ended row of a working agent still steers the precedence to its old team:
--        SELECT count(*) FROM public.team_members_ended_by_m1510 e WHERE e.agent_id IS NOT NULL AND e.reason <> 's5_agent_switched_off'
--           AND public.agent_team_id(e.agent_id) = e.team_id;
--        → 0  (an s5 row's agent is switched off: its team columns are history, and its reach ended with the agent row.)
--     g. The evidence table is closed to sessions:
--        SELECT relrowsecurity FROM pg_class WHERE oid = 'public.team_members_ended_by_m1510'::regclass;          → true
--        SELECT has_table_privilege('authenticated', 'public.team_members_ended_by_m1510', 'SELECT'),
--               has_table_privilege('anon', 'public.team_members_ended_by_m1510', 'SELECT');                    → false, false
--   BEFORE query 2 minus (a)'s total = SELECT count(*) FROM public.team_members WHERE is_active = true.
--   Then the integrator regenerates scripts/live-tables.ts and the schema snapshot (one new service-only table). No CHECK is added.
--
-- ROLLBACK (exact; re-opens the old reach the rows carried, so run it only to undo this packet):
--   BEGIN;
--   UPDATE public.team_members tm
--      SET is_active = true, effective_to = e.effective_to_before
--     FROM public.team_members_ended_by_m1510 e
--    WHERE e.team_member_id = tm.id AND tm.is_active = false;
--   DROP TABLE IF EXISTS public.team_members_ended_by_m1510;
--   COMMIT;
--   The code keeps ending a roster row on every NEW move whether or not this packet is applied.
--
-- RETIRING THE EVIDENCE: once the owner is satisfied (90 days is enough), DROP TABLE public.team_members_ended_by_m1510; the
-- ended rows stay ended. After that drop, no rollback is possible.
--
-- BLIND SPOTS (published): a person on two tenants' rosters is judged per row against users.brokerage_id, which names one
-- tenant. A roster-only membership (users.team_id NULL) is never judged stale here. An admin can still record a roster row for
-- an agent who is on another team (team-members.ts refuses that for a team lead only). The precedence ignores such a row for
-- reach, but approverFor reads team_members until lane QA's decision-actor selection lands.
