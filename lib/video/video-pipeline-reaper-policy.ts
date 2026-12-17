// lib/video/video-pipeline-reaper-policy.ts
// ─────────────────────────────────────────────────────────────────────────────
// PURE policy for reaping STALE video-pipeline workflows. The Director-commissioned reel pipeline
// (commissionVideo → director-reel-render → poll-did-videos → render-composition → delivery) has
// non-terminal states that should always make progress within minutes. If one sits too long, the
// workflow stalled (D-ID never finished, a render died, the worker never picked it up) and a manager
// must own it instead of letting it fall through the cracks. This decides keep vs escalate by state +
// age. No I/O — unit-testable; the runner feeds it the live rows.
//
// It is also the STALE WORKFLOW-RUN policy (bottom of this file): the one keep/escalate rule serves both reapers
// (wave 159, lane 159P — see "THE ONE STALE-RUN RULE").

export type VideoReapAction = "keep" | "escalate"

// How long each non-terminal state may sit before it's considered STALLED.
// Tuned to the crons: director-reel-render + composition-render-queue run every 5m; poll-did-videos
// every 2m; a healthy D-ID talk finishes in ~3-5m.
export const VIDEO_STALE_HOURS: Record<string, number> = {
  // m374 renamed these onto the canonical vocabulary. The two thresholds are
  // kept apart on purpose: `queued` means the Director staged it and no worker
  // ever picked it up, `generating` means a provider has it and never finished.
  // Collapsing them would lose the reaper's ability to say which half broke —
  // which is the whole reason it escalates to a named manager.
  queued: 2,      // staged, but no render worker ever executed it (was remotion_pending)
  generating: 3,  // the job is in flight and never reported completion (was
                  // rendering too, which carried a 2h threshold — folding it in
                  // here costs that lane an hour before it escalates, and says
                  // "in flight" rather than "never picked up". Accepted and
                  // recorded rather than papered over.)
}

/** Non-terminal states that are BLOCKED on a human, not stalled — never reaped (already actioned). */
const BLOCKED_STATES = new Set(["awaiting_presenter_setup"])

/**
 * Re-exported so the many readers that already import it from this module keep
 * working. THE LIST ITSELF LIVES IN lib/video/video-status.ts — a second copy
 * here is precisely the drift m374 removed, and the reaper is a CONSUMER of the
 * vocabulary, not its owner.
 *
 * It is now ["completed","published"] rather than five tokens: ready,
 * video_ready and uploaded all collapsed into `completed`, and `distributed`
 * into `published`.
 */
export { VIDEO_FINISHED_STATUSES } from "./video-status"
import { VIDEO_FINISHED_STATUSES as FINISHED } from "./video-status"

/** Terminal states — never reaped. `error` is included because one writer
 *  (listing-promo-hybrid-composite) used to emit it instead of `failed`; it is
 *  kept here so any pre-existing row is not reaped as if it were still running. */
// `error` and `cancelled` were listed here because one writer emitted them
// instead of `failed`. m374 retired both spellings and the CHECK now refuses
// them, so the only terminal failure token is `failed`.
const TERMINAL_STATES = new Set<string>([...FINISHED, "failed"])

export interface VideoReapInput {
  status: string
  ageHours: number
}

/** PURE. Should this video-pipeline row be escalated as a stalled workflow? */
export function classifyStaleVideo(input: VideoReapInput): VideoReapAction {
  return classifyStaleRun({ staleHours: VIDEO_STALE_HOURS, blocked: BLOCKED_STATES, terminal: TERMINAL_STATES }, input)
}

// ═══ THE ONE STALE-RUN RULE ══════════════════════════════════════════════════════════════════════
// The video reaper above and the workflow-run reaper below decide keep vs escalate the same way, from a status and
// an age. A terminal status is kept. A status blocked on a human is kept. An unknown status is kept, because reaping
// blindly is worse than waiting. A known non-terminal status is escalated once it reaches its threshold. Only the
// three vocabularies differ, so each reaper passes its own and the rule runs once.

interface StaleRunPolicy {
  staleHours: Readonly<Record<string, number>>
  blocked: ReadonlySet<string>
  terminal: ReadonlySet<string>
}

function classifyStaleRun(policy: StaleRunPolicy, input: { status: string; ageHours: number }): "keep" | "escalate" {
  if (policy.terminal.has(input.status)) return "keep"
  if (policy.blocked.has(input.status)) return "keep"
  const threshold = policy.staleHours[input.status]
  if (threshold === undefined) return "keep" // unknown non-terminal state — don't reap blindly
  return input.ageHours >= threshold ? "escalate" : "keep"
}

// ═══ STALE WORKFLOW RUNS (the chain engine: listing-appt-prep, etc.) ═════════════════════════════
// A chain stuck mid-execution ('running'/'pending') past a threshold has stalled and must get a manager owner
// (campaign_orchestrator owns workflow_runs) instead of falling through the cracks. Chains intentionally WAITING on
// a human ('paused'/'needs_approval') are never reaped. Its runner is lib/workflow-orchestrator/stale-run-reaper.ts.
//
// MERGED (orphan doctrine §1.1, CLAUDE.md §6; wave 159, lane 159P). lib/workflow-orchestrator/stale-run-policy.ts was
// classifyStaleVideo's body written a second time, token for token, with the workflow vocabulary. Merged over:
//   - the thresholds (running 2h, pending 2h);
//   - the blocked set (paused, needs_approval);
//   - the terminal set (completed, done, failed, cancelled);
//   - the keep-unknown rule;
//   - the exported names classifyStaleWorkflowRun, WORKFLOW_RUN_STALE_HOURS, WorkflowRunReapAction and
//     WorkflowRunReapInput.
// The survivor is this file rather than the generic one because lib/kernel/reporting-autonomy.ts, held by another
// lane this wave, imports VIDEO_FINISHED_STATUSES from here. Parity: scripts/wave159-p-guard.ts §3 drives both
// classifiers across every status in both vocabularies × ages on both sides of each threshold.

export type WorkflowRunReapAction = "keep" | "escalate"

/** A chain run still actively executing should complete within minutes — even with video renders,
 *  well under an hour. 2h is a conservative stalled threshold (no false-reaping a legit long chain). */
export const WORKFLOW_RUN_STALE_HOURS: Record<string, number> = {
  running: 2,
  pending: 2,
}

/** Waiting on a human / a condition — intentional, never stale. */
const WORKFLOW_RUN_BLOCKED_STATES = new Set(["paused", "needs_approval"])

/** Terminal — never reaped. */
const WORKFLOW_RUN_TERMINAL_STATES = new Set(["completed", "done", "failed", "cancelled"])

export interface WorkflowRunReapInput {
  status: string
  ageHours: number
}

/** PURE. Should this workflow_run be escalated as a stalled chain? */
export function classifyStaleWorkflowRun(input: WorkflowRunReapInput): WorkflowRunReapAction {
  return classifyStaleRun({ staleHours: WORKFLOW_RUN_STALE_HOURS, blocked: WORKFLOW_RUN_BLOCKED_STATES, terminal: WORKFLOW_RUN_TERMINAL_STATES }, input)
}
