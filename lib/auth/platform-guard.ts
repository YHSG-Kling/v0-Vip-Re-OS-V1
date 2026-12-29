// lib/auth/platform-guard.ts
// ─────────────────────────────────────────────────────────────────────────────
// ONE centralized platform-staff authorization gate. The god-console actions had each
// copy-pasted their own requireSuperadmin/requireStaff with inconsistent rules (some
// read platform_role, some didn't; some admitted 'support', some didn't). These two
// helpers are the single source of truth:
//   • requireSuperadmin   — superadmin only (destructive platform configuration)
//   • requirePlatformStaff — superadmin OR support (read / assist)
// Both read BOTH identity columns (user_type AND platform_role) so the dual-source can
// never drift a decision. Authorization always reflects the REAL signed-in actor — an
// impersonating staff member is still staff here (the impersonation grant governs which
// TENANT they act on, never whether they are staff).
// Also here (wave 159 round QZ, lane QP): requirePlatformCapability is the ONE capability gate (with the override layer;
// lib/platform/require-capability.ts merged onto it and deleted), requirePlatformStepUp (a fresh session for a sensitive
// write), and requireTenantSupportGrant (every door on the support view reads and writes under a recorded grant).

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { headers } from "next/headers"
import {
  isPlatformSuperadminIdentity,
  isPlatformStaffRole,
  resolvePlatformRoleIdentity,
  platformStaffCan,
  platformStaffTenantRefusal,
  decidePlatformStepUp,
  type PlatformCapability,
} from "@/lib/platform/platform-staff-roster"
import { loadCapabilityOverrides, mergeCapability } from "@/lib/platform/capability-overrides"
import { TENANT_ACCESS_ACTIONS, loadTenantAccessGrant, recordTenantAccessEntry } from "@/lib/platform/impersonation"

export type PlatformGuardResult =
  | { ok: true; userId: string; email: string; role: string }
  | { ok: false; error: string }

async function loadCaller(): Promise<{ userId: string; email: string; userType: string | null; platformRole: string | null } | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase
    .from("users")
    .select("user_type, platform_role, email")
    .eq("id", user.id)
    .maybeSingle()
  return {
    userId: user.id,
    email: (data as any)?.email ?? user.email ?? "",
    userType: (data as any)?.user_type ?? null,
    platformRole: (data as any)?.platform_role ?? null,
  }
}

/**
 * ANY platform staff role — the FULL 4-role roster (superadmin/admin/
 * marketing/support), matching the capability map the pages gate on.
 *
 * ROUND-19 PARITY FIX: this used to accept only superadmin+support, which
 * bounced platform 'admin' and 'marketing' out of the god console BEFORE any
 * capability check ran — two documented staff roles were unreachable.
 *
 * IDENTITY-CLASS RULE: 'admin' is ALSO a tenant user_type, so the roster is
 * matched ONLY against platform_role. user_type does not participate at all
 * (owner ruling 2026-10-14: the legacy 'superadmin' marker is no longer an arm —
 * never fall a user_type back to a platform role) — a tenant admin can never
 * become platform staff here.
 *
 * TOMBSTONE (ruling 1, 2026-08-24): the "which staff role is this" derivation was
 * written out here as
 *     const legacySuperadmin = c.userType === "superadmin"
 *     const rosterRole = isPlatformStaffRole(c.platformRole) ? c.platformRole : null
 *     … role: rosterRole ?? "superadmin"
 * — the same three lines as lib/platform/require-capability.ts and eleven
 * app/actions/superadmin/* gates. Survivor:
 * lib/platform/platform-staff-roster.ts:resolvePlatformRoleIdentity.
 *
 * ONE CASE CHANGES, AND IT IS THE ONE THE OWNER FLAGGED. The old pair admitted a
 * row that was BOTH platform_role='ai_isa_system' AND user_type='superadmin' —
 * `rosterRole` was null so the legacy arm carried it, and it came back with
 * role='superadmin', i.e. total control for a service account. The database's
 * users_isa_actor_shape_check forbids that combination today, so this is not a
 * live hole; the survivor refuses it structurally so it can never become one.
 */
export async function requirePlatformStaff(): Promise<PlatformGuardResult> {
  const c = await loadCaller()
  if (!c) return { ok: false, error: "Unauthenticated" }
  const role = resolvePlatformRoleIdentity(c.userType, c.platformRole)
  if (!role) {
    return { ok: false, error: "Forbidden — platform staff only" }
  }
  return { ok: true, userId: c.userId, email: c.email, role }
}

/**
 * superadmin ONLY — destructive platform configuration, and by the owner's ruling
 * ("a global/platform/os user has total control over the complete os system") the
 * highest-authority gate in the product.
 *
 * TOMBSTONE (ruling 1, 2026-08-24): the body used to re-spell the test inline —
 *     if (c.userType !== "superadmin" && c.platformRole !== "superadmin")
 * which is the same sentence lib/kernel/api-auth.ts:requireSuperadminAuth,
 * lib/kernel/global-settings.ts and lib/auth/require-brokerage-admin.ts each wrote
 * out separately. Survivor:
 * lib/platform/platform-staff-roster.ts:isPlatformSuperadminIdentity.
 * That survivor also refuses the `ai_isa_system` service accounts explicitly; the
 * inline spelling only refused them by accident of string inequality.
 */
export async function requireSuperadmin(): Promise<PlatformGuardResult> {
  const c = await loadCaller()
  if (!c) return { ok: false, error: "Unauthenticated" }
  if (!isPlatformSuperadminIdentity(c.userType, c.platformRole)) {
    return { ok: false, error: "Forbidden — superadmin only" }
  }
  return { ok: true, userId: c.userId, email: c.email, role: "superadmin" }
}

/**
 * Resolve the caller's platform role from a users ROW. A row-shaped ADAPTER, not a second definition: the rule lives in
 * exactly one place, lib/platform/platform-staff-roster.ts:resolvePlatformRoleIdentity (ruling 1, 2026-08-24). A service
 * account (platform_role 'ai_isa_system') answers null, which is the honest answer to "which STAFF role is this?".
 * Moved here from lib/platform/require-capability.ts (wave 159 round QZ, lane QP) — see the tombstone on
 * requirePlatformCapability below.
 */
export function resolvePlatformRole(profile: { user_type?: string | null; platform_role?: string | null } | null): string | null {
  if (!profile) return null
  return resolvePlatformRoleIdentity(profile.user_type, profile.platform_role)
}

/**
 * The capability gate's answer. Both arms carry who asked (userId, role) so a page can say WHY it refused; `access` is the
 * effective level ('write' unless a superadmin override downgraded this role×capability to 'read').
 * HONESTY NOTE: 'read' is SURFACED so pages can render read-only banners; a mutation opts in to enforcing it with
 * { requireWrite: true }.
 */
export type CapabilityGate =
  | { ok: true; userId: string; email: string; role: string; access: "read" | "write"; error?: undefined }
  | { ok: false; userId: string | null; role: string | null; access?: "read" | "write"; email?: undefined; error: string }

/**
 * Session → platform staff role → `platformStaffCan(role, capability)`, merged with the superadmin-edited override layer
 * (lib/platform/capability-overrides.ts: GRANT, REVOKE, or downgrade write→read per role×capability). ONE gate for "may this
 * caller use platform capability X", parameterised on the capability instead of restated per-capability. superadmin is '*'
 * and NEVER overridable — it short-circuits before the override layer is consulted (the table's role CHECK excludes it too).
 *
 * Survivor for THREE byte-identical private `requireProviders` copies (SAME
 * BODY census round 3, 2026-09-09) — each hardcoding `"providers"`:
 *   app/actions/superadmin/a2p-verify.ts:18, app/actions/superadmin/platform-reception.ts:17,
 *   app/dashboard/superadmin/a2p/actions.ts:19
 * Each is now `requirePlatformCapability("providers")` at the call site (via
 * the `requireProviders` convenience export below), so a fourth "providers"
 * gate has one function to import instead of a fourth body to paste.
 *
 * TOMBSTONE (wave 159 round QZ, lane QP — orphan doctrine §1, law 2 "one canonical path"): lib/platform/require-capability.ts
 * is DELETED. It carried a SECOND requirePlatformCapability with the same name and question as this one, and the two had
 * drifted: that copy consulted the override layer, honoured { requireWrite } and reported role/access, while this one did
 * none of the three — so a capability REVOKED for a role by a superadmin still opened every door gated here. What the
 * survivor lacked was merged ONTO it first (the override merge, the superadmin short-circuit, requireWrite, role and access
 * on both arms, the resolvePlatformRole adapter and the CapabilityGate type); then every caller was repointed and the
 * duplicate removed. Survivor: lib/auth/platform-guard.ts:requirePlatformCapability (this function).
 */
export async function requirePlatformCapability(
  capability: PlatformCapability,
  opts: { requireWrite?: boolean } = {},
): Promise<CapabilityGate> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, userId: null, role: null, error: "Unauthenticated" }
  const { data, error } = await supabase.from("users").select("user_type, platform_role, email").eq("id", user.id).maybeSingle()
  if (error) return { ok: false, userId: user.id, role: null, error: "Your platform account could not be read, so nothing was opened." }
  const row = data as { user_type?: string | null; platform_role?: string | null; email?: string | null } | null
  const role = resolvePlatformRole(row)
  const email = row?.email ?? user.email ?? ""
  const refused = `Forbidden — requires platform '${capability}' capability`
  if (!isPlatformStaffRole(role)) return { ok: false, userId: user.id, role, error: refused }
  // HARD RULE: superadmin is '*' and NEVER overridable — short-circuit before the override layer is even consulted.
  if (role === "superadmin") return { ok: true, userId: user.id, email, role, access: "write" }

  const defaultAllowed = platformStaffCan(role, capability)
  const overrides = await loadCapabilityOverrides()
  const merged = mergeCapability(defaultAllowed, overrides.find((o) => o.role === role && o.capability === capability))
  if (!merged.allowed) return { ok: false, userId: user.id, role, error: refused }
  if (opts.requireWrite && merged.access !== "write") {
    return { ok: false, userId: user.id, role, access: merged.access, error: `Forbidden — '${capability}' is read-only for your role` }
  }
  return { ok: true, userId: user.id, email, role, access: merged.access }
}

/**
 * STEP-UP for a sensitive platform write (wave 159 round QZ, lane QP, gate QZ06). Called AFTER the role gate, never instead
 * of it: the role says the caller MAY make this kind of change, step-up says the session making it is fresh. Satisfied by a
 * second factor on this session (assurance level aal2) or a sign-in inside the last PLATFORM_STEP_UP_WINDOW_MINUTES; the
 * rule is the pure lib/platform/platform-staff-roster.ts:decidePlatformStepUp. FAIL CLOSED: an auth client that cannot
 * answer the assurance question counts as "no second factor", and a missing sign-in time is not recent.
 * Callers: every lifecycle mutation in app/actions/superadmin/brokerage-management.ts (tier, suspend, reactivate, cancel,
 * trial, pause, refund) and a FULL act-as on a customer's workspace (app/actions/superadmin/impersonation.ts:enterTenantAction).
 */
export async function requirePlatformStepUp(): Promise<{ ok: true; basis: "second_factor" | "recent_sign_in" } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  let assuranceLevel: string | null = null
  try {
    const mfa = (supabase.auth as unknown as { mfa?: { getAuthenticatorAssuranceLevel?: () => Promise<{ data: { currentLevel?: string | null } | null; error: unknown }> } }).mfa
    if (mfa?.getAuthenticatorAssuranceLevel) {
      const { data, error } = await mfa.getAuthenticatorAssuranceLevel()
      if (!error) assuranceLevel = data?.currentLevel ?? null
    }
  } catch {
    assuranceLevel = null
  }
  return decidePlatformStepUp({ assuranceLevel, lastSignInAt: (user as { last_sign_in_at?: string | null }).last_sign_in_at ?? null, now: new Date() })
}

/** A platform staff seat as the SERVICE client reads it (never the body): who, which staff role, and that it is tenantless. */
export type TenantlessStaffSeat = { userId: string; email: string; role: string }

/**
 * After a role gate admitted a session: read the staff seat once and refuse one that is attached to a brokerage. A platform
 * role on a seat that also belongs to a customer is the shape of a forged own-row platform_role
 * (lib/platform/platform-staff-roster.ts:platformStaffTenantRefusal; the database half is OWNER SQL m1373, NOT APPLIED).
 * Shared by every support door: the drill-in actions (app/actions/superadmin/brokerage-management.ts) and
 * requireTenantSupportGrant below.
 */
export async function loadTenantlessStaffSeat(userId: string): Promise<{ ok: true; actor: TenantlessStaffSeat } | { ok: false; error: string }> {
  const svc = createServiceClient()
  const { data, error } = await svc.from("users").select("email, user_type, platform_role, brokerage_id").eq("id", userId).maybeSingle()
  if (error) return { ok: false, error: "Your platform account could not be read. Nothing was shown." }
  const row = data as { email: string | null; user_type: string | null; platform_role: string | null; brokerage_id: string | null } | null
  const role = row ? resolvePlatformRoleIdentity(row.user_type, row.platform_role) : null
  if (!row || !role) return { ok: false, error: "Forbidden — platform staff only" }
  const attached = platformStaffTenantRefusal(row.brokerage_id)
  if (attached) return { ok: false, error: attached }
  return { ok: true, actor: { userId, email: row.email ?? "", role } }
}

export const TENANT_SUPPORT_GRANT_REQUIRED =
  "Open support access for this brokerage first: name a purpose and the customer's case. Nothing was read or changed."

export type TenantSupportGrantGate =
  | { ok: true; grantId: string; brokerageId: string; actor: TenantlessStaffSeat }
  | { ok: false; error: string; needsGrant?: true }

/**
 * THE GRANT CHECK FOR EVERY DOOR ON THE SUPPORT VIEW (wave 159 round QZ, lane QP, gate QZ06). The drill-in page
 * (/dashboard/superadmin/brokerages/[id]) opens only under a recorded read grant (purpose + a case proven to be this
 * customer's + a note, 60 minutes); the management panels mounted on it call their own server actions, and every one of
 * those actions calls THIS after its role gate and before it touches the tenant:
 *   1. the grant id is required — absent, unknown, someone else's, another brokerage's, expired or closed: refused in words
 *      (lib/platform/impersonation.ts:loadTenantAccessGrant decides; an unreadable record refuses, it never passes);
 *   2. the reading seat must be tenantless platform staff (loadTenantlessStaffSeat);
 *   3. a WRITE also needs step-up (requirePlatformStepUp: a second factor or a sign-in inside 15 minutes);
 *   4. one tenant_access.view row naming the grant, its purpose and case, and the DOOR is written BEFORE the tenant is read
 *      or changed — a row that cannot be written stops the door (fail closed).
 * The role gate stays the caller's (superadmin for most writes, a capability for reads): this adds WHY and ON WHAT CASE, it
 * never widens WHO. `caller` is that gate's answer, so the actor is the session's, never the body's.
 */
export async function requireTenantSupportGrant(
  caller: { ok: boolean; userId?: string | null },
  p: { brokerageId: unknown; grantId: unknown; door: string; write?: boolean },
): Promise<TenantSupportGrantGate> {
  if (!caller.ok || !caller.userId) return { ok: false, error: "Forbidden — platform staff only" }
  const brokerageId = typeof p.brokerageId === "string" ? p.brokerageId.trim() : ""
  if (!brokerageId) return { ok: false, error: "Choose a brokerage first. Nothing was read or changed." }
  const grantId = typeof p.grantId === "string" ? p.grantId.trim() : ""
  if (!grantId) return { ok: false, needsGrant: true, error: TENANT_SUPPORT_GRANT_REQUIRED }
  const seat = await loadTenantlessStaffSeat(caller.userId)
  if (!seat.ok) return seat
  const svc = createServiceClient()
  const decision = await loadTenantAccessGrant(svc, { grantId, actorUserId: seat.actor.userId, brokerageId })
  if (!decision.ok) return { ok: false, needsGrant: true, error: decision.error }
  if (p.write) {
    const stepUp = await requirePlatformStepUp()
    if (!stepUp.ok) return { ok: false, error: stepUp.error }
  }
  let ipAddress: string | null = null, userAgent: string | null = null
  try {
    const h = await headers()
    ipAddress = h.get("x-forwarded-for") ?? h.get("x-real-ip")
    userAgent = h.get("user-agent")
  } catch {
    // Outside a request there are no headers; the row is still written, without them.
  }
  const recorded = await recordTenantAccessEntry(svc, {
    action: TENANT_ACCESS_ACTIONS.view, actorUserId: seat.actor.userId, actorEmail: seat.actor.email, brokerageId,
    details: {
      grant_id: decision.grant.id, purpose: decision.grant.purpose, case_kind: decision.grant.caseKind, case_id: decision.grant.caseId,
      door: p.door, write: p.write === true, role: seat.actor.role,
    },
    ipAddress, userAgent,
  })
  if (!recorded.ok) return { ok: false, error: recorded.error }
  return { ok: true, grantId: decision.grant.id, brokerageId, actor: seat.actor }
}

/** `requirePlatformCapability("providers")` — the exact shape all three former copies were. */
export async function requireProviders() {
  return requirePlatformCapability("providers")
}

/**
 * `requirePlatformCapability("marketing")`. Survivor for two byte-identical
 * private `requireMarketing` copies (SAME BODY census round 3, 2026-09-09):
 * app/actions/superadmin/platform-brand.ts:19 and
 * app/actions/superadmin/platform-content.ts:17.
 */
export async function requireMarketing() {
  return requirePlatformCapability("marketing")
}
