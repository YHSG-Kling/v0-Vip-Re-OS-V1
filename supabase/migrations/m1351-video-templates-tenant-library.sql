-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216034120 m1351_video_templates_tenant_library; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §30). — Wave 159
--
-- m1351 — A BROKERAGE CAN OWN ITS VIDEO TEMPLATES (lane 159A4, §7.2 "a global video_templates insert").
--
-- public.video_templates has no tenant column: every row is in every tenant's template picker
-- (app/actions/video-generation.ts getVideoTemplates; app/actions/listing-media.ts getVideoTemplates). Until wave 159 any
-- brokerage admin or team lead could INSERT into it (saveVideoTemplate), which published their template into every other
-- brokerage. Wave 159 closed that write to the platform's marketing capability (fail closed): a tenant seat is now refused,
-- in words, and loses the ability to save a template at all.
--
-- This packet is the missing half (CLAUDE.md §1: the capability is wanted, so BUILD it): a nullable owner column. NULL keeps
-- today's meaning (the platform's shared library); a value makes the row that brokerage's own. After apply, the integrator
-- (1) regenerates scripts/schema-snapshot.ts and scripts/schema-fk-map.ts, (2) lets saveVideoTemplate stamp the SESSION
-- tenant for a tenant seat (reach: a tenant-wide seat that may write), and (3) filters both readers to
-- `brokerage_id is null or brokerage_id = <session tenant>`. No code references the column before then.
--
-- Additive: one column, one foreign key, one partial index. No row changes. RLS on video_templates is unchanged by this
-- packet; the readers run on the service client and carry the predicate themselves.

alter table public.video_templates
  add column if not exists brokerage_id uuid null references public.brokerages(id) on delete cascade;

create index if not exists video_templates_brokerage_id_idx
  on public.video_templates (brokerage_id)
  where brokerage_id is not null;

comment on column public.video_templates.brokerage_id is
  'NULL = the platform''s shared template library (every tenant reads it; only platform marketing writes it). A value = that brokerage''s own template (wave 159, m1351).';
