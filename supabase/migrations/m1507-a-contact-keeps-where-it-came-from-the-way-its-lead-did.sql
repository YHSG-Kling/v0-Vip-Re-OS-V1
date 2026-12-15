-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- round QZ, lane QM1 (gate QZ10 — one lead↔contact field dictionary; owner: "fields in contact needs to be in leads and vise versa")
--
-- m1507 — A CONTACT KEEPS WHERE IT CAME FROM, WHAT IT WAS INTERESTED IN AND WHERE IT IS, THE WAY ITS LEAD DID.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1507". No lane and no integrator applies it. Nothing in this file has
-- been run. Independent of m1505, m1506 and m1508.
--
-- WHY. A lead records who acquired it (source_origin: brokerage or platform), the page it arrived on (source_page_url), the
-- campaign tags on that visit (utm_source / utm_medium / utm_campaign), the property it asked about (property_interest) and the
-- geocode of its address (lat / lng). A contact has none of these, so the conversion dropped them: "which page and which
-- campaign brought this client" could be answered only from the retired lead. The conversion
-- (lib/contact-promotion/contact-creator.ts createContactFromLead, LEAD_CONTACT_FIELD_DICTIONARY.pending) writes each one the
-- lead holds; while a column is absent the insert is refused naming it (42703 / PGRST204), the contact is written without it,
-- and the result names it as not carried.
--
-- WHAT IT ADDS (one transaction): eight nullable columns on public.contacts. source_origin, source_page_url, utm_source,
-- utm_medium and utm_campaign are text. property_interest, lat and lng are created with EXACTLY the type public.leads holds them
-- under, read from the catalog in the DO block below (so the two tables cannot disagree on a type this packet guessed). No
-- default: a historic contact's origin is unknown, and leads.source_origin's default 'brokerage' is NOT copied — NULL is the
-- honest value. No backfill. No policy change.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT c.relname AS table_name, a.attname AS column_name, format_type(a.atttypid, a.atttypmod) AS type
--     FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
--    WHERE c.relname IN ('leads', 'contacts') AND a.attnum > 0 AND NOT a.attisdropped
--      AND a.attname IN ('source_origin','source_page_url','utm_source','utm_medium','utm_campaign','property_interest','lat','lng');
--                                                                   -- 8 rows, all table_name = leads; record each type
--   SELECT count(*) FROM public.contacts;                                                                -- record it
--
-- AFTER (the owner runs these):
--   The first query again                       -- 16 rows: each column on both tables, each contacts type equal to its leads type
--   SELECT count(*) FROM public.contacts;                                                                -- unchanged
--   SELECT count(*) FROM public.contacts WHERE source_origin IS NOT NULL OR source_page_url IS NOT NULL OR utm_source IS NOT NULL
--    OR property_interest IS NOT NULL OR lat IS NOT NULL;                                                -- 0 (nothing invented)
--   Then regenerate the schema caches (scripts/generate-schema-snapshot.ts).
--
-- ROLLBACK (exact):
--   BEGIN;
--   ALTER TABLE public.contacts DROP COLUMN IF EXISTS lng, DROP COLUMN IF EXISTS lat, DROP COLUMN IF EXISTS property_interest,
--     DROP COLUMN IF EXISTS utm_campaign, DROP COLUMN IF EXISTS utm_medium, DROP COLUMN IF EXISTS utm_source,
--     DROP COLUMN IF EXISTS source_page_url, DROP COLUMN IF EXISTS source_origin;
--   COMMIT;

BEGIN;

ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS source_origin text;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS source_page_url text;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS utm_source text;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS utm_medium text;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS utm_campaign text;

DO $$
DECLARE
  col text;
  typ text;
BEGIN
  FOREACH col IN ARRAY ARRAY['property_interest', 'lat', 'lng'] LOOP
    SELECT format_type(a.atttypid, a.atttypmod) INTO typ
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = 'leads' AND a.attname = col AND a.attnum > 0 AND NOT a.attisdropped;
    IF typ IS NULL THEN
      RAISE EXCEPTION 'm1507: public.leads.% is missing — nothing changed', col;
    END IF;
    EXECUTE format('ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS %I %s', col, typ);
  END LOOP;
END $$;

COMMIT;
