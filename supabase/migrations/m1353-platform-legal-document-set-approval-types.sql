-- OWNER SQL PACKET — NOT APPLIED — Wave 159
--
-- m1353 — EVERY SUBSCRIBER LEGAL DOCUMENT CAN CARRY ITS OWN RECORDED APPROVAL, AND A DOCUMENT RECEIPT IS NEVER REWRITTEN
-- (wave 159, lane 159L resumed; gate G159-14 part, release gate G159-R3).
--
-- Owner: "the legal software privacy, terms pages and subscription legal documents need to be created for users of the platform
-- that need to be signed and [they must be] aware of when signing up."
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, and ONLY after licensed counsel has
-- approved the exact words of the documents it is for. No lane and no integrator applies it. Running it approves NOTHING: it only
-- lets an approval be recorded. Until it runs, ten of the twelve documents in the v2026-12-07 set can never be binding
-- (lib/legal/subscription-agreement.ts legalDocumentBinding: a document with no approval record type is "not binding"), and
-- production sign-up stays held (decideSubscriberLegalGate) — the safe direction.
--
-- WHAT IS TRUE TODAY (LIVE READ 2026-12-07, read-only, recorded in the lane report):
--   - platform_contract_templates_contract_type_check admits ('subscription_agreement', 'privacy_notice', 'consent_wording')
--     (scripts/check-vocabularies.ts agrees). platform_contract_templates holds 0 rows.
--   - platform_tos_acceptances: id, email, tos_version, accepted_at, ip_address, user_agent, content_sha256; UNIQUE (email,
--     tos_version); content_sha256 CHECK '^[0-9a-f]{64}$'; row-level security ON with no policy (service role only); 0 rows;
--     no trigger.
--
-- WHAT THIS CHANGES.
--   1. The contract_type CHECK gains one value per document of the set that has no approval type yet. A value is the document's
--      own key (lib/legal/platform-legal-texts.generated.ts `key`), so one spelling serves the code, the receipt and the record
--      (the repository's working rules: one vocabulary per function). The subscription agreement and the platform privacy notice
--      keep their existing types ('subscription_agreement', 'privacy_notice').
--   2. A document receipt — a platform_tos_acceptances row whose tos_version is "<document key>@<version label>#<first twelve
--      characters of the text fingerprint>" (lib/legal/subscription-agreement.ts legalReceiptVersionKey) — can be
--      inserted, never updated or deleted. The sign-up already writes these rows insert-if-absent; this makes the database say
--      the same. The older terms rows (a bare version such as '2026-07-01') are NOT touched: the existing re-acceptance writes
--      them with an upsert that updates accepted_at, and that keeps working.
--   No column is added. The receipt is linked to the new user and tenant by the platform evidence row
--   (superadmin_audit_log action 'platform_legal.receipts_linked', written by app/actions/auth/signup-brokerage.ts).
--
-- BEFORE readback (expect the three values above and no trigger; STOP if either differs):
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'platform_contract_templates_contract_type_check';
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.platform_tos_acceptances'::regclass AND NOT tgisinternal;
-- AFTER readback: the same two SELECTs — thirteen values; one trigger, platform_tos_acceptances_document_receipt_is_final.
-- AFTER applying: regenerate scripts/check-vocabularies.ts (the repository's working rules §3 — this changes a CHECK), then set
--   approvalContractType for each of the ten documents in lib/legal/subscription-agreement.ts PLATFORM_LEGAL_DOCUMENT_ROLES to its
--   own key, in the same change (scripts/wave159-l-guard.ts holds the roles to the CHECK).
-- ROLLBACK (owner SQL; the CHECK part only while no row uses a new value):
--   DROP TRIGGER IF EXISTS platform_tos_acceptances_document_receipt_is_final ON public.platform_tos_acceptances;
--   DROP FUNCTION IF EXISTS public.platform_tos_acceptances_document_receipt_is_final();
--   ALTER TABLE public.platform_contract_templates DROP CONSTRAINT IF EXISTS platform_contract_templates_contract_type_check;
--   ALTER TABLE public.platform_contract_templates ADD CONSTRAINT platform_contract_templates_contract_type_check
--     CHECK (contract_type IN ('subscription_agreement', 'privacy_notice', 'consent_wording'));
-- Tenant column / row security: no table is created and no policy changes. Owner-privileged: no.

BEGIN;

ALTER TABLE public.platform_contract_templates DROP CONSTRAINT IF EXISTS platform_contract_templates_contract_type_check;
ALTER TABLE public.platform_contract_templates ADD CONSTRAINT platform_contract_templates_contract_type_check
  CHECK (contract_type IN (
    'subscription_agreement', 'privacy_notice', 'consent_wording',
    'platform_terms', 'consumer_privacy_notice', 'cookie_notice', 'data_processing_addendum', 'ai_voice_likeness_rules',
    'acceptable_use_policy', 'calling_texting_consent_terms', 'fair_housing_statement', 'estimate_disclaimers',
    'electronic_records_consent'
  ));

COMMENT ON CONSTRAINT platform_contract_templates_contract_type_check ON public.platform_contract_templates IS
  'Wave 159 (159L, m1353): one approval type per subscriber legal document (the document key). An approved + active row for the exact version label and text fingerprint is what makes a version binding (lib/legal/subscription-agreement.ts legalDocumentBinding).';

CREATE OR REPLACE FUNCTION public.platform_tos_acceptances_document_receipt_is_final()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF position('@' IN OLD.tos_version) > 0 THEN
    RAISE EXCEPTION 'A legal document receipt (%) is final: it can be inserted, never changed or removed.', OLD.tos_version
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS platform_tos_acceptances_document_receipt_is_final ON public.platform_tos_acceptances;
CREATE TRIGGER platform_tos_acceptances_document_receipt_is_final
  BEFORE UPDATE OR DELETE ON public.platform_tos_acceptances
  FOR EACH ROW EXECUTE FUNCTION public.platform_tos_acceptances_document_receipt_is_final();

COMMIT;
