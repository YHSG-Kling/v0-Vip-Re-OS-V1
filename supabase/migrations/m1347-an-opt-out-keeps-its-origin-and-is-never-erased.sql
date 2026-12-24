-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216030546 m1347_an_opt_out_keeps_its_origin_and_is_never_erased; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §19). — Wave 159
--
-- m1347 — AN OPT-OUT KEEPS WHERE IT CAME FROM, AND IS NEVER ERASED.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, and only after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, Packet 1. No lane and no integrator applies this file. Until the owner
-- applies it and records that here, the columns and functions below DO NOT EXIST. No code may name them, and
-- scripts/wave159-b-guard.ts fails if any code does.
--
-- WHAT IS TRUE TODAY. Read live on 2026-12-04 by lane 159B, catalog SELECTs only: LR06, LR10-LR12, LR28 in
-- $S/wave159/live/LIVE-READS-159B.md.
--   - public.platform_suppression_list holds 0 rows. It has 10 columns, 4 policies (all is_platform_admin()), 0 triggers, and
--     one FK: m1346's source_brokerage_id -> brokerages(id) ON DELETE SET NULL, validated.
--   - No FK points INTO the table, and no database function names it. source_contact_id, source_lead_id and added_by_user_id
--     carry no FK.
--   - Survival today:
--       - A brokerage deletion keeps the row but NULLs the pointer. The origin is FORGOTTEN; only `notes` may still name it.
--       - A tenant cancellation, an agent transfer, or a contact or lead deletion does not touch the row, because nothing
--         points to it.
--       - A platform-admin session (psl_del_p), the service role (app/actions/superadmin/suppression.ts:146,
--         removeSuppressionEntryAction) and TRUNCATE CAN ERASE a row. anon and authenticated hold TRUNCATE on the table
--         (LR12). Row security does not govern TRUNCATE.
--
-- WHAT THIS CHANGES (Wave 159 directive: keep the m1346 FK; immutable origin provenance in a separate field; never erase
-- suppression). The m1346 FK is NOT touched.
--   1. Two new nullable columns, origin_brokerage_id uuid (NO foreign key) and origin_recorded_at timestamptz.
--      - A BEFORE INSERT trigger stamps both from the row being written. No caller supplies them, so no caller can forge
--        them.
--      - The FK's ON DELETE SET NULL still clears source_brokerage_id when a brokerage is deleted. origin_brokerage_id keeps
--        the id.
--   2. A BEFORE UPDATE OR DELETE row trigger:
--      - Refuses every DELETE.
--      - Refuses every UPDATE except the one the FK itself performs (source_brokerage_id -> NULL with every other column
--        unchanged).
--      - A BEFORE TRUNCATE statement trigger refuses TRUNCATE.
--      - Triggers bind the service role too, because the service role bypasses row security but not triggers.
--   3. REVOKE TRUNCATE from anon and authenticated on this one table.
--
-- CONSEQUENCE THE OWNER ACCEPTS BY APPLYING. removeSuppressionEntryAction (superadmin) stops working: its DELETE is refused
-- (42501) and it returns { ok: false } with the refusal message. Nothing reports a removal that did not happen. Lifting an entry
-- that was recorded in error becomes an owner decision with its own evidence (Packet 1 §"after"), never a delete.
--
-- BEFORE readback (run first; each expected value is the 2026-12-04 reading):
--   SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'platform_suppression_list';  -- 10
--   SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.platform_suppression_list'::regclass AND NOT tgisinternal;           -- 0
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'platform_suppression_list_source_brokerage_id_fkey';      -- FOREIGN KEY (source_brokerage_id) REFERENCES brokerages(id) ON DELETE SET NULL
--   SELECT has_table_privilege('authenticated', 'public.platform_suppression_list', 'TRUNCATE');                                -- true
--   SELECT count(*) FROM public.platform_suppression_list;                                                                       -- 0 on 2026-12-04; record the number
-- AFTER readback:
--   SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'platform_suppression_list'
--     AND column_name IN ('origin_brokerage_id', 'origin_recorded_at');                                                         -- 2 rows
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.platform_suppression_list'::regclass AND NOT tgisinternal ORDER BY 1;  -- 3 rows
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'platform_suppression_list_source_brokerage_id_fkey';      -- unchanged
--   SELECT has_table_privilege('authenticated', 'public.platform_suppression_list', 'TRUNCATE');                                -- false
--   SELECT count(*) FROM public.platform_suppression_list;                                                                       -- the BEFORE number
--   Then, in ONE transaction that is rolled back: insert a test row naming a test brokerage, delete that brokerage, read the row
--   (source NULL, origin = the id), try DELETE (refused 42501), try UPDATE reason (refused 42501), ROLLBACK.
-- ROLLBACK (exact; owner only; restores the 2026-12-04 state except the two columns, which are kept because they hold
-- provenance):
--   BEGIN;
--   DROP TRIGGER IF EXISTS platform_suppression_list_never_truncated ON public.platform_suppression_list;
--   DROP TRIGGER IF EXISTS platform_suppression_list_never_erased ON public.platform_suppression_list;
--   DROP TRIGGER IF EXISTS platform_suppression_list_origin_stamp ON public.platform_suppression_list;
--   DROP FUNCTION IF EXISTS public.platform_suppression_list_never_erased();
--   DROP FUNCTION IF EXISTS public.platform_suppression_list_origin_stamp();
--   GRANT TRUNCATE ON public.platform_suppression_list TO anon, authenticated;
--   COMMIT;
--   Destructive and separate (it loses the recorded origins):
--   ALTER TABLE public.platform_suppression_list DROP COLUMN origin_recorded_at, DROP COLUMN origin_brokerage_id;
-- RISK: low on data (0 rows; additive columns; no policy changed). Behavioural: the superadmin removal door is refused, by design.
-- AFTER APPLYING: regenerate scripts/schema-snapshot.ts from live (CLAUDE.md §3). Only then may code read the two columns.

BEGIN;

ALTER TABLE public.platform_suppression_list ADD COLUMN IF NOT EXISTS origin_brokerage_id uuid NULL;
ALTER TABLE public.platform_suppression_list ADD COLUMN IF NOT EXISTS origin_recorded_at timestamptz NULL;

COMMENT ON COLUMN public.platform_suppression_list.origin_brokerage_id IS
  'Immutable provenance (Wave 159 m1347): the brokerage the opt-out came through, stamped at insert from source_brokerage_id. No foreign key, so a brokerage deletion (which NULLs source_brokerage_id under m1346) never erases it.';
COMMENT ON COLUMN public.platform_suppression_list.origin_recorded_at IS
  'Immutable provenance (Wave 159 m1347): when the origin was stamped.';

UPDATE public.platform_suppression_list
   SET origin_brokerage_id = source_brokerage_id,
       origin_recorded_at = created_at
 WHERE origin_recorded_at IS NULL;

CREATE OR REPLACE FUNCTION public.platform_suppression_list_origin_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.origin_brokerage_id := NEW.source_brokerage_id;
  NEW.origin_recorded_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.platform_suppression_list_never_erased()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'platform_suppression_list: a do-not-contact entry is never erased (m1347, Wave 159)'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.phone_digits IS DISTINCT FROM OLD.phone_digits
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.source_contact_id IS DISTINCT FROM OLD.source_contact_id
     OR NEW.source_lead_id IS DISTINCT FROM OLD.source_lead_id
     OR NEW.added_by_user_id IS DISTINCT FROM OLD.added_by_user_id
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.origin_brokerage_id IS DISTINCT FROM OLD.origin_brokerage_id
     OR NEW.origin_recorded_at IS DISTINCT FROM OLD.origin_recorded_at
     OR (NEW.source_brokerage_id IS DISTINCT FROM OLD.source_brokerage_id AND NEW.source_brokerage_id IS NOT NULL)
  THEN
    RAISE EXCEPTION 'platform_suppression_list: an opt-out and its provenance are immutable; only the m1346 foreign key may clear source_brokerage_id (m1347, Wave 159)'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS platform_suppression_list_origin_stamp ON public.platform_suppression_list;
CREATE TRIGGER platform_suppression_list_origin_stamp
  BEFORE INSERT ON public.platform_suppression_list
  FOR EACH ROW EXECUTE FUNCTION public.platform_suppression_list_origin_stamp();

DROP TRIGGER IF EXISTS platform_suppression_list_never_erased ON public.platform_suppression_list;
CREATE TRIGGER platform_suppression_list_never_erased
  BEFORE UPDATE OR DELETE ON public.platform_suppression_list
  FOR EACH ROW EXECUTE FUNCTION public.platform_suppression_list_never_erased();

DROP TRIGGER IF EXISTS platform_suppression_list_never_truncated ON public.platform_suppression_list;
CREATE TRIGGER platform_suppression_list_never_truncated
  BEFORE TRUNCATE ON public.platform_suppression_list
  FOR EACH STATEMENT EXECUTE FUNCTION public.platform_suppression_list_never_erased();

REVOKE TRUNCATE ON public.platform_suppression_list FROM anon, authenticated;

COMMIT;
