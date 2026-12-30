"use server"

// The platform half of a law_rule approval (tenant half: app/actions/admin/improvement-proposals.ts).

import { revalidatePath } from "next/cache"
import { createServiceClient } from "@/lib/supabase/service"
import { loadProposal, promoteProposal, rollbackProposal } from "@/lib/kernel/improvement-proposals"

/**
 * THE PLATFORM DOOR for a shared state rule: state_protected_classes has no brokerage_id, so a tenant's officer can only
 * approve a law_rule proposal; platform staff (platform_role) apply or roll it back. The brokerage argument only
 * locates the proposal — it is honoured because the gate is platform staff, who see every tenant.
 */
export async function applyStateRuleAsPlatformStaffAction(brokerageId: string, id: string, direction: "promote" | "rollback"): Promise<{ ok: true; writer: string } | { ok: false; error: string }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } }
  // Gated like the sibling platform writes (the OS sentinel capability with WRITE, then a fresh session): a role that
  // only reads, or has no sentinel seat at all, changes no state rule.
  const guard = await import("@/lib/auth/platform-guard")
  const staff = await guard.requirePlatformCapability("sentinel", { requireWrite: true })
  if (!staff.ok) return { ok: false, error: staff.error }
  const fresh = await guard.requirePlatformStepUp()
  if (!fresh.ok) return { ok: false, error: fresh.error }
  if (direction !== "promote" && direction !== "rollback") return { ok: false, error: "Direction must be promote or rollback." }
  const svc = createServiceClient()
  const input = { brokerageId: String(brokerageId ?? ""), id: String(id ?? ""), actor: { type: "user" as const, userId: staff.userId, isTenantAdmin: true, platformStaff: true, reason: "platform staff applied a shared state rule" } }
  const got = await loadProposal(svc, input.brokerageId, input.id)
  if (!got.ok) return { ok: false, error: got.error }
  if (got.row.subject_kind !== "law_rule") return { ok: false, error: "This door applies law rules only." }
  const r = direction === "promote" ? await promoteProposal(svc, input) : await rollbackProposal(svc, input)
  if (r.ok) revalidatePath("/dashboard/admin/manager-trust")
  return r.ok ? { ok: true, writer: r.writer } : { ok: false, error: r.error }
}
