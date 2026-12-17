"use server"

// app/actions/onboarding/onboarding-ops.ts
// ─────────────────────────────────────────────────────────────────────────────
// The broker-side onboarding operations that the Onboarding Operations console
// offered but never performed. Its "Actions" tab rendered a batch panel whose
// selection state nothing populated, wired to an `onBatchAction` handler whose
// body was a comment saying the panel handled it — a circular no-op. Both
// buttons were permanently disabled, and the Quick Actions panel's three buttons
// had no onClick at all.
//
// These are real writes: a nudge lands an in-app notification on the agent's own
// user row. Admin/broker gated, and the target agents are always re-read from
// the caller's own brokerage, never trusted from the client.

import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { loadOnboardingRoster, type OnboardingRosterRow } from "@/lib/onboarding/onboarding-roster"
import { revalidatePath } from "next/cache"

// TRUE ADMIN GATE (operational: onboarding — the owner ruling's team_lead-included
// tier) — repointed to the ONE tenant roster. 'superadmin' was dead: 0 live rows
// store that users.user_type.
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

// WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. isAdminOrBroker admitted a team lead or an office broker to read
// every agent's onboarding progress and to nudge any of them. The gate now also returns the ONE list scope
// (lib/auth/agent-work-oversight.ts) — the owner's tenant, an office broker's office, a team lead's team — and both doors keep
// only the agents it holds. Unreadable → refused (fail closed).
type OnboardingOpsScope = import("@/lib/auth/agent-work-oversight").AgentWorkListScope
async function requireOnboardingOps(): Promise<
  { ok: true; brokerageId: string; userId: string; scope: OnboardingOpsScope } | { ok: false; error: string }
> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Not authenticated" }
  if (!isAdminOrBroker({ user_type: ctx.role })) return { ok: false, error: "Forbidden" }
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(createServiceClient(), { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.role })
  if (!listed.ok) return { ok: false, error: listed.error }
  return { ok: true, brokerageId: ctx.brokerageId, userId: ctx.userId, scope: listed.scope }
}

/** The roster rows the gate's scope holds (agents.id, else the seat's users.id). */
async function inOnboardingScope(scope: OnboardingOpsScope, rows: OnboardingRosterRow[]): Promise<OnboardingRosterRow[]> {
  const { agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  return rows.filter((a) => agentWorkInListScope(scope, { agentId: a.agentId, userId: a.userId ?? null }))
}

export async function listOnboardingAgentsAction(): Promise<
  { success: true; agents: OnboardingRosterRow[] } | { success: false; error: string }
> {
  const auth = await requireOnboardingOps()
  if (!auth.ok) return { success: false, error: auth.error }
  try {
    const roster = await loadOnboardingRoster(createServiceClient(), auth.brokerageId)
    return { success: true, agents: await inOnboardingScope(auth.scope, roster.agents) }
  } catch (err: any) {
    return { success: false, error: err?.message ?? "Failed to load agents" }
  }
}

/**
 * Nudge selected agents about their unfinished onboarding.
 *
 * One in-app notification per agent, deep-linked at their own onboarding
 * dashboard. Agents whose seat has no linked user row cannot receive one and are
 * reported as skipped rather than silently dropped — the panel says so.
 */
export async function nudgeOnboardingAgentsAction(agentIds: string[]): Promise<
  { success: true; notified: number; skipped: number } | { success: false; error: string }
> {
  const auth = await requireOnboardingOps()
  if (!auth.ok) return { success: false, error: auth.error }
  if (!Array.isArray(agentIds) || agentIds.length === 0) {
    return { success: false, error: "Select at least one agent" }
  }
  // A nudge is a write: the compliance officer reads this console, never nudges from it (wave 159, lane 159A4).
  if (!auth.scope.canWrite) return { success: false, error: "Your seat can view onboarding progress but cannot nudge agents." }

  // The targets are decided BEFORE the receipt is claimed (wave 159, lane 159A4): re-read the roster from the caller's own
  // brokerage — a client-supplied id that is not in it simply does not appear here — and keep only the agents the caller's
  // list scope holds, exactly like another tenant's. Nothing in reach → refused, nothing reserved.
  const svc = createServiceClient()
  let targets: OnboardingRosterRow[]
  try {
    const roster = await loadOnboardingRoster(svc, auth.brokerageId)
    const wanted = new Set(agentIds)
    targets = (await inOnboardingScope(auth.scope, roster.agents)).filter((a) => wanted.has(a.agentId))
  } catch (err: any) {
    return { success: false, error: err?.message ?? "Nudge failed" }
  }
  if (targets.length === 0) return { success: false, error: "No matching agents in your brokerage" }

  // WAVE 155 (lane 155R27, census G12): ONE receipt per nudge through ledgerSessionAction (the one helper). Tenant and actor
  // are the SESSION's (requireOnboardingOps → getAgentContext), never the request's. No key: a second nudge is a second act.
  // This is also the ONE onboarding-reminder door now — app/actions/onboarding/progress.ts sendOnboardingReminder is retired
  // onto it (its tombstone names this function).
  type NudgeResult = { success: true; notified: number; skipped: number } | { success: false; error: string }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const receipted = await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "onboarding.agent_nudge.send", actor: { type: "user", userId: auth.userId }, subject: { type: "brokerage", id: auth.brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { requested: agentIds.length } }, async (): Promise<NudgeResult> => {
  try {
    const deliverable = targets.filter((a) => a.userId)
    const skipped = targets.length - deliverable.length

    if (deliverable.length > 0) {
      // Live CHECK vocabularies: channel ∈ (in_app, email, sms), priority ∈
      // (low, medium, high, critical). notifications.user_id is a users(id) FK —
      // the roster carries the resolved users.id beside the agents.id.
      const { error } = await svc.from("notifications").insert(
        deliverable.map((a) => ({
          user_id: a.userId,
          brokerage_id: auth.brokerageId,
          type: "onboarding_nudge",
          title: "Finish setting up your account",
          body:
            a.percentComplete > 0
              ? `You're ${a.percentComplete}% through onboarding. Pick up where you left off — it takes a few minutes.`
              : "Your onboarding hasn't started yet. It only takes a few minutes and unlocks the rest of the platform.",
          entity_type: "agent_onboarding",
          entity_id: a.agentId,
          priority: "medium",
          channel: "in_app",
          is_read: false,
        })),
      )
      if (error) return { success: false, error: error.message }
    }

    revalidatePath("/dashboard/admin/onboarding")
    return { success: true, notified: deliverable.length, skipped }
  } catch (err: any) {
    return { success: false, error: err?.message ?? "Nudge failed" }
  }
  })
  // A refused claim comes back as the helper's { success:false, error? } — normalize it to this export's refusal shape.
  if (receipted.success === true && "notified" in receipted) return receipted as NudgeResult
  return { success: false, error: (receipted as { error?: string }).error ?? "The nudge could not be recorded" }
}
