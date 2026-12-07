// lib/platform/staff-action-gate.ts
// ─────────────────────────────────────────────────────────────────────────────
// ONE gate + ONE audit writer for platform-staff server actions that operate on
// a TARGET tenant (white-glove migration, tenant provisioning, and friends).
//
// requirePlatformCapability already consolidates the PAGE gate. Actions need one
// more thing pages do not: the actor's email, because every cross-tenant
// operation is written to superadmin_audit_log with who did it, to whom, and
// what the honest counts were. tenant-import.ts grew its own private `gate()` +
// `audit()` for exactly that, and the CRM pull was about to grow a second copy.
// This is that pair, once, so a staff action cannot be written without an audit
// trail being the path of least resistance.

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolvePlatformRole } from "./require-capability"
import { platformStaffCan, type PlatformCapability } from "./platform-staff-roster"
import { headers } from "next/headers"
import { redactSecretValues } from "@/lib/security/export-credential-scan"

export type StaffGate =
  | {
      ok: true
      userId: string
      email: string
      /** The EFFECTIVE staff role (resolvePlatformRole: platform_role wins; the legacy
       *  user_type='superadmin' marker still resolves). */
      role: string | null
      /** The RAW users.platform_role column (wave 141, lane 141D). `role` above can be non-null
       *  while this is null — exactly when the caller was admitted by the legacy
       *  user_type='superadmin' marker (0 live rows; platform staff live in platform_role,
       *  CLAUDE.md §4). An operation the owner ruled "platform_role, never superadmin user_type"
       *  (inbound CRM import) refuses on this being null without re-reading the users row. */
      platformRole: string | null
    }
  | { ok: false; error: string }

/** Is the caller platform staff holding `capability`? Resolves the actor for audit. */
export async function gateStaffAction(capability: PlatformCapability): Promise<StaffGate> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  // A refused read REFUSES (CLAUDE.md §3/§4 — supabase-js resolves a refusal; "could not look" is never "not staff, carry on").
  const { data: profile, error: profileError } = await supabase
    .from("users").select("user_type, platform_role, email").eq("id", user.id).maybeSingle()
  if (profileError) return { ok: false, error: `Your staff identity could not be read: ${profileError.message}` }
  const role = resolvePlatformRole(profile as any)
  if (!platformStaffCan(role, capability)) {
    return { ok: false, error: `Forbidden — requires platform '${capability}' capability` }
  }
  return {
    ok: true, userId: user.id, email: (profile as any)?.email ?? user.email ?? "", role,
    platformRole: ((profile as { platform_role?: string | null } | null)?.platform_role ?? null) || null,
  }
}

// TOMBSTONE (wave 157, lane 157P): recordPlatformEvidence (the platform's evidence door for an act with no tenant — one
// superadmin_audit_log row through the SERVICE client) MOVED VERBATIM to lib/platform/platform-evidence.ts:27, so a sessionless
// caller that only records evidence (the credential-refresh cron's D22 run) no longer reaches this module, which builds the cookie
// client for gateStaffAction. Re-exported here: every existing importer, and scripts/ledger-receipts-round5-guard.ts (which loads
// it from this path), keep working.
export { recordPlatformEvidence } from "./platform-evidence"

/**
 * Record a staff action against a tenant. Never throws — an audit failure must
 * not swallow the operation's own result, but it is logged loudly. WAVE 159 (lane 159A0, OC-7): the insert's ERROR is read
 * (supabase-js resolves a refusal — it used to vanish), the outcome is returned, and the details are secret-redacted before
 * they are stored (provider secrets never land in the audit trail in plaintext).
 */
export async function auditStaffAction(
  gate: Extract<StaffGate, { ok: true }>,
  action: string,
  targetBrokerageId: string,
  details: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const svc = createServiceClient()
    const hdrs = await headers()
    const { error } = await svc.from("superadmin_audit_log").insert({
      actor_user_id: gate.userId,
      actor_email: gate.email,
      action,
      target_type: "brokerage",
      target_id: targetBrokerageId,
      details: redactSecretValues(details),
      ip_address: hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"),
      user_agent: hdrs.get("user-agent"),
    })
    if (error) { console.error(`[staff-action-gate audit] ${action} refused:`, error.message); return { ok: false, error: error.message } }
    return { ok: true }
  } catch (err) {
    console.error(`[staff-action-gate audit] ${action} failed:`, err)
    return { ok: false, error: (err as Error)?.message ?? String(err) }
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// PRIVILEGED PLATFORM ACTS (wave 159 resume, lane 159A0 — owner ruling OC-7, ADDENDUM §E: "Authorized platform staff can
// administer and support the full tenant fleet through explicit platform roles and audited just-in-time privileged access where
// necessary … highest privileges get audit, reason, short-lived access, masking and separation of duties"; GATES G159-02:
// "staff-authenticated, purpose-limited, audited and secrets-masked — not a customer-visible superadmin backdoor").
// The ONE extension of this gate (no second staff checker): a privileged act on a tenant first passes gateStaffAction (the
// staff role is read from users.platform_role only — a tenant `admin` is never staff; a revoked platform_role is refused), then
// beginPrivilegedStaffAct records WHO, WHICH tenant, WHAT, WHY (a reason is required) and UNTIL WHEN (default 15 minutes, never
// more than 60) in superadmin_audit_log BEFORE the act. If that audit row cannot be written the act is REFUSED (fail closed).
// privilegedStaffActLive says whether a recorded act is still inside its window. maskStaffSecret is the one way a provider
// secret is shown to staff (the last four characters at most).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Default and ceiling for a privileged act's window, in minutes. */
export const PRIVILEGED_STAFF_ACT_MINUTES = { default: 15, max: 60 } as const

export interface PrivilegedStaffAct {
  auditId: string
  action: string
  targetBrokerageId: string
  reason: string
  startedAt: string
  expiresAt: string
}

/** Record a privileged platform act BEFORE it runs. Refused without a reason, a tenant, or a written audit row. */
export async function beginPrivilegedStaffAct(
  gate: StaffGate,
  p: { action: string; targetBrokerageId: string; reason: string; minutes?: number; now?: Date; details?: Record<string, unknown> },
): Promise<{ ok: true; act: PrivilegedStaffAct } | { ok: false; error: string }> {
  if (!gate.ok) return { ok: false, error: gate.error }
  const reason = String(p.reason ?? "").trim()
  if (reason.length < 10) return { ok: false, error: "A privileged platform act needs a written reason (at least 10 characters) — it is recorded with the act." }
  if (!p.targetBrokerageId) return { ok: false, error: "A privileged platform act names the workspace it acts on." }
  if (!/^[a-z][a-z0-9_.:-]*$/.test(p.action)) return { ok: false, error: "A privileged platform act needs a named action." }
  const minutes = Math.max(1, Math.min(PRIVILEGED_STAFF_ACT_MINUTES.max, Math.floor(p.minutes ?? PRIVILEGED_STAFF_ACT_MINUTES.default)))
  const now = p.now ?? new Date()
  const startedAt = now.toISOString()
  const expiresAt = new Date(now.getTime() + minutes * 60_000).toISOString()
  try {
    const svc = createServiceClient()
    const hdrs = await headers()
    const { data, error } = await svc.from("superadmin_audit_log").insert({
      actor_user_id: gate.userId,
      actor_email: gate.email,
      action: `privileged:${p.action}`,
      target_type: "brokerage",
      target_id: p.targetBrokerageId,
      details: redactSecretValues({ ...(p.details ?? {}), privileged: true, reason, staff_role: gate.role, started_at: startedAt, expires_at: expiresAt }),
      ip_address: hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"),
      user_agent: hdrs.get("user-agent"),
    }).select("id").single()
    if (error || !data) return { ok: false, error: `The privileged act was not started: its audit record could not be written${error ? ` (${error.message})` : ""}.` }
    return { ok: true, act: { auditId: (data as { id: string }).id, action: p.action, targetBrokerageId: p.targetBrokerageId, reason, startedAt, expiresAt } }
  } catch (err) {
    return { ok: false, error: `The privileged act was not started: its audit record could not be written (${(err as Error)?.message ?? String(err)}).` }
  }
}

/** PURE: is a recorded privileged act still inside its window? (An expired act must be begun again, with a new reason.) */
export function privilegedStaffActLive(act: Pick<PrivilegedStaffAct, "expiresAt">, now: Date = new Date()): boolean {
  const end = Date.parse(act.expiresAt)
  return Number.isFinite(end) && now.getTime() < end
}

/** PURE: the only form in which a provider secret is shown to platform staff — never the value, at most its last four. */
export function maskStaffSecret(value: string | null | undefined): string {
  const v = String(value ?? "")
  if (!v) return ""
  return v.length >= 12 ? `••••${v.slice(-4)}` : "••••"
}
