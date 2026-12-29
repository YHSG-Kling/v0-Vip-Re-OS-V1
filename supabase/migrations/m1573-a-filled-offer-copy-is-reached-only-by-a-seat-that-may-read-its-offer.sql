-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ SQ-FL REVIEW: P1-1 user-id / offer-id collision and P2-3 Step 0 inside the transaction, both fixed before apply) — ledger 20261216180942 m1573_a_filled_offer_copy_is_reached_only_by_a_seat_that_may_read_its_offer; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe (33/33) are kept outside git (round QZ evidence 13-m1573-applied.md). — Wave 159
--
-- m1573 — A FILLED OFFER COPY IS REACHED ONLY BY A SEAT THAT MAY READ ITS OFFER: THE STAFF WHO OVERSEE THE OFFER, OR THE OFFER'S
--          OWN AGENT (wave 159 round QZ, lane SQ-FL; the m1570 independent review's "P1 (residual, not a regression)").
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres (or the integrator through the
-- Supabase MCP under the owner's written authorization). No lane applies it. ONE TRANSACTION; Step 0 refuses the whole packet,
-- changing nothing, on drift. APPLY ORDER: after m1570 (in the ledger since 2026-12-16; its "brokerage-forms owner read" policy is
-- what puts this function in front of every signed-in storage read); independent of every other packet.
--
-- THE FINDING. A filled offer copy lives in the private brokerage-forms bucket at filled/{offerId}/… (writer:
-- app/actions/buyer-offer/prefill-storage-form.ts) and carries the buyer's name, price and terms. The filled/ arm of
-- brokerage_forms_path_readable admits it when the offer is merely in the seat's brokerage —
--   OR EXISTS (SELECT 1 FROM public.offers o WHERE o.id::text = split_part(p_name, '/', 2) AND o.brokerage_id = public.current_user_brokerage_id())
-- — so ANY active staff seat of the tenant (another team's agent, another team's lead) reads EVERY filled copy of the tenant, and a
-- list of filled/ enumerates them. The offer ROW is narrower: offers_tenant_select is offer_staff_visible(id) OR
-- offer_contact_party_visible(id), and agent_manage_offers admits the offer's own agent. The review's probe: agent A4 read the
-- filled copy of A5's offer (1) while offers RLS hid that row from A4 (0). The code twin (lib/forms/form-path-scope.ts
-- checkFormPathsInScope, on the service client) had the same width; the same lane narrows it in code (CODE TWIN below).
-- THE FINDING, PART 2 (the m1573 independent review's P1-1, 2026-12-16): filled/{userId}/… (a copy with no offer; the writer
-- falls back to the user's id) and filled/{offerId}/… share ONE folder namespace, and a signed-in staff seat may INSERT an offers
-- row choosing its id (authenticated holds INSERT on offers.id; agent_manage_offers is FOR ALL with no WITH CHECK). The review
-- planted an offer whose id IS another user's id — a colleague's, and a tenant-B user's — and then read that user's own folder
-- through the offer branch, before AND after this packet's first text (1 → 1), across tenants. So the offer branch now refuses
-- any offers row whose id is an auth user's id: an offer folder is never a user's own folder.
--
-- THE RULE. A filled copy is reached exactly by: the user whose own id is the folder (unchanged); platform staff (the
-- is_platform_admin arm, unchanged); or an active staff seat (brokerage_forms_seat_active, unchanged) that may read the offer
-- row as STAFF — offer_staff_visible(o.id): a brokerage admin who is not a team lead, a TC, or the lead of the team of an agent
-- on the offer, its listing or its transaction — or as the offer's OWN AGENT — the new offer_own_agent_visible(o.id): an agents
-- row of the session user, pinned to the offer's brokerage and not deactivated, named as the offer's agent, its listing's agent,
-- or its transaction's agent / buyer's agent / seller's agent (all three transaction columns exist live, each an FK to agents);
-- and in that offer branch the folder id is NEVER an auth user's id (NOT EXISTS auth.users au WHERE au.id = o.id), so a planted
-- offer cannot open another user's own folder. A contact party stays out: the whole function still sits behind the staff-seat
-- gate. The tenant is the session's (current_user_brokerage_id()); the offer branch keeps its brokerage predicate and both
-- helpers repeat it, and with the user-id exclusion no filled/ branch but platform staff's reaches another tenant.
-- (offer_staff_visible picks ONE led team, LIMIT 1, so a lead of two teams reaches only one team's copies — the offers row
-- agrees; NOT CHANGED below.)
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt):
--   brokerage_forms_path_readable(text): md5(pg_get_functiondef) 588f907620748f5ddbb15d39a45273ce, md5(prosrc)
--     dedf031436864c97b903a418e4506797; SECURITY DEFINER, search_path=public, pg_temp; EXECUTE to PUBLIC, anon, authenticated,
--     service_role (unchanged by this packet).
--   offer_staff_visible(uuid) 961e0af3c97a2fb118fd31cf0f00cecc; brokerage_forms_seat_active() 3b320b0b3b221b973bae393bc60f51c1;
--   current_user_brokerage_id() ca32e0e6ba3688065ebcfe698c69c4ac; offer_own_agent_visible(uuid) does not exist.
--   Rows: offers 0; brokerage-forms objects 0 (filled/ 0); transactions naming a buyer's or seller's agent 0; contacts linked to
--   any users row 0; agents.user_id is UNIQUE (agents_user_id_key), so a user holds one agents row at most. No live object changes
--   reach on apply; the rule is proven on fixture rows. The user namespace: auth.users 20, public.users 23, auth users with no
--   users row 1, users rows with no auth user 4, offers whose id is an auth user's id 0; postgres may SELECT auth.users.id.
--
-- THE CHANGE. One line of the filled arm becomes three; the old and new bodies differ in nothing else (diff in the proof):
--   -   WHERE o.id::text = split_part(p_name, '/', 2) AND o.brokerage_id = public.current_user_brokerage_id())))
--   +   WHERE o.id::text = split_part(p_name, '/', 2) AND o.brokerage_id = public.current_user_brokerage_id()
--   +     AND NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = o.id)
--   +     AND (public.offer_staff_visible(o.id) OR public.offer_own_agent_visible(o.id)))))
-- plus the helper public.offer_own_agent_visible(uuid) (SECURITY DEFINER, STABLE, search_path pinned, EXECUTE revoked from PUBLIC
-- and anon, granted to authenticated and service_role).
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT p.oid::regprocedure, md5(pg_get_functiondef(p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname IN ('brokerage_forms_path_readable', 'offer_staff_visible', 'offer_own_agent_visible');
--   → brokerage_forms_path_readable(text) 588f907620748f5ddbb15d39a45273ce, offer_staff_visible(uuid)
--     961e0af3c97a2fb118fd31cf0f00cecc, and no offer_own_agent_visible row.
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block with fixture rows, lane SQ-FL proof.md):
--   Read-back: the BEFORE query → brokerage_forms_path_readable(text) adfd86ae094fca963469745688bd01ff, offer_staff_visible(uuid)
--     961e0af3c97a2fb118fd31cf0f00cecc, offer_own_agent_visible(uuid) 22cf815833a2746506cd6373c0682ef3; and
--     SELECT has_function_privilege('anon', 'public.offer_own_agent_visible(uuid)', 'EXECUTE') → false.
--   Positive (filled/{offerId}/… of a tenant-A offer, counted through storage.objects as each seat): the offer's own agent; the
--     agent of its listing; of its transaction as agent, buyer's agent, seller's agent; the tenant admin, the broker, the
--     compliance officer, the TC, the lead of the offer agent's team, platform staff → 1; a seat reading filled/{its own user
--     id}/… → 1; a tenant-B admin reading a tenant-B offer's copy → 1.
--   Negative: an agent of another team of the same brokerage, the lead of another team, the offer's contact party (a contact
--     seat), a tenant-B admin and agent, and a tenant-A seat whose agents row (the one the offer names) sits in tenant B → 0.
--   Negative, the planted-offer attack (review P1-1): an agent inserts, through its own row security, offers whose ids are a
--     colleague's user id and a tenant-B user's id, naming its own agents row; then that agent, its team's lead and the tenant
--     admin read each victim's own filled/{uid}/… → 0. Each victim still reads its own folder → 1.
--   The proof (2026-12-16, rolled back, round 2, lane SQ-FL proof.md): 33 of 33 probes as above (round 1 ran 27, not 28);
--   the old rule had admitted 12 of the 18 negatives (the tenant-A staff seats, and all four planted-offer reads). The planted
--   offers were written through the attacker's own row security (OK rows=1 each). Its rollback restored
--   588f907620748f5ddbb15d39a45273ce, dropped the helper, and the old reach came back (the planted reads included).
--   Then: no cache regeneration (no table, column or CHECK changes).
--
-- ROLLBACK (exact; restores the live text read 2026-12-16, the pg_get_functiondef output byte for byte, md5
-- 588f907620748f5ddbb15d39a45273ce; then drops the helper. CREATE OR REPLACE keeps the grants, so none are restated):
--   BEGIN;
--   CREATE OR REPLACE FUNCTION public.brokerage_forms_path_readable(p_name text)
--    RETURNS boolean
--    LANGUAGE sql
--    STABLE SECURITY DEFINER
--    SET search_path TO 'public', 'pg_temp'
--   AS $function$
--     SELECT coalesce(
--       public.is_platform_admin()
--       OR (
--         public.brokerage_forms_seat_active()
--         AND position('..' in p_name) = 0
--         AND (
--              (split_part(p_name, '/', 1) = 'agents' AND split_part(p_name, '/', 2) = auth.uid()::text)
--           OR (split_part(p_name, '/', 1) = 'brokerage' AND split_part(p_name, '/', 2) = public.current_user_brokerage_id()::text
--               AND split_part(p_name, '/', 3) <> 'packets')
--           OR (split_part(p_name, '/', 1) IN ('brokerage', 'teams') AND split_part(p_name, '/', 3) = 'packets'
--               AND public.brokerage_forms_registered_packet_readable(p_name))
--           OR (split_part(p_name, '/', 1) = 'teams' AND split_part(p_name, '/', 3) <> 'packets' AND EXISTS (
--                 SELECT 1 FROM public.teams t
--                  WHERE t.id::text = split_part(p_name, '/', 2)
--                    AND t.brokerage_id = public.current_user_brokerage_id()
--                    AND ((t.id = public.resolve_team_id(auth.uid(), NULL::uuid) AND t.deleted_at IS NULL)
--                         OR (public.is_brokerage_admin() AND coalesce(public.current_user_type(), '') <> 'team_lead'))))
--           OR (split_part(p_name, '/', 1) = 'filled' AND (
--                 split_part(p_name, '/', 2) = auth.uid()::text
--                 OR EXISTS (SELECT 1 FROM public.offers o
--                             WHERE o.id::text = split_part(p_name, '/', 2) AND o.brokerage_id = public.current_user_brokerage_id())))
--         )
--       )
--     , false);
--   $function$;
--   DROP FUNCTION public.offer_own_agent_visible(uuid);
--   COMMIT;
--   (After it, the BEFORE query reads 588f907620748f5ddbb15d39a45273ce and no offer_own_agent_visible row; the
--   rolled-back proof measured exactly that.)
--
-- CODE TWIN (same lane): lib/forms/form-path-scope.ts checkFormPathsInScope proves a filled/{offerId} path in two reads. First,
-- on the SERVICE client, the id must not be a users.id (another user's own folder is never an offer folder; a refused read refuses
-- the path). Then the offer is read through the caller's SESSION client (row security decides; the session is a required
-- argument; none, or a refused read, refuses the path), still pinned to the session's brokerage. It follows the offers ROW
-- policies, so it differs from this rule in FOUR row shapes plus the namespace it reads; 0 live rows of each (2026-12-16):
--   narrower (fail closed): (1) a transaction's buyer's or seller's agent who is not offers.agent_id (row 0, storage 1);
--     (2) an own agent typed other than 'agent' who leads no team of the offer (agent_manage_offers needs user_type 'agent';
--     the review's V04: row 0, storage 1);
--   wider (row readable, storage refuses): (3) an agents row in another tenant than the offer (probe N14: row 1, storage 0);
--     (4) a staff seat that is also the offer's linked contact (offer_contact_party_visible);
--   the namespace: the service client reads public.users, not auth.users — an auth user with no users row (1 live) is not
--     excluded in code (no form door can write that user's folder: resolvePacketActor needs the users row), and a users row with
--     no auth user (4 live) is excluded in code only (narrower). Offers whose id is any user's id: 0 live.
--
-- CLOSES: the m1570 independent review's P1 residual (the filled/ arm: storage broader than the table), and the m1573
-- independent review's P1-1 (the user-id / offer-id folder collision, in SQL and in the code twin).
-- NOT CHANGED (reported, each its own packet with its own census of readers):
--   · agent_manage_offers, the offers row policy for an offer's own agent, needs user_type 'agent', names no brokerage, has no
--     WITH CHECK, and reads transactions.agent_id only. So this rule admits an own agent that row policy misses (shapes 1 and 2
--     above) and refuses one it admits (shape 3). authenticated may also choose or change offers.id on INSERT/UPDATE — the root
--     of P1-1, closed here at the reader, not at the writer.
--   · offer_staff_visible reads current_user_led_team_id(), LIMIT 1 with no ORDER: a lead of two teams reaches the copies of one
--     team only (review P2-2: storage 0 where this rule's prose says 1; the offers row agrees; 0 live users lead two teams).
--     Before this packet that seat reached every copy of its tenant, so for it this is a narrowing consistent with the row.
--   · current_user_brokerage_id(), current_user_type() and is_platform_admin() are definers with no pinned search_path (review
--     P2-5); every call in this packet runs inside a pinned caller. The new helper is pinned.
-- BLIND SPOTS (published): proven on fixture rows inside a rolled-back transaction (0 live offers, 0 live filled objects); a
-- signed URL is minted by the service client after the code twin's check, and these policies do not see it; the m1570 '..'
-- refusal (review P2) is unchanged; o.id::text = split_part(...) cannot use the offers primary key (review P2-6; 0 rows today);
-- the contact party reads the offer row but not its filled copy, by design (review P2-7).

BEGIN;

-- STEP 0 — preconditions, INSIDE the transaction (review P2-3): a refusal aborts it, so nothing below persists even where the
-- client keeps going after an error (psql without ON_ERROR_STOP); the COMMIT of an aborted transaction is a ROLLBACK.
DO $$
DECLARE
  bad text;
  cols bigint;
BEGIN
  SELECT string_agg(e.sig, ', ' ORDER BY e.sig) INTO bad
    FROM (VALUES
      ('public.brokerage_forms_path_readable(text)', '588f907620748f5ddbb15d39a45273ce'),
      ('public.offer_staff_visible(uuid)',           '961e0af3c97a2fb118fd31cf0f00cecc'),
      ('public.brokerage_forms_seat_active()',       '3b320b0b3b221b973bae393bc60f51c1'),
      ('public.current_user_brokerage_id()',         'ca32e0e6ba3688065ebcfe698c69c4ac')
    ) AS e(sig, md5)
   WHERE to_regprocedure(e.sig) IS NULL
      OR md5(pg_get_functiondef(to_regprocedure(e.sig))) IS DISTINCT FROM e.md5;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'm1573 refused: a function is missing or is not the text this packet was proven against (drift, or already run): %', bad;
  END IF;
  IF to_regprocedure('public.offer_own_agent_visible(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'm1573 refused: public.offer_own_agent_visible(uuid) already exists (drift, or already run).';
  END IF;
  IF (SELECT p.proacl::text FROM pg_catalog.pg_proc p WHERE p.oid = 'public.brokerage_forms_path_readable(text)'::regprocedure)
     IS DISTINCT FROM '{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'm1573 refused: the grants on brokerage_forms_path_readable are not the ones measured on 2026-12-16.';
  END IF;
  SELECT count(*) INTO cols
    FROM information_schema.columns c
   WHERE c.table_schema = 'public'
     AND ((c.table_name = 'offers'       AND c.column_name IN ('agent_id', 'listing_id', 'transaction_id', 'brokerage_id'))
       OR (c.table_name = 'listings'     AND c.column_name = 'agent_id')
       OR (c.table_name = 'transactions' AND c.column_name IN ('agent_id', 'buyer_agent_id', 'seller_agent_id'))
       OR (c.table_name = 'agents'       AND c.column_name IN ('user_id', 'brokerage_id', 'is_active')));
  IF cols <> 11 THEN
    RAISE EXCEPTION 'm1573 refused: % of the 11 columns the own-agent rule reads exist.', cols;
  END IF;
  IF to_regclass('auth.users') IS NULL OR NOT has_column_privilege('auth.users', 'id', 'SELECT') THEN
    RAISE EXCEPTION 'm1573 refused: auth.users.id is missing or not readable by the role that will own brokerage_forms_path_readable.';
  END IF;
END $$;

-- The offer's OWN agent (m1573): an agents row of the session user, pinned to the offer's brokerage and not deactivated, named on
-- the offer, on its listing, or on its transaction as agent, buyer's agent or seller's agent. An EXISTS over the join, no LIMIT 1;
-- agents.id and users.id are disjoint, so the cross is agents.user_id = auth.uid().
CREATE OR REPLACE FUNCTION public.offer_own_agent_visible(p_offer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT coalesce(p_offer_id IS NOT NULL AND public.brokerage_forms_seat_active() AND EXISTS (
    SELECT 1
      FROM public.offers o
      LEFT JOIN public.listings l ON l.id = o.listing_id
      LEFT JOIN public.transactions t ON t.id = o.transaction_id
      JOIN public.agents a
        ON a.user_id = auth.uid()
       AND a.brokerage_id = o.brokerage_id
       AND a.is_active IS DISTINCT FROM false
       AND a.id IN (o.agent_id, l.agent_id, t.agent_id, t.buyer_agent_id, t.seller_agent_id)
     WHERE o.id = p_offer_id
       AND o.brokerage_id IS NOT NULL
       AND o.brokerage_id = public.current_user_brokerage_id()
  ), false);
$function$;

REVOKE ALL ON FUNCTION public.offer_own_agent_visible(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.offer_own_agent_visible(uuid) TO authenticated, service_role;

-- Only the filled/ arm changes: an offer's filled copy is reached by a seat that may read the offer row as staff
-- (offer_staff_visible, the offers_tenant_select arm) or as the offer's own agent, and an offers row whose id is an auth user's id
-- is never an offer folder (filled/{userId} is that user's own). Every other arm is the live text, byte for byte.
CREATE OR REPLACE FUNCTION public.brokerage_forms_path_readable(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT coalesce(
    public.is_platform_admin()
    OR (
      public.brokerage_forms_seat_active()
      AND position('..' in p_name) = 0
      AND (
           (split_part(p_name, '/', 1) = 'agents' AND split_part(p_name, '/', 2) = auth.uid()::text)
        OR (split_part(p_name, '/', 1) = 'brokerage' AND split_part(p_name, '/', 2) = public.current_user_brokerage_id()::text
            AND split_part(p_name, '/', 3) <> 'packets')
        OR (split_part(p_name, '/', 1) IN ('brokerage', 'teams') AND split_part(p_name, '/', 3) = 'packets'
            AND public.brokerage_forms_registered_packet_readable(p_name))
        OR (split_part(p_name, '/', 1) = 'teams' AND split_part(p_name, '/', 3) <> 'packets' AND EXISTS (
              SELECT 1 FROM public.teams t
               WHERE t.id::text = split_part(p_name, '/', 2)
                 AND t.brokerage_id = public.current_user_brokerage_id()
                 AND ((t.id = public.resolve_team_id(auth.uid(), NULL::uuid) AND t.deleted_at IS NULL)
                      OR (public.is_brokerage_admin() AND coalesce(public.current_user_type(), '') <> 'team_lead'))))
        OR (split_part(p_name, '/', 1) = 'filled' AND (
              split_part(p_name, '/', 2) = auth.uid()::text
              OR EXISTS (SELECT 1 FROM public.offers o
                          WHERE o.id::text = split_part(p_name, '/', 2) AND o.brokerage_id = public.current_user_brokerage_id()
                            AND NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = o.id)
                            AND (public.offer_staff_visible(o.id) OR public.offer_own_agent_visible(o.id)))))
      )
    )
  , false);
$function$;

-- POSTCONDITION (inside the transaction: if it raises, nothing above persists).
DO $$
BEGIN
  IF md5(pg_get_functiondef('public.brokerage_forms_path_readable(text)'::regprocedure)) <> 'adfd86ae094fca963469745688bd01ff' THEN
    RAISE EXCEPTION 'm1573 postcondition: brokerage_forms_path_readable is not the text this packet writes.';
  END IF;
  IF md5(pg_get_functiondef('public.offer_own_agent_visible(uuid)'::regprocedure)) <> '22cf815833a2746506cd6373c0682ef3' THEN
    RAISE EXCEPTION 'm1573 postcondition: offer_own_agent_visible is not the text this packet writes.';
  END IF;
  IF (SELECT p.proacl::text FROM pg_catalog.pg_proc p WHERE p.oid = 'public.brokerage_forms_path_readable(text)'::regprocedure)
     IS DISTINCT FROM '{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION 'm1573 postcondition: the grants on brokerage_forms_path_readable changed.';
  END IF;
  IF NOT (SELECT p.prosecdef AND p.proconfig = ARRAY['search_path=public, pg_temp'] FROM pg_catalog.pg_proc p
           WHERE p.oid = 'public.offer_own_agent_visible(uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'm1573 postcondition: offer_own_agent_visible is not SECURITY DEFINER with a pinned search_path.';
  END IF;
  IF has_function_privilege('anon', 'public.offer_own_agent_visible(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.offer_own_agent_visible(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'm1573 postcondition: offer_own_agent_visible is executable by anon, or not by authenticated.';
  END IF;
END $$;

COMMIT;
