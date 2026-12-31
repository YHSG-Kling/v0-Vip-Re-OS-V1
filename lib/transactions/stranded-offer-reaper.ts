// lib/transactions/stranded-offer-reaper.ts
// ─────────────────────────────────────────────────────────────────────────────
// STRANDED-OFFER REAPER (server) — closes the offer→under-contract blind spot. An offer accepted in the
// agent workspace (kernel offer path) does NOT create a transaction when none exists yet, and
// createTransactionFromOffer is compliance-gated — so an accepted offer can sit with no transaction, no
// milestones, no Deal Coordinator pickup, and nothing watched for it. This sweeps accepted-but-stranded
// offers past the grace window and ESCALATES each to the responsible agent so the deal isn't silently
// lost (it does not force the transaction — the compliance gate is real). Idempotent (one alert per
// offer). Best-effort; never throws. Mirrors the manager-signals / video / workflow-run reapers.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

// TOMBSTONE: lib/transactions/stranded-offer-policy.ts merged here (its one importer); this file is the survivor.
// lib/transactions/stranded-offer-policy.ts
// ─────────────────────────────────────────────────────────────────────────────
// PURE policy for the STRANDED-OFFER reaper. The offer→under-contract boundary is the highest-stakes
// handoff in the system: an accepted offer MUST become a tracked transaction (Deal Coordinator + seeded
// milestones). The agent-facing offer workspace accepts via the kernel offer path, which only links a
// transaction when one already exists — and createTransactionFromOffer is COMPLIANCE-GATED (it refuses
// until the contract is executed + compliance passed). So an offer can be 'accepted' with no transaction
// (the agent accepted before the contract/compliance is finished) and then sit there silently — no deal,
// no milestones, no portal. Nothing watched for this.
//
// This is the un-bypassable safety net: after a grace period, an accepted-but-transaction-less offer is
// ESCALATED to the responsible agent (finish the executed contract + compliance so the deal opens). We
// do NOT auto-create the transaction — the compliance gate is real; a human must complete it. Pure +
// unit-tested; the runner does the I/O + escalation.

export const STRANDED_OFFER_GRACE_HOURS = 24

interface StrandedOfferInput {
  status: string
  transactionId: string | null
  /** when the offer was accepted (offers.responded_at); falls back to created_at. */
  respondedAt: string | null
  createdAt: string
  now: number
}

type StrandedOfferAction = "escalate" | "keep"

/** PURE. An accepted offer with NO transaction, past the grace window, is a stranded handoff → escalate.
 *  Everything else (not accepted, already has a transaction, or still inside the grace window) is kept. */
export function classifyStrandedOffer(i: StrandedOfferInput): StrandedOfferAction {
  if (i.status !== "accepted") return "keep"   // only accepted offers can strand
  if (i.transactionId) return "keep"           // it became a deal — exactly what we want
  const ref = i.respondedAt ?? i.createdAt
  const ageHours = (i.now - new Date(ref).getTime()) / 3_600_000
  return ageHours >= STRANDED_OFFER_GRACE_HOURS ? "escalate" : "keep"
}


type Svc = ReturnType<typeof createServiceClient>

export interface StrandedOfferReapResult { scanned: number; escalated: number }

export async function reapStrandedAcceptedOffers(
  brokerageId: string, client?: Svc, opts?: { limit?: number },
): Promise<StrandedOfferReapResult> {
  const svc = client ?? createServiceClient()
  const result: StrandedOfferReapResult = { scanned: 0, escalated: 0 }
  if (!brokerageId) return result

  const now = Date.now()
  const sinceIso = new Date(now - STRANDED_OFFER_GRACE_HOURS * 3_600_000).toISOString()

  const { data } = await svc
    .from("offers")
    .select("id, listing_id, contact_id, status, transaction_id, responded_at, created_at")
    .eq("brokerage_id", brokerageId)
    .eq("status", "accepted")
    .is("transaction_id", null)
    .lt("responded_at", sinceIso)
    .order("responded_at", { ascending: true })
    .limit(opts?.limit ?? 200)

  for (const row of (data ?? []) as Array<{
    id: string; listing_id: string | null; contact_id: string | null
    status: string; transaction_id: string | null; responded_at: string | null; created_at: string
  }>) {
    result.scanned += 1
    const action = classifyStrandedOffer({
      status: row.status, transactionId: row.transaction_id,
      respondedAt: row.responded_at, createdAt: row.created_at, now,
    })
    if (action !== "escalate") continue

    // Idempotent — one alert per stranded offer.
    //
    // Fails CLOSED, and `error` is destructured for the reason this whole wave
    // exists: supabase-js RESOLVES a refused query, so `{ data }` alone turns
    // "the suppression check was refused" into "no prior alert" and re-alerts.
    // That is the same outcome an UNSTAMPED prior alert produces, since
    // `.eq("brokerage_id", …)` can never match NULL — the writer below stamps,
    // and this reader can now tell the two apart.
    const { data: prior, error: priorError } = await svc
      .from("notifications").select("id")
      .eq("brokerage_id", brokerageId).eq("type", "accepted_offer_stranded").eq("entity_id", row.id)
      .limit(1).maybeSingle()
    if (priorError) {
      console.error(`[stranded-offer-reaper] suppression read refused for offer ${row.id}:`, priorError.message)
      continue
    }
    if (prior) continue

    try {
      const { resolveResponsibleAgentUserId } = await import("@/lib/intelligence/mobile-approval-queue")
      const agentUserId = await resolveResponsibleAgentUserId(svc, {
        recipient_contact_id: row.contact_id, entity_type: "listing", entity_id: row.listing_id,
      })
      if (!agentUserId) continue
      await sentinelWrite(svc, svc.from("notifications").insert({
        user_id: agentUserId, brokerage_id: brokerageId, type: "accepted_offer_stranded",
        title: "⚠️ An accepted offer isn't a tracked deal yet",
        body: "You accepted an offer but it hasn't become a transaction — finish the executed contract and compliance so the Deal Coordinator opens the deal and starts the milestone clock.",
        entity_type: "offer", entity_id: row.id, priority: "high", is_read: false,
      }), { table: "notifications", flow: "stranded_offer_reaper_notify", brokerageId: brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
      result.escalated += 1
    } catch (e) {
      console.error("[stranded-offer-reaper] escalation failed:", e)
    }
  }

  return result
}
