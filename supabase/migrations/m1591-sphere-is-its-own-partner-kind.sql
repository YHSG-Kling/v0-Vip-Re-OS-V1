-- OWNER APPROVED AND APPLIED 2026-12-22 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's ruling "Add sphere type" (2026-12-22) — ledger 20261222224615 m1591_sphere_is_its_own_partner_kind; Step 0 and the body ran in one transaction; the rolled-back dry run and AFTER readback are kept outside git (round QZ evidence 15-m1591-m1595-applied.md). — Wave 159
--
-- m1591 — SPHERE IS ITS OWN PARTNER KIND (referral_partners.partner_type 'sphere') AND A SPHERE PARTNER NEVER CARRIES MONEY.
--
-- WHO RUNS IT: the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt) under the owner's authorization, or the
-- owner in the Supabase SQL editor as postgres. ONE TRANSACTION. APPLY ORDER: independent of every other packet (m1590 too).
--
-- THE RULINGS (owner, 2026-12-22, verbatim): "sphere is only a contact if they buy or sell with us, otherwise they are a
-- partner"; asked "Add 'sphere' as its own partner type (a small additive database change)?" — "Add sphere type".
--
-- THE DEFECT THIS CLOSES (CLAUDE.md §6, one vocabulary per function). Lane SP marked a sphere partner with
-- agreement_type 'informal' (lib/contact-types.ts SPHERE_PARTNER_AGREEMENT_TYPE), but 'informal' is ALSO the agreement every
-- professional partner may carry ("Informal — no standing arrangement", lib/referrals/partner-vocabulary.ts). One value, two
-- meanings: an inspector filed with no standing arrangement read as the agent's personal friend (per-agent dedupe, the close
-- carry, departure custody, the stated-intent path). The KIND of partner is partner_type's job; this gives the sphere its own.
--
-- WHAT IT DOES
--   1. partner_type CHECK: adds 'sphere' (every live value kept, order kept).
--   2. A new CHECK, referral_partners_sphere_carries_no_money: a 'sphere' partner never carries a paid agreement, a commission
--      split or a flat referral fee. A referral fee goes only to a licensee under a written agreement (state license law;
--      RESPA §8 for settlement-service business) — a friend or family member is not a licensee in that role. Thank-you gifts
--      are not recorded here. Fail closed at the database, whatever a door forgets.
-- WHAT IT DOES NOT CHANGE: RLS, grants, agreement_type's CHECK, any other column; no row is rewritten (live had 0 partners
-- when read, 2026-12-22).

begin;

-- Step 0 — the CHECK this replaces must be exactly what was read live (2026-12-22); refuse otherwise.
do $$
declare d text;
begin
  select pg_get_constraintdef(c.oid) into d
    from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
   where n.nspname = 'public' and t.relname = 'referral_partners' and c.conname = 'referral_partners_partner_type_check';
  if d is distinct from 'CHECK ((partner_type = ANY (ARRAY[''real_estate_agent''::text, ''mortgage_broker''::text, ''title_company''::text, ''home_inspector''::text, ''contractor''::text, ''insurance_agent''::text, ''attorney''::text, ''property_manager''::text, ''other''::text])))' then
    raise exception 'm1591 refused: referral_partners_partner_type_check is not what was read live (%)', d;
  end if;
  if exists (select 1 from pg_constraint where conname = 'referral_partners_sphere_carries_no_money') then
    raise exception 'm1591 refused: referral_partners_sphere_carries_no_money already exists';
  end if;
end $$;

-- Step 1 — the kind.
alter table public.referral_partners drop constraint referral_partners_partner_type_check;
alter table public.referral_partners add constraint referral_partners_partner_type_check check (partner_type = any (array[
  'real_estate_agent'::text, 'mortgage_broker'::text, 'title_company'::text, 'home_inspector'::text, 'contractor'::text,
  'insurance_agent'::text, 'attorney'::text, 'property_manager'::text, 'other'::text, 'sphere'::text]));

-- Step 2 — a sphere partner never carries money.
alter table public.referral_partners add constraint referral_partners_sphere_carries_no_money check (
  partner_type is distinct from 'sphere'
  or (agreement_type is distinct from 'paid' and commission_split_percentage is null and referral_fee_flat is null));

commit;

-- AFTER (read back): both constraints present; a rolled-back insert of a 'sphere' partner with no money is accepted and one
-- with agreement 'paid' or a fee is refused (23514). Then regenerate the vocabulary cache (CLAUDE.md §3).
