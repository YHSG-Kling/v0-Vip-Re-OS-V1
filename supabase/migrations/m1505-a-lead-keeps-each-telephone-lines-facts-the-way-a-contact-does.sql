-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025937 m1505_a_lead_keeps_each_telephone_lines_facts_the_way_a_contact_does; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §10). — Wave 159
-- round QZ, lane QM1 (gate QZ10 — one lead↔contact field dictionary; owner: "fields in contact needs to be in leads and vise versa")
--
-- m1505 — A LEAD KEEPS EACH TELEPHONE LINE'S TYPE, STATUS AND VERIFICATION, THE WAY A CONTACT DOES.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1505". No lane and no integrator applies it. Nothing in this file has
-- been run. Independent of m1506–m1508. See the section for how it meets m1379 (the consent-door trigger).
--
-- WHY. A contact keeps, PER LINE, what kind of number it is (mobile / landline / VoIP), whether it is valid or reassigned, whether
-- and when it was verified, and — for the second line — its own do-not-call mark and opt-out. A lead keeps two numbers (phone,
-- phone_secondary) and NOTHING about either, so a line type or a verification learned while the person was a lead has nowhere to
-- live, and the conversion (lib/contact-promotion/contact-creator.ts createContactFromLead, LEAD_CONTACT_FIELD_DICTIONARY.pending)
-- cannot carry it line to line. Until this runs the conversion carries both numbers, names these eleven facts as "not carried yet"
-- on its result, and never moves a fact from one line to the other.
--
-- WHAT IT ADDS (one transaction): eleven columns on public.leads, the same names and types public.contacts holds them under
-- (m202 for the secondary line; contacts' primary-line columns): phone_type text, phone_status text NOT NULL DEFAULT 'unknown'
-- (CHECK: invalid | reassigned | unknown | valid — the vocabulary scripts/check-vocabularies.ts reads off contacts), phone_verified
-- boolean DEFAULT false, phone_validated_at timestamptz, phone_verification_date timestamptz, dnc_verified_at timestamptz,
-- phone_secondary_type text, phone_secondary_status text, phone_secondary_verified boolean, phone_secondary_dnc_status boolean,
-- phone_secondary_opt_out boolean. No backfill: a lead's line facts are unknown until a scrub or a verification writes them. No
-- policy change: the table's existing row-level security covers new columns.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'leads' AND column_name IN ('phone_type','phone_status','phone_verified',
--    'phone_validated_at','phone_verification_date','dnc_verified_at','phone_secondary_type','phone_secondary_status',
--    'phone_secondary_verified','phone_secondary_dnc_status','phone_secondary_opt_out');                                      -- 0 rows
--   The same query with table_name = 'contacts'                                -- 11 rows; record each data_type / is_nullable / default
--   SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
--    WHERE t.relname = 'contacts' AND c.contype = 'c' AND pg_get_constraintdef(c.oid) ILIKE '%phone_status%';  -- the contacts CHECK
--   SELECT count(*) FROM public.leads;                                                                                 -- record it
--
-- AFTER (the owner runs these):
--   The first query again                                               -- 11 rows, the same data_type as contacts' 11
--   SELECT count(*) FROM public.leads;                                                                                 -- unchanged
--   SELECT count(*) FROM public.leads WHERE phone_status <> 'unknown' OR phone_type IS NOT NULL;                       -- 0
--   NEGATIVE (in a transaction that ends in ROLLBACK): UPDATE public.leads SET phone_status = 'maybe'
--    WHERE id = (SELECT id FROM public.leads LIMIT 1);                                                    -- 23514 (or 0 rows if empty)
--   Then regenerate the schema caches (scripts/generate-schema-snapshot.ts, and the vocabulary cache — phone_status is a CHECK).
--
-- ROLLBACK (exact):
--   BEGIN;
--   ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_phone_status_check;
--   ALTER TABLE public.leads DROP COLUMN IF EXISTS phone_secondary_opt_out, DROP COLUMN IF EXISTS phone_secondary_dnc_status,
--     DROP COLUMN IF EXISTS phone_secondary_verified, DROP COLUMN IF EXISTS phone_secondary_status,
--     DROP COLUMN IF EXISTS phone_secondary_type, DROP COLUMN IF EXISTS dnc_verified_at,
--     DROP COLUMN IF EXISTS phone_verification_date, DROP COLUMN IF EXISTS phone_validated_at,
--     DROP COLUMN IF EXISTS phone_verified, DROP COLUMN IF EXISTS phone_status, DROP COLUMN IF EXISTS phone_type;
--   COMMIT;
--   (the code keeps working: the conversion names the eleven facts as not carried again.)

BEGIN;

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_type text;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_status text NOT NULL DEFAULT 'unknown';
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_verified boolean DEFAULT false;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_validated_at timestamptz;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_verification_date timestamptz;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS dnc_verified_at timestamptz;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_secondary_type text;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_secondary_status text;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_secondary_verified boolean;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_secondary_dnc_status boolean;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS phone_secondary_opt_out boolean;

ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_phone_status_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_phone_status_check CHECK (phone_status IN ('invalid', 'reassigned', 'unknown', 'valid'));

COMMIT;
