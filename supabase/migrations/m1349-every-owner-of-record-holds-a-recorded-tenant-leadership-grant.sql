-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216033515 m1349_every_owner_of_record_holds_a_recorded_tenant_leadership_grant; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §26). — Wave 159
--
-- m1349 — every owner of record holds a RECORDED tenant leadership grant.
-- OWNER SQL PACKET · owner-held (wave 159, lane 159A0 — owner ruling OC-1, ADDENDUM §E/§K).
--
-- WHY: "Brokerage owners have full oversight of their tenant across every office; materialize/record a verifiable owner
-- leadership grant at creation/migration, keep audit history." A NEW tenant's owner gets the grant from the one creation sink
-- (lib/kernel/tenant-creation.ts provisionTenantStructure, source 'provisioning'). This packet records it for every EXISTING
-- owner of record at once; lib/kernel/tenant-creation.ts materializeOwnerLeadershipGrant writes the same row one owner at a time
-- (idempotent), and lib/kernel/resolve-user-office.ts already treats the owner of record as tenant-wide meanwhile, so no
-- legitimate owner waits on this packet.
--
-- EVIDENCE (the only owner-of-record fact the live schema holds — LIVE READ 2026-12-07, project hrvaqgvukzxfskkcrwbt):
-- brokerages has no owner / created_by column and subscriptions name no payer; the tenant-creation sink records its owner in
-- brokerages.billing_metadata.provisioning.owner_user_id. A row is written only when that user is STILL a member of the SAME
-- tenant in an owner seat (the CLAUDE.md §4 roster minus team_lead minus compliance_officer). A seat that merely claims
-- 'broker_owner' with no record is NOT granted (fail closed). Never cross-tenant: the user's brokerage_id must equal the row's.
--
-- LIVE READ 2026-12-07 (aggregates): 2 tenants; 0 carry a provisioning owner record; 0 users typed broker_owner;
-- organization_members is EMPTY. Expected effect today: 0 rows. The packet is for tenants created or migrated before it runs.
--
-- DRY RUN (read-only; run first, quote the counts):
--   select count(*) as would_insert from public.brokerages b
--     join public.users u on u.id::text = b.billing_metadata->'provisioning'->>'owner_user_id' and u.brokerage_id = b.id
--    where b.deleted_at is null and u.user_type in ('admin','broker','broker_owner','broker_admin')
--      and not exists (select 1 from public.organization_members m where m.brokerage_id = b.id and m.user_id = u.id
--                        and m.scope_kind = 'tenant' and m.revoked_at is null);
--   select count(*) as would_upgrade from public.organization_members m
--     join public.brokerages b on b.id = m.brokerage_id
--     join public.users u on u.id = m.user_id and u.brokerage_id = b.id
--    where m.scope_kind = 'tenant' and m.revoked_at is null and m.access_level = 'member'
--      and u.id::text = b.billing_metadata->'provisioning'->>'owner_user_id'
--      and u.user_type in ('admin','broker','broker_owner','broker_admin');

begin;

-- 1. An owner of record already holding an ACTIVE tenant 'member' row: upgrade THAT row (one active row per scope key —
--    organization_members_active_scope_key), keeping the prior level in the evidence so the rollback can restore it.
update public.organization_members m
   set access_level = 'leadership',
       evidence = coalesce(m.evidence, '{}'::jsonb) || jsonb_build_object('m1349_upgraded_from', m.access_level, 'basis', 'owner_of_record',
                    'record', 'brokerages.billing_metadata.provisioning.owner_user_id'),
       updated_at = now()
  from public.brokerages b, public.users u
 where b.id = m.brokerage_id and u.id = m.user_id and u.brokerage_id = b.id
   and b.deleted_at is null
   and m.scope_kind = 'tenant' and m.revoked_at is null and m.access_level = 'member'
   and u.id::text = b.billing_metadata->'provisioning'->>'owner_user_id'
   and u.user_type in ('admin','broker','broker_owner','broker_admin');

-- 2. An owner of record with NO active tenant row: insert the grant (source 'provisioning', the creation sink's own source).
insert into public.organization_members
  (brokerage_id, user_id, scope_kind, location_id, team_id, access_level, source, role, granted_by_user_id, evidence, joined_at, updated_at)
select b.id, u.id, 'tenant', null, null, 'leadership', 'provisioning', 'leadership', null,
       jsonb_build_object('basis', 'owner_of_record', 'record', 'brokerages.billing_metadata.provisioning.owner_user_id', 'm1349_backfill', true),
       now(), now()
  from public.brokerages b
  join public.users u on u.id::text = b.billing_metadata->'provisioning'->>'owner_user_id' and u.brokerage_id = b.id
 where b.deleted_at is null
   and u.user_type in ('admin','broker','broker_owner','broker_admin')
   and not exists (select 1 from public.organization_members m
                    where m.brokerage_id = b.id and m.user_id = u.id and m.scope_kind = 'tenant' and m.revoked_at is null);

commit;

-- READBACK (after applying; quote it):
--   select count(*) filter (where evidence ? 'm1349_backfill') as inserted,
--          count(*) filter (where evidence ? 'm1349_upgraded_from') as upgraded
--     from public.organization_members where scope_kind = 'tenant' and access_level = 'leadership' and revoked_at is null;
--
-- ROLLBACK (exact inverse; the grant rows this packet wrote are its own, identified by their evidence markers):
--   begin;
--   delete from public.organization_members where evidence ? 'm1349_backfill';
--   update public.organization_members
--      set access_level = evidence->>'m1349_upgraded_from', evidence = evidence - 'm1349_upgraded_from' - 'basis' - 'record', updated_at = now()
--    where evidence ? 'm1349_upgraded_from';
--   commit;
