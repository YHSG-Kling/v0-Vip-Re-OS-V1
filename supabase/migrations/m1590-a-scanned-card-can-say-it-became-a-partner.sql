-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- Written by wave 159 Dec 22, lane SP; its status is line 1 alone. No lane applies it; the owner or the integrator under the owner's
-- authorization does. The code is correct against the live CHECK as it stands today and does not depend on this file.
--
-- m1590 — A SCANNED CARD CAN SAY IT BECAME A PARTNER (business_card_scans.routed_entity_type + referral_partner_id).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, or the integrator through the
-- Supabase MCP under the owner's authorization. ONE TRANSACTION. APPLY ORDER: independent of every other packet.
--
-- THE RULING (owner, 2026-12-22, verbatim): "a lead is what becomes a contact and a partner is a partner that may help us with a
-- transaction or could become a customer. There are many partners including when a busienss card is scanned"; "a partner can
-- become a vendor and part of the vendor marketplace and a user of the platform". So a scanned card now files a PARTNER
-- (public.referral_partners) unless it is an existing contact (app/actions/business-card/business-card-actions.ts
-- routeClassifiedCard).
--
-- THE GAP THIS CLOSES. business_card_scans.routed_entity_type is "the truthful what did this card get saved as" (m789), and its
-- live CHECK (read 2026-12-22) admits only contact / vendor / recruit / none. Until this is applied the code writes 'none' and
-- names the partner in extracted_data (routed_to 'referral_partner', referral_partner_id); getRecentScans reads it back as the
-- 'partner' entity. That works, but the typed column says "nothing" about a card that became a partner, and the partner link
-- lives in jsonb with no foreign key. After this is applied, a follow-up code change writes routed_entity_type 'partner' and the
-- typed referral_partner_id (and getRecentScans reads the typed column first); until then nothing writes either.
--
-- WHAT IT DOES: adds 'partner' to the CHECK (every existing value kept), adds a nullable referral_partner_id FK to
-- referral_partners(id) ON DELETE SET NULL (a retired partner is never deleted by the code — active = false — so the link
-- survives the sphere carry), and backfills it from the jsonb for rows already routed that way. WHAT IT DOES NOT CHANGE: RLS,
-- grants, any other column or CHECK; the routed_entity_type of rows already written ('none' stays 'none').

begin;

-- Step 0 — the CHECK this replaces must be exactly what was read live; refuse otherwise.
do $$
declare d text;
begin
  select pg_get_constraintdef(oid) into d from pg_constraint
   where conrelid = 'public.business_card_scans'::regclass and conname = 'business_card_scans_routed_entity_type_check';
  if d is distinct from 'CHECK (((routed_entity_type IS NULL) OR (routed_entity_type = ANY (ARRAY[''contact''::text, ''vendor''::text, ''recruit''::text, ''none''::text]))))' then
    raise exception 'm1590: routed_entity_type CHECK is not the one read on 2026-12-22 (%); re-read before applying', d;
  end if;
end $$;

alter table public.business_card_scans drop constraint business_card_scans_routed_entity_type_check;
alter table public.business_card_scans add constraint business_card_scans_routed_entity_type_check
  check (routed_entity_type is null or routed_entity_type = any (array['contact'::text, 'vendor'::text, 'recruit'::text, 'partner'::text, 'none'::text]));

alter table public.business_card_scans add column if not exists referral_partner_id uuid
  references public.referral_partners(id) on delete set null;
create index if not exists business_card_scans_referral_partner_id_idx on public.business_card_scans (referral_partner_id)
  where referral_partner_id is not null;

-- Backfill the typed link from the jsonb the code writes today (same tenant only).
update public.business_card_scans s
   set referral_partner_id = (s.extracted_data->>'referral_partner_id')::uuid
  from public.referral_partners p
 where s.referral_partner_id is null
   and s.extracted_data->>'routed_to' = 'referral_partner'
   and s.extracted_data->>'referral_partner_id' ~ '^[0-9a-f-]{36}$'
   and p.id = (s.extracted_data->>'referral_partner_id')::uuid
   and p.brokerage_id = s.brokerage_id;

commit;

-- AFTER APPLYING: regenerate scripts/check-vocabularies.ts (scripts/generate-check-vocabularies.ts) and the schema snapshot,
-- then switch routeClassifiedCard to routed_entity_type 'partner' + referral_partner_id.
