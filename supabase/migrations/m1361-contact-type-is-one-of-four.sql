-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216034048 m1361_contact_type_is_one_of_four; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §29). — Wave 159
--
-- m1361 — A CONTACT'S TYPE IS ONE OF FOUR: Buyer, Seller, Buyer and Seller, Lifetime Customer.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies
-- this file. Until the owner applies it and records that here, the live CHECK still admits eight values. The code written
-- by lane 159T works BEFORE and AFTER this packet:
--   - Every writer produces only the four values or NULL. The single mapper is lib/contact-types.ts classifyContactType.
--     captureContact, the lead promoter (contact-creator.ts resolveContactType), the CRM add form, the new-contact form
--     and updateContactRecord all go through it.
--   - Every reader maps a legacy value through the same mapper:
--       - sphere, referral_partner and property_owner -> no type, plus a TAG;
--       - investor, military and PCS -> a PERSONA;
--       - vendor and recruit -> not a consumer contact.
--   So the rows this packet backfills already READ the way they will read after it.
--
-- WHAT IS TRUE TODAY. Read live on 2026-12-07 by lane 159T, catalog and count reads only:
--   - contacts_contact_type_check admits: buyer, seller, both, lifetime_customer, sphere, vendor, referral_partner, other.
--   - contacts.contact_type is nullable, with no default.
--   - Census by type: buyer 2, seller 1, lifetime_customer 1. ZERO rows hold sphere, vendor, referral_partner or other.
--     The backfill below is therefore expected to touch 0 rows today. It is written anyway, because a row can arrive
--     between this read and the owner's apply.
--   - ai_isa_settings.is_active is NOT NULL DEFAULT false.
--   - ai_isa_settings holds 0 rows, so every tenant today resolves to the code default: ENABLED (owner: default ON).
--
-- HISTORY IS NOT REWRITTEN. This packet touches contacts.contact_type and contacts.tags only.
--   - lifecycle_events, contact_activities and every other event row keep the code they were written with.
--   - The original value is written into contacts.metadata->'contact_type_before_m1361' so nothing is lost.

-- ═══ BEFORE ══════════════════════════════════════════════════════════════════════════════════════════════════════════
SELECT contact_type, count(*) AS n FROM public.contacts GROUP BY contact_type ORDER BY contact_type;
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'contacts_contact_type_check';
SELECT column_default FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'ai_isa_settings' AND column_name = 'is_active';

-- ═══ DO ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
BEGIN;

-- 1. A relationship becomes a TAG and the type is cleared ("Type not set").
--    sphere -> 'sphere' and referral_partner -> 'referral_partner', the same tags captureContact now writes.
UPDATE public.contacts
   SET metadata     = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('contact_type_before_m1361', contact_type),
       tags         = CASE WHEN contact_type = ANY (coalesce(tags, '{}')) THEN tags
                           ELSE array_append(coalesce(tags, '{}'), contact_type) END,
       contact_type = NULL,
       updated_at   = now()
 WHERE contact_type IN ('sphere', 'referral_partner');

-- 2. A vendor is not a consumer contact.
--    The row is NOT deleted, because it may anchor messages or documents. Its type is cleared and it is tagged
--    'vendor_review', so a person can move it under Vendors.
UPDATE public.contacts
   SET metadata     = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('contact_type_before_m1361', contact_type),
       tags         = CASE WHEN 'vendor_review' = ANY (coalesce(tags, '{}')) THEN tags
                           ELSE array_append(coalesce(tags, '{}'), 'vendor_review') END,
       contact_type = NULL,
       updated_at   = now()
 WHERE contact_type = 'vendor';

-- 3. 'other' names nothing. It becomes NULL ("Type not set").
UPDATE public.contacts
   SET metadata     = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('contact_type_before_m1361', contact_type),
       contact_type = NULL,
       updated_at   = now()
 WHERE contact_type = 'other';

-- 4. Tighten the CHECK to the four values. NULL stays allowed and means "Type not set".
ALTER TABLE public.contacts DROP CONSTRAINT contacts_contact_type_check;
ALTER TABLE public.contacts ADD CONSTRAINT contacts_contact_type_check
  CHECK (contact_type IS NULL OR contact_type IN ('buyer', 'seller', 'both', 'lifetime_customer'));

-- 5. The AI ISA master switch defaults ON (owner: "default ON").
--    The code default is already ON when a tenant has no row. This aligns a NEWLY inserted row that omits is_active.
--    Existing rows are NOT changed: a tenant that switched it off stays off.
ALTER TABLE public.ai_isa_settings ALTER COLUMN is_active SET DEFAULT true;

COMMIT;

-- ═══ AFTER ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
-- Expect: only buyer / seller / both / lifetime_customer / NULL.
SELECT contact_type, count(*) AS n FROM public.contacts GROUP BY contact_type ORDER BY contact_type;
-- Expect: CHECK ((contact_type IS NULL) OR (contact_type = ANY (ARRAY['buyer', 'seller', 'both', 'lifetime_customer'])))
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'contacts_contact_type_check';
-- Expect: true
SELECT column_default FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'ai_isa_settings' AND column_name = 'is_active';
-- THEN, the integrator:
--   - regenerates scripts/check-vocabularies.ts from live (CLAUDE.md §3);
--   - drops sphere, vendor, referral_partner and other from lib/contact-types.ts CONTACT_TYPES, so a stale writer
--     becomes a compile error;
--   - drops sphere and referral_partner from the tolerant reader rosters (LIFETIME_CONTACT_TYPES, SPHERE_CONTACT_TYPES),
--     which still read them so the code works before this packet.

-- ═══ ROLLBACK ════════════════════════════════════════════════════════════════════════════════════════════════════════
-- BEGIN;
-- ALTER TABLE public.contacts DROP CONSTRAINT contacts_contact_type_check;
-- ALTER TABLE public.contacts ADD CONSTRAINT contacts_contact_type_check
--   CHECK (contact_type = ANY (ARRAY['buyer','seller','both','lifetime_customer','sphere','vendor','referral_partner','other']));
-- UPDATE public.contacts
--    SET contact_type = metadata->>'contact_type_before_m1361',
--        metadata     = metadata - 'contact_type_before_m1361',
--        updated_at   = now()
--  WHERE metadata ? 'contact_type_before_m1361';
-- -- The tags added in steps 1-2 are left in place. They are true, and the reader ignores a duplicate.
-- ALTER TABLE public.ai_isa_settings ALTER COLUMN is_active SET DEFAULT false;
-- COMMIT;
