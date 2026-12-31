// ─── CLOSING-OVERDUE REAPER (Deal Coordinator) ───────────────────────────────
// Nothing-falls-through guard for the deal-level "blew past its close date and
// nobody noticed" failure. Scans non-terminal transactions whose estimated close
// date is past the grace window and escalates ONCE to the responsible agent so a
// stuck deal never sits silently. Mirrors the other reapers (scan → classify →
// idempotent escalate); the pure policy lives in closing-overdue-policy.ts.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"

// TOMBSTONE: lib/transactions/closing-overdue-policy.ts merged here (its one importer); this file is the survivor.
// ─── CLOSING-OVERDUE POLICY (Deal Coordinator reaper) ────────────────────────
// Pure, import-free policy for the deal-level "this should have closed by now"
// failure mode: a transaction whose ESTIMATED CLOSE DATE has passed by a grace
// window while the deal is still in a non-terminal status. Distinct from the
// per-milestone deadline-monitor (inspection/appraisal/financing) — this is the
// WHOLE DEAL silently slipping past its close date with nobody flagging it.
//
// Pure so it's unit-testable (scripts/closing-overdue-reaper-simulator.ts).

// Terminal transaction statuses — a deal here is DONE (closed/dead), never overdue.
// Sourced from transaction-stages STAGE_TO_STATUS_MAP ('closed'|'lost') plus the
// cancellation vocabulary used by closing-orchestration ('cancelled'|'terminated').
export const TERMINAL_TXN_STATUSES = new Set<string>([
  "closed",
  "lost",
  "cancelled",
  "terminated",
  "withdrawn",
  "dead",
])

// How far past the estimated close date before we flag it (a few days of slack
// is normal in real closings; a week past with no terminal status is a problem).
export const CLOSING_OVERDUE_GRACE_DAYS = 7

export type OverdueClosingAction = "keep" | "escalate"

export interface OverdueClosingInput {
  status: string | null | undefined
  estimatedCloseDate: string | null | undefined
  /** Caller passes "now" so the policy stays deterministic/testable. */
  now: Date
}

export function classifyOverdueClosing(input: OverdueClosingInput): OverdueClosingAction {
  const status = (input.status ?? "").toLowerCase().trim()
  if (status && TERMINAL_TXN_STATUSES.has(status)) return "keep" // already done
  if (!input.estimatedCloseDate) return "keep" // no expected date → can't be "overdue"

  const due = Date.parse(input.estimatedCloseDate)
  if (Number.isNaN(due)) return "keep"

  const graceMs = CLOSING_OVERDUE_GRACE_DAYS * 24 * 60 * 60 * 1000
  return input.now.getTime() - due > graceMs ? "escalate" : "keep"
}

/** Whole days a deal is past its estimated close date (>=0; 0 if not past/unknown). */
export function daysOverdue(estimatedCloseDate: string | null | undefined, now: Date): number {
  if (!estimatedCloseDate) return 0
  const due = Date.parse(estimatedCloseDate)
  if (Number.isNaN(due)) return 0
  const ms = now.getTime() - due
  return ms > 0 ? Math.floor(ms / (24 * 60 * 60 * 1000)) : 0
}


type Svc = ReturnType<typeof createServiceClient>

export interface ClosingOverdueReapResult {
  scanned: number
  escalated: number
}

export async function reapOverdueClosings(
  brokerageId: string,
  client?: Svc,
  opts?: { now?: Date; limit?: number },
): Promise<ClosingOverdueReapResult> {
  const svc = client ?? createServiceClient()
  const now = opts?.now ?? new Date()
  const result: ClosingOverdueReapResult = { scanned: 0, escalated: 0 }

  const cutoffIso = new Date(now.getTime() - CLOSING_OVERDUE_GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString()

  // Non-terminal deals whose estimated close date is already past the grace cutoff.
  const { data: rows } = await svc
    .from("transactions")
    .select("id, status, estimated_close_date, contact_id, listing_id")
    .eq("brokerage_id", brokerageId)
    .not("estimated_close_date", "is", null)
    .lt("estimated_close_date", cutoffIso)
    .not("status", "in", `(${Array.from(TERMINAL_TXN_STATUSES).join(",")})`)
    .limit(opts?.limit ?? 200)

  for (const row of (rows ?? []) as Array<{
    id: string; status: string | null; estimated_close_date: string | null
    contact_id: string | null; listing_id: string | null
  }>) {
    result.scanned++
    if (classifyOverdueClosing({ status: row.status, estimatedCloseDate: row.estimated_close_date, now }) !== "escalate") {
      continue
    }

    // Idempotent: one open overdue alert per transaction.
    const { data: prior } = await svc
      .from("notifications")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("type", "deal_closing_overdue")
      .eq("entity_id", row.id)
      .eq("is_read", false)
      .limit(1)
    if (prior && prior.length > 0) continue

    const { resolveResponsibleAgentUserId } = await import("@/lib/intelligence/mobile-approval-queue")
    const agentUserId = await resolveResponsibleAgentUserId(svc, {
      recipient_contact_id: row.contact_id,
      entity_type: "transaction",
      entity_id: row.id,
    })
    if (!agentUserId) continue

    const overdueDays = daysOverdue(row.estimated_close_date, now)
    await sentinelWrite(svc, svc.from("notifications").insert({
      user_id: agentUserId,
      brokerage_id: brokerageId,
      type: "deal_closing_overdue",
      title: "⚠️ A deal blew past its close date",
      body: `This transaction was due to close ${overdueDays} day${overdueDays === 1 ? "" : "s"} ago and is still open. Confirm where it stands — push it to closing, or mark it lost so the Deal Coordinator stops tracking it.`,
      entity_type: "transaction",
      entity_id: row.id,
      priority: "high",
      is_read: false,
    }), { table: "notifications", flow: "closing_overdue_reaper_notify", brokerageId: brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
    result.escalated++
  }

  return result
}
