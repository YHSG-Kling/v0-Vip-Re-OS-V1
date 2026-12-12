-- APPLIED LIVE 2026-12-03 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 158, integration) — applied by the integrator and AWAITING OWNER ACCEPTANCE (additive: one foreign key and one partial index on a table that held 0 rows; no row, column or policy changed; read back 2026-12-03 13:42 UTC: FOREIGN KEY (source_brokerage_id) REFERENCES brokerages(id) ON DELETE SET NULL, validated; the index present; 0 rows). The owner did not approve this apply beforehand.
--
-- m1346 — THE CROSS-TENANT DO-NOT-CONTACT LIST NAMES A REAL BROKERAGE, OR NONE.
--
-- public.platform_suppression_list (scripts/1000-isa-pipeline-phase3-foundations.sql) records WHO must not be contacted by any
-- tenant, and — as provenance — which brokerage the opt-out came through: `source_brokerage_id uuid`, with NO foreign key. A
-- value naming a brokerage that is not on file could not be refused, and nothing would ever report it.
--
-- WHY IT IS FOUND NOW (CLAUDE.md §2 — a count that moves is the finding). The orphaned-child census asks the schema's own
-- foreign keys which parent a column NAME points at, and accuses a same-named column with no key once three tables agree
-- (scripts/orphaned-child-census.ts MIN_VOTES = 3). Two tables already keyed `source_brokerage_id` to brokerages
-- (brokerage_transfer_requests, platform_config_snapshots); m1201's deal_mobility_cases is the third. The gap is as old as the
-- table. The census could not see it until this wave.
--
-- THE RULE CHOSEN, AND WHY (the owner may choose otherwise — the alternatives are listed):
--   ON DELETE SET NULL. A person's opt-out binds every tenant and must outlive the brokerage it came through. CASCADE would
--   delete the opt-out with the brokerage. RESTRICT would stop a brokerage from ever being removed once one opt-out came
--   through it. SET NULL keeps the opt-out and forgets only where it came from.
--   The other brokerage_id keys in this schema are RESTRICT (m535) because a tenant-less row is invisible to its tenant; this
--   table has no tenant — every tenant reads all of it — so that reason does not apply here.
--
-- THE WRITER IS HARDENED FIRST (same commit): lib/platform/suppression-list.ts addToSuppressionList. Once this key exists the
-- database refuses a pointer to a brokerage that is not on file (23503). The opt-out is then recorded WITHOUT the pointer and
-- the unverified id is kept in `notes` — a do-not-contact is never lost to its provenance.
--
-- BEFORE (read live 2026-12-03, project hrvaqgvukzxfskkcrwbt): 0 rows; 0 foreign keys on the table; 0 non-null
-- source_brokerage_id; 0 values naming a missing brokerage.
-- After applying: regenerate scripts/schema-fk-map.ts and scripts/agent-fk-columns.ts from live (CLAUDE.md §3). Done in the same
-- commit: the live reading differs from the morning's by exactly this one edge (2,231 → 2,232 rows, none removed).
-- Rollback: ALTER TABLE public.platform_suppression_list DROP CONSTRAINT platform_suppression_list_source_brokerage_id_fkey;
--           (removes the key only; no row and no column is touched)

ALTER TABLE public.platform_suppression_list
  ADD CONSTRAINT platform_suppression_list_source_brokerage_id_fkey
  FOREIGN KEY (source_brokerage_id) REFERENCES public.brokerages(id) ON DELETE SET NULL;

-- The key's lookups on delete of a brokerage need an index on the referencing column (a partial one: almost every row is null).
CREATE INDEX IF NOT EXISTS platform_suppression_list_source_brokerage_idx
  ON public.platform_suppression_list (source_brokerage_id) WHERE source_brokerage_id IS NOT NULL;
