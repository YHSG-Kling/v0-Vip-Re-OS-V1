-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- (wave 160, lane LEGAL r3c / r3e / r4). The integrator applies it; no lane does.
-- ─────────────────────────────────────────────────────────────────────────────
-- m1612 — THE PLATFORM COMPANY IS ORGANIZED IN FLORIDA, WITH ITS MAIN OFFICE IN SANTA ROSA COUNTY, ON ITS OWN LEGAL RECORD
--
-- OWNER (2026-12-31): the platform company's state is Florida; the governing law is Florida's, and the courts and the arbitration
-- seat are the county of the main office — "main office is in santa rosa": Santa Rosa County, Florida. The state courts are those
-- located in Santa Rosa County, Florida; the federal court is the United States District Court for the Northern District of
-- Florida, whose district includes Santa Rosa County (28 U.S.C. § 89(a), read 2026-12-31 at law.cornell.edu). The owner approved
-- the business terms the same day ("Approve the terms").
--
-- WHY ITS OWN RECORD (legal r4, review of a58147f2b P1): these facts were keys of the brand kit (platform_settings.product_brand),
-- which platform MARKETING staff write, so a marketing save could move the governing law of a binding agreement. They are now the
-- company's legal record, platform_settings.legal_record, written only by a superadmin after a fresh sign-in, with the old and
-- new value recorded (app/actions/superadmin/platform-legal-record.ts; lib/platform/platform-legal-record.ts reads it).
--
-- WHAT IT DOES
--   1. adds platform_settings.legal_record (jsonb) — the company's legal record.
--   2. adds platform_contract_templates.platform_values_sha256 (text, a sha256 in lowercase hex, or null) — the fingerprint of the
--      approved text filled with the record's values. approveSubscriptionTemplate writes it; a version binds, and can be accepted,
--      only while the record still makes that fingerprint (lib/legal/subscription-agreement.ts approvedPlatformValuesRefusal).
--   3. writes the record:
--        stateOfOrganization  'Florida'                                                         → [[GOVERNING_LAW]] "the State of Florida"
--        mainOfficeCounty     'Santa Rosa'                                                      → [[VENUE]] "Santa Rosa County, Florida"
--        federalDistrictCourt 'United States District Court for the Northern District of Florida' → [[FEDERAL_VENUE]]
--      and carries over the two values that filled the platform's name and notice address until now: legalEntityName from
--      product_brand.legalName and noticeAddress from product_brand.postalAddress (each only when present; a value already on the
--      record is kept). entityTypeAndState and noticeEmail are not written — the owner gives them (OI-LG-2); until then every
--      text that names them binds no one.
--   4. removes the brand kit's copies: product_brand.legalName and the three forum keys. postalAddress stays on the brand kit — it
--      is the mailing address printed on email, not a term of any agreement.
--
-- An approval recorded before this has no fingerprint, so its version binds no one until the owner approves it again in the
-- product (fail closed). No settings row → nothing is written and every platform field stays an open blank.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.platform_settings add column if not exists legal_record jsonb;

alter table public.platform_contract_templates add column if not exists platform_values_sha256 text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'platform_contract_templates_platform_values_sha256_format') then
    alter table public.platform_contract_templates
      add constraint platform_contract_templates_platform_values_sha256_format
      check (platform_values_sha256 is null or platform_values_sha256 ~ '^[0-9a-f]{64}$');
  end if;
end $$;

update public.platform_settings
   set legal_record = jsonb_strip_nulls(coalesce(legal_record, '{}'::jsonb) || jsonb_build_object(
         'legalEntityName', nullif(btrim(coalesce(legal_record->>'legalEntityName', product_brand->>'legalName')), ''),
         'noticeAddress', nullif(btrim(coalesce(legal_record->>'noticeAddress', product_brand->>'postalAddress')), ''),
         'stateOfOrganization', 'Florida',
         'mainOfficeCounty', 'Santa Rosa',
         'federalDistrictCourt', 'United States District Court for the Northern District of Florida')),
       product_brand = coalesce(product_brand, '{}'::jsonb) - 'legalName' - 'stateOfOrganization' - 'mainOfficeCounty' - 'federalDistrictCourt',
       updated_at = now()
 where id = (select id from public.platform_settings order by created_at asc nulls last limit 1);
