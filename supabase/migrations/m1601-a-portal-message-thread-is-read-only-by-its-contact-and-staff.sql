-- OWNER APPROVED AND APPLIED 2026-12-28 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after a rolled-back two-tenant live proof (pass=35 fail=0) and an independent review (no blockers; its one should-fix — the seller home's message preview read on the session client — fixed in code in commit c22c88d38; its header corrections taken). ledger 20261228132430 m1601_a_portal_message_thread_is_read_only_by_its_contact_and_staff. BEFORE read back exactly as Step 0 pins; AFTER read back: the four policies (own_thread_or_staff_read SELECT, staff_update, staff_delete, the unchanged tenant_insert), ACL {postgres=arwdDxtm/postgres,anon=rm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}, row security on and not forced, 0 rows. The proof and the BEFORE/AFTER readback are kept outside git (round QZ evidence 18-m1601-applied.md). — Wave 159
-- (round QZ, Dec 28, integrator — found while reviewing lane AB's seller portal) — the line above is the stamp
-- scripts/packet-register.ts APPROVAL admits; the round and lane ride here.
--
-- m1601 — A PORTAL MESSAGE THREAD IS READ ONLY BY ITS OWN CONTACT AND THE BROKERAGE'S STAFF
--
-- WHO RUNS IT: the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as
-- postgres. ONE TRANSACTION. Step 0 refuses the whole packet on drift. APPLY ORDER: independent of every other packet and of the
-- code on any branch — no deployed or branch code updates or deletes this table as a contact or vendor seat, and the contact's
-- home previews keep their thread (census below, taken on this branch AND on origin/main; the seller preview's reader moved in the
-- same commit as this packet). It creates NO table, column, function or trigger.
--
-- ═ PURPOSE ═══════════════════════════════════════════════════════════════════════════
-- public.client_portal_messages is the thread between a client (contact_id, NOT NULL, FK → contacts) and their agent
-- (agent_id, NOT NULL, FK → agents). Its SELECT, UPDATE and DELETE policies are brokerage_id = current_user_brokerage_id() and
-- nothing else. Every portal login (users.user_type = 'contact') carries its brokerage's id, so ANY client of a brokerage who
-- signs in can, through the API, read every other client's messages with their agent, rewrite them, or delete them. Only the
-- INSERT policy names who the seat is (staff, the thread's own contact, or a vendor seat).
--
-- THE RULE AFTER THIS PACKET (signed-in seats; the service role bypasses RLS and keeps its grants):
--   READ    a row of the seat's own brokerage, when the seat is tenant staff (public.is_tenant_staff_seat()) OR is the row's
--           own contact: a contacts row with that id, in the same brokerage, whose contact_user_id is the seat. That contacts
--           read runs under the caller's own row security, through contacts' existing contact_read_self policy (a 'contact'
--           seat reads the contact row linked to it). It deliberately does NOT use public.is_self_contact(): its argument is
--           named contact_id, the same as the column contacts.contact_id, so its `id = contact_id` compares contacts.id with
--           the COLUMN contacts.contact_id and ignores the argument (readback LR76 / LR77, OPEN). Today it matches nothing
--           (0 of 4 linked rows has id = contact_id; the two columns default to independent random uuids), but for a seat
--           whose linked row ever had id = contact_id it would match EVERY argument. Fixing that helper also changes four other
--           tables' policies (documents_tenant_select among them), so it is left to its own packet.
--   UPDATE  a row of the seat's own brokerage, by tenant staff only; the row must stay in that brokerage.
--   DELETE  a row of the seat's own brokerage, by tenant staff only.
--   INSERT  unchanged (brokerage AND (staff OR the thread's own contact OR a vendor seat)).
--   anon    INSERT / UPDATE / DELETE / REFERENCES / TRIGGER revoked. anon's current_user_brokerage_id() is NULL, so no policy
--           ever matched it: the revoke changes no behavior and only removes grants nothing uses.
--
-- WRITERS AND READERS (census 2026-12-28 of app/, lib/, components/, hooks/, supabase/functions on this branch, and app/ + lib/
-- on origin/main; no DB function, view, trigger or other policy names the table):
--   SELECT  on a SESSION client: app/portal/[contactId]/buyer-home.tsx (the contact's own portal, or staff previewing it — both
--           still admitted; it reads the contacts row on the session client first and leaves when that is not the seat's, so
--           it never reaches the thread for an unlinked seat). seller-home.tsx READ the newest three on the session client
--           until this packet's commit and now reads them through getPortalMessages (below): the app's "contact self" gate
--           (lib/portal/require-contact-access.ts) also admits a seat by email match or an accepted invite, and the layout
--           writes the link in parallel with the page, so on the session client the preview would have read an empty thread
--           with no error for a seller the Messages page shows it to (independent review, 2026-12-28).
--           Staff seats on a session client (still admitted): app/actions/seller-updates.ts getSellerCommunicationHistory,
--           app/actions/inbox.ts, lib/kernel/communications.ts, app/api/agent-assistant/tool-call/route.ts, app/api/admin/audit-events/
--           route.ts (staff seats — still admitted). Every other reader is the service client (portal-messages.ts
--           getPortalMessages and its recent-history read, portal-lifetime.ts, lender-portal-actions.ts, showing-lifecycle.ts,
--           inbound-reply-executors.ts, the message-needs-response cron, the showing-feedback token route, fatigue-calculator).
--           An INSERT that returns its row (insertPortalMessage, seller-updates, lifetime-customers, inbox, the assistant tool
--           route) runs as staff or as the service client; a contact's own send (portal-messages.ts sendPortalMessage) writes
--           through the service client. A vendor or lender insert (vendor-portal.ts, lender-portal-actions.ts) returns no row,
--           so the narrowed SELECT is never asked of it.
--   UPDATE  app/actions/inbox.ts mark-read (staff session; its gate isCrmContactStaff admits only seat types
--           is_tenant_staff_seat() admits) · app/actions/portal-messages.ts markMessagesRead and the contact-merge re-point
--           (app/actions/crm.ts) — both the service client, here and on origin/main. No contact-session update exists.
--   DELETE  only lib/platform/deal-room-demo.ts (the demo reset), through the service client — unaffected. No session delete.
--
-- ═ LIVE BEFORE (read-only, 2026-12-28) ═════════════════════════════════════════════════════════════════════
--   · columns (12): id, brokerage_id, contact_id (NOT NULL), agent_id (NOT NULL), transaction_id, direction, body, read_at,
--     created_at, channel, read, metadata; md5 of the column list (name:type:nullable, by position)
--     0822650e0afde9ebfc1b7f1e00a65548.
--   · constraints: client_portal_messages_brokerage_id_fkey (ON DELETE RESTRICT), client_portal_messages_transaction_id_fkey
--     (ON DELETE RESTRICT), cpm_agent_id_fkey, cpm_contact_id_fkey, client_portal_messages_direction_check (agent_to_client,
--     client_to_agent).
--   · RLS on, not forced; no trigger.
--   · policies (four, all PERMISSIVE):
--       client_portal_messages_tenant_select  SELECT {authenticated} qual md5 5ce777b496caa9d8033cb27bf5f043ab
--       client_portal_messages_tenant_update  UPDATE {authenticated} qual = with_check md5 5ce777b496caa9d8033cb27bf5f043ab
--       client_portal_messages_tenant_delete  DELETE {authenticated} qual md5 5ce777b496caa9d8033cb27bf5f043ab
--       client_portal_messages_tenant_insert  INSERT {public} with_check md5 6420a49d7226e906e61e0cbb27918178
--     (5ce777b4… is md5('(brokerage_id = current_user_brokerage_id())').)
--   · ACL {postgres=arwdDxtm/postgres,anon=arwdxtm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}.
--   · rows: 0 (and 0 contacts with a portal login).
--   · helpers (md5 of pg_get_functiondef; all STABLE SECURITY DEFINER): current_user_brokerage_id()
--     ca32e0e6ba3688065ebcfe698c69c4ac, is_tenant_staff_seat() 2b60c02d645d311bbafa0c2377e70b7d, is_self_contact(uuid)
--     b79dd213f2aec0cd0556b41477e9968a (used only by the unchanged INSERT policy), has_vendor_seat()
--     af91578b56dd0faa5b684a17e8506a00.
--   · contacts.contact_read_self: SELECT {public}, PERMISSIVE, qual md5 7e2efd3796b02d0fee4436db77215d47 (user_type 'contact'
--     AND contact_user_id = auth.uid()) — the policy the new read rule's contact arm relies on.
--   SELECT policyname, cmd, permissive, roles, md5(coalesce(qual,'')), md5(coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'client_portal_messages';
--   SELECT relacl::text, relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'public.client_portal_messages'::regclass;

begin;

-- ═ STEP 0 — refuse unless live is exactly what was read 2026-12-28 (changes nothing on refusal) ═══════════════════════════
do $$
declare
  pol_ok int;
begin
  if to_regclass('public.client_portal_messages') is null then
    raise exception 'm1601 refused: public.client_portal_messages is missing.';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.client_portal_messages'::regclass)
     or (select relforcerowsecurity from pg_class where oid = 'public.client_portal_messages'::regclass) then
    raise exception 'm1601 refused: row security on public.client_portal_messages is not exactly on and not forced.';
  end if;
  if (select md5(string_agg(column_name || ':' || data_type || ':' || is_nullable, ',' order by ordinal_position))
        from information_schema.columns where table_schema = 'public' and table_name = 'client_portal_messages')
     <> '0822650e0afde9ebfc1b7f1e00a65548' then
    raise exception 'm1601 refused: the columns of public.client_portal_messages are not the twelve read 2026-12-28.';
  end if;
  select count(*) into pol_ok from pg_policies
   where schemaname = 'public' and tablename = 'client_portal_messages' and permissive = 'PERMISSIVE'
     and ((policyname = 'client_portal_messages_tenant_select' and cmd = 'SELECT' and roles = array['authenticated']::name[]
           and md5(qual) = '5ce777b496caa9d8033cb27bf5f043ab' and with_check is null)
       or (policyname = 'client_portal_messages_tenant_update' and cmd = 'UPDATE' and roles = array['authenticated']::name[]
           and md5(qual) = '5ce777b496caa9d8033cb27bf5f043ab' and md5(with_check) = '5ce777b496caa9d8033cb27bf5f043ab')
       or (policyname = 'client_portal_messages_tenant_delete' and cmd = 'DELETE' and roles = array['authenticated']::name[]
           and md5(qual) = '5ce777b496caa9d8033cb27bf5f043ab' and with_check is null)
       or (policyname = 'client_portal_messages_tenant_insert' and cmd = 'INSERT' and roles = array['public']::name[]
           and qual is null and md5(with_check) = '6420a49d7226e906e61e0cbb27918178'));
  if pol_ok <> 4 or (select count(*) from pg_policies where schemaname = 'public' and tablename = 'client_portal_messages') <> 4 then
    raise exception 'm1601 refused: public.client_portal_messages does not carry exactly the four policies read 2026-12-28.';
  end if;
  if (select relacl::text from pg_class where oid = 'public.client_portal_messages'::regclass)
     <> '{postgres=arwdDxtm/postgres,anon=arwdxtm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}' then
    raise exception 'm1601 refused: the grants on public.client_portal_messages are not the ones read 2026-12-28.';
  end if;
  if exists (select 1 from pg_trigger where tgrelid = 'public.client_portal_messages'::regclass and not tgisinternal) then
    raise exception 'm1601 refused: public.client_portal_messages now carries a trigger — re-read the writers first.';
  end if;
  if (select md5(pg_get_functiondef('public.current_user_brokerage_id()'::regprocedure))) <> 'ca32e0e6ba3688065ebcfe698c69c4ac'
     or (select md5(pg_get_functiondef('public.is_tenant_staff_seat()'::regprocedure))) <> '2b60c02d645d311bbafa0c2377e70b7d'
     or (select md5(pg_get_functiondef('public.is_self_contact(uuid)'::regprocedure))) <> 'b79dd213f2aec0cd0556b41477e9968a'
     or (select md5(pg_get_functiondef('public.has_vendor_seat()'::regprocedure))) <> 'af91578b56dd0faa5b684a17e8506a00' then
    raise exception 'm1601 refused: current_user_brokerage_id(), is_tenant_staff_seat(), is_self_contact(uuid) or has_vendor_seat() is not the body read 2026-12-28.';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'contacts' and policyname = 'contact_read_self'
                  and cmd = 'SELECT' and permissive = 'PERMISSIVE' and md5(qual) = '7e2efd3796b02d0fee4436db77215d47') then
    raise exception 'm1601 refused: contacts.contact_read_self (a contact seat reads its own contact row) is not the policy read 2026-12-28.';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'contacts'
        and column_name in ('id', 'brokerage_id', 'contact_user_id')) <> 3 then
    raise exception 'm1601 refused: contacts.id / brokerage_id / contact_user_id are not all present.';
  end if;
end $$;

-- ═ THE CHANGE ══════════════════════════════════════════════════════════════════════════
drop policy client_portal_messages_tenant_select on public.client_portal_messages;
drop policy client_portal_messages_tenant_update on public.client_portal_messages;
drop policy client_portal_messages_tenant_delete on public.client_portal_messages;

-- READ: the brokerage's staff, or the thread's own contact (its contacts row, same brokerage, linked to this seat — read under
-- the caller's own row security through contacts.contact_read_self; not is_self_contact(), which ignores its argument).
create policy client_portal_messages_own_thread_or_staff_read on public.client_portal_messages
  for select to authenticated
  using (
    brokerage_id = public.current_user_brokerage_id()
    and (
      public.is_tenant_staff_seat()
      or exists (
        select 1 from public.contacts c
         where c.id = client_portal_messages.contact_id
           and c.brokerage_id = client_portal_messages.brokerage_id
           and c.contact_user_id = auth.uid()
      )
    )
  );

-- UPDATE: the brokerage's staff only (mark-read from the inbox); the row stays in the seat's brokerage.
create policy client_portal_messages_staff_update on public.client_portal_messages
  for update to authenticated
  using (brokerage_id = public.current_user_brokerage_id() and public.is_tenant_staff_seat())
  with check (brokerage_id = public.current_user_brokerage_id() and public.is_tenant_staff_seat());

-- DELETE: the brokerage's staff only. No code path deletes a row today.
create policy client_portal_messages_staff_delete on public.client_portal_messages
  for delete to authenticated
  using (brokerage_id = public.current_user_brokerage_id() and public.is_tenant_staff_seat());

-- anon is never a seat (its current_user_brokerage_id() is NULL, so no policy matched it); SELECT stays granted, decided by the
-- read policy, which names authenticated only.
revoke insert, update, delete, references, trigger on public.client_portal_messages from anon;

-- ═ AFTER — refuses the whole transaction unless the new state reads back exactly ═════════════════════════════════════════
do $$
begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'client_portal_messages') <> 4
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'client_portal_messages'
                 and policyname in ('client_portal_messages_tenant_select', 'client_portal_messages_tenant_update',
                                    'client_portal_messages_tenant_delete'))
     or (select count(*) from pg_policies where schemaname = 'public' and tablename = 'client_portal_messages'
           and permissive = 'PERMISSIVE'
           and ((policyname = 'client_portal_messages_own_thread_or_staff_read' and cmd = 'SELECT' and roles = array['authenticated']::name[])
             or (policyname = 'client_portal_messages_staff_update' and cmd = 'UPDATE' and roles = array['authenticated']::name[])
             or (policyname = 'client_portal_messages_staff_delete' and cmd = 'DELETE' and roles = array['authenticated']::name[])
             or (policyname = 'client_portal_messages_tenant_insert' and cmd = 'INSERT' and roles = array['public']::name[]
                 and md5(with_check) = '6420a49d7226e906e61e0cbb27918178'))) <> 4 then
    raise exception 'm1601 AFTER: the four policies (own-thread-or-staff SELECT, staff UPDATE, staff DELETE, the unchanged INSERT) do not read back.';
  end if;
  if has_table_privilege('anon', 'public.client_portal_messages', 'INSERT')
     or has_table_privilege('anon', 'public.client_portal_messages', 'UPDATE')
     or has_table_privilege('anon', 'public.client_portal_messages', 'DELETE')
     or not has_table_privilege('authenticated', 'public.client_portal_messages', 'SELECT')
     or not has_table_privilege('authenticated', 'public.client_portal_messages', 'INSERT')
     or not has_table_privilege('authenticated', 'public.client_portal_messages', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.client_portal_messages', 'DELETE')
     or not has_table_privilege('service_role', 'public.client_portal_messages', 'INSERT') then
    raise exception 'm1601 AFTER: the grants do not read back (authenticated SELECT/INSERT/UPDATE/DELETE; anon no writes; service_role all).';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.client_portal_messages'::regclass) then
    raise exception 'm1601 AFTER: row security is off.';
  end if;
end $$;

commit;

-- AFTER readback (expected, read-only):
--   · pg_policies: client_portal_messages_own_thread_or_staff_read SELECT {authenticated}; client_portal_messages_staff_update
--     UPDATE {authenticated}; client_portal_messages_staff_delete DELETE {authenticated}; client_portal_messages_tenant_insert
--     INSERT {public} unchanged (with_check md5 6420a49d7226e906e61e0cbb27918178); the three tenant_* read/update/delete
--     policies absent.
--   · ACL {postgres=arwdDxtm/postgres,anon=rm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}.
--   · rows: unchanged (0 on 2026-12-28).
--   PROVED 2026-12-28 in one rolled-back two-tenant live DO block, pass=35 fail=0, then read back: 0 messages, 0 probe seats,
--   0 contacts touched, the four BEFORE policies and the BEFORE ACL in place. The block ran these exact policy statements and
--   then this file's ROLLBACK, which restored the BEFORE policy list (names, commands, roles, qual / with_check md5s) and ACL.
--   Positive control (BEFORE): client A1 reads, rewrites and deletes client A2's thread (1 row each) — the hole is real and the
--   probe sees it; client A1 reads its own contact row (contact_read_self).
--   Positive (AFTER): client A1 reads exactly its own thread (1 of 2 in its brokerage); tenant A's agent reads both of A's
--   threads, marks one read and deletes one (1 row each) and sends a reply that returns its row; tenant B's admin and tenant
--   B's client each read B's one thread; the ACL reads back.
--   Negative (AFTER): client A1 reads 0 of client A2's thread and A2 0 of A1's; A1 reads 0 of tenant B's; a vendor seat reads,
--   updates and deletes 0; A1 rewrites 0 rows of its own thread and of A2's and deletes 0 of either; tenant A's agent reads,
--   updates 0 of tenant B's thread, and tenant B's admin deletes 0 of A's; A's agent moving a row to tenant B is refused
--   (42501); A1 writing into A2's thread is refused (42501); anon INSERT / UPDATE / DELETE are refused (42501) and anon reads
--   0; a client seat linked to a contact row of ANOTHER tenant reads 0 of that tenant's thread.
--   Unchanged (named): a client's own SESSION insert is refused before and after (42501) — the untouched INSERT policy's
--   is_self_contact() never matches; every client send in the app goes through the service client.
--
-- ═ ROLLBACK (exact, one transaction) ═════════════════════════════════════════════════════════════════════════════════════
--   BEGIN;
--   DROP POLICY IF EXISTS client_portal_messages_own_thread_or_staff_read ON public.client_portal_messages;
--   DROP POLICY IF EXISTS client_portal_messages_staff_update ON public.client_portal_messages;
--   DROP POLICY IF EXISTS client_portal_messages_staff_delete ON public.client_portal_messages;
--   CREATE POLICY client_portal_messages_tenant_select ON public.client_portal_messages FOR SELECT TO authenticated
--     USING (brokerage_id = public.current_user_brokerage_id());
--   CREATE POLICY client_portal_messages_tenant_update ON public.client_portal_messages FOR UPDATE TO authenticated
--     USING (brokerage_id = public.current_user_brokerage_id()) WITH CHECK (brokerage_id = public.current_user_brokerage_id());
--   CREATE POLICY client_portal_messages_tenant_delete ON public.client_portal_messages FOR DELETE TO authenticated
--     USING (brokerage_id = public.current_user_brokerage_id());
--   GRANT INSERT, UPDATE, DELETE, REFERENCES, TRIGGER ON public.client_portal_messages TO anon;
--   COMMIT;
--   (Strip the leading "--   " from each line.) The rollback reopens the hole; no code depends on this packet.
--
-- ═ WHAT IT CLOSES ════════════════════════════════════════════════════════════════════════════════════════════════════════
--   · any signed-in client (contact seat) of a brokerage reading, rewriting or deleting another client's portal thread through
--     the API; a client rewriting their own agent's messages (UPDATE is staff only now).
-- WHAT IT LEAVES (named, not hidden): the STAFF arm is brokerage-wide — any agent, coordinator, ISA or compliance officer of the
-- brokerage can read every thread through the API, and any of them can mark one read or delete it (no worse than live; the app's
-- own readers narrow by agent work scope in code). Narrowing staff to the thread's agent / team / office is a separate packet
-- with its own reader census. A vendor seat still INSERTs into any thread of its brokerage (unchanged; its doors name the
-- contact in code). is_tenant_staff_seat() still lists 'title_agent' and 'superadmin', which no live users.user_type can hold,
-- and 'support', which users_user_type_check CAN store (0 live rows): a 'support' seat with a brokerage reads every thread of it.
-- PRE-EXISTING, not this packet: the vendor message insert (app/actions/vendor-portal.ts) names neither contact_id nor agent_id,
-- both NOT NULL, so it always fails 23502 (independent review, 2026-12-28; engineering register).
-- public.is_self_contact(contact_id) still never matches (argument shadowed by the column; LR76 / LR77): the INSERT policies of
-- client_portal_messages, client_documents, notifications and portal_access_logs, and documents_tenant_select's contact arm,
-- admit no contact seat. Fixing it (qualify the argument as is_self_contact.contact_id) makes all five behave as written —
-- including letting a client read every document attached to their contact row, which has no client-visibility column —
-- so it is an owner decision with its own packet, not part of this one.
