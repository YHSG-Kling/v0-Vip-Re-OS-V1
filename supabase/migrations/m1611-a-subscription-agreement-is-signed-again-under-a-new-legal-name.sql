-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- (wave 160, lane LEGAL r3b). The integrator applies it; no lane does.
-- ─────────────────────────────────────────────────────────────────────────────
-- m1611 — A SUBSCRIPTION AGREEMENT IS SIGNED AGAIN UNDER A NEW LEGAL NAME
--
-- OWNER RULING (2026-12-31): "for the billing/subsciption etc. agreements, should fill in the blanks by using the ifnormation
-- based on the account or intake form." The agreement is now signed FILLED from the brokerage's record, and the signed copy keeps
-- the legal entity it bound (signatory -> legal_entity -> name). When the brokerage's record later names another legal entity,
-- the agreement is put to the brokerage again (app/actions/admin/subscription-agreement.ts signSubscriptionAgreementAction, and the
-- re-acceptance banner through app/actions/public/tos-acceptance.ts checkCurrentUserTosStatusAction).
--
-- WHY: m481 allows ONE signature per brokerage per template (tenant_contract_signatures_once). The second signature, under the
-- new name, is refused by that constraint, so until this is applied the door says the signature was not recorded and the banner
-- keeps asking (fail closed: never shown as signed). This keeps ONE signature per brokerage, template AND signed legal name — a
-- repeat under the same name is still refused, and no earlier row is updated or deleted (m959's immutability is unchanged).
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.tenant_contract_signatures drop constraint if exists tenant_contract_signatures_once;

create unique index if not exists tenant_contract_signatures_once_per_legal_name
  on public.tenant_contract_signatures (brokerage_id, template_id, (coalesce(signatory -> 'legal_entity' ->> 'name', '')));
