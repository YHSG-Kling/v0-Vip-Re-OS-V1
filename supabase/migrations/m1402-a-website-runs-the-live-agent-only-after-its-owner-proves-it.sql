-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216041437 m1402_a_website_runs_the_live_agent_only_after_its_owner_proves_it; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §43). — Wave 159
-- (round Y, lane Y7A — the first line above is exactly the packet header scripts/packet-register.ts HEADER reads)
--
-- m1402 — A WEBSITE RUNS THE LIVE AGENT ONLY AFTER ITS OWNER PROVES IT (gates G159-N16, G159-N19).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres. No lane and no integrator
-- applies it. NO LIVE READ WAS MADE BY THIS LANE (the brief forbids a live database): every count below is to be READ BY THE OWNER
-- in the BEFORE block, and the numbers decide whether to proceed.
--
-- WHAT THE CODE ALREADY DOES WITHOUT THIS PACKET (fail closed, nothing here is needed for it):
--   · app/api/embed/session/route.ts refuses the live agent on any third-party website whose exact host the widget's tenant has
--     not PROVED (tenant_custom_domains.verification.ownership, lib/platform/custom-domains.ts ownershipIsLive) and, for an agent
--     or team widget, not GRANTED (verification.grants). Every website already typed into embed_widgets.allowed_domains is
--     therefore QUARANTINED at use time: text chat only, live voice refused, nothing deleted.
--   · the single-use embed credential: the route refuses a ticket id already recorded on embed_sessions.metadata.ticket_jti.
-- No code references anything this packet creates. It adds the DATABASE's half of the same rules:
--   STEP 1  a CHECK so a 'proved' ownership record can never be stored without the person who ran the check and its evidence
--           (a seed row, a scheduler or a hand edit cannot make a host "proved" — demo data never confers proof);
--   STEP 2  a unique index on (embed_widget_id, metadata->>'ticket_jti') that closes the race between the replay read and the
--           insert (two parallel requests with one ticket: the second insert is refused 23505);
--   STEP 3  the LEGACY INVENTORY written down: one audit_log line per embed that lists websites, naming them, so the quarantine
--           has a dated record. user_id is NULL on purpose: this is a record of a quarantine, not an approval by anyone.
--
-- ─── BEFORE (read, decide) ──────────────────────────────────────────────────────────────────────────────────────────────────
-- B1  RLS is on for the two tables this packet touches (both must be true):
--     select relname, relrowsecurity from pg_class where relname in ('tenant_custom_domains','embed_sessions') and relnamespace = 'public'::regnamespace;
-- B2  ownership records already stored (expected 0 before the code ships; any 'proved' row must carry a person and evidence):
--     select verification->'ownership'->>'state' as state, count(*) from public.tenant_custom_domains where verification ? 'ownership' group by 1;
-- B3  rows STEP 1 would reject (must be 0 — if not, read them; do not run STEP 1):
--     select id, domain from public.tenant_custom_domains
--      where verification->'ownership'->>'state' = 'proved'
--        and (coalesce(verification->'ownership'->>'proved_by_user_id','') = '' or verification->'ownership'->'evidence' is null
--             or coalesce(verification->'ownership'->>'lapses_at','') = '');
-- B4  duplicate ticket ids STEP 2 would reject (must be 0):
--     select embed_widget_id, metadata->>'ticket_jti', count(*) from public.embed_sessions
--      where metadata->>'ticket_jti' is not null group by 1, 2 having count(*) > 1;
-- B5  THE LEGACY INVENTORY (every embed that lists a website; all of them are quarantined for the live agent):
--     select w.id, w.brokerage_id, w.public_id, w.label, w.allowed_domains, w.is_active from public.embed_widgets w
--      where w.allowed_domains is not null and w.allowed_domains::text not in ('{}', '[]') order by w.brokerage_id, w.created_at;

begin;

-- STEP 1 — a proved ownership record carries the person, the evidence and the lapse date. NOT VALID first, then VALIDATE, so a
-- surprise row fails loudly here instead of half-applying.
alter table public.tenant_custom_domains
  add constraint tenant_custom_domains_ownership_proved_has_evidence
  check (
    coalesce(verification->'ownership'->>'state', '') <> 'proved'
    or (
      coalesce(verification->'ownership'->>'proved_by_user_id', '') ~ '^[0-9a-fA-F-]{36}$'
      and verification->'ownership'->'evidence' is not null
      and coalesce(verification->'ownership'->'evidence'->>'observed_sha256', '') ~ '^[0-9a-f]{64}$'
      and coalesce(verification->'ownership'->>'lapses_at', '') <> ''
    )
  ) not valid;
alter table public.tenant_custom_domains validate constraint tenant_custom_domains_ownership_proved_has_evidence;

-- STEP 1b — the ownership state vocabulary (the code's: lib/platform/custom-domains.ts DomainOwnershipRecord.state).
alter table public.tenant_custom_domains
  add constraint tenant_custom_domains_ownership_state_check
  check (coalesce(verification->'ownership'->>'state', 'pending') in ('pending', 'proved', 'revoked')) not valid;
alter table public.tenant_custom_domains validate constraint tenant_custom_domains_ownership_state_check;

-- STEP 2 — one live session per embed credential.
create unique index if not exists embed_sessions_one_session_per_ticket
  on public.embed_sessions (embed_widget_id, (metadata->>'ticket_jti'))
  where metadata->>'ticket_jti' is not null;

-- STEP 3 — the legacy inventory, dated (history kept; nothing is changed on embed_widgets).
insert into public.audit_log (user_id, action, entity_type, entity_id, before, after)
select null, 'embed_origins_quarantined', 'embed_widget', w.id,
       jsonb_build_object('allowed_domains', to_jsonb(w.allowed_domains)),
       jsonb_build_object('reason', 'listed before website ownership proof existed (wave 159 round Y, m1402); text chat only until verified',
                          'brokerage_id', w.brokerage_id, 'public_id', w.public_id)
  from public.embed_widgets w
 where w.allowed_domains is not null and w.allowed_domains::text not in ('{}', '[]');

commit;

-- ─── AFTER (read back) ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- A1  select conname, convalidated from pg_constraint where conrelid = 'public.tenant_custom_domains'::regclass
--      and conname in ('tenant_custom_domains_ownership_proved_has_evidence', 'tenant_custom_domains_ownership_state_check');  -- 2 rows, both true
-- A2  select indexname from pg_indexes where schemaname = 'public' and indexname = 'embed_sessions_one_session_per_ticket';    -- 1 row
-- A3  select count(*) from public.audit_log where action = 'embed_origins_quarantined';                                         -- = B5's row count
-- A4  POSITIVE (must insert 1 row, then roll back): a proved record WITH its person, evidence and lapse date is admitted.
--     begin; insert into public.tenant_custom_domains (brokerage_id, domain, status, verification)
--       values ((select id from public.brokerages order by created_at limit 1), 'm1402-positive-control.invalid', 'pending_dns',
--       '{"site_routing":false,"ownership":{"method":"dns_txt","token":"xxxxxxxxxxxxxxxxxxxx","state":"proved","proved_at":"2026-12-09T00:00:00Z",
--         "proved_by_user_id":"00000000-0000-4000-8000-000000000000","evidence":{"method":"dns_txt","observed_sha256":"0000000000000000000000000000000000000000000000000000000000000000"},
--         "lapses_at":"2027-03-09T00:00:00Z"}}'::jsonb); rollback;
-- A5  NEGATIVE (must fail with 23514, then roll back): the same row saying 'proved' with NO person and NO evidence is refused.
--     begin; insert into public.tenant_custom_domains (brokerage_id, domain, status, verification)
--       values ((select id from public.brokerages order by created_at limit 1), 'm1402-negative-control.invalid', 'pending_dns',
--       '{"site_routing":false,"ownership":{"method":"dns_txt","token":"xxxxxxxxxxxxxxxxxxxx","state":"proved"}}'::jsonb); rollback;
-- A6  NEGATIVE (must fail with 23505, then roll back): a second session row carrying the same ticket id for the same embed.
--     begin; insert into public.embed_sessions (embed_widget_id, brokerage_id, metadata)
--       select id, brokerage_id, '{"ticket_jti":"m1402-control-0000"}'::jsonb from public.embed_widgets order by created_at limit 1;
--     insert into public.embed_sessions (embed_widget_id, brokerage_id, metadata)
--       select id, brokerage_id, '{"ticket_jti":"m1402-control-0000"}'::jsonb from public.embed_widgets order by created_at limit 1; rollback;
--     (If embed_sessions has other NOT NULL columns without a default, add them; the second insert must be the one refused.)
-- After the packet: regenerate the CHECK vocabulary cache (CLAUDE.md §3) — the integrator's step, not this lane's.
--
-- ─── ROLLBACK ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- begin;
--   alter table public.tenant_custom_domains drop constraint if exists tenant_custom_domains_ownership_proved_has_evidence;
--   alter table public.tenant_custom_domains drop constraint if exists tenant_custom_domains_ownership_state_check;
--   drop index if exists public.embed_sessions_one_session_per_ticket;
--   -- the STEP 3 audit lines are history; keep them (deleting an audit record is not a rollback of a rule).
-- commit;
-- After a rollback the code still enforces every rule above (fail closed); only the race in STEP 2 reopens, bounded by the
-- per-IP and per-widget throttles.
