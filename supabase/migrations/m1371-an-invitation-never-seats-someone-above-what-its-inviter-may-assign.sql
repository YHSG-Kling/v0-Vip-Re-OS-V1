-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216025803 m1371_an_invitation_never_seats_someone_above_what_its_inviter_may_assign; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §5). — Wave 159
--
-- m1371 — AN INVITATION NEVER SEATS SOMEONE ABOVE WHAT ITS INVITER MAY ASSIGN (lane 159B, from the catalog sweep, P0 role).
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt. No lane and no integrator applies it.
--
-- WHAT IS OPEN TODAY (LIVE READS LR90 2026-12-07T21:44:03Z, LR93 22:20:25Z; catalog and counts only):
--   public.user_invitations has two policies:
--     user_invitations_tenant_read  (SELECT, roles public): brokerage_id = current_user_brokerage_id() OR is_platform_admin()
--     user_invitations_tenant_write (ALL, roles public): USING and WITH CHECK
--       brokerage_id = current_user_brokerage_id() AND current_user_type() IN ('broker','broker_admin','admin','team_lead')
--   There is NO CHECK on user_invitations.user_type, and authenticated and anon hold arwdDxtm on the table. One trigger,
--   trg_touch_user_invitations (BEFORE UPDATE, updated_at only). 0 invitations (LR93).
--   So a TEAM LEAD can POST /rest/v1/user_invitations a row for any e-mail with user_type 'admin' (or 'broker',
--   'superadmin', anything) and invited_by = themselves. The row is then theirs to resend: resendInvitationAction
--   (app/actions/admin/invitations.ts:143) admits a team lead (isAdminOrBroker) and reaches an invitation the seat sent
--   (invited_by = auth user), and lib/kernel/users.ts redispatchInvitation sends the auth invite with the ROW's user_type in
--   its metadata. handle_new_auth_user seeds users.user_type from that metadata (LR79), and redispatchInvitation writes the
--   same type onto the user row. A team lead can mint a tenant admin. The resend door trusts the row; it does not re-check
--   the type against the resender.
--
-- THE APP DOOR THAT ALREADY BOUNDS IT: app/actions/admin/invite-user.ts inviteUser — a team lead may assign only
--   BROKERAGE_ASSIGNABLE_ROLES (agent, tc, team_lead, compliance_officer, vendor; line 62) and no one but platform staff may
--   assign SUPERADMIN_ONLY_ROLES (superadmin; line 69). This packet writes THAT bound into the policy, so the REST door and
--   the app door agree. The tenant-admin arm is the policy's own roster (broker, broker_admin, admin), unchanged; every
--   type in it is in TENANT_ADMIN_USER_TYPES (lib/auth/resolve-user-role.ts). broker_owner is absent from the live policy
--   and is not added here (no code writes this table on a session client; every writer is the service client).
--   Owner question, not changed here: the app lets a team lead invite a compliance_officer, a seat ranked above team_lead
--   (ROLE_AUTHORITY_RANK, lib/auth/role-grants.ts:98). The packet mirrors the app; narrowing it is a ruling for the owner.
--
-- WHAT THE PACKET DOES (policy text only):
--   USING      — a team lead reaches only invitations of a type a team lead may assign; tenant admins reach every one.
--   WITH CHECK — the written row: never 'superadmin'; a team lead's row is of a team-lead type AND names the team lead as
--                invited_by (so a forged inviter cannot place the row in someone else's reach).
--
-- WRITERS IN THE REPOSITORY (comment-stripped search): every write to user_invitations is on the SERVICE client and is not
-- judged by this policy — lib/kernel/users.ts (insert / update of the invitation, redispatch, reopen), lib/kernel/
-- sponsor-conversion.ts:994, app/actions/admin/invitations.ts:188 (revoke), app/actions/superadmin/tenant-users.ts:412,
-- lib/onboarding/state-machine.ts (first-login acceptance). The readers (app/actions/admin/invitations.ts:95,
-- app/actions/onboarding/ensure-agent-brokerage.ts:115, app/actions/superadmin/tenant-users.ts:104) are service-client too, and
-- user_invitations_tenant_read is unchanged. So no working path changes; only a REST write by a seat is narrowed.
--
-- BEFORE (run first; quote; STOP if any differs):
--   SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_invitations' ORDER BY 1;  -- 2 rows (LR93)
--   SELECT count(*) FROM public.user_invitations;                                                                         -- 0
--   SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.user_invitations'::regclass AND contype = 'c'
--      AND pg_get_constraintdef(oid) ILIKE '%user_type%';                                                                 -- 0
-- Rows this packet changes: 0 (it changes one policy; it writes no row).

BEGIN;

ALTER POLICY user_invitations_tenant_write ON public.user_invitations
  USING (
    (brokerage_id = current_user_brokerage_id())
    AND (
      (current_user_type() = ANY (ARRAY['broker'::text, 'broker_admin'::text, 'admin'::text]))
      OR (current_user_type() = 'team_lead'::text
          AND user_type = ANY (ARRAY['agent'::text, 'tc'::text, 'team_lead'::text, 'compliance_officer'::text, 'vendor'::text]))
    )
  )
  WITH CHECK (
    (brokerage_id = current_user_brokerage_id())
    AND (user_type <> 'superadmin'::text)
    AND (
      (current_user_type() = ANY (ARRAY['broker'::text, 'broker_admin'::text, 'admin'::text]))
      OR (current_user_type() = 'team_lead'::text
          AND user_type = ANY (ARRAY['agent'::text, 'tc'::text, 'team_lead'::text, 'compliance_officer'::text, 'vendor'::text])
          AND invited_by = auth.uid())
    )
  );

COMMIT;

-- AFTER (the owner runs these):
--   SELECT qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_invitations'
--      AND policyname = 'user_invitations_tenant_write';                                   -- both name team_lead with the five types; CHECK names superadmin and invited_by
--   POSITIVE, signed in as a test team lead of tenant A (BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims =
--     '{"sub":"<team lead user id>","role":"authenticated"}'; … ROLLBACK):
--     INSERT INTO public.user_invitations (brokerage_id, email, user_type, invited_by)
--       VALUES ('<tenant A>', 'new.agent@example.test', 'agent', '<team lead user id>') RETURNING id;             -- 1 row
--   POSITIVE, as a test admin of tenant A: the same INSERT with user_type 'broker' and invited_by = the admin.          -- 1 row
--   POSITIVE, as service_role: the app's own invite (inviteUser → lib/kernel/users.ts) still writes its row.          -- unchanged
--   NEGATIVE, as the team lead: the same INSERT with user_type 'admin'.                                                -- new row violates row-level security policy (42501)
--   NEGATIVE, as the team lead: user_type 'agent' with invited_by = another user's id.                                  -- 42501
--   NEGATIVE, as the admin: user_type 'superadmin'.                                                                     -- 42501
--   NEGATIVE, as the team lead: UPDATE public.user_invitations SET email = 'x@example.test' WHERE user_type = 'admin' RETURNING id;  -- 0 rows
--
-- ROLLBACK (exact inverse; restores the LR93 text):
--   BEGIN;
--   ALTER POLICY user_invitations_tenant_write ON public.user_invitations
--     USING ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'broker_admin'::text, 'admin'::text, 'team_lead'::text])))
--     WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'broker_admin'::text, 'admin'::text, 'team_lead'::text])));
--   COMMIT;
