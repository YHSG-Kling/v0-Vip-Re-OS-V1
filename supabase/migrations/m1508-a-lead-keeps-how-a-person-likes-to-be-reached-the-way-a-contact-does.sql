-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216042627 m1508_a_lead_keeps_how_a_person_likes_to_be_reached_the_way_a_contact_does; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §50). — Wave 159
-- round QZ, lane QM1 (gate QZ10 — one lead↔contact field dictionary; owner: "fields in contact needs to be in leads and vise versa")
--
-- m1508 — A LEAD KEEPS HOW A PERSON LIKES TO BE REACHED, AND WHEN THEIR EMAIL WAS VERIFIED, THE WAY A CONTACT DOES.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1508". No lane and no integrator applies it. Nothing in this file has
-- been run. Independent of m1505–m1507.
--
-- WHY. A contact keeps the name a person goes by (preferred_name), their language (preferred_language — the CHECK of 23 codes the
-- video and message writers read), the time of day they like to be called (preferred_contact_time), their time zone (time_zone)
-- and when their email was verified (email_verification_date). The AI ISA learns these while the person is still a lead, and a
-- lead has nowhere to keep them, so they were lost before the conversion could carry them. The conversion
-- (lib/contact-promotion/contact-creator.ts createContactFromLead) carries each one the lead holds; until this runs it names the
-- five as not carried on its result.
--
-- WHAT IT ADDS (one transaction): five nullable columns on public.leads with contacts' names and types — preferred_name text,
-- preferred_language text (with the same CHECK contacts carries: ar da de en es fi fr hi id it ja ko nl no pl pt ru sv tl tr uk
-- vi zh), preferred_contact_time text, time_zone text, email_verification_date timestamptz. No backfill. No policy change.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public'
--    AND table_name IN ('leads', 'contacts') AND column_name IN ('preferred_name','preferred_language','preferred_contact_time',
--    'time_zone','email_verification_date') ORDER BY 1, 2;                              -- 5 rows, all contacts; record each type
--   SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
--    WHERE t.relname = 'contacts' AND c.contype = 'c' AND pg_get_constraintdef(c.oid) ILIKE '%preferred_language%';
--                                                                    -- the contacts CHECK: the 23 codes above (STOP if it differs)
--
-- AFTER (the owner runs these):
--   The first query again                                                  -- 10 rows: each column on both tables, same type
--   SELECT count(*) FROM public.leads WHERE preferred_language IS NOT NULL OR time_zone IS NOT NULL;     -- 0 (nothing invented)
--   NEGATIVE (in a transaction that ends in ROLLBACK): UPDATE public.leads SET preferred_language = 'klingon'
--    WHERE id = (SELECT id FROM public.leads LIMIT 1);                                         -- 23514 (or 0 rows if empty)
--   Then regenerate the schema caches (scripts/generate-schema-snapshot.ts, and the vocabulary cache — a CHECK was added).
--
-- ROLLBACK (exact):
--   BEGIN;
--   ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_preferred_language_check;
--   ALTER TABLE public.leads DROP COLUMN IF EXISTS email_verification_date, DROP COLUMN IF EXISTS time_zone,
--     DROP COLUMN IF EXISTS preferred_contact_time, DROP COLUMN IF EXISTS preferred_language, DROP COLUMN IF EXISTS preferred_name;
--   COMMIT;

BEGIN;

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS preferred_name text;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS preferred_language text;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS preferred_contact_time text;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS time_zone text;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS email_verification_date timestamptz;

ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_preferred_language_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_preferred_language_check CHECK (preferred_language IS NULL OR preferred_language IN
  ('ar','da','de','en','es','fi','fr','hi','id','it','ja','ko','nl','no','pl','pt','ru','sv','tl','tr','uk','vi','zh'));

COMMIT;
