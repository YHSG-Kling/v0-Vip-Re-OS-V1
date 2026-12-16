-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216041920 m1470_a_real_person_on_camera_is_filmed_only_with_a_recorded_release; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §46). — Wave 159
-- Round Z, lane ZV (gates Z17 / RA06 — owner request 2026-12-13: professional video posts and ads, with an on-camera release
-- signed digitally on the spot, and a guardian's consent for a minor).
--
-- m1470 — A REAL PERSON ON CAMERA IS FILMED ONLY WITH A RECORDED RELEASE.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1470". No lane and no integrator applies it. Nothing in this file has
-- been run. Independent of every other packet; apply it on its own. The release WORDING (lib/video/video-staging.ts
-- ON_CAMERA_RELEASE_TEXT, version 2026-12-v1) is reviewed by counsel before the first real signature — that is a separate
-- owner action and this file does not approve it.
--
-- WHY. A client giving a testimonial, or a local answering an interview question, is a real person on camera who is not the
-- agent. The code now checks for a RECORDED release before ANY render (lib/video/video-render-hold.ts evaluateVideoRenderHold),
-- before any post (lib/video/video-staging.ts stageVideoForPublish) and before any paid ad (lib/ads/launch-assembler.ts
-- assembleAdFromCampaign → lib/ads/ad-creative-engine.ts packageVideoAdCreative). Before this packet the only "consent" was a
-- `video_metadata.testimonial_consent.verified` flag that nothing ever wrote (a writerless read) and any editor of the project
-- row could set. Until this table exists every check answers "not switched on yet" and HOLDS: nothing with a real person on
-- camera is rendered, posted or advertised (fail closed, CLAUDE.md §4).
--
-- EVALUATED FIRST (CLAUDE.md §1, architectural law 1 — extend before replacing). No survivor records a THIRD PARTY's release:
--   · public.contact_consent_events is the contact-PERMISSION ledger (texts, calls, email, mail). It is read as permission to
--     message a person: lib/kernel/compliance/check-suppression.ts counts ANY consented row on a contact as "the person's own
--     recorded consent". A media release written there would become permission to text that person — refused.
--   · public.agent_voice_consents (m1406 extends it) and public.agent_did_consents are the AGENT's own likeness and voice.
--   So the missing half is BUILT, additive only: one table, no change to any existing table.
--
-- WHAT IT ADDS (one transaction):
--   1. public.on_camera_releases — who is on camera, what they agreed to (organic posts, paid ads, or both), the exact release
--      text (version + SHA-256), how and when they signed, and, for a minor, the parent or guardian who signed for them. CHECKs
--      hold the shape in the database: at least one use; an adult signs in their own name; a minor's release carries the
--      guardian's name and signature; the fingerprint is 64 hex; a revocation is stamped whole.
--   2. Row-level security: tenant staff of the release's brokerage may READ it; only the service role writes (the one writer is
--      lib/video/video-staging.ts recordOnCameraRelease / revokeOnCameraRelease, reached from the session-gated server actions in
--      app/dashboard/marketing/video-staging/actions.ts — tenant from the SESSION, never the body). anon and authenticated lose
--      INSERT, UPDATE, DELETE and TRUNCATE on this table.
--   3. public.on_camera_release_is_final() (pinned search_path) — a release is evidence: DELETE is refused, TRUNCATE is refused,
--      and an UPDATE may only stamp the withdrawal (revoked_at / revoked_by / revoked_reason) once, changing nothing else.
--      THE FOREIGN-KEY RULE (wave 159 round Z, lane ZRA, B2 — one rule, chosen and written here): the referential actions on
--      this table must be able to run, so erasing a referenced row and rolling back a tenant still work. The trigger admits
--      exactly two more changes, and only when the row they answer for is already gone:
--        a. an ON DELETE SET NULL — an UPDATE whose only change is a reference column (video_project_id, subject_contact_id,
--           recorded_by, revoked_by) going NULL because the video, contact or user it named no longer exists. The release, the
--           name that signed, the text and the uses stay: erasing the contact unlinks the record, never destroys it.
--        b. an ON DELETE CASCADE from the brokerage — a DELETE when the release's brokerage row no longer exists (a tenant
--           rollback takes its releases with it, never one alone).
--      Before this rule the trigger raised check_violation inside every referential action, so deleting a referenced contact,
--      video, user or brokerage aborted. ON DELETE RESTRICT was the other choice and was NOT taken: it would block a contact's
--      erasure and a tenant rollback outright. Only the service role and the table owner can write here; both read every row,
--      so "already gone" is not a row hidden by row security.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT to_regclass('public.on_camera_releases');                                                     -- NULL
--   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'on_camera_release_is_final';                            -- 0
--   SELECT to_regclass('public.brokerages'), to_regclass('public.ai_video_projects'), to_regclass('public.contacts'),
--          to_regclass('public.users');                                                                  -- four non-NULL
--   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname IN ('current_user_brokerage_id', 'is_tenant_staff_seat');   -- 2
--
-- AFTER (the owner runs these):
--   SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'on_camera_releases';  -- 21
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.on_camera_releases'::regclass;              -- true
--   SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'on_camera_releases';   -- 2
--   SELECT has_table_privilege('authenticated', 'public.on_camera_releases', 'INSERT'),
--          has_table_privilege('anon', 'public.on_camera_releases', 'SELECT');                           -- false, false
--   Then, in ONE transaction that ends in ROLLBACK (pick any real brokerage id for :b):
--   BEGIN;
--     -- POSITIVE: an adult's release inserts (1 row).
--     INSERT INTO public.on_camera_releases (brokerage_id, subject_name, signed_name, signature_method, release_text_version,
--       release_text_sha256, uses_organic, uses_paid, signed_at)
--     VALUES (:b, 'Readback Person', 'Readback Person', 'typed_name', '2026-12-v1', repeat('a', 64), true, false, now())
--     RETURNING id;
--     -- NEGATIVE: a minor with no guardian signature is refused 23514.
--     INSERT INTO public.on_camera_releases (brokerage_id, subject_name, is_minor, signature_method, release_text_version,
--       release_text_sha256, uses_organic, uses_paid, signed_at)
--     VALUES (:b, 'Readback Minor', true, 'typed_name', '2026-12-v1', repeat('a', 64), true, false, now());
--   ROLLBACK;
--   BEGIN;
--     -- NEGATIVE: changing who signed is refused 23514 (the transaction aborts; ROLLBACK).
--     INSERT INTO public.on_camera_releases (brokerage_id, subject_name, signed_name, signature_method, release_text_version,
--       release_text_sha256, uses_organic, uses_paid, signed_at)
--     VALUES (:b, 'Readback Person', 'Readback Person', 'typed_name', '2026-12-v1', repeat('a', 64), true, false, now());
--     UPDATE public.on_camera_releases SET subject_name = 'Someone Else' WHERE brokerage_id = :b AND subject_name = 'Readback Person';  -- 23514
--   ROLLBACK;
--   BEGIN;
--     -- NEGATIVE: deleting is refused 23514.
--     INSERT INTO public.on_camera_releases (brokerage_id, subject_name, signed_name, signature_method, release_text_version,
--       release_text_sha256, uses_organic, uses_paid, signed_at)
--     VALUES (:b, 'Readback Person', 'Readback Person', 'typed_name', '2026-12-v1', repeat('a', 64), true, false, now());
--     DELETE FROM public.on_camera_releases WHERE brokerage_id = :b AND subject_name = 'Readback Person';                          -- 23514
--   ROLLBACK;
--   BEGIN;
--     -- B2 NEGATIVE: unlinking the person by hand while their contact still exists is refused 23514 (pick any contact :c of :b).
--     INSERT INTO public.on_camera_releases (brokerage_id, subject_name, subject_contact_id, signed_name, signature_method,
--       release_text_version, release_text_sha256, uses_organic, uses_paid, signed_at)
--     VALUES (:b, 'Readback Person', :c, 'Readback Person', 'typed_name', '2026-12-v1', repeat('a', 64), true, false, now());
--     UPDATE public.on_camera_releases SET subject_contact_id = NULL WHERE brokerage_id = :b AND subject_name = 'Readback Person';  -- 23514
--   ROLLBACK;
--   BEGIN;
--     -- B2 POSITIVE: erasing the contact the release names succeeds, and the release stays, unlinked (ends in ROLLBACK, so the
--     -- contact is not lost; pick a contact with no other records — another table's own rule may refuse the delete first).
--     INSERT INTO public.on_camera_releases (brokerage_id, subject_name, subject_contact_id, signed_name, signature_method,
--       release_text_version, release_text_sha256, uses_organic, uses_paid, signed_at)
--     VALUES (:b, 'Readback Person', :c, 'Readback Person', 'typed_name', '2026-12-v1', repeat('a', 64), true, false, now());
--     DELETE FROM public.contacts WHERE id = :c;                                                            -- 1 row (no 23514)
--     SELECT count(*), count(subject_contact_id) FROM public.on_camera_releases
--      WHERE brokerage_id = :b AND subject_name = 'Readback Person';                                       -- 1, 0
--   ROLLBACK;
--   (A brokerage delete — a tenant rollback — cascades by rule b; it is not read back here, because that would delete a real
--   tenant. The direct DELETE above, with the brokerage still present, is the rule's negative.)
--   BEGIN;
--     -- POSITIVE then NEGATIVE: a withdrawal stamps once (1 row), and a second withdrawal is refused 23514.
--     INSERT INTO public.on_camera_releases (brokerage_id, subject_name, signed_name, signature_method, release_text_version,
--       release_text_sha256, uses_organic, uses_paid, signed_at)
--     VALUES (:b, 'Readback Person', 'Readback Person', 'typed_name', '2026-12-v1', repeat('a', 64), true, false, now());
--     UPDATE public.on_camera_releases SET revoked_at = now(), revoked_reason = 'readback' WHERE brokerage_id = :b AND subject_name = 'Readback Person';  -- 1 row
--     UPDATE public.on_camera_releases SET revoked_at = now(), revoked_reason = 'again' WHERE brokerage_id = :b AND subject_name = 'Readback Person';     -- 23514
--   ROLLBACK;
--   Then regenerate the schema caches (scripts/generate-schema-snapshot.ts, the fk map, live-tables, and the vocabulary cache —
--   signature_method is a CHECK) so on_camera_releases is column-guarded, and remove the four `Code waiting on this packet` rows.
--
-- ROLLBACK (exact; only while no real release has been signed — a release is evidence, and dropping it destroys the record of
-- a person's consent. If any row exists, export it first and keep the export):
--   BEGIN;
--   DROP TRIGGER IF EXISTS on_camera_release_is_final ON public.on_camera_releases;
--   DROP TRIGGER IF EXISTS on_camera_release_no_truncate ON public.on_camera_releases;
--   DROP FUNCTION IF EXISTS public.on_camera_release_is_final();
--   DROP TABLE IF EXISTS public.on_camera_releases;
--   COMMIT;
--   (Re-runnable as written: on a table that is already gone, PostgreSQL 9.4 and later answer `DROP TRIGGER IF EXISTS … ON` it
--   with NOTICE "relation … does not exist, skipping", not an error — measured on PostgreSQL 16, wave 159 round Z, lane ZRA.)
--   (the code keeps working: every check answers "not switched on yet" and holds.)

BEGIN;

CREATE TABLE IF NOT EXISTS public.on_camera_releases (
  id                     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id           uuid        NOT NULL REFERENCES public.brokerages(id) ON DELETE CASCADE,
  video_project_id       uuid        REFERENCES public.ai_video_projects(id) ON DELETE SET NULL,
  subject_name           text        NOT NULL,
  subject_contact_id     uuid        REFERENCES public.contacts(id) ON DELETE SET NULL,
  is_minor               boolean     NOT NULL DEFAULT false,
  guardian_name          text,
  guardian_relationship  text,
  guardian_signed_name   text,
  signed_name            text,
  signature_method       text        NOT NULL,
  release_text_version   text        NOT NULL,
  release_text_sha256    text        NOT NULL,
  uses_organic           boolean     NOT NULL DEFAULT false,
  uses_paid              boolean     NOT NULL DEFAULT false,
  signed_at              timestamptz NOT NULL,
  recorded_by            uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  revoked_at             timestamptz,
  revoked_by             uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  revoked_reason         text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT on_camera_releases_subject_named CHECK (length(btrim(subject_name)) > 0),
  CONSTRAINT on_camera_releases_signature_method_check CHECK (signature_method IN ('typed_name', 'drawn', 'e_sign_provider')),
  CONSTRAINT on_camera_releases_some_use CHECK (uses_organic OR uses_paid),
  CONSTRAINT on_camera_releases_text_fingerprint CHECK (release_text_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT on_camera_releases_signer CHECK (
    (is_minor AND length(btrim(coalesce(guardian_name, ''))) > 0 AND length(btrim(coalesce(guardian_signed_name, ''))) > 0)
    OR (NOT is_minor AND length(btrim(coalesce(signed_name, ''))) > 0)
  ),
  CONSTRAINT on_camera_releases_revocation_whole CHECK (revoked_at IS NOT NULL OR (revoked_by IS NULL AND revoked_reason IS NULL))
);

CREATE INDEX IF NOT EXISTS on_camera_releases_brokerage_contact_idx ON public.on_camera_releases (brokerage_id, subject_contact_id);
CREATE INDEX IF NOT EXISTS on_camera_releases_video_project_idx ON public.on_camera_releases (video_project_id);

ALTER TABLE public.on_camera_releases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS on_camera_releases_tenant_select ON public.on_camera_releases;
CREATE POLICY on_camera_releases_tenant_select ON public.on_camera_releases FOR SELECT TO authenticated
  USING (brokerage_id = public.current_user_brokerage_id() AND public.is_tenant_staff_seat());

DROP POLICY IF EXISTS service_role_on_camera_releases ON public.on_camera_releases;
CREATE POLICY service_role_on_camera_releases ON public.on_camera_releases FOR ALL TO service_role USING (true) WITH CHECK (true);

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.on_camera_releases FROM anon, authenticated, PUBLIC;
REVOKE SELECT ON public.on_camera_releases FROM anon, PUBLIC;

CREATE OR REPLACE FUNCTION public.on_camera_release_is_final()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Nested, never one AND: OLD and NEW are unassigned in the statement-level TRUNCATE trigger, and SQL does not promise to
  -- short-circuit.
  IF TG_OP = 'UPDATE' THEN
    -- The one withdrawal stamp, changing nothing else.
    IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
       AND (to_jsonb(NEW) - ARRAY['revoked_at', 'revoked_by', 'revoked_reason']) = (to_jsonb(OLD) - ARRAY['revoked_at', 'revoked_by', 'revoked_reason']) THEN
      RETURN NEW;
    END IF;
    -- B2 rule a — an ON DELETE SET NULL: only reference columns change, and each one is unchanged or went NULL because the row
    -- it named no longer exists.
    IF (to_jsonb(NEW) - ARRAY['video_project_id', 'subject_contact_id', 'recorded_by', 'revoked_by'])
         = (to_jsonb(OLD) - ARRAY['video_project_id', 'subject_contact_id', 'recorded_by', 'revoked_by'])
       AND (NEW.video_project_id IS NOT DISTINCT FROM OLD.video_project_id
            OR (NEW.video_project_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.ai_video_projects v WHERE v.id = OLD.video_project_id)))
       AND (NEW.subject_contact_id IS NOT DISTINCT FROM OLD.subject_contact_id
            OR (NEW.subject_contact_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = OLD.subject_contact_id)))
       AND (NEW.recorded_by IS NOT DISTINCT FROM OLD.recorded_by
            OR (NEW.recorded_by IS NULL AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = OLD.recorded_by)))
       AND (NEW.revoked_by IS NOT DISTINCT FROM OLD.revoked_by
            OR (NEW.revoked_by IS NULL AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = OLD.revoked_by))) THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    -- B2 rule b — an ON DELETE CASCADE from the brokerage: the release goes with its tenant, never alone.
    IF NOT EXISTS (SELECT 1 FROM public.brokerages b WHERE b.id = OLD.brokerage_id) THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'An on-camera release is evidence: it can be signed and later withdrawn once, never changed or removed (%); only a deleted video, contact, user or brokerage it names may unlink or remove it.', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;

REVOKE ALL ON FUNCTION public.on_camera_release_is_final() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_camera_release_is_final ON public.on_camera_releases;
CREATE TRIGGER on_camera_release_is_final BEFORE UPDATE OR DELETE ON public.on_camera_releases
  FOR EACH ROW EXECUTE FUNCTION public.on_camera_release_is_final();

DROP TRIGGER IF EXISTS on_camera_release_no_truncate ON public.on_camera_releases;
CREATE TRIGGER on_camera_release_no_truncate BEFORE TRUNCATE ON public.on_camera_releases
  FOR EACH STATEMENT EXECUTE FUNCTION public.on_camera_release_is_final();

COMMIT;
