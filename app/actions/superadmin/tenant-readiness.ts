"use server"

/**
 * app/actions/superadmin/tenant-readiness.ts — the PLATFORM-STAFF door of the tenant readiness contract
 * (wave 140, lanes 140B+K; lib/kernel/tenant-readiness.ts evaluateTenantReadiness).
 *
 * Reading a named tenant's readiness is the same intent as the sibling tenant-setup door (a staffer works a
 * tenant's posture on their behalf): requirePlatformCapability("support") — the platform ROSTER, never a
 * tenant user_type. REPAIRING writes rows on the tenant, so that door is superadmin-only (requireSuperadmin);
 * every repair still runs under the tenant's healing policy and leaves its self_heal_events / ledger evidence.
 */

import { requirePlatformCapability, requireSuperadmin, requireTenantSupportGrant } from "@/lib/auth/platform-guard"
import { createServiceClient } from "@/lib/supabase/service"
import { evaluateTenantReadiness, type TenantReadinessReport } from "@/lib/kernel/tenant-readiness"

// WAVE 159 QZ (lane QP, QZ06): both doors run under the support view's recorded grant (lib/auth/platform-guard.ts:
// requireTenantSupportGrant) — the tenant comes from the grant, one tenant_access.view row per call; the repair, a write,
// also needs step-up.
export async function getTenantReadinessAction(brokerageId: string, grantId: string): Promise<{ ok: true; report: TenantReadinessReport } | { ok: false; error: string }> {
  const gate = await requirePlatformCapability("support")
  if (!gate.ok) return { ok: false, error: gate.error }
  const access = await requireTenantSupportGrant(gate, { brokerageId, grantId, door: "readiness.read" })
  if (!access.ok) return { ok: false, error: access.error }
  return { ok: true, report: await evaluateTenantReadiness(createServiceClient(), access.brokerageId) }
}

export async function repairTenantReadinessAction(brokerageId: string, grantId: string): Promise<{ ok: true; report: TenantReadinessReport } | { ok: false; error: string }> {
  const gate = await requireSuperadmin()
  if (!gate.ok) return { ok: false, error: gate.error }
  const access = await requireTenantSupportGrant(gate, { brokerageId, grantId, door: "readiness.repair", write: true })
  if (!access.ok) return { ok: false, error: access.error }
  return { ok: true, report: await evaluateTenantReadiness(createServiceClient(), access.brokerageId, { repair: true }) }
}
