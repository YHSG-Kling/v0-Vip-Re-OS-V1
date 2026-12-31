-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- (wave 160, lane LEGAL r3c / r3e). The integrator applies it; no lane does.
-- ─────────────────────────────────────────────────────────────────────────────
-- m1612 — THE PLATFORM COMPANY IS ORGANIZED IN FLORIDA, WITH ITS MAIN OFFICE IN SANTA ROSA COUNTY
--
-- OWNER (2026-12-31): the platform company's state is Florida; the governing law is Florida's, and the courts and the arbitration
-- seat are the county of the main office — "main office is in santa rosa": Santa Rosa County, Florida. The state courts are those
-- located in Santa Rosa County, Florida; the federal court is the United States District Court for the Northern District of
-- Florida, whose district includes Santa Rosa County (28 U.S.C. § 89(a), read 2026-12-31 at law.cornell.edu). The owner approved
-- the business terms the same day ("Approve the terms").
--
-- WHAT IT WRITES: three keys of platform_settings.product_brand, the fields the Platform Terms read (lib/platform/product-brand.ts
-- resolveProductBrand; lib/legal/subscription-agreement.ts loadPlatformLegalFieldValues):
--   stateOfOrganization  'Florida'                                                  → [[GOVERNING_LAW]] "the State of Florida"
--   mainOfficeCounty     'Santa Rosa'                                               → [[VENUE]] "Santa Rosa County, Florida"
--   federalDistrictCourt 'United States District Court for the Northern District of Florida' → [[FEDERAL_VENUE]]
-- They are values on the record, never words typed into a text. The brand door's own writer
-- (app/actions/superadmin/platform-brand.ts setProductBrandAction) resolves the same fields, so a later brand save keeps them.
--
-- The other keys of product_brand are kept (the || merge). No row → nothing is updated and the three fields stay open blanks, so
-- the Platform Terms bind no one (fail closed).
-- ─────────────────────────────────────────────────────────────────────────────

update public.platform_settings
   set product_brand = coalesce(product_brand, '{}'::jsonb) || jsonb_build_object(
         'stateOfOrganization', 'Florida',
         'mainOfficeCounty', 'Santa Rosa',
         'federalDistrictCourt', 'United States District Court for the Northern District of Florida'),
       updated_at = now()
 where id = (select id from public.platform_settings order by created_at asc nulls last limit 1);
