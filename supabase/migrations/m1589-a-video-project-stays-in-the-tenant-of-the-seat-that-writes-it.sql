-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqr2/REVIEW-independent.md: APPLY, no P1; C-1 closed in code and D-3 — the write lock and in-transaction re-check — added to the body, its rolled-back proof re-run 25/25, before apply) — ledger 20261216195323 m1589_a_video_project_stays_in_the_tenant_of_the_seat_that_writes_it; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe against the live rule (22/22) are kept outside git (round QZ evidence 14-m1586-m1589-applied.md). — Wave 159
--
-- m1589 — A VIDEO PROJECT STAYS IN THE TENANT OF THE SEAT THAT WRITES IT (wave 159 round QZ, lane SQ-R2; the SQ-RS independent
-- review, finding P2-4 (b), round QZ sqrs/REVIEW-independent.md; m1581's header named this table as the same shape, not changed).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, or the integrator through the
-- Supabase MCP under the owner's §10 authorization. No lane applies it. ONE TRANSACTION. APPLY ORDER: independent of every other
-- packet; it touches no column, CHECK or trigger of the table (trg_video_queue_follow_project_status is untouched).
--
-- THE FINDING. All four row policies of public.ai_video_projects carry the null-tenant arm m1581 removed from
-- newsletter_campaigns, `(brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())`, in USING and in WITH CHECK.
-- brokerage_id is nullable. So a signed-in seat may UPDATE its own video to brokerage_id = NULL, or INSERT one with no tenant,
-- and every seat of EVERY tenant then reads, rewrites and deletes it — script, presenter, render URLs, the agent it names and
-- the on-camera release check's input (lib/video/video-staging.ts reads the video's tenant and agent).
--
-- THE RULE (CLAUDE.md §4 — the tenant comes from the session): a video project belongs to exactly one tenant, the writer's.
-- The code has no tenant-less video: the comment-stripped census (scripts/strip-comments.ts) of every
-- `.from("ai_video_projects")` in app, lib, components, hooks, scripts and supabase/functions — 316 sites in 140 files of the
-- 7,030 scanned — finds no `brokerage_id.is.null` / `.is("brokerage_id", null)` read and no `brokerage_id: null` write in any
-- chain. POSITIVE CONTROL: the same finder, pointed at content_topic_bank, reports its 12 known `brokerage_id.is.null` reads
-- (lib/kernel/content-creators.ts:354, lib/marketing/ctv-lane.ts:171, …) — the finder sees the shape; this table has none.
-- Every INSERT stamps the actor's tenant (session: app/content-studio/content-studio-client.tsx,
-- app/dashboard/videos/create/video-create-client.tsx; service: app/actions/creative-playbooks.ts, lib/kernel/content-creators.ts,
-- lib/video/memory-video.ts, lib/video/video-director.ts, lib/video/chapter-video-generator.ts, lib/video/avatar-track-submit.ts,
-- lib/video/intro-video-reactor.ts, app/actions/learning-modules.ts); lib/knowledge/embedding-service.ts reads this table with
-- includePlatformRows: false, so its one `.is("brokerage_id", null)` read never reaches it. So the null arm is dropped from all four policies: equality, never NULL, in USING
-- and in WITH CHECK. The INSERT check keeps its seat gate (is_tenant_staff_seat()) unchanged. This is m1581's text, word for word.
--
-- WHAT IT DOES NOT CHANGE: the grants, the table, any column, CHECK or trigger. NOT closed here, reported (round QZ
-- sqr2/REPORT.md): ai_video_projects_tenant_update is tenant-wide — any staff seat of the tenant may rewrite another agent's
-- video row (agent_id, video_metadata) — an owner question about who may edit a video, not a tenant leak. Its two code-side
-- consequences are closed in the same round (the SQ-R2 review, C-1): an on-camera release now counts only by its own
-- server-written pin to the video (lib/video/video-staging.ts verifyOnCameraReleases), never by the session-writable agent_id;
-- and the D-ID render door renders a seat onto its own video only (app/api/did/generate-video/route.ts, "WHOSE VIDEO").
-- TIME-OF-CHECK (the review's D-3): the tenant-less-row test runs again inside the transaction under a write lock (below).
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; round QZ evidence sqr2/REPORT.md §P2-4):
--   LR-R2-7 pg_policies public.ai_video_projects:
--           ai_video_projects_tenant_select SELECT {authenticated} qual md5 7d8b833e02b2706ba9477fdf0750e710;
--           ai_video_projects_tenant_update UPDATE {authenticated} qual and with_check md5 7d8b833e02b2706ba9477fdf0750e710;
--           ai_video_projects_tenant_delete DELETE {authenticated} qual md5 7d8b833e02b2706ba9477fdf0750e710;
--           ai_video_projects_tenant_insert INSERT {public} with_check md5 d01c77517058b60291c2c5be3b9aa8bb
--           (the same two texts LR-RS4 read on newsletter_campaigns before m1581).
--   LR-R2-8 rows: 0; rows with brokerage_id NULL: 0; brokerage_id nullable (FK brokerages); agent_id NOT NULL (FK agents);
--           RLS enabled; authenticated holds INSERT, UPDATE, DELETE; is_tenant_staff_seat() md5(pg_get_functiondef)
--           2b60c02d645d311bbafa0c2377e70b7d.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT policyname, cmd, roles, md5(qual), md5(with_check) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'ai_video_projects' ORDER BY policyname;
--   SELECT count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.ai_video_projects;                       -- 0
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block, round QZ sqr2/proof-m1589.sql):
--   Positive: a staff seat reads, inserts, updates and deletes a video project of its OWN tenant (1 row each); the four
--     policies read the m1581 texts, policy for policy (select/update/delete qual and update with_check md5
--     5ce777b496caa9d8033cb27bf5f043ab, insert with_check a7405170b6f551c8fda57792150b3ee8); the server still reads every row.
--   Negative: the same seat's UPDATE of its own video to brokerage_id = NULL is refused (42501); an INSERT with brokerage_id
--     NULL is refused (42501); a seat of the other tenant reads, updates and deletes 0 of that tenant's videos, and 0 of a
--     tenant-less video written by the server.
--   Then: no cache regeneration (no column or CHECK changes).
--
-- ROLLBACK (exact; restores LR-R2-7):
--   BEGIN;
--   ALTER POLICY ai_video_projects_tenant_select ON public.ai_video_projects
--     USING ((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id()));
--   ALTER POLICY ai_video_projects_tenant_update ON public.ai_video_projects
--     USING ((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id()))
--     WITH CHECK ((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id()));
--   ALTER POLICY ai_video_projects_tenant_delete ON public.ai_video_projects
--     USING ((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id()));
--   ALTER POLICY ai_video_projects_tenant_insert ON public.ai_video_projects
--     WITH CHECK (((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id())) AND public.is_tenant_staff_seat());
--   COMMIT;
--
-- CLOSES: P2-4 (b).

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ai_video_projects'
        AND ((policyname IN ('ai_video_projects_tenant_select', 'ai_video_projects_tenant_delete')
               AND md5(qual) = '7d8b833e02b2706ba9477fdf0750e710' AND with_check IS NULL)
          OR (policyname = 'ai_video_projects_tenant_update'
               AND md5(qual) = '7d8b833e02b2706ba9477fdf0750e710' AND md5(with_check) = '7d8b833e02b2706ba9477fdf0750e710')
          OR (policyname = 'ai_video_projects_tenant_insert'
               AND qual IS NULL AND md5(with_check) = 'd01c77517058b60291c2c5be3b9aa8bb'))) <> 4 THEN
    RAISE EXCEPTION 'm1589 refused: the four ai_video_projects policies are not the LR-R2-7 text (drift, or already run).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ai_video_projects WHERE brokerage_id IS NULL) THEN
    RAISE EXCEPTION 'm1589 refused: a tenant-less video project exists; it would vanish from every seat. Assign or remove it first.';
  END IF;
END $$;

BEGIN;

-- THE TIME-OF-CHECK GAP (independent review, D-3). Step 0's tenant-less-row test runs while the OLD insert policy still lets a seat
-- add a video with no brokerage, so a row added between that test and the change below would vanish from every seat. The table is
-- held against writes (SHARE ROW EXCLUSIVE blocks INSERT / UPDATE / DELETE, not reads) for the rest of this transaction, and the
-- test runs again under the hold.
LOCK TABLE public.ai_video_projects IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.ai_video_projects WHERE brokerage_id IS NULL) THEN
    RAISE EXCEPTION 'm1589 refused: a tenant-less video project was added while the packet ran; it would vanish from every seat. Assign or remove it first.';
  END IF;
END $$;

ALTER POLICY ai_video_projects_tenant_select ON public.ai_video_projects
  USING (brokerage_id = public.current_user_brokerage_id());

ALTER POLICY ai_video_projects_tenant_update ON public.ai_video_projects
  USING (brokerage_id = public.current_user_brokerage_id())
  WITH CHECK (brokerage_id = public.current_user_brokerage_id());

ALTER POLICY ai_video_projects_tenant_delete ON public.ai_video_projects
  USING (brokerage_id = public.current_user_brokerage_id());

ALTER POLICY ai_video_projects_tenant_insert ON public.ai_video_projects
  WITH CHECK ((brokerage_id = public.current_user_brokerage_id()) AND public.is_tenant_staff_seat());

COMMIT;
