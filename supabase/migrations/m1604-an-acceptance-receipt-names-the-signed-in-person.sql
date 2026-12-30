-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- (wave 160, lane LP2 r8 F). The integrator applies it; no lane does.
--
-- m1604 — AN ACCEPTANCE RECEIPT NAMES THE SIGNED-IN PERSON.
--
-- WHY. A receipt on public.platform_tos_acceptances names an email address only; who was signed in when it was written is on the
-- platform evidence row, not on the receipt. The code (app/actions/public/tos-acceptance.ts appendReceipts) writes actor_user_id
-- from the SESSION's users.id when there is one, and writes the same receipt without it while the column is absent (PGRST204 /
-- 42703), so it is safe before and after this packet. An anonymous sign-up has no session: the column stays NULL.
--
-- WHAT THIS CHANGES: one nullable column, uuid REFERENCES public.users(id), and its index. No row is rewritten (the table's
-- receipts are append-only, m1408). The reference is deliberately NO ACTION: ON DELETE SET NULL would be an UPDATE of a final
-- receipt, which m1408's trigger refuses. So a users row that a receipt names cannot be removed; it is anonymised instead.
--
-- BEFORE readback (STOP if any differs):
--   SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'platform_tos_acceptances'
--    ORDER BY ordinal_position;   -- expect no actor_user_id
BEGIN;
ALTER TABLE public.platform_tos_acceptances ADD COLUMN actor_user_id uuid REFERENCES public.users(id);
CREATE INDEX platform_tos_acceptances_actor_user_id_idx ON public.platform_tos_acceptances (actor_user_id) WHERE actor_user_id IS NOT NULL;
COMMIT;
-- AFTER readback: the column query above ends with actor_user_id; the foreign key is in pg_constraint; row count unchanged.
-- Then regenerate scripts/schema-snapshot.ts and scripts/schema-fk-map.ts.
-- ROLLBACK: ALTER TABLE public.platform_tos_acceptances DROP COLUMN actor_user_id;
