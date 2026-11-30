-- WRITTEN, NOT APPLIED (wave 157, lane 157G). Additive: one new table, its indexes, row security with one tenant SELECT
-- policy. No existing table, column, constraint or policy is changed. Needs no owner-privileged role beyond the
-- integrator's usual migration role (CREATE TABLE / CREATE POLICY on public).
--
-- m1125 — A CLONED VOICE IS USED ONLY UNDER A RECORDED, REVOCABLE CONSENT (owner ruling 157G-4: "agent consent for cloned
-- voice and likeness … revocation"). Before this, the only "licence" for an ElevenLabs Instant Voice Clone was inferred:
-- a clone at agent_voice_profiles.training_status='ready' (lib/did/speech-route.ts resolveVoiceOwnership, wave 157 round 1).
-- Nothing recorded WHO consented, WHEN, to WHICH wording, or that they later WITHDREW it.
--
-- WHY NOT EXTEND THE SURVIVOR (agent_did_consents, m322) — read 2026-11-30 from m322 and scripts/schema-snapshot.ts:
--   · its did_consent_id is NOT NULL — every row is a consent D-ID minted and verified (a passcode performed on camera). A
--     voice consent has no D-ID id; a placeholder value would be a fabricated provider reference.
--   · its partial UNIQUE index agent_did_consents_one_verified (agent_id) WHERE status='verified' allows ONE verified row
--     per agent — a voice row would collide with the agent's likeness consent.
--   · its readers (lib/did/consent.ts findVerifiedConsent, lib/did/avatar-consent-gate.ts, lib/providers/simli/faces.ts,
--     lib/video/avatar-track-submit.ts:238, app/api/did/consent/*) select status='verified' with NO kind filter: a voice
--     row there would silently unlock video-twin creation and Simli faces without the on-camera passcode.
--   Carrying a second kind would mean changing that index and every reader's meaning; a separate table is the additive,
--   non-loosening choice (CLAUDE.md §1: the survivor keeps its one job).
--
-- WRITERS: app/api/elevenlabs/voice-clone/route.ts (the enrollment door records the consent shown with the sample) and
-- app/actions/twin-studio.ts confirmMyVoiceConsent / withdrawMyVoiceConsent (the one-step confirm for a clone enrolled
-- before this table, and revocation) — all through lib/did/voice-consent.ts, with the SERVICE client after a session gate.
-- READER: lib/did/voice-consent.ts readVoiceConsent ← lib/did/speech-route.ts resolveVoiceOwnership ← chooseSpeechRoute
-- (every D-ID render and every live-agent turn), and listMyTwins (the card's consent state).
--
-- THE WORDING IS COUNSEL'S. consent_version names the wording version shown (lib/did/contract.ts VOICE_CONSENT_WORDING);
-- wording_status records whether that wording was approved. Until the owner / counsel approve a text it is
-- 'pending_owner_counsel_approval' — no legal text is invented here or in the app.
--
-- Rollback: DROP TABLE public.agent_voice_consents (owner SQL — destructive; consent history is lost).

create table if not exists public.agent_voice_consents (
  id uuid primary key default gen_random_uuid(),
  brokerage_id uuid not null references public.brokerages(id) on delete cascade,
  -- agents.id of the person whose voice it is; NULL for a tenant voice (the brokerage's ISA default voice).
  agent_id uuid references public.agents(id) on delete cascade,
  elevenlabs_voice_id text not null,
  consent_version text not null,
  wording_status text not null default 'pending_owner_counsel_approval'
    check (wording_status in ('pending_owner_counsel_approval', 'approved')),
  -- users.id who gave the consent (the session user — never a body value).
  consented_by_user_id uuid not null references public.users(id),
  consented_at timestamptz not null default now(),
  -- 'enrollment' (recorded with the sample) or 'confirmation' (the one-step confirm for a clone enrolled earlier).
  source text not null check (source in ('enrollment', 'confirmation')),
  revoked_at timestamptz,
  revoked_by_user_id uuid references public.users(id),
  created_at timestamptz not null default now(),
  constraint agent_voice_consents_revocation_shape check ((revoked_at is null) = (revoked_by_user_id is null))
);

comment on table public.agent_voice_consents is
  'Wave 157 (157G): recorded, revocable consent for a cloned ElevenLabs voice. A clone is spoken (D-ID render, live agent) only while a row for its voice id has revoked_at IS NULL. Wording versioned; wording_status stays pending_owner_counsel_approval until counsel approves a text.';

-- ONE live consent per voice; withdrawn rows accumulate as history.
create unique index if not exists agent_voice_consents_one_live
  on public.agent_voice_consents (elevenlabs_voice_id) where revoked_at is null;
create index if not exists agent_voice_consents_voice on public.agent_voice_consents (elevenlabs_voice_id);
create index if not exists agent_voice_consents_tenant on public.agent_voice_consents (brokerage_id, agent_id);

alter table public.agent_voice_consents enable row level security;

-- Tenant members READ their tenant's consent rows (the same predicate m322 uses for agent_did_consents). No insert /
-- update / delete policy: every write goes through the service client behind a session gate (lib/did/voice-consent.ts).
drop policy if exists agent_voice_consents_tenant_read on public.agent_voice_consents;
create policy agent_voice_consents_tenant_read on public.agent_voice_consents
  for select using (brokerage_id in (select user_brokerage_ids()));
