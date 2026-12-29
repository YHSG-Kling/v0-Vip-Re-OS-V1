-- OWNER APPROVED AND APPLIED 2026-12-23 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator on the owner's ruling of 2026-12-23 ("photo presenter consent - yes"), after the integrator's review of the packet against the live BEFORE state (it matched: 12 columns, 0 rows, the four indexes named below, and agent_voice_consents_revoked_by_user_id_fkey with no ON DELETE, which this mirrors) and a rolled-back proof of the body run twice (cols=14 second_live=23505 stamp1=1 stamp2=0 new_after_withdraw=accepted shape=23514; afterwards 12 columns, 0 rows, the original indexes) — ledger 20261223180125 m1597_photo_presenter_consent_can_be_withdrawn; AFTER readback: 14 columns, revoked_at and revoked_by_user_id nullable, agent_did_consents_revocation_shape and agent_did_consents_revoked_by_user_id_fkey present, agent_did_consents_one_live_verified present, agent_did_consents_one_verified absent, 0 rows. The rolled-back proof and the AFTER readback are kept outside git (round QZ evidence 16-m1597-applied.md). — Wave 159
-- (Dec 23, lane MD2c — owner ruling 2026-12-23: "an agent can withdraw their own photo-presenter on-camera consent") — written by
-- the lane; only the owner or the integrator runs it. The header above is the exact first line scripts/packet-register.ts HEADER
-- admits (it is the one place this file states its status, so the owner's stamp replaces it whole); the round and lane ride here.
--
-- m1597 — A PHOTO PRESENTER'S ON-CAMERA CONSENT CAN BE WITHDRAWN
--
-- WHO RUNS IT: the owner or the integrator (they review, prove and apply it), through the Supabase MCP (project
-- hrvaqgvukzxfskkcrwbt) or the SQL editor as postgres. ONE TRANSACTION. Independent of every other packet.
--
-- WHY. public.agent_did_consents holds the consent an agent records on camera (the passcode read aloud) before a photo or a video
-- of them may drive a talking avatar (lib/did/avatar-consent-gate.ts). It could not be withdrawn: its status CHECK holds pending /
-- verified / failed and nothing else, so lane MD2b reported the gap to the owner, and the owner ruled it closed.
--
-- THE VOCABULARY (CLAUDE.md §6, one vocabulary per function). A withdrawal is already spelled on public.agent_voice_consents as two
-- columns, revoked_at timestamptz and revoked_by_user_id uuid REFERENCES public.users(id), held together by
-- agent_voice_consents_revocation_shape CHECK ((revoked_at IS NULL) = (revoked_by_user_id IS NULL)). This packet MIRRORS them,
-- names included. NO status value is added: the status CHECK stays pending / verified / failed, so scripts/check-vocabularies.ts
-- does not move (the shape CHECK below holds no value list). The row is kept, never deleted: it is the evidence of what was
-- agreed and when, and of who withdrew it.
--
-- THE INDEX. agent_did_consents_one_verified is UNIQUE (agent_id) WHERE status = 'verified'. A withdrawn consent keeps status
-- 'verified' (it WAS verified; revoked_at says it is withdrawn), so with that index an agent who withdrew could never record a new
-- consent: POST /api/did/consent/verify's UPDATE to 'verified' would be refused (23505). It is replaced by the same index over the
-- consents that still stand (… AND revoked_at IS NULL): still at most ONE live verified consent per agent, and a withdrawn one
-- stays on file beside a new one. The new index is created before the old one is dropped, so there is no moment with neither.
--
-- WHAT READS IT (the code half, merged before this runs — it works before AND after):
--   · lib/did/consent.ts readOnCameraConsent — the one read; findVerifiedConsent is its "verified" projection, so the D-ID mint,
--     the avatar gate, the Simli face and Twin Studio's readiness read a withdrawn consent as no consent. BEFORE this packet runs
--     its select names revoked_at and is refused (42703): every reader then reads "could not be read", which is never consent —
--     the render door HOLDS the video and retries, the gate refuses (fail closed). Live holds 0 rows, so nothing changes today.
--   · app/actions/twin-studio.ts withdrawMyOnCameraConsent — the one write (compare-and-set on revoked_at IS NULL, counted). BEFORE
--     this packet runs it says "not available yet" and changes nothing (42703 on its read, PGRST204 on its write).
--
-- BEFORE readback (live, read-only, 2026-12-23):
--   · public.agent_did_consents: 12 columns — id, agent_id, brokerage_id (nullable), did_consent_id, consent_text, language,
--     status, failure_reason, source_url, verified_at, created_at, updated_at; 0 rows.
--   · indexes: agent_did_consents_pkey (id), agent_did_consents_did_id_key UNIQUE (did_consent_id), agent_did_consents_one_verified
--     UNIQUE (agent_id) WHERE status = 'verified', agent_did_consents_agent (agent_id, status).
--   · constraints: agent_did_consents_agent_id_fkey → agents(id) ON DELETE CASCADE, agent_did_consents_brokerage_id_fkey →
--     brokerages(id) ON DELETE RESTRICT, agent_did_consents_status_check (pending / verified / failed).
--   · policies: agent_did_consents_tenant_read (SELECT, brokerage_id IN user_brokerage_ids()); no write policy (the server writes).
--   SELECT column_name, data_type, is_nullable FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'agent_did_consents' ORDER BY ordinal_position;
--   SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'agent_did_consents';
--   SELECT count(*) FROM public.agent_did_consents;
--
-- AFTER readback (expected): 14 columns, revoked_at timestamptz NULL and revoked_by_user_id uuid NULL (FK → users(id));
-- agent_did_consents_revocation_shape present; agent_did_consents_one_live_verified UNIQUE (agent_id) WHERE status = 'verified' AND
-- revoked_at IS NULL present; agent_did_consents_one_verified absent; 0 rows rewritten.
--   Positive: a verified row stamped revoked_at + revoked_by_user_id is accepted, and a second verified row for that agent is then
--   accepted (the withdrawn one stays). Negative: revoked_at without revoked_by_user_id (or the reverse) is refused (23514); a
--   second LIVE verified row for one agent is refused (23505).
--
-- ROLLBACK (exact, one transaction). PRECONDITION: no row has revoked_at set — rolling back over a withdrawal would turn a
-- consent its owner withdrew back into a live one. STOP if `SELECT count(*) FROM public.agent_did_consents WHERE revoked_at IS
-- NOT NULL` is not 0.
--   CREATE UNIQUE INDEX IF NOT EXISTS agent_did_consents_one_verified ON public.agent_did_consents (agent_id) WHERE status = 'verified';
--   DROP INDEX IF EXISTS public.agent_did_consents_one_live_verified;
--   ALTER TABLE public.agent_did_consents DROP CONSTRAINT IF EXISTS agent_did_consents_revocation_shape;
--   ALTER TABLE public.agent_did_consents DROP COLUMN IF EXISTS revoked_by_user_id;
--   ALTER TABLE public.agent_did_consents DROP COLUMN IF EXISTS revoked_at;
--
-- ADDITIVE AND IDEMPOTENT: two nullable columns (IF NOT EXISTS), a shape CHECK added only when absent, an index created only when
-- absent and the old one dropped only when present. No data is rewritten.

ALTER TABLE public.agent_did_consents ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
ALTER TABLE public.agent_did_consents ADD COLUMN IF NOT EXISTS revoked_by_user_id uuid REFERENCES public.users(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'agent_did_consents_revocation_shape' AND conrelid = 'public.agent_did_consents'::regclass
  ) THEN
    ALTER TABLE public.agent_did_consents
      ADD CONSTRAINT agent_did_consents_revocation_shape CHECK ((revoked_at IS NULL) = (revoked_by_user_id IS NULL));
  END IF;
END $$;

COMMENT ON COLUMN public.agent_did_consents.revoked_at IS
  'When the agent WITHDREW this on-camera consent (null = it stands). The vocabulary of agent_voice_consents.revoked_at (CLAUDE.md §6). Written only by app/actions/twin-studio.ts withdrawMyOnCameraConsent; read by lib/did/consent.ts readOnCameraConsent. m1597.';
COMMENT ON COLUMN public.agent_did_consents.revoked_by_user_id IS
  'Who withdrew it (users.id) — the likeness owner themselves. The vocabulary of agent_voice_consents.revoked_by_user_id; set together with revoked_at (agent_did_consents_revocation_shape). m1597.';

CREATE UNIQUE INDEX IF NOT EXISTS agent_did_consents_one_live_verified
  ON public.agent_did_consents (agent_id) WHERE status = 'verified' AND revoked_at IS NULL;
DROP INDEX IF EXISTS public.agent_did_consents_one_verified;
