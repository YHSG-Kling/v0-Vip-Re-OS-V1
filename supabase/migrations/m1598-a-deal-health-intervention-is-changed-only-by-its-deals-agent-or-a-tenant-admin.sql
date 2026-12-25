-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- (round QZ, Dec 25, SQL lane SQ-PI — owner register EN-14) — the header above is the exact first line scripts/packet-register.ts
-- HEADER admits; the round and lane ride here.
--
-- m1598 — A DEAL-HEALTH INTERVENTION IS CHANGED ONLY BY ITS DEAL'S AGENT OR A TENANT ADMIN
--
-- WHO RUNS IT: the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as
-- postgres. ONE TRANSACTION. Step 0 refuses the whole packet on drift. APPLY ORDER: only after its code half (the same branch:
-- app/actions/deal-health-actions.ts resolveInterventionAction, app/dashboard/transactions/[id]/health/page.tsx and
-- app/dashboard/coaching/coaching-dashboard-client.tsx) is merged AND every deployment pointed at hrvaqgvukzxfskkcrwbt runs it —
-- a build still on the old code answers a coordinator's "Mark resolved" with success while the narrowed UPDATE matches 0 rows.
-- Independent of every other packet. It creates NO table, column, function or trigger.
--
-- ═ PURPOSE ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- public.proactive_interventions holds one row per deal-health problem the platform found on a deal (transaction_id, NOT NULL,
-- FK → transactions ON DELETE CASCADE). The row names no agent: it reaches its agent through its deal — transactions.agent_id,
-- buyer_agent_id, seller_agent_id (each an agents.id; the deal roster lib/transactions/role-guard.ts agentsOnDeal reads) — and
-- an agents row reaches a person only through agents.user_id = auth.uid() (agents.id and users.id are disjoint, CLAUDE.md §3).
-- Its ONE live policy, brok_proactive_interventions, is FOR ALL to {public} with brokerage_id = current_user_brokerage_id() in
-- USING and WITH CHECK, and anon + authenticated hold INSERT / UPDATE / DELETE. So any signed-in member of a brokerage — another
-- agent, a vendor seat, a client seat (each carries users.brokerage_id) — can mark resolved, rewrite, delete, or forge any
-- intervention on any deal of the brokerage through the API (EN-14).
--
-- THE RULE AFTER THIS PACKET (signed-in seats; the service role bypasses RLS and keeps its grants):
--   READ    unchanged — every row of the seat's own brokerage (the coaching page, the deal pages, the brokerage deal-health
--           board and the system alerts panel read exactly what they read today; anon never matched and is now not named).
--   UPDATE  only a row of the seat's own brokerage, and only when the seat is an agent ON that row's deal (any of the three
--   DELETE  sides, through agents.user_id, the agents row in the same brokerage) OR is in the tenant-admin roster —
--           public.is_brokerage_admin(), the SQL form of TENANT_ADMIN_USER_TYPES (lib/auth/resolve-user-role.ts: broker,
--           broker_admin, broker_owner, team_lead, admin, compliance_officer; the user_type or a same-tenant role grant).
--           An UPDATE must also leave the row in the seat's tenant, on a deal of that tenant (public.document_deal_in_tenant,
--           the existing definer), still on a deal the seat may change, and may name no one but the seat itself (or NULL) as resolved_by.
--   INSERT  refused to anon and authenticated (grant revoked). Every writer that lands a row is the service role (census
--           below); the one session-client insert never landed a row (it sends no brokerage_id, so WITH CHECK refused it).
--
-- WRITERS AND READERS (census 2026-12-25 of app/, lib/, supabase/functions; no DB function, view, trigger or other policy
-- names the table):
--   INSERT  app/api/cron/deal-health-scan/route.ts GET + POST (service) · lib/intelligence/intent-classifier.ts (service) ·
--           lib/documents/auto-filer.ts (service) · lib/application/transactions.ts detectTransactionIssues (the acting
--           seam: the seat's session client, the service client only under a FULL support grant) — it sends no brokerage_id,
--           so the live WITH CHECK (NULL = x) refuses it for every seat today; after this packet it is refused by the grant.
--           It never landed a session row before and lands none after (bestEffort logs the refusal either way).
--   UPDATE  app/actions/deal-health-actions.ts resolveInterventionAction — MOVED in this branch to the service client behind
--           the existing deal-work gate (requireCaller → lib/auth/deal-work-ownership.ts loadDealWorkAccess, tenant from the
--           session, the row read pinned to that tenant, the update counted), so an assigned coordinator keeps "Mark resolved"
--           on the deal page · app/dashboard/transactions/[id]/health/page.tsx and
--           app/dashboard/coaching/coaching-dashboard-client.tsx — their browser updates (the coaching one uncounted, inside
--           bestEffort) now call that action and show its refusal. No session-client writer of the table remains.
--   DELETE  none. SELECT: the pages above (session) and the composer, learning router, revenue scorer and briefs (each
--           tenant-pinned in code). READ is not narrowed.
--
-- ═ LIVE BEFORE (read-only, 2026-12-25) ═══════════════════════════════════════════════════════════════════════════════════
--   · columns (11): id uuid NOT NULL, transaction_id uuid NOT NULL, brokerage_id uuid NULL, issue_detected text NOT NULL,
--     severity text NOT NULL, ai_recommendation text, resolved boolean DEFAULT false, resolved_at timestamptz, resolved_by uuid
--     (FK → users), client_impacted boolean DEFAULT false, created_at timestamptz DEFAULT now(); md5 of the column list
--     (name:type:nullable, by position) e9a7414f82652a4cf11ce74e92c561b8.
--   · constraints: pi_pkey, pi_transaction_id_fkey (→ transactions ON DELETE CASCADE), proactive_interventions_brokerage_id_fkey
--     (ON DELETE RESTRICT), proactive_interventions_resolved_by_fkey, proactive_interventions_severity_check. Index pi_pkey only.
--   · RLS on, not forced; owner postgres; no trigger; no publication.
--   · policies: ONE — brok_proactive_interventions, PERMISSIVE, ALL, {public}, qual and with_check both
--     (brokerage_id = current_user_brokerage_id()), md5 5ce777b496caa9d8033cb27bf5f043ab each.
--   · ACL {postgres=arwdDxtm/postgres,anon=arwdxtm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}.
--   · rows: 0 (both tenants).
--   · helpers (md5 of pg_get_functiondef): is_brokerage_admin() 521166fc1c8c277019e726928cb2a6c2, current_user_brokerage_id()
--     ca32e0e6ba3688065ebcfe698c69c4ac, document_deal_in_tenant(uuid, uuid) f9cdf6b0f3215910a0560a3a5418ad62 (all STABLE
--     SECURITY DEFINER, owner postgres).
--   SELECT policyname, cmd, permissive, roles, md5(qual), md5(with_check) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'proactive_interventions';
--   SELECT relacl::text, relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'public.proactive_interventions'::regclass;
--   SELECT count(*) FROM public.proactive_interventions;

begin;

-- ═ STEP 0 — refuse unless live is exactly what was read 2026-12-25 (changes nothing on refusal) ═══════════════════════════
do $$
begin
  if to_regclass('public.proactive_interventions') is null then
    raise exception 'm1598 refused: public.proactive_interventions is missing.';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.proactive_interventions'::regclass)
     or (select relforcerowsecurity from pg_class where oid = 'public.proactive_interventions'::regclass) then
    raise exception 'm1598 refused: row security on public.proactive_interventions is not exactly on and not forced.';
  end if;
  if (select md5(string_agg(column_name || ':' || data_type || ':' || is_nullable, ',' order by ordinal_position))
        from information_schema.columns where table_schema = 'public' and table_name = 'proactive_interventions')
     <> 'e9a7414f82652a4cf11ce74e92c561b8' then
    raise exception 'm1598 refused: the columns of public.proactive_interventions are not the eleven read 2026-12-25.';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'proactive_interventions') <> 1
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'proactive_interventions'
                     and policyname = 'brok_proactive_interventions' and cmd = 'ALL' and permissive = 'PERMISSIVE'
                     and roles = array['public']::name[]
                     and md5(qual) = '5ce777b496caa9d8033cb27bf5f043ab' and md5(with_check) = '5ce777b496caa9d8033cb27bf5f043ab') then
    raise exception 'm1598 refused: public.proactive_interventions does not carry exactly the one policy brok_proactive_interventions read 2026-12-25.';
  end if;
  if (select relacl::text from pg_class where oid = 'public.proactive_interventions'::regclass)
     <> '{postgres=arwdDxtm/postgres,anon=arwdxtm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}' then
    raise exception 'm1598 refused: the grants on public.proactive_interventions are not the ones read 2026-12-25.';
  end if;
  if exists (select 1 from pg_trigger where tgrelid = 'public.proactive_interventions'::regclass and not tgisinternal) then
    raise exception 'm1598 refused: public.proactive_interventions now carries a trigger — re-read the writers first.';
  end if;
  if (select md5(pg_get_functiondef('public.is_brokerage_admin()'::regprocedure))) <> '521166fc1c8c277019e726928cb2a6c2'
     or (select md5(pg_get_functiondef('public.current_user_brokerage_id()'::regprocedure))) <> 'ca32e0e6ba3688065ebcfe698c69c4ac'
     or (select md5(pg_get_functiondef('public.document_deal_in_tenant(uuid,uuid)'::regprocedure))) <> 'f9cdf6b0f3215910a0560a3a5418ad62' then
    raise exception 'm1598 refused: is_brokerage_admin(), current_user_brokerage_id() or document_deal_in_tenant() is not the body read 2026-12-25.';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'transactions'
        and column_name in ('id', 'brokerage_id', 'agent_id', 'buyer_agent_id', 'seller_agent_id')) <> 5
     or (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'agents'
        and column_name in ('id', 'user_id', 'brokerage_id')) <> 3 then
    raise exception 'm1598 refused: the deal roster columns (transactions agent sides, agents.user_id / brokerage_id) are not all present.';
  end if;
end $$;

-- ═ THE CHANGE ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
drop policy brok_proactive_interventions on public.proactive_interventions;

-- READ: the same rows as before, named for the signed-in role only (anon's current_user_brokerage_id() is null: it never matched).
create policy proactive_interventions_tenant_read on public.proactive_interventions
  for select to authenticated
  using (brokerage_id = public.current_user_brokerage_id());

-- UPDATE: the deal's own agent (any side, through agents.user_id) or the tenant-admin roster, inside the seat's own brokerage.
create policy proactive_interventions_deal_agent_or_admin_update on public.proactive_interventions
  for update to authenticated
  using (
    brokerage_id = public.current_user_brokerage_id()
    and (
      public.is_brokerage_admin()
      or exists (
        select 1
          from public.transactions t
          join public.agents a on a.id in (t.agent_id, t.buyer_agent_id, t.seller_agent_id)
         where t.id = proactive_interventions.transaction_id
           and t.brokerage_id = proactive_interventions.brokerage_id
           and a.brokerage_id = proactive_interventions.brokerage_id
           and a.user_id = auth.uid()
      )
    )
  )
  with check (
    brokerage_id = public.current_user_brokerage_id()
    and public.document_deal_in_tenant(transaction_id, brokerage_id)
    and (resolved_by is null or resolved_by = auth.uid())
    and (
      public.is_brokerage_admin()
      or exists (
        select 1
          from public.transactions t
          join public.agents a on a.id in (t.agent_id, t.buyer_agent_id, t.seller_agent_id)
         where t.id = proactive_interventions.transaction_id
           and t.brokerage_id = proactive_interventions.brokerage_id
           and a.brokerage_id = proactive_interventions.brokerage_id
           and a.user_id = auth.uid()
      )
    )
  );

-- DELETE: the same people as UPDATE. No code path deletes a row today (a deal's delete cascades through the FK as postgres).
create policy proactive_interventions_deal_agent_or_admin_delete on public.proactive_interventions
  for delete to authenticated
  using (
    brokerage_id = public.current_user_brokerage_id()
    and (
      public.is_brokerage_admin()
      or exists (
        select 1
          from public.transactions t
          join public.agents a on a.id in (t.agent_id, t.buyer_agent_id, t.seller_agent_id)
         where t.id = proactive_interventions.transaction_id
           and t.brokerage_id = proactive_interventions.brokerage_id
           and a.brokerage_id = proactive_interventions.brokerage_id
           and a.user_id = auth.uid()
      )
    )
  );

-- INSERT is the server's alone; anon is never a seat. SELECT stays granted (the read policy decides it); TRUNCATE is not held
-- (named so a later grant cannot slip past this packet's intent).
revoke insert, truncate, references, trigger on public.proactive_interventions from anon, authenticated;
revoke update, delete on public.proactive_interventions from anon;

-- ═ AFTER — refuses the whole transaction unless the new state reads back exactly ═════════════════════════════════════════
do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'proactive_interventions') <> 3
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'proactive_interventions'
                 and policyname = 'brok_proactive_interventions')
     or (select count(*) from pg_policies where schemaname = 'public' and tablename = 'proactive_interventions'
           and permissive = 'PERMISSIVE' and roles = array['authenticated']::name[]
           and ((policyname = 'proactive_interventions_tenant_read' and cmd = 'SELECT')
             or (policyname = 'proactive_interventions_deal_agent_or_admin_update' and cmd = 'UPDATE')
             or (policyname = 'proactive_interventions_deal_agent_or_admin_delete' and cmd = 'DELETE'))) <> 3 then
    raise exception 'm1598 AFTER: the three policies (SELECT, UPDATE, DELETE to authenticated) do not read back.';
  end if;
  if has_table_privilege('authenticated', 'public.proactive_interventions', 'INSERT')
     or has_table_privilege('anon', 'public.proactive_interventions', 'INSERT')
     or has_table_privilege('anon', 'public.proactive_interventions', 'UPDATE')
     or has_table_privilege('anon', 'public.proactive_interventions', 'DELETE')
     or not has_table_privilege('authenticated', 'public.proactive_interventions', 'SELECT')
     or not has_table_privilege('authenticated', 'public.proactive_interventions', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.proactive_interventions', 'DELETE')
     or not has_table_privilege('service_role', 'public.proactive_interventions', 'INSERT') then
    raise exception 'm1598 AFTER: the grants do not read back (authenticated SELECT/UPDATE/DELETE, no INSERT; anon SELECT only; service_role all).';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.proactive_interventions'::regclass) then
    raise exception 'm1598 AFTER: row security is off.';
  end if;
end $$;

commit;

-- AFTER readback (expected, read-only):
--   · pg_policies: proactive_interventions_tenant_read SELECT {authenticated} (brokerage_id = current_user_brokerage_id());
--     proactive_interventions_deal_agent_or_admin_update UPDATE {authenticated}; proactive_interventions_deal_agent_or_admin_delete
--     DELETE {authenticated}; brok_proactive_interventions absent.
--   · ACL {postgres=arwdDxtm/postgres,anon=rm/postgres,authenticated=rwdm/postgres,service_role=arwdDxtm/postgres} (m is
--     PostgreSQL 17's MAINTAIN, which writes no row; it was in xtm before and is not touched).
--   · rows: unchanged (0 on 2026-12-25).
--   Positive (rolled back, two tenants — exactly what ran): the deal's agent marks its intervention resolved (1 row), the
--   seller-side agent on another deal resolves that deal's (1 row), two tenant admins, the broker and the compliance officer of
--   the same brokerage resolve (1 row each), the other tenant's admin resolves its own tenant's row (1 row), the deal's agent and
--   the admin delete (1 row each); another agent and the deal's agent still read the row (1 each).
--   Negative (rolled back): another agent of the same brokerage updates 0 rows and deletes 0 rows; an agent who leads a team the
--   deal's agent is not on, the brokerage's coordinator, a vendor seat and a client seat update 0 rows; the vendor deletes 0
--   rows; the other tenant's admin updates and deletes 0 rows across tenants (both directions); the deal's agent updates 0 rows
--   on a deal it is not on, and cannot move the row to another tenant or onto another deal or stamp someone else as resolved_by
--   (42501, RLS); a signed-in INSERT and every anon write are refused (42501, permission denied). Not probed: the buyer-side
--   arm, the team_lead user_type and the role-grant branch of is_brokerage_admin(), a coordinator's / client's / team-leading
--   agent's DELETE, and vendor / client reads.
--
-- ═ ROLLBACK (exact, one transaction; proven in the rolled-back live probe: the restored policy reads back with md5(qual) =
-- md5(with_check) = 5ce777b496caa9d8033cb27bf5f043ab and the ACL equals the BEFORE string) ═════════════════════════════════
--   BEGIN;
--   DROP POLICY IF EXISTS proactive_interventions_tenant_read ON public.proactive_interventions;
--   DROP POLICY IF EXISTS proactive_interventions_deal_agent_or_admin_update ON public.proactive_interventions;
--   DROP POLICY IF EXISTS proactive_interventions_deal_agent_or_admin_delete ON public.proactive_interventions;
--   CREATE POLICY brok_proactive_interventions ON public.proactive_interventions FOR ALL TO public
--     USING (brokerage_id = public.current_user_brokerage_id()) WITH CHECK (brokerage_id = public.current_user_brokerage_id());
--   GRANT INSERT, REFERENCES, TRIGGER ON public.proactive_interventions TO anon, authenticated;
--   GRANT UPDATE, DELETE ON public.proactive_interventions TO anon;
--   COMMIT;
--   (Strip the leading "--   " from each line.) The rollback reopens EN-14; the code half does not depend on this packet and
--   keeps working after a rollback (its writes are the service client's).
--
-- ═ WHAT IT CLOSES ════════════════════════════════════════════════════════════════════════════════════════════════════════
--   · owner register EN-14 (docs/operations/WAVE159-OWNER-ITEMS.md): any member of a brokerage could update or delete any
--     agent's intervention row; the coaching page's "Mark resolved" was bounded only by the brokerage.
--   · N28: no row is open against this table today; the generator (scripts/n28-live-probe.ts) discovers this packet and adds
--     its cross-tenant probes (own-tenant read positive, other-tenant read / update / delete refused).
-- WHAT IT LEAVES (named, not hidden): READ stays brokerage-wide for every seat that carries users.brokerage_id, vendor and
-- client seats included (the SELECT predicate is unchanged by design — no reader was proven wider than its gate; narrowing it
-- is a separate packet with its own reader census). The roster arm is brokerage-wide for team_lead and compliance_officer
-- (TENANT_ADMIN_USER_TYPES as ruled); the server door narrows both to the deal (loadDealWorkAccess) for the app's own writes.
-- Two code defects this packet neither causes nor closes: lib/application/transactions.ts detectTransactionIssues sends no
-- brokerage_id, so under a FULL support grant (its service-client branch) it lands a tenantless row that no seat's read
-- matches, and on a session it is refused (before and after). The deal's agent and every roster seat can still rewrite a row's
-- other columns (issue, severity, resolved_at, a NULL resolved_by) or delete it directly through the API — no worse than live;
-- with no session-client writer left (the three doors go through resolveInterventionAction), a follow-up packet can revoke
-- signed-in UPDATE / DELETE outright. The agent arm reads transactions and agents under the caller's RLS; Step 0 does not pin
-- those tables' policies.
