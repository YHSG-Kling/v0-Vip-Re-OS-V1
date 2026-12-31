/**
 * Workflow Orchestrator — engine
 *
 * Three entry points:
 *   - startRun: create a workflow_runs row and begin executing step 0
 *   - advanceRun: execute the next pending step (called after approval, or
 *     internally after a non-approval step completes)
 *   - approveStep: mark a paused step as approved and advance
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { getChainByKey } from "./chains"
import type {
  WorkflowStep,
  WorkflowRunContext,
  WorkflowRunStatus,
  WorkflowStepStatus,
} from "./types"

// TOMBSTONE: lib/workflow-orchestrator/run-dedupe.ts merged here (its one importer); this file is the survivor.
// lib/workflow-orchestrator/run-dedupe.ts
// PURE (no I/O) idempotency decision for chain runs. Extracted so it is unit-testable in the tsx
// simulator. Prevents the expensive flagship chains (CMA + chapter-video renders + drip enrollment)
// from running twice when the same lifecycle event reaches the engine more than once — e.g. a retry,
// or both a direct server-action call AND (future) the kernel reactor firing for one occurrence.

export interface ExistingRun {
  id: string
  status: string
  trigger_event_id: string | null
}

const ACTIVE_STATUSES = new Set(["running", "paused", "needs_approval"])

/**
 * Decide whether to reuse an existing run instead of starting a new one.
 *   1. Same source event (trigger_event_id) already started a run → reuse it (exact idempotency).
 *   2. An already-active run exists for this chain+entity+trigger → don't start a concurrent dup.
 * Returns the run to reuse, or null to start a fresh run (e.g. a genuinely new occurrence).
 */
export function findReusableRun(
  existing: ExistingRun[],
  triggerEventId: string | null | undefined,
): ExistingRun | null {
  if (triggerEventId) {
    const exact = existing.find(r => r.trigger_event_id === triggerEventId)
    if (exact) return exact
  }
  return existing.find(r => ACTIVE_STATUSES.has(r.status)) ?? null
}


/** Every workflow_run_steps.status write below is `satisfies`-checked against this shape, so a
 *  status outside WorkflowStepStatus (the vocabulary types.ts declares, previously enforced by
 *  nothing) cannot be written — a typo'd status used to compile and silently strand the run. */
type StepStatusWrite = { status: WorkflowStepStatus }

interface StartRunInput {
  chainKey: string
  brokerageId: string
  contactId?: string | null
  listingId?: string | null
  transactionId?: string | null
  agentUserId?: string | null
  triggerEvent?: string | null
  triggerEventId?: string | null
  metadata?: Record<string, any>
  /** WAVE 104 (lane 104D): the mission this run serves (missions.id, m710 workflow_runs.mission_id).
   *  The run is attached to the mission as an action once it exists. */
  missionId?: string | null
}

interface RunResult {
  success: boolean
  runId?: string
  status?: WorkflowRunStatus
  error?: string
  /** True when an existing run was reused instead of starting a duplicate (idempotency). */
  deduped?: boolean
}

// ---------------------------------------------------------------------------
// startRun — kicks off a new chain instance
// ---------------------------------------------------------------------------

export async function startRun(input: StartRunInput): Promise<RunResult> {
  const chain = getChainByKey(input.chainKey)
  if (!chain) {
    return { success: false, error: `Unknown chain: ${input.chainKey}` }
  }
  if (chain.steps.length === 0) {
    return { success: false, error: `Chain ${input.chainKey} has no steps` }
  }

  const svc = createServiceClient()

  // Idempotency: don't start a duplicate run when the same lifecycle event reaches the engine
  // more than once (retry, or a direct call + the kernel reactor firing for one occurrence). The
  // flagship chains render videos + enroll drips — double-running is expensive and visible.
  {
    let q = svc
      .from("workflow_runs")
      .select("id, status, trigger_event_id")
      .eq("chain_key", chain.key)
      .eq("brokerage_id", input.brokerageId)
      .eq("trigger_event", input.triggerEvent ?? chain.triggerEvent)
    if (input.contactId) q = q.eq("contact_id", input.contactId)
    else if (input.listingId) q = q.eq("listing_id", input.listingId)
    else if (input.transactionId) q = q.eq("transaction_id", input.transactionId)
    const { data: priorRuns } = await q.order("started_at", { ascending: false }).limit(20)
    const reuse = findReusableRun((priorRuns ?? []) as ExistingRun[], input.triggerEventId ?? null)
    if (reuse) {
      return { success: true, runId: reuse.id, status: reuse.status as WorkflowRunStatus, deduped: true }
    }
  }

  const { data: run, error } = await svc
    .from("workflow_runs")
    .insert({
      brokerage_id: input.brokerageId,
      chain_key: chain.key,
      trigger_event: input.triggerEvent ?? chain.triggerEvent,
      trigger_event_id: input.triggerEventId ?? null,
      contact_id: input.contactId ?? null,
      listing_id: input.listingId ?? null,
      transaction_id: input.transactionId ?? null,
      agent_user_id: input.agentUserId ?? null,
      status: "running",
      current_step_index: 0,
      metadata: input.metadata ?? {},
      step_outputs: {},
      // m710 — a run started under a mission links to it (nullable; the integrator applies m710).
      ...(input.missionId ? { mission_id: input.missionId } : {}),
    })
    .select("id")
    .single()

  if (error || !run) {
    return { success: false, error: error?.message ?? "Failed to create run" }
  }

  // The mission learns about the run it owns (an action with no ledger row of its own: the run id
  // is the reference; the chain's sends ledger themselves). Best-effort; a refusal is logged.
  if (input.missionId) {
    try {
      const { attachAction } = await import("@/lib/kernel/missions")
      const r = await attachAction({ brokerageId: input.brokerageId, missionId: input.missionId, ledgerEntryId: run.id, riskClass: "LOW_RISK_WRITE", detail: { workflow_run_id: run.id, chain_key: chain.key } }, svc as any)
      if (!r.ok) console.error(`[workflow-engine] run ${run.id} NOT attached to mission ${input.missionId}: ${r.reason}`)
    } catch (e) { console.error(`[workflow-engine] mission attach failed: ${e instanceof Error ? e.message : String(e)}`) }
  }

  // Pre-create step rows (pending) so the UI shows the full pipeline
  const stepRows = chain.steps.map((s, i) => ({
    run_id: run.id,
    step_index: i,
    step_key: s.key,
    step_label: s.label,
    status: "pending" satisfies WorkflowStepStatus,
  }))
  const { error: stepsInsErr } = await svc.from("workflow_run_steps").insert(stepRows)
  if (stepsInsErr) console.error(`[workflow-engine] run steps NOT created: ${stepsInsErr.message}`)

  // Begin execution
  return await advanceRun(run.id)
}

// ---------------------------------------------------------------------------
// the mission a run serves (lane 104F) — progress / failure / completion flow to it
// ---------------------------------------------------------------------------

type RunMission = { brokerageId: string; missionId: string; missionType: string }

/** The mission behind a run (m710 workflow_runs.mission_id), or null. Never throws. */
async function missionOfRun(svc: ReturnType<typeof createServiceClient>, run: { brokerage_id: string; mission_id?: string | null }): Promise<RunMission | null> {
  if (!run.mission_id) return null
  try {
    const { getMission } = await import("@/lib/kernel/missions")
    const m = await getMission(run.brokerage_id, run.mission_id, svc as any)
    return m ? { brokerageId: run.brokerage_id, missionId: m.id, missionType: m.mission_type } : null
  } catch (e) { console.error(`[workflow-engine] mission read failed: ${e instanceof Error ? e.message : String(e)}`); return null }
}

/**
 * A failed run under a mission: a `workflow` mission IS its run, so it FAILS (failMission — the
 * run's error is the evidence); any other mission type is ESCALATED to its owner manager
 * (escalateMission — the objective outlives one chain; a human or the manager re-plans). Best-effort.
 */
async function reportRunFailureToMission(svc: ReturnType<typeof createServiceClient>, mission: RunMission, runId: string, error: string): Promise<void> {
  try {
    const { failMission, escalateMission } = await import("@/lib/kernel/missions")
    const actor = { type: "manager" as const, id: "campaign_orchestrator" }
    const r = mission.missionType === "workflow"
      ? await failMission({ brokerageId: mission.brokerageId, missionId: mission.missionId, reason: `workflow run ${runId} failed: ${error}`, actor }, svc as any)
      : await escalateMission({ brokerageId: mission.brokerageId, missionId: mission.missionId, reason: `workflow run ${runId} failed: ${error}`, actor }, svc as any)
    if (!r.ok && !r.reason.startsWith("invalid_transition")) console.error(`[workflow-engine] mission ${mission.missionId} NOT moved on run ${runId} failure: ${r.reason}`)
  } catch (e) { console.error(`[workflow-engine] mission failure report failed: ${e instanceof Error ? e.message : String(e)}`) }
}

// ---------------------------------------------------------------------------
// advanceRun — executes the next pending step
// ---------------------------------------------------------------------------

export async function advanceRun(runId: string): Promise<RunResult> {
  const svc = createServiceClient()

  const { data: run } = await svc
    .from("workflow_runs")
    .select("*")
    .eq("id", runId)
    .single()

  if (!run) return { success: false, error: "Run not found" }

  const chain = getChainByKey(run.chain_key)
  if (!chain) return { success: false, error: `Chain ${run.chain_key} not registered` }

  // If chain already done/failed/cancelled, no-op
  if (run.status !== "running" && run.status !== "paused") {
    return { success: true, runId, status: run.status as WorkflowRunStatus }
  }

  // The mission this run serves (null for the common unmissioned run) — read once per advance.
  const mission = await missionOfRun(svc, run as { brokerage_id: string; mission_id?: string | null })

  // Find next pending step
  const stepIndex = run.current_step_index as number
  if (stepIndex >= chain.steps.length) {
    return await completeRun(runId, mission)
  }

  // DECLARED `| undefined` because the very next line believes it can be.
  // `chain.steps[stepIndex]` types as WorkflowStep with no index check, so the
  // `if (!step)` guard below reads as dead code to a reviewer and to any tool
  // that prunes unreachable branches — while `stepIndex` comes out of the
  // workflow_runs ROW, not out of the chain, and a run whose chain was edited
  // since it started really can point past the end. The annotation is the only
  // place the two facts are stated together.
  const step: WorkflowStep | undefined = chain.steps[stepIndex]
  if (!step) {
    return await completeRun(runId, mission)
  }

  // Mark step running
  await svc
    .from("workflow_run_steps")
    .update({ status: "running", started_at: new Date().toISOString() } satisfies StepStatusWrite & Record<string, unknown>)
    .eq("run_id", runId)
    .eq("step_index", stepIndex)

  const { error: runningErr } = await svc
    .from("workflow_runs")
    .update({ status: "running" })
    .eq("id", runId)
  if (runningErr) console.error(`[workflow-engine] run NOT marked running: ${runningErr.message}`)

  // Build context
  const ctx: WorkflowRunContext = {
    runId,
    chainKey: chain.key,
    brokerageId: run.brokerage_id,
    contactId: run.contact_id,
    listingId: run.listing_id,
    transactionId: run.transaction_id,
    agentUserId: run.agent_user_id,
    metadata: (run.metadata ?? {}) as Record<string, any>,
    previousStepOutputs: (run.step_outputs ?? {}) as Record<string, any>,
  }

  // Execute step with retry
  const maxAttempts = (step.retry?.max ?? 0) + 1
  let attempt = 0
  let lastError: string | undefined
  let result: { success: boolean; output?: Record<string, any>; error?: string; requiresApproval?: boolean } | undefined

  while (attempt < maxAttempts) {
    attempt++
    try {
      result = await step.handler(ctx)
      if (result.success) break
      lastError = result.error
    } catch (err: any) {
      lastError = err?.message ?? String(err)
    }
    if (attempt < maxAttempts && step.retry?.delayMs) {
      await new Promise((r) => setTimeout(r, step.retry!.delayMs))
    }
  }

  await sentinelWrite(svc, svc
    .from("workflow_run_steps")
    .update({ attempt_count: attempt })
    .eq("run_id", runId)
    .eq("step_index", stepIndex), { table: "workflow_run_steps", flow: "workflow_run_steps_write", reason: "attempt counter" })

  // Failure: mark step + run as failed
  if (!result?.success) {
    const { error: stepFailErr } = await svc
      .from("workflow_run_steps")
      .update({
        status: "failed",
        error_message: lastError ?? "Unknown error",
        completed_at: new Date().toISOString(),
      } satisfies StepStatusWrite & Record<string, unknown>)
      .eq("run_id", runId)
      .eq("step_index", stepIndex)
    if (stepFailErr) console.error(`[workflow-engine] step failure NOT recorded: ${stepFailErr.message}`)

    const { error: runFailErr } = await svc
      .from("workflow_runs")
      .update({
        status: "failed",
        failed_at: new Date().toISOString(),
        error_message: `Step '${step.key}' failed: ${lastError}`,
      })
      .eq("id", runId)
    if (runFailErr) console.error(`[workflow-engine] run failure NOT recorded (it will read as running): ${runFailErr.message}`)

    // The mission learns the run failed (lane 104F): a workflow mission fails with it; any other is escalated.
    if (mission) await reportRunFailureToMission(svc, mission, runId, `step '${step.key}' — ${lastError ?? "unknown error"}`)
    // WAVE 105A: a delegation this run served (input_entities.workflow_run_id) is ESCALATED — the
    // requesting manager asked for a capability and the chain that delivers it failed. Best-effort.
    await settleRunDelegation(svc, runId, "failed", `step '${step.key}' — ${lastError ?? "unknown error"}`)

    return { success: false, runId, status: "failed", error: lastError }
  }

  // Success: persist output
  const newOutputs = { ...ctx.previousStepOutputs, [step.key]: result.output ?? {} }

  // Determine if step (or chain definition) requires approval before next step
  const needsApproval = result.requiresApproval || step.requiresApproval

  if (needsApproval) {
    const { error: stepApprovalErr } = await svc
      .from("workflow_run_steps")
      .update({
        status: "needs_approval",
        output: result.output ?? {},
        completed_at: new Date().toISOString(),
      } satisfies StepStatusWrite & Record<string, unknown>)
      .eq("run_id", runId)
      .eq("step_index", stepIndex)
    if (stepApprovalErr) console.error(`[workflow-engine] step NOT marked needs_approval: ${stepApprovalErr.message}`)

    const { error: runPauseErr } = await svc
      .from("workflow_runs")
      .update({
        status: "paused",
        step_outputs: newOutputs,
      })
      .eq("id", runId)
    if (runPauseErr) console.error(`[workflow-engine] run NOT paused for approval: ${runPauseErr.message}`)

    return { success: true, runId, status: "paused" }
  }

  // Completed successfully — advance to next step
  const { error: stepDoneErr } = await svc
    .from("workflow_run_steps")
    .update({
      status: "done",
      output: result.output ?? {},
      completed_at: new Date().toISOString(),
    } satisfies StepStatusWrite & Record<string, unknown>)
    .eq("run_id", runId)
    .eq("step_index", stepIndex)
  if (stepDoneErr) console.error(`[workflow-engine] step NOT marked done: ${stepDoneErr.message}`)

  const { error: runAdvanceErr } = await svc
    .from("workflow_runs")
    .update({
      step_outputs: newOutputs,
      current_step_index: stepIndex + 1,
    })
    .eq("id", runId)
  if (runAdvanceErr) console.error(`[workflow-engine] run NOT advanced to the next step: ${runAdvanceErr.message}`)

  // Step completion is MEASURED mission progress (lane 104F wire of lib/kernel/missions.ts
  // recordMissionProgress): steps_completed / steps_total on the mission the run serves. A
  // workflow mission whose criteria name steps_completed completes deterministically on the last
  // step. Best-effort; a refusal is logged, never swallowed.
  if (mission) {
    try {
      const { recordMissionProgress } = await import("@/lib/kernel/missions")
      const p = await recordMissionProgress({ brokerageId: mission.brokerageId, missionId: mission.missionId, progress: { steps_completed: stepIndex + 1, steps_total: chain.steps.length }, actor: { type: "manager", id: "campaign_orchestrator" } }, svc as any)
      if (!p.ok && !p.reason.startsWith("terminal:")) console.error(`[workflow-engine] mission ${mission.missionId} progress NOT recorded for run ${runId}: ${p.reason}`)
    } catch (e) { console.error(`[workflow-engine] mission progress failed: ${e instanceof Error ? e.message : String(e)}`) }
  }

  // If more steps remain, recurse to run the next one
  if (stepIndex + 1 < chain.steps.length) {
    return await advanceRun(runId)
  }

  return await completeRun(runId, mission)
}

// ---------------------------------------------------------------------------
// approveStep — for steps that paused awaiting approval
// ---------------------------------------------------------------------------

export async function approveStep(params: {
  runId: string
  stepKey: string
}): Promise<RunResult> {
  const svc = createServiceClient()

  // Mark the paused step as done
  const { data: step } = await svc
    .from("workflow_run_steps")
    .select("step_index, status")
    .eq("run_id", params.runId)
    .eq("step_key", params.stepKey)
    .single()

  if (!step) return { success: false, error: "Step not found" }
  if (step.status !== "needs_approval") {
    return { success: false, error: `Step is ${step.status}, cannot approve` }
  }

  const { error: approvedStepErr } = await svc
    .from("workflow_run_steps")
    .update({ status: "done" } satisfies StepStatusWrite)
    .eq("run_id", params.runId)
    .eq("step_index", step.step_index)
  if (approvedStepErr) console.error(`[workflow-engine] approved step NOT marked done: ${approvedStepErr.message}`)

  const { error: resumeErr } = await svc
    .from("workflow_runs")
    .update({
      status: "running",
      current_step_index: step.step_index + 1,
    })
    .eq("id", params.runId)
  if (resumeErr) console.error(`[workflow-engine] approved run NOT resumed: ${resumeErr.message}`)

  return await advanceRun(params.runId)
}

// ---------------------------------------------------------------------------
// cancelRun
// ---------------------------------------------------------------------------

export async function cancelRun(runId: string, reason?: string): Promise<RunResult> {
  const svc = createServiceClient()
  const { error: cancelErr } = await svc
    .from("workflow_runs")
    .update({
      status: "cancelled",
      completed_at: new Date().toISOString(),
      error_message: reason ?? "Cancelled by user",
    })
    .eq("id", runId)
  if (cancelErr) console.error(`[workflow-engine] run NOT marked cancelled: ${cancelErr.message}`)
  return { success: true, runId, status: "cancelled" }
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

async function completeRun(runId: string, mission: RunMission | null = null): Promise<RunResult> {
  const svc = createServiceClient()
  const { error: completeErr } = await svc
    .from("workflow_runs")
    .update({
      status: "completed",
      completed_at: new Date().toISOString(),
    })
    .eq("id", runId)
  if (completeErr) console.error(`[workflow-engine] run NOT marked completed: ${completeErr.message}`)

  // A `workflow` mission IS its run: the run completing is the objective met — judged by
  // completeMission against the mission's own criteria (lane 104F wire), never asserted here. Any
  // other mission type keeps running; the run was one of its actions (attachAction at start).
  if (mission && mission.missionType === "workflow" && !completeErr) {
    try {
      const { completeMission } = await import("@/lib/kernel/missions")
      const r = await completeMission({ brokerageId: mission.brokerageId, missionId: mission.missionId, reason: `workflow run ${runId} completed`, actor: { type: "manager", id: "campaign_orchestrator" } }, svc as any)
      if (!r.ok && !r.reason.startsWith("invalid_transition")) console.error(`[workflow-engine] mission ${mission.missionId} NOT completed on run ${runId}: ${r.reason}`)
    } catch (e) { console.error(`[workflow-engine] mission completion failed: ${e instanceof Error ? e.message : String(e)}`) }
  }
  // WAVE 105A: a delegation this run served RETURNS its result through the delegation service —
  // the step outputs are what the assigned manager hands back to the requesting manager.
  if (!completeErr) await settleRunDelegation(svc, runId, "completed", null)
  return { success: true, runId, status: "completed" }
}

/**
 * WAVE 105A — the run → delegation seam (lib/kernel/manager-delegation.ts settleDelegationForRun):
 * tenant from the run row; a run no delegation rode is a no-op. Best-effort, never throws.
 */
async function settleRunDelegation(svc: ReturnType<typeof createServiceClient>, runId: string, outcome: "completed" | "failed", detail: string | null): Promise<void> {
  try {
    const { settleDelegationForRun } = await import("@/lib/kernel/manager-delegation")
    const r = await settleDelegationForRun({ runId, outcome, detail, actor: { type: "manager", id: "listing_concierge" } }, svc as any)
    if (r && !r.ok && !r.reason.startsWith("invalid_transition")) console.error(`[workflow-engine] delegation for run ${runId} NOT settled (${outcome}): ${r.reason}`)
  } catch (e) { console.error(`[workflow-engine] delegation settlement failed: ${e instanceof Error ? e.message : String(e)}`) }
}
