-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216040851 m1354_one_presell_reel_per_section_and_appointment; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §40). — Wave 159
-- Lane 159D (directive pre-send checks: "one reel per section and appointment (enforce unique DB key after owner-reviewed migration)").
--
-- WHAT IS ALREADY UNIQUE (m179): presentation_sections (presentation_id, section_key) — one part per section of ONE presentation.
-- WHAT IS NOT, measured at a695bfb14:
--   1. A chapter reel (ai_video_projects row) could be linked onto two parts: presentation_sections.body.chapter_video is JSON and
--      attachChapterReelsToSections de-duplicates by reading, not by a key.
--   2. Two RELEASED presentations of the same kind for the SAME appointment each run their own series — the seller would get two.
--   3. The agent's meeting CMA reel is "at most one per presentation" only by a read in renderMeetingCmaReelForPresentation
--      (lib/listing-presentation/section-render.ts); enqueueCmaReelRender inserts a fresh row on every call.
--
-- UNTIL THIS IS APPLIED the code enforces each rule itself and fails closed:
--   · lib/listing-presentation/section-drip.ts deliverDueSections → readDuplicateSeries holds every part of a second released
--     series for an appointment that has already started (counted notReleasable, said in the log);
--   · attachChapterReelsToSections keeps a reel on the part that already carries it (idempotent read);
--   · renderMeetingCmaReelForPresentation reuses a queued / rendering / succeeded reel and enqueues nothing when it cannot check.
--
-- PRE-FLIGHT (run first; each must return zero rows, or the index build fails — resolve the duplicates by hand, never by script):
--   select body->'chapter_video'->>'ai_video_project_id' as reel, count(*) from public.presentation_sections
--    where body->'chapter_video'->>'ai_video_project_id' is not null group by 1 having count(*) > 1;
--   select brokerage_id, appointment_id, coalesce(presentation_type, 'listing') as kind, count(*) from public.listing_presentations
--    where appointment_id is not null and delivery_approved_at is not null group by 1, 2, 3 having count(*) > 1;
--   select brokerage_id, entity_id, count(*) from public.remotion_composition_renders
--    where entity_type = 'listing_presentation' and composition_id = 'CMAReel' and render_status in ('queued', 'rendering', 'succeeded')
--    group by 1, 2 having count(*) > 1;
--
-- AFTER APPLYING: regenerate the schema caches per CLAUDE.md §3 (no CHECK is added, so the vocabulary cache is unchanged), and the
-- code paths above become belt-and-braces: a racing second insert is refused by Postgres (23505) instead of by a read.

begin;

-- 1. One chapter reel rides at most one part.
create unique index if not exists presentation_sections_one_part_per_chapter_reel
  on public.presentation_sections ((body->'chapter_video'->>'ai_video_project_id'))
  where body->'chapter_video'->>'ai_video_project_id' is not null;

-- 2. One released series per appointment and deck kind (a buyer consultation and a listing presentation may share a calendar slot).
create unique index if not exists listing_presentations_one_released_series_per_appointment
  on public.listing_presentations (brokerage_id, appointment_id, (coalesce(presentation_type, 'listing')))
  where appointment_id is not null and delivery_approved_at is not null;

-- 3. One live meeting CMA reel per presentation (a failed or cancelled reel does not block a new one).
create unique index if not exists remotion_renders_one_live_meeting_reel_per_presentation
  on public.remotion_composition_renders (brokerage_id, entity_id)
  where entity_type = 'listing_presentation' and composition_id = 'CMAReel' and render_status in ('queued', 'rendering', 'succeeded');

commit;
