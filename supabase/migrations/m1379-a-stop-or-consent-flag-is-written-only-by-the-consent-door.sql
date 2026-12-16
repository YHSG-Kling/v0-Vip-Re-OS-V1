-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216030023 m1379_a_stop_or_consent_flag_is_written_only_by_the_consent_door; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §12). Its column lists were extended before apply (dated note in the body). — Wave 159
--
-- m1379 — A STOP OR CONSENT FLAG IS WRITTEN ONLY BY THE CONSENT DOOR (lane 159B, from lane 159A0's P0; consent rule: a
-- person's STOP is lifted only by the person's own message).
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
-- APPLY ORDER: after lane 159A0's server doors replace the two browser writers named below (otherwise the ISA console's hold
-- toggle and the handoff cockpit's "resume" button are refused — loudly, with the message below, not silently). MET on the
-- integration branch at e0d13fbab: both now call app/actions/contacts/update-channel-controls.ts setCallStopHold, which writes
-- through lib/lead-intent/lead-opt-out.ts applyCallStopHold / liftCallStopHold on the SERVICE client.
--
-- WHAT IS OPEN TODAY (LIVE READS LR78 2026-12-07T21:02:41Z, LR82 21:13:25Z; catalog only):
--   On public.contacts (27 stop/consent columns) and public.leads (16), authenticated AND anon hold column UPDATE through
--   the table-level grant, and the UPDATE policies (contacts: agent_update_own_contacts, broker_update_brokerage_contacts,
--   platform_admin_update_contacts; leads: leads_update) say nothing about these columns. So any seat that may update a
--   contact or lead row over REST can lift a person's STOP, clear an opt-out or a DNC mark, or write a TCPA consent the
--   person never gave. Two client components did exactly that with the browser client until lane 159A0 moved them (above):
--   app/dashboard/communications/handoffs/handoffs-cockpit-client.tsx handleRemoveCallStop (contacts.call_stop_flag = false) and
--   app/dashboard/isa/ai-isa-console-client.tsx handleComplianceHold (leads.call_stop_flag = hold). The REST hole stays open
--   until this packet runs: any seat RLS lets update a row can still PATCH these columns directly.
--   No trigger guards these columns: contacts has one trigger, trg_contacts_emit_agent_assigned (AFTER INSERT OR UPDATE OF
--   agent_id; it reads no consent column), leads has none (LR87 21:23:43Z, LR88 21:23:52Z). anon and authenticated hold
--   arwdDxtm on both tables (LR87). The public functions that write contacts / leads (LR82) are adjust_lead_score
--   (engagement_score only) and the two invoker self-tests; none writes a consent column.
--
-- THE LISTS. Each trigger function below carries its table's stop/consent columns as `privileged`. They are DERIVED, not
-- chosen: every column of the table whose name is call_stop_*, *opt_out*, opted_out*, *dnc*, tcpa_*, *consent* or
-- *unsubscri*. scripts/wave159-b-guard.ts re-derives that set from scripts/schema-snapshot.ts and fails if a list here
-- differs, so a new consent column cannot be added to the table without being added here while this packet is unapplied.
-- Not in the derived set and therefore NOT locked (owner decision, recorded in the owner section): contacts.isa_reengage_allowed.
--
-- WHY A TRIGGER RATHER THAN REVOKE UPDATE (col). The table-level UPDATE grant covers every column, so a column REVOKE does
-- nothing until the table grant is revoked and ~170 (contacts) and ~100 (leads) columns are granted back by name — a frozen
-- list that would silently refuse every column added later. The trigger refuses a CHANGE of a stop/consent column by an end
-- user (current_user OR the JWT role claim is authenticated/anon — the m1373 test, so a SECURITY DEFINER rpc called by an end
-- user is refused too) and lets a write that carries the same value through (the capture door's merge re-writes them).
-- The consent doors run on the service role and pass: app/actions/contacts/update-channel-controls.ts (contacts / leads
-- channel controls), lib/kernel/compliance/check-suppression.ts addSuppression, lib/kernel/compliance/require-contact-consent.ts
-- persistContactConsent, lib/ai-isa/post-call-outcome.ts, lib/kernel/ai-sentinel.ts, the unsubscribe and inbound-STOP routes.
-- SETTING a stop keeps working through those server doors; from a session client it is refused like lifting one (one rule:
-- the consent door writes consent).
--
-- LISTS EXTENDED 2026-12-16, before this packet was applied (the lane-packet review's m1379 coupling): m1505 and m1506 were
-- applied first, so the leads list gained dnc_verified_at, phone_secondary_dnc_status and phone_secondary_opt_out (m1505) and
-- the contacts list gained tcpa_consent_user_agent (m1506) — each a stop/consent column by the naming rule above.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT tgname FROM pg_trigger WHERE tgrelid IN ('public.contacts'::regclass, 'public.leads'::regclass) AND NOT tgisinternal ORDER BY 1;  -- trg_contacts_emit_agent_assigned only
--   SELECT has_column_privilege('authenticated', 'public.contacts', 'call_stop_flag', 'UPDATE'),
--          has_column_privilege('anon', 'public.leads', 'call_stop_flag', 'UPDATE');                                    -- t, t
-- Rows this packet changes: 0.

BEGIN;

CREATE OR REPLACE FUNCTION public.contacts_consent_columns_are_server_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  privileged constant text[] := ARRAY['call_stop_flag', 'direct_mail_opt_out', 'dnc_status', 'dnc_verified_at', 'email_opt_out', 'email_unsubscribed', 'email_unsubscribed_at', 'opt_out_channels', 'opt_out_reason', 'opt_out_source', 'opted_out_at', 'phone_opt_out', 'phone_secondary_dnc_status', 'phone_secondary_opt_out', 'sms_opt_out', 'sms_unsubscribed', 'sms_unsubscribed_at', 'tcpa_consent', 'tcpa_consent_at', 'tcpa_consent_date', 'tcpa_consent_ip', 'tcpa_consent_source', 'tcpa_consent_text', 'tcpa_consent_user_agent', 'tcpa_marked_at', 'tcpa_marked_by', 'unsubscribe_token', 'video_opt_out'];
  claim_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                              (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role');
  col text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') AND coalesce(claim_role, '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  FOREACH col IN ARRAY privileged LOOP
    IF (to_jsonb(NEW) -> col) IS DISTINCT FROM (to_jsonb(OLD) -> col) THEN
      RAISE EXCEPTION 'contacts.% is a stop or consent record: it changes only through the consent door, never from a browser.', col
        USING ERRCODE = '42501';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.leads_consent_columns_are_server_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  privileged constant text[] := ARRAY['call_stop_flag', 'direct_mail_opt_out', 'dnc_status', 'dnc_verified_at', 'email_opt_out', 'opt_out_channels', 'opt_out_reason', 'opt_out_source', 'opted_out_at', 'phone_opt_out', 'phone_secondary_dnc_status', 'phone_secondary_opt_out', 'sms_opt_out', 'tcpa_consent', 'tcpa_consent_at', 'tcpa_consent_ip', 'tcpa_consent_source', 'tcpa_consent_text', 'tcpa_consent_user_agent'];
  claim_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                              (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role');
  col text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') AND coalesce(claim_role, '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  FOREACH col IN ARRAY privileged LOOP
    IF (to_jsonb(NEW) -> col) IS DISTINCT FROM (to_jsonb(OLD) -> col) THEN
      RAISE EXCEPTION 'leads.% is a stop or consent record: it changes only through the consent door, never from a browser.', col
        USING ERRCODE = '42501';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contacts_consent_columns_are_server_only ON public.contacts;
CREATE TRIGGER contacts_consent_columns_are_server_only
  BEFORE UPDATE ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.contacts_consent_columns_are_server_only();
DROP TRIGGER IF EXISTS leads_consent_columns_are_server_only ON public.leads;
CREATE TRIGGER leads_consent_columns_are_server_only
  BEFORE UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.leads_consent_columns_are_server_only();

-- Anon writes neither table (it has no tenant; every write policy already refuses it). Defence in depth.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.contacts, public.leads FROM anon;

COMMIT;

-- AFTER (the owner runs these):
--   SELECT tgname FROM pg_trigger WHERE tgname LIKE '%consent_columns_are_server_only' AND NOT tgisinternal;          -- 2 rows
--   SELECT has_table_privilege('anon', 'public.contacts', 'UPDATE'), has_table_privilege('anon', 'public.leads', 'UPDATE');  -- f, f
--   POSITIVE, a test agent who owns a test contact (SET LOCAL ROLE authenticated + request.jwt.claims; BEGIN … ROLLBACK):
--     UPDATE public.contacts SET notes = notes WHERE id = '<test contact>';                                            -- 1 row
--     UPDATE public.contacts SET call_stop_flag = call_stop_flag WHERE id = '<test contact>';                          -- 1 row (same value)
--   POSITIVE, as service_role (BEGIN … ROLLBACK): UPDATE public.contacts SET call_stop_flag = NOT coalesce(call_stop_flag, false) WHERE id = '<test contact>';  -- 1 row
--   NEGATIVE, the same test agent: UPDATE public.contacts SET call_stop_flag = false WHERE id = '<a test contact whose flag is true>';  -- 42501
--   NEGATIVE, the same test agent: UPDATE public.contacts SET tcpa_consent = true WHERE id = '<a test contact whose consent is false>';  -- 42501
--   NEGATIVE, a test ISA seat on a test lead: UPDATE public.leads SET sms_opt_out = false WHERE id = '<test lead opted out>';  -- 42501
--
-- ROLLBACK (exact inverse; restores the LR78 state):
--   BEGIN;
--   DROP TRIGGER IF EXISTS contacts_consent_columns_are_server_only ON public.contacts;
--   DROP TRIGGER IF EXISTS leads_consent_columns_are_server_only ON public.leads;
--   DROP FUNCTION IF EXISTS public.contacts_consent_columns_are_server_only();
--   DROP FUNCTION IF EXISTS public.leads_consent_columns_are_server_only();
--   GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.contacts, public.leads TO anon;
--   COMMIT;
