-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- m1602 (the integrator applies and may renumber).
-- A STOP texted to the platform's own number binds texts and calls only (OI-W160-10); 'explicit_opt_out' binds every
-- channel. lib/platform/suppression-list.ts records 'explicit_opt_out' until this is applied.
-- After applying: regenerate scripts/check-vocabularies.ts.
-- Rollback: restore the previous list; rows with 'sms_stop' must first be rewritten to 'explicit_opt_out'.
ALTER TABLE public.platform_suppression_list DROP CONSTRAINT IF EXISTS platform_suppression_list_reason_check;
ALTER TABLE public.platform_suppression_list ADD CONSTRAINT platform_suppression_list_reason_check
  CHECK (reason IN ('explicit_opt_out','sms_stop','tcpa_violation','federal_dnc','spam_complaint','litigator','manual_admin'));
