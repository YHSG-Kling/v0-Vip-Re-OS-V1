-- OWNER APPROVED AND APPLIED 2026-12-27 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, on the owner's ruling of 2026-12-26 ("Listing status after a compliance-gate deal should go active-under contract."), after an independent review (APPLY WITH THESE CHANGES; all four taken in commit e37012fb5: the two-UPDATE rollback, the table lock, the header's scope, the proof note) and two rolled-back live proofs (Steps 1-3 with a staged cross-tenant deal: 1 moved, 1 event, the cross-tenant listing and every other listing unchanged; Steps 1-3 then the two-UPDATE ROLLBACK with a listing staged withdrawn at MLS_ACTIVE: it came back withdrawn with its updated_at, and a listing that moved on kept its event and evidence row) — BEFORE query 1 read 1, queries 2-4 read 0; ledger 20261227171523 m1600_a_listing_with_a_deal_under_contract_is_pending; AFTER readback: moved 1, pending_now 1, events 1; left behind 0; outside the rule 0; listings_moved_by_m1600 holds 1 row with row security on and no anon / authenticated SELECT. The proofs and the AFTER readback are kept outside git (round QZ evidence 17-m1600-applied.md; the proof notes are yi-logs/m1600-live-proof-2026-12-27.md). — Wave 159
-- (round QZ, Dec 26, lane YI — owner, verbatim: "Listing status after a compliance-gate deal should go active-under contract.")
-- The header above is the exact first line scripts/packet-register.ts HEADER admits; the round and lane ride here.
--
-- m1600 — A LISTING WITH A DEAL UNDER CONTRACT IS PENDING (a one-time backfill; no schema change)
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres — or the integrator through
-- the Supabase MCP once the owner has read BEFORE query 1. ONE TRANSACTION. Independent of every other packet. It changes
-- DATA only; no code change waits on it, and no schema cache needs regenerating after it.
--
-- WHY. When an accepted offer becomes a deal (app/actions/buyer-offer/submit-to-compliance.ts → lib/transactions/offer-bridge.ts
-- createTransactionFromOffer), the bridge moves the listing under contract (offer-bridge.ts moveListingUnderContract → the
-- listing stage machine, lib/kernel/lifecycle.ts transitionLifecycle): lifecycle_stage 'UNDER_CONTRACT', status 'pending'
-- (lib/listings/listing-status-sync.ts statusForStage). A deal made before that mover existed — or one whose move was refused
-- and logged — left its listing 'active' beside a deal in escrow: the public page still offered showings on a home under
-- contract. The code now words a 'pending' listing by its deal's contingencies ("Active Under Contract" / "Pending" /
-- "Under Contract" — lib/transactions/contingency-deadlines.ts underContractLabel), but it can only do that for a listing that
-- IS 'pending'. This packet applies the mover's skip rule to EVERY listing a live escrow deal names (transactions.listing_id),
-- including a deal not made from an offer, for which the mover itself never runs (independent review, 2026-12-27).
--
-- WHAT MOVES — exactly the mover's rule, applied once:
--   a listing (deleted_at IS NULL) that has a deal IN ESCROW (transactions.status IN ('under_contract','pending','clear_to_close')
--   — lib/transactions/transaction-status.ts TRANSACTION_STATUSES_IN_ESCROW; transactions.deleted_at IS NULL) whose
--   transactions.listing_id names it AND whose transactions.brokerage_id IS the listing's brokerage_id (SAME TENANT ONLY), and
--   that the mover would not skip: status NOT IN ('pending','sold') and lifecycle_stage IS DISTINCT FROM 'UNDER_CONTRACT'.
-- WHAT IT WRITES — exactly what the mover writes, per listing:
--   (1) listings: lifecycle_stage = 'UNDER_CONTRACT', status = 'pending', updated_at = now(), pinned to id AND brokerage_id.
--   (2) lifecycle_events: one row — brokerage_id (the listing's), entity_type 'listing_stage_machine', entity_id (the listing),
--       event_type 'lifecycle.UNDER_CONTRACT', actor_user_id NULL (a system move — lifecycle.ts writes NULL for one), metadata
--       { from_state, to_state 'UNDER_CONTRACT', winning_offer_id (transactions.offer_id), transaction_id, via, from_status }.
--       via = 'm1600_backfill', so the move is told from a live one.
-- WHAT IT DOES NOT DO (by design, and the mover does it live): run processKernelEvent's CONTRACT_SIGNED fan-out (notifications,
-- portal and sequence updates). SQL cannot call it, and these deals have been under contract for days or weeks — a "contract
-- signed" notice now would be news that is not new. Nobody is notified by this packet.
-- When a listing has more than one deal in escrow, the newest (created_at) names the transaction in the event; BEFORE query 3
-- lists every such listing so the owner can see them first.
-- A deal in ANOTHER tenant naming this listing (a cross-tenant link) moves NOTHING; BEFORE query 2 lists them for the owner.
--
-- STEP 0 REFUSES UNLESS THE ROWS STILL MATCH. Before running, the owner runs BEFORE query 1 and types its count into
-- m1600_expected below (it ships as -1, which refuses). Step 0 then refuses the whole packet, changing nothing, when a column it
-- reads is missing, when the count was not typed, or when the live count differs from it (a deal or a listing moved since).
-- The UPDATE re-checks every condition, and the packet refuses unless it moved exactly that many rows and wrote exactly that
-- many events.
--
-- ROLLBACK EVIDENCE: every listing this packet moves is first copied (its old status, stage and updated_at, the deal and the
-- event id) into public.listings_moved_by_m1600. That table is for the service role only: row security is on, it has no
-- policy, and anon and authenticated hold no privilege on it. No code names it.
--
-- NOT PROVEN ON THE LIVE DATABASE: lane YI did not query it (no live-database read or write by lanes). Proven only on a
-- throwaway local PostgreSQL 16 with stand-in listings / transactions / lifecycle_events tables: an active listing with a
-- same-tenant deal in escrow and a coming-soon one with two (the newest named) moved, each with its one event; a cross-tenant
-- deal, a lost deal, a deleted deal, an archived listing, a sold listing and a listing already at UNDER_CONTRACT did not; the
-- -1 count, a wrong count and a second run were refused by Step 0; the AFTER readbacks read 2|2|2, 0 and 0; the evidence table
-- had row security on and no anon / authenticated privilege; ROLLBACK restored every row and its updated_at and left no event
-- (an earlier one-UPDATE ROLLBACK, on stand-ins without the status trigger).
-- LIVE, ROLLED BACK (integrator, 2026-12-27, two DO blocks ending in RAISE, nothing kept): (1) Steps 1–3 with a staged
-- cross-tenant deal: count 1, moved 1, event 1, the cross-tenant listing unchanged, every other listing unchanged, the evidence
-- table with row security on and no anon / authenticated SELECT. (2) Steps 1–3 and then the two-UPDATE ROLLBACK below, with a
-- listing staged WITHDRAWN at stage MLS_ACTIVE and another that moved on (CLOSED) after the backfill: moved 2, events 2; the
-- rollback restored the withdrawn one to withdrawn / MLS_ACTIVE with its updated_at and left the closed one, its event and its
-- evidence row alone.
--
-- BEFORE (the owner runs these, read only; STOP and send the output back if a count is not what you expect):
--   1. What would move (type this COUNT into m1600_expected):
--      SELECT count(DISTINCT l.id) AS would_move
--        FROM public.listings l
--        JOIN public.transactions t ON t.listing_id = l.id AND t.brokerage_id = l.brokerage_id
--       WHERE l.deleted_at IS NULL AND t.deleted_at IS NULL
--         AND t.status IN ('under_contract','pending','clear_to_close')
--         AND l.status NOT IN ('pending','sold') AND l.lifecycle_stage IS DISTINCT FROM 'UNDER_CONTRACT';
--      … and the rows, by their status today:
--      SELECT l.brokerage_id, l.id, l.address, l.status, l.lifecycle_stage, array_agg(t.id ORDER BY t.created_at DESC) AS deals
--        FROM public.listings l
--        JOIN public.transactions t ON t.listing_id = l.id AND t.brokerage_id = l.brokerage_id
--       WHERE l.deleted_at IS NULL AND t.deleted_at IS NULL
--         AND t.status IN ('under_contract','pending','clear_to_close')
--         AND l.status NOT IN ('pending','sold') AND l.lifecycle_stage IS DISTINCT FROM 'UNDER_CONTRACT'
--       GROUP BY 1, 2, 3, 4, 5 ORDER BY l.status, l.brokerage_id;
--      A row whose status is not 'active' or 'coming_soon' (withdrawn, expired, off_market, draft, …) moves too — the mover's
--      rule is the same — so read those first: a withdrawn listing with a live deal is a question for its agent.
--   2. Cross-tenant links (NOT moved — listed for the owner):
--      SELECT l.id, l.brokerage_id AS listing_tenant, t.id AS deal, t.brokerage_id AS deal_tenant, t.status
--        FROM public.listings l JOIN public.transactions t ON t.listing_id = l.id
--       WHERE t.brokerage_id IS DISTINCT FROM l.brokerage_id AND t.deleted_at IS NULL
--         AND t.status IN ('under_contract','pending','clear_to_close');
--   3. Listings with more than one deal in escrow (moved once; the newest deal is named in the event):
--      SELECT t.listing_id, count(*) FROM public.transactions t JOIN public.listings l ON l.id = t.listing_id AND l.brokerage_id = t.brokerage_id
--       WHERE t.deleted_at IS NULL AND t.status IN ('under_contract','pending','clear_to_close') GROUP BY 1 HAVING count(*) > 1;
--   4. Listings already at stage UNDER_CONTRACT whose status is not 'pending' (NOT moved — the mover skips a listing at that
--      stage, so this packet does too; the stage and status disagree, which is the stage machine's to answer, not a backfill's):
--      SELECT id, brokerage_id, status FROM public.listings WHERE deleted_at IS NULL AND lifecycle_stage = 'UNDER_CONTRACT' AND status <> 'pending';
--
-- AFTER (the owner runs these):
--   Positive — every moved listing is pending at UNDER_CONTRACT and carries its one event (expect moved = pending_now = events):
--      SELECT count(*) AS moved,
--             count(*) FILTER (WHERE l.status = 'pending' AND l.lifecycle_stage = 'UNDER_CONTRACT') AS pending_now,
--             count(e.id) AS events
--        FROM public.listings_moved_by_m1600 m
--        JOIN public.listings l ON l.id = m.listing_id AND l.brokerage_id = m.brokerage_id
--        LEFT JOIN public.lifecycle_events e ON e.id = m.lifecycle_event_id AND e.event_type = 'lifecycle.UNDER_CONTRACT';
--   Negative — nothing the rule covers is left behind (expect 0): BEFORE query 1 again.
--   Negative — nothing outside the rule moved (expect 0): a moved listing whose deal is in another tenant, or is not in escrow:
--      SELECT count(*) FROM public.listings_moved_by_m1600 m JOIN public.transactions t ON t.id = m.transaction_id
--       WHERE t.brokerage_id IS DISTINCT FROM m.brokerage_id OR t.status NOT IN ('under_contract','pending','clear_to_close');
--
-- ROLLBACK (exact, one transaction; restores only a listing still holding what this packet wrote). TWO UPDATES on purpose:
-- trg_sync_listing_status_to_stage overwrites status whenever the stage changes, so the stage goes back first, then the status.
--   BEGIN;
--   CREATE TEMP TABLE m1600_restore ON COMMIT DROP AS
--     SELECT m.listing_id, m.lifecycle_event_id
--       FROM public.listings l JOIN public.listings_moved_by_m1600 m ON l.id = m.listing_id AND l.brokerage_id = m.brokerage_id
--      WHERE l.status = 'pending' AND l.lifecycle_stage = 'UNDER_CONTRACT'
--        FOR UPDATE OF l;
--   UPDATE public.listings l SET lifecycle_stage = m.old_lifecycle_stage
--     FROM public.listings_moved_by_m1600 m JOIN m1600_restore r ON r.listing_id = m.listing_id
--    WHERE l.id = m.listing_id AND l.brokerage_id = m.brokerage_id;
--   UPDATE public.listings l SET status = m.old_status, updated_at = m.old_updated_at
--     FROM public.listings_moved_by_m1600 m JOIN m1600_restore r ON r.listing_id = m.listing_id
--    WHERE l.id = m.listing_id AND l.brokerage_id = m.brokerage_id;
--   DELETE FROM public.lifecycle_events e USING m1600_restore r WHERE e.id = r.lifecycle_event_id;
--   DELETE FROM public.listings_moved_by_m1600 m USING m1600_restore r WHERE m.listing_id = r.listing_id;
--   COMMIT;
--   Rows left in listings_moved_by_m1600 moved on since and were NOT restored; drop the table only once they are dealt with.
--
-- BLIND SPOTS (published): a listing whose deal is in escrow but whose listing_id was never written (an outside deal, or one
-- made before the bridge wrote listing_id) is not seen — there is no link to follow. A listing at a stage the agent set by hand
-- after the deal (withdrawn with a live deal) is moved by the mover's own rule; BEFORE query 1 names each one first.

BEGIN;
LOCK TABLE public.listings IN SHARE ROW EXCLUSIVE MODE;  -- no live move between the evidence and the UPDATE

-- Step 0 — refuse on drift, on an untyped count, or on a count that no longer matches.
DO $$
DECLARE
  m1600_expected integer := -1;  -- THE OWNER TYPES BEFORE query 1's count here. -1 refuses.
  live_count integer;
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings'
        AND column_name IN ('id', 'brokerage_id', 'status', 'lifecycle_stage', 'updated_at', 'deleted_at')) <> 6 THEN
    RAISE EXCEPTION 'm1600 refused: public.listings does not carry the columns this packet reads.';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transactions'
        AND column_name IN ('id', 'brokerage_id', 'listing_id', 'status', 'offer_id', 'created_at', 'deleted_at')) <> 7 THEN
    RAISE EXCEPTION 'm1600 refused: public.transactions does not carry the columns this packet reads.';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lifecycle_events'
        AND column_name IN ('id', 'brokerage_id', 'entity_type', 'entity_id', 'event_type', 'actor_user_id', 'metadata')) <> 7 THEN
    RAISE EXCEPTION 'm1600 refused: public.lifecycle_events does not carry the columns this packet writes.';
  END IF;
  IF to_regclass('public.listings_moved_by_m1600') IS NOT NULL THEN
    RAISE EXCEPTION 'm1600 refused: public.listings_moved_by_m1600 already exists — this packet has run before.';
  END IF;
  SELECT count(DISTINCT l.id) INTO live_count
    FROM public.listings l
    JOIN public.transactions t ON t.listing_id = l.id AND t.brokerage_id = l.brokerage_id
   WHERE l.deleted_at IS NULL AND t.deleted_at IS NULL
     AND t.status IN ('under_contract', 'pending', 'clear_to_close')
     AND l.status NOT IN ('pending', 'sold') AND l.lifecycle_stage IS DISTINCT FROM 'UNDER_CONTRACT';
  IF m1600_expected < 0 THEN
    RAISE EXCEPTION 'm1600 refused: type BEFORE query 1''s count into m1600_expected first (the live count is %).', live_count;
  END IF;
  IF live_count <> m1600_expected THEN
    RAISE EXCEPTION 'm1600 refused: % listings match the rule now, % were expected — the rows moved since BEFORE was read. Nothing was changed.', live_count, m1600_expected;
  END IF;
  CREATE TEMP TABLE m1600_expected_count ON COMMIT DROP AS SELECT m1600_expected AS n;
END $$;

-- Step 1 — the evidence, taken before anything moves (one row per listing; the newest deal in escrow names the transaction).
CREATE TABLE public.listings_moved_by_m1600 AS
SELECT DISTINCT ON (l.id)
       l.id              AS listing_id,
       l.brokerage_id    AS brokerage_id,
       l.status          AS old_status,
       l.lifecycle_stage AS old_lifecycle_stage,
       l.updated_at      AS old_updated_at,
       t.id              AS transaction_id,
       t.offer_id        AS offer_id,
       gen_random_uuid() AS lifecycle_event_id,
       now()             AS moved_at
  FROM public.listings l
  JOIN public.transactions t ON t.listing_id = l.id AND t.brokerage_id = l.brokerage_id
 WHERE l.deleted_at IS NULL AND t.deleted_at IS NULL
   AND t.status IN ('under_contract', 'pending', 'clear_to_close')
   AND l.status NOT IN ('pending', 'sold') AND l.lifecycle_stage IS DISTINCT FROM 'UNDER_CONTRACT'
 ORDER BY l.id, t.created_at DESC;
ALTER TABLE public.listings_moved_by_m1600 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listings_moved_by_m1600 FROM anon, authenticated;
COMMENT ON TABLE public.listings_moved_by_m1600 IS
  'm1600 rollback evidence — the listings moved under contract by the one-time backfill, with what they held before. Service role only; no code names it.';

-- Step 2 — the move (the mover's UPDATE, re-checking every condition, pinned to id AND brokerage_id).
UPDATE public.listings l
   SET lifecycle_stage = 'UNDER_CONTRACT', status = 'pending', updated_at = now()
  FROM public.listings_moved_by_m1600 m
 WHERE l.id = m.listing_id AND l.brokerage_id = m.brokerage_id
   AND l.deleted_at IS NULL AND l.status NOT IN ('pending', 'sold') AND l.lifecycle_stage IS DISTINCT FROM 'UNDER_CONTRACT';

-- Step 3 — the mover's event, one per listing.
INSERT INTO public.lifecycle_events (id, brokerage_id, entity_type, entity_id, event_type, actor_user_id, metadata)
SELECT m.lifecycle_event_id, m.brokerage_id, 'listing_stage_machine', m.listing_id, 'lifecycle.UNDER_CONTRACT', NULL,
       jsonb_build_object('from_state', m.old_lifecycle_stage, 'to_state', 'UNDER_CONTRACT', 'winning_offer_id', m.offer_id,
                          'transaction_id', m.transaction_id, 'via', 'm1600_backfill', 'from_status', m.old_status)
  FROM public.listings_moved_by_m1600 m;

-- Step 4 — refuse unless exactly the expected rows moved and each has its event.
DO $$
DECLARE
  expected integer := (SELECT n FROM m1600_expected_count);
  evidence integer := (SELECT count(*) FROM public.listings_moved_by_m1600);
  moved integer := (SELECT count(*) FROM public.listings l JOIN public.listings_moved_by_m1600 m
                      ON l.id = m.listing_id AND l.brokerage_id = m.brokerage_id
                     WHERE l.status = 'pending' AND l.lifecycle_stage = 'UNDER_CONTRACT');
  events integer := (SELECT count(*) FROM public.lifecycle_events e JOIN public.listings_moved_by_m1600 m ON e.id = m.lifecycle_event_id);
BEGIN
  IF evidence <> expected OR moved <> expected OR events <> expected THEN
    RAISE EXCEPTION 'm1600 refused: expected %, evidence %, moved %, events % — rolled back, nothing changed.', expected, evidence, moved, events;
  END IF;
END $$;

COMMIT;
