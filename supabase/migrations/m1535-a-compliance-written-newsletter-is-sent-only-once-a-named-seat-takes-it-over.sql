-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216042840 m1535_a_compliance_written_newsletter_is_sent_only_once_a_named_seat_takes_it_over; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §52). — Wave 159
-- round QZ, lane QN (gate QZ18 — DIRECTIVE §7: "allow an authorized takeover of a compliance-written edition by an active scoped
-- agent, admin, compliance seat or campaign delegate; preserve the creator and the editor; re-approve the exact revision; never
-- silently rebrand or re-target").
--
-- m1535 — A COMPLIANCE-WRITTEN NEWSLETTER IS SENT ONLY ONCE A NAMED SEAT TAKES IT OVER.
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as postgres, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1535". No lane applies it. Nothing in this file has been run.
-- Independent of every other packet.
--
-- WHY. A brokerage edition the compliance officer WROTE has no audience of its own: a compliance officer reviews newsletters and
-- does not send them in the brokerage's name (lib/kernel/newsletter/assemble.ts resolveEditionAudience). So it was held for good,
-- and the only way out was to re-create it from another account, losing who wrote it and its review. The takeover is now a real
-- action (app/actions/ai-newsletter.ts takeOverNewsletterEdition): an authorized seat (an active agent as their own edition; a
-- broker, the owner, an admin or a team lead as the brokerage edition to their own offices / teams; a campaign delegate for the
-- brokerage) takes it over EXPLICITLY. The creator stays newsletter_campaigns.created_by. The TAKER is recorded as the edition's
-- owner and editor, with a record naming the basis, the authority's words, the audience and brand before → after and the
-- revision taken over; approval goes back to review and binds that exact revision (a later edit holds the issue at send).
-- newsletter_campaigns has no column for any of this, so the action has nowhere to write it.
--
-- WHAT IT ADDS (one transaction):
--   · newsletter_campaigns.edition_owner_user_id uuid NULL → public.users(id) ON DELETE SET NULL (a deleted taker un-owns the
--     edition, which is then held again — it is never sent under a seat that no longer exists);
--   · newsletter_campaigns.edition_takeover jsonb NULL — the record (format newsletter_edition_takeover_v1);
--   · a partial index on edition_owner_user_id (only taken-over rows);
--   · a trigger: a browser session (current_user authenticated or anon) may not write either column. Only the server action,
--     on the service role after its authority check and with an action-ledger receipt, writes them — a takeover is never
--     forged by a direct table update. The table's existing row-level security is unchanged and covers both columns for reads.
--
-- BEFORE (the owner runs these; STOP if any differs):
--   SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'newsletter_campaigns'
--    AND column_name IN ('edition_owner_user_id', 'edition_takeover');                                    -- 0 rows
--   SELECT count(*) FROM public.newsletter_campaigns;                                                     -- record it
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.newsletter_campaigns'::regclass;              -- true
--   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'newsletter_edition_takeover_is_server_written';          -- 0
--
-- AFTER (the owner runs these):
--   The first query again — 2 rows: edition_owner_user_id uuid YES, edition_takeover jsonb YES.
--   SELECT count(*) FROM public.newsletter_campaigns;                                                     -- unchanged
--   SELECT count(*) FROM public.newsletter_campaigns WHERE edition_owner_user_id IS NOT NULL
--    OR edition_takeover IS NOT NULL;                                                                     -- 0 (nothing taken over yet)
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.newsletter_campaigns'::regclass;              -- still true
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.newsletter_campaigns'::regclass
--    AND tgname = 'newsletter_edition_takeover_is_server_written';                                        -- 1 row
--   NEGATIVE (in a transaction that ends in ROLLBACK, signed in as a tenant seat):
--     BEGIN; SET LOCAL ROLE authenticated;
--     UPDATE public.newsletter_campaigns SET edition_takeover = '{}'::jsonb
--      WHERE id = (SELECT id FROM public.newsletter_campaigns LIMIT 1);                                   -- 42501 (or 0 rows)
--     ROLLBACK;
--   POSITIVE (as postgres, in a transaction that ends in ROLLBACK):
--     BEGIN; UPDATE public.newsletter_campaigns SET edition_takeover = '{}'::jsonb
--      WHERE id = (SELECT id FROM public.newsletter_campaigns LIMIT 1) RETURNING id;                      -- 1 row (or 0 if empty)
--     ROLLBACK;
--   Then the integrator regenerates the schema caches (scripts/generate-schema-snapshot.ts, the foreign-key map, live tables)
--   so newsletter_campaigns lists the two columns, and removes the `Code waiting on this packet` rows.
--
-- ROLLBACK (exact; only while nothing has been taken over — export any row with edition_takeover first, it is the record of
-- who took an edition over):
--   BEGIN;
--   DROP TRIGGER IF EXISTS newsletter_edition_takeover_is_server_written ON public.newsletter_campaigns;
--   DROP FUNCTION IF EXISTS public.newsletter_edition_takeover_is_server_written();
--   DROP INDEX IF EXISTS public.newsletter_campaigns_edition_owner_idx;
--   ALTER TABLE public.newsletter_campaigns DROP COLUMN IF EXISTS edition_takeover;
--   ALTER TABLE public.newsletter_campaigns DROP COLUMN IF EXISTS edition_owner_user_id;
--   COMMIT;
--   (the code keeps working: the takeover action refuses in words naming this packet, and a compliance-written edition is held.)

BEGIN;

ALTER TABLE public.newsletter_campaigns ADD COLUMN IF NOT EXISTS edition_owner_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.newsletter_campaigns ADD COLUMN IF NOT EXISTS edition_takeover jsonb;

CREATE INDEX IF NOT EXISTS newsletter_campaigns_edition_owner_idx
  ON public.newsletter_campaigns (edition_owner_user_id) WHERE edition_owner_user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.newsletter_edition_takeover_is_server_written()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' AND (NEW.edition_owner_user_id IS NOT NULL OR NEW.edition_takeover IS NOT NULL) THEN
      RAISE EXCEPTION 'a newsletter edition is taken over only through the takeover action' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.edition_owner_user_id IS DISTINCT FROM OLD.edition_owner_user_id
                             OR NEW.edition_takeover IS DISTINCT FROM OLD.edition_takeover) THEN
      RAISE EXCEPTION 'a newsletter edition is taken over only through the takeover action' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS newsletter_edition_takeover_is_server_written ON public.newsletter_campaigns;
CREATE TRIGGER newsletter_edition_takeover_is_server_written
  BEFORE INSERT OR UPDATE ON public.newsletter_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.newsletter_edition_takeover_is_server_written();

COMMIT;
