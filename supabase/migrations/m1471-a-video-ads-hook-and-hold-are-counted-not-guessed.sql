-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216042048 m1471_a_video_ads_hook_and_hold_are_counted_not_guessed; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §47). — Wave 159
-- Round Z, lane ZV (gate RA08 — owner request 2026-12-13: video creative is judged by hook rate, hold rate and link CTR).
--
-- m1471 — A VIDEO AD'S HOOK AND HOLD ARE COUNTED, NOT GUESSED.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1471". No lane and no integrator applies it. Nothing in this file has
-- been run. Independent of every other packet (m1470 included).
--
-- WHY. A video ad is judged by three first-party counts the ad platforms report per reading: 3-second plays (the HOOK —
-- did the first three seconds stop the scroll), complete views / ThruPlays (the HOLD), and clicks on the link itself (LINK CTR —
-- not every click on the ad). public.ad_performance stores impressions, clicks, leads and spend only, so today a hook rate
-- cannot be computed at all and a link CTR can only be INFERRED from all clicks. The reader
-- (lib/video/format-learning.ts loadVideoAdOutcomes → scoreVideoAdOutcomes → recommendNextVideoAd, read by
-- lib/ads/creative-fatigue-runner.ts proposeFatigueRefreshCreative) already asks for the three counts and, while they are
-- absent (42703), reads without them and labels hook rate and hold rate "not measured" and link CTR "inferred from all clicks"
-- — it never invents a number. The writer (lib/ads/ad-performance-ingest.ts insertAdPerformanceReading) writes them when the
-- provider reports them and, while the columns are absent (PGRST204), re-writes the reading without them and logs that the
-- video counts were dropped — the reading itself is never lost.
--
-- WHAT IT ADDS (one transaction): three nullable integer columns on public.ad_performance — video_plays_3s, video_thruplays,
-- link_clicks — each with a CHECK that it is not negative. NULL means "not reported", never zero. No backfill (no historic
-- reading carried them). No policy change: the table's existing row-level security covers the new columns.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ad_performance'
--    AND column_name IN ('video_plays_3s', 'video_thruplays', 'link_clicks');                             -- 0 rows
--   SELECT count(*) FROM public.ad_performance;                                                           -- record it
--
-- AFTER (the owner runs these):
--   The first query again — 3 rows, each data_type integer, is_nullable YES.
--   SELECT count(*) FROM public.ad_performance;                                                           -- unchanged
--   SELECT count(*) FROM public.ad_performance WHERE video_plays_3s IS NOT NULL OR video_thruplays IS NOT NULL
--    OR link_clicks IS NOT NULL;                                                                           -- 0
--   NEGATIVE (in a transaction that ends in ROLLBACK): UPDATE public.ad_performance SET link_clicks = -1
--    WHERE id = (SELECT id FROM public.ad_performance LIMIT 1);                                            -- 23514 (or 0 rows if empty)
--   Then regenerate the schema caches (scripts/generate-schema-snapshot.ts) so ad_performance lists the three columns, and remove
--   the three `Code waiting on this packet` rows.
--
-- ROLLBACK (exact):
--   BEGIN;
--   ALTER TABLE public.ad_performance DROP COLUMN IF EXISTS link_clicks;
--   ALTER TABLE public.ad_performance DROP COLUMN IF EXISTS video_thruplays;
--   ALTER TABLE public.ad_performance DROP COLUMN IF EXISTS video_plays_3s;
--   COMMIT;
--   (the code keeps working: the reader labels the rates "not measured" again and the writer drops the counts.)

BEGIN;

ALTER TABLE public.ad_performance ADD COLUMN IF NOT EXISTS video_plays_3s integer;
ALTER TABLE public.ad_performance ADD COLUMN IF NOT EXISTS video_thruplays integer;
ALTER TABLE public.ad_performance ADD COLUMN IF NOT EXISTS link_clicks integer;

ALTER TABLE public.ad_performance DROP CONSTRAINT IF EXISTS ad_performance_video_counts_not_negative;
ALTER TABLE public.ad_performance ADD CONSTRAINT ad_performance_video_counts_not_negative CHECK (
  (video_plays_3s IS NULL OR video_plays_3s >= 0) AND (video_thruplays IS NULL OR video_thruplays >= 0) AND (link_clicks IS NULL OR link_clicks >= 0)
);

COMMIT;
