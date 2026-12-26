-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- (round QZ, Dec 26, lane YG — owner register OI-P6-3) — the header above is the exact first line scripts/packet-register.ts
-- HEADER admits; the round and lane ride here.
--
-- m1599 — A VENDOR STATES ITS OWN AVAILABILITY (weekdays, hours, blackout dates)
--
-- WHO RUNS IT: the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as
-- postgres. ONE TRANSACTION. APPLY ORDER: any time — no code reads or writes the column yet.
--
-- WHY. The owner ruled a vendor may set its own availability from its portal. No column holds it: public.vendors has none,
-- and vendor_bookings.preferred_time_window / vendor_booking_quotes.available_on describe one booking, not the vendor. So
-- this packet adds the storage and NOTHING ELSE; the portal form and the staff display are built after it is applied and the
-- schema cache regenerated.
--
-- THE CHANGE. public.vendors.availability jsonb, NULL = the vendor has said nothing (never "always available"). Shape:
--   { "weekdays": [1,2,3,4,5], "start": "09:00", "end": "17:00", "blackout_dates": ["2027-01-01"] }
--   weekdays ISO 1 (Monday) … 7 (Sunday); start < end, 24-hour HH:MM; blackout dates yyyy-mm-dd.
-- It is a statement about NEW requests only: no trigger, and no booking is moved or cancelled by it.
-- WHO WRITES IT (the code that follows): a server action behind requireVendorActor, on the vendor's own row in its own tenant.
-- NOT CLOSED HERE: public.vendors' existing policies (m355) still decide which signed-in seats may write the row through the API.
--
-- NOT PROVEN ON THE LIVE DATABASE: lane YG did not query it. Proven only on a throwaway local PostgreSQL 16 with a
-- two-column stand-in for vendors: a good value accepted; weekday 8, end before start, a non-date blackout and a missing key
-- refused; a second run refused by Step 0.
--
-- ROLLBACK (exact, one transaction):
--   BEGIN;
--   ALTER TABLE public.vendors DROP CONSTRAINT vendors_availability_shape;
--   ALTER TABLE public.vendors DROP COLUMN availability;
--   DROP FUNCTION public.vendor_availability_ok(jsonb);
--   COMMIT;

BEGIN;

-- Step 0 — refuse on drift.
DO $$
BEGIN
  IF to_regclass('public.vendors') IS NULL THEN
    RAISE EXCEPTION 'm1599 refused: public.vendors is missing';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'vendors' AND column_name = 'availability') THEN
    RAISE EXCEPTION 'm1599 refused: public.vendors.availability already exists';
  END IF;
END $$;

CREATE FUNCTION public.vendor_availability_ok(a jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_catalog
AS $$
  SELECT CASE
    WHEN a IS NULL THEN true
    WHEN jsonb_typeof(a) <> 'object' THEN false
    WHEN (a - 'weekdays' - 'start' - 'end' - 'blackout_dates') <> '{}'::jsonb THEN false
    WHEN coalesce(jsonb_typeof(a -> 'weekdays'), '') <> 'array' THEN false
    WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(a -> 'weekdays') d WHERE d::text !~ '^[1-7]$') THEN false
    WHEN coalesce(a ->> 'start', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN false
    WHEN coalesce(a ->> 'end', '')   !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN false
    WHEN (a ->> 'start') >= (a ->> 'end') THEN false
    WHEN coalesce(jsonb_typeof(a -> 'blackout_dates'), '') <> 'array' THEN false
    ELSE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(a -> 'blackout_dates') d
                      WHERE jsonb_typeof(d) <> 'string' OR (d #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$')
  END
$$;

ALTER TABLE public.vendors ADD COLUMN availability jsonb;
ALTER TABLE public.vendors ADD CONSTRAINT vendors_availability_shape CHECK (public.vendor_availability_ok(availability));

COMMENT ON COLUMN public.vendors.availability IS
  'm1599 — the vendor''s own weekdays / hours / blackout dates. NULL = not stated. Never moves or cancels a booking.';

COMMIT;
