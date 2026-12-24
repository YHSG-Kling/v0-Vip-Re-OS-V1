"use server"

/**
 * Admin-side invitation visibility + onboarding state transitions.
 *
 * - listPendingInvitationsAction: surfaces invitation lifecycle to the admin
 *   panel (who's been invited, who hasn't accepted, who's expired).
 * - revokeInvitationAction:       lets admin cancel a pending invite.
 * - markBrokerageSetupCompleteAction: explicit transition from
 *   in_progress → completed when the admin finishes the wizard.
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { advanceBrokerageOnboarding } from "@/lib/onboarding/state-machine"
import { revalidatePath } from "next/cache"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { bestEffort } from "@/lib/db/best-effort"
import { redispatchInvitation } from "@/lib/kernel/users"
import type { SeatDecision } from "@/lib/kernel/tier-role-matrix"

async function requireBrokerageAdmin(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  const { data } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (!data?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!isAdminOrBroker({ user_type: data.user_type ?? "" })) return { ok: false, error: "Forbidden" }
  return { ok: true, userId: user.id, brokerageId: data.brokerage_id, userType: data.user_type }
}

/**
 * WAVE 159 (lane 159A4, reach audit — 3 rows): the roster gate is a list of user types, not a reach. A team lead listed every
 * invitation of the tenant (other teams', broker and admin seats', with invitee emails) and resent or revoked them by id. An
 * invitation is in a seat's reach when that seat sent it, or it seats the invitee on a team the seat oversees (its lead; the
 * broker of the team's office); the tenant owner reaches every one. The ONE list scope (lib/auth/agent-work-oversight.ts).
 */
async function invitationReach(svc: ReturnType<typeof createServiceClient>, auth: { userId: string; brokerageId: string; userType: string }) {
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const ls = await resolveAgentWorkListScope(svc, auth)
  if (!ls.ok) return { ok: false as const, error: ls.error }
  const { data: teams, error } = await svc.from("teams").select("id, location_id").eq("brokerage_id", auth.brokerageId)
  if (error) return { ok: false as const, error: "Your brokerage's teams could not be read — invitations are held until they can." }
  const office = new Map(((teams ?? []) as Array<{ id: string; location_id: string | null }>).map((t) => [t.id, t.location_id ?? null]))
  const scope = ls.scope
  const allows = (inv: { invited_by?: string | null; team_id?: string | null }, mode: "read" | "write"): boolean => {
    if (mode === "write" && !scope.canWrite) return false
    if (scope.kind === "tenant") return true
    if (inv.invited_by && inv.invited_by === auth.userId) return true
    return !!inv.team_id && agentWorkInListScope(scope, { teamId: inv.team_id, locationId: office.get(inv.team_id) ?? null })
  }
  return { ok: true as const, allows }
}
async function requireInvitationInReach(svc: ReturnType<typeof createServiceClient>, auth: { userId: string; brokerageId: string; userType: string }, invitationId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const reach = await invitationReach(svc, auth)
  if (!reach.ok) return reach
  const { data: inv, error } = await svc.from("user_invitations").select("invited_by, team_id").eq("id", invitationId).eq("brokerage_id", auth.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The invitation could not be read — nothing was changed" }
  if (!inv) return { ok: false, error: "Invitation not found in your workspace" }
  return reach.allows(inv as { invited_by: string | null; team_id: string | null }, "write") ? { ok: true } : { ok: false, error: "This invitation belongs to a team outside your oversight" }
}

/** The create door's role rule over a stored invitation: its user_type, asked of this caller. A read that is refused refuses. */
async function resendRoleRefusal(svc: ReturnType<typeof createServiceClient>, auth: { userId: string; brokerageId: string; userType: string }, invitationId: string): Promise<string | null> {
  const { data: inv, error } = await svc.from("user_invitations").select("user_type").eq("id", invitationId).eq("brokerage_id", auth.brokerageId).maybeSingle()
  if (error) return "The invitation could not be read — nothing was sent"
  if (!inv) return "Invitation not found in your workspace"
  const { data: me, error: meErr } = await svc.from("users").select("platform_role").eq("id", auth.userId).maybeSingle()
  if (meErr) return "Your seat could not be read — nothing was sent"
  const [{ inviteRoleRefusal }, { isTenantCommerceAdmin }, { isPlatformSuperadminIdentity }] = await Promise.all([
    import("@/lib/kernel/tier-role-matrix"), import("@/lib/auth/resolve-user-role"), import("@/lib/platform/platform-staff-roster"),
  ])
  const refused = inviteRoleRefusal({
    callerType: auth.userType,
    callerIsCommerceAdmin: isTenantCommerceAdmin({ user_type: auth.userType }),
    callerIsPlatformSuperadmin: isPlatformSuperadminIdentity(auth.userType, (me as { platform_role?: string | null } | null)?.platform_role ?? null),
    requestedRole: String((inv as { user_type?: string | null }).user_type ?? ""),
  })
  return refused ? `${refused} — this invitation can be re-sent by a workspace admin who may invite that role.` : null
}

export interface InvitationRow {
  id:               string
  email:            string
  first_name:       string | null
  last_name:        string | null
  user_type:        string
  /** `failed` (wave 141B, m779) = the invite email could not be dispatched in the creating request — Resend re-attempts it. */
  status:           "pending" | "accepted" | "expired" | "revoked" | "failed"
  invited_by_name:  string | null
  invited_at:       string
  accepted_at:      string | null
  expires_at:       string
  days_until_expiry: number | null
}

export async function listPendingInvitationsAction(): Promise<
  | { ok: true; rows: InvitationRow[]; pending_count: number; accepted_count: number }
  | { ok: false; error: string }
> {
  const auth = await requireBrokerageAdmin()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const reach = await invitationReach(svc, auth)
  if (!reach.ok) return reach

  const { data, error } = await svc
    .from("user_invitations")
    .select(`
      id, email, first_name, last_name, user_type, status,
      created_at, accepted_at, expires_at, invited_by, team_id,
      invited_by_user:users!user_invitations_invited_by_fkey ( first_name, last_name )
    `)
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })
    .limit(100)

  if (error) return { ok: false, error: error.message }

  const now = Date.now()
  const rows: InvitationRow[] = (data ?? []).filter((r: any) => reach.allows(r, "read")).map((r: any) => {
    const expiresMs = new Date(r.expires_at).getTime()
    const invitedBy = Array.isArray(r.invited_by_user) ? r.invited_by_user[0] : r.invited_by_user
    return {
      id:               r.id,
      email:            r.email,
      first_name:       r.first_name,
      last_name:        r.last_name,
      user_type:        r.user_type,
      status:           r.status,
      invited_by_name:  invitedBy ? `${invitedBy.first_name ?? ""} ${invitedBy.last_name ?? ""}`.trim() || null : null,
      invited_at:       r.created_at,
      accepted_at:      r.accepted_at,
      expires_at:       r.expires_at,
      days_until_expiry: r.status === "pending"
        ? Math.max(0, Math.ceil((expiresMs - now) / (1000 * 60 * 60 * 24)))
        : null,
    }
  })

  return {
    ok: true,
    rows,
    pending_count:  rows.filter(r => r.status === "pending").length,
    accepted_count: rows.filter(r => r.status === "accepted").length,
  }
}

/**
 * RESEND a pending / expired / revoked / failed invitation — THE ONE resend semantic across tiers
 * (lib/kernel/users.ts redispatchInvitation, shared with the god console's resendTenantInviteAction):
 * the invite email is re-attempted IN THIS REQUEST and its result READ (wave 141B); the 7-day window is
 * re-armed only when the dispatch did not fail. Before, "resend" only re-opened the window and no email
 * ever left. Scoped to the caller's brokerage; accepted invites are immutable.
 */
export async function resendInvitationAction(
  invitationId: string,
): Promise<{ ok: boolean; error?: string; dispatched?: boolean; status?: "pending" | "failed" | null; note?: string; seatDecision?: SeatDecision | null }> {
  const auth = await requireBrokerageAdmin()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const inReach = await requireInvitationInReach(svc, auth, invitationId)
  if (!inReach.ok) return inReach
  // 159B / 159X3: THE SAME ROLE RULE THE CREATE DOOR RUNS (lib/kernel/tier-role-matrix.ts inviteRoleRefusal) — a resend re-seats
  // the invitee, so who may invite that role is asked again, on the invitation's stored type, before anything is dispatched.
  {
    const refused = await resendRoleRefusal(svc, auth, invitationId)
    if (refused) return { ok: false, error: refused }
  }
  // WAVE 159 round QZ (lane QC1 — QZ35): a re-send can ADD a seat, so it is a consequential write with a receipt, and the SAME seat
  // gate the invite door asks runs inside redispatchInvitation before any email leaves. A refusal carries `seatDecision` (the
  // ways forward — buy seats, release one) exactly as inviteUser's does; `status` stays null on it, so the row is not marked failed.
  type ResendResult = { ok: boolean; error?: string; dispatched?: boolean; status?: "pending" | "failed" | null; note?: string; seatDecision?: SeatDecision | null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction<ResendResult>({ brokerageId: auth.brokerageId, action: "tenant.invitation.resend", actor: { type: "user", userId: auth.userId }, subject: { type: "user_invitation", id: invitationId }, riskClass: "OPERATIONAL", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const r = await redispatchInvitation(svc, { invitationId, brokerageId: auth.brokerageId, actorUserId: auth.userId })
  if (!r.ok) return { ok: false, error: r.error, dispatched: r.dispatched, status: r.status, seatDecision: r.seatDecision ?? null }
  // Audit on the tenant activity rail — same shape inviteUser writes
  // (activities has agent_user_id, NOT user_id; entity_type is required).
  await bestEffort(
    svc.from("activities").insert({
      activity_type: "admin.invitation.resent",
      agent_user_id: auth.userId,
      brokerage_id: auth.brokerageId,
      entity_type: "invitation",
      entity_id: invitationId,
      title: `Invitation resent (${r.dispatched ? "email sent" : "window re-opened"})`,
      metadata: { invitation_id: invitationId, dispatched: r.dispatched, resent_by: auth.userId },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
    "the invitation was already re-dispatched above and the error checked; this audit echo must not turn a resend that happened into a failure the admin sees",
  )
  revalidatePath("/dashboard/admin/users/invitations")
  revalidatePath("/settings/users")
  return { ok: true, dispatched: r.dispatched, status: r.status, note: r.note }
  })
  return "ok" in lr ? lr : { ok: false, error: lr.error ?? "This change was not recorded — nothing was sent" }
}

export async function revokeInvitationAction(
  invitationId: string,
): Promise<{ ok: boolean; error?: string; revoked?: boolean; seatReleased?: boolean; note?: string }> {
  const auth = await requireBrokerageAdmin()
  if (!auth.ok) return auth
  const inReach = await requireInvitationInReach(createServiceClient(), auth, invitationId)
  if (!inReach.ok) return inReach
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction<{ ok: boolean; error?: string; revoked?: boolean; seatReleased?: boolean; note?: string }>({ brokerageId: auth.brokerageId, action: "tenant.invitation.revoke", actor: { type: "user", userId: auth.userId }, subject: { type: "user_invitation", id: invitationId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const svc = createServiceClient()
  // WAVE 155 (lane 155S3 — CLAUDE.md §3): COUNT what the update changed. An update that matches nothing resolves exactly like one
  // that worked, so a wrong id, another tenant's invitation or an already-accepted one reported "Invitation revoked." Zero rows
  // now re-reads the invitation IN THIS TENANT: already `revoked` is this caller's desired outcome (ok — a double click, or a
  // second admin got there first); absent is a failure ("not found"); any other status is a failure that names it.
  const { data: revoked, error } = await svc
    .from("user_invitations")
    .update({ status: "revoked" })
    .eq("id", invitationId)
    .eq("brokerage_id", auth.brokerageId)
    .eq("status", "pending")
    .select("id")
  if (error) return { ok: false, error: error.message }
  if ((revoked ?? []).length === 0) {
    const { data: current, error: readErr } = await svc
      .from("user_invitations")
      .select("status")
      .eq("id", invitationId)
      .eq("brokerage_id", auth.brokerageId)
      .maybeSingle()
    if (readErr) return { ok: false, error: `Could not confirm the invitation: ${readErr.message}` }
    if (!current) return { ok: false, error: "Invitation not found in your workspace" }
    const status = (current as { status?: string | null }).status ?? "unknown"
    if (status !== "revoked") return { ok: false, error: `This invitation is no longer pending (status: ${status})` }
  }
  // WAVE 159 round QZ (lane QC1 — QZ35): THE SEAT GOES WITH THE INVITATION. Sending it seated the invitee (inviteTenantMember writes
  // the users row and resolveSeatUsage counts it); revoking it left that seat billed. releaseInvitationSeat frees it — only for an
  // invitee who never joined (lib/kernel/users.ts). Also reached on an already-revoked invitation, so revoking again completes a
  // release an earlier attempt could not finish.
  const { releaseInvitationSeat, invitationSeatReleaseNote } = await import("@/lib/kernel/users")
  const seat = await releaseInvitationSeat(svc, { brokerageId: auth.brokerageId, invitationId, actorUserId: auth.userId })
  if (!seat.ok) return { ok: false, revoked: true, seatReleased: false, error: `The invitation is revoked, but ${seat.error}` } // QZ FP2 (review C P2-2): the revoke LANDED, only the seat release did not — the table marks the row revoked and offers Release seat
  revalidatePath("/dashboard/admin/users/invitations")
  revalidatePath("/settings/users")
  return { ok: true, revoked: true, seatReleased: seat.why === "released", note: invitationSeatReleaseNote(seat) ?? undefined }
  })
  return "ok" in lr ? lr : { ok: false, error: lr.error ?? "This change was not recorded — nothing was saved" }
}

export async function markBrokerageSetupCompleteAction(): Promise<
  { ok: boolean; status?: string; error?: string }
> {
  const auth = await requireBrokerageAdmin()
  if (!auth.ok) return auth
  // Only admin tier should be able to declare "we're done setting up"
  if (!isAdminOrBroker({ user_type: auth.userType })) {
    return { ok: false, error: "Forbidden — only admin or broker can mark setup complete" }
  }
  const r = await advanceBrokerageOnboarding(auth.brokerageId, "completed")
  if (!r.ok) return { ok: false, error: r.error }
  revalidatePath("/dashboard/admin")
  return { ok: true, status: r.status }
}
