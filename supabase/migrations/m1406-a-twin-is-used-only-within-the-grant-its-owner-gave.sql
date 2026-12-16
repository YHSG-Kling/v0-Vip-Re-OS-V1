-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216035241 m1406_a_twin_is_used_only_within_the_grant_its_owner_gave; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §37). — Wave 159
-- (round Y, lane Y8) m1406 — A TWIN IS USED ONLY WITHIN THE GRANT ITS OWNER GAVE (DG-02, addendum 2026-12-09 §3, gate G159-N15).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1406". No lane and no integrator applies it. Apply BEFORE m1407.
--
-- WHY. agent_voice_consents (m1125, live since 2026-11-30; m1261, live since 2026-12-03) records THAT a person consented to their
-- cloned VOICE, for which USES and until when. It does not record WHERE the twin may appear (in the app, the client portal,
-- e-mail, text, inbound or outbound calls, a named website), TO WHOM (self, own team, known contacts, leads, the public),
-- WITH WHICH WORDS (reviewed by the person, an approved template, model-written), the device and network it was given from,
-- who recorded it and how, a fingerprint of the evidence, or which FACES (D-ID avatar, Simli face) it covers. DG-02 needs one
-- versioned grant ledger holding all of that; every render, call and playback asks it at use time
-- (lib/did/speech-route.ts checkTwinGrant).
--
-- SURVIVOR, NOT A NEW TABLE (CLAUDE.md §1, architectural laws 1 and 2). agent_voice_consents already holds identity
-- (consented_by_user_id = the session user, never a body value), owner (voice_owner_user_id), tenant (brokerage_id), agent
-- (agent_id), the voice (elevenlabs_voice_id), the provider attestation (m1261), the purposes (allowed_uses), expiry
-- (expires_at), withdrawal (revoked_at / revoked_by_user_id / revocation_reach) and the wording version. This packet EXTENDS it:
--   1. twin_grant jsonb — the grant's terms, exactly lib/did/contract.ts TwinGrantTerms: grantVersion, channels, domains,
--      recipientClasses, scriptClasses, identity {method 'authenticated_session', userId}, recordingMethod, recordedByUserId,
--      device {ip, userAgent, noticeVersion}, evidenceNote. NULL = a consent recorded before the ledger (what it may do is the
--      owner's switch, contract.ts PRE_LEDGER_CONSENT_DECISION).
--   2. evidence_sha256 text — SHA-256 over contract.ts twinGrantEvidenceText (who, whose, what, where, until, under which
--      wording, when). Written by the one writer (lib/did/voice-consent.ts writeTwinGrantRow), never by a person.
--   3. likeness_ids text[] NOT NULL DEFAULT '{}' — the D-ID avatar / Simli face ids the grant covers, with a GIN index so the
--      face gate (resolveLikenessOwnership) reads it by containment.
--   4. elevenlabs_voice_id loses NOT NULL — a FACE-ONLY grant names no voice. A row must name a voice or at least one face.
--   5. consented_by_user_id and source lose NOT NULL — STAFF-RECORDED EVIDENCE IS NOT CONSENT. A compliance / admin seat records
--      what it witnessed as a row with NO consenter and NO door; such a row is never live (every reader requires a consenter),
--      and the CHECKs below hold that a null consenter exists ONLY on a staff_recorded_evidence row, that a staff row's recorder
--      is not the person, and that a consent row's grant names the consenter as the identity AND the hand that recorded it.
--   6. agent_voice_consents_one_live is re-created so an evidence row (no consenter) and a face-only row (no voice) do not
--      collide with the person's one live consent for the voice.
-- Nothing is backfilled. Existing rows keep twin_grant NULL, evidence_sha256 NULL, likeness_ids '{}'; every new CHECK holds
-- for them (each has a voice, a consenter and a source; twin_grant NULL ⇔ evidence_sha256 NULL).
--
-- WRITER: lib/did/voice-consent.ts writeTwinGrantRow (the ONE writer of the three columns), behind app/actions/twin-studio.ts
-- confirmMyTwinGrant (the person) and recordTwinGrantEvidenceForAgent (staff evidence), service client after a session gate.
-- READER: lib/did/voice-consent.ts readTwinGrantTerms ← readVoiceConsent (the voice gate), readLikenessGrant (the face gate),
-- listMyTwins (the card).
-- BEFORE THIS IS APPLIED: the reader gets 42703 and relays "not switched on yet"; the writer gets PGRST204 and records NOTHING
-- (it never retries without the grant, which would record a wider consent than the person gave); a website widget, and any
-- face that has no ledger row, is refused. Pre-ledger voice consents keep working within their wording.
--
-- ROW SECURITY: unchanged by this file — brokerage_id stays NOT NULL and the m1125 tenant SELECT policy still applies; there is
-- no insert / update / delete policy (every write is the service client after a session gate). m1407 narrows who READS a row
-- (the new columns hold a network address and a device) and makes the history append-only.
--
-- BEFORE readback (STOP if any value differs):
--   SELECT column_name, is_nullable, data_type FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'agent_voice_consents'
--      AND column_name IN ('twin_grant','evidence_sha256','likeness_ids','elevenlabs_voice_id','consented_by_user_id','source')
--    ORDER BY 1;
--     -- 3 rows: consented_by_user_id NO uuid · elevenlabs_voice_id NO text · source NO text (the three new columns absent)
--   SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'agent_voice_consents';
--     -- 29 (m1261 read-back, 2026-12-03)
--   SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'agent_voice_consents_one_live';
--     -- CREATE UNIQUE INDEX agent_voice_consents_one_live ON public.agent_voice_consents USING btree (elevenlabs_voice_id) WHERE (revoked_at IS NULL)
--   SELECT count(*) AS rows, count(*) FILTER (WHERE revoked_at IS NULL) AS live FROM public.agent_voice_consents;
--     -- record both; they must be the same in the AFTER readback
--   SELECT conname FROM pg_constraint WHERE conrelid = 'public.agent_voice_consents'::regclass AND contype = 'c'
--      AND conname IN ('agent_voice_consents_evidence_sha256_shape','agent_voice_consents_twin_grant_terms',
--                      'agent_voice_consents_staff_evidence_is_not_consent','agent_voice_consents_grant_names_its_grantor',
--                      'agent_voice_consents_source_only_for_consent','agent_voice_consents_names_voice_or_face');
--     -- 0 rows
--
-- AFTER readback:
--   - The column query: 6 rows — consented_by_user_id YES uuid · elevenlabs_voice_id YES text · evidence_sha256 YES text ·
--     likeness_ids NO ARRAY · source YES text · twin_grant YES jsonb. The column count: 32.
--   - The constraint query: 6 rows. The index: ... WHERE ((revoked_at IS NULL) AND (consented_by_user_id IS NOT NULL) AND
--     (elevenlabs_voice_id IS NOT NULL)); agent_voice_consents_likeness_ids exists (gin). The row counts: unchanged.
--   - POSITIVE (a non-production branch, or BEGIN … ROLLBACK, with a real tenant <T>, agent <A>, the agent's user <U> and a
--     staff user <S> of <T>):
--       INSERT INTO public.agent_voice_consents (brokerage_id, agent_id, elevenlabs_voice_id, consent_version, consented_by_user_id,
--         source, voice_owner_user_id, allowed_uses, twin_grant, evidence_sha256, likeness_ids)
--       VALUES ('<T>', '<A>', NULL, 'v', '<U>', 'confirmation', '<U>', ARRAY['presentation_clips'],
--         '{"recordingMethod":"grantor_in_app_click","channels":["in_app"],"recipientClasses":["self"],"scriptClasses":["reviewed_by_person"],"identity":{"method":"authenticated_session","userId":"<U>"},"recordedByUserId":"<U>"}',
--         repeat('a', 64), ARRAY['avt_x']);                                   -- 1 row (a face-only grant by its owner)
--       the same with consented_by_user_id NULL, source NULL, recordingMethod 'staff_recorded_evidence', recordedByUserId '<S>'
--                                                                            -- 1 row (staff evidence, never live)
--   - NEGATIVE (each refused 23514, check_violation):
--       consented_by_user_id NULL with twin_grant NULL                       (agent_voice_consents_staff_evidence_is_not_consent)
--       consented_by_user_id '<U>' with recordingMethod 'staff_recorded_evidence'          (the same CHECK)
--       consented_by_user_id '<U>' with identity.userId '<S>'                (agent_voice_consents_grant_names_its_grantor)
--       a staff row with recordedByUserId '<U>' (the person recording "evidence" for themselves)          (the same CHECK)
--       elevenlabs_voice_id NULL and likeness_ids '{}'                       (agent_voice_consents_names_voice_or_face)
--       evidence_sha256 'abc'                                                (agent_voice_consents_evidence_sha256_shape)
--       twin_grant set and evidence_sha256 NULL, or channels '[]'            (agent_voice_consents_twin_grant_terms)
--       a consent row with source NULL                                       (agent_voice_consents_source_only_for_consent)
--
-- ROLLBACK (roll back m1407 first; refuses itself while any row depends on the new shape — export those rows first, consent
-- history is evidence):
--   BEGIN;
--   DO $$ BEGIN
--     IF EXISTS (SELECT 1 FROM public.agent_voice_consents
--                 WHERE elevenlabs_voice_id IS NULL OR consented_by_user_id IS NULL OR source IS NULL) THEN
--       RAISE EXCEPTION 'm1406 rollback refused: face-only grants or staff evidence rows exist';
--     END IF;
--   END $$;
--   DROP INDEX IF EXISTS public.agent_voice_consents_likeness_ids;
--   DROP INDEX IF EXISTS public.agent_voice_consents_one_live;
--   CREATE UNIQUE INDEX agent_voice_consents_one_live ON public.agent_voice_consents (elevenlabs_voice_id) WHERE revoked_at IS NULL;
--   ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_names_voice_or_face;
--   ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_source_only_for_consent;
--   ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_grant_names_its_grantor;
--   ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_staff_evidence_is_not_consent;
--   ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_twin_grant_terms;
--   ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_evidence_sha256_shape;
--   ALTER TABLE public.agent_voice_consents ALTER COLUMN source SET NOT NULL;
--   ALTER TABLE public.agent_voice_consents ALTER COLUMN consented_by_user_id SET NOT NULL;
--   ALTER TABLE public.agent_voice_consents ALTER COLUMN elevenlabs_voice_id SET NOT NULL;
--   ALTER TABLE public.agent_voice_consents DROP COLUMN IF EXISTS likeness_ids;
--   ALTER TABLE public.agent_voice_consents DROP COLUMN IF EXISTS evidence_sha256;
--   ALTER TABLE public.agent_voice_consents DROP COLUMN IF EXISTS twin_grant;
--   COMMIT;
--   (destructive: every grant's terms and fingerprint are lost; the consent rows themselves stay.)

BEGIN;

ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS twin_grant jsonb;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS evidence_sha256 text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS likeness_ids text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.agent_voice_consents ALTER COLUMN elevenlabs_voice_id DROP NOT NULL;
ALTER TABLE public.agent_voice_consents ALTER COLUMN consented_by_user_id DROP NOT NULL;
ALTER TABLE public.agent_voice_consents ALTER COLUMN source DROP NOT NULL;

-- The fingerprint is a SHA-256 hex digest, or absent.
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_evidence_sha256_shape;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_evidence_sha256_shape
  CHECK (evidence_sha256 IS NULL OR evidence_sha256 ~ '^[0-9a-f]{64}$');

-- A grant's terms and its fingerprint travel together, and the terms name at least one channel, the recipients, the script
-- kinds, how it was recorded and whose identity it was given under.
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_twin_grant_terms;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_twin_grant_terms CHECK (
  (twin_grant IS NULL AND evidence_sha256 IS NULL)
  OR (
    twin_grant IS NOT NULL AND evidence_sha256 IS NOT NULL
    AND jsonb_typeof(twin_grant) = 'object'
    AND (twin_grant ->> 'recordingMethod') IN ('grantor_in_app_click', 'grantor_enrollment', 'staff_recorded_evidence')
    AND CASE WHEN jsonb_typeof(twin_grant -> 'channels') = 'array' THEN jsonb_array_length(twin_grant -> 'channels') > 0 ELSE false END
    AND CASE WHEN jsonb_typeof(twin_grant -> 'recipientClasses') = 'array' THEN jsonb_array_length(twin_grant -> 'recipientClasses') > 0 ELSE false END
    AND CASE WHEN jsonb_typeof(twin_grant -> 'scriptClasses') = 'array' THEN jsonb_array_length(twin_grant -> 'scriptClasses') > 0 ELSE false END
    AND coalesce(twin_grant -> 'identity' ->> 'userId', '') <> ''
    AND coalesce(twin_grant ->> 'recordedByUserId', '') <> ''
  )
);

-- STAFF RECORD EVIDENCE; THEY NEVER CONSENT FOR THE PERSON. A row with no consenter exists only as staff-recorded evidence, and
-- a staff-recorded row never names a consenter.
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_staff_evidence_is_not_consent;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_staff_evidence_is_not_consent CHECK (
  (consented_by_user_id IS NULL) = (coalesce(twin_grant ->> 'recordingMethod', '') = 'staff_recorded_evidence')
);

-- The grant is the person's: its identity is the voice / face owner; on a consent row the consenter IS that owner and recorded
-- it with their own hand; on a staff row the recorder is someone else.
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_grant_names_its_grantor;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_grant_names_its_grantor CHECK (
  twin_grant IS NULL
  OR (
    (twin_grant -> 'identity' ->> 'userId') = voice_owner_user_id::text
    AND (
      (consented_by_user_id IS NOT NULL AND consented_by_user_id = voice_owner_user_id
        AND (twin_grant ->> 'recordedByUserId') = consented_by_user_id::text)
      OR (consented_by_user_id IS NULL AND (twin_grant ->> 'recordedByUserId') IS DISTINCT FROM voice_owner_user_id::text)
    )
  )
);

-- A consent names the door it came through; only evidence has none.
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_source_only_for_consent;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_source_only_for_consent CHECK (
  source IS NOT NULL OR consented_by_user_id IS NULL
);

-- A row is about a voice, a face, or both — never nothing.
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_names_voice_or_face;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_names_voice_or_face CHECK (
  elevenlabs_voice_id IS NOT NULL OR cardinality(likeness_ids) > 0
);

-- ONE live CONSENT per voice: evidence rows (no consenter) and face-only rows (no voice) are outside it.
DROP INDEX IF EXISTS public.agent_voice_consents_one_live;
CREATE UNIQUE INDEX agent_voice_consents_one_live ON public.agent_voice_consents (elevenlabs_voice_id)
  WHERE revoked_at IS NULL AND consented_by_user_id IS NOT NULL AND elevenlabs_voice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS agent_voice_consents_likeness_ids ON public.agent_voice_consents USING gin (likeness_ids);

COMMENT ON COLUMN public.agent_voice_consents.twin_grant IS
  'Wave 159 (Y8, DG-02): the grant''s terms (lib/did/contract.ts TwinGrantTerms) — channels, named websites, recipients, script kinds, identity, recording method, recorder, device. NULL = a consent recorded before the ledger.';
COMMENT ON COLUMN public.agent_voice_consents.evidence_sha256 IS
  'Wave 159 (Y8, DG-02): SHA-256 over lib/did/contract.ts twinGrantEvidenceText, computed by the one writer (lib/did/voice-consent.ts writeTwinGrantRow).';
COMMENT ON COLUMN public.agent_voice_consents.likeness_ids IS
  'Wave 159 (Y8, DG-02): the D-ID avatar / Simli face ids this grant covers. The face gate reads them by containment.';

COMMIT;
