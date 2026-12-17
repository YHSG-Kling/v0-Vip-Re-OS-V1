-- APPLIED LIVE 2026-12-03 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 158, lane 158G) — applied by the integrator and AWAITING OWNER ACCEPTANCE (additive only: 17 nullable columns and 8 shape CHECKs on one existing table that held 0 rows; no new table, no policy change, no trigger; read back: 29 columns, 11 CHECKs, 0 rows).
--
-- m1261 — A CLONED-VOICE CONSENT NAMES THE PROVIDER CHALLENGE IT WAS RECORDED UNDER, THE USES ITS OWNER GRANTED, ITS EXPIRY,
-- WHO THE VOICE BELONGS TO, AND HOW FAR A WITHDRAWAL REACHED (owner ruling 2026-12-03: "both elevenlabs and D-ID, etc. gives
-- instructions on what words need to be said in order to consent using the cloned voice"; directive W158-13).
--
-- Before this, agent_voice_consents (m1125, applied 2026-11-30) recorded THAT a person ticked the platform's attestation, but
-- not which provider requirement applied (D-ID's spoken fixed statement, ElevenLabs' generated captcha, or ElevenLabs' IVC
-- "right and consent" box), what was shown, the provider's own answer, which uses were granted (video narration, presentation
-- clips, marketing reels, standalone audio, the AI ISA's phone voice, the live video agent), or an end date.
-- Provider wording source: research/PROVIDER-EVIDENCE.md §6, retrieved 2026-12-03 (lib/did/contract.ts
-- VOICE_CLONE_PROVIDER_REQUIREMENTS holds the versioned records).
--
-- WRITER: lib/did/voice-consent.ts recordVoiceConsent (verifyProviderChallenge decides the provider columns — a provider answer
-- is stored as received, never synthesised) and revokeClonedVoiceEverywhere (revocation_reach). Service client behind a session
-- gate (app/api/elevenlabs/voice-clone, app/actions/twin-studio.ts confirmMyVoiceConsent / withdrawMyVoiceConsent).
-- READER: lib/did/voice-consent.ts readVoiceConsent (select *) ← lib/did/speech-route.ts decideCloneEligibility, the one rule
-- behind chooseSpeechRoute (D-ID) and gateClonedVoice (ElevenLabs direct synthesis, the phone voice, cached narration).
-- BEFORE THIS IS APPLIED: readers use select("*") and treat absent columns as a pre-158 row (legacy uses, IVC class — held by
-- default); a writer that sends any of these columns is refused (PGRST204) and reports "can't be recorded right now".
--
-- Tenant column / row security: unchanged — brokerage_id stays NOT NULL and the m1125 tenant SELECT policy still applies; no
-- insert / update / delete policy (every write is the service client after a session gate).
-- Rollback: ALTER TABLE public.agent_voice_consents DROP CONSTRAINT …; DROP COLUMN … (owner SQL — destructive: provider evidence
-- and grants recorded under it are lost).

ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS voice_owner_user_id uuid REFERENCES public.users(id);
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS allowed_uses text[];
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS provider_product text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS challenge_kind text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS challenge_version text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS challenge_language text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS challenge_text_shown text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS capture_method text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS clone_account text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS provider_verification_status text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS provider_verification_id text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS provider_verified_voice_id text;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS provider_response jsonb;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS provider_verified_at timestamptz;
ALTER TABLE public.agent_voice_consents ADD COLUMN IF NOT EXISTS revocation_reach jsonb;

ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_allowed_uses_check;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_allowed_uses_check CHECK (
  allowed_uses IS NULL OR (cardinality(allowed_uses) > 0 AND allowed_uses <@ ARRAY['video_narration','presentation_clips','marketing_reels','standalone_tts','ai_isa_phone','live_avatar_agent']::text[]));
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_provider_check;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_provider_check CHECK (provider IS NULL OR provider IN ('did','elevenlabs'));
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_provider_product_check;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_provider_product_check CHECK (provider_product IS NULL OR provider_product IN ('clone_voice','ivc','pvc'));
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_challenge_kind_check;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_challenge_kind_check CHECK (challenge_kind IS NULL OR challenge_kind IN ('fixed_statement','provider_generated_challenge','provider_attestation'));
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_capture_method_check;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_capture_method_check CHECK (capture_method IS NULL OR capture_method IN ('in_app_microphone','in_app_camera','provider_hosted','attestation_click'));
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_clone_account_check;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_clone_account_check CHECK (clone_account IS NULL OR clone_account IN ('voice_owner_own_account','platform_account'));
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_verification_status_check;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_verification_status_check CHECK (provider_verification_status IS NULL OR provider_verification_status IN ('verified','failed','pending','not_applicable'));
-- A provider-verified kind is only "verified" with the provider's answer on the row (never a bare claim).
ALTER TABLE public.agent_voice_consents DROP CONSTRAINT IF EXISTS agent_voice_consents_verified_has_response;
ALTER TABLE public.agent_voice_consents ADD CONSTRAINT agent_voice_consents_verified_has_response CHECK (
  provider_verification_status IS DISTINCT FROM 'verified' OR (provider_response IS NOT NULL AND provider_verified_voice_id IS NOT NULL));

COMMENT ON COLUMN public.agent_voice_consents.allowed_uses IS
  'Wave 158 (158G): the uses the voice owner granted. NULL = a pre-158 row, read as video narration, presentation clips, marketing reels and the live agent (the m1125 attestation wording), never standalone audio or the phone.';
COMMENT ON COLUMN public.agent_voice_consents.challenge_version IS
  'Wave 158 (158G): the version of the provider requirement (lib/did/contract.ts VOICE_CLONE_PROVIDER_REQUIREMENTS) the consent was recorded under. A newer version requires re-consent.';
COMMENT ON COLUMN public.agent_voice_consents.provider_response IS
  'Wave 158 (158G): the provider''s own answer to the consent recording, stored as received (http_status, body).';
