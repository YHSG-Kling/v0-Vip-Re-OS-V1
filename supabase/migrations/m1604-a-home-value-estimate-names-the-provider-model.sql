-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- m1604 — home_value_estimates.methodology admits the provider model that produced the number (wave 160 F6).
-- Line 1 states this packet's status. the integrator applies it, then regenerates scripts/check-vocabularies.ts. Until then the insert is
-- refused (23514) and app/actions/home-value.ts shows NO number rather than a mislabelled one. Pure widening.
begin;
alter table public.home_value_estimates drop constraint if exists home_value_estimates_methodology_check;
alter table public.home_value_estimates add constraint home_value_estimates_methodology_check
  check (methodology = any (array['ai_cma'::text, 'housecanary'::text, 'attom'::text, 'manual'::text,
    'sqft_regional_average'::text, 'rentcast'::text, 'batchdata'::text]));
commit;
