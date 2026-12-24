"use server"

import { createClient } from "@/lib/supabase/server"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { createServiceClient } from "@/lib/supabase/service"
import { assignUserRoleAndEntitlements, assignUserToBrokerage } from "@/lib/kernel/users"
import type { UserDomainRole } from "@/lib/kernel/users"
import { tierAllowsRole, roleRefusalReason, seatableUserTypes } from "@/lib/kernel/tier-role-matrix"
import { CHECK_VOCABULARIES } from "@/scripts/check-vocabularies"
import { seatGate } from "@/lib/kernel/seat-usage"
import { revalidatePath } from "next/cache"

export interface UpdateUserParams {
  userId: string
  updates: {
    first_name?: string
    last_name?: string
    /** Contact phone (users.phone) — was previously not editable from the admin UI */
    phone?: string
    /** Canonical role field — will sync to both user_type and user_role_assignments */
    user_type?: string
    /** Legacy alias — treated as user_type if user_type is not provided */
    role?: string
    status?: string
    brokerage_id?: string | null
    team_id?: string | null
  }
}

export interface UpdateUserResult {
  success: boolean
  error?: string
}

// TOMBSTONE (wave 159 round QZ, integration, test:finance-authority): a module-local SUPERADMIN_ONLY_ROLES set stood here —
// a role array kept beside the shared finance predicate, and a second copy of the rule lib/kernel/tier-role-matrix.ts:1024
// already keeps for the invite doors. Its survivor on this surface is roleRefusalReason (lib/kernel/tier-role-matrix.ts:1032),
// which refuses a platform staff identity ('superadmin', 'support') and every other value that is no workspace seat on any
// plan, with the sentence the invite path uses. Tenant admins/brokers may still promote users to admin/broker WITHIN their
// own brokerage (the scope guard below rejects any cross-brokerage target).

/**
 * THE ONE RANK RULE FOR CHANGING ANOTHER MEMBER — written by fix lane FP1 inside revokeMemberAccess (wave 159 round QZ, independent
 * review A, P2-7) and moved here, unchanged, by fix lane FP3 (FP1 note 5) so updateUser asks the SAME question: updateUser could
 * set the broker_owner's `status` to suspended, or change their role, from a peer admin seat — the very act revokeMemberAccess
 * refuses. Nobody changes the tenant's owner (the owner of record, lib/kernel/resolve-user-office.ts ownerOfRecordFrom, or a
 * team-scale tenant's principal, resolveTenantPrincipalTeamLead), nor a seat ranked AT OR ABOVE their own by the one authority
 * ordering (lib/auth/role-grants.ts authorityRankOf — the user type and every grant pinned to this tenant; the owner of record and
 * a tenant principal rank as the broker_owner). Every fact is read; a read that fails refuses (fail closed). Returns null when the
 * change may go ahead, otherwise the door's own sentence. NOT exported ("use server": every export is a public endpoint).
 */
async function memberRankRefusal(
  service: ReturnType<typeof createServiceClient>,
  at: { brokerageId: string; callerUserId: string; callerRole: string; callerIsPrincipal: boolean; targetUserId: string; targetUserType: string | null | undefined },
  words: { owner: string; atOrAbove: string; unreadable: string },
): Promise<string | null> {
  const [{ authorityRankOf, readRoleGrants }, { ownerOfRecordFrom }, { resolveTenantPrincipalTeamLead }] = await Promise.all([
    import("@/lib/auth/role-grants"), import("@/lib/kernel/resolve-user-office"), import("@/lib/auth/resolve-user-role"),
  ])
  const [{ data: brk, error: brkErr }, callerGrants, targetGrants, targetPrincipal] = await Promise.all([
    service.from("brokerages").select("billing_metadata").eq("id", at.brokerageId).maybeSingle(),
    readRoleGrants(service, at.callerUserId), readRoleGrants(service, at.targetUserId), resolveTenantPrincipalTeamLead(service, at.targetUserId, at.brokerageId),
  ])
  if (brkErr || !brk || !callerGrants.ok || !targetGrants.ok || !targetPrincipal.ok) return words.unreadable
  const ownerOfRecord = ownerOfRecordFrom((brk as { billing_metadata?: unknown }).billing_metadata)
  if (ownerOfRecord === at.targetUserId || targetPrincipal.isPrincipal) return words.owner
  const rankOf = (userType: string | null | undefined, grants: Array<{ role: string | null; brokerage_id: string | null }>, owner: boolean) =>
    Math.min(authorityRankOf(userType), ...grants.filter((g) => g.brokerage_id === at.brokerageId).map((g) => authorityRankOf(g.role)), owner ? authorityRankOf("broker_owner") : Number.POSITIVE_INFINITY)
  const callerRank = rankOf(at.callerRole, callerGrants.grants, ownerOfRecord === at.callerUserId || at.callerIsPrincipal)
  const targetRank = rankOf(at.targetUserType, targetGrants.grants, false)
  if (targetRank <= callerRank) return words.atOrAbove
  return null
}

export async function updateUser({ userId, updates }: UpdateUserParams): Promise<UpdateUserResult> {
  // ── 1. Auth gate ──────────────────────────────────────────────────────────
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthenticated" }

  // ── 2. Caller role — use user_type, not legacy role ───────────────────────
  const { data: caller, error: callerErr } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (callerErr) return { success: false, error: `Your account could not be read (${callerErr.message}) — nothing was changed.` }

  const callerRole = caller?.user_type ?? "agent"
  // WHO MAY CHANGE A MEMBER (wave 159 round QZ, integration, test:finance-authority): the ONE brokerage roster this module's
  // other door (revokeMemberAccess below) already asks — lib/auth/resolve-user-role.ts resolveBrokerageFinanceAdmin: broker,
  // broker_admin, broker_owner, admin, a pinned grant of one, or a team-scale tenant's principal; never a team lead of a
  // brokerage, never the compliance officer. A role or status change can take or release a billed seat. The inline
  // ["admin","broker","broker_owner"] that stood here was a second answer to the same question and refused broker_admin.
  // Fails closed on a refused read; an unanchored caller gets no reach ('superadmin' is not a stored user_type — platform
  // staff live in platform_role).
  if (!caller?.brokerage_id) return { success: false, error: "Forbidden: no brokerage scope" }
  const { resolveBrokerageFinanceAdmin } = await import("@/lib/auth/resolve-user-role")
  const callerSeat = await resolveBrokerageFinanceAdmin(createServiceClient(), user.id, { user_type: callerRole, brokerage_id: caller.brokerage_id })
  if (!callerSeat.ok) return { success: false, error: `Your access could not be checked (${callerSeat.error}) — nothing was changed.` }
  if (!callerSeat.isFinanceAdmin) {
    return { success: false, error: "Forbidden: admin or broker only" }
  }

  // ── 3. Scope guard ────────────────────────────────────────────────────────
  // Every caller past the gate above is anchored to a brokerage (the dead "non-superadmin" branches that stood here admitted
  // no one else — no stored user_type is 'superadmin'), so the target must be in that same brokerage.
  {
    const { data: target, error: targetErr } = await supabase
      .from("users")
      .select("brokerage_id")
      .eq("id", userId)
      .maybeSingle()
    if (targetErr) return { success: false, error: `That member could not be read (${targetErr.message}) — nothing was changed.` }

    if (target?.brokerage_id !== caller.brokerage_id) {
      return { success: false, error: "Forbidden: user belongs to a different brokerage" }
    }
    if (updates.brokerage_id && updates.brokerage_id !== caller.brokerage_id) {
      return { success: false, error: "Forbidden: cannot reassign user to another brokerage" }
    }
  }

  // ── 4. Role escalation guard ──────────────────────────────────────────────
  // A value that is no workspace seat on ANY plan (a platform staff identity first among them) is refused before anything is
  // read for the tier — the shared sentence, lib/kernel/tier-role-matrix.ts roleRefusalReason.
  const newRole = updates.user_type ?? updates.role
  const notASeat = newRole ? roleRefusalReason(newRole) : null
  if (notASeat) {
    return { success: false, error: `Forbidden: ${notASeat}` }
  }

  const service = createServiceClient()

  // ── 5. Snapshot current state for audit ──────────────────────────────────
  // The error is read (fix lane FP3): the rank rule below and the seat gate both judge from this row, so a refused read refuses.
  const { data: before, error: beforeErr } = await service
    .from("users")
    .select("first_name, last_name, phone, user_type, role, status, brokerage_id")
    .eq("id", userId)
    .maybeSingle()
  if (beforeErr) return { success: false, error: `That member could not be read (${beforeErr.message}) — nothing was changed.` }

  // ── 5a. RANK — the same rule revokeMemberAccess applies (fix lane FP3, FP1 note 5) ──
  // Editing ANOTHER member is refused when they own the tenant or hold a seat at or above the caller's. One's own name and phone
  // stay editable (a self-edit is not a change to someone else's seat).
  if (userId !== user.id) {
    const refused = await memberRankRefusal(service, {
      brokerageId: caller.brokerage_id, callerUserId: user.id, callerRole, callerIsPrincipal: callerSeat.via === "tenant_principal",
      targetUserId: userId, targetUserType: (before as { user_type?: string | null } | null)?.user_type,
    }, {
      owner: "That member owns this brokerage — their account is not changed here. Nothing was changed.",
      atOrAbove: "That member's seat is at or above yours — only someone senior to them can change it. Nothing was changed.",
      unreadable: "That member's seat could not be compared with yours — nothing was changed.",
    })
    if (refused) return { success: false, error: refused }
  }

  // ── 5b. Tier-aware role matrix for role changes (composes with guard 4) ──
  // A role CHANGE is a seat change: the target tenant's plan tier bounds which
  // roles may exist there (solo = partners only, team adds team seats,
  // brokerage/multi_location add governance roles). Applies to every caller on
  // this tenant surface — superadmin included; the only sanctioned bypass is
  // the platform-side createTenantUserAction. Unanchored (no-brokerage) targets
  // are platform-level users and carry no tenant tier to enforce.
  if (newRole) {
    const roleTargetBrokerageId =
      updates.brokerage_id ?? before?.brokerage_id ?? caller?.brokerage_id ?? null
    if (roleTargetBrokerageId) {
      const { data: tenant, error: tierErr } = await service
        .from("brokerages")
        .select("plan_tier")
        .eq("id", roleTargetBrokerageId)
        .maybeSingle()
      if (tierErr) return { success: false, error: tierErr.message }

      const tenantTier = tenant?.plan_tier ?? null
      if (!tierAllowsRole(tenantTier, newRole as UserDomainRole)) {
        // No longer a PLAN refusal — every tier seats every staff user type and
        // the tier decides only how many. What is left are the values that are
        // not workspace seats on any plan. See roleRefusalReason.
        return { success: false, error: roleRefusalReason(newRole) ?? `'${newRole}' cannot be assigned.` }
      }

      // users_user_type_check is VALIDATED — an UPDATE naming a value outside it
      // is refused entirely (CLAUDE.md §3), and supabase-js RESOLVES that refusal.
      // Refuse it here, with a sentence, rather than reporting success over a
      // write that changed nothing.
      if (!seatableUserTypes(tenantTier, CHECK_VOCABULARIES.users?.user_type).includes(newRole as UserDomainRole)) {
        return {
          success: false,
          error: `'${newRole}' is not a user type this database can store yet. Nothing was changed.`,
        }
      }
    }
  }

  // ── 5c. SEATS — the role matrix above bounded WHICH roles, never HOW MANY ──
  //
  // This surface had the tier check and no seat check, so the cap had a door in
  // it: promoting a contact, a vendor or a lender to `agent` seats a new working
  // user, and nothing counted. So did REACTIVATING a suspended seat holder —
  // resolveSeatUsage excludes suspended users, so suspend/reactivate is
  // free/charge, and only one half was gated.
  //
  // Same gate as the invite, the god console and the recruiting provisioner
  // (lib/kernel/seat-usage.ts): catalogue limit, one seat count, FAIL CLOSED,
  // and a refusal that names the upgrade tier. `subjectUserId` keeps an edit to
  // someone ALREADY seated free — this is a cap on people, not on edits.
  {
    const seatTargetBrokerageId =
      updates.brokerage_id ?? before?.brokerage_id ?? caller?.brokerage_id ?? null
    const roleAfter = (newRole ?? before?.user_type ?? "") as string
    // An INACTIVE member holds no seat either (wave 159 QZ, lane QC1 — lib/kernel/seat-usage.ts holdsWorkingSeatStatus), so
    // bringing one back is the same seat add as un-suspending.
    const reactivating = updates.status === "active" && (before?.status === "suspended" || before?.status === "inactive")
    const changingIntoSeat = !!newRole && newRole !== before?.user_type
    if (seatTargetBrokerageId && (reactivating || changingIntoSeat)) {
      const verdict = await seatGate(service, seatTargetBrokerageId, roleAfter, {
        // A reactivation must NOT be excused by the subject already holding a
        // seat — a suspended user is not in that set, and passing their id is
        // what proves it. It is the same id either way; the set decides.
        subjectUserId: userId,
      })
      if (!verdict.allowed) return { success: false, error: verdict.message ?? "Seat limit reached." }
    }
  }

  // ── 5d. TEAM — THE ONE TEAM MOVE (wave 159 round QZ, lane QM2 — QZ11) ──────
  // Before any write, so a refused move leaves the whole edit unsaved. The team is checked against the CALLER's tenant (a
  // team id from another workspace is refused — the raw write that stood below accepted it), the old team's membership and
  // roster row end, and two editors moving one person at once cannot both win (lib/kernel/tenant-creation.ts moveSeatToTeam).
  // THE MOVE STAYS FIRST, AND A LATER FAILURE SAYS SO (fix lane FP3 — A-P2-13): a write below that fails after a move was made
  // reports "The team move was made; the other changes were not saved" — never a bare error that reads as "nothing changed".
  let teamMoveMade = false
  if (updates.team_id !== undefined) {
    if (!caller?.brokerage_id) return { success: false, error: "Forbidden: no brokerage scope" }
    const { moveSeatToTeam } = await import("@/lib/kernel/tenant-creation")
    const moved = await moveSeatToTeam(service, { brokerageId: caller.brokerage_id, userId, toTeamId: updates.team_id || null, actorUserId: user.id, via: "admin_update_user" })
    if (!moved.ok) return { success: false, error: moved.error }
    teamMoveMade = !moved.replay
    // The team board and every dashboard view that reads the person's team re-render from the new facts (a replay changed nothing).
    if (!moved.replay) { revalidatePath("/dashboard/team"); revalidatePath("/dashboard", "layout") }
  }
  const afterMove = (why: string) => teamMoveMade ? `The team move was made; the other changes were not saved (${why}).` : why

  // ── 6. Build users table patch ────────────────────────────────────────────
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (updates.first_name !== undefined) patch.first_name = updates.first_name
  if (updates.last_name  !== undefined) patch.last_name  = updates.last_name
  if (updates.phone      !== undefined) patch.phone      = updates.phone?.trim() || null
  if (updates.status     !== undefined) patch.status     = updates.status

  // Sync both user_type and legacy role column when role changes
  if (newRole) {
    patch.user_type = newRole
    patch.role      = newRole
  }

  // Handle brokerage change directly on users table here
  // (RBAC sync is handled by kernel below)
  if (updates.brokerage_id !== undefined) {
    patch.brokerage_id = updates.brokerage_id
  }
  // TOMBSTONE (wave 159 round QZ, lane QM2): `patch.team_id = updates.team_id` stood here — an unvalidated team id written on its
  // own. users.team_id is written by moveSeatToTeam above (step 5d), with the rest of the move.

  // COUNTED (CLAUDE.md §3 — an UPDATE matching nothing resolves too), and tenant-pinned to the caller's brokerage.
  const { data: updatedRows, error: updateError } = await service
    .from("users")
    .update(patch)
    .eq("id", userId)
    .eq("brokerage_id", caller.brokerage_id)
    .select("id")

  if (updateError) return { success: false, error: afterMove(updateError.message) }
  if (!Array.isArray(updatedRows) || updatedRows.length !== 1) return { success: false, error: afterMove("the member's record matched no row") }

  // ── 7. Sync user_role_assignments when role or brokerage changes ──────────
  // Delegate to kernel commands that handle full RBAC sync
  const targetBrokerageId = updates.brokerage_id ?? before?.brokerage_id ?? caller?.brokerage_id ?? null

  if (newRole && targetBrokerageId) {
    await assignUserRoleAndEntitlements({
      userId,
      newRole:      newRole as UserDomainRole,
      brokerageId:  targetBrokerageId,
      teamId:       updates.team_id ?? null,
      callerUserId: user.id,
    })
  } else if (updates.brokerage_id && updates.brokerage_id !== before?.brokerage_id) {
    // Brokerage reassignment without role change
    await assignUserToBrokerage({
      userId,
      brokerageId:  updates.brokerage_id,
      callerUserId: user.id,
    })
  }

  // ── 8. Audit log ──────────────────────────────────────────────────────────
  try {
    // The catch below can never see a REJECTED row — supabase-js resolves those
    // as { error } — so who-changed-what could stop being recorded in silence.
    // The user update is already committed; reading this only reports the loss.
    const { error: auditError } = await service
      .from("activities")
      .insert({
        activity_type: "admin.user.updated",
        agent_id:      await resolveAgentId(supabase as any, user.id),
        brokerage_id:  caller?.brokerage_id ?? null,
        title:         `User updated: ${userId}`,
        description:   JSON.stringify({ before, after: patch, updated_by: user.id }),
        created_at:    new Date().toISOString(),
        updated_at:    new Date().toISOString(),
      })
    if (auditError) console.error("[updateUser] audit activity REJECTED:", auditError.message)
  } catch (err: unknown) {
    console.error("[v0] Audit log error:", err)
  }

  return { success: true }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// REMOVE A MEMBER'S ACCESS (wave 159 round QZ, lane QC1 — the "revoke" step of add → invite → accept → assign → buy seat →
// revoke). Deactivating used to be a status flip only: the person's office / team placements stayed active (every scoped reader —
// lib/kernel/resolve-user-office.ts, the responsibility board — still counted them), a pending invitation stayed open (a later
// sign-in would accept it), and nothing recorded why. ONE door now does all three, gate first:
//   · the caller is the tenant's admin / broker / broker owner (the same gate as updateUser above), the target is in the SAME
//     tenant (session tenant, never a body field), and nobody removes their own access;
//   · users.status → suspended (frees the revenue seat — the ONE count excludes suspended), COUNTED;
//   · every active scope membership revoked (lib/kernel/tenant-creation.ts revokeScopeMemberships — stamped, never deleted;
//     the responsibilities they carry end with them);
//   · any PENDING invitation for the person's email in this tenant revoked, COUNTED;
//   · ledgered (withActionLedger — the reason is recorded). Their book (contacts, deals) is reassigned by the agent-deactivation
//     desk (lib/agents/agent-deactivation.ts) — never moved here.
// Restoring access is updateUser({ status: "active" }) — which runs the seat gate (a restore is a seat add).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export async function revokeMemberAccess(params: { userId: string; reason?: string | null }): Promise<{ success: boolean; error?: string; membershipsRevoked?: number; invitationsRevoked?: number }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthenticated" }
  const service = createServiceClient()
  const { data: caller, error: callerErr } = await service.from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  if (callerErr) return { success: false, error: `Your account could not be read (${callerErr.message}) — nothing was changed.` }
  const callerRole = (caller as { user_type?: string | null } | null)?.user_type ?? ""
  const brokerageId = (caller as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!brokerageId) return { success: false, error: "Forbidden: no brokerage scope" }
  // WAVE 159 QZ (integration, test:seat-gate-census): removing a member releases a billed seat, so the door asks the ONE brokerage
  // money roster (lib/auth/resolve-user-role.ts resolveBrokerageFinanceAdmin — broker, broker_admin, broker_owner, admin, a pinned
  // grant of one, or a team-scale tenant's principal; never a team lead of a brokerage, never the compliance officer) instead of
  // the inline ["admin","broker","broker_owner"] it shipped with, which also refused broker_admin. Fails closed on a refused read.
  const { resolveBrokerageFinanceAdmin } = await import("@/lib/auth/resolve-user-role")
  const seat = await resolveBrokerageFinanceAdmin(service, user.id, { user_type: callerRole, brokerage_id: brokerageId })
  if (!seat.ok) return { success: false, error: `Your access could not be checked (${seat.error}) — nothing was changed.` }
  if (!seat.isFinanceAdmin) return { success: false, error: "Forbidden: removing a member's access is for the broker or an administrator" }
  const userId = String(params?.userId ?? "").trim()
  if (!userId) return { success: false, error: "Choose a member." }
  if (userId === user.id) return { success: false, error: "You cannot remove your own access." }
  const { data: target, error: tErr } = await service.from("users").select("id, email, status, brokerage_id, user_type").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (tErr) return { success: false, error: `That member could not be read (${tErr.message}) — nothing was changed.` }
  if (!target) return { success: false, error: "Forbidden: user belongs to a different brokerage" }
  // RANK (wave 159 round QZ, fix lane FP1 — independent review A, P2-7). The money roster above admits broker, broker_admin,
  // broker_owner and admin alike, so a broker_admin could suspend the broker_owner — and rejectIfSuspended then locked the owner
  // out of their own tenant. Nobody removes the access of the tenant's owner (the owner of record, lib/kernel/resolve-user-office.ts
  // ownerOfRecordFrom, or a team-scale tenant's principal, resolveTenantPrincipalTeamLead), nor of a seat ranked AT OR ABOVE their
  // own by the one authority ordering (lib/auth/role-grants.ts authorityRankOf — the user type and every grant pinned to this
  // tenant; the owner of record and a tenant principal rank as the broker_owner). Peers therefore do not remove each other — the
  // owner does. Every fact is read; a read that fails refuses (fail closed). The rule itself is memberRankRefusal above — the ONE
  // copy, which updateUser now asks too (fix lane FP3); the sentences below are this door's, unchanged.
  const rankRefused = await memberRankRefusal(service, {
    brokerageId, callerUserId: user.id, callerRole, callerIsPrincipal: seat.via === "tenant_principal",
    targetUserId: userId, targetUserType: (target as { user_type?: string | null }).user_type,
  }, {
    owner: "That member owns this brokerage — their access is not removed here.",
    atOrAbove: "That member's seat is at or above yours — only someone senior to them can remove their access.",
    unreadable: "That member's seat could not be compared with yours — nothing was changed.",
  })
  if (rankRefused) return { success: false, error: rankRefused }
  const email = String((target as { email?: string | null }).email ?? "").trim().toLowerCase()
  const reason = String(params?.reason ?? "").trim().slice(0, 280) || null

  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const r = await withActionLedger<{ success: boolean; error?: string; membershipsRevoked?: number; invitationsRevoked?: number }>(
    { brokerageId, action: "tenant.member.access_revoke", actor: { type: "user", userId: user.id }, subject: { type: "user", id: userId },
      reasonCode: "HUMAN_REQUESTED", reasonDetail: reason ?? "access removed from Business administration", riskClass: "OPERATIONAL", systemSource: "settings_business_admin",
      detail: { member_user_id: userId, status_before: (target as { status?: string | null }).status ?? null, reason } },
    async () => {
      const nowIso = new Date().toISOString()
      const { data: up, error: upErr } = await service.from("users").update({ status: "suspended", updated_at: nowIso }).eq("id", userId).eq("brokerage_id", brokerageId).select("id")
      if (upErr) return { success: false, error: `Access was not removed (${upErr.message}).` }
      if ((up ?? []).length !== 1) return { success: false, error: "Access was not removed (the update matched no row)." }
      const { revokeScopeMemberships } = await import("@/lib/kernel/tenant-creation")
      const rev = await revokeScopeMemberships(service, { brokerageId, userId, actorUserId: user.id, scopes: ["tenant", "location", "team"], evidence: { via: "revokeMemberAccess", reason } })
      if (!rev.ok) return { success: false, error: `The member was suspended, but their office and team placements were not all ended (${rev.error}). Try again — it is safe to repeat.` }
      let invitationsRevoked = 0
      if (email) {
        const { data: inv, error: invErr } = await service.from("user_invitations").update({ status: "revoked", updated_at: nowIso }).eq("brokerage_id", brokerageId).eq("email", email).eq("status", "pending").select("id")
        if (invErr) return { success: false, error: `The member was suspended and their placements ended, but their pending invitation was not revoked (${invErr.message}).` }
        invitationsRevoked = (inv ?? []).length
      }
      return { success: true, membershipsRevoked: rev.revoked, invitationsRevoked }
    },
    {
      settle: (x) => x.success ? { status: "executed", outcome: "member_access_revoked", costUsd: null } : { status: "failed", outcome: "member_access_revoke_refused", error: x.error ?? null },
      replay: (claim) => ({ success: false, error: claim.kind === "refused" ? `the removal could not be recorded on the action ledger (${claim.error}) — nothing was changed` : "this removal is already recorded" }),
    },
    { client: service },
  )
  if (r.success) {
    const { revalidatePath } = await import("next/cache")
    revalidatePath("/settings/users")
  }
  return r
}
