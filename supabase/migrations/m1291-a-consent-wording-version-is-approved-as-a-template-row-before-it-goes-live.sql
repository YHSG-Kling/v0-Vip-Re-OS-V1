-- APPLIED LIVE 2026-12-03 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 158, lane 158J) — applied by the integrator and AWAITING OWNER ACCEPTANCE (one CHECK widened on platform_contract_templates, which held 0 rows, to admit consent_wording; read back: the CHECK names subscription_agreement, privacy_notice and consent_wording). No approval row was written: every stored consent wording still reads HELD until the owner records one.
--
-- m1291 — A CONSENT WORDING VERSION GOES LIVE ONLY ON A RECORDED APPROVAL OF THAT EXACT TEXT (owner, 2026-12-03: "make sure all
-- forms have proper legal terms for tcpa, collection of data, etc."; directive W158-12: "The model can draft; it cannot certify
-- legal compliance").
--
-- The platform's regulated consent wordings (TCPA express written consent, the Florida line, e-mail opt-in, the notice at
-- collection, the AI-voice call disclosure) are drafted as versioned data in lib/kernel/compliance/consent-component.ts
-- CONSENT_WORDING_STORE with status `draft_requires_approval`. Activation is the existing template machinery already used for
-- the privacy notice (m1185): ONE platform_contract_templates row per approved version —
--   contract_type   'consent_wording'
--   name            the store key (e.g. 'tcpa_express_written_consent')
--   version_label   the store version (e.g. 'tcpa-pewc-2026-12-03.draft' — counsel may approve a renamed version; the code's
--                   version must then be bumped to match, or the row matches nothing)
--   body_text       the exact template text
--   content_sha256  sha-256 (lowercase hex) of that exact text — the reader recomputes it from the code and refuses a mismatch
--   approval_status 'approved', is_active true, approved_by / approved_at naming the approver
-- The reader is lib/kernel/compliance/require-contact-consent.ts resolveConsentWordingActivation (pure rule:
-- consent-component.ts consentWordingActivation). No product code writes these rows; they are the owner's / counsel's.
--
-- Live definition read from scripts/check-vocabularies.ts (generated from the live catalog): platform_contract_templates
-- contract_type CHECK admits ('privacy_notice', 'subscription_agreement') — m1185 widened it from m481's single value.
--
-- Tenant column / row security: no table is created and no policy changes (platform_contract_templates is a platform table with
-- its existing policies). Additive: the CHECK only gains a value.
-- Owner-privileged: no (ordinary DDL on an existing public table).
-- After applying: regenerate scripts/check-vocabularies.ts (CLAUDE.md §3 — this changes a CHECK).
-- Rollback (owner SQL, only while no 'consent_wording' row exists): restore the CHECK to ('subscription_agreement', 'privacy_notice').

ALTER TABLE public.platform_contract_templates DROP CONSTRAINT IF EXISTS platform_contract_templates_contract_type_check;
ALTER TABLE public.platform_contract_templates ADD CONSTRAINT platform_contract_templates_contract_type_check
  CHECK (contract_type IN ('subscription_agreement', 'privacy_notice', 'consent_wording'));

COMMENT ON CONSTRAINT platform_contract_templates_contract_type_check ON public.platform_contract_templates IS
  'Wave 158 (158J, m1291): consent_wording = an owner / counsel approval of one exact consent wording version (lib/kernel/compliance/consent-component.ts CONSENT_WORDING_STORE).';
