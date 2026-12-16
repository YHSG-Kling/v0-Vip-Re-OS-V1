-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216041812 m1408_legal_acceptance_receipts_are_append_only; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §45). — Wave 159
-- (round Y, lane Y9) — DG-04 (addendum 2026-12-09 §3), gate G159-N18.
--
-- m1408 — A LEGAL ACCEPTANCE RECEIPT IS AN APPEND-ONLY EVENT: NO UNIQUE (email, tos_version), NO UPDATE, NO DELETE, NO TRUNCATE.
--
-- WHO RUNS IT: the owner, as postgres, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator
-- applies it. It approves no legal text and changes no wording: it only stops the database from rewriting or refusing a receipt.
--
-- WHY. DG-04: every acceptance is its own event, revisions are distinguishable, and an earlier acceptance is never overwritten. The
-- table was created by scripts/l23-s01-tos-revenue.sql with an unnamed UNIQUE (email, tos_version), which
--   (a) let the code's old upsert OVERWRITE a person's earlier receipt (time, network address, browser, fingerprint) from the
--       signed-in re-acceptance banner, and
--   (b) refuses a second acceptance of the same version by the same email.
-- The code already stopped upserting (app/actions/public/tos-acceptance.ts appendReceipts, wave 159 round Y): it INSERTS only, and
-- works before AND after this packet. Before it, a repeat is refused 23505, the earlier receipt is kept as it was, and an older
-- bare-version terms row is written under its text key ("<version>#<first twelve characters of the fingerprint>"). After it, every
-- acceptance is simply one more row.
--
-- WHAT THIS CHANGES (one transaction):
--   1. Drops every UNIQUE constraint and every unique index on public.platform_tos_acceptances whose columns are exactly
--      (email, tos_version) — the constraint's name was chosen by Postgres, so it is found from the catalog, never guessed. The
--      primary key on id stays. A check after the drop refuses the whole packet if such an index remains.
--   2. Creates a NON-unique lookup index on (email, tos_version) so the readers (the re-prompt, the acceptance log) stay fast.
--   3. Makes EVERY row final: platform_tos_acceptances_receipt_is_final() raises check_violation on UPDATE, DELETE (each row) and
--      TRUNCATE (the statement). This EXTENDS m1353, whose trigger covered only the document receipts (tos_version containing '@')
--      and left the older terms rows updatable because the code then upserted them. m1353's trigger and function are dropped here if
--      present (one trigger, one rule). If m1353 is run AFTER this packet it re-adds its narrower trigger beside this one; both
--      refuse, so that is harmless — run m1353 for its contract-type CHECK, which this packet does not touch.
--   No table is created, no column is added, no policy changes: row-level security stays ON with no policy (service role only).
--
-- WHAT STAYS TRUE: nothing in app/, lib/ or supabase/functions/ updates or deletes a platform_tos_acceptances row (searched
-- 2026-12-09: the only writer is appendReceipts, an insert). scripts/platform-gaps-simulator.ts no longer writes probe rows into it.
--
-- BEFORE readback (STOP if any differs):
--   SELECT conname, contype, pg_get_constraintdef(oid) FROM pg_constraint
--    WHERE conrelid = 'public.platform_tos_acceptances'::regclass ORDER BY conname;
--     -- expect: the primary key (id); exactly one UNIQUE (email, tos_version); the content_sha256 CHECK (m1066)
--   SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'platform_tos_acceptances' ORDER BY 1;
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.platform_tos_acceptances'::regclass AND NOT tgisinternal ORDER BY 1;
--     -- expect: none, or platform_tos_acceptances_document_receipt_is_final (m1353 applied)
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.platform_tos_acceptances'::regclass;                  -- t
--   SELECT count(*) AS receipts,
--          count(*) FILTER (WHERE tos_version LIKE '%@%') AS document_receipts,
--          count(*) FILTER (WHERE tos_version !~ '@' AND tos_version ~ '#[0-9a-f]{12}$') AS text_keyed_terms_receipts
--     FROM public.platform_tos_acceptances;                                                                       -- record the three
--
-- AFTER readback: the same SELECTs — no UNIQUE on (email, tos_version); platform_tos_acceptances_email_version_idx present and NOT
-- unique; triggers platform_tos_acceptances_receipt_is_final and platform_tos_acceptances_receipt_is_final_truncate; the three counts
-- unchanged. Then, in one transaction that ends in ROLLBACK:
--   BEGIN;
--   -- Positive: a repeat acceptance is its own receipt (2 rows).
--   INSERT INTO public.platform_tos_acceptances (email, tos_version)
--     VALUES ('m1408-probe@example.invalid', 'm1408-probe'), ('m1408-probe@example.invalid', 'm1408-probe');
--   SELECT count(*) FROM public.platform_tos_acceptances WHERE email = 'm1408-probe@example.invalid';             -- 2
--   -- Negative: neither receipt can be changed or removed.
--   SAVEPOINT u; UPDATE public.platform_tos_acceptances SET accepted_at = now() WHERE email = 'm1408-probe@example.invalid';
--     -- ERROR 23514 "A legal acceptance receipt is final ... (UPDATE)"
--   ROLLBACK TO SAVEPOINT u;
--   SAVEPOINT d; DELETE FROM public.platform_tos_acceptances WHERE email = 'm1408-probe@example.invalid';
--     -- ERROR 23514 "... (DELETE)"
--   ROLLBACK TO SAVEPOINT d;
--   ROLLBACK;
--
-- ROLLBACK (owner SQL; restoring the unique index is possible only while no (email, tos_version) pair repeats — check first, and if
-- any pair repeats STOP: restoring it would mean deleting acceptance evidence):
--   SELECT email, tos_version, count(*) FROM public.platform_tos_acceptances GROUP BY 1, 2 HAVING count(*) > 1;  -- must be 0 rows
--   BEGIN;
--   DROP TRIGGER IF EXISTS platform_tos_acceptances_receipt_is_final ON public.platform_tos_acceptances;
--   DROP TRIGGER IF EXISTS platform_tos_acceptances_receipt_is_final_truncate ON public.platform_tos_acceptances;
--   DROP FUNCTION IF EXISTS public.platform_tos_acceptances_receipt_is_final();
--   DROP INDEX IF EXISTS public.platform_tos_acceptances_email_version_idx;
--   ALTER TABLE public.platform_tos_acceptances ADD CONSTRAINT platform_tos_acceptances_email_tos_version_key UNIQUE (email, tos_version);
--   COMMIT;
--   (m1353's document-receipt trigger, if it was applied before this packet, is restored by re-running m1353 lines 64–81.)
--
-- AFTER APPLYING: regenerate scripts/unique-indexes.ts (scripts/generate-unique-indexes.ts) — its platform_tos_acceptances entry
-- loses "email,tos_version". No CHECK changes, so the vocabulary cache is unaffected.
-- Tenant column / row security: no table is created and no policy changes. Owner-privileged: no.

BEGIN;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.conrelid = 'public.platform_tos_acceptances'::regclass
       AND c.contype = 'u'
       AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text)
              FROM unnest(c.conkey) AS k(attnum)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) = ARRAY['email', 'tos_version']
  LOOP
    EXECUTE format('ALTER TABLE public.platform_tos_acceptances DROP CONSTRAINT %I', r.conname);
  END LOOP;

  FOR r IN
    SELECT i.indexrelid
      FROM pg_index i
     WHERE i.indrelid = 'public.platform_tos_acceptances'::regclass
       AND i.indisunique
       AND NOT i.indisprimary
       AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text)
              FROM unnest(i.indkey::int2[]) AS k(attnum)
              JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) = ARRAY['email', 'tos_version']
  LOOP
    EXECUTE format('DROP INDEX %s', r.indexrelid::regclass);
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM pg_index i
     WHERE i.indrelid = 'public.platform_tos_acceptances'::regclass AND i.indisunique AND NOT i.indisprimary
  ) THEN
    RAISE EXCEPTION 'm1408: a unique index other than the primary key remains on platform_tos_acceptances — STOP and read it before going on';
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS platform_tos_acceptances_email_version_idx
  ON public.platform_tos_acceptances (email, tos_version);

CREATE OR REPLACE FUNCTION public.platform_tos_acceptances_receipt_is_final()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A legal acceptance receipt is final: it can be inserted, never changed or removed (%).', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS platform_tos_acceptances_document_receipt_is_final ON public.platform_tos_acceptances;
DROP FUNCTION IF EXISTS public.platform_tos_acceptances_document_receipt_is_final();

DROP TRIGGER IF EXISTS platform_tos_acceptances_receipt_is_final ON public.platform_tos_acceptances;
CREATE TRIGGER platform_tos_acceptances_receipt_is_final
  BEFORE UPDATE OR DELETE ON public.platform_tos_acceptances
  FOR EACH ROW EXECUTE FUNCTION public.platform_tos_acceptances_receipt_is_final();

DROP TRIGGER IF EXISTS platform_tos_acceptances_receipt_is_final_truncate ON public.platform_tos_acceptances;
CREATE TRIGGER platform_tos_acceptances_receipt_is_final_truncate
  BEFORE TRUNCATE ON public.platform_tos_acceptances
  FOR EACH STATEMENT EXECUTE FUNCTION public.platform_tos_acceptances_receipt_is_final();

COMMENT ON TABLE public.platform_tos_acceptances IS
  'Wave 159 round Y (Y9, m1408, DG-04): append-only legal acceptance receipts. One row per document per acceptance (tos_version is the bare terms version, "<version>#<fingerprint prefix>", or "<document key>@<version label>#<fingerprint prefix>"); content_sha256 is the fingerprint of the accepted text. Never updated, deleted or truncated. The acceptance event (tenant, actor, documents, terms presented, click evidence, source) is the superadmin_audit_log row with action platform_tos.accepted.';

COMMIT;
