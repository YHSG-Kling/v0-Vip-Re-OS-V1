-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- (wave 160, lane LEGAL r3b / r4). The integrator applies it; no lane does.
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
-- keeps asking (fail closed: never shown as signed). No earlier row is updated or deleted (m959's immutability is unchanged).
-- ─────────────────────────────────────────────────────────────────────────────

-- KEYED ON THE CHAIN, NOT THE NAME (legal r4, review of a58147f2b P2.4): the first version of this packet keyed the second
-- signature on the signed legal NAME, so a name changed A → B → A could never be signed again (A was taken). Each signature now
-- names the signature it follows (signature -> supersedes_signature_id, written by lib/legal/subscription-agreement.ts
-- buildAcceptanceRow from the brokerage's latest signature; null for the first). ONE signature may follow each earlier one, and one
-- may be first: A → B → A is three links; two clicks of the same re-acceptance name the same earlier signature, so the second is
-- refused (23505) and the door answers with the one recorded. Rows signed before this carry no key and read as first — m481 kept
-- them to one per brokerage and template, so the index builds.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.tenant_contract_signatures drop constraint if exists tenant_contract_signatures_once;

drop index if exists public.tenant_contract_signatures_once_per_legal_name;

create unique index if not exists tenant_contract_signatures_once_after_each
  on public.tenant_contract_signatures (brokerage_id, template_id, (coalesce(signature ->> 'supersedes_signature_id', '')));
