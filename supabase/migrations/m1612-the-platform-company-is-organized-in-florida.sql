-- ─────────────────────────────────────────────────────────────────────────────
-- m1612 — THE PLATFORM COMPANY IS ORGANIZED IN FLORIDA
--
-- WRITTEN, NOT APPLIED. Only the integrator applies it.
--
-- OWNER (2026-12-31): the platform company's state is Florida; the governing law is Florida's, and the courts and the arbitration
-- seat are the county of the main office. The owner approved the business terms the same day ("Approve the terms").
--
-- WHAT IT WRITES: platform_settings.product_brand.stateOfOrganization = 'Florida', the field the Platform Terms' governing law is
-- read from (lib/platform/product-brand.ts resolveProductBrand; lib/legal/subscription-agreement.ts loadPlatformLegalFieldValues
-- fills [[GOVERNING_LAW]] as "the State of Florida"). It is kept by the brand door's own writer
-- (app/actions/superadmin/platform-brand.ts setProductBrandAction resolves the same field), so a later brand save keeps it.
--
-- WHAT IT DOES NOT WRITE: product_brand.mainOfficeCounty. The county has not been given, so [[VENUE]] (the courts and the
-- arbitration seat) stays an open blank and the Platform Terms bind no one until it is on file (fail closed). Owner item:
-- docs/operations/WAVE159-OWNER-ITEMS.md.
--
-- No row → nothing to update, and the governing law stays an open blank (the reader finds no value).
-- ─────────────────────────────────────────────────────────────────────────────

update public.platform_settings
   set product_brand = coalesce(product_brand, '{}'::jsonb) || jsonb_build_object('stateOfOrganization', 'Florida'),
       updated_at = now()
 where id = (select id from public.platform_settings order by created_at nulls last limit 1);
