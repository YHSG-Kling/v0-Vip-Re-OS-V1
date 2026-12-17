/**
 * lib/agents/buyer-welcome-producer.ts
 *
 * BUYER MILESTONE PRODUCERS (Shopping Agent): two buyer-side AUTO-handoffs that run one engine.
 *
 *  - WELCOME (wave 58), at the "go-live" moment. When the buyer-broker agreement is signed, the buyer is officially
 *    represented. Called at the authoritative source (esign finalize), because a signed BBA flows through the
 *    orchestrator path, not the kernel reactor.
 *  - TOUR FOLLOW-UP (wave 55). When a buyer reaches the `tour_completed` journey stage (KernelEvent.TOUR_COMPLETED,
 *    reacted to in lib/kernel/event-reactor.ts), nothing reacted before: the shopping-agent spawn keys on
 *    BUYER_STATE_CHANGED, a different event, so this milestone produced no proactive touch. It mirrors the deal-closed
 *    testimonial producer.
 *
 * Each producer auto-proposes a warm, AI-generated, brand-voiced message into the client_message deliverable gate.
 * Shopping Agent owns it. The human reviews and edits before anything sends, and consent is enforced per channel.
 * The copy comes from generateClientMessage (THEM-FIRST, compliance-gated). It is NOT a canned script: the
 * deterministic copy below is the fallback used only if the gateway is down. Each producer is idempotent per buyer.
 *
 * MERGED (orphan doctrine §1.1, CLAUDE.md §6, architectural law 2 "one canonical path"; wave 159, lane 159P).
 * lib/agents/tour-followup-producer.ts was this file's engine written a second time, line for line. The only
 * differences were the copy, the entity_type, the generation purpose, the calls to action and the rationale, so those
 * are now the two BUYER_MILESTONES specs and the engine runs once. Merged over from the tour producer:
 *   - the exact copy (buildTourFollowUpMessage);
 *   - its entity_type `tour_followup` and its idempotency query;
 *   - its purpose, CTAs and rationale;
 *   - the tenant check, the agents.user_id → users name resolution, the "Your Agent" default, and the `portal` channel.
 * Every caller now imports from here:
 *   - lib/kernel/event-reactor.ts
 *   - lib/compliance/manager-eval-harness.ts
 *   - scripts/tour-followup-simulator.ts
 * Parity: scripts/wave159-p-guard.ts §2 drives BOTH producers through this file on the in-memory database and reads
 * back each proposal's entity_type, copy, CTAs and idempotency.
 */
import { createServiceClient } from "@/lib/supabase/service"
import { sanitizeProperNoun } from "@/lib/compliance/client-text-guard"

export interface BuyerWelcomeResult { proposed: number }
export interface TourFollowUpResult { proposed: number }

/** Resilience fallback only — the primary copy is AI-generated + brand-voiced. */
export function buildBuyerWelcomeFallback(agentName: string): { subject: string; body: string } {
  const safeName = sanitizeProperNoun(agentName, 60) ?? "Your Agent"
  return {
    subject: "Welcome — let's find your home",
    body: `It's official — I'm honored to represent you on your home search. Here's how we'll get moving: we'll lock in your search criteria, line up your financing so you're ready to act, and start touring homes that fit. I'll keep you a step ahead the whole way. Reply any time with questions — I'm here for you. — ${safeName}`,
  }
}

/** Pure: the buyer-safe "you've toured — here's what's next" copy. Fair-Housing clean. */
export function buildTourFollowUpMessage(agentName: string): { subject: string; body: string } {
  const safeName = sanitizeProperNoun(agentName, 60) ?? "Your Agent"
  return {
    subject: "Now that you've toured — your next steps",
    body: `Great seeing the homes with you! When you're ready, here's what we can do next: revisit a favorite, line up a few more tours, or pull comparable sales and talk strategy on an offer. Just reply with what feels right and I'll set it up. — ${safeName}`,
  }
}

/** What differs between the two milestones — everything else is the one engine below. */
interface BuyerMilestoneSpec {
  /** agent_client_messages.entity_type — also the idempotency key (one per buyer). */
  entityType: "buyer_welcome" | "tour_followup"
  purpose: string
  ctas: readonly string[]
  fallback: (agentName: string) => { subject: string; body: string }
  rationale: string
}

const BUYER_MILESTONES = {
  welcome: {
    entityType: "buyer_welcome",
    purpose: "Warmly welcome the buyer now that they've signed the buyer representation agreement, and orient them to the first next steps of working together.",
    ctas: ["Confirm your search criteria", "Get your financing/pre-approval lined up", "Start touring homes that fit"],
    fallback: buildBuyerWelcomeFallback,
    rationale: "Buyer-broker agreement signed — welcome the buyer and orient them to next steps.",
  },
  tourFollowUp: {
    entityType: "tour_followup",
    purpose: "Follow up warmly after the buyer finished touring homes, and offer concrete next steps to keep their search moving.",
    ctas: ["Revisit a favorite home", "Line up a few more tours", "Pull comparable sales and talk offer strategy"],
    fallback: buildTourFollowUpMessage,
    rationale: "Buyer finished touring — propose concrete next steps while interest is fresh.",
  },
} as const satisfies Record<string, BuyerMilestoneSpec>

/** The one engine: tenant check → agent identity → idempotency → AI copy (fallback) → proposal into the gate. */
async function proposeBuyerMilestone(
  spec: BuyerMilestoneSpec, brokerageId: string, contactId: string, client?: ReturnType<typeof createServiceClient>,
): Promise<{ proposed: number }> {
  const supabase = client ?? createServiceClient()
  if (!brokerageId || !contactId) return { proposed: 0 }

  // Confirm the contact belongs to this brokerage + resolve the agent identity + recipient name.
  const { data: c } = await supabase
    .from("contacts").select("id, brokerage_id, agent_id, first_name").eq("id", contactId).maybeSingle()
  const contact = c as { id: string; brokerage_id: string | null; agent_id: string | null; first_name: string | null } | null
  if (!contact || contact.brokerage_id !== brokerageId) return { proposed: 0 }

  let agentName = "Your Agent"
  let agentUserId: string | null = null
  if (contact.agent_id) {
    const { data: a } = await supabase.from("agents").select("user_id").eq("id", contact.agent_id).maybeSingle()
    agentUserId = (a as { user_id: string | null } | null)?.user_id ?? null
    if (agentUserId) {
      const { data: u } = await supabase.from("users").select("first_name, last_name").eq("id", agentUserId).maybeSingle()
      const full = [(u as any)?.first_name, (u as any)?.last_name].filter(Boolean).join(" ").trim()
      if (full) agentName = full
    }
  }

  // Idempotent — one proposal of this milestone per buyer.
  const { data: existing } = await supabase.from("agent_client_messages")
    .select("id").eq("brokerage_id", brokerageId).eq("entity_type", spec.entityType)
    .eq("entity_id", contactId).eq("recipient_contact_id", contactId)
    .in("status", ["proposed", "approved", "sent"]).maybeSingle()
  if (existing) return { proposed: 0 }

  // AI-generated, brand-voiced copy (THEM-FIRST, compliance-gated); deterministic fallback only if the gateway is down.
  const { generateClientMessage } = await import("@/lib/agents/generate-client-message")
  const msg = await generateClientMessage({
    brokerageId, agentUserId, audience: "buyer",
    purpose: spec.purpose,
    recipientFirstName: contact.first_name,
    ctas: [...spec.ctas],
    fallback: spec.fallback(agentName),
  })
  const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
  const r = await proposeClientMessage({
    brokerageId, agentKind: "shopping_agent", entityType: spec.entityType, entityId: contactId,
    recipientContactId: contactId, audience: "buyer", subject: msg.subject, body: msg.body,
    rationale: spec.rationale, channel: "portal",
  }, supabase)
  return { proposed: r.ok ? 1 : 0 }
}

/**
 * Propose an AI-generated buyer welcome into the client_message gate. Idempotent per buyer.
 */
export async function produceBuyerWelcome(
  brokerageId: string, contactId: string, client?: ReturnType<typeof createServiceClient>,
): Promise<BuyerWelcomeResult> {
  return proposeBuyerMilestone(BUYER_MILESTONES.welcome, brokerageId, contactId, client)
}

/**
 * Propose a tour-completion follow-up to the buyer into the client_message gate.
 * Idempotent per (contact) — `tour_completed` is a once-per-journey stage milestone.
 */
export async function produceTourFollowUp(
  brokerageId: string, contactId: string, client?: ReturnType<typeof createServiceClient>,
): Promise<TourFollowUpResult> {
  return proposeBuyerMilestone(BUYER_MILESTONES.tourFollowUp, brokerageId, contactId, client)
}
