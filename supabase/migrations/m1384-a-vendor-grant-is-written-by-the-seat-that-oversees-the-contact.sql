-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216030346 m1384_a_vendor_grant_is_written_by_the_seat_that_oversees_the_contact; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §16). — Wave 159
--
-- m1384 — A VENDOR'S GRANT TO A CONTACT IS WRITTEN ONLY BY THE SEAT THAT OVERSEES THAT CONTACT (R2E-03).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1384". No lane and no integrator applies it.
--
-- WHAT IS TRUE TODAY. LIVE READ 2026-12-07T21:20:19Z (pg_policies), 21:20:43Z (column grants), 21:20:56Z (table grants,
-- triggers), 21:21:14Z (row count), 21:25:04Z (CHECKs), 21:25:25Z (FKs), 21:25:42Z (fingerprints); lane 159B2.
--   - vca_tenant_write is FOR ALL, roles public: (brokerage_id = current_user_brokerage_id()) AND current_user_type() in
--     broker, broker_admin, admin, team_lead, agent — for BOTH USING and WITH CHECK. It never names the contact.
--   - So any agent or team lead of the tenant can REST-insert a grant (scope up to 'financial') for ANY contact of the tenant to
--     any vendor, around app/actions/vendor-contact-access.ts and its assertOverseesAgentWork check (OC-6, OC-2).
--     broker_owner is not even in the list.
--   - vca_tenant_read (staff seats) and vca_vendor_read_own (the vendor's own grants) are the read policies.
--   - anon and authenticated hold table INSERT/UPDATE/DELETE. One trigger, trg_touch_vca (BEFORE UPDATE, stamps updated_at).
--     contact_id → contacts(id) (the PK, not contacts.contact_id). 0 rows.
--   - Fingerprints:
--       vca_tenant_read      9bfc9ed38f155d18bf2539781550864a   (NOT changed)
--       vca_tenant_write     42f17cc1adef3e5fa408bedb6f3834a2
--       vca_vendor_read_own  2b68a86c4393fffbc7b2973ce8f1473e   (NOT changed)
--
-- WHAT THIS CHANGES. vca_tenant_write keeps its name, its command (ALL) and its roles. Its USING and WITH CHECK both become:
-- the row's tenant, AND the row's contact is a contact of the caller's tenant that the caller oversees:
--   - broker, broker_owner, broker_admin, admin: any contact of the tenant (office scope is not in the database yet, R-7);
--   - team_lead: a contact whose agent is on the team they lead, or whose team_id is that team;
--   - agent: a contact whose agent_id is the caller's own agents.id.
-- The deal it names (when it names one) must be a deal of the tenant. compliance_officer, tc, isa, vendor and contact seats
-- write no grant (none did before either, except by the broad list). Reads are unchanged: the staff read and the vendor's own
-- read are separate policies, and USING here narrows only what this ALL policy adds. anon loses INSERT, UPDATE and DELETE.
--
-- BEFORE readback (STOP if any value differs):
--   SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'vendor_contact_assignments' ORDER BY 1;    -- the three fingerprints above
--   SELECT count(*) FROM public.vendor_contact_assignments;                                    -- 0 (record it)
-- AFTER readback:
--   - POSITIVE: vca_tenant_read and vca_vendor_read_own unchanged; vca_tenant_write's qual and with_check name
--     contact_id IN (SELECT c.id FROM public.contacts c …) and current_user_agent_id(); in a non-production branch the
--     vendor-access doors (service client) still grant and revoke, and an agent's REST insert for THEIR OWN contact succeeds.
--   - NEGATIVE: has_table_privilege('anon', 'public.vendor_contact_assignments', 'INSERT') is false; signed in as agent A,
--     POST /rest/v1/vendor_contact_assignments {"contact_id":"<agent B's contact>","vendor_id":"<v>","brokerage_id":"<tenant>",
--     "scope":"financial"} is refused 42501; the same as a compliance officer is refused.
-- ROLLBACK (exact; restores the 2026-12-07 text):
--   BEGIN;
--   ALTER POLICY vca_tenant_write ON public.vendor_contact_assignments
--     USING (((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'broker_admin'::text, 'admin'::text, 'team_lead'::text, 'agent'::text]))))
--     WITH CHECK (((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'broker_admin'::text, 'admin'::text, 'team_lead'::text, 'agent'::text]))));
--   GRANT INSERT, UPDATE, DELETE ON public.vendor_contact_assignments TO anon;
--   COMMIT;
--
-- RISK: none to a working door. Writers (stripped source, lane 159B2): 3 write sites, all on the service client —
--   app/actions/vendor-contact-access.ts:240, :261 (grant) and :343 (revoke), behind assertOverseesAgentWork. Row security
--   judges none of them. 0 rows today. The contacts subquery runs under the caller's own contacts policies, so a seat that
--   cannot see a contact cannot grant on it — it only ever narrows.

BEGIN;

ALTER POLICY vca_tenant_write ON public.vendor_contact_assignments
  USING (brokerage_id = current_user_brokerage_id() AND contact_id IN (SELECT c.id FROM public.contacts c WHERE c.brokerage_id = current_user_brokerage_id() AND (current_user_type() = ANY (ARRAY['broker', 'broker_owner', 'broker_admin', 'admin']) OR (current_user_type() = 'team_lead' AND current_user_led_team_id() IS NOT NULL AND (c.team_id = current_user_led_team_id() OR agent_team_id(c.agent_id) = current_user_led_team_id())) OR (current_user_type() = 'agent' AND c.agent_id IS NOT NULL AND c.agent_id = current_user_agent_id()))))
  WITH CHECK (brokerage_id = current_user_brokerage_id() AND (transaction_id IS NULL OR transaction_id IN (SELECT t.id FROM public.transactions t WHERE t.brokerage_id = current_user_brokerage_id())) AND contact_id IN (SELECT c.id FROM public.contacts c WHERE c.brokerage_id = current_user_brokerage_id() AND (current_user_type() = ANY (ARRAY['broker', 'broker_owner', 'broker_admin', 'admin']) OR (current_user_type() = 'team_lead' AND current_user_led_team_id() IS NOT NULL AND (c.team_id = current_user_led_team_id() OR agent_team_id(c.agent_id) = current_user_led_team_id())) OR (current_user_type() = 'agent' AND c.agent_id IS NOT NULL AND c.agent_id = current_user_agent_id()))));

REVOKE INSERT, UPDATE, DELETE ON public.vendor_contact_assignments FROM anon;

COMMIT;
