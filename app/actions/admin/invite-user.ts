"use server"

import { createClient } from "@/lib/supabase/server"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { createServiceClient } from "@/lib/supabase/service"
import { inviteTenantMember, seatSubjectForEmail } from "@/lib/kernel/users"
import { emitUserProvisionedEvent } from "@/lib/kernel/users"
import { KernelEvent } from "@/lib/kernel/events"
import type { UserDomainRole } from "@/lib/kernel/users"
import { tierAllowsRole, roleRefusalReason, seatableUserTypes } from "@/lib/kernel/tier-role-matrix"
import { CHECK_VOCABULARIES } from "@/scripts/check-vocabularies"
import { seatGate, setLicensedProducerExemption } from "@/lib/kernel/seat-usage"
import { LICENSED_SEAT_ROLES } from "@/lib/kernel/tier-role-matrix"
// NOT isAdminOrBroker (lane ROSTER, 2026-09-04). The owner's ruling added
// `compliance_officer` to TENANT_ADMIN_USER_TYPES, and this gate is the one
// place in the admin surface that SPENDS: `seatGate` below decides whether the
// invite fits inside the tenant's paid seats, and an invite past the limit
// returns a `seatDecision` offering an upgrade or a paid seat. Inviting is
// therefore seat management — the brokerage's subscription bill — and the
// ruling seats a compliance officer as tenant STAFF ADMIN, not as the seat
// buyer. isTenantCommerceAdmin is the tenant roster minus exactly that role, so
// team_lead, broker_admin, broker, broker_owner and admin keep the surface
// byte-for-byte and nobody who could invite yesterday is refused today.
import { isTenantCommerceAdmin } from "@/lib/auth/resolve-user-role"
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"

export interface InviteUserParams {
  email: string
  firstName: string
  lastName: string
  /** Must be a valid UserDomainRole */
  userType: string
  brokerageId?: string | null
  teamId?: string | null
  /** Will this person PRODUCE? Read for an admin (will they hold an agents
   *  record — the tier decides when omitted, wave 79A) and for a LICENSED
   *  broker / broker_owner, who is a seat by type (wave 80A) unless this is
   *  `false`: then they are seated as free staff AND the exemption is
   *  RECORDED on the tenant (setLicensedProducerExemption) so the meter
   *  agrees with the gate that admitted them. Never read for agent / team_lead. */
  produces?: boolean
}

export interface InviteUserResult {
  success: boolean
  error?: string
  /**
   * Present only when the invite was held because it would cross the seat limit.
   * Carries the upgrade-vs-paid-seat choice so the UI can offer both instead of
   * rendering a dead end (see seatDecision in lib/kernel/tier-role-matrix).
   */
  seatDecision?: import("@/lib/kernel/tier-role-matrix").SeatDecision
}

// Roles a team lead is allowed to assign (never admin/broker).
// 'lender' removed (owner ruling: lender is a vendor CATEGORY, not a user type).
// tierAllowsRole below already refused it — see roleRefusalReason in
// lib/kernel/tier-role-matrix.ts — so this entry was a second spelling of a value
// that could not be invited, and the kind of leftover that gets copied forward.
// 'isa' removed (lane 88B2, owner wave 88: "Isa is a system ai ai isa.") — a human cannot be
// invited as the ISA; seatableUserTypes below already refuses it (SYSTEM_AI_USER_TYPES).
const BROKERAGE_ASSIGNABLE_ROLES = new Set([
  "agent", "tc", "team_lead", "compliance_officer", "vendor",
])

// Roles only platform staff can assign. Tenant admins/brokers CAN invite
// admin/broker peers — always pinned to their OWN brokerage (see scope
// resolution below), so this is intra-tenant delegation, not escalation.
const SUPERADMIN_ONLY_ROLES = new Set(["superadmin"])

export async function inviteUser(params: InviteUserParams): Promise<InviteUserResult> {
  // ── 1. Authenticate caller ────────────────────────────────────────────────
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthenticated" }

  // ── 2. Load caller profile — use user_type (canonical), not legacy role ──
  const { data: caller } = await supabase
    .from("users")
    .select("user_type, platform_role, brokerage_id, team_id")
    .eq("id", user.id)
    .maybeSingle()

  const callerType = caller?.user_type ?? "agent"
  // Platform total control is read from platform_role through THE ONE resolver — never from
  // `callerType === "superadmin"` (owner ruling 2026-10-14: no fallback from user_type to superadmin).
  const callerIsPlatformSuperadmin = isPlatformSuperadminIdentity(callerType, (caller as { platform_role?: string | null } | null)?.platform_role)

  // Only admin, broker, broker_owner, broker_admin and team_lead can invite —
  // the tenant roster MINUS compliance_officer, because an invite consumes a
  // billed seat (see the import comment above).
  if (!isTenantCommerceAdmin({ user_type: callerType })) {
    return { success: false, error: "Forbidden: insufficient privileges to invite users" }
  }

  // ── 3. Role boundary checks ───────────────────────────────────────────────
  const requestedRole = params.userType as UserDomainRole

  // Prevent non-superadmins from granting the platform-staff role
  if (!callerIsPlatformSuperadmin && SUPERADMIN_ONLY_ROLES.has(requestedRole)) {
    return { success: false, error: `Forbidden: cannot assign role '${requestedRole}'` }
  }

  // Team leads can only invite within brokerage-assignable roles
  if (callerType === "team_lead" && !BROKERAGE_ASSIGNABLE_ROLES.has(requestedRole)) {
    return { success: false, error: `Forbidden: team leads cannot assign role '${requestedRole}'` }
  }

  // ── 4. Resolve brokerage scope ────────────────────────────────────────────
  // Non-superadmin: always scoped to caller's brokerage
  // Superadmin: may specify a different brokerage via params
  const resolvedBrokerageId: string | null =
    callerIsPlatformSuperadmin
      ? params.brokerageId ?? caller?.brokerage_id ?? null
      : caller?.brokerage_id ?? null

  const resolvedTeamId: string | null =
    callerType === "team_lead"
      ? (caller?.team_id ?? params.teamId ?? null)
      : (params.teamId ?? null)

  // ── 5. Provision through the canonical, identity-correct tenant-member path ─
  // inviteTenantMember creates the auth user FIRST (so public.users.id ===
  // auth.users.id — the invariant every read path + RLS policy depends on), pins the
  // users row, tracks the invitation, frees any stale orphan email, and provisions the
  // role-specific domain records (agents / TC / onboarding / user_role_assignments).
  if (!resolvedBrokerageId) {
    return { success: false, error: "A brokerage is required to invite a user." }
  }
  const service = createServiceClient()

  // WAVE 159 (lane 159A4, reach audit): a team lead's lead link lives on teams.team_lead_id, so users.team_id is often NULL and
  // the line above fell through to params.teamId — a team lead seated an invitee (even a team_lead, anchoring them as that team's
  // lead) on ANOTHER team. The team an invitee is seated on must be in the caller's reach: the ONE list scope
  // (lib/auth/agent-work-oversight.ts — its lead; the broker of the team's office; the tenant owner). Platform staff excepted.
  if (resolvedTeamId && !callerIsPlatformSuperadmin) {
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const ls = await resolveAgentWorkListScope(service, { userId: user.id, brokerageId: resolvedBrokerageId, userType: callerType })
    if (!ls.ok) return { success: false, error: ls.error }
    const { data: team, error: teamErr } = await service.from("teams").select("id, location_id").eq("id", resolvedTeamId).eq("brokerage_id", resolvedBrokerageId).maybeSingle()
    if (teamErr) return { success: false, error: "That team could not be read — nobody was invited." }
    if (!team) return { success: false, error: "That team is not in your brokerage." }
    const inReach = ls.scope.kind === "tenant" || agentWorkInListScope(ls.scope, { teamId: resolvedTeamId, locationId: (team as { location_id: string | null }).location_id ?? null })
    if (!inReach || !ls.scope.canWrite) return { success: false, error: "That team is outside your oversight — invite to a team you lead or oversee." }
  }

  // ── 4b. Tier-aware role matrix (composes WITH the caller-role checks above) ─
  // The tenant's plan tier bounds which roles may be seated at all: solo = one
  // seat (partners only), team adds team structure, brokerage/multi_location add
  // governance roles. This applies to EVERY caller on this tenant-tier surface —
  // including superadmin acting on behalf of a tenant; the only sanctioned
  // bypass lives in the platform-side createTenantUserAction (god console).
  const { data: tenant, error: tierErr } = await service
    .from("brokerages")
    .select("plan_tier, billing_metadata")
    .eq("id", resolvedBrokerageId)
    .maybeSingle()
  if (tierErr) return { success: false, error: tierErr.message }

  const tenantTier = tenant?.plan_tier ?? null
  if (!tierAllowsRole(tenantTier, requestedRole)) {
    // The refusal is no longer ABOUT THE PLAN. Under the owner's ruling every
    // tier seats every staff user type and the tier decides only HOW MANY, so
    // the only values still refused here are the ones that are not workspace
    // seats on any plan. `roleRefusalReason` says which, and never offers an
    // upgrade that would buy nothing.
    return { success: false, error: roleRefusalReason(requestedRole) ?? `'${requestedRole}' cannot be invited.` }
  }

  // The database is the last word on which user types exist: users_user_type_check
  // is VALIDATED, and an INSERT naming a value outside it is refused ENTIRELY
  // (CLAUDE.md §3). Catching it HERE turns a raw constraint violation into a
  // sentence, and keeps this server action in agreement with the menu the client
  // rendered from `seatableUserTypes`.
  if (!seatableUserTypes(tenantTier, CHECK_VOCABULARIES.users?.user_type).includes(requestedRole)) {
    return {
      success: false,
      error: `'${requestedRole}' is not a user type this database can store yet. No invite was sent.`,
    }
  }

  // ── Gate 4c: SEATS (owner-corrected model — roles are open, seats are the
  // constraint: Solo 2 · Team 5 · Brokerage/Multi unlimited). A seat is a
  // working staff user; partners (vendor) never consume one. Suspended users
  // don't hold a seat — deactivate one to free it.
  //
  // ONE GATE — lib/kernel/seat-usage.ts `seatGate`, shared with the god console,
  // the role-change path, the reactivation path and the recruiting provisioner,
  // because a cap enforced on one path is not a cap. It reads the count from the
  // one seat resolver (BOTH role sources), the limit from the PLAN CATALOGUE
  // (subscription_tiers.max_agents, with the staff override on top), and it FAILS
  // CLOSED: an unreadable tenant, count or catalogue REFUSES and says which.
  //
  // PAST THE LIMIT IS A DOOR (wave 79A): the refusal carries every way through
  // — upgrade, downgrade when today's producers fit, buy a seat package — and
  // the full decision (`paths`) rides back so the UI renders each as a button.
  //
  // RETRY IS NOT A SECOND SEAT (wave 140F): the subject is resolved on THIS
  // tenant by email, so re-inviting a member already seated on a full plan
  // passes through `already_seated` instead of being refused the seat they hold.
  {
    const subjectUserId = await seatSubjectForEmail(service, resolvedBrokerageId, params.email)
    const verdict = await seatGate(service, resolvedBrokerageId, requestedRole, { produces: params.produces, subjectUserId })
    if (!verdict.allowed) {
      return {
        success: false,
        seatDecision: verdict.decision ?? undefined,
        error: verdict.message ?? undefined,
      }
    }
  }

  const provisioned = await inviteTenantMember({
    brokerageId:  resolvedBrokerageId,
    teamId:       resolvedTeamId,
    email:        params.email,
    firstName:    params.firstName,
    lastName:     params.lastName,
    userType:     requestedRole,
    callerUserId: user.id,
  })
  if (!provisioned.success || !provisioned.userId) {
    return { success: false, error: provisioned.error ?? "Failed to provision the invited user." }
  }
  const resolvedUserId = provisioned.userId

  // ── 7b. A broker seated as STAFF is recorded as non-producing (wave 80A) ──
  // The gate above admitted them free on `produces: false`; without this
  // write the meter bills the seat by type tomorrow. A refused write is
  // reported, not swallowed: the person exists, the exemption does not.
  if (params.produces === false && (LICENSED_SEAT_ROLES as readonly string[]).includes(requestedRole)) {
    const exemption = await setLicensedProducerExemption(service, resolvedBrokerageId, resolvedUserId, true)
    if (!exemption.ok) {
      return { success: false, error: `${params.email} was invited, but could not be recorded as non-producing — they will count as a producer seat until it is set from the billing page. ${exemption.error}` }
    }
  }

  // ── 8. Emit USER_INVITED event ────────────────────────────────────────────
  if (resolvedUserId) {
    await emitUserProvisionedEvent({
      userId:       resolvedUserId,
      userType:     requestedRole,
      brokerageId:  resolvedBrokerageId,
      callerUserId: user.id,
      eventType:    KernelEvent.USER_INVITED,
      metadata: {
        email:        params.email,
        invitedRole:  requestedRole,
        brokerageId:  resolvedBrokerageId,
        teamId:       resolvedTeamId,
        invitedBy:    user.id,
      },
    })
  }

  // ── 9. Audit log to activities ────────────────────────────────────────────
  try {
    // The catch below can never see a REJECTED row — supabase-js resolves those
    // as { error } — so the audit entry could stop landing without a sound.
    // Read it: the invite itself is already committed, so this only reports.
    const { error: auditError } = await service
      .from("activities")
      .insert({
        activity_type: "admin.user.invited",
        agent_id:      await resolveAgentId(supabase as any, user.id),
        brokerage_id:  resolvedBrokerageId,
        title:         `User invited: ${params.email}`,
        notes:         JSON.stringify({
          user_type:    requestedRole,
          brokerage_id: resolvedBrokerageId,
          invited_by:   user.id,
        }),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
    if (auditError) console.error("[inviteUser] audit activity REJECTED:", auditError.message)
  } catch (err: unknown) {
    console.error("[v0] Audit log error:", err)
  }

  return { success: true }
}
