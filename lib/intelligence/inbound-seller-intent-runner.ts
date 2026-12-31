// lib/intelligence/inbound-seller-intent-runner.ts
//
// Live side of INBOUND SELLER-INTENT — when a home-value / valuation capture creates a contact, hand
// the seller intent to the Listing Concierge over the bus so it responds like a human listing lead
// (a gated CMA-offer follow-up), instead of leaving the lead in the agent's inbox. Idempotent per
// contact. Best-effort; never throws (never blocks the capture).

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

// TOMBSTONE: lib/intelligence/inbound-seller-intent.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/inbound-seller-intent.ts
//
// INBOUND SELLER-INTENT (pure) — a homeowner who asks "what's my home worth" (a home-value tool or a
// home-valuation lead magnet) is making the single strongest INBOUND seller-intent signal in real
// estate. Today those captures create a contact and notify the agent, then sit there. This decides
// when that inbound intent is strong enough to ENGAGE the Listing Concierge — so the team responds
// like a human listing lead would: a precise CMA + a gated "thinking of selling?" follow-up, instead
// of a lead rotting in an inbox. Distinct from the OUTBOUND scraped seller_intent_hot (raw leads);
// this is contact-backed and inbound. Pure (no I/O), unit-tested directly.

interface InboundSellerIntentInput {
  /** the capture source — e.g. "home_value_tool", "lead_magnet:home_valuation". */
  source: string
  /** did they give us a property address (the home they're asking about)? */
  hasPropertyAddress: boolean
  /** the AVM estimate shown, if any. */
  estimatedValue: number | null
  /** TCPA/marketing consent captured at the form. */
  consent: boolean
}

interface InboundSellerIntent {
  /** should the Listing Concierge be engaged? */
  engage: boolean
  /** home-value requests are hot seller intent; a soft magnet without property is warm. */
  intentStrength: "hot" | "warm"
  reason: string
}

const HOME_VALUE_SOURCE = /home.?value|valuation|what.?s.?my.?home/i

/** Classify an inbound capture's seller intent and whether to engage the Listing Concierge. Pure. */
export function classifyInboundSellerIntent(input: InboundSellerIntentInput): InboundSellerIntent {
  const isValuation = HOME_VALUE_SOURCE.test(input.source ?? "")

  // A home-value / valuation request WITH a property address is hot seller intent — engage.
  if (isValuation && input.hasPropertyAddress) {
    return { engage: true, intentStrength: "hot", reason: "asked for their home's value on a specific property — strong inbound seller intent" }
  }
  // A valuation source without a property address is still warm seller intent — engage lightly.
  if (isValuation) {
    return { engage: true, intentStrength: "warm", reason: "requested a home value (no specific address) — warm seller intent" }
  }
  // A non-valuation magnet (buyer guide, etc.) isn't seller intent — don't engage the listing side.
  return { engage: false, intentStrength: "warm", reason: "not a seller-intent capture — no Listing Concierge engagement" }
}


type Svc = ReturnType<typeof createServiceClient>

export interface InboundSellerIntentArgs {
  brokerageId: string
  contactId: string
  source: string
  property?: { address?: string | null; city?: string | null; state?: string | null; estimatedValue?: number | null } | null
}

export async function publishInboundSellerIntent(args: InboundSellerIntentArgs, client?: Svc): Promise<{ engaged: boolean }> {
  const svc = client ?? createServiceClient()
  const intent = classifyInboundSellerIntent({
    source: args.source,
    hasPropertyAddress: !!args.property?.address,
    estimatedValue: args.property?.estimatedValue ?? null,
    consent: true,
  })
  if (!intent.engage) return { engaged: false }

  // Idempotent — one engagement per contact.
  const { data: prior } = await svc.from("manager_signals")
    .select("id").eq("brokerage_id", args.brokerageId)
    .eq("signal_type", "home_value_seller_intent").eq("contact_id", args.contactId).limit(1).maybeSingle()
  if (prior) return { engaged: false }

  try {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const addr = [args.property?.address, args.property?.city, args.property?.state].filter(Boolean).join(", ")
    const r = await publishManagerSignal({
      brokerageId: args.brokerageId, fromManager: "ai_isa", toManager: "listing_concierge",
      signalType: "home_value_seller_intent",
      message: `Inbound seller intent (${intent.intentStrength}) — a homeowner requested a value${addr ? ` for ${addr}` : ""}. ${intent.reason}.`,
      entityType: "contact", entityId: args.contactId, contactId: args.contactId,
      payload: {
        intent_strength: intent.intentStrength,
        property_address: addr || null,
        estimated_value: args.property?.estimatedValue ?? null,
        source: args.source,
      },
    }, svc)
    return { engaged: !!(r as any).ok }
  } catch {
    return { engaged: false }
  }
}
