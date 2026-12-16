-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqrs/REVIEW-independent.md: APPLY) — ledger 20261216170148 m1581_a_newsletter_row_stays_in_the_tenant_of_the_seat_that_writes_it; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe are kept outside git (round QZ evidence 12-policy-residue-applied.md). — Wave 159
--
-- m1581 — A NEWSLETTER ROW STAYS IN THE TENANT OF THE SEAT THAT WRITES IT (wave 159 round QZ, lane SQ-RS; N28 rows
-- XT-m1535-newsletter_campaigns-N-A and XT-m1535-newsletter_campaigns-N-B, open since the round QZ BEFORE run).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane applies it. ONE
-- TRANSACTION. APPLY ORDER: independent of every other packet; it does not touch m1535's columns or its trigger.
--
-- THE FINDING. All four row policies of public.newsletter_campaigns carry a null-tenant arm, `(brokerage_id IS NULL) OR
-- (brokerage_id = current_user_brokerage_id())`, in USING and in WITH CHECK. So a signed-in seat may UPDATE its own row to
-- brokerage_id = NULL (N28 N-A / N-B: ALLOWED), INSERT a row with no tenant, and every seat of EVERY tenant then reads, updates
-- and deletes that row — a cross-tenant newsletter nobody owns.
--
-- THE RULE (CLAUDE.md §4 — the tenant comes from the session): a newsletter row belongs to exactly one tenant, the writer's.
-- The code has no tenant-less newsletter: every writer stamps the actor's tenant (lib/kernel/marketing-bench.ts,
-- lib/kernel/content-creators.ts, app/actions/campaign-presets.ts), and the comment-stripped census of every
-- `.from("newsletter_campaigns")` (87 sites in 37 files, multi-line chains included) finds no `brokerage_id.is.null` read and
-- no `brokerage_id: null` write — the only four `.or("brokerage_id.is.null,…")` reads in those 37 files (lib/kernel/
-- content-creators.ts, lib/agents/marketing-agent.ts, lib/agents/marketing-agent-actions.ts, lib/kernel/newsletter/
-- section-planner.ts) are of content_topic_bank, a different table. So the null arm is dropped from all four policies:
-- equality, never NULL, in USING and in WITH CHECK.
-- The INSERT check keeps its seat gate (is_tenant_staff_seat()) unchanged.
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; lane SQ-RS evidence 10-sqrs.md §m1581):
--   LR-RS4  pg_policies public.newsletter_campaigns:
--           newsletter_campaigns_tenant_select SELECT {authenticated} qual md5 7d8b833e02b2706ba9477fdf0750e710;
--           newsletter_campaigns_tenant_update UPDATE {authenticated} qual and with_check md5 7d8b833e02b2706ba9477fdf0750e710;
--           newsletter_campaigns_tenant_delete DELETE {authenticated} qual md5 7d8b833e02b2706ba9477fdf0750e710;
--           newsletter_campaigns_tenant_insert INSERT {public} with_check md5 d01c77517058b60291c2c5be3b9aa8bb
--           (7d8b833e… is `((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id()))`).
--   LR-RS5  rows: 0; rows with brokerage_id NULL: 0; brokerage_id is nullable. Trigger
--           newsletter_edition_takeover_is_server_written present (m1535).
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT policyname, cmd, roles, md5(qual), md5(with_check) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'newsletter_campaigns' ORDER BY policyname;
--   SELECT count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.newsletter_campaigns;                    -- 0
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block, evidence 10-sqrs.md):
--   Positive: a staff seat reads, inserts, updates and deletes a newsletter row of its OWN tenant (1 row each).
--   Negative: the same seat's UPDATE of its own row to brokerage_id = NULL is refused (42501, row-level security); an INSERT
--     with brokerage_id NULL is refused (42501); a seat of the other tenant reads, updates and deletes 0 of that tenant's rows,
--     and 0 of a tenant-less row written by the server.
--   Then: N28's XT-m1535-newsletter_campaigns-N-A and N-B read REFUSED. No cache regeneration (no column or CHECK changes).
--
-- ROLLBACK (exact; restores LR-RS4):
--   BEGIN;
--   ALTER POLICY newsletter_campaigns_tenant_select ON public.newsletter_campaigns
--     USING ((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id()));
--   ALTER POLICY newsletter_campaigns_tenant_update ON public.newsletter_campaigns
--     USING ((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id()))
--     WITH CHECK ((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id()));
--   ALTER POLICY newsletter_campaigns_tenant_delete ON public.newsletter_campaigns
--     USING ((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id()));
--   ALTER POLICY newsletter_campaigns_tenant_insert ON public.newsletter_campaigns
--     WITH CHECK (((brokerage_id IS NULL) OR (brokerage_id = public.current_user_brokerage_id())) AND public.is_tenant_staff_seat());
--   COMMIT;
--
-- CLOSES: XT-m1535-newsletter_campaigns-N-A, XT-m1535-newsletter_campaigns-N-B.
-- SAME SHAPE ELSEWHERE (not changed here, reported): public.ai_video_projects carries the identical null-tenant arm on its
-- four policies (qual md5 7d8b833e… / with_check d01c7751…); it needs its own census and packet.

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'newsletter_campaigns'
        AND ((policyname IN ('newsletter_campaigns_tenant_select', 'newsletter_campaigns_tenant_delete')
               AND md5(qual) = '7d8b833e02b2706ba9477fdf0750e710' AND with_check IS NULL)
          OR (policyname = 'newsletter_campaigns_tenant_update'
               AND md5(qual) = '7d8b833e02b2706ba9477fdf0750e710' AND md5(with_check) = '7d8b833e02b2706ba9477fdf0750e710')
          OR (policyname = 'newsletter_campaigns_tenant_insert'
               AND qual IS NULL AND md5(with_check) = 'd01c77517058b60291c2c5be3b9aa8bb'))) <> 4 THEN
    RAISE EXCEPTION 'm1581 refused: the four newsletter_campaigns policies are not the LR-RS4 text (drift, or already run).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.newsletter_campaigns WHERE brokerage_id IS NULL) THEN
    RAISE EXCEPTION 'm1581 refused: a tenant-less newsletter row exists; it would vanish from every seat. Assign or remove it first.';
  END IF;
END $$;

BEGIN;

ALTER POLICY newsletter_campaigns_tenant_select ON public.newsletter_campaigns
  USING (brokerage_id = public.current_user_brokerage_id());

ALTER POLICY newsletter_campaigns_tenant_update ON public.newsletter_campaigns
  USING (brokerage_id = public.current_user_brokerage_id())
  WITH CHECK (brokerage_id = public.current_user_brokerage_id());

ALTER POLICY newsletter_campaigns_tenant_delete ON public.newsletter_campaigns
  USING (brokerage_id = public.current_user_brokerage_id());

ALTER POLICY newsletter_campaigns_tenant_insert ON public.newsletter_campaigns
  WITH CHECK ((brokerage_id = public.current_user_brokerage_id()) AND public.is_tenant_staff_seat());

COMMIT;
