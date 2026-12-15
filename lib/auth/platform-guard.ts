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

import { createClient } from "@/lib/supabase/server"
import {
  isPlatformSuperadminIdentity,
  resolvePlatformRoleIdentity,
  platformStaffCan,
  decidePlatformStepUp,
  type PlatformCapability,
} from "@/lib/platform/platform-staff-roster"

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
 * Session → platform staff role → `platformStaffCan(role, capability)`. ONE
 * gate for "may this caller use platform capability X", parameterised on the
 * capability instead of restated per-capability.
 *
 * Survivor for THREE byte-identical private `requireProviders` copies (SAME
 * BODY census round 3, 2026-09-09) — each hardcoding `"providers"`:
 *   app/actions/superadmin/a2p-verify.ts:18, app/actions/superadmin/platform-reception.ts:17,
 *   app/dashboard/superadmin/a2p/actions.ts:19
 * Each is now `requirePlatformCapability("providers")` at the call site (via
 * the `requireProviders` convenience export below), so a fourth "providers"
 * gate has one function to import instead of a fourth body to paste.
 */
export async function requirePlatformCapability(
  capability: PlatformCapability,
): Promise<{ ok: true; userId: string; email: string } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  const { data } = await supabase.from("users").select("user_type, platform_role, email").eq("id", user.id).maybeSingle()
  const role = resolvePlatformRoleIdentity((data as any)?.user_type, (data as any)?.platform_role)
  if (!platformStaffCan(role, capability)) {
    return { ok: false, error: `Forbidden — platform ${capability} access required` }
  }
  return { ok: true, userId: user.id, email: (data as any)?.email ?? user.email ?? "" }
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
