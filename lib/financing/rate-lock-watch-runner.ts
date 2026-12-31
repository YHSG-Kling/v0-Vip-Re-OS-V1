// lib/financing/rate-lock-watch-runner.ts
//
// Live side of the RATE-LOCK EXPIRATION WATCH. Scans active deals whose lender row carries a
// rate-lock expiration, computes the lock-vs-closing risk, and on an at_risk/expired verdict
// fires ONE gated Deal-Coordinator alert + an inter-manager bus signal (deal_coordinator →
// campaign_orchestrator) so the agent extends the lock BEFORE it lapses. Idempotent per
// (lender row, lock-expiration, status) within a window — never re-pings a standing state.
// Read-only on the deal; never throws into the caller. HONEST: a lender with no lock date is
// skipped (the pure engine returns not_applicable).

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { generatePersonaCopy, type CopyGenerator } from "@/lib/kernel/ai-copy"

// TOMBSTONE: lib/financing/rate-lock-watch.ts merged here (its one importer); this file is the survivor.
// lib/financing/rate-lock-watch.ts
//
// RATE-LOCK EXPIRATION WATCH — the pure engine.
//
// THE GAP (verified white space): a buyer's mortgage rate is locked for a finite window
// (commonly 30/45/60 days). If the closing date slips toward — or past — the lock's
// expiration, the buyer must pay to EXTEND the lock or re-lock at a (usually worse) rate.
// The stack tracked the financing DATE chain (financing-pit-stop works the rate/lender side,
// the watchtower the closing date) but NOTHING watched the rate lock vs the closing date, so
// a quietly slipping closing could blow past the lock and cost the buyer real money with no
// warning. Competitors don't surface this; it's the kind of catch that makes an agent look
// like a hero.
//
// This module is PURE (no I/O): given the lock expiration, the scheduled closing date, and
// today, it computes the buffer (calendar days between the closing and the lock expiry) and
// a verdict. HONEST: no lock expiration on file → not_applicable (never a fabricated
// countdown — most deals won't have a lock date captured, and that's fine, they're skipped).

interface RateLockInput {
  /** ISO date — injectable so the simulator is deterministic */
  today: string
  rateLockExpirationDate?: string | null
  scheduledCloseDate?: string | null
}

type RateLockStatus = "ok" | "tight" | "at_risk" | "expired" | "not_applicable"

interface RateLockVerdict {
  status: RateLockStatus
  /** calendar days the lock expiry sits AFTER the closing (positive = cushion, negative =
   *  the closing is past the lock) — null when N/A */
  bufferDays: number | null
  /** calendar days from today until the lock expires (negative = already expired) — null when N/A */
  daysToExpiry: number | null
  /** at_risk or expired → escalate */
  flagged: boolean
  message: string
}

// Tunables. A closing within this cushion of the lock expiry is "tight"; a closing AT/after
// the expiry is "at_risk"; a lock already past today (and not yet closed) is "expired".
export const TIGHT_BUFFER_DAYS = 7
export const AT_RISK_BUFFER_DAYS = 2

function parse(d: string): Date {
  const [y, m, day] = d.split("-").map(Number)
  return new Date(Date.UTC(y, (m ?? 1) - 1, day ?? 1))
}
function calendarDaysBetween(fromIso: string, toIso: string): number {
  return Math.round((parse(toIso).getTime() - parse(fromIso).getTime()) / 86_400_000)
}

/** Compute the rate-lock risk. Pure. */
export function computeRateLockRisk(input: RateLockInput): RateLockVerdict {
  if (!input.rateLockExpirationDate) {
    return { status: "not_applicable", bufferDays: null, daysToExpiry: null, flagged: false, message: "No rate-lock expiration on file — nothing to watch yet." }
  }
  const daysToExpiry = calendarDaysBetween(input.today, input.rateLockExpirationDate)

  if (!input.scheduledCloseDate) {
    // We know the lock but not the close date. Only an IMMINENT/past lock is worth a flag.
    if (daysToExpiry < 0) {
      return { status: "expired", bufferDays: null, daysToExpiry, flagged: true, message: `The rate lock expired ${Math.abs(daysToExpiry)} day(s) ago and no closing date is set — confirm the lock status with the lender before proceeding.` }
    }
    if (daysToExpiry <= TIGHT_BUFFER_DAYS) {
      return { status: "at_risk", bufferDays: null, daysToExpiry, flagged: true, message: `The rate lock expires in ${daysToExpiry} day(s) and there's no scheduled closing date yet — lock an extension or confirm timing with the lender.` }
    }
    return { status: "ok", bufferDays: null, daysToExpiry, flagged: false, message: `Rate lock expires in ${daysToExpiry} day(s); no closing date set yet.` }
  }

  // bufferDays = how many days the lock expiry sits AFTER the closing (cushion).
  const bufferDays = calendarDaysBetween(input.scheduledCloseDate, input.rateLockExpirationDate)

  // The lock has already lapsed (and the deal hasn't closed) — the worst case.
  if (daysToExpiry < 0) {
    return { status: "expired", bufferDays, daysToExpiry, flagged: true, message: `The rate lock expired ${Math.abs(daysToExpiry)} day(s) ago but the deal closes ${input.scheduledCloseDate} — the buyer is exposed to a re-lock at today's rate. Extend or re-lock now.` }
  }
  // Closing is AT or AFTER the lock expiry → the lock won't survive to closing.
  if (bufferDays < 0) {
    return { status: "at_risk", bufferDays, daysToExpiry, flagged: true, message: `The closing (${input.scheduledCloseDate}) is ${Math.abs(bufferDays)} day(s) AFTER the rate lock expires (${input.rateLockExpirationDate}) — request a lock extension now so the buyer keeps their rate.` }
  }
  // Closing lands inside the danger cushion before expiry.
  if (bufferDays <= AT_RISK_BUFFER_DAYS) {
    return { status: "at_risk", bufferDays, daysToExpiry, flagged: true, message: `The rate lock (${input.rateLockExpirationDate}) expires only ${bufferDays} day(s) after the ${input.scheduledCloseDate} closing — any slip blows the lock. Line up an extension as a safety net.` }
  }
  if (bufferDays <= TIGHT_BUFFER_DAYS) {
    return { status: "tight", bufferDays, daysToExpiry, flagged: false, message: `Rate lock cushion is tight — only ${bufferDays} day(s) between the ${input.scheduledCloseDate} closing and the ${input.rateLockExpirationDate} lock expiry. Keep the closing on schedule.` }
  }
  return { status: "ok", bufferDays, daysToExpiry, flagged: false, message: `Rate lock has a healthy ${bufferDays}-day cushion beyond the scheduled closing.` }
}


type Svc = ReturnType<typeof createServiceClient>

export interface RateLockRunInput {
  brokerageId: string
  today?: string
  copyGenerator?: CopyGenerator
  escalate?: boolean
}

export interface RateLockRunResult { scanned: number; flagged: number; escalated: number }

const RECENT_ALERT_HOURS = 72

export async function runRateLockWatch(input: RateLockRunInput, client?: Svc): Promise<RateLockRunResult> {
  const svc = client ?? createServiceClient()
  const today = input.today ?? new Date().toISOString().slice(0, 10)
  const out: RateLockRunResult = { scanned: 0, flagged: 0, escalated: 0 }

  // Active deals with a lender rate-lock on file. Pull the deal's close target alongside.
  const { data: lenders } = await svc
    .from("transaction_lenders")
    .select("id, transaction_id, lender_name, rate_lock_expiration_date, transactions(brokerage_id, agent_id, status, estimated_close_date, close_date, property_address)")
    .not("rate_lock_expiration_date", "is", null)
    .limit(500)

  for (const row of (lenders ?? []) as any[]) {
    const txn = row.transactions
    if (!txn || txn.brokerage_id !== input.brokerageId) continue
    if (txn.status && ["closed", "cancelled", "lost", "dead"].includes(txn.status)) continue
    out.scanned++

    const scheduledCloseDate: string | null = txn.estimated_close_date ?? txn.close_date ?? null
    const verdict = computeRateLockRisk({
      today,
      rateLockExpirationDate: row.rate_lock_expiration_date,
      scheduledCloseDate,
    })
    if (!verdict.flagged || input.escalate === false) continue
    out.flagged++

    // IDEMPOTENCY: one alert per (transaction, lock-expiration, status) within the window.
    const dedupeKey = `RATE_LOCK:${row.rate_lock_expiration_date}:${verdict.status}`
    const sinceIso = new Date(Date.now() - RECENT_ALERT_HOURS * 3_600_000).toISOString()
    const { data: prior } = await svc
      .from("notifications")
      .select("id")
      .eq("entity_id", row.transaction_id)
      .eq("type", "rate_lock_watch")
      .ilike("body", `%${dedupeKey}%`)
      .gte("created_at", sinceIso)
      .limit(1)
      .maybeSingle()
    if (prior) continue

    const escalated = await escalate(svc, {
      brokerageId: input.brokerageId,
      transactionId: row.transaction_id,
      agentUserId: txn.agent_id ?? null,
      propertyAddress: txn.property_address ?? "this deal",
      verdict,
      dedupeKey,
      copyGenerator: input.copyGenerator,
    })
    if (escalated) out.escalated++
  }

  return out
}

async function escalate(
  svc: Svc,
  args: {
    brokerageId: string; transactionId: string; agentUserId: string | null; propertyAddress: string
    verdict: RateLockVerdict; dedupeKey: string; copyGenerator?: CopyGenerator
  },
): Promise<boolean> {
  const { verdict } = args
  const draft = await generatePersonaCopy(
    {
      goal: "a short internal alert to the deal coordinator that a buyer's mortgage rate lock is about to expire (or has) relative to the closing date, so they extend the lock before the buyer loses their rate",
      facts: [verdict.message],
      channel: "portal",
      persona: { audience: "agent", situation: "mortgage rate lock expiring vs closing date" },
      words: 50,
    },
    { body: verdict.message },
    { generator: args.copyGenerator },
  )

  let escalated = false
  try {
    if (args.agentUserId) {
      await sentinelWrite(svc, svc.from("notifications").insert({
        user_id: args.agentUserId, brokerage_id: args.brokerageId, type: "rate_lock_watch",
        title: verdict.status === "expired" ? "⛔ Rate lock expired — buyer's rate at risk" : "⏳ Rate lock expiring vs closing date",
        // Carry the dedupe key in the body so the idempotency probe can find it.
        body: `${draft.body}\n\n[${args.dedupeKey}]`,
        entity_type: "transaction", entity_id: args.transactionId,
        priority: verdict.status === "expired" ? "critical" : "high",
      }), { table: "notifications", flow: "rate_lock_watch_runner_notify", brokerageId: args.brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
    }
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const sig = await publishManagerSignal({
      brokerageId: args.brokerageId, fromManager: "deal_coordinator", toManager: "finance_manager",
      signalType: "rate_lock_watch", message: draft.body,
      entityType: "transaction", entityId: args.transactionId,
      payload: { status: verdict.status, bufferDays: verdict.bufferDays, daysToExpiry: verdict.daysToExpiry },
    }, svc)
    escalated = sig.ok || !!args.agentUserId
  } catch { /* best-effort */ }
  return escalated
}
