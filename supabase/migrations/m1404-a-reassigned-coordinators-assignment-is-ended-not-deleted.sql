-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- Round Y follow-up, lane Y5 (gate G159-N12 — owner ruling §2C: an assigned TC sees only the deals actually assigned to them).
--
-- m1404 — A REASSIGNED COORDINATOR'S ASSIGNMENT IS ENDED, NOT DELETED.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane and no integrator
-- applies it. One transaction. Independent of m1398 / m1399.
--
-- WHY. When a deal's primary coordinator is reassigned, lib/transactions/tc-pool.ts writeCoordinatorAssignment ENDS the previous
-- coordinator's transaction_assignments row (ended_at / ended_by) and every access reader (lib/auth/agent-work-oversight.ts
-- readLiveAssignmentRows → deal-work-ownership, resolveDealCoordinatorUserIds, resolveAssignedWork) ignores an ended row. The admin
-- may instead keep them as a NAMED HELPER (is_primary = false, ended_at NULL), recorded on the same receipt. Until this column
-- exists the code fails CLOSED: a non-primary row admits nobody and a named-helper request is refused (helper_needs_migration).
--
-- BACKFILL: before this column a non-primary row could only be a DEMOTED previous primary (the single writer demoted, never added
-- helpers), so every existing is_primary = false row is marked ended — otherwise the new "live helper" meaning would silently
-- re-admit them. LR52 counted 0 assignment rows live; the backfill is expected to touch none.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='transaction_assignments'
--    AND column_name IN ('ended_at','ended_by');                                       -- 0 rows
--   SELECT count(*) FROM public.transaction_assignments WHERE is_primary = false;      -- expected 0
--
-- AFTER (the owner runs these):
--   The first query again — 2 rows. SELECT count(*) FROM public.transaction_assignments WHERE is_primary = false AND ended_at IS NULL;  -- 0
--   Then regenerate the schema caches (scripts/generate-schema-snapshot.ts and the fk map) so transaction_assignments lists ended_at, ended_by.
--
-- ROLLBACK (exact):
--   BEGIN;
--   ALTER TABLE public.transaction_assignments DROP COLUMN IF EXISTS ended_by;
--   ALTER TABLE public.transaction_assignments DROP COLUMN IF EXISTS ended_at;
--   COMMIT;
--   (the code keeps working: it fails closed without the column.)

BEGIN;

ALTER TABLE public.transaction_assignments ADD COLUMN IF NOT EXISTS ended_at timestamptz;
ALTER TABLE public.transaction_assignments ADD COLUMN IF NOT EXISTS ended_by uuid REFERENCES public.users(id) ON DELETE SET NULL;

UPDATE public.transaction_assignments SET ended_at = COALESCE(ended_at, assigned_at, now()) WHERE is_primary = false AND ended_at IS NULL;

COMMIT;
