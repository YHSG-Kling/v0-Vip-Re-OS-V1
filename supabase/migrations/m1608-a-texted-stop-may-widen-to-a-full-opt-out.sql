-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- Line 1 states this packet's status. (wave 160, lane LV-COMMS r8). Apply AFTER m1602 and m1607.
--
-- m1608 — A TEXTED STOP MAY WIDEN TO A FULL OPT-OUT, NEVER NARROW
--
-- m1347 refuses ANY change to platform_suppression_list.reason, and the phone number is unique, so a later "never contact me"
-- from a listed person could not be recorded. The only change now allowed is to a STRICTLY wider scope, per the one map
-- (lib/platform/suppression-list.ts REASON_CHANNELS): sms_stop or federal_dnc (calls and texts) -> any all-channel reason.
-- An all-channel reason never moves; equal scope never moves. Every other column, DELETE and TRUNCATE are refused exactly as
-- before (the function is m1347's, one condition changed). The lane guard holds the two lists below equal to the map.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_suppression_list_reason_check' AND pg_get_constraintdef(oid) LIKE '%sms_stop%') THEN
    RAISE EXCEPTION 'm1608 needs m1602 first: sms_stop is not an allowed reason';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.platform_suppression_list_never_erased()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'platform_suppression_list: a do-not-contact entry is never erased (m1347, Wave 159)'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.phone_digits IS DISTINCT FROM OLD.phone_digits
     OR (NEW.reason IS DISTINCT FROM OLD.reason
         AND NOT COALESCE(OLD.reason IN ('sms_stop','federal_dnc') AND NEW.reason IN ('spam_complaint','explicit_opt_out','litigator','tcpa_violation','manual_admin'), false))
     OR NEW.source_contact_id IS DISTINCT FROM OLD.source_contact_id
     OR NEW.source_lead_id IS DISTINCT FROM OLD.source_lead_id
     OR NEW.added_by_user_id IS DISTINCT FROM OLD.added_by_user_id
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.origin_brokerage_id IS DISTINCT FROM OLD.origin_brokerage_id
     OR NEW.origin_recorded_at IS DISTINCT FROM OLD.origin_recorded_at
     OR (NEW.source_brokerage_id IS DISTINCT FROM OLD.source_brokerage_id AND NEW.source_brokerage_id IS NOT NULL)
  THEN
    RAISE EXCEPTION 'platform_suppression_list: an opt-out and its provenance are immutable; reason may only widen from a channel-scoped one, and only the m1346 foreign key may clear source_brokerage_id (m1347, m1608)'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
