"use server"

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { proposeIsaDialBatch, approveIsaDialBatch } from "@/lib/ai-isa/voice-dial-batch"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { assertOverseesAgentWork, resolveAgentWorkListScope } from "@/lib/auth/agent-work-oversight"

interface Actor { userId: string; brokerageId: string; agentId: string | null; isManager: boolean; userType: string }

/** Resolve the caller. AGENT-FIRST: the agent who owns the contacts approves their own
 *  batch; brokers/admins (managers) can also approve as the 4h escalation override. */
async function requireActor(): Promise<Actor | { error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Unauthorized" }
  const { data: u, error: uErr } = await supabase.from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  if (uErr) return { error: "Your seat could not be read right now." }
  if (!u?.brokerage_id) return { error: "Unauthorized" }
  const isManager = isAdminOrBroker({ user_type: u.user_type ?? "" })
  const { data: a, error: aErr } = await supabase.from("agents").select("id").eq("user_id", user.id).eq("brokerage_id", u.brokerage_id).maybeSingle()
  if (aErr) return { error: "Your agent record could not be read right now." }
  const agentId = (a as { id: string } | null)?.id ?? null
  if (!isManager && !agentId) return { error: "Forbidden" }
  return { userId: user.id, brokerageId: u.brokerage_id, agentId, isManager, userType: u.user_type ?? "" }
}

/**
 * WAVE 159 (lane 159A3, audit rows proposeDialBatchAction:27 / approveDialBatchAction:39 / rejectDialBatchAction:57). The
 * "manager" override was the roster TITLE (isAdminOrBroker — team_lead included): a team lead or an office broker approved —
 * and so DIALED — another team's or office's batch, and a manager with no agents row proposed a batch over the WHOLE tenant's
 * contacts. Now the override is the reach rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork) on the batch's agent;
 * a brokerage-wide batch (no agent) is a tenant-wide seat's alone. Dialing is a write: the compliance officer's read-only
 * oversight does not approve it. Decided BEFORE approveIsaDialBatch is reached (no provider call on a refusal).
 */
async function overridesBatch(svc: ReturnType<typeof createServiceClient>, actor: Actor, batchAgentId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (actor.userType === "compliance_officer") return { ok: false, error: "Compliance oversight is read-only — the batch's agent or their broker decides it." }
  const reach = await assertOverseesAgentWork(svc as never, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.userType }, { agentId: batchAgentId }, "dial batch")
  return reach.ok ? { ok: true } : { ok: false, error: reach.error }
}

/** Propose a fresh ISA dial batch from the AGENT's own consented hot-list. */
export async function proposeDialBatchAction(): Promise<{ ok: boolean; eligibleCount?: number; error?: string }> {
  const actor = await requireActor()
  if ("error" in actor) return { ok: false, error: actor.error }
  // Agent-scoped: an agent proposes from their own contacts. A caller with no agent record proposes brokerage-wide (agentId
  // null) — and that is the WHOLE tenant's contacts, so only a tenant-wide seat that may write does it (WAVE 159, 159A3).
  if (!actor.agentId) {
    const ls = await resolveAgentWorkListScope(createServiceClient() as never, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.userType })
    if (!ls.ok) return { ok: false, error: ls.error }
    if (ls.scope.kind !== "tenant" || !ls.scope.canWrite) {
      return { ok: false, error: "A brokerage-wide dial batch needs a tenant-wide admin — your oversight covers only part of the brokerage." }
    }
  }
  const res = await proposeIsaDialBatch({ brokerageId: actor.brokerageId, agentId: actor.agentId }, createServiceClient())
  revalidatePath("/dashboard/admin/voice-dial-batches")
  return res.proposed ? { ok: true, eligibleCount: res.eligibleCount } : { ok: false, error: res.reason }
}

/** Approve a proposed batch — re-checks consent, dials, records each attempt. The agent who
 *  owns the batch approves it; a manager can override (escalation). */
export async function approveDialBatchAction(batchId: string): Promise<{ ok: boolean; dialedCount?: number; droppedForConsent?: number; error?: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const actor = await requireActor()
  if ("error" in actor) return { ok: false, error: actor.error }
  const svc = createServiceClient()

  // Authorization: the batch's responsible agent OR a manager whose REACH covers that agent (escalation override).
  const { data: batch, error: batchErr } = await svc.from("ai_isa_call_batches")
    .select("proposed_by_agent_id").eq("id", batchId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (batchErr) return { ok: false, error: "The batch could not be read, so nothing was dialed." }
  if (!batch) return { ok: false, error: "Batch not found" }
  const ownsIt = (batch as any).proposed_by_agent_id && (batch as any).proposed_by_agent_id === actor.agentId
  if (!ownsIt && !actor.isManager) return { ok: false, error: "Forbidden — not your batch" }
  if (!ownsIt) {
    const ov = await overridesBatch(svc, actor, (batch as any).proposed_by_agent_id ?? null)
    if (!ov.ok) return { ok: false, error: ov.error }
  }

  const res = await approveIsaDialBatch({ batchId, brokerageId: actor.brokerageId, approverUserId: actor.userId }, svc)
  revalidatePath("/dashboard/admin/voice-dial-batches")
  return res.ok ? { ok: true, dialedCount: res.dialedCount, droppedForConsent: res.droppedForConsent } : { ok: false, error: res.error }
}

/** Reject a proposed batch (the responsible agent or a manager). */
export async function rejectDialBatchAction(batchId: string): Promise<{ ok: boolean; error?: string }> {
  const actor = await requireActor()
  if ("error" in actor) return { ok: false, error: actor.error }
  const svc = createServiceClient()
  const { data: batch, error: batchErr } = await svc.from("ai_isa_call_batches")
    .select("proposed_by_agent_id").eq("id", batchId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (batchErr) return { ok: false, error: "The batch could not be read, so nothing was changed." }
  if (!batch) return { ok: false, error: "Batch not found" }
  const ownsIt = (batch as any).proposed_by_agent_id && (batch as any).proposed_by_agent_id === actor.agentId
  if (!ownsIt && !actor.isManager) return { ok: false, error: "Forbidden — not your batch" }
  if (!ownsIt) {
    const ov = await overridesBatch(svc, actor, (batch as any).proposed_by_agent_id ?? null)
    if (!ov.ok) return { ok: false, error: ov.error }
  }
  // WAVE 155 (lane 155R4, G12): ONE agent_action_ledger receipt through ledgerSessionAction (lib/kernel/action-ledger.ts, the one
  // helper) — session user + tenant from requireActor, the batch. A refusal (malformed name) maps onto this export's { ok, error }.
  // NO cycle / idempotencyKey: the update itself only matches a 'proposed' batch, so a repeat reports "not in proposed state".
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: actor.brokerageId, action: "voice.dial_batch.reject", actor: { type: "user", userId: actor.userId }, subject: { type: "ai_isa_call_batch", id: batchId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", detail: { as_manager: !ownsIt } }, async (): Promise<{ ok: boolean; error?: string }> => {
  ran = true

  const { data, error: rejectErr } = await svc.from("ai_isa_call_batches")
    .update({ status: "rejected", approved_by: actor.userId, approved_at: new Date().toISOString() })
    .eq("id", batchId).eq("brokerage_id", actor.brokerageId).eq("status", "proposed").select("id").maybeSingle()
  if (rejectErr) return { ok: false, error: `Could not reject the batch: ${rejectErr.message}` }
  revalidatePath("/dashboard/admin/voice-dial-batches")
  return { ok: !!data, error: data ? undefined : "not in proposed state" }
  })
  return ran ? (r as { ok: boolean; error?: string }) : { ok: false, error: (r as { error?: string }).error ?? "The rejection was not recorded and did not run." }
}
