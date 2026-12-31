// lib/kernel/nothing-dropped-runner.ts
//
// Gathers the live "awaiting / no-next-action" rows across entities and ranks them into ONE
// dropping-balls card. READ-ONLY by default (a sweep never writes) — opt into publish to escalate
// a gated digest. Composes the awaiting states; the per-entity monitors still work each lane.
// Contacts + transactions are intentionally excluded — the stale-contact monitor + deadline
// watcher own those; this unifies the lanes nothing else unifies.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

// TOMBSTONE: lib/kernel/nothing-dropped.ts merged here (its one importer); this file is the survivor.
// lib/kernel/nothing-dropped.ts
//
// THE NOTHING-DROPPED SWEEP — the live-data proof of the core promise: nothing falls through the
// cracks. The system already has per-entity safety nets (stale-contact monitor, lead ghost
// detection, deadline watcher, approval office-hours). What NONE of them provide is ONE unified,
// ranked, cross-entity view — "here is everything that will drop today if untouched, worst first."
// That single card is what lets an agent/team/broker TRUST the AI team with their book (the anxiety
// this kills: "what am I forgetting / about to lose?"). This composes the awaiting states; it does
// not replace the monitors that work each lane.
//
// PURE — no I/O (the proof pins the detection + ranking). The runner gathers live awaiting rows.

type DropEntity =
  | "lead" | "lead_followup" | "contact" | "showing_request" | "offer" | "approval" | "manager_signal" | "task"

/** Hours an entity may sit in an "awaiting / no-next-action" state before it's DROPPING. */
export const DEFAULT_SLA_HOURS: Record<DropEntity, number> = {
  lead:            1,        // not first-touched within the speed-to-lead window
  lead_followup:   72,       // first-touched, but the next email/direct-mail push is overdue
  showing_request: 4,        // a pending showing not confirmed
  offer:           2,        // an untouched offer — the most time-critical
  approval:        4,        // a proposed action past the office-hours SLA
  manager_signal:  24,       // an unconsumed inter-manager signal
  task:            0,        // any time past its due date
  contact:         14 * 24,  // not touched in 14 days
}

/** Relative cost of dropping THIS kind of ball — an untouched offer hurts far more than a stale contact. */
export const CRITICALITY: Record<DropEntity, number> = {
  offer: 3, showing_request: 2.5, approval: 2, lead: 1.8, lead_followup: 1.6, task: 1.5, manager_signal: 1, contact: 1,
}

export interface DropCandidate {
  entityType: DropEntity
  entityId: string
  /** How long it's been sitting in the awaiting state. */
  ageHours: number
  /** True when a next action IS scheduled/owned (a sequence step, a confirmed time, etc.) — then it isn't dropping. */
  hasNextAction: boolean
  /** Optional human label for the card. */
  label?: string
}

interface DroppingBall {
  entityType: DropEntity
  entityId: string
  ageHours: number
  slaHours: number
  overdueHours: number
  /** Ranking score — how badly this is dropping, weighted by what it costs to lose. */
  severity: number
  reason: string
  label?: string
}

/** Pure: from a cross-entity candidate list, return the balls that are DROPPING (past SLA, no next
 *  action), ranked worst-first by severity = overdue × criticality. Within-SLA or owned → excluded. */
export function findDroppingBalls(
  candidates: DropCandidate[],
  slaHours: Record<DropEntity, number> = DEFAULT_SLA_HOURS,
): DroppingBall[] {
  const dropping: DroppingBall[] = []
  for (const c of candidates) {
    if (c.hasNextAction) continue
    const sla = slaHours[c.entityType]
    const overdueHours = c.ageHours - sla
    if (overdueHours <= 0) continue
    dropping.push({
      entityType: c.entityType,
      entityId: c.entityId,
      ageHours: c.ageHours,
      slaHours: sla,
      overdueHours,
      severity: overdueHours * (CRITICALITY[c.entityType] ?? 1),
      reason: `${c.entityType.replace("_", " ")} sat ${Math.round(c.ageHours)}h with no next action (SLA ${sla}h) — ${Math.round(overdueHours)}h overdue`,
      label: c.label,
    })
  }
  return dropping.sort((a, b) => b.severity - a.severity)
}

interface SweepSummary {
  total: number
  byEntity: Partial<Record<DropEntity, number>>
  /** The worst N, ready for the ranked "about to drop" card. */
  top: DroppingBall[]
}

/** Pure: roll a dropping list into a card summary (top N worst). */
export function summarizeSweep(dropping: DroppingBall[], topN = 10): SweepSummary {
  const byEntity: Partial<Record<DropEntity, number>> = {}
  for (const d of dropping) byEntity[d.entityType] = (byEntity[d.entityType] ?? 0) + 1
  return { total: dropping.length, byEntity, top: dropping.slice(0, topN) }
}


type Svc = ReturnType<typeof createServiceClient>

const hoursSince = (iso: string | null): number => (iso ? (Date.now() - new Date(iso).getTime()) / 3_600_000 : 0)
/** Age from the MOST RECENT of several timestamps (0 if none) — "how long since the last touch". */
const hoursSinceLatest = (...isos: (string | null)[]): number => {
  const ts = isos.filter(Boolean).map((s) => new Date(s as string).getTime())
  return ts.length ? (Date.now() - Math.max(...ts)) / 3_600_000 : 0
}

async function gather(
  svc: Svc, table: string, select: string, filter: (q: any) => any,
  entityType: DropEntity, age: (r: any) => number, label: (r: any) => string,
): Promise<DropCandidate[]> {
  try {
    const { data } = await filter(svc.from(table).select(select).limit(500))
    return ((data ?? []) as Record<string, any>[]).map((r) => ({
      entityType, entityId: r.id, ageHours: age(r), hasNextAction: false, label: label(r),
    }))
  } catch { return [] }
}

/** Sweep a brokerage's actionable entities for anything past SLA with no next action. Read-only. */
export async function runNothingDroppedSweep(
  brokerageId: string,
  opts: { topN?: number } = {},
  client?: Svc,
): Promise<SweepSummary> {
  const svc = client ?? createServiceClient()

  const candidates: DropCandidate[] = [
    // A pending showing nobody confirmed.
    ...(await gather(svc, "showing_requests", "id, created_at", (q) => q.eq("brokerage_id", brokerageId).eq("status", "pending"),
      "showing_request", (r) => hoursSince(r.created_at), () => "pending showing")),
    // A proposed action awaiting approval (office-hours SLA).
    ...(await gather(svc, "agent_client_messages", "id, created_at", (q) => q.eq("brokerage_id", brokerageId).eq("status", "proposed"),
      "approval", (r) => hoursSince(r.created_at), () => "awaiting approval")),
    // An unconsumed inter-manager signal.
    ...(await gather(svc, "manager_signals", "id, created_at", (q) => q.eq("brokerage_id", brokerageId).eq("status", "open"),
      "manager_signal", (r) => hoursSince(r.created_at), () => "open signal")),
    // A lead never first-touched (ghost) — leads stay AI-ISA owned until conversion.
    ...(await gather(svc, "leads", "id, created_at", (q) => q.eq("brokerage_id", brokerageId).is("first_touched_at", null),
      "lead", (r) => hoursSince(r.created_at), () => "lead not first-touched")),
    // A first-touched lead whose NEXT email/direct-mail push is overdue (age from the last touch).
    ...(await gather(svc, "leads", "id, first_touched_at, last_contacted_at",
      (q) => q.eq("brokerage_id", brokerageId).not("first_touched_at", "is", null).eq("ai_isa_owner", true),
      "lead_followup", (r) => hoursSinceLatest(r.last_contacted_at, r.first_touched_at), () => "lead needs next email/mail push")),
  ]

  const dropping = findDroppingBalls(candidates)
  return summarizeSweep(dropping, opts.topN ?? 10)
}
