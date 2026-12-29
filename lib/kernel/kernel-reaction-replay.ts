// lib/kernel/kernel-reaction-replay.ts
//
// THE KERNEL BUS HEALS ITSELF — replay of a kernel event whose REACTION failed (cron_manager; owner, 2026-12-11: "make sure
// you coded self healing in the complete app"; addendum §5: "Operational retries, missed sends, dead-letter queue and
// recovery → cron_manager; the domain manager whose task failed remains accountable"). Closes OI-Y11-2.
//
// AUDITED FIRST (orphan doctrine — extend, never a fourth system). Every typed kernel event reaches ONE fan-out,
// processKernelEvent (lib/kernel/notification-engine.ts), which already writes ONE receipt per reaction through
// withActionLedger: action `kernel.reaction.<event>`, keyed by the lifecycle event (tenant + entity + action + cycle). The
// ledger already gives the three things a dead-letter queue needs — at-most-once (an EXECUTED key replays nothing), a
// bounded retry (a FAILED key is re-claimed, attempts + 1) and a stop (LEDGER_FAILURE_LOOP_CAP failures stamp
// `loop_stopped`, and the OS health supervisor's `ledger_loop_stops` detector hands it to a person). What did NOT exist:
//   1. anything that ever re-drove a failed receipt — `emitKernelEvent` returned `fanOutOk: false` and the event was lost;
//   2. a receipt for a reaction that threw BEFORE its claim (a refused import or halt read): there was no row to find;
//   3. the routing a replay needs (contact / deal / listing / agent ids, suppressEnrollment): the lifecycle_events row
//      keeps only the entity and the metadata.
// BUILT on the survivors: the receipt now carries `replay_envelope` (the routing, never the metadata — that is re-read from
// the lifecycle row), a pre-claim throw records a FAILED receipt under the SAME key (recordFailedAction, the ledger's one
// writer), and this sweep re-drives each failed receipt through processKernelEvent itself on the reaper net's HEALTH lane
// (every tenant, the 30-minute manager-signals cron — no new cron). The staff bell is not rung twice: a replay skips a
// person who already holds this event's notification for this entity (replaySince). A loop-stopped key never acts again.
//
// BLIND SPOTS (published, not hidden): a reaction with no lifecycle event id has no cycle and so no idempotency key — it is
// never replayed (a direct processKernelEvent caller that passes none); a missing service credential leaves nowhere to record
// anything; the reactor's downstream halves are trusted to be repeat-safe by their own gates (sequence cooldown, portal
// dedupe, transparency window — lib/kernel/emit.ts names them); a receipt older than KERNEL_REPLAY_LOOKBACK_HOURS is left to
// the human surfaces (a two-day-old welcome is no longer a welcome). A reaction whose process DIED mid-run (RA13) is promoted,
// past REACTION_CLAIM_LEASE_MINUTES, to failed / died_mid_run (promoteDiedReactionClaims, foot of this file) — never shown done.

import type { SupabaseClient } from "@supabase/supabase-js"
import { KernelEvent } from "@/lib/kernel/events"
import { LEDGER_LOOP_STOPPED, promoteDeadLedgerClaims } from "@/lib/kernel/action-ledger"

type Svc = SupabaseClient<any, any, any>

/** The typed events (lib/kernel/emit.ts isKernelEventValue reads the same enum; not imported — emit imports the reactor). */
const TYPED_EVENTS = new Set<string>(Object.values(KernelEvent))

export const KERNEL_REACTION_ACTION_PREFIX = "kernel.reaction."
/** A receipt younger than this may still be settling (a slow reactor) — never replayed under it. */
export const KERNEL_REPLAY_GRACE_MINUTES = 15
/** Recovery is for hours, not weeks: an older failed reaction is left to the human surfaces. */
export const KERNEL_REPLAY_LOOKBACK_HOURS = 48
/** At most this many receipts are RE-DRIVEN per tenant per tick. */
export const KERNEL_REPLAY_BATCH = 50
/** Candidates READ per tick. A receipt this sweep can never re-drive (no cycle, its lifecycle row gone, another entity) stays
 *  failed and inside the window, so the read reaches past them: up to this many, oldest first, are read to find BATCH re-drivable. */
const KERNEL_REPLAY_READ = KERNEL_REPLAY_BATCH * 4

/** The routing processKernelEvent forwards to the reactor — what the lifecycle row does NOT keep. */
export const REPLAY_ENVELOPE_KEYS = [
  "contactId", "buyerContactId", "sellerContactId", "transactionId", "listingId", "agentUserId",
  "complianceEventId", "activityId", "suppressEnrollment",
] as const
export type ReplayEnvelopeKey = (typeof REPLAY_ENVELOPE_KEYS)[number]
export type ReplayEnvelope = Partial<Record<Exclude<ReplayEnvelopeKey, "suppressEnrollment">, string>> & { suppressEnrollment?: boolean }

/** PURE — the routing half of processKernelEvent's params, as the receipt stores it (strings and the one boolean only). */
export function reactionEnvelope(params: Partial<Record<ReplayEnvelopeKey, unknown>>): ReplayEnvelope {
  const out: Record<string, unknown> = {}
  for (const k of REPLAY_ENVELOPE_KEYS) {
    const v = params[k]
    if (k === "suppressEnrollment") { if (v === true) out[k] = true; continue }
    if (typeof v === "string" && v.trim()) out[k] = v.trim()
  }
  return out as ReplayEnvelope
}

/**
 * PURE — may processKernelEvent react when its claim did NOT come back "claimed"? Only for a REFUSED claim that the ledger
 * could not make (the long-standing "a refusing ledger changes nothing" rule). A LOOP-STOPPED key is the ledger saying this
 * exact reaction failed LEDGER_FAILURE_LOOP_CAP times unchanged — acting anyway would be the storm the cap exists to stop.
 * An executed / unknown / in-flight key never acts again.
 */
export function reactsOnNonActingClaim(claim: { kind: string; error?: string }, opts: { replaying?: boolean } = {}): boolean {
  // A REPLAY never reacts on a claim it could not make. That reaction already ran and failed once, and only a successful
  // re-claim raises `attempts`. Reacting without one would re-drive the reaction on every tick for the whole window, with the
  // loop cap never reached. The receipt stays failed, and a later tick re-claims it once the ledger answers.
  if (opts.replaying) return false
  return claim.kind === "refused" && !String(claim.error ?? "").startsWith(LEDGER_LOOP_STOPPED)
}

export interface FailedReactionRow {
  id: string
  brokerage_id: string | null
  action: string | null
  subject_type: string | null
  subject_id: string | null
  attempts: number | null
  outcome: string | null
  detail: Record<string, unknown> | null
}
export interface LifecycleRowForReplay {
  id: string
  brokerage_id: string | null
  entity_type: string | null
  entity_id: string | null
  metadata: Record<string, unknown> | null
  created_at: string | null
}
export interface ReplayParams extends ReplayEnvelope {
  event: KernelEvent
  brokerageId: string
  entityType: string
  entityId: string
  lifecycleEventId: string
  metadata: Record<string, unknown> | null
  replaySince: string
}

/** PURE — the lifecycle event a failed receipt names (its cycle), or null. */
function receiptLifecycleId(row: FailedReactionRow): string | null {
  const v = row.detail && typeof row.detail === "object" ? (row.detail as Record<string, unknown>).lifecycle_event_id : null
  return typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null
}

/**
 * PURE — what a replay of this failed receipt would hand processKernelEvent, or why it must not run. The lifecycle row must
 * be THE row the receipt names, in THE receipt's tenant, about THE receipt's entity — a mismatch is refused, never repaired.
 * Module-private: test:kernel-reaction-replay drives every refusal through replayFailedKernelReactions, its only caller.
 */
function replayPlan(
  row: FailedReactionRow,
  lifecycle: LifecycleRowForReplay | null,
  brokerageId: string,
): { ok: true; params: ReplayParams } | { ok: false; reason: string } {
  if (row.brokerage_id !== brokerageId) return { ok: false, reason: "wrong_tenant" }
  const action = row.action ?? ""
  if (!action.startsWith(KERNEL_REACTION_ACTION_PREFIX)) return { ok: false, reason: "not_a_kernel_reaction" }
  const event = action.slice(KERNEL_REACTION_ACTION_PREFIX.length)
  if (!TYPED_EVENTS.has(event)) return { ok: false, reason: "not_a_typed_kernel_event" }
  const cycle = receiptLifecycleId(row)
  if (!cycle) return { ok: false, reason: "no_lifecycle_cycle" }
  if (!lifecycle || lifecycle.id !== cycle) return { ok: false, reason: "lifecycle_row_missing" }
  if (lifecycle.brokerage_id !== brokerageId) return { ok: false, reason: "lifecycle_wrong_tenant" }
  if (!lifecycle.entity_type || !lifecycle.entity_id) return { ok: false, reason: "lifecycle_no_entity" }
  if (lifecycle.entity_type !== row.subject_type || lifecycle.entity_id !== row.subject_id) return { ok: false, reason: "entity_mismatch" }
  const stored = (row.detail as Record<string, unknown>).replay_envelope
  const envelope = reactionEnvelope(stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {})
  return {
    ok: true,
    params: {
      ...envelope,
      event: event as KernelEvent,
      brokerageId,
      entityType: lifecycle.entity_type,
      entityId: lifecycle.entity_id,
      lifecycleEventId: cycle,
      metadata: lifecycle.metadata ?? null,
      replaySince: lifecycle.created_at ?? new Date(0).toISOString(),
    },
  }
}

export interface KernelReplayResult {
  /** RA13: claims that outlived any run, promoted proposed → failed / died_mid_run THIS tick (re-driven on the next one). */
  promoted: number
  scanned: number
  /** Replays whose receipt now reads executed or skipped (a held autonomy decision is a settled reaction too). */
  reaped: number
  /** Loop-stopped keys handed to a person (the os-health `ledger_loop_stops` detector), plus replays that ended loop-stopped. */
  escalated: number
  skipped: Array<{ id: string; reason: string }>
  errors: string[]
}

type Processor = (params: ReplayParams) => Promise<void>

/**
 * THE SWEEP — one tenant, one tick. Reads the tenant's FAILED kernel-reaction receipts inside the window, re-reads each
 * receipt's lifecycle row, and re-drives the reaction through processKernelEvent with the SAME cycle: the ledger re-claims
 * the failed key (attempts + 1), or — at the cap — stamps it loop_stopped and refuses, which is the escalation. Every read
 * error is said; a refused read replays nothing.
 */
export async function replayFailedKernelReactions(
  brokerageId: string,
  svc: Svc,
  opts: { now?: Date; process?: Processor } = {},
): Promise<KernelReplayResult> {
  const now = opts.now ?? new Date()
  const out: KernelReplayResult = { promoted: 0, scanned: 0, reaped: 0, escalated: 0, skipped: [], errors: [] }
  const promoted = await promoteDiedReactionClaims(brokerageId, svc, KERNEL_REACTION_ACTION_PREFIX, now, out.errors)
  if (promoted === null) return out // the ledger refused the read: nothing is promoted or replayed this tick, and it is said once
  out.promoted = promoted
  const since = new Date(now.getTime() - KERNEL_REPLAY_LOOKBACK_HOURS * 3_600_000).toISOString()
  const settledBefore = new Date(now.getTime() - KERNEL_REPLAY_GRACE_MINUTES * 60_000).toISOString()
  const { data, error } = await svc.from("agent_action_ledger")
    .select("id, brokerage_id, action, subject_type, subject_id, attempts, outcome, detail")
    .eq("brokerage_id", brokerageId)
    .like("action", `${KERNEL_REACTION_ACTION_PREFIX}%`)
    .eq("status", "failed")
    .gte("created_at", since)
    .lte("updated_at", settledBefore)
    // The loop stop is excluded IN THE QUERY, before the limit. Filtered after it, 50 loop-stopped receipts from one outage
    // would fill every read and starve the newer failures for the whole window (review, 2026-12-11). A bare `.neq` would drop
    // a NULL outcome too (SQL `<>`), so NULL is admitted explicitly: a failed receipt is a candidate whatever its outcome says,
    // unless it says loop_stopped (that key belongs to a person now).
    .or(`outcome.is.null,outcome.neq.${LEDGER_LOOP_STOPPED}`)
    .order("created_at", { ascending: true })
    .limit(KERNEL_REPLAY_READ)
  if (error) { out.errors.push(`failed reactions could not be read: ${error.message}`); return out }
  const rows = ((data ?? []) as FailedReactionRow[]).filter((r) => r.outcome !== LEDGER_LOOP_STOPPED)
  out.scanned = rows.length
  if (rows.length === 0) return out

  const ids = [...new Set(rows.map(receiptLifecycleId).filter((x): x is string => !!x))]
  const lifecycleById = new Map<string, LifecycleRowForReplay>()
  if (ids.length > 0) {
    const { data: lc, error: lcErr } = await svc.from("lifecycle_events")
      .select("id, brokerage_id, entity_type, entity_id, metadata, created_at")
      .eq("brokerage_id", brokerageId).in("id", ids)
    if (lcErr) { out.errors.push(`lifecycle rows could not be read: ${lcErr.message}`); return out }
    for (const r of (lc ?? []) as LifecycleRowForReplay[]) lifecycleById.set(r.id, r)
  }

  const process: Processor = opts.process ?? (async (p) => {
    const { processKernelEvent } = await import("@/lib/kernel/notification-engine")
    await processKernelEvent(p)
  })
  const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
  let driven = 0
  for (const row of rows) {
    const cycle = receiptLifecycleId(row)
    const plan = replayPlan(row, cycle ? lifecycleById.get(cycle) ?? null : null, brokerageId)
    if (!plan.ok) { out.skipped.push({ id: row.id, reason: plan.reason }); continue }
    if (driven >= KERNEL_REPLAY_BATCH) { out.skipped.push({ id: row.id, reason: "batch_full" }); continue }
    driven++
    let threw: string | null = null
    try { await process(plan.params) } catch (e) { threw = (e as Error)?.message ?? String(e) }
    // What the ledger says now — the receipt, not the absence of a throw, is the verdict.
    const { data: after, error: afterErr } = await svc.from("agent_action_ledger").select("status, outcome").eq("id", row.id).eq("brokerage_id", brokerageId).maybeSingle()
    if (afterErr) { out.errors.push(`receipt ${row.id} could not be re-read: ${afterErr.message}`); continue }
    const status = (after as { status?: string } | null)?.status ?? null
    const outcome = (after as { outcome?: string } | null)?.outcome ?? null
    const healed = status === "executed" || status === "skipped"
    const stopped = outcome === LEDGER_LOOP_STOPPED
    if (healed) out.reaped++
    else if (stopped) out.escalated++
    else if (threw) out.errors.push(`replay of ${row.action} (${cycle}) threw: ${threw}`)
    await recordSelfHeal(svc, {
      brokerageId, domain: "data_flow", subject: `lifecycle_event:${cycle}`, action: "replay_kernel_reaction",
      outcome: healed ? "healed" : stopped ? "escalated" : "failed",
      detail: { receipt_id: row.id, event: plan.params.event, attempts_before: row.attempts ?? null, status_after: status, outcome_after: outcome, ...(threw ? { error: threw } : {}) },
    })
  }
  return out
}

// ─── WAVE 159 round Z (lane ZB — Z18 / RA13): THE ORCHESTRATOR'S REGISTERED REACTIONS HEAL THE SAME WAY ───────────────────
// The arbitration census still listed three orchestrator events whose reaction had no retry, sweep or escalation on its path
// (journey.all_tasks_done, journey.stage_completed, video.script_approved): lib/orchestrator/internal.ts logged a failed
// reaction to event_processing_log, stamped the lifecycle row processed, and moved on. That dispatch now writes ONE receipt per
// registered reaction (action `orchestrator.reaction.<event type>`, keyed by the lifecycle event), and this sweep — on the SAME
// reaper-net entry as the kernel replay, the same window, batch and grace — re-drives each FAILED receipt with its ORIGINAL
// lifecycle event through lib/orchestrator/internal.ts redriveOrchestratorReaction. The ledger bounds it (a failed key is
// re-claimed, attempts + 1; at LEDGER_FAILURE_LOOP_CAP it stamps loop_stopped and refuses, which os-health's ledger_loop_stops
// hands to a person). Every outcome is a self_heal_events row (replay_orchestrator_reaction). No new cron, table or dispatcher.
//
// BLIND SPOTS: a lifecycle row that was deleted, moved tenant or changed type is refused (never repaired); a receipt older than
// the lookback is left to the human surfaces (os-health event_backlog). A reaction that died mid-run is no longer one (RA13): its
// `proposed` receipt is promoted past the lease by promoteDiedReactionClaims below, then re-driven like any failed receipt.

/** The ONE spelling of the orchestrator receipt's action prefix (lib/orchestrator/internal.ts writes it; this sweep reads it). */
const ORCHESTRATOR_REACTION_ACTION_PREFIX = "orchestrator.reaction."
/**
 * The receipt's action for one orchestrator event type. The ledger takes `domain.entity.action` — three segments — and an
 * event type carries its own dot (`journey.all_tasks_done`), so the dot is spelled `__` (`orchestrator.reaction.journey__all_tasks_done`).
 * Never decoded: the sweep re-derives it from the lifecycle row's own type and compares (event_type_mismatch otherwise).
 */
export function orchestratorReactionAction(eventType: string): string {
  return `${ORCHESTRATOR_REACTION_ACTION_PREFIX}${eventType.replace(/\./g, "__").replace(/[^a-z0-9_]/g, "_")}`
}

export interface LifecycleEventForRedrive {
  id: string
  brokerage_id: string | null
  event_type: string | null
  entity_type: string | null
  entity_id: string | null
  metadata: Record<string, unknown> | null
  actor_user_id: string | null
  source: string | null
  created_at: string | null
}
/** The orchestrator's Event, rebuilt from its lifecycle row exactly as lib/events/lifecycle-event-core.ts dispatched it. */
export interface RedriveEvent {
  id: string; brokerage_id: string; event_type: string; payload: Record<string, any>; user_id?: string
  source: "ui" | "webhook" | "system" | "cron"; entity_type?: string; entity_id?: string; created_at: string
}
type Redriver = (event: RedriveEvent) => Promise<{ success: boolean; error?: string }>

/** PURE — the event a failed orchestrator receipt names, rebuilt from ITS lifecycle row, or why it must not run. */
function orchestratorRedrivePlan(
  row: FailedReactionRow,
  lifecycle: LifecycleEventForRedrive | null,
  brokerageId: string,
): { ok: true; event: RedriveEvent } | { ok: false; reason: string } {
  if (row.brokerage_id !== brokerageId) return { ok: false, reason: "wrong_tenant" }
  const action = row.action ?? ""
  if (!action.startsWith(ORCHESTRATOR_REACTION_ACTION_PREFIX)) return { ok: false, reason: "not_an_orchestrator_reaction" }
  const cycle = receiptLifecycleId(row)
  if (!cycle) return { ok: false, reason: "no_lifecycle_cycle" }
  if (!lifecycle || lifecycle.id !== cycle) return { ok: false, reason: "lifecycle_row_missing" }
  if (lifecycle.brokerage_id !== brokerageId) return { ok: false, reason: "lifecycle_wrong_tenant" }
  const eventType = lifecycle.event_type ?? ""
  const written = row.detail?.event_type
  if (!eventType || orchestratorReactionAction(eventType) !== action || (typeof written === "string" && written !== eventType)) {
    return { ok: false, reason: "event_type_mismatch" }
  }
  if (row.subject_type !== "lifecycle_event" || row.subject_id !== cycle) return { ok: false, reason: "subject_mismatch" }
  const source = lifecycle.source === "ui" || lifecycle.source === "webhook" || lifecycle.source === "cron" ? lifecycle.source : "system"
  return {
    ok: true,
    event: {
      id: cycle, brokerage_id: brokerageId, event_type: eventType, payload: (lifecycle.metadata ?? {}) as Record<string, any>,
      ...(lifecycle.actor_user_id ? { user_id: lifecycle.actor_user_id } : {}), source,
      ...(lifecycle.entity_type ? { entity_type: lifecycle.entity_type } : {}), ...(lifecycle.entity_id ? { entity_id: lifecycle.entity_id } : {}),
      created_at: lifecycle.created_at ?? new Date(0).toISOString(),
    },
  }
}

/**
 * THE ORCHESTRATOR SWEEP — one tenant, one tick (Z18 / RA13). Reads the tenant's FAILED orchestrator receipts inside the window,
 * re-reads each receipt's lifecycle row, and re-drives the reaction with the SAME event: the ledger re-claims the failed key, or
 * at the cap stamps it loop_stopped and refuses — the escalation. The receipt, not the absence of a throw, is the verdict.
 */
export async function replayFailedOrchestratorReactions(
  brokerageId: string,
  svc: Svc,
  opts: { now?: Date; redrive?: Redriver } = {},
): Promise<KernelReplayResult> {
  const now = opts.now ?? new Date()
  const out: KernelReplayResult = { promoted: 0, scanned: 0, reaped: 0, escalated: 0, skipped: [], errors: [] }
  const promoted = await promoteDiedReactionClaims(brokerageId, svc, ORCHESTRATOR_REACTION_ACTION_PREFIX, now, out.errors)
  if (promoted === null) return out // the ledger refused the read: nothing is promoted or replayed this tick, and it is said once
  out.promoted = promoted
  const since = new Date(now.getTime() - KERNEL_REPLAY_LOOKBACK_HOURS * 3_600_000).toISOString()
  const settledBefore = new Date(now.getTime() - KERNEL_REPLAY_GRACE_MINUTES * 60_000).toISOString()
  const { data, error } = await svc.from("agent_action_ledger")
    .select("id, brokerage_id, action, subject_type, subject_id, attempts, outcome, detail")
    .eq("brokerage_id", brokerageId)
    .like("action", `${ORCHESTRATOR_REACTION_ACTION_PREFIX}%`)
    .eq("status", "failed")
    .gte("created_at", since)
    .lte("updated_at", settledBefore)
    .or(`outcome.is.null,outcome.neq.${LEDGER_LOOP_STOPPED}`)
    .order("created_at", { ascending: true })
    .limit(KERNEL_REPLAY_READ)
  if (error) { out.errors.push(`failed orchestrator reactions could not be read: ${error.message}`); return out }
  const rows = ((data ?? []) as FailedReactionRow[]).filter((r) => r.outcome !== LEDGER_LOOP_STOPPED)
  out.scanned = rows.length
  if (rows.length === 0) return out

  const ids = [...new Set(rows.map(receiptLifecycleId).filter((x): x is string => !!x))]
  const lifecycleById = new Map<string, LifecycleEventForRedrive>()
  if (ids.length > 0) {
    const { data: lc, error: lcErr } = await svc.from("lifecycle_events")
      .select("id, brokerage_id, event_type, entity_type, entity_id, metadata, actor_user_id, source, created_at")
      .eq("brokerage_id", brokerageId).in("id", ids)
    if (lcErr) { out.errors.push(`lifecycle rows could not be read: ${lcErr.message}`); return out }
    for (const r of (lc ?? []) as LifecycleEventForRedrive[]) lifecycleById.set(r.id, r)
  }

  const redrive: Redriver = opts.redrive ?? (async (e) => {
    const { redriveOrchestratorReaction } = await import("@/lib/orchestrator/internal")
    return redriveOrchestratorReaction(e)
  })
  const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
  let driven = 0
  for (const row of rows) {
    const cycle = receiptLifecycleId(row)
    const plan = orchestratorRedrivePlan(row, cycle ? lifecycleById.get(cycle) ?? null : null, brokerageId)
    if (!plan.ok) { out.skipped.push({ id: row.id, reason: plan.reason }); continue }
    if (driven >= KERNEL_REPLAY_BATCH) { out.skipped.push({ id: row.id, reason: "batch_full" }); continue }
    driven++
    let threw: string | null = null
    try { await redrive(plan.event) } catch (e) { threw = (e as Error)?.message ?? String(e) }
    const { data: after, error: afterErr } = await svc.from("agent_action_ledger").select("status, outcome").eq("id", row.id).eq("brokerage_id", brokerageId).maybeSingle()
    if (afterErr) { out.errors.push(`receipt ${row.id} could not be re-read: ${afterErr.message}`); continue }
    const status = (after as { status?: string } | null)?.status ?? null
    const outcome = (after as { outcome?: string } | null)?.outcome ?? null
    const healed = status === "executed" || status === "skipped"
    const stopped = outcome === LEDGER_LOOP_STOPPED
    if (healed) out.reaped++
    else if (stopped) out.escalated++
    else if (threw) out.errors.push(`replay of ${row.action} (${cycle}) threw: ${threw}`)
    await recordSelfHeal(svc, {
      brokerageId, domain: "data_flow", subject: `lifecycle_event:${cycle}`, action: "replay_orchestrator_reaction",
      outcome: healed ? "healed" : stopped ? "escalated" : "failed",
      detail: { receipt_id: row.id, event_type: plan.event.event_type, attempts_before: row.attempts ?? null, status_after: status, outcome_after: outcome, ...(threw ? { error: threw } : {}) },
    })
  }
  return out
}

// ─── WAVE 159 round QZ (lane QH — RA13): A REACTION THAT DIED MID-RUN IS NOT LEFT "PROPOSED" ─────────────────────────────────
// withActionLedger claims a receipt `proposed` BEFORE the reaction runs and settles it after. A process that dies in between
// (a function killed at its time limit, a deploy, an out-of-memory) leaves the claim `proposed` for good: no retry may re-claim
// it (the ledger reads it as in flight), the two sweeps above read only `failed`, and a duplicate delivery of the same event was
// answered "in flight" and logged as a success. The receipt is the verdict, so the receipt is what is repaired:
//   · past REACTION_CLAIM_LEASE_MINUTES no run can still hold the claim — the lease is longer than the longest function this
//     app may run (vercel.json / route maxDuration, 600 s at most), and equal to the send lease (SEND_LEASE_TTL_MINUTES);
//   · each such claim is moved proposed → failed / died_mid_run by a COUNTED compare-and-set on (id, tenant, status, updated_at),
//     so a settle that lands first always wins and two workers never both move it — the write is the ledger's own
//     (lib/kernel/action-ledger.ts promoteDeadLedgerClaims), so agent_action_ledger keeps its one writer;
//   · the move stamps updated_at, so the re-drive waits out KERNEL_REPLAY_GRACE_MINUTES and happens on the NEXT tick — state is
//     re-read and reconciled before any retry. The re-drive goes through the ledger's own re-claim (attempts + 1), so a reaction
//     that dies every time is bounded by LEDGER_FAILURE_LOOP_CAP and then handed to a person (ledger_loop_stops).
// Repeat-safety is the replay's, unchanged: the staff bell skips a person who already holds the notification (replaySince), and
// every send the reaction made carries its OWN ledger row — a re-drive meets that row's executed / unknown state and never
// re-sends blindly (lib/outcomes/reconciliation-ledger.ts recoverOutcomeUnknownSends owns those, and leaves reaction receipts to
// this sweep).
// BLIND SPOT: a run that is still alive past the lease (a function with no time limit) would race the re-drive; no route here
// has one.

/** A reaction claim older than this has outlived any run that could still settle it. */
const REACTION_CLAIM_LEASE_MINUTES = 15
/** The outcome a promoted claim carries — one spelling, the one a person reading the receipt sees. */
const REACTION_DIED_MID_RUN = "died_mid_run"
/** The action prefixes whose dead claims THIS sweep owns (send recovery excludes them — one owner per receipt). */
export const REACTION_RECEIPT_PREFIXES = [KERNEL_REACTION_ACTION_PREFIX, ORCHESTRATOR_REACTION_ACTION_PREFIX] as const

/**
 * One tenant, one prefix: promote every claim past the lease. Returns how many moved, or null when the ledger refused the read
 * (the caller then stops — the same table would refuse its replay read too); every refusal is said in `errors`. The write is the
 * ledger's own (lib/kernel/action-ledger.ts promoteDeadLedgerClaims — the table keeps its one writer); the policy is this file's.
 */
async function promoteDiedReactionClaims(brokerageId: string, svc: Svc, prefix: string, now: Date, errors: string[]): Promise<number | null> {
  const r = await promoteDeadLedgerClaims(svc, {
    brokerageId, actionPrefix: prefix, leaseMinutes: REACTION_CLAIM_LEASE_MINUTES, now, outcome: REACTION_DIED_MID_RUN, limit: KERNEL_REPLAY_READ,
    error: `the reacting process stopped between its claim and its settle (no settle within ${REACTION_CLAIM_LEASE_MINUTES} min, longer than any function here may run) — recorded failed so the replay re-drives it under the same key; it was never done`,
  })
  errors.push(...r.errors)
  return r.promoted
}
