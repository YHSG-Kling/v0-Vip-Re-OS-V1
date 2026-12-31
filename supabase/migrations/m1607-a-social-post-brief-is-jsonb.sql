-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- Line 1 states this packet's status. (wave 160, lane LV-COMMS r7). The integrator applies it and reads it back.
--
-- m1607 — social_posts.post_brief IS jsonb, NOT text
--
-- MEASURED (coordinator, live, 2026-12-30): the column is TEXT, so every PostgREST `post_brief->>key` filter is refused
-- 42883 "operator does not exist: text ->> unknown". Coordinated-posting duplicate checks, the refurbish media rail and the
-- delegated-queue reads never worked live, and an object written by code came back as a string. 3 rows, 0 with a brief.
--
-- A JSON object already stored as text stays an object; any other text becomes a jsonb STRING, so the string writers
-- ('video_project:<id>', 'auto_approved_by_grant:<shape>', a user's own prompt) are unchanged and still read back as strings.
-- A value that starts with '{' and is not valid JSON aborts the whole transaction (nothing is guessed).
--
-- THE CODE THAT MUST SHIP WITH IT: no LIKE / ILIKE / = on this column (jsonb refuses them); the prefix and exact-key
-- dedupes in lib/kernel/manager-signals.ts and lib/video/youtube-publish.ts compare in code.
--
-- BEFORE applying, check that nothing else depends on the column (the repo's migrations name no view, index, policy,
-- trigger or function over it): select * from pg_depend d join pg_attribute a on a.attrelid = d.refobjid
--   and a.attnum = d.refobjsubid where d.refobjid = 'public.social_posts'::regclass and a.attname = 'post_brief';
-- AFTER: information_schema.columns data_type = 'jsonb'; select count(*), count(post_brief) from public.social_posts.

BEGIN;

ALTER TABLE public.social_posts ALTER COLUMN post_brief DROP DEFAULT;
ALTER TABLE public.social_posts
  ALTER COLUMN post_brief TYPE jsonb
  USING CASE
    WHEN post_brief IS NULL THEN NULL
    WHEN left(ltrim(post_brief), 1) = '{' THEN post_brief::jsonb
    ELSE to_jsonb(post_brief)
  END;

COMMIT;
