-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025939 m1506_a_contact_keeps_the_device_its_consent_was_given_from; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §11). — Wave 159
-- round QZ, lane QM1 (gate QZ10 — consent evidence carries whole from lead to contact; consent is never created)
--
-- m1506 — A CONTACT KEEPS THE DEVICE ITS CONSENT WAS GIVEN FROM, THE WAY A LEAD DOES.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1506". No lane and no integrator applies it. Nothing in this file has
-- been run. Independent of m1505, m1507 and m1508. See the section for how it meets m1379 (the consent-door trigger).
--
-- WHY. A lead's TCPA consent record is the agreement (tcpa_consent), when (tcpa_consent_at), from where (tcpa_consent_ip), through
-- which door (tcpa_consent_source), the words shown (tcpa_consent_text) and the browser it was given from
-- (tcpa_consent_user_agent). A contact has the first five and not the sixth, so a converted person's consent evidence lost a
-- piece at the hop. The conversion (lib/contact-promotion/contact-creator.ts createContactFromLead) writes it when the lead holds
-- one; while this column is absent the insert is refused naming it (42703 / PGRST204), the contact is written WITHOUT it, and
-- the result names it as not carried — the contact is never lost for it and no consent is ever created.
--
-- WHAT IT ADDS (one transaction): one nullable text column, public.contacts.tcpa_consent_user_agent — the same name and type
-- public.leads holds it under. No backfill (a historic contact's device is not known; it is never invented). No policy change.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT table_name, data_type FROM information_schema.columns WHERE table_schema = 'public'
--    AND column_name = 'tcpa_consent_user_agent' AND table_name IN ('leads', 'contacts');               -- 1 row: leads, text
--   SELECT count(*) FROM public.contacts;                                                                -- record it
--
-- AFTER (the owner runs these):
--   The first query again                                                                -- 2 rows: leads text, contacts text
--   SELECT count(*) FROM public.contacts;                                                                -- unchanged
--   SELECT count(*) FROM public.contacts WHERE tcpa_consent_user_agent IS NOT NULL;                     -- 0 (nothing invented)
--   Then regenerate the schema caches (scripts/generate-schema-snapshot.ts).
--
-- ROLLBACK (exact):
--   BEGIN;
--   ALTER TABLE public.contacts DROP COLUMN IF EXISTS tcpa_consent_user_agent;
--   COMMIT;
--   (export the column first if any row holds a value: it is consent evidence.)

BEGIN;

ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS tcpa_consent_user_agent text;

COMMIT;
