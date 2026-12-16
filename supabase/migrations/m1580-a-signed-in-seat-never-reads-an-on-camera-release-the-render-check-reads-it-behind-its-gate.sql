-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqrs/REVIEW-independent.md: APPLY once the render-check read is deployed) — ledger 20261216170135 m1580_a_signed_in_seat_never_reads_an_on_camera_release_the_render_check_reads_it_behind_its_gate; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe are kept outside git (round QZ evidence 12-policy-residue-applied.md). — Wave 159
--
-- m1580 — A SIGNED-IN SEAT NEVER READS AN ON-CAMERA RELEASE; THE RENDER CHECK READS IT BEHIND ITS GATE (wave 159 round QZ,
-- lane SQ-RS; m1470 review finding F3; N28 row PV-m1470-on_camera_releases-SELECT-authenticated).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane applies it. ONE
-- TRANSACTION. APPLY ORDER: only AFTER the lane SQ-RS code commit is deployed (lib/video/video-render-hold.ts `releaseReader`,
-- passed the service client by app/api/did/generate-video/route.ts and lib/kernel/video.ts submitVideoGenerationJob). Applied
-- before that deploy, a render of a video with a real person on camera is HELD ("the on-camera releases could not be read") —
-- fail closed, never a leak, but a legitimate render waits until the code ships.
--
-- THE FINDING. m1470 gave `authenticated` SELECT on public.on_camera_releases and a row policy of `tenant AND
-- is_tenant_staff_seat()`, so EVERY staff seat of the tenant — every agent included — reads every release: the subject's name,
-- a minor's guardian's name and relationship, the signed name, the revocation reason. Nobody ruled that an agent reads another
-- agent's releases, and no screen does.
--
-- WHO MUST READ A RELEASE (the code census, comment-stripped, every `.from("on_camera_releases")` in app/ lib/ services/
-- workflows/ components/ hooks/ supabase/functions — 5 sites, all in lib/video/video-staging.ts, all through its `svc`
-- parameter): verifyOnCameraReleases (the render / post / paid-use check), recordOnCameraRelease, readOnCameraReleaseOwnership,
-- revokeOnCameraRelease, attachOnCameraReleaseToVideo. Their callers pass the service client after their own gate, with two
-- exceptions — lib/video/video-render-hold.ts evaluateVideoRenderHold passed its caller's `supabase`, and two callers hand it a
-- SESSION client (app/api/did/generate-video/route.ts, lib/kernel/video.ts submitVideoGenerationJob). Lane SQ-RS moved those two
-- reads to the service client behind the gate they already pass (requireAuth / the signed-in actor, the tenant from the session,
-- the read pinned to that tenant and that video). After that commit NO session-client path reads the table, so the narrowest
-- correct reach is none: the door is the server, as for every other write and read of this table.
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; lane SQ-RS evidence 10-sqrs.md §m1580):
--   LR-RS1  pg_policies public.on_camera_releases: on_camera_releases_tenant_select SELECT {authenticated}
--           qual ((brokerage_id = current_user_brokerage_id()) AND is_tenant_staff_seat()), md5(qual)
--           a7405170b6f551c8fda57792150b3ee8; service_role_on_camera_releases ALL {service_role} true / true. Nothing else.
--   LR-RS2  grants: authenticated REFERENCES, SELECT, TRIGGER; anon REFERENCES, TRIGGER; service_role all. RLS on, not forced.
--   LR-RS3  rows: 0. Triggers on_camera_release_is_final and on_camera_release_no_truncate present.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT policyname, cmd, roles, md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'on_camera_releases';
--   SELECT has_table_privilege('authenticated', 'public.on_camera_releases', 'SELECT');          -- t
--
-- AFTER (the owner runs these):
--   Positive: has_table_privilege('service_role', 'public.on_camera_releases', 'SELECT') = t and the policy
--     service_role_on_camera_releases is unchanged; a release written in a rolled-back block is read back by the service role.
--   Negative: has_table_privilege('authenticated', 'public.on_camera_releases', 'SELECT') = f and anon = f; a signed-in agent,
--     broker and admin of the release's own tenant each get 42501 on `SELECT count(*) FROM public.on_camera_releases`; the
--     policy on_camera_releases_tenant_select no longer exists.
--   Then: N28's PV-m1470-on_camera_releases-SELECT-authenticated row reads REFUSED. No cache regeneration (no column or CHECK).
--
-- ROLLBACK (exact; restores LR-RS1 / LR-RS2):
--   BEGIN;
--   GRANT SELECT ON public.on_camera_releases TO authenticated;
--   CREATE POLICY on_camera_releases_tenant_select ON public.on_camera_releases FOR SELECT TO authenticated
--     USING ((brokerage_id = public.current_user_brokerage_id()) AND public.is_tenant_staff_seat());
--   COMMIT;
--   (After it, md5(qual) of on_camera_releases_tenant_select reads a7405170b6f551c8fda57792150b3ee8 again.)
--
-- TOMBSTONE (CLAUDE.md §1 — every deletion names its survivor): on_camera_releases_tenant_select is dropped here. Its survivor
-- for every legitimate read is the service-client path of lib/video/video-staging.ts verifyOnCameraReleases (and its four
-- siblings in that file), reached only after each caller's own session gate.
--
-- CLOSES: PV-m1470-on_camera_releases-SELECT-authenticated (m1470 F3).

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF to_regclass('public.on_camera_releases') IS NULL THEN
    RAISE EXCEPTION 'm1580 refused: public.on_camera_releases does not exist (m1470 first).';
  END IF;
  IF (SELECT md5(qual) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'on_camera_releases'
        AND policyname = 'on_camera_releases_tenant_select') IS DISTINCT FROM 'a7405170b6f551c8fda57792150b3ee8' THEN
    RAISE EXCEPTION 'm1580 refused: on_camera_releases_tenant_select is not the m1470 text (drift, or already run).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'on_camera_releases'
                   AND policyname = 'service_role_on_camera_releases' AND roles = '{service_role}' AND cmd = 'ALL') THEN
    RAISE EXCEPTION 'm1580 refused: the service-role policy is missing, so the server path would lose the table too.';
  END IF;
END $$;

BEGIN;

REVOKE SELECT ON public.on_camera_releases FROM authenticated;
DROP POLICY on_camera_releases_tenant_select ON public.on_camera_releases;

COMMIT;
