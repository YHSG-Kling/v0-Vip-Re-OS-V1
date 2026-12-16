-- OWNER SQL PACKET — NOT APPLIED — Wave 159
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
--
-- THE RULE. A filled copy is reached exactly by: the user whose own id is the folder (unchanged); platform staff (the
-- is_platform_admin arm, unchanged); or an active staff seat (brokerage_forms_seat_active, unchanged) that may read the offer
-- row as STAFF — offer_staff_visible(o.id): a brokerage admin who is not a team lead, a TC, or the lead of the team of an agent
-- on the offer, its listing or its transaction — or as the offer's OWN AGENT — the new offer_own_agent_visible(o.id): an agents
-- row of the session user, pinned to the offer's brokerage and not deactivated, named as the offer's agent, its listing's agent,
-- or its transaction's agent / buyer's agent / seller's agent (all three transaction columns exist live, each an FK to agents).
-- A contact party stays out: the whole function still sits behind the staff-seat gate. The tenant is the session's
-- (current_user_brokerage_id()); the arm keeps its brokerage predicate and both helpers repeat it.
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt):
--   brokerage_forms_path_readable(text): md5(pg_get_functiondef) 588f907620748f5ddbb15d39a45273ce, md5(prosrc)
--     dedf031436864c97b903a418e4506797; SECURITY DEFINER, search_path=public, pg_temp; EXECUTE to PUBLIC, anon, authenticated,
--     service_role (unchanged by this packet).
--   offer_staff_visible(uuid) 961e0af3c97a2fb118fd31cf0f00cecc; brokerage_forms_seat_active() 3b320b0b3b221b973bae393bc60f51c1;
--   current_user_brokerage_id() ca32e0e6ba3688065ebcfe698c69c4ac; offer_own_agent_visible(uuid) does not exist.
--   Rows: offers 0; brokerage-forms objects 0 (filled/ 0); transactions naming a buyer's or seller's agent 0; contacts linked to
--   any users row 0; agents.user_id is UNIQUE (agents_user_id_key), so a user holds one agents row at most. No live object changes
--   reach on apply; the rule is proven on fixture rows.
--
-- THE CHANGE. One line of the filled arm becomes two; the old and new bodies differ in nothing else (diff in the proof):
--   -   WHERE o.id::text = split_part(p_name, '/', 2) AND o.brokerage_id = public.current_user_brokerage_id())))
--   +   WHERE o.id::text = split_part(p_name, '/', 2) AND o.brokerage_id = public.current_user_brokerage_id()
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
--   Read-back: the BEFORE query → brokerage_forms_path_readable(text) 310ec6b1d4d90ff2e3296750bd58676a, offer_staff_visible(uuid)
--     961e0af3c97a2fb118fd31cf0f00cecc, offer_own_agent_visible(uuid) 22cf815833a2746506cd6373c0682ef3; and
--     SELECT has_function_privilege('anon', 'public.offer_own_agent_visible(uuid)', 'EXECUTE') → false.
--   Positive (filled/{offerId}/… of a tenant-A offer, counted through storage.objects as each seat): the offer's own agent; the
--     agent of its listing; of its transaction as agent, buyer's agent, seller's agent; the tenant admin, the broker, the
--     compliance officer, the TC, the lead of the offer agent's team, platform staff → 1; a seat reading filled/{its own user
--     id}/… → 1; a tenant-B admin reading a tenant-B offer's copy → 1.
--   Negative: an agent of another team of the same brokerage, the lead of another team, the offer's contact party (a contact
--     seat), a tenant-B admin and agent, and a tenant-A seat whose agents row (the one the offer names) sits in tenant B → 0.
--   The proof (2026-12-16, rolled back): 28 of 28 probes as above; the old rule had admitted 8 of the 14 negatives (the tenant-A
--   staff seats). Its rollback restored 588f907620748f5ddbb15d39a45273ce, dropped the helper, and the old reach came back.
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
-- CODE TWIN (same lane): lib/forms/form-path-scope.ts checkFormPathsInScope now proves a filled/{offerId} path by reading the
-- offer through the caller's SESSION client (row security decides; the session is a required argument; none, or a refused
-- read, refuses the path), still pinned to the session's brokerage. It follows the offers ROW policies, so it is narrower than
-- this rule for a transaction's buyer's or seller's agent (row 0, storage 1; fail closed) and wider for the two shapes the row
-- policies admit and this rule does not: an agents row in another tenant than the offer (probe N14: row 1, storage 0) and a staff
-- seat that is also the offer's linked contact (offer_contact_party_visible). Live rows of each shape: 0.
--
-- CLOSES: the m1570 independent review's P1 residual (the filled/ arm: storage broader than the table).
-- NOT CHANGED (reported): agent_manage_offers, the offers row policy for an offer's own agent, needs user_type 'agent', names no
-- brokerage, and reads transactions.agent_id only. So this rule admits an own agent that row policy misses (a transaction's
-- buyer's or seller's agent who is not offers.agent_id; an own agent typed other than 'agent' who leads no team of the offer), and
-- refuses one it admits (an agents row in another tenant than the offer). Those follow the rule above; bringing the row policy
-- up to the same rule is its own packet, with its own census of readers.
-- BLIND SPOTS (published): proven on fixture rows inside a rolled-back transaction (0 live offers); a signed URL is minted by the
-- service client after the code twin's check, and these policies do not see it; the m1570 '..' refusal (review P2) is unchanged.

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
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
END $$;

BEGIN;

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
-- (offer_staff_visible, the offers_tenant_select arm) or as the offer's own agent. Every other arm is the live text, byte for byte.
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
                            AND (public.offer_staff_visible(o.id) OR public.offer_own_agent_visible(o.id)))))
      )
    )
  , false);
$function$;

-- POSTCONDITION (inside the transaction: if it raises, nothing above persists).
DO $$
BEGIN
  IF md5(pg_get_functiondef('public.brokerage_forms_path_readable(text)'::regprocedure)) <> '310ec6b1d4d90ff2e3296750bd58676a' THEN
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
