-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216030208 m1415_a_reassigned_coordinators_assignment_is_ended_not_deleted; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §13). — Wave 159
-- Round Y follow-up, lane Y5 (gate G159-N12 — owner ruling §2C: an assigned TC sees only the deals actually assigned to them).
--
-- m1415 — A REASSIGNED COORDINATOR'S ASSIGNMENT IS ENDED, NOT DELETED.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane and no integrator
-- applies it. One transaction. APPLY ORDER (lane QS correction, 2026-12-15): run this FIRST of the coordinator packets. m1398
-- (tc_assigned_to_transaction), m1388 Part A (tc_assigned_to_listing), m1348 and m1383 (the inline tc arms) read
-- transaction_assignments.ended_at so that an ENDED assignment admits nobody (owner R6 ruling: a TC reaches only ASSIGNED deals),
-- and each of their step 0 blocks refuses, changing nothing, until this column exists. Independent of m1399.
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
--   ORDER: roll back m1348, m1383, m1388 Part A and m1398 FIRST. A policy that names ended_at makes this DROP COLUMN refuse
--   (2BP01, a dependent object); a LANGUAGE sql function body records no dependency, so with m1398 still applied the DROP would
--   succeed and every read of public.transactions that reaches tc_assigned_to_transaction() would then ERROR 42703.

BEGIN;

ALTER TABLE public.transaction_assignments ADD COLUMN IF NOT EXISTS ended_at timestamptz;
ALTER TABLE public.transaction_assignments ADD COLUMN IF NOT EXISTS ended_by uuid REFERENCES public.users(id) ON DELETE SET NULL;

UPDATE public.transaction_assignments SET ended_at = COALESCE(ended_at, assigned_at, now()) WHERE is_primary = false AND ended_at IS NULL;

COMMIT;
