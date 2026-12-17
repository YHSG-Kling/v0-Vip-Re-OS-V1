-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216030349 m1385_a_campaign_is_changed_by_its_owner_or_its_approver; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §17). — Wave 159
--
-- m1385 — AN EMAIL CAMPAIGN IS CHANGED OR DELETED ONLY BY ITS OWNER OR THE SEATS THAT OVERSEE THEM (R2D-02).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1385". No lane and no integrator applies it.
--
-- WHAT IS TRUE TODAY. LIVE READ 2026-12-07T21:20:19Z (pg_policies), 21:20:43Z (column grants), 21:20:56Z (table grants,
-- triggers), 21:21:14Z (row counts), 21:25:04Z (CHECKs), 21:25:25Z (FKs), 21:25:42Z (fingerprints); lane 159B2.
--   - email_campaigns_tenant_update and _tenant_delete: (brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())
--     — no seat, no owner. _tenant_insert adds is_tenant_staff_seat(); _tenant_select is tenant-only (NOT changed here).
--   - anon and authenticated hold table INSERT/UPDATE/DELETE on all 27 columns, status and approval_status included. No trigger.
--     0 rows; 0 rows with brokerage_id NULL.
--   - So any seat of the tenant — another agent, an ISA, a contact or vendor seat — can PATCH another agent's campaign
--     (status='scheduled', approval_status='approved', content) or DELETE it through PostgREST, around the lane 159A3 code gates
--     in app/actions/email-campaigns.ts; lib/marketing/email-campaign-sender.ts then sends to that agent's audience. A row with
--     no tenant can be changed by every tenant.
--   - Fingerprints:
--       email_campaigns_tenant_delete  9d565a7d4cc28f9ab97b3f74661b2c7c
--       email_campaigns_tenant_insert  df9bcb9bf09ee947ce8836de79b028d6   (NOT changed)
--       email_campaigns_tenant_select  866e8e874e142aca9c548422d4af52de   (NOT changed)
--       email_campaigns_tenant_update  58066b8ec92bc3def093a294fbc07da7
--
-- WHAT THIS CHANGES (both policies keep names, commands and roles):
--   - USING and WITH CHECK of _tenant_update, and USING of _tenant_delete, become: the row's tenant is the caller's (the
--     brokerage_id IS NULL arm goes — 0 such rows), the caller is a staff seat (is_tenant_staff_seat()) and is one of
--       - the campaign's owner: agent_id = current_user_agent_id(), or created_by = auth.uid();
--       - the tenant's broker tier (broker, broker_owner, broker_admin, admin) — the oversight lib/auth/agent-work-oversight.ts
--         assertOverseesAgentWork gives them;
--       - the team lead of the campaign agent's team;
--       - anyone of the tenant's staff for a campaign with no agent (a tenant-wide campaign).
--   - The approval DECISION stays in code (lib/kernel/approval-authority.ts approverFor / permittedApproversInReach decides
--     who may approve, including the owner — C5). A compliance officer's decision already runs on the service client
--     (withComplianceWrite) and is unaffected. This packet does NOT add a trigger on approval_status: the database has no
--     mirror of approverFor, and a second resolver would be a second vocabulary (CLAUDE.md §6).
--   - anon loses INSERT, UPDATE and DELETE.
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'email_campaigns' ORDER BY 1;                -- the four fingerprints above
--   SELECT count(*), count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.email_campaigns;   -- 0, 0 (record it)
-- AFTER readback:
--   - POSITIVE: _insert and _select unchanged; _update and _delete name current_user_agent_id() and is_tenant_staff_seat() and
--     no longer `brokerage_id IS NULL`; in a non-production branch the owner agent edits, schedules and deletes their own
--     campaign, and the broker does the same for an agent's campaign.
--   - NEGATIVE: has_table_privilege('anon', 'public.email_campaigns', 'UPDATE') is false; signed in as agent B (not on agent A's
--     team), PATCH /rest/v1/email_campaigns?id=eq.<A's campaign> {"status":"scheduled","approval_status":"approved"} returns []
--     and DELETE returns []; the same as an ISA and as a contact seat.
-- ROLLBACK (exact; restores the 2026-12-07 text):
--   BEGIN;
--   ALTER POLICY email_campaigns_tenant_update ON public.email_campaigns
--     USING (((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())))
--     WITH CHECK (((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())));
--   ALTER POLICY email_campaigns_tenant_delete ON public.email_campaigns
--     USING (((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())));
--   GRANT INSERT, UPDATE, DELETE ON public.email_campaigns TO anon;
--   COMMIT;
--
-- RISK: 0 rows today. Writers (stripped source, lane 159B2): 21 write sites; 16 on the service client or a caller-supplied
--   client that defaults to it (the sender ×8, the orchestrator ×2, engagement roll-up, provider fan-out, the compliance
--   decision :396, the send door :650, lib/kernel/content-creators.ts:892 and lib/kernel/marketing-bench.ts:109 — both
--   INSERTs, whose policy this packet does not change), not judged. 5 on the caller's session client in app/actions/email-campaigns.ts: updateEmailCampaign :427, deleteEmailCampaign
--   :478, scheduleEmailCampaign :758, prepareListingEmailCampaign :968 (insert, unchanged policy) and :1018 (its own new row).
--   Registered as code waiting on this packet:
--     - updateEmailCampaign :427 when the deciding seat is an approver granted by the roster who is neither owner, broker tier
--       nor team lead: refused (returns "Update was refused"). The decision write must move to the service client, as the
--       compliance branch already does.
--     - deleteEmailCampaign :478 and scheduleEmailCampaign :758 check the tenant only and do not count the rows they changed:
--       after this packet a non-overseer's delete or schedule matches 0 rows and the door still reports success (CLAUDE.md §3).
--       Each must .select() and treat 0 rows as refused, and check work reach as updateEmailCampaign does.

BEGIN;

ALTER POLICY email_campaigns_tenant_update ON public.email_campaigns
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat() AND (agent_id IS NULL OR (agent_id = current_user_agent_id()) OR created_by = auth.uid() OR current_user_type() = ANY (ARRAY['broker', 'broker_owner', 'broker_admin', 'admin']) OR (current_user_led_team_id() IS NOT NULL AND agent_team_id(agent_id) = current_user_led_team_id())))
  WITH CHECK (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat() AND (agent_id IS NULL OR agent_id IN (SELECT a.id FROM public.agents a WHERE a.brokerage_id = current_user_brokerage_id())) AND (agent_id IS NULL OR (agent_id = current_user_agent_id()) OR created_by = auth.uid() OR current_user_type() = ANY (ARRAY['broker', 'broker_owner', 'broker_admin', 'admin']) OR (current_user_led_team_id() IS NOT NULL AND agent_team_id(agent_id) = current_user_led_team_id())));

ALTER POLICY email_campaigns_tenant_delete ON public.email_campaigns
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat() AND (agent_id IS NULL OR (agent_id = current_user_agent_id()) OR created_by = auth.uid() OR current_user_type() = ANY (ARRAY['broker', 'broker_owner', 'broker_admin', 'admin']) OR (current_user_led_team_id() IS NOT NULL AND agent_team_id(agent_id) = current_user_led_team_id())));

REVOKE INSERT, UPDATE, DELETE ON public.email_campaigns FROM anon;

COMMIT;
