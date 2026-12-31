// lib/kernel/users.ts
// KERNEL OS — User Provisioning & Domain Record Management
//
// This module is the single source of truth for all user account creation,
// domain record provisioning, role assignment, repair, and workspace resolution.
//
// Canonical kernel ownership:
//   - createOrRepairUserDomainRecords()   — provisions/repairs role-specific DB rows
//   - resolveUserWorkspaceContext()       — loads full workspace state for routing
//   - assignUserRoleAndEntitlements()     — updates role + syncs RBAC tables
//   - assignUserToBrokerage()             — sets brokerage on users + domain rows
//   - assignUserToTeam()                  — sets team on users + agents rows
//   - repairIncompleteAccountSetup()      — detects and fixes incomplete accounts
//   - emitUserProvisionedEvent()          — writes lifecycle_events row
//
// Contract rules:
//   - All inputs typed with explicit interfaces — no bare `any`
//   - All DB calls use maybeSingle(), not single()
//   - All FK IDs match exact schema columns (agents.user_id, not agents.id)
//   - Every provisioning path emits a KernelEvent
//   - Errors returned as structured { success, error } — never thrown silently
//
// Schema FK map (from live schema):
//   agents.user_id         → users.id
//   agents.brokerage_id    → brokerages.id
//   agents.team_id         → teams.id
//   transaction_coordinators.user_id   → users.id
//   agent_onboarding.user_id           → users.id
//   agent_onboarding.agent_id          → agents.id (NOT NULL — onboarding is agent-scoped)
//   user_role_assignments.user_id      → users.id
//   user_role_assignments.brokerage_id → brokerages.id
//   user_role_assignments.agent_id     → agents.id (nullable)

// NOT A "use server" MODULE (lane S1, 2026-09-02). The directive that stood here
// — under this header, below raw line 3, where scripts/use-server-export-guard.ts
// could not see it — published all nine exports as Server Actions, POST-able by
// action id from any session while this module sat in the server graph, with
// ZERO session tokens in the file. `assignUserToBrokerage` and `assignUserToTeam`
// take the target TENANT and the CALLER'S IDENTITY from their parameters and
// write on the service client: §4's IDOR shape, on the tenancy ledger. Every
// real caller is server-side and gates before calling (app/actions/admin/
// update-user.ts, invite-user.ts, create-subscriber.ts, superadmin/tenant-users.ts,
// auth/signup-brokerage.ts, onboarding/ensure-agent-brokerage.ts,
// app/dashboard/page.tsx, app/api/billing/webhook), so the directive was only
// ever a door. These are gate-first internals; `server-only` makes a future
// client import fail at build instead of bundling the service client.
import "server-only"

import { createServiceClient } from "@/lib/supabase/service"
import { sentinelWrite } from "./write-sentinel"
import { KernelEvent } from "./events"
import { requiresAgentRow, requiresOnboardingRow, ownerNeedsTeamRow, ownerTeamName } from "./tenant-provisioning-spec"
import { roleDashboardRoute } from "./role-routes"
import { readRoleGrants, selectAgentId } from "@/lib/auth/role-grants"
// THE ONE total-control test (lane 140O): never `user_type === "superadmin" ||
// platform_role === "superadmin"` re-spelled per site — platform staff live in
// platform_role, no live row carries user_type='superadmin', and the survivor also
// refuses the ai_isa_system service account (lib/platform/platform-staff-roster.ts).
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"
import { invitationLandingUrl } from "@/lib/platform/site-url"
// Wave 141B — type only (the reporter itself is a lazy import inside reportOp, so this module's graph is unchanged).
import type { OperationOutcomeInput, OperationOutcomeResult } from "./immediate-operations"
// Runtime-safe both ways: seat-usage imports only TYPES from this module
// (erased at compile time), so this is not a runtime cycle.
import { seatGate, holdsWorkingSeatStatus } from "./seat-usage"
import type { SeatDecision } from "./tier-role-matrix"

// ─── TYPES ────────────────────────────────────────────────────────────────────

export type UserDomainRole =
  | "agent"
  | "broker"
  // OWNER RULING (2026-08-22): "a broker admin is a user type with differnt
  // permission roles" — and CLAUDE.md §4's tenant roster has always named it
  // (broker, broker_admin, broker_owner, team_lead, admin).
  //
  // NOT YET STORABLE. users_user_type_check admits fourteen values and this is
  // not one of them, which is why m308/m518 stripped it out of the RLS
  // predicates. supabase/migrations/m530-…sql adds it (WRITTEN, NOT APPLIED).
  // Until then the invite menu cannot offer it — tier-role-matrix.ts
  // `seatableUserTypes` intersects the menu with the live CHECK vocabulary — so
  // this union member is reachable by TYPE but never written to the column.
  | "broker_admin"
  // Admitted by the users.user_type CHECK and mapped to brokerage_admin by
  // normalizeCriticalRole, but it was in no seat list — so a brokerage OWNER
  // consumed no seat on any surface.
  | "broker_owner"
  | "admin"
  | "tc"
  | "isa"
  | "team_lead"
  | "compliance_officer"
  | "vendor"
  // TOMBSTONE — 'lender' REMOVED (owner ruling, 2026-09-04: "lender is not a user
  // type, it is a vendor category"). The survivor is vendors.category='lender',
  // resolved by lib/kernel/lender-linkage.ts:isLenderVendorCategory /
  // lenderVendorForUser and gated by lib/kernel/portal-auth.ts:
  // requireLenderVendorActor. This union is the PROVISIONING vocabulary — every
  // member is a value inviteTenantMember may write to users.user_type — and
  // tier-role-matrix.ts already refused it (PARTNER_ROLES is `["vendor"]`, and
  // roleRefusalReason names the vendor invite flow), so keeping it here only kept
  // the value alive for the god console, which is the one path that could still
  // mint the drift. supabase/migrations/m603-lender-is-not-a-user-type-it-is-a-vendor-category.sql drops it from the CHECK.
  // It remains a CANONICAL ROLE in lib/security/types.ts — a lender vendor's
  // permissions are still spelled 'lender'; only the SEAT is 'vendor'.
  | "superadmin"
  // Platform/OS staff — admitted by the users.user_type CHECK, absent from this
  // union. Like superadmin it is NOT a tenant seat.
  | "support"
  | "contact"
  | "system"

export interface UserProvisioningParams {
  /** users.id — auth.users.id */
  userId: string
  email: string
  firstName?: string
  lastName?: string
  userType: UserDomainRole
  brokerageId: string | null
  teamId?: string | null
  /** Canonical plan tier of the brokerage — decides whether an admin/broker OWNER
   *  also needs an agents row (solo_agent IS the agent; a team's owner is its lead). */
  tier?: string | null
  /** ID of the admin/broker who triggered this provisioning */
  callerUserId: string
}

export interface ProvisioningResult {
  success: boolean
  /** agents.id — null for non-agent roles */
  agentId: string | null
  /** transaction_coordinators.id — null for non-TC roles */
  coordinatorId: string | null
  domainRecordsCreated: string[]
  error?: string
}

export interface WorkspaceContext {
  userId: string
  userType: string
  brokerageId: string | null
  teamId: string | null
  agentId: string | null
  coordinatorId: string | null
  hasAgentRow: boolean
  hasOnboardingRow: boolean
  hasRoleAssignment: boolean
  isComplete: boolean
  /** Destination route for this user's dashboard */
  dashboardRoute: string
  /** Whether the user needs to complete setup before accessing the dashboard */
  requiresSetup: boolean
  missingRecords: string[]
}

export interface RoleAssignmentParams {
  userId: string
  newRole: UserDomainRole
  brokerageId: string | null
  teamId?: string | null
  agentId?: string | null
  callerUserId: string
}

export interface RoleAssignmentResult {
  success: boolean
  error?: string
}

export interface RepairResult {
  success: boolean
  repaired: string[]
  error?: string
}

// ─── ROLE → DASHBOARD ROUTE MAP ──────────────────────────────────────────────
// Canonical map (consolidated, no drift) — imported from lib/kernel/role-routes.ts at top.

// Roles that require a transaction_coordinators table row
const TC_ROLES = new Set<UserDomainRole>(["tc"])

// The tier→required-rows predicates (requiresAgentRow / requiresOnboardingRow)
// live in a plain, server-safe module so the SAME logic drives this provisioner,
// the login-time repair, and the simulator's pure layer — no drift.

/**
 * THE TEAM LEAD ANCHOR (wave 143, lane 143G). CLAUDE.md §4: "Team lead anchors on `teams.team_lead_id`." Only two
 * places ever wrote that column — the team-tier owner's own team (provisionTenantOwner) and the admin "create team"
 * action — so a user seated as `team_lead` on an existing team (the tenant invite, the staff console, the recruiting
 * door, a role change agent → team_lead) was a team_lead in `users.user_type` and `user_role_assignments` only: the
 * team still named nobody as its lead. Everything that resolves "who leads this team" reads the column — lead
 * visibility's team scope, unknown-sender routing to the lead, the team leader's revenue-share row — so the new lead
 * saw an empty board, received no routed leads, and earned no leader share.
 *
 * FILL-ABSENT: a team that already has a lead keeps it. Replacing a team's lead is a deliberate admin act with money
 * behind it (the leader share), never a side effect of seating another team_lead. The update carries the tenant
 * (`brokerage_id`) and the not-deleted guard IN the predicate, and is COUNTED (`.select("id")` — a delete/update that
 * matches nothing also resolves with error:null, CLAUDE.md §3). A team that is not this tenant's matches nothing and is
 * reported as skipped, never anchored (and never an error: the brokerage-transfer rail seats members while the team row
 * still belongs to the source tenant). Idempotent: seating the same lead again changes nothing.
 */
async function anchorTeamLeadIfAbsent(
  service: ReturnType<typeof createServiceClient>,
  p: { userId: string; brokerageId: string; teamId: string },
): Promise<{ ok: boolean; anchored: boolean; keptLeadId: string | null; skipped?: "team_not_in_tenant"; error?: string }> {
  const { data: set, error } = await service
    .from("teams")
    .update({ team_lead_id: p.userId, updated_at: new Date().toISOString() })
    .eq("id", p.teamId).eq("brokerage_id", p.brokerageId).is("team_lead_id", null).is("deleted_at", null)
    .select("id")
  if (error) return { ok: false, anchored: false, keptLeadId: null, error: `team lead anchor refused: ${error.message}` }
  if ((set ?? []).length > 0) return { ok: true, anchored: true, keptLeadId: p.userId }
  const { data: team, error: readErr } = await service
    .from("teams").select("id, team_lead_id")
    .eq("id", p.teamId).eq("brokerage_id", p.brokerageId).is("deleted_at", null).maybeSingle()
  if (readErr) return { ok: false, anchored: false, keptLeadId: null, error: `team lead anchor could not be verified: ${readErr.message}` }
  if (!team) return { ok: true, anchored: false, keptLeadId: null, skipped: "team_not_in_tenant" }
  return { ok: true, anchored: false, keptLeadId: (team as { team_lead_id: string | null }).team_lead_id ?? null }
}

// ─── createOrRepairUserDomainRecords ─────────────────────────────────────────

/**
 * Provisions or repairs all domain records required for the user's role.
 *
 * Input contract:
 *   userId        — users.id (auth.users.id)
 *   email         — used for user_role_assignments only (no longer in agents row)
 *   userType      — canonical role from users.user_type
 *   brokerageId   — required for scoped roles (nullable for superadmin)
 *
 * Output contract:
 *   agentId            — agents.id if created/found, else null
 *   coordinatorId      — transaction_coordinators.id if created/found, else null
 *   domainRecordsCreated — list of table names written
 *
 * Schema FK rules enforced:
 *   agents.user_id → users.id  (NOT agents.id = users.id)
 *   agents has no first_name/last_name/email/status columns
 *   agent_commission_profiles.split_percent (not split_percentage)
 *   agent_onboarding has no updated_at column
 */
export async function createOrRepairUserDomainRecords(
  params: UserProvisioningParams
): Promise<ProvisioningResult> {
  const service = createServiceClient()
  const created: string[] = []
  // A domain write that was REFUSED (lane 87E, swallowed-refusal census). Three
  // of these writes dropped their result and then pushed onto `created`, so a
  // refused commission profile or onboarding row was reported — and emitted as
  // USER_DOMAIN_RECORDS_CREATED — as a row that exists. Refusals are logged,
  // carried on the lifecycle event, and never counted as created.
  const refused: string[] = []
  const noteRefusal = (table: string, message: string) => {
    refused.push(`${table}: ${message}`)
    console.error(`[kernel/users] ${table} write refused:`, message)
  }
  let agentId: string | null = null
  let coordinatorId: string | null = null

  try {
    const { userId, userType, brokerageId, teamId, tier, callerUserId } = params

    // ── 1. user_role_assignments ──────────────────────────────────────────
    // Does the grant this run is about to write ALREADY exist?
    //
    // This read does NOT choose insert-vs-update — step 5 below is an upsert and
    // decides that itself, in the database, on the real unique key. The only thing
    // this answers is whether "user_role_assignments" belongs in `created`, which
    // in turn picks USER_DOMAIN_RECORDS_CREATED vs …_REPAIRED on the lifecycle
    // event. So the question is narrow and exact: is there already a grant for
    // (this user, THIS role)?
    //
    // WAS: `.eq("user_id", userId).maybeSingle()` with no role filter — which asks
    // "does this user hold any grant at all?", a different question, and one that
    // cannot be answered by a single-row read: the table is UNIQUE on
    // (user_id, role), NOT on user_id. MEASURED live, one user holds three grants
    // (admin+agent+isa) and another holds two (contact+team_lead); over several
    // rows `.maybeSingle()` is an ERROR, supabase-js RESOLVES it, and the
    // `{ data: … }` destructuring threw the error away. Every provisioning run for
    // those users therefore reported a brand-new grant it had not created, and
    // emitted CREATED where the truth was REPAIRED.
    //
    // Adding `.eq("role", …)` makes the read single-row BY THE CONSTRAINT, not by
    // a `.limit(1)` that would merely hide the ambiguity. `agent_id` came out of
    // the select because nothing read it.
    const { data: existingRole, error: existingRoleErr } = await service
      .from("user_role_assignments")
      .select("id")
      .eq("user_id", userId)
      .eq("role", userType)
      .maybeSingle()

    // A refused read must not masquerade as "no grant yet" — that is how a repair
    // run comes to announce itself as a first-time provision.
    if (existingRoleErr) {
      console.error("[kernel/users] existing role-grant probe failed:", existingRoleErr.message)
    }

    // ── 2. agents row — AGENT_ROLES + solo/team tenant OWNER ─────────────
    if (requiresAgentRow(userType, tier) && brokerageId) {
      const { data: foundAgent } = await service
        .from("agents")
        .select("id, brokerage_id")
        .eq("user_id", userId)
        .maybeSingle()

      // WAVE 157 (lane 157F, round 3 — W157-34: "payment custody rewritten by a tier change / a transfer"). An agents row that
      // belongs to ANOTHER tenant is never MOVED here: that tenant's commission lines, earnings records and settlement payments
      // still name it as their payee, and the settlement graph resolves payee → team → route inside THAT tenant. The old row stays
      // where its history is (unlinked, inactive — exactly as lib/kernel/sponsor-conversion.ts does at a conversion) and the person
      // gets a NEW agents row in this tenant below. A row with no tenant, or already in this one, is repaired in place as before.
      let existingAgent = foundAgent as { id: string; brokerage_id?: string | null } | null
      let keepRefused = false
      if (existingAgent && existingAgent.brokerage_id && existingAgent.brokerage_id !== brokerageId) {
        const { data: unlinked, error: unlinkErr } = await service
          .from("agents")
          .update({ user_id: null, is_active: false })
          .eq("id", existingAgent.id)
          .eq("brokerage_id", existingAgent.brokerage_id)
          .eq("user_id", userId)
          .select("id")
        if (unlinkErr || (unlinked ?? []).length !== 1) {
          // FAIL CLOSED: neither moved nor duplicated — the refusal is carried on the result.
          noteRefusal("agents", `the former tenant's agent record could not be kept in place: ${unlinkErr?.message ?? "matched no row"}`)
          keepRefused = true
        } else {
          existingAgent = null
        }
      }

      if (keepRefused) {
        // nothing further for the agents row on this run
      } else if (existingAgent) {
        agentId = existingAgent.id
        // Ensure brokerage matches (repair case). Awaited and READ: a refused
        // repair left the agent in the old tenant while this run reported a
        // repair.
        const { error: agentRepairError } = await service
          .from("agents")
          .update({ brokerage_id: brokerageId, ...(teamId ? { team_id: teamId } : {}) })
          .eq("id", agentId)
        if (agentRepairError) noteRefusal("agents", agentRepairError.message)
      } else {
        // Create agents row — only real schema columns
        const { data: newAgent, error: newAgentError } = await service
          .from("agents")
          .insert({
            user_id:        userId,
            brokerage_id:   brokerageId,
            team_id:        teamId ?? null,
            is_active:      true,
            // agents.onboarding_status CHECK: not_started|in_progress|completed|pending_review
            onboarding_status: "not_started",
            // agents.anniversary_date (date): the seat's start date, stamped at creation by every
            // provisioning door (wave 104, lane 104E) — lib/gamification/work-anniversaries.ts reads it
            // (created_at fallback for seats provisioned before this stamp).
            anniversary_date: new Date().toISOString().slice(0, 10),
            created_at:     new Date().toISOString(),
            updated_at:     new Date().toISOString(),
          })
          .select("id")
          .maybeSingle()
        if (newAgentError) noteRefusal("agents", newAgentError.message)

        if (newAgent?.id) {
          agentId = newAgent.id
          created.push("agents")

          // ── 2a. agent_commission_profiles ──────────────────────────────
          // Schema: split_percent (not split_percentage), no updated_at.
          // A solo_agent owner keeps 100% (no brokerage split to take a cut);
          // everyone else defaults to the standard 70/30 until configured.
          const { error: profileError } = await service
            .from("agent_commission_profiles")
            .insert({
              agent_id:     agentId,
              brokerage_id: brokerageId,
              split_percent: tier === "solo_agent" ? 100 : 70,
              is_active:    true,
              effective_date: new Date().toISOString().slice(0, 10),
              // structure_type CHECK: flat_cap|tiered|team|multi_layer|split
              structure_type: "split",
              created_at:   new Date().toISOString(),
            })

          if (profileError) noteRefusal("agent_commission_profiles", profileError.message)
          else created.push("agent_commission_profiles")
        }
      }
    }

    // ── 3. transaction_coordinators row — only for TC_ROLES ───────────────
    if (TC_ROLES.has(userType) && brokerageId) {
      const { data: existingTC } = await service
        .from("transaction_coordinators")
        .select("id")
        .eq("user_id", userId)
        .maybeSingle()

      if (existingTC) {
        coordinatorId = existingTC.id
      } else {
        const fullName = [params.firstName, params.lastName].filter(Boolean).join(" ") || params.email
        const { data: newTC, error: newTCError } = await service
          .from("transaction_coordinators")
          .insert({
            user_id:          userId,
            brokerage_id:     brokerageId,
            display_name:     fullName,
            is_active:        true,
            max_active_deals: 20,
            created_at:       new Date().toISOString(),
          })
          .select("id")
          .maybeSingle()
        if (newTCError) noteRefusal("transaction_coordinators", newTCError.message)

        if (newTC?.id) {
          coordinatorId = newTC.id
          created.push("transaction_coordinators")
        }
      }
    }

    // ── 4. agent_onboarding row — AGENT-SCOPED ───────────────────────────
    // agent_onboarding.agent_id is NOT NULL and FKs → agents.id, so this row can
    // only exist alongside an agents row. It is therefore created for a solo/team
    // OWNER and every invited agent role, but NOT for a pure-admin owner
    // (brokerage / multi_location), whose onboarding is tracked at
    // brokerages.onboarding_status. Idempotency key = the UNIQUE(agent_id).
    if (agentId && brokerageId) {
      const { data: existingOnboarding } = await service
        .from("agent_onboarding")
        .select("id")
        .eq("agent_id", agentId)
        .maybeSingle()

      if (!existingOnboarding) {
        const { error: onboardingError } = await service
          .from("agent_onboarding")
          .insert({
            user_id:              userId,
            agent_id:             agentId,
            brokerage_id:         brokerageId,
            // agent_onboarding.status CHECK: in_progress|completed|paused
            status:               "in_progress",
            completion_percentage: 0,
            current_day:          1,
            certification_achieved: false,
            start_date:           new Date().toISOString().slice(0, 10),
            created_at:           new Date().toISOString(),
          })

        if (onboardingError) noteRefusal("agent_onboarding", onboardingError.message)
        else created.push("agent_onboarding")
      }
    }

    // ── 5. user_role_assignments — upsert canonical RBAC row ─────────────
    if (brokerageId) {
      const { data: upserted, error: upsertErr } = await service
        .from("user_role_assignments")
        .upsert(
          {
            user_id:      userId,
            role:         userType,
            brokerage_id: brokerageId,
            team_id:      teamId ?? null,
            agent_id:     agentId,
            created_at:   new Date().toISOString(),
            updated_at:   new Date().toISOString(),
          },
          // The real unique constraint is (user_id, role) — onConflict:"user_id"
          // alone matches no unique index and throws 42P10 at runtime.
          { onConflict: "user_id,role" }
        )
        // supabase-js RESOLVES a failed write, and a row refused by RLS comes back
        // as error:null with nothing written. Selecting the id turns both into
        // something this function can actually see.
        .select("id")

      if (upsertErr || (upserted?.length ?? 0) === 0) {
        return {
          success: false,
          agentId,
          coordinatorId,
          domainRecordsCreated: created,
          error: upsertErr?.message ?? "role grant upsert wrote no row",
        }
      }

      // Only claim a creation when the probe SUCCEEDED and found nothing. A failed
      // probe leaves `existingRole` null too, and reporting that as a creation is
      // the same conflation this pass exists to remove.
      if (!existingRoleErr && !existingRole) created.push("user_role_assignments")
    }

    // ── 5b. THE TEAM LEAD ANCHOR (wave 143G) — a team_lead seated on a team that names no lead becomes its lead.
    if (brokerageId && teamId && userType === "team_lead") {
      const anchor = await anchorTeamLeadIfAbsent(service, { userId, brokerageId, teamId })
      if (!anchor.ok) {
        return { success: false, agentId, coordinatorId, domainRecordsCreated: created, error: anchor.error ?? "team lead anchor refused" }
      }
      if (anchor.anchored) created.push("teams.team_lead_id")
    }

    // ── 6. Emit lifecycle event ───────────────────────────────────────────
    await emitUserProvisionedEvent({
      userId,
      userType,
      brokerageId,
      callerUserId,
      eventType: created.length > 0
        ? KernelEvent.USER_DOMAIN_RECORDS_CREATED
        : KernelEvent.USER_DOMAIN_RECORDS_REPAIRED,
      metadata: { domainRecordsCreated: created, agentId, coordinatorId, ...(refused.length ? { domainRecordsRefused: refused } : {}) },
    })

    return { success: true, agentId, coordinatorId, domainRecordsCreated: created }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown provisioning error"
    return { success: false, agentId, coordinatorId, domainRecordsCreated: created, error: message }
  }
}

// ─── resolveUserWorkspaceContext ──────────────────────────────────────────────

/**
 * Loads the full workspace state for a user.
 * Used by dashboard/page.tsx to determine routing AND detect incomplete accounts.
 *
 * Returns:
 *   isComplete      — false if required domain records are missing
 *   requiresSetup   — true if the user should be redirected to setup flow
 *   missingRecords  — list of table names with missing required rows
 *   dashboardRoute  — the target route once complete
 */
export async function resolveUserWorkspaceContext(userId: string): Promise<WorkspaceContext> {
  const service = createServiceClient()

  // The role-grant read is NOT `.maybeSingle()` — see below. It is the one read
  // in this batch whose subject can legitimately be several rows.
  const [
    { data: userData },
    { data: agentData },
    { data: tcData },
    { data: onboardingData },
    roleGrantsResult,
  ] = await Promise.all([
    service.from("users").select("user_type, brokerage_id, team_id").eq("id", userId).maybeSingle(),
    service.from("agents").select("id").eq("user_id", userId).maybeSingle(),
    service.from("transaction_coordinators").select("id").eq("user_id", userId).maybeSingle(),
    service.from("agent_onboarding").select("id, status").eq("user_id", userId).maybeSingle(),
    readRoleGrants(service, userId),
  ])

  // WAS: `.from("user_role_assignments").select("role, agent_id").eq("user_id", userId).maybeSingle()`
  // — no vendor filter, no limit, and the error discarded by the `{ data: … }`
  // destructuring. This was the most exposed instance of defect #221 in the tree:
  // every other site at least narrowed by `.not("vendor_id","is",null)` first, so
  // they needed an unlucky data shape to break. This one narrowed by nothing, and
  // user_role_assignments is UNIQUE on (user_id, role), NOT on user_id.
  //
  // MEASURED on the live database: one user holds THREE grants (agent + admin +
  // isa). `.maybeSingle()` over three rows is an ERROR, supabase-js RESOLVES it,
  // and the discarded error became `roleData = null`. So for that user this
  // function reported hasRoleAssignment:false and lost the `agent_id` fallback on
  // the line below — meaning a user WITH an agent grant could be told they were
  // missing their agents row and pushed back into setup. It is broken today, not
  // hypothetically.
  if (!roleGrantsResult.ok) {
    console.error("[kernel/users] role grant read failed:", roleGrantsResult.error)
  }
  const roleGrants = roleGrantsResult.ok ? roleGrantsResult.grants : []

  const userType   = userData?.user_type ?? "agent"
  const brokerageId = userData?.brokerage_id ?? null
  const teamId     = userData?.team_id ?? null
  // Only a grant that actually carries an agent_id can stand in for the agents row;
  // picking "the" grant first and then reading agent_id off it would discard a real
  // agent linkage whenever another grant happened to sort ahead of it.
  //
  // And `find` is not enough either: public.agents is UNIQUE (user_id), so one
  // user's grants can only correctly name ONE agent, and two different ones is a
  // provable data fault that `find` would settle by row order. selectAgentId
  // reports it instead — and here the authoritative `agentData` (read straight off
  // agents by user_id) is already preferred, so a reported fault simply leaves the
  // fallback unused rather than substituting another agent's identity.
  const { agentId: agentGrantId, ambiguous: agentGrantAmbiguous } = selectAgentId(roleGrants)
  if (agentGrantAmbiguous) {
    console.error("[kernel/users] user", userId, "holds grants naming more than one agent")
  }
  const agentId    = agentData?.id ?? agentGrantId
  const coordinatorId = tcData?.id ?? null

  // Load the tenant tier so a solo/team OWNER (admin/broker) is correctly held
  // to the agent-row requirement (they carry the book of business).
  let tier: string | null = null
  if (brokerageId) {
    const { data: brk } = await service.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle()
    tier = brk?.plan_tier ?? null
  }

  const missing: string[] = []

  // Check required domain records
  if (requiresAgentRow(userType as UserDomainRole, tier) && !agentId) {
    missing.push("agents")
  }
  if (TC_ROLES.has(userType as UserDomainRole) && !coordinatorId) {
    missing.push("transaction_coordinators")
  }
  // Onboarding is agent-scoped (agent_id NOT NULL) — expected exactly when an
  // agents row is expected. ONE VOCABULARY (§6, wave 26): asked through
  // `requiresOnboardingRow` (tenant-provisioning-spec.ts:31), the predicate
  // declared for THIS question, rather than through the agents-row predicate
  // plus a comment explaining that the two coincide. They coincide today because
  // agent_onboarding.agent_id is NOT NULL; if that ever stops being true, the
  // spec module is the one place that has to change.
  if (requiresOnboardingRow(userType as UserDomainRole, tier) && !onboardingData) {
    missing.push("agent_onboarding")
  }

  const isComplete    = missing.length === 0
  const requiresSetup = !isComplete || onboardingData?.status === "pending"

  const dashboardRoute = roleDashboardRoute(userType)

  return {
    userId,
    userType,
    brokerageId,
    teamId,
    agentId,
    coordinatorId,
    hasAgentRow:       !!agentId,
    hasOnboardingRow:  !!onboardingData,
    hasRoleAssignment: roleGrants.length > 0,
    isComplete,
    dashboardRoute,
    requiresSetup,
    missingRecords: missing,
  }
}

// ─── assignUserRoleAndEntitlements ────────────────────────────────────────────

/**
 * Updates a user's role across the users table and user_role_assignments.
 * users.user_type is the single source of truth; users.role is legacy and
 * no longer written (migration 036+).
 */
export async function assignUserRoleAndEntitlements(
  params: RoleAssignmentParams
): Promise<RoleAssignmentResult> {
  const service = createServiceClient()

  try {
    const { error: userErr } = await service
      .from("users")
      .update({
        user_type:  params.newRole,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.userId)

    if (userErr) return { success: false, error: userErr.message }

    // Upsert user_role_assignments for RBAC. READ (lane 87E): a refused grant left
    // users.user_type and the RBAC row disagreeing while this reported success.
    if (params.brokerageId) {
      const { error: grantErr } = await service
        .from("user_role_assignments")
        .upsert(
          {
            user_id:      params.userId,
            role:         params.newRole,
            brokerage_id: params.brokerageId,
            team_id:      params.teamId ?? null,
            agent_id:     params.agentId ?? null,
            updated_at:   new Date().toISOString(),
          },
          { onConflict: "user_id,role" }
        )
      if (grantErr) {
        return { success: false, error: `users.user_type is now ${params.newRole}, but the role grant was refused: ${grantErr.message}` }
      }
      // THE TEAM LEAD ANCHOR (wave 143G): promoting a member to team_lead on a team that names no lead makes them its lead.
      if (params.newRole === "team_lead" && params.teamId) {
        const anchor = await anchorTeamLeadIfAbsent(service, { userId: params.userId, brokerageId: params.brokerageId, teamId: params.teamId })
        if (!anchor.ok) return { success: false, error: `users.user_type is now team_lead, but the team's lead anchor was refused: ${anchor.error}` }
      }
    }

    await emitUserProvisionedEvent({
      userId:       params.userId,
      userType:     params.newRole,
      brokerageId:  params.brokerageId,
      callerUserId: params.callerUserId,
      eventType:    KernelEvent.USER_ROLE_CHANGED,
      metadata:     { newRole: params.newRole },
    })

    return { success: true }
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : "Role assignment failed" }
  }
}

// ─── assignUserToBrokerage ────────────────────────────────────────────────────

export async function assignUserToBrokerage(params: {
  userId: string
  brokerageId: string
  callerUserId: string
}): Promise<{ success: boolean; error?: string }> {
  const service = createServiceClient()

  const { error } = await service
    .from("users")
    .update({ brokerage_id: params.brokerageId, updated_at: new Date().toISOString() })
    .eq("id", params.userId)

  if (error) return { success: false, error: error.message }

  // Also update agents row if exists, then the role grants. Both READ (lane 87E):
  // either refused leaves ONE identity in TWO tenants — users in the new
  // brokerage, the agent row or its grants in the old — while this reported
  // success. "If exists" stays true: zero matched rows is not a refusal here.
  const { error: agentMoveErr } = await service
    .from("agents")
    .update({ brokerage_id: params.brokerageId })
    .eq("user_id", params.userId)
  if (agentMoveErr) {
    return { success: false, error: `The user moved brokerage, but their agent row was refused: ${agentMoveErr.message}` }
  }

  // Update user_role_assignments
  const { error: grantMoveErr } = await service
    .from("user_role_assignments")
    .update({ brokerage_id: params.brokerageId, updated_at: new Date().toISOString() })
    .eq("user_id", params.userId)
  if (grantMoveErr) {
    return { success: false, error: `The user moved brokerage, but their role grants were refused: ${grantMoveErr.message}` }
  }

  await emitUserProvisionedEvent({
    userId:       params.userId,
    userType:     "agent",
    brokerageId:  params.brokerageId,
    callerUserId: params.callerUserId,
    eventType:    KernelEvent.USER_BROKERAGE_ASSIGNED,
    metadata:     { brokerageId: params.brokerageId },
  })

  return { success: true }
}

// ─── assignUserToTeam ─────────────────────────────────────────────────────────

export async function assignUserToTeam(params: {
  userId: string
  teamId: string
  brokerageId: string
  callerUserId: string
}): Promise<{ success: boolean; error?: string }> {
  // THE ONE TEAM MOVE (wave 159 round QZ, lane QM2 — QZ11): lib/kernel/tenant-creation.ts moveSeatToTeam writes users.team_id
  // (compare-and-set, pinned to this tenant — the old write here named the user id alone), agents.team_id, the placement (the old
  // team's membership revoked, the new one granted), ENDS the person's roster row on the old team, keeps the member_of_team edge
  // and re-checks the queued work. TOMBSTONE: the two unpinned column writes and the edge derivation that stood here moved into it.
  const service = createServiceClient()
  const { moveSeatToTeam } = await import("@/lib/kernel/tenant-creation")
  const moved = await moveSeatToTeam(service, { brokerageId: params.brokerageId, userId: params.userId, toTeamId: params.teamId, actorUserId: params.callerUserId, via: "users.assignUserToTeam" })
  if (!moved.ok) return { success: false, error: moved.error }
  if (moved.replay) return { success: true }

  await emitUserProvisionedEvent({
    userId:       params.userId,
    userType:     "agent",
    brokerageId:  params.brokerageId,
    callerUserId: params.callerUserId,
    eventType:    KernelEvent.USER_TEAM_ASSIGNED,
    metadata:     { teamId: params.teamId },
  })

  return { success: true }
}

// ─── repairIncompleteAccountSetup ─────────────────────────────────────────────

/**
 * Detects and repairs incomplete account states — THE READINESS REPAIR
 * EXECUTOR for a user's domain records. Idempotent; uses
 * createOrRepairUserDomainRecords internally.
 *
 * NOT A LOGIN HOOK ANY MORE (owner, wave 140: "first login is never a hidden
 * repair"). app/dashboard/page.tsx called this on every visit; it now DETECTS
 * (resolveUserWorkspaceContext) and routes a visible setup state instead. The
 * callers that remain are the seat/subscription flow (app/api/billing/webhook
 * after checkout) and — READINESS HOOK (integrator) — lane 140B/K's
 * evaluateTenantReadiness(svc, brokerageId, { repair: true }), whose seats /
 * adminUser checks route a REPAIRABLE gap through the self-healing engine to
 * this function and re-verify.
 */
export async function repairIncompleteAccountSetup(
  userId: string
): Promise<RepairResult> {
  const service = createServiceClient()

  const { data: userData } = await service
    .from("users")
    .select("user_type, brokerage_id, team_id, first_name, last_name, email")
    .eq("id", userId)
    .maybeSingle()

  if (!userData) {
    return { success: false, repaired: [], error: "User record not found" }
  }

  // Resolve the tenant tier so an under-provisioned solo/team OWNER (admin who
  // never got an agents row) is healed on their next login.
  let tier: string | null = null
  if (userData.brokerage_id) {
    const { data: brk } = await service.from("brokerages").select("plan_tier").eq("id", userData.brokerage_id).maybeSingle()
    tier = brk?.plan_tier ?? null
  }

  // ROLE SAFETY (wave 141B): a users row with NO user_type is refused, never repaired AS a default
  // role — a defaulted type mints records (an agents row, a role grant) nobody asked for.
  if (!userData.user_type) {
    return { success: false, repaired: [], error: "User row carries no user_type — refusing to repair it as a default role" }
  }
  const result = await createOrRepairUserDomainRecords({
    userId,
    email:       userData.email ?? "",
    firstName:   userData.first_name ?? "",
    lastName:    userData.last_name ?? "",
    userType:    userData.user_type as UserDomainRole,
    brokerageId: userData.brokerage_id ?? null,
    teamId:      userData.team_id ?? null,
    tier,
    callerUserId: userId, // self-repair
  })

  if (!result.success) {
    return { success: false, repaired: [], error: result.error }
  }

  if (result.domainRecordsCreated.length > 0) {
    await emitUserProvisionedEvent({
      userId,
      userType:     userData.user_type,
      brokerageId:  userData.brokerage_id ?? null,
      callerUserId: userId,
      eventType:    KernelEvent.USER_ACCOUNT_REPAIRED,
      metadata:     { repaired: result.domainRecordsCreated },
    })
  }

  return { success: true, repaired: result.domainRecordsCreated }
}

// ─── identity guards (shared) ────────────────────────────────────────────────

/** Does this public.users id correspond to a real auth.users row (vs. a stale orphan
 *  that merely holds the email)? */
async function isAuthUser(service: ReturnType<typeof createServiceClient>, id: string): Promise<boolean> {
  try {
    const { data, error } = await service.auth.admin.getUserById(id)
    return !!data?.user && !error
  } catch {
    return false
  }
}

/** Before an invite, resolve whether the email is already held: by a REAL auth-linked
 *  user (reuse it — idempotent) or by a stale ORPHAN (a users row with no auth identity,
 *  e.g. a failed pre-invite / seed row). An orphan's unique email is sentineled so the
 *  invite's on_auth_user_created trigger can create the canonical row; its id is returned
 *  so children can be merged onto the new auth id afterwards. Keeps a stale email from
 *  silently breaking a fresh, correct signup/invite. */
async function resolveEmailHolder(
  service: ReturnType<typeof createServiceClient>,
  email: string,
): Promise<{ authUserId: string | null; orphanToMerge: string | null; refused?: string }> {
  // READ the error: a refused lookup is not "nobody holds this email". Reading it as that sends the invite on to collide
  // with (or silently skip) the real holder, so a refused read stops the invite and says why.
  const { data: existing, error: holderErr } = await service.from("users").select("id").eq("email", email).maybeSingle()
  if (holderErr) {
    console.error("[kernel/users] could not check who holds the email:", holderErr.message)
    return { authUserId: null, orphanToMerge: null, refused: `could not check whether this email is already in use: ${holderErr.message}` }
  }
  if (!existing?.id) return { authUserId: null, orphanToMerge: null }
  if (await isAuthUser(service, existing.id)) return { authUserId: existing.id, orphanToMerge: null }
  // Orphan — free the unique email so the trigger can insert the canonical row.
  // READ (lane 87E): a refused sentinel leaves the email held, the trigger's
  // insert then collides, and the caller used to be told the email was freed.
  const { error: sentinelErr } = await service.from("users").update({ email: `__orphan__:${existing.id}` }).eq("id", existing.id)
  if (sentinelErr) {
    console.error(`[kernel/users] could not free orphan email on ${existing.id}:`, sentinelErr.message)
    return { authUserId: null, orphanToMerge: null }
  }
  return { authUserId: null, orphanToMerge: existing.id }
}

/** Merge a freed orphan's children onto the canonical auth-id row, then drop the orphan. */
async function mergeOrphan(service: ReturnType<typeof createServiceClient>, orphanId: string | null, authUserId: string): Promise<void> {
  if (!orphanId || orphanId === authUserId) return
  try { await service.rpc("repoint_user_identity", { p_from: orphanId, p_to: authUserId }) } catch (err) {
    console.warn("[users] orphan merge failed:", (err as any)?.message)
  }
}

/** THE SEAT GATE'S SUBJECT FOR A RETRY (wave 140F). Both member doors run
 *  `seatGate` BEFORE inviteTenantMember, and neither told the gate WHO was
 *  being added — so re-inviting a member already seated on a FULL tenant
 *  (the retry the idempotent provisioner exists for) was refused as a second
 *  seat. The gate's `subjectUserId` is the fix it already carries
 *  (`already_seated`); this resolves it the way the gate counts: a users row
 *  on THIS tenant holding this email. Never a cross-tenant lookup — a holder
 *  at another brokerage is not this tenant's subject, and the invite refuses
 *  them downstream. A refused read is `null` (the gate then runs as a plain
 *  add, which is the fail-closed direction: it can only refuse more). */
export async function seatSubjectForEmail(
  service: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  email: string,
): Promise<string | null> {
  const { data, error } = await service
    .from("users")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .ilike("email", email.trim().toLowerCase())
    .limit(1)
  if (error) return null
  return (data as Array<{ id: string }> | null)?.[0]?.id ?? null
}

// ─── IMMEDIATE OPERATION OUTCOMES (wave 141B) ─────────────────────────────────

/** THE ONE reporter (lib/kernel/immediate-operations.ts composes emitKernelEvent + the manager bus),
 *  lazy so this module's graph is unchanged. Never throws — the door already holds its own verdict. */
async function reportOp(service: unknown, input: OperationOutcomeInput): Promise<OperationOutcomeResult | null> {
  try {
    const { reportOperationOutcome } = await import("./immediate-operations")
    return await reportOperationOutcome(service, input)
  } catch (err) {
    console.warn(`[kernel/users] ${input.operation} outcome not reported:`, (err as Error)?.message)
    return null
  }
}

/** A refused invite DISPATCH leaves a user_invitations row the admin can SEE and RESEND (status 'failed',
 *  m779 — written, read, a refusal logged; the evidence row + the routed signal carry the failure
 *  regardless). One row per (tenant, email): a prior pending / failed row is re-stamped, never doubled. */
async function recordInviteDispatchFailure(
  service: ReturnType<typeof createServiceClient>,
  p: { brokerageId: string; teamId: string | null; callerUserId: string; email: string; userType: string; firstName: string; lastName: string; error: string; owner: string | null; door: string | null },
): Promise<void> {
  const now = new Date().toISOString()
  const { data: prior, error: priorErr } = await service.from("user_invitations").select("id")
    .eq("brokerage_id", p.brokerageId).eq("email", p.email).in("status", ["pending", "failed"]).limit(1).maybeSingle()
  if (priorErr) console.warn("[inviteTenantMember] failed-invite lookup refused:", priorErr.message)
  const payload = { brokerage_id: p.brokerageId, team_id: p.teamId, invited_by: p.callerUserId, email: p.email, user_type: p.userType, first_name: p.firstName, last_name: p.lastName, status: "failed", updated_at: now }
  const { data: rows, error: writeErr } = prior
    ? await service.from("user_invitations").update(payload).eq("id", (prior as { id: string }).id).eq("brokerage_id", p.brokerageId).select("id")
    : await service.from("user_invitations").insert(payload).select("id")
  if (writeErr) console.warn("[inviteTenantMember] failed-invite row refused (m779 applied?):", writeErr.message)
  else if ((rows ?? []).length !== 1) console.warn("[inviteTenantMember] failed-invite row matched no row")
  await reportOp(service, {
    operation: "invitation", brokerageId: p.brokerageId, ok: false,
    subjectType: "user_invitation", subjectId: ((rows ?? []) as Array<{ id: string }>)[0]?.id ?? null, actorUserId: p.callerUserId, source: "ui", owner: p.owner,
    evidence: { email: p.email, role: p.userType, door: p.door ?? "tenant_invite", dispatched: false, ledger_row: !writeErr && (rows ?? []).length === 1 },
    error: p.error,
    tenantFacing: `the invitation email to ${p.email} could not be sent — resend it from Users › Invitations`,
  })
}

/**
 * Supabase auth's "this address already has an account" — read by CODE first, then by wording.
 * GoTrue's INVITE answers 422 code `email_exists`, "A user with this email address has already been registered";
 * its SIGN-UP answers code `user_already_exists`, "User already registered". The test that stood at all three invite
 * sites below — message includes "already registered" — matched only the sign-up wording, so an invite to an address
 * that already had an account read as a FAILED dispatch (the invitation marked failed, the door reporting an error)
 * instead of "that account exists — they can sign in". Module-private: the three sites in this file are its callers.
 */
function isAlreadyRegisteredAuthError(e: unknown): boolean {
  if (!e) return false
  if (typeof e === "object") {
    const code = (e as { code?: unknown }).code
    if (code === "email_exists" || code === "user_already_exists") return true
  }
  const msg = typeof e === "string" ? e : typeof e === "object" ? String((e as { message?: unknown }).message ?? "") : ""
  return /already (?:been )?registered/i.test(msg)
}

/**
 * THE ONE RESEND SEMANTIC (wave 141B — tenant Resend and the god-console Resend both call it): re-attempt
 * the auth invite email IN THIS REQUEST, READ its result, re-arm the 7-day window only when the dispatch
 * did not fail, and evidence + route the outcome. A confirmed account ("already registered") needs no new
 * email — the person signs in — and is reported honestly as not re-dispatched. Tenant pinned on every row.
 */
export async function redispatchInvitation(
  service: ReturnType<typeof createServiceClient>,
  p: { invitationId: string; brokerageId: string; actorUserId: string; redirectTo?: string },
): Promise<{ ok: boolean; dispatched: boolean; status: "pending" | "failed" | null; note?: string; error?: string; seatDecision?: SeatDecision | null }> {
  const { data: inv, error: readErr } = await service.from("user_invitations")
    .select("id, email, status, user_type, team_id, first_name, last_name")
    .eq("id", p.invitationId).eq("brokerage_id", p.brokerageId).maybeSingle()
  if (readErr) return { ok: false, dispatched: false, status: null, error: readErr.message }
  const row = inv as { id: string; email: string; status: string; user_type: string; team_id: string | null; first_name: string | null; last_name: string | null } | null
  if (!row) return { ok: false, dispatched: false, status: null, error: "Invitation not found" }
  if (row.status === "accepted") return { ok: false, dispatched: false, status: null, error: "Already accepted" }
  const email = row.email.trim().toLowerCase()
  const redirectTo = p.redirectTo ?? invitationLandingUrl()

  // THE SEAT GATE ON A RE-SEND (wave 159 round QZ, lane QC1 — QZ35; see invitationSeatHolder at the end of this file). A re-send
  // can ADD a seat: the first dispatch never made the auth user (this door then creates the row), or revoking the invitation
  // released the invitee's seat (this door then restores it). It asks the SAME gate the invite door asks, before any email
  // leaves; an invitee who still holds a working seat is `already_seated` and passes. A person who already JOINED and lost access
  // is restored from People and roles (updateUser — it runs this gate too), never by re-sending an old invitation.
  const holder = await invitationSeatHolder(service, { brokerageId: p.brokerageId, email, invitationId: row.id })
  if (!holder.ok) return { ok: false, dispatched: false, status: null, error: `The seat check could not run: ${holder.error}. Nothing was sent.` }
  const restoreUserId = holder.userId && !holder.working ? holder.userId : null
  if (restoreUserId && (holder.joined || holder.joinedUnknown)) {
    return { ok: false, dispatched: false, status: null, error: holder.joined
      ? "This person already joined this workspace and their access was removed. Restore it from People and roles — nothing was sent."
      : "Whether this person ever signed in could not be confirmed, so their seat was not restored. Restore their access from People and roles — nothing was sent." }
  }
  const verdict = await seatGate(service, p.brokerageId, row.user_type, { subjectUserId: holder.userId })
  if (!verdict.allowed) return { ok: false, dispatched: false, status: null, error: verdict.message ?? "The seat check refused this re-send. Nothing was sent.", seatDecision: verdict.decision }

  // DISPATCH — attempted now, result READ (supabase-js resolves a refusal; a throw is read the same way).
  let dispatched = false, alreadyRegistered = false, dispatchError: string | null = null
  let invitedUserId: string | null = null
  try {
    const { data, error } = await service.auth.admin.inviteUserByEmail(email, {
      data: { first_name: row.first_name ?? "", last_name: row.last_name ?? "", user_type: row.user_type, brokerage_id: p.brokerageId, team_id: row.team_id },
      redirectTo,
    })
    if (data?.user?.id) { dispatched = true; invitedUserId = String(data.user.id) }
    else if (isAlreadyRegisteredAuthError(error)) alreadyRegistered = true
    else if (error) dispatchError = error.message
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "invite failed"
    if (isAlreadyRegisteredAuthError(err)) alreadyRegistered = true
    else dispatchError = msg
  }

  const now = new Date().toISOString()
  if (dispatchError) {
    const { data: marked, error: markErr } = await service.from("user_invitations").update({ status: "failed", updated_at: now })
      .eq("id", row.id).eq("brokerage_id", p.brokerageId).select("id")
    if (markErr) console.warn("[redispatchInvitation] failed status refused (m779 applied?):", markErr.message)
    else if ((marked ?? []).length !== 1) console.warn("[redispatchInvitation] failed status matched no row")
    await reportOp(service, {
      operation: "invitation", brokerageId: p.brokerageId, ok: false,
      subjectType: "user_invitation", subjectId: row.id, actorUserId: p.actorUserId, source: "ui",
      evidence: { email, role: row.user_type, door: "resend", dispatched: false }, error: dispatchError,
      tenantFacing: `the invitation email to ${email} could not be sent — try again, or check the address`,
    })
    return { ok: false, dispatched: false, status: "failed", error: `The invitation email could not be sent: ${dispatchError}` }
  }

  // THE SEAT IS WRITTEN BY THIS DOOR, NOT SEEDED FROM THE INVITE'S METADATA (wave 159, lane 159B — owner packet m1373). When the
  // first dispatch never created the auth user, THIS re-send creates it, and public.handle_new_auth_user seeds the users row. Until
  // m1373 that seed copied brokerage_id / user_type out of raw_user_meta_data — which the PUBLIC sign-up endpoint lets anyone choose,
  // so m1373 stops reading it there. inviteTenantMember already writes the row itself on this client right after its invite; the
  // re-send now does the same, from the invitation row and the caller's session tenant. It fills ONLY a tenantless, non-platform
  // row (the trigger's seed), so an account that already belongs to a tenant, or a platform staffer, is never moved; 0 rows is that
  // case and is not a failure. Before m1373 the seed already carries the tenant, so this matches 0 rows and changes nothing.
  if (invitedUserId) {
    const { error: seatErr } = await service.from("users")
      .update({ user_type: row.user_type, role: row.user_type, brokerage_id: p.brokerageId, team_id: row.team_id, updated_at: now })
      .eq("id", invitedUserId).is("brokerage_id", null).is("platform_role", null).select("id")
    if (seatErr) {
      await reportOp(service, {
        operation: "invitation", brokerageId: p.brokerageId, ok: false,
        subjectType: "user_invitation", subjectId: row.id, actorUserId: p.actorUserId, source: "ui",
        evidence: { email, role: row.user_type, door: "resend", dispatched: true, seat_written: false }, error: `seat write refused: ${seatErr.message}`,
        tenantFacing: `the invitation to ${email} was sent, but the member's account could not be attached to this workspace`,
      })
      return { ok: false, dispatched: true, status: null, error: `Sent, but the member's user row was refused: ${seatErr.message}` }
    }
  }

  // THE RELEASED SEAT COMES BACK (QZ35) — the gate above admitted it; counted, so a row that changed meanwhile is a failure.
  if (restoreUserId) {
    const { data: back, error: backErr } = await service.from("users").update({ status: "active", updated_at: now })
      .eq("id", restoreUserId).eq("brokerage_id", p.brokerageId).in("status", ["inactive", "suspended"]).select("id")
    if (backErr || (back ?? []).length !== 1) {
      return { ok: false, dispatched, status: null, error: `Sent, but the invitee's seat was not restored (${backErr ? backErr.message : "the update matched no row"}). Re-send again — it is safe to repeat.` }
    }
  }

  const expires = new Date(Date.now() + 7 * 86_400_000).toISOString()
  const { data: reopened, error: reopenErr } = await service.from("user_invitations")
    .update({ status: "pending", expires_at: expires, updated_at: now })
    .eq("id", row.id).eq("brokerage_id", p.brokerageId).select("id")
  const reopenedOk = !reopenErr && (reopened ?? []).length === 1
  await reportOp(service, {
    operation: "invitation", brokerageId: p.brokerageId, ok: reopenedOk,
    subjectType: "user_invitation", subjectId: row.id, actorUserId: p.actorUserId, source: "ui",
    evidence: { email, role: row.user_type, door: "resend", dispatched, mode: dispatched ? "invited" : alreadyRegistered ? "already_registered" : "unknown", reopened: reopenedOk },
    error: reopenErr ? `re-open refused: ${reopenErr.message}` : reopenedOk ? null : "re-open matched no row",
    tenantFacing: reopenedOk ? null : `the invitation to ${email} was sent but its row could not be re-opened`,
  })
  if (!reopenedOk) return { ok: false, dispatched, status: null, error: reopenErr ? `Sent, but the invitation row was not re-opened: ${reopenErr.message}` : "Sent, but the invitation row matched no row on this workspace" }
  return { ok: true, dispatched, status: "pending", note: dispatched ? "Invitation email sent; window re-opened for 7 days." : alreadyRegistered ? "That account already exists — no new email; they can sign in. Window re-opened for 7 days." : "Window re-opened for 7 days." }
}

// ─── inviteTenantMember ───────────────────────────────────────────────────────

export interface TenantMemberParams {
  brokerageId: string
  teamId?: string | null
  email: string
  firstName?: string
  lastName?: string
  userType: UserDomainRole
  /** The admin/broker/team_lead/superadmin who triggered this. */
  callerUserId: string
  redirectTo?: string
  /** Which door is adding the member — the recruiting door's outcomes route to the registered
   *  recruiting_manager (owner 2026-10-14); every other door to the declared owner. */
  door?: "tenant_invite" | "platform_console" | "recruiting"
  /** CLIENT SEAM: the verified client the whole command writes through (a proof's in-memory client).
   *  Never a request-body-derived client. Default: the service client. */
  client?: ReturnType<typeof createServiceClient>
}

export interface TenantMemberResult {
  success: boolean
  userId: string | null
  agentId: string | null
  error?: string
}

/**
 * Canonical path to provision a NON-owner member into a tenant — the single core both
 * the tenant-scoped invite (app/actions/admin/invite-user.ts) and superadmin-down
 * cross-tenant creation (app/actions/superadmin/tenant-users.ts) converge on. Callers
 * own authorization + brokerage/team resolution; this owns the identity-correct writes:
 * invite (auth user first, trigger seeds users with the auth id) → pin/enrich the users
 * row → track the invitation → merge any stale orphan email → role-aware domain records
 * (agents/onboarding/role). Same invariant as provisionTenantOwner: users.id === auth.id.
 */
export async function inviteTenantMember(params: TenantMemberParams): Promise<TenantMemberResult> {
  const service = params.client ?? createServiceClient()
  const email = params.email.trim().toLowerCase()
  const { brokerageId, callerUserId, userType } = params
  const door = params.door ?? "tenant_invite"
  const opOwner = door === "recruiting" ? "recruiting_manager" : null
  const teamId = params.teamId ?? null
  const firstName = params.firstName ?? ""
  const lastName = params.lastName ?? ""
  const redirectTo = params.redirectTo ?? invitationLandingUrl()

  const { authUserId: linked, orphanToMerge, refused: holderRefused } = await resolveEmailHolder(service, email)
  if (holderRefused) return { success: false, userId: null, agentId: null, error: holderRefused }
  let authUserId = linked

  // CROSS-TENANT CAPTURE GUARD.
  //
  // resolveEmailHolder searches users.email GLOBALLY — it has to, because that column is
  // unique across the platform and a stale holder would otherwise break the invite. But
  // when it returns an existing auth-linked user, the upsert below rewrites that row's
  // brokerage_id to the INVITER's. So a broker who typed the email of an agent at another
  // brokerage did not "invite" them — they moved them, silently, out of their tenant and
  // into their own, taking the agents/onboarding/RBAC provisioning with them. Every
  // broker, admin and team_lead with invite rights could do it knowing only an email.
  //
  // An invite may legitimately RE-invite someone already in this brokerage (idempotent),
  // and a superadmin may legitimately move a user between tenants — that is what the
  // superadmin tenant-users path is for. Anything else is refused.
  if (authUserId) {
    const { data: holder } = await service
      .from("users")
      .select("brokerage_id")
      .eq("id", authUserId)
      .maybeSingle()
    const holderBrokerageId = (holder as { brokerage_id?: string | null } | null)?.brokerage_id ?? null

    if (holderBrokerageId && holderBrokerageId !== brokerageId) {
      const { data: caller } = await service
        .from("users")
        .select("user_type, platform_role")
        .eq("id", callerUserId)
        .maybeSingle()
      const callerType = (caller as { user_type?: string | null } | null)?.user_type ?? ""
      const callerPlatformRole = (caller as { platform_role?: string | null } | null)?.platform_role ?? ""
      const isSuperadmin = isPlatformSuperadminIdentity(callerType, callerPlatformRole)

      if (!isSuperadmin) {
        return {
          success: false,
          userId: null,
          agentId: null,
          error:
            "That email already belongs to a user at another brokerage. They must leave it before they can be invited here.",
        }
      }
    }
  }

  // TEAM LEAKAGE GUARD (wave 140F). `teamId` arrives from the DOOR's request
  // body on both callers (app/actions/admin/invite-user.ts passes params.teamId
  // through for every non-team_lead caller; the god console passes it verbatim)
  // and was written to users.team_id, agents.team_id and
  // user_role_assignments.team_id with no check that the team belongs to THIS
  // tenant. A broker who knew another brokerage's team id could seat a member
  // on that team — and every team-scoped read (lib/teams/team-scope.ts,
  // lead-visibility's team scope) would then show them that team's board. The
  // one check lives here, where both doors converge, and it FAILS CLOSED: a
  // refused read is not "no such team", it is "could not verify", and no seat
  // is minted on it.
  if (teamId) {
    const { data: team, error: teamErr } = await service
      .from("teams")
      .select("id")
      .eq("id", teamId)
      .eq("brokerage_id", brokerageId)
      .is("deleted_at", null)
      .maybeSingle()
    if (teamErr) {
      return { success: false, userId: null, agentId: null, error: `The team could not be verified (${teamErr.message}); nobody was invited.` }
    }
    if (!team) {
      return { success: false, userId: null, agentId: null, error: "That team is not part of this workspace. Pick one of this workspace's teams, or invite without a team." }
    }
  }

  // THE INVITATION DISPATCH (wave 141B — owner: "Invitations dispatch immediately after a successful valid
  // creation"): the auth invite email is attempted IN THIS REQUEST and its result is READ. A refused
  // dispatch is EVIDENCED (lifecycle_events), ROUTED to the owning manager, left visible to the admin as a
  // FAILED invitation (user_invitations, m779) and returned as the failure it is — never a success.
  let dispatched = false
  if (!authUserId) {
    let dispatchError: string | null = null
    try {
      const { data, error } = await service.auth.admin.inviteUserByEmail(email, {
        data: { first_name: firstName, last_name: lastName, user_type: userType, brokerage_id: brokerageId, team_id: teamId },
        redirectTo,
      })
      authUserId = data?.user?.id ?? null
      if (authUserId) dispatched = true
      else if (error && !isAlreadyRegisteredAuthError(error)) dispatchError = error.message
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "invite failed"
      if (!isAlreadyRegisteredAuthError(err)) dispatchError = msg
    }
    if (dispatchError) {
      await recordInviteDispatchFailure(service, { brokerageId, teamId, callerUserId, email, userType, firstName, lastName, error: dispatchError, owner: opOwner, door })
      return { success: false, userId: null, agentId: null, error: dispatchError }
    }
    if (!authUserId) {
      try { const { data } = await service.auth.admin.listUsers(); authUserId = data?.users?.find((u) => u.email?.toLowerCase() === email)?.id ?? null } catch { /* best-effort */ }
    }
  }
  if (!authUserId) return { success: false, userId: null, agentId: null, error: "Could not resolve auth user id after invite" }
  await reportOp(service, {
    operation: "invitation", brokerageId, ok: true, subjectType: "user", subjectId: authUserId, actorUserId: callerUserId, source: "ui", owner: opOwner,
    evidence: { email, role: userType, door, dispatched, mode: dispatched ? "invited" : linked ? "existing_auth_user" : "already_registered" },
  })

  // READ (lane 87E, swallowed-refusal census): this row carries the invitee's
  // tenant and role. Refused, the member existed with no brokerage and no
  // user_type while the invite reported success and provisioned domain rows
  // against it.
  const { error: memberRowErr } = await service.from("users").upsert(
    {
      id:           authUserId,
      email,
      first_name:   firstName || null,
      last_name:    lastName || null,
      user_type:    userType,
      role:         userType,
      brokerage_id: brokerageId,
      team_id:      teamId,
      is_contact:   false,
      created_by:   callerUserId,
      updated_at:   new Date().toISOString(),
    },
    { onConflict: "id" }
  )
  if (memberRowErr) {
    return { success: false, userId: authUserId, agentId: null, error: `The invite was sent, but the member's user row was refused: ${memberRowErr.message}` }
  }

  // IMMEDIATE POST-CONDITION (wave 141B — user_creation): RE-READ the users row the upsert claims, ON THIS
  // TENANT, with the type it wrote. A resolved write is not a verified row (CLAUDE.md §3); a mismatch is
  // evidenced, routed to the owning manager now, and returned as the failure it is.
  {
    const { verifyUserRow } = await import("./immediate-operations")
    const verified = await verifyUserRow(service, { userId: authUserId, brokerageId, userType })
    await reportOp(service, {
      operation: "user_creation", brokerageId, ok: verified.ok, subjectType: "user", subjectId: authUserId, actorUserId: callerUserId, source: "ui", owner: opOwner,
      evidence: { email, role: userType, door, ...verified.evidence }, error: verified.error,
      tenantFacing: verified.ok ? null : `${email}'s user record did not verify on this workspace`,
    })
    if (!verified.ok) {
      return { success: false, userId: authUserId, agentId: null, error: `The invite was sent, but ${email}'s user record did not verify on this workspace: ${verified.error}. Retry the invite — it is idempotent.` }
    }
  }

  try {
    // pass 10: the only unique on user_invitations is a PARTIAL EXPRESSION
    // index — (brokerage_id, lower(email)) WHERE status='pending' — which a
    // plain onConflict string cannot target, so the old upsert errored every
    // time. The rule it encodes (one PENDING invite per brokerage+email) is
    // enforced with an explicit find-pending → update-or-insert. A prior FAILED
    // dispatch row (wave 141B) is adopted by the retry, never doubled.
    const invitePayload = { brokerage_id: brokerageId, team_id: teamId, invited_by: callerUserId, email, user_type: userType, first_name: firstName, last_name: lastName, status: "pending" }
    const { data: pending } = await service.from("user_invitations")
      .select("id").eq("brokerage_id", brokerageId).ilike("email", email).in("status", ["pending", "failed"]).limit(1).maybeSingle()
    // The catch below only ever saw a THROW; supabase-js RESOLVES a refusal, so
    // the ledger write's error is read here and warned the same way (lane 87E).
    const { error: inviteLedgerErr } = pending
      ? await service.from("user_invitations").update({ ...invitePayload, updated_at: new Date().toISOString() }).eq("id", pending.id)
      : await service.from("user_invitations").insert(invitePayload)
    if (inviteLedgerErr) console.warn("[inviteTenantMember] invitation write refused:", inviteLedgerErr.message)
  } catch (err) { console.warn("[inviteTenantMember] invitation write failed:", (err as any)?.message) }

  await mergeOrphan(service, orphanToMerge, authUserId)

  const domain = await createOrRepairUserDomainRecords({
    userId: authUserId, email, firstName, lastName, userType, brokerageId, teamId, callerUserId,
  })

  // ORPHAN USER / MISSING ROLE (wave 140F). The result of the ONE provisioning
  // brain was dropped here: a refused role grant (or a refused agents row behind
  // it) left a users row with a tenant and a type but no RBAC grant and no
  // agent record — exactly the shape measured live (10 tenant users with no
  // grant, 4 seat-role users with no agents row) — while this reported success
  // and the door emitted USER_INVITED. The invite email has gone out, so this
  // is not rolled back; it is REPORTED, and the retry is idempotent
  // (users/agents/grants are all keyed, see createOrRepairUserDomainRecords).
  // IMMEDIATE POST-CONDITION (wave 141B — seat_provisioning): the one provisioning brain's own result IS
  // the re-read (it reads back the agents / commission / onboarding / grant rows it keys on). Evidenced
  // on success and failure; a failure is routed to the owning manager now (the readiness `seats` /
  // `adminUser` checks re-verify and repair through repair_user_records) and returned as a failure.
  await reportOp(service, {
    operation: "seat_provisioning", brokerageId, ok: domain.success, subjectType: "user", subjectId: authUserId, actorUserId: callerUserId, source: "ui", owner: opOwner,
    evidence: { email, role: userType, door, agentId: domain.agentId, coordinatorId: domain.coordinatorId, created: domain.domainRecordsCreated },
    error: domain.success ? null : domain.error ?? "domain records refused",
    tenantFacing: domain.success ? null : `${email}'s workspace records were not completed — the OS is repairing them`,
  })
  if (!domain.success) {
    return {
      success: false,
      userId: authUserId,
      agentId: domain.agentId,
      error: `${email} was invited, but their workspace records were not completed (${domain.error ?? "unknown refusal"}). Retry the invite — it is idempotent — or run the workspace readiness repair.`,
    }
  }

  return { success: true, userId: authUserId, agentId: domain.agentId }
}

// ─── provisionTenantOwner ─────────────────────────────────────────────────────

export type CanonicalTier = "solo_agent" | "team" | "brokerage" | "multi_location"

export interface TenantOwnerParams {
  email: string
  firstName: string
  lastName: string
  brokerageId: string
  brokerageName: string
  tier: CanonicalTier
  /** Post-invite landing (e.g. /auth/callback?next=/dashboard/onboarding). Undefined when no public origin is known
   *  (bare dev) — the auth provider then uses the project's configured Site URL (invitationLandingUrl, wave 143G). */
  redirectTo?: string
  /** The staff/superadmin who triggered provisioning; null for self-serve signup. */
  callerUserId?: string | null
}

export interface TenantOwnerResult {
  success: boolean
  userId: string | null
  agentId: string | null
  teamId: string | null
  inviteSent: boolean
  inviteError?: string
  error?: string
}

/**
 * Canonical tenant-OWNER provisioning — the single path both self-serve signup
 * (app/actions/auth/signup-brokerage.ts) and superadmin provisioning
 * (app/actions/admin/create-subscriber.ts) converge on, so they can never drift.
 *
 * THE INVARIANT the whole app depends on: public.users.id === auth.users.id
 * (get-agent-context, every RLS auth.uid() policy, the agents.user_id → users.id FK).
 * The only way to satisfy it is to let the AUTH user exist FIRST — the
 * on_auth_user_created trigger then seeds public.users with the auth id — and pin
 * that id on every subsequent write. Pre-inserting a public.users row (random id)
 * BEFORE the invite both orphans the profile AND collides with the trigger on the
 * email-unique constraint, silently rolling back auth-user creation so the owner
 * can never log in. This helper does it in the proven order and is tier-aware:
 *   • invite → auth user + trigger-seeded users row (correct id)
 *   • pin/enrich the users row (id, name, admin role, brokerage)
 *   • team tier → create the teams row + link the owner as its lead
 *   • tier-aware domain records — a solo/team owner gets an agents row (+ commission
 *     + onboarding + role assignment); a brokerage/multi owner is a pure admin.
 */
export async function provisionTenantOwner(params: TenantOwnerParams): Promise<TenantOwnerResult> {
  const service = createServiceClient()
  const { firstName, lastName, brokerageId, brokerageName, tier, redirectTo } = params
  const callerUserId = params.callerUserId ?? null
  const email = params.email.trim().toLowerCase()

  // 1. Resolve the email holder: reuse a REAL auth-linked user (idempotent re-run) or
  //    free a stale ORPHAN email (failed pre-invite / seed) so the trigger can create
  //    the canonical row; the orphan's children are merged onto the auth id afterwards.
  const { authUserId: linkedId, orphanToMerge, refused: holderRefused } = await resolveEmailHolder(service, email)
  if (holderRefused) return { success: false, userId: null, agentId: null, teamId: null, inviteSent: false, error: holderRefused }

  // SEATS — the owner is the tenant's FIRST seat, and on a brand-new tenant this
  // is a no-op (0 in use, 2 available on the smallest plan). It is here for the
  // two cases where it is not: this helper takes an EXISTING brokerageId (both
  // callers create the row first), so re-running it against a live tenant, or
  // superadmin create-subscriber pointed at one, would otherwise seat another
  // admin with nothing counting. An idempotent re-run for the SAME owner passes
  // through `already_seated` on their linked id rather than being charged twice.
  // Same gate as every other add path; FAILS CLOSED (lib/kernel/seat-usage.ts).
  {
    const verdict = await seatGate(service, brokerageId, "admin", { subjectUserId: linkedId })
    if (!verdict.allowed) {
      return {
        success: false, userId: null, agentId: null, teamId: null, inviteSent: false,
        error: verdict.message ?? "Seat limit reached for this workspace.",
      }
    }
  }

  let authUserId: string | null = linkedId
  let inviteSent = false
  let inviteError: string | undefined

  // 2. Create the auth user FIRST. The trigger seeds public.users with the auth
  //    id from this metadata; we never pre-insert (that is the collision bug).
  // THE OWNER'S INVITATION DISPATCH (wave 141B): attempted in THIS request, result READ; a refused
  // dispatch is evidenced + routed (platform-visible: the tenant's creation is a platform concern) and
  // returned as the failure it is.
  if (!authUserId) {
    let dispatchError: string | null = null
    try {
      const { data: inviteData, error: inviteErr } = await service.auth.admin.inviteUserByEmail(email, {
        data: { first_name: firstName, last_name: lastName, brokerage_id: brokerageId, user_type: "admin" },
        redirectTo,
      })
      authUserId = inviteData?.user?.id ?? null
      if (authUserId) {
        inviteSent = true
      } else if (inviteErr && !isAlreadyRegisteredAuthError(inviteErr)) {
        dispatchError = inviteErr.message
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "invite failed"
      if (!isAlreadyRegisteredAuthError(err)) dispatchError = msg
      else inviteError = msg
    }
    if (dispatchError) {
      await reportOp(service, {
        operation: "invitation", brokerageId, ok: false, subjectType: "brokerage", subjectId: brokerageId, actorUserId: callerUserId, source: "system", platformVisible: true,
        evidence: { email, role: "admin", door: "tenant_owner", dispatched: false }, error: dispatchError,
        tenantFacing: "the owner's invitation email could not be sent",
      })
      return { success: false, userId: null, agentId: null, teamId: null, inviteSent: false, inviteError: dispatchError, error: `Invite failed: ${dispatchError}` }
    }
  }

  // 2b. "Already registered" in auth but no users row yet → recover the auth id.
  if (!authUserId) {
    try {
      const { data: list } = await service.auth.admin.listUsers()
      authUserId = list?.users?.find((u) => u.email?.toLowerCase() === email)?.id ?? null
    } catch { /* best-effort */ }
  }
  if (!authUserId) {
    return { success: false, userId: null, agentId: null, teamId: null, inviteSent, inviteError, error: "Could not resolve auth user id after invite" }
  }
  await reportOp(service, {
    operation: "invitation", brokerageId, ok: true, subjectType: "user", subjectId: authUserId, actorUserId: callerUserId, source: "system", platformVisible: true,
    evidence: { email, role: "admin", door: "tenant_owner", dispatched: inviteSent, mode: inviteSent ? "invited" : linkedId ? "existing_auth_user" : "already_registered" },
  })

  // 3. Pin/enrich the public.users row (trigger created it; guarantee id + fields).
  // THE OWNER'S SEAT. A refused pin used to proceed to team + domain records for
  // a users row that never took its admin type / tenant — return the refusal.
  const { error: ownerPinErr } = await service.from("users").upsert(
    {
      id:           authUserId,
      email,
      first_name:   firstName,
      last_name:    lastName,
      user_type:    "admin",
      role:         "admin",
      brokerage_id: brokerageId,
      is_contact:   false,
      updated_at:   new Date().toISOString(),
    },
    { onConflict: "id" }
  )
  if (ownerPinErr) {
    return { success: false, userId: authUserId, agentId: null, teamId: null, inviteSent, inviteError, error: `Owner seat not recorded: ${ownerPinErr.message}` }
  }

  // 3b. Merge any freed orphan email's children onto the canonical auth-id row.
  await mergeOrphan(service, orphanToMerge, authUserId)

  // 4. Team tier → the team must exist (team = team_lead + teams row) so invited
  //    agents can be attached. Idempotent: reuse the brokerage's first live team.
  let teamId: string | null = null
  // ONE VOCABULARY (§6, wave 26): `ownerNeedsTeamRow(tier)`
  // (tenant-provisioning-spec.ts:36) is the declared answer to "does this tier
  // require a teams row"; the inline `tier === "team"` was a second copy of it
  // sitting in the provisioning path the spec module exists to describe.
  if (ownerNeedsTeamRow(tier)) {
    const { data: existingTeam } = await service
      .from("teams").select("id").eq("brokerage_id", brokerageId).is("deleted_at", null)
      .order("created_at", { ascending: true }).limit(1).maybeSingle()
    if (existingTeam) {
      teamId = existingTeam.id
    } else {
      const { data: place, error: placeErr } = await service.from("brokerages").select("state, license_state").eq("id", brokerageId).maybeSingle()
      if (placeErr) console.warn(`[users] owner team state read refused (${placeErr.message}); no state team-name rule was applied`)
      const { data: newTeam, error: newTeamErr } = await service.from("teams")
        .insert({ name: ownerTeamName(brokerageName, [place?.license_state, place?.state]), brokerage_id: brokerageId, team_lead_id: authUserId })
        .select("id").maybeSingle()
      if (newTeamErr) {
        return { success: false, userId: authUserId, agentId: null, teamId: null, inviteSent, inviteError, error: `Team tier requires a team, and it was refused: ${newTeamErr.message}` }
      }
      teamId = newTeam?.id ?? null
    }
    if (teamId) {
      const { error: teamAnchorErr } = await service.from("users").update({ team_id: teamId }).eq("id", authUserId)
      if (teamAnchorErr) {
        return { success: false, userId: authUserId, agentId: null, teamId, inviteSent, inviteError, error: `Owner could not be anchored to team ${teamId}: ${teamAnchorErr.message}` }
      }
    }
  }

  // 5. Tier-aware domain records — agents row for a solo/team owner, onboarding,
  //    role assignment. Reuses the ONE provisioning brain (also used by invite).
  const domain = await createOrRepairUserDomainRecords({
    userId:       authUserId,
    email,
    firstName,
    lastName,
    userType:     "admin",
    brokerageId,
    teamId,
    tier,
    callerUserId: callerUserId ?? authUserId,
  })

  return { success: true, userId: authUserId, agentId: domain.agentId, teamId, inviteSent, inviteError }
}

// ─── emitUserProvisionedEvent (internal) ─────────────────────────────────────

/**
 * Writes a lifecycle_events row for any user provisioning event.
 * Matches the lifecycle_events schema: entity_type, entity_id, event_type, actor_user_id, brokerage_id, metadata.
 */
export async function emitUserProvisionedEvent(params: {
  userId: string
  userType: string
  brokerageId: string | null
  callerUserId: string
  eventType: KernelEvent
  metadata?: Record<string, unknown>
}): Promise<void> {
  const service = createServiceClient()

  // DECLARED allowed-to-fail, on the SERVICE client → sentinelWrite (the
  // wrapper-choice rule in scripts/silent-write-guard.ts): the provisioning it
  // records has already happened, so a lost audit row is ledgered for the repair
  // digest rather than dropped (lane 87E, swallowed-refusal census).
  await sentinelWrite(service, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      entityType:   "user",
      entityId:     params.userId,
      event:    params.eventType,
      actorUserId: params.callerUserId,
      brokerageId:  params.brokerageId,
      metadata:      params.metadata ?? {},
      createdAt:    new Date().toISOString(),
      // A SEAT CHANGE FANS OUT (wave 154, lane 154A3, directive A7.1 "Organization and membership"): USER_ROLE_CHANGED and
      // USER_TEAM_ASSIGNED reach lib/kernel/event-reactor.ts, whose branch rechecks that user's queued work
      // (lib/kernel/authority-reactions.ts reactToMembershipChange). Every other provisioning event stays an audit echo.
      auditOnly: params.eventType !== KernelEvent.USER_ROLE_CHANGED && params.eventType !== KernelEvent.USER_TEAM_ASSIGNED,
    }).then(k.asWriteResult)), {
    table: "lifecycle_events",
    flow: "user_provisioning_audit",
    brokerageId: params.brokerageId,
    reason: "the provisioning it records has already been written",
  })
}

// ─── THE SEAT AN INVITATION HOLDS (wave 159 round QZ, lane QC1 — gate QZ35) ───────────────────────────────────────────────
//
// An invitation seats the invitee the moment it is sent: inviteTenantMember writes the users row (this tenant, the invited
// type, status active) and resolveSeatUsage counts it. Two doors did not follow that through:
//   · REVOKING the invitation (app/actions/admin/invitations.ts revokeInvitationAction) flipped the invitation to `revoked` and
//     left the users row working, so the plan went on billing a seat for someone who was told not to come;
//   · RE-SENDING it (redispatchInvitation below) could create the seat again — the first dispatch never made the auth user, or
//     the invitee's seat had been released — without asking the seat gate.
// invitationSeatHolder is the ONE read both doors use; releaseInvitationSeat is the revoke half (status → inactive, counted,
// and the invitee's office / team placements end); the re-send half is the seat gate inside redispatchInvitation.
//
// WHO MAY LOSE THE SEAT: only an invitee who NEVER JOINED — no accepted invitation for that email in this tenant, and an auth
// account that has never signed in. A member who joined is removed by revokeMemberAccess (app/actions/admin/update-user.ts),
// never by revoking a stray invitation. When whether they signed in cannot be read, the seat is KEPT and the caller says so:
// releasing a working member's seat by mistake locks them out; keeping an invitee's seat is visible on the hub and repairable.

interface InvitationSeatHolder {
  ok: true
  /** users.id of the invitee's row in this tenant (removed rows excluded), or null when none exists yet. */
  userId: string | null
  status: string | null
  /** The row holds a working seat status (holdsWorkingSeatStatus) — the count may bill it. */
  working: boolean
  /** Accepted an invitation here, or signed in at least once. */
  joined: boolean
  /** Whether they ever signed in could not be read (no auth record, or the read was refused). */
  joinedUnknown: boolean
  /** Another invitation for the same email is still pending in this tenant (the seat is still promised). */
  otherPending: boolean
}

async function invitationSeatHolder(
  service: ReturnType<typeof createServiceClient>,
  p: { brokerageId: string; email: string; invitationId: string },
): Promise<InvitationSeatHolder | { ok: false; error: string }> {
  const email = String(p.email ?? "").trim().toLowerCase()
  if (!email) return { ok: true, userId: null, status: null, working: false, joined: false, joinedUnknown: false, otherPending: false }
  // Case-insensitive on read (a stored address may carry capitals), then EXACT in code — `_` is a LIKE wildcard, and a seat must
  // never be read off a neighbor whose address differs by one character.
  const [usersRes, invitesRes] = await Promise.all([
    service.from("users").select("id, email, status, deleted_at").eq("brokerage_id", p.brokerageId).ilike("email", email),
    service.from("user_invitations").select("id, email, status").eq("brokerage_id", p.brokerageId).ilike("email", email),
  ])
  if (usersRes.error) return { ok: false, error: `the invitee's account could not be read (${usersRes.error.message})` }
  if (invitesRes.error) return { ok: false, error: `the invitee's invitations could not be read (${invitesRes.error.message})` }
  const same = (e: unknown) => String(e ?? "").trim().toLowerCase() === email
  const row = ((usersRes.data ?? []) as Array<{ id: string; email: string | null; status: string | null; deleted_at: string | null }>).find((r) => same(r.email) && !r.deleted_at) ?? null
  const invites = ((invitesRes.data ?? []) as Array<{ id: string; email: string | null; status: string | null }>).filter((i) => same(i.email))
  const accepted = invites.some((i) => i.status === "accepted")
  const otherPending = invites.some((i) => i.status === "pending" && i.id !== p.invitationId)
  let signedIn: boolean | null = null
  if (row && !accepted) {
    try {
      const { data, error } = await service.auth.admin.getUserById(row.id)
      const user = (data as { user?: { last_sign_in_at?: string | null } | null } | null)?.user ?? null
      if (!error && user) signedIn = !!user.last_sign_in_at
    } catch { signedIn = null }
  }
  return {
    ok: true, userId: row?.id ?? null, status: row?.status ?? null, working: row ? holdsWorkingSeatStatus(row) : false,
    joined: accepted || signedIn === true, joinedUnknown: !!row && !accepted && signedIn === null, otherPending,
  }
}

export type InvitationSeatRelease =
  | { ok: true; releasedUserId: string; why: "released" }
  | { ok: true; releasedUserId: null; why: "no_seat_held" | "member_joined" | "still_invited" | "sign_in_unknown" }
  | { ok: false; error: string }

/** The revoke half: free the seat a REVOKED invitation held. Call it after the invitation is revoked; safe to repeat. */
export async function releaseInvitationSeat(
  service: ReturnType<typeof createServiceClient>,
  p: { brokerageId: string; invitationId: string; actorUserId: string },
): Promise<InvitationSeatRelease> {
  const { data: inv, error: invErr } = await service.from("user_invitations").select("id, email, status")
    .eq("id", p.invitationId).eq("brokerage_id", p.brokerageId).maybeSingle()
  if (invErr) return { ok: false, error: `the invitation could not be read (${invErr.message})` }
  if (!inv) return { ok: false, error: "Invitation not found in your workspace" }
  const h = await invitationSeatHolder(service, { brokerageId: p.brokerageId, email: String((inv as { email?: string | null }).email ?? ""), invitationId: p.invitationId })
  if (!h.ok) return h
  if (!h.userId || !h.working) return { ok: true, releasedUserId: null, why: "no_seat_held" }
  if (h.joined) return { ok: true, releasedUserId: null, why: "member_joined" }
  if (h.otherPending) return { ok: true, releasedUserId: null, why: "still_invited" }
  if (h.joinedUnknown) return { ok: true, releasedUserId: null, why: "sign_in_unknown" }
  // Compare-and-set on the status just read (a NULL status — the column's default not yet applied — is matched as NULL).
  const releasedAt = new Date().toISOString()
  const { data: up, error: upErr } = h.status === null
    ? await service.from("users").update({ status: "inactive", updated_at: releasedAt }).eq("id", h.userId).eq("brokerage_id", p.brokerageId).is("status", null).select("id")
    : await service.from("users").update({ status: "inactive", updated_at: releasedAt }).eq("id", h.userId).eq("brokerage_id", p.brokerageId).eq("status", h.status).select("id")
  if (upErr) return { ok: false, error: `the invitee's seat was not released (${upErr.message})` }
  if ((up ?? []).length !== 1) return { ok: false, error: "the invitee's seat was not released (the update matched no row — it changed meanwhile; try again)" }
  const { revokeScopeMemberships } = await import("./tenant-creation")
  const rev = await revokeScopeMemberships(service, { brokerageId: p.brokerageId, userId: h.userId, actorUserId: p.actorUserId, scopes: ["tenant", "location", "team"], evidence: { via: "releaseInvitationSeat", invitation_id: p.invitationId } })
  if (!rev.ok) return { ok: false, error: `the seat was released, but the invitee's office and team placements were not all ended (${rev.error}) — revoke again; it is safe to repeat` }
  return { ok: true, releasedUserId: h.userId, why: "released" }
}

/** Words for the revoke door — what happened to the seat, in one sentence (null when nothing needs saying). */
export function invitationSeatReleaseNote(r: InvitationSeatRelease): string | null {
  if (!r.ok) return null
  if (r.why === "released") return "Invitation revoked — the seat it held is free again."
  if (r.why === "member_joined") return "Invitation revoked. This person already joined, so their seat stays — remove their access from Business administration to free it."
  if (r.why === "still_invited") return "Invitation revoked. Another invitation to the same person is still pending, so the seat stays held."
  if (r.why === "sign_in_unknown") return "Invitation revoked, but whether this person ever signed in could not be confirmed, so their seat was kept — remove their access from Business administration to free it."
  return null
}
