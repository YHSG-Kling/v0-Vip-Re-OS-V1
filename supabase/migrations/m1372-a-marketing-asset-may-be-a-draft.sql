-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216040750 m1372_a_marketing_asset_may_be_a_draft; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §39). — Wave 159
--
-- m1372 — A MARKETING ASSET MAY BE A DRAFT (lane 159S, Design Studio — OC-29, G159-11).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies this
-- file. After it is applied, regenerate the vocabulary cache (scripts/check-vocabularies.ts, CLAUDE.md §3).
--
-- WHAT IS TRUE TODAY. Read live on 2026-12-07 by lane 159S, catalog reads only:
--   - marketing_assets_approval_status_check admits: pending, approved, rejected.
--   - marketing_assets.approval_status DEFAULTS to 'draft' — a value its own CHECK refuses. An INSERT that leaves the column out
--     is refused (23514), so every writer must name a status.
--
-- WHAT THE CODE DOES BEFORE AND AFTER THIS PACKET (it is fail-closed either way):
--   - lib/design-studio/design-store.ts writes every design as 'pending' explicitly and records whether its owner has ASKED for
--     approval in metadata.design.approval_request. lib/marketing/content-catalog.ts reads a pending design with no request as
--     "draft". Nothing in the code writes 'draft', so this packet changes no row and no reader.
--   - What it fixes: the column default stops contradicting the CHECK, so a future writer that omits the status gets a legal
--     draft instead of a refusal.
--
-- REVERSIBLE: drop the constraint and re-add the three-value form (only if no row holds 'draft').

begin;

alter table public.marketing_assets drop constraint if exists marketing_assets_approval_status_check;
alter table public.marketing_assets
  add constraint marketing_assets_approval_status_check
  check (approval_status = any (array['draft'::text, 'pending'::text, 'approved'::text, 'rejected'::text]));

commit;

-- VERIFY (read only):
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'marketing_assets_approval_status_check';
--   select column_default from information_schema.columns where table_name = 'marketing_assets' and column_name = 'approval_status';
