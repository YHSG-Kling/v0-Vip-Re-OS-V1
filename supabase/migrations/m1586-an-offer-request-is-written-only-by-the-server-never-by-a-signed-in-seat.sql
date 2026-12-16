-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after the independent review (round QZ sqr2/REVIEW-independent.md: APPLY, no P1) — ledger 20261216195238 m1586_an_offer_request_is_written_only_by_the_server_never_by_a_signed_in_seat; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe against the live rule (14/14) are kept outside git (round QZ evidence 14-m1586-m1589-applied.md). — Wave 159
--
-- m1586 — AN OFFER REQUEST IS WRITTEN ONLY BY THE SERVER, NEVER BY A SIGNED-IN SEAT (wave 159 round QZ, lane SQ-R2; the SQ-RS
-- independent review, finding P2-1, round QZ sqrs/REVIEW-independent.md; docs/operations/WAVE159-OWNER-RULING-MATRIX.md P2-1).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, or the integrator through the
-- Supabase MCP under the owner's §10 authorization. No lane applies it. ONE TRANSACTION. APPLY ORDER: independent of every other
-- packet (m1582 is already applied; this packet does not depend on it).
--
-- THE FINDING. offer_intents_insert (m619) admits a signed-in row through three arms:
--   (1) is_platform_admin();
--   (2) the row's tenant is the seat's AND an EXISTS over public.contacts finds the contact in that tenant — that EXISTS runs under
--       the CONTACTS row policies, so it admits every seat that can SEE the contact. Since m1582 an office admin / broker_admin
--       sees the contacts of its office, so m1582 widened this INSERT although its header said only contacts read/update/delete
--       widened (the review's P2-1);
--   (3) the contact's own portal seat (contacts.contact_user_id = auth.uid()) — with NO tenant pin, so a portal seat may write a
--       row naming any brokerage_id for its own contact.
--
-- THE CENSUS (comment-stripped reads of app/, lib/, services/; CLAUDE.md §3 — session vs service vs RPC vs trigger):
--   - INSERT: ONE writer, app/actions/buyer-offer-tools.ts recordOfferIntent, called by requestOfferHelp with the SERVICE client
--     (`svc`, after resolveContactAgent and the portal door's own gate). No session client inserts an offer_intents row anywhere.
--   - UPDATE: app/actions/buyer-offers.ts createOffer (the bridge to an offer, `supabase = createServiceClient()`) and
--     app/actions/offer-intents.ts (transition) — both on the service client. READ: app/actions/offer-intents.ts and
--     lib/kernel/manager-signals.ts (service context).
--   - Moves/archives: lib/kernel/brokerage-transfer.ts and lib/kernel/listing-archive.ts — service client.
--   - No .rpc(), no database function, no trigger and no view writes or reads offer_intents (live catalog, 2026-12-16).
--   So no signed-in seat needs arm (2) or arm (3). The narrowest WITH CHECK that keeps every live writer is the platform arm
--   alone — the arm all four offer_intents policies already carry (support). The service role bypasses row security, so the
--   portal's offer request is unchanged.
--
-- THE RULE. CLAUDE.md §4: the tenant comes from the session, and a gate runs before the service client writes. The portal's
-- offer request is exactly that (requestOfferHelp). A signed-in INSERT straight through PostgREST is not a door the product has;
-- this packet closes it rather than pinning a door nobody uses.
--
-- WHAT IT DOES NOT CHANGE: offer_intents_select, _update and _delete (unchanged), the grants, the table, any column or CHECK.
-- client_portal_activity_insert — the review's other half of P2-1 — is NOT changed here: app/actions/showings.ts requestShowing
-- inserts it on the SESSION client after requireContactAccess(intent "write"), which admits the office admin m1582 widened. That
-- needs the owner's decision (round QZ sqr2/REPORT.md, P2-1 owner question), never a guess.
--
-- LIVE READ (2026-12-16, read-only, project hrvaqgvukzxfskkcrwbt; round QZ evidence sqr2/REPORT.md §P2-1):
--   LR-R2-1 pg_policies public.offer_intents: offer_intents_insert INSERT {public} md5(with_check) ca83a89cdba4b7582e0d3f0734f49184
--           (= m619's text); offer_intents_select SELECT md5(qual) 98fdc8af72e9f1c5676a6897a3fd9b06; offer_intents_update UPDATE
--           1def4320631c759926533d811ce128e8 / 1def4320631c759926533d811ce128e8; offer_intents_delete DELETE ff39bc8657683f2a334a031ddebfda6a.
--   LR-R2-2 rows: offer_intents 0. is_platform_admin() md5(pg_get_functiondef) ce372af0145d800b229e383c135a91b6.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT policyname, cmd, roles, md5(qual), md5(with_check) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename = 'offer_intents' ORDER BY policyname;
--
-- AFTER (the owner runs these; the proof ran them inside one rolled-back block with demo rows, round QZ sqr2/proof-m1586.sql):
--   Positive: md5(with_check) of offer_intents_insert = md5('is_platform_admin()'); a platform admin seat still inserts (1); the
--     service role still inserts (1); the contact's agent and the tenant's staff still READ the row (select policy unchanged).
--   Negative: the tenant admin, the broker, the contact's own agent and the contact's own portal seat each get 42501 on INSERT;
--     a portal seat naming another tenant's brokerage_id gets 42501; the other tenant's admin gets 42501.
--   Then: no cache regeneration (no column or CHECK changes).
--
-- ROLLBACK (exact; restores LR-R2-1 — m619's text):
--   BEGIN;
--   ALTER POLICY offer_intents_insert ON public.offer_intents
--     WITH CHECK ((public.is_platform_admin() OR ((brokerage_id = public.current_user_brokerage_id()) AND (EXISTS ( SELECT 1
--       FROM public.contacts c WHERE ((c.id = offer_intents.contact_id) AND (c.brokerage_id = offer_intents.brokerage_id)))))
--       OR (EXISTS ( SELECT 1 FROM public.contacts c WHERE ((c.id = offer_intents.contact_id) AND (c.contact_user_id = auth.uid()))))));
--   COMMIT;
--
-- CLOSES: P2-1 for offer_intents. OPEN: P2-1 for client_portal_activity (owner question).

-- STEP 0 — preconditions (refuses the whole packet, changing nothing).
DO $$
BEGIN
  IF (SELECT md5(with_check) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'offer_intents'
        AND policyname = 'offer_intents_insert') IS DISTINCT FROM 'ca83a89cdba4b7582e0d3f0734f49184' THEN
    RAISE EXCEPTION 'm1586 refused: offer_intents_insert is not the LR-R2-1 text (drift, or already run).';
  END IF;
  IF md5(pg_get_functiondef('public.is_platform_admin()'::regprocedure)) <> 'ce372af0145d800b229e383c135a91b6' THEN
    RAISE EXCEPTION 'm1586 refused: is_platform_admin() is not the LR-R2-2 text.';
  END IF;
END $$;

BEGIN;

ALTER POLICY offer_intents_insert ON public.offer_intents
  WITH CHECK (public.is_platform_admin());

COMMIT;
