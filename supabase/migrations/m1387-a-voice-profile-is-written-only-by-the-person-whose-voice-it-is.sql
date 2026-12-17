-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025851 m1387_a_voice_profile_is_written_only_by_the_person_whose_voice_it_is; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §9). — Wave 159
--
-- m1387 — A VOICE PROFILE IS WRITTEN ONLY BY THE PERSON WHOSE VOICE IT IS.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1387". No lane and no integrator applies it.
--
-- WHAT IS TRUE TODAY. LIVE READ 2026-12-07T21:35:36Z (policy, grants, triggers, columns, FKs, row count, in one SELECT);
-- lane 159B2.
--   - One policy, avp_brokerage, FOR ALL, roles public: USING and WITH CHECK = (brokerage_id = current_user_brokerage_id()).
--     md5(policyname||cmd||qual||with_check) = bafdd57af2678d670f10b3e2c91f5525.
--   - anon and authenticated hold INSERT, SELECT, UPDATE, DELETE (and TRUNCATE, REFERENCES, TRIGGER). No trigger. RLS enabled,
--     not forced. agent_id → agents(id) ON DELETE CASCADE. 0 rows.
--   - So ANY seat of the tenant — another agent, an ISA, a contact or vendor seat — can insert, change or delete another
--     agent's voice profile, elevenlabs_voice_id and D-ID avatar included. Confirmed sink: app/api/elevenlabs/voice-clone/route.ts
--     writes the profile on the caller's session client, then lib/voice/sync-voice-id.ts copies the voice id onto that agent's
--     agents.voice_id on the service client — the next calls and videos speak in a voice the agent never gave.
--
-- WHAT THIS CHANGES. A policy's command cannot be altered, so avp_brokerage is dropped and re-created FOR SELECT, and the writes
-- get their own three policies:
--   - avp_brokerage FOR SELECT: the row's tenant AND (a staff seat — is_tenant_staff_seat(): agent, isa, tc, team_lead, broker,
--     broker_admin, broker_owner, admin, compliance_officer, title_agent, support, superadmin — the seats whose video studio,
--     podcast, onboarding and manager pages read the profile; OR a contact seat reading ITS OWN agent's profile, which the
--     contact portal layout does (app/portal/[contactId]/layout.tsx reads did_photo_url / did_video_url / did_avatar_id of the
--     contact's agent on the session client). A vendor seat, or a contact seat reading another agent, reads nothing.
--   - avp_own_insert / avp_own_update / avp_own_delete: is_platform_admin() OR (the row's tenant AND
--     agent_id = current_user_agent_id()). WITH CHECK keeps the row on the writer's own agent and own tenant, so it cannot be
--     moved to another agent or tenant.
--   - anon loses INSERT, UPDATE and DELETE. authenticated keeps its grants (one role for every seat; the policy is the rule).
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, cmd, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'agent_voice_profiles' ORDER BY 1;   -- avp_brokerage ALL bafdd57af2678d670f10b3e2c91f5525
--   SELECT count(*) FROM public.agent_voice_profiles;                                     -- 0 (record it)
-- AFTER readback:
--   - POSITIVE: four policies — avp_brokerage cmd SELECT naming is_tenant_staff_seat() and contact_user_id; avp_own_insert,
--     avp_own_update, avp_own_delete naming current_user_agent_id(); has_table_privilege('authenticated',
--     'public.agent_voice_profiles', 'UPDATE') still true; in a non-production branch an agent creates, updates and sets default
--     on THEIR OWN profile, and the D-ID cron / rehost sweep (service client) still update rows.
--   - NEGATIVE: has_table_privilege('anon', 'public.agent_voice_profiles', 'UPDATE') is false; signed in as agent B,
--     PATCH /rest/v1/agent_voice_profiles?agent_id=eq.<agent A> {"elevenlabs_voice_id":"x"} returns [] and
--     POST {"agent_id":"<agent A>","brokerage_id":"<tenant>", ...} is refused 42501; signed in as a vendor seat, GET returns [].
-- ROLLBACK (exact; restores the 2026-12-07 text):
--   BEGIN;
--   DROP POLICY IF EXISTS avp_own_delete ON public.agent_voice_profiles;
--   DROP POLICY IF EXISTS avp_own_update ON public.agent_voice_profiles;
--   DROP POLICY IF EXISTS avp_own_insert ON public.agent_voice_profiles;
--   DROP POLICY IF EXISTS avp_brokerage ON public.agent_voice_profiles;
--   CREATE POLICY avp_brokerage ON public.agent_voice_profiles FOR ALL TO public
--     USING ((brokerage_id = current_user_brokerage_id()))
--     WITH CHECK ((brokerage_id = current_user_brokerage_id()));
--   GRANT INSERT, UPDATE, DELETE ON public.agent_voice_profiles TO anon;
--   COMMIT;
--
-- RISK: 0 rows today. Writers (stripped source, lane 159B2): 16 write sites; 6 on the service client (the D-ID agent sync
--   cron, lib/did/agents.ts, the rehost sweep ×2, lib/voice/voice-clone-training.ts, lib/did/avatar-completion.ts through the
--   D-ID webhook and poll cron), not judged. 10 on the caller's session client. Writing the caller's OWN profile keeps working:
--   app/actions/agent-settings.ts updateAgentSettings (:123, :124) and app/api/agent/update-video-profile/route.ts (:58) key
--   the row by the caller's own agent. Newly refused for any caller who is not that agent — registered as code waiting on this
--   packet:
--     - app/api/elevenlabs/voice-clone/route.ts POST (:302) — by profile id from the request; lane 159F4 is fixing it in code.
--     - app/actions/video-voice.ts createVoiceProfile (:195, :211), updateVoiceProfileSamples (:284), setDefaultVoiceProfile
--       (:360, :366) and startVoiceCloneTraining (:473) take the agentId / profileId from the caller and check the tenant only.
--       Each must bind to the caller's own agent (or say in words why a broker acts for an agent) and count the rows it changed.

BEGIN;

DROP POLICY avp_brokerage ON public.agent_voice_profiles;
CREATE POLICY avp_brokerage ON public.agent_voice_profiles FOR SELECT TO public
  USING (brokerage_id = current_user_brokerage_id() AND (is_tenant_staff_seat() OR agent_id IN (SELECT c.agent_id FROM public.contacts c WHERE c.contact_user_id = auth.uid())));

CREATE POLICY avp_own_insert ON public.agent_voice_profiles FOR INSERT TO authenticated
  WITH CHECK (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND agent_id = current_user_agent_id()));

CREATE POLICY avp_own_update ON public.agent_voice_profiles FOR UPDATE TO authenticated
  USING (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND agent_id = current_user_agent_id()))
  WITH CHECK (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND agent_id = current_user_agent_id()));

CREATE POLICY avp_own_delete ON public.agent_voice_profiles FOR DELETE TO authenticated
  USING (is_platform_admin() OR (brokerage_id = current_user_brokerage_id() AND agent_id = current_user_agent_id()));

REVOKE INSERT, UPDATE, DELETE ON public.agent_voice_profiles FROM anon;

COMMIT;
