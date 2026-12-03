-- APPLIED LIVE 2026-11-30 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 157, lane 157R.2) — applied by the integrator (additive: four nullable columns, two CHECKs and one partial unique index on privacy_acceptances, which held 0 rows; one CHECK widened on platform_contract_templates to admit privacy_notice; read back: 15 columns, both CHECKs and the index present).
--
-- m1185 — PRIVACY NOTICE EVIDENCE KEEPS THE LEGAL DISTINCTION (owner ruling D07: "Versioned privacy notice / acknowledgment / consent
-- evidence, with correct legal distinction and revocation"). Wave 156 §12 item 11: privacy_acceptances had NO writer, and its one
-- shape — a row with accepted_at — could not say whether a notice was merely SHOWN, ACKNOWLEDGED, or CONSENTED to, nor record a
-- REVOCATION that later readers must honour.
--
-- Live definitions (from scripts/1064-data-subject-requests.sql, m1066, and scripts/check-vocabularies.ts — not re-read live in this
-- lane, no credentials): privacy_acceptances (id, user_id, contact_id, brokerage_id, policy_type CHECK in ('privacy_policy',
-- 'tcpa_consent','ccpa_notice','gdpr_notice','terms_of_service','cookie_policy'), policy_version, accepted_at default now(),
-- accepted_ip, accepted_ua, acceptance_text, content_sha256 (m1066); CHECK user_id or contact_id); 0 rows on 2026-11-25.
-- platform_contract_templates.contract_type CHECK admits only 'subscription_agreement' (m481).
--
-- WHAT THIS ADDS:
--   1. privacy_acceptances.evidence_kind — 'notice_shown' | 'acknowledged' | 'consented' | 'revoked'. NULL = a row written before
--      this migration (there are none today); the writer always sets it.
--   2. privacy_acceptances.notice_template_id → platform_contract_templates(id): WHICH approved notice version the evidence is about
--      (its version_label and content_sha256 are copied onto the row as policy_version / content_sha256 at write time).
--   3. privacy_acceptances.revokes_acceptance_id → privacy_acceptances(id): a revocation names the consent it withdraws; only a
--      revocation does (CHECK), and a consent is revoked at most once (partial unique index).
--   4. privacy_acceptances.recorded_by_user_id → users(id): who recorded the row — the signed-in subject themself, the staff member
--      who fulfilled a DSAR opt-out (a revocation), or NULL for a public consented capture (the subject is then a CONTACT: the
--      existing contact_id column; no notice row is written there unless an approved notice is active).
--   5. platform_contract_templates.contract_type admits 'privacy_notice', so a notice version is authored, approved (draft banner
--      refused, content hash required, approver named) and activated through the existing m481 / m959 template machinery.
--      lib/legal/subscription-agreement.ts activateSubscriptionTemplate now retires only active versions of the SAME type.
--
-- WRITER: lib/privacy/privacy-notice-evidence.ts recordPrivacyNoticeEvidence (service client, after the session gate in
-- app/actions/privacy/privacy-notice.ts). Before this migration is applied the insert names absent columns and PostgREST refuses
-- the WHOLE row (PGRST204 / 42703); the writer then refuses in words — evidence is never written without its kind.
-- READER: privacyConsentState (same module) — the latest consent of a subject for a policy type counts only if no revocation names it.
--
-- Tenant column / row security: no table is created and no policy changes. privacy_acceptances keeps its brokerage_id and its
-- existing policies (tenant read; writes by the service client after the session gate).
-- Rollback (owner SQL — destructive): DROP INDEX privacy_acceptances_one_revocation_per_consent; ALTER TABLE … DROP CONSTRAINT …;
-- ALTER TABLE public.privacy_acceptances DROP COLUMN evidence_kind, DROP COLUMN notice_template_id, DROP COLUMN revokes_acceptance_id,
-- DROP COLUMN recorded_by_user_id; restore platform_contract_templates_contract_type_check to ('subscription_agreement') once no
-- 'privacy_notice' row exists.

ALTER TABLE public.privacy_acceptances ADD COLUMN IF NOT EXISTS evidence_kind text;
ALTER TABLE public.privacy_acceptances DROP CONSTRAINT IF EXISTS privacy_acceptances_evidence_kind_check;
ALTER TABLE public.privacy_acceptances ADD CONSTRAINT privacy_acceptances_evidence_kind_check
  CHECK (evidence_kind IS NULL OR evidence_kind IN ('notice_shown', 'acknowledged', 'consented', 'revoked'));

ALTER TABLE public.privacy_acceptances ADD COLUMN IF NOT EXISTS notice_template_id uuid REFERENCES public.platform_contract_templates(id) ON DELETE RESTRICT;
ALTER TABLE public.privacy_acceptances ADD COLUMN IF NOT EXISTS revokes_acceptance_id uuid REFERENCES public.privacy_acceptances(id) ON DELETE RESTRICT;
ALTER TABLE public.privacy_acceptances ADD COLUMN IF NOT EXISTS recorded_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.privacy_acceptances DROP CONSTRAINT IF EXISTS privacy_acceptances_revocation_names_consent_check;
ALTER TABLE public.privacy_acceptances ADD CONSTRAINT privacy_acceptances_revocation_names_consent_check
  CHECK (CASE WHEN evidence_kind IS NULL THEN revokes_acceptance_id IS NULL
              ELSE (evidence_kind = 'revoked') = (revokes_acceptance_id IS NOT NULL) END);

CREATE UNIQUE INDEX IF NOT EXISTS privacy_acceptances_one_revocation_per_consent
  ON public.privacy_acceptances (revokes_acceptance_id) WHERE revokes_acceptance_id IS NOT NULL;

ALTER TABLE public.platform_contract_templates DROP CONSTRAINT IF EXISTS platform_contract_templates_contract_type_check;
ALTER TABLE public.platform_contract_templates ADD CONSTRAINT platform_contract_templates_contract_type_check
  CHECK (contract_type IN ('subscription_agreement', 'privacy_notice'));

COMMENT ON COLUMN public.privacy_acceptances.evidence_kind IS
  'Wave 157 (157R.2, D07): notice_shown (served to the subject) ≠ acknowledged (the subject confirmed receipt) ≠ consented (an affirmative, purpose-specific agreement) ≠ revoked (withdraws the consent named by revokes_acceptance_id). Written by lib/privacy/privacy-notice-evidence.ts.';
COMMENT ON COLUMN public.privacy_acceptances.notice_template_id IS
  'Wave 157 (157R.2, D07): the approved platform_contract_templates row (contract_type privacy_notice) the evidence is about.';
