// lib/lead-pipeline/offer-rejection-recovery-runner.ts
//
// Live side of OFFER-REJECTION RECOVERY (Shopping Agent). Finds OUR buyers whose offer was
// recently rejected and, within the recovery window, proposes ONE gated buyer regroup message
// (persona-aware, human-approved before it sends) + routes the acute cases to the AI ISA for a
// same-day "still searching?" call via the bus. Idempotent per (offer, contact). Read-mostly;
// the only writes are the gated proposal + bus signal. Never throws into the caller.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { generatePersonaCopy, type CopyGenerator } from "@/lib/kernel/ai-copy"

// TOMBSTONE: lib/lead-pipeline/offer-rejection-recovery.ts merged here (its one importer); this file is the survivor.
// lib/lead-pipeline/offer-rejection-recovery.ts
//
// OFFER-REJECTION RECOVERY — the pure engine.
//
// THE GAP (verified white space, from the follow-up audit): when a buyer's offer is REJECTED,
// the OFFER_REJECTED event fires and the loss is logged — but NOTHING re-engages the buyer.
// No regroup message, no agent next-step brief, no AI-ISA "are you still searching?" call.
// The 24-72h window after a rejection is the single highest abandonment risk in the buyer
// journey: a buyer who just lost a home they wanted is emotionally raw and prone to shopping
// other agents. The deconfliction engine, drips, and stale-contact monitor all exist, but
// none trigger on this acute moment — the stale-contact net only catches them at 14 days,
// long after the momentum is gone. Competitors don't catch this; an AI team that reaches out
// within hours of a tough rejection is exactly the "team that has your back" differentiator.
//
// PURE (no I/O): given when the offer was rejected and the response context, decide whether
// (and how urgently) to recover, and compose the deterministic fallback copy. HONEST: a
// COUNTERED offer is a live negotiation, NOT a rejection — never recover those; and past the
// recovery window the play expires rather than firing a stale, tone-deaf message.

type RecoveryUrgency = "acute" | "followup" | "expired" | "not_eligible"

interface RejectionRecoveryInput {
  /** ISO timestamp the offer was rejected (seller_response_received_at ?? responded_at) */
  rejectedAt: string | null
  /** ISO "now" — injectable for deterministic tests */
  now: string
  /** seller_response_type when known — 'countered' means the deal is still alive */
  sellerResponseType?: string | null
  hadCounter?: boolean
  buyerName?: string | null
  propertyAddress?: string | null
}

interface RecoveryPlan {
  eligible: boolean
  urgency: RecoveryUrgency
  hoursSince: number | null
  /** route to the AI ISA for a same-day call (acute window only) */
  recommendCall: boolean
  /** internal next-step brief for the agent */
  agentBrief: string
  /** the gated buyer-facing regroup message (deterministic fallback) */
  buyerRegroup: string
  reason: string
}

// The acute, high-value window (hours) and the soft tail (hours) before the play expires.
export const ACUTE_WINDOW_HOURS = 72
export const FOLLOWUP_WINDOW_HOURS = 14 * 24

function buyerLabel(p: RejectionRecoveryInput): string {
  return p.buyerName ?? "your buyer"
}
function homeLabel(p: RejectionRecoveryInput): string {
  return p.propertyAddress ? `on ${p.propertyAddress}` : "on that home"
}

/** Decide the recovery play for one rejected offer. Pure. */
export function planRejectionRecovery(input: RejectionRecoveryInput): RecoveryPlan {
  const base = { hoursSince: null as number | null, recommendCall: false }

  // A countered offer is a LIVE negotiation — recovery would be wrong and confusing.
  const countered = input.hadCounter === true ||
    (input.sellerResponseType != null && /counter/i.test(input.sellerResponseType))
  if (countered) {
    return { ...base, eligible: false, urgency: "not_eligible", agentBrief: "", buyerRegroup: "", reason: "Offer was countered — this is a live negotiation, not a rejection." }
  }
  if (!input.rejectedAt) {
    return { ...base, eligible: false, urgency: "not_eligible", agentBrief: "", buyerRegroup: "", reason: "No rejection timestamp on file." }
  }

  const hoursSince = (new Date(input.now).getTime() - new Date(input.rejectedAt).getTime()) / 3_600_000
  if (hoursSince < 0) {
    return { ...base, hoursSince, eligible: false, urgency: "not_eligible", agentBrief: "", buyerRegroup: "", reason: "Rejection timestamp is in the future." }
  }
  if (hoursSince > FOLLOWUP_WINDOW_HOURS) {
    return { ...base, hoursSince, eligible: false, urgency: "expired", agentBrief: "", buyerRegroup: "", reason: "Past the recovery window — a regroup message now would feel tone-deaf." }
  }

  const acute = hoursSince <= ACUTE_WINDOW_HOURS
  const urgency: RecoveryUrgency = acute ? "acute" : "followup"
  const recommendCall = acute

  const agentBrief = acute
    ? `${buyerLabel(input)}'s offer ${homeLabel(input)} was just rejected. This is the make-or-break window — reach out within the day so they don't go shop other agents. Recommend a quick call to regroup on strategy (what to do differently next time) and re-point them at fresh inventory.`
    : `${buyerLabel(input)}'s offer ${homeLabel(input)} was rejected a few days ago. Re-engage before they cool off — a warm "still in your corner, here's what's new on the market" note keeps them with you.`

  const buyerRegroup = acute
    ? `I know that stings — losing out ${homeLabel(input)} after putting in an offer is never easy. The good news: it means you're ready to move, and the right one is still out there. Let's hop on a quick call to tweak our strategy so the next offer lands, and I'll send over a few fresh options that fit what you're looking for.`
    : `Thinking of you after the offer ${homeLabel(input)} didn't work out. The market keeps moving and new homes are coming up that fit your criteria — whenever you're ready, I've got your back and a refreshed shortlist to walk through.`

  return { eligible: true, urgency, hoursSince, recommendCall, agentBrief, buyerRegroup, reason: acute ? "Acute recovery window (≤72h) — reach out today." : "Follow-up window — warm re-engagement." }
}


type Svc = ReturnType<typeof createServiceClient>

export interface RejectionRecoveryRunInput {
  brokerageId: string
  now?: string
  copyGenerator?: CopyGenerator
  escalate?: boolean
}

export interface RejectionRecoveryRunResult {
  scanned: number
  recovered: number
  callsRouted: number
}

const REJECTED_STATUSES = ["rejected", "declined", "lost"]

export async function runOfferRejectionRecovery(input: RejectionRecoveryRunInput, client?: Svc): Promise<RejectionRecoveryRunResult> {
  const svc = client ?? createServiceClient()
  const now = input.now ?? new Date().toISOString()
  const out: RejectionRecoveryRunResult = { scanned: 0, recovered: 0, callsRouted: 0 }

  const windowStart = new Date(new Date(now).getTime() - FOLLOWUP_WINDOW_HOURS * 3_600_000).toISOString()

  // OUR buyers' recently-rejected offers (must have a buyer contact + agent to recover).
  const { data: offers } = await svc
    .from("offers")
    .select("id, contact_id, agent_id, listing_id, property_address, status, seller_response_type, has_counter, seller_response_received_at, responded_at, updated_at")
    .eq("brokerage_id", input.brokerageId)
    .in("status", REJECTED_STATUSES)
    .not("contact_id", "is", null)
    .gte("updated_at", windowStart)
    .limit(300)

  for (const o of (offers ?? []) as any[]) {
    out.scanned++
    const rejectedAt = o.seller_response_received_at ?? o.responded_at ?? o.updated_at ?? null

    // Resolve buyer name (best-effort).
    let buyerName: string | null = null
    if (o.contact_id) {
      const { data: c } = await svc.from("contacts").select("first_name, last_name").eq("id", o.contact_id).maybeSingle()
      if (c) buyerName = `${(c as any).first_name ?? ""} ${(c as any).last_name ?? ""}`.trim() || null
    }

    const plan = planRejectionRecovery({
      rejectedAt, now,
      sellerResponseType: o.seller_response_type ?? null,
      hadCounter: o.has_counter === true,
      buyerName,
      propertyAddress: o.property_address ?? null,
    })
    if (!plan.eligible || input.escalate === false) continue

    const recovered = await recover(svc, {
      brokerageId: input.brokerageId,
      offerId: o.id,
      contactId: o.contact_id,
      listingId: o.listing_id ?? null,
      agentUserId: o.agent_id ?? null,
      plan,
      copyGenerator: input.copyGenerator,
    })
    if (recovered.proposed) out.recovered++
    if (recovered.callRouted) out.callsRouted++
  }

  return out
}

async function recover(
  svc: Svc,
  args: {
    brokerageId: string; offerId: string; contactId: string; listingId: string | null
    agentUserId: string | null; plan: RecoveryPlan; copyGenerator?: CopyGenerator
  },
): Promise<{ proposed: boolean; callRouted: boolean }> {
  const { plan } = args
  // IDEMPOTENCY: one recovery per offer (keyed in the proposal rationale).
  const dedupeKey = `OFFER REJECTION RECOVERY — offer:${args.offerId}`
  const { data: prior } = await svc
    .from("agent_client_messages")
    .select("id")
    .eq("brokerage_id", args.brokerageId)
    .eq("entity_id", args.offerId)
    .ilike("rationale", `${dedupeKey}%`)
    .limit(1)
    .maybeSingle()
  if (prior) return { proposed: false, callRouted: false }

  // PERSONA-AWARE buyer regroup (deterministic fallback = plan.buyerRegroup).
  const { loadContactPersona } = await import("@/lib/kernel/ai-copy")
  const persona = await loadContactPersona(svc, args.contactId).catch(() => ({ audience: "buyer" as const }))
  const draft = await generatePersonaCopy(
    {
      goal: "a warm, brief, no-pressure message to a buyer whose offer was just rejected — acknowledge the disappointment, reassure them you're in their corner, and offer to regroup on strategy + fresh listings",
      facts: [plan.buyerRegroup],
      channel: "portal",
      persona: { ...persona, audience: "buyer", situation: "buyer's offer was rejected" },
      words: 90,
    },
    { body: plan.buyerRegroup },
    { generator: args.copyGenerator },
  )

  const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
  const proposed = await proposeClientMessage(
    {
      brokerageId: args.brokerageId,
      agentKind: "shopping_agent",
      entityType: "offer",
      entityId: args.offerId,
      recipientContactId: args.contactId,
      audience: "buyer",
      subject: "Let's regroup — the right home is still out there",
      body: draft.body,
      rationale: `${dedupeKey} — ${plan.urgency} window (${plan.hoursSince?.toFixed(0)}h since rejection). ${plan.agentBrief}`,
      channel: "portal",
      outreachReason: "recovery",
    },
    svc,
  )

  // ACUTE cases → route the AI ISA for a same-day regroup call (re-engage entry point).
  let callRouted = false
  if (plan.recommendCall) {
    try {
      const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
      const sig = await publishManagerSignal({
        brokerageId: args.brokerageId, fromManager: "shopping_agent", toManager: "ai_isa",
        signalType: "offer_rejection_recovery",
        message: `${plan.agentBrief} Recommend a same-day regroup call.`,
        entityType: "contact", entityId: args.contactId,
        payload: { offerId: args.offerId, urgency: plan.urgency, hoursSince: plan.hoursSince },
      }, svc)
      callRouted = sig.ok
    } catch { /* best-effort */ }
  }

  return { proposed: proposed.ok, callRouted }
}
