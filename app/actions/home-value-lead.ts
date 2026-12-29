"use server"

/**
 * Home Value lead capture — homeowner submits name + contact after seeing their estimate on the
 * public Home Value page. A "what's my home worth" request with consent is CLEAR seller intent, so it
 * must run through the MANAGED capture pipeline (lib/contact-pipeline/contact-capture.ts), not a flat
 * insert: dedup (never duplicate an existing contact) → enrichment queue → lead score → CONTACT_CAPTURED
 * kernel event → portal invite with magic link. Then hand the seller intent to the Listing Concierge.
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { HOME_VALUE_PUBLIC_CAP, decidePublicDoor, homeValuePageOptIn, publicCallerIp } from "@/lib/security/public-rate-limit"
import { captureConsentedContact, consentGrantsFromComponent, resolveConsentBrand } from "@/lib/contact-pipeline/contact-capture"

export interface HomeValueLeadInput {
  agentId: string
  brokerageId: string
  agentUserId: string
  fullName: string
  email: string
  phone?: string
  /** @deprecated pre-148 clients — the bare box. Superseded by `consent` (C15). */
  consentToContact?: boolean
  /** THE ONE CONSENT COMPONENT's submission (C15 — wave 148, lane 148B). The wording is re-rendered here, never the body's. */
  consent?: unknown
  property: {
    address: string
    city: string
    state: string
    zip?: string
    estimatedValue: number | null
  }
}

export async function captureHomeValueLead(input: HomeValueLeadInput): Promise<{
  success: boolean
  contactId?: string
  error?: string
}> {
  if (!input.consent && !input.consentToContact) {
    return { success: false, error: "Consent to contact is required" }
  }
  if (!input.email && !input.phone) {
    return { success: false, error: "Email or phone is required" }
  }

  const svc = createServiceClient()

  // PUBLIC lane (lane 92A, CLAUDE.md §4): an unauthenticated homeowner submits this from
  // /home-value/[agentSlug], so there is no session tenant to prefer — the three ids are
  // the page's own agents row (app/home-value/[agentSlug]/page.tsx reads id, user_id,
  // brokerage_id off ONE row). They are a CONSISTENCY KEY, not a grant: before any write
  // they must still name ONE agent of ONE brokerage, or a forged body could file a contact
  // into one tenant under another tenant's agent, or notify a user of a different tenant.
  // Wave 159 (lane SC3e): the public-door cap, before the read and every write. The tenant is the verified agents row's.
  // Integration (2026-12-24, PR review): matching ONE agents row was not enough — a page the agent PAUSED, a deactivated agent
  // or an archived tenant still took leads here while the estimate door beside it refused. The ids must name the page that is
  // out, by the same opt-in the estimate door runs (homeValuePageOptIn): a refused read there refuses here too (fail closed).
  const door = await decidePublicDoor({
    surface: "home-value-lead",
    callerKey: await publicCallerIp(),
    cap: HOME_VALUE_PUBLIC_CAP,
    optIn: async () => {
      // The opt-in re-reads the agents row by id and refuses unless it carries exactly these brokerage_id and user_id.
      const page = await homeValuePageOptIn(svc, { agentId: input.agentId, brokerageId: input.brokerageId, agentUserId: input.agentUserId })
      return page ? { brokerageId: page.brokerageId, basis: `${page.basis} · agents row (id, brokerage_id, user_id)` } : null
    },
  })
  if (!door.allowed) {
    return { success: false, error: door.reason === "rate_limited" ? "Too many requests from this connection. Please try again in a few minutes." : "This home value page is not taking requests right now — nothing was recorded" }
  }

  // Split name
  const nameParts = input.fullName.trim().split(/\s+/)
  const firstName = nameParts[0] ?? ""
  const lastName = nameParts.slice(1).join(" ") || null

  // ── Managed capture (dedup → enrich → score → portal invite → CONTACT_CAPTURED) ──
  // The property they asked about IS the homeowner's own address, so it doubles as the contact
  // address (feeds skip-trace enrichment). estimated_value + provenance ride enrichment_profile.
  let contactId: string
  try {
    // C8 (wave 147, lane 147A — owner ruling 1): the consented home-value request → the canonical CONTACT + its consent record +
    // the arbiter told. The tenant is the AGENT row's (verified above: this agent, this brokerage, this user) — re-read by the
    // contract against agents. The wording is the page's own label (app/home-value/[agentSlug]/home-value-client.tsx); it refers
    // to "the contact methods I provided", so the channels ARE the methods provided.
    const providedChannels = [...(input.phone ? (["voice", "sms"] as const) : []), ...(input.email ? (["email"] as const) : [])]
    // C15 (wave 148, lane 148B): the ONE consent component's boxes, worded with THE one brand rule (this agent — the page renders
    // the same name). A cached pre-148 page sends the bare box; it keeps its legacy (template) record, never upgraded.
    const hvBrand = await resolveConsentBrand(svc, { agentId: input.agentId, brokerageId: input.brokerageId })
    const hvC15 = consentGrantsFromComponent(input.consent, { door: "home_value", brandName: hvBrand, provided: { email: !!input.email, phone: !!input.phone, address: !!input.property.address } })
    if (hvC15.submission && !hvC15.submission.service_delivery) return { success: false, error: "Please tick the first consent box (the service follow-up) so we can send your home value." }
    const result = await captureConsentedContact({
      consents: hvC15.submission ? hvC15.grants : [{
        family: input.phone ? "phone" : "email",
        given: input.consentToContact === true,
        // The label's TEMPLATE (the page fills {agentName}; the agent is on the evidence) — one hash per wording version.
        text: "I agree to be contacted by {agentName} about real estate services via the contact methods I provided. I understand I can opt out at any time.",
        textVersion: "home_value_page:v1",
        purposes: ["home_valuation", "requested_information"],
        channels: providedChannels,
      }],
      creatorUserId: input.agentUserId,
      intake: {
        channel: "web_form", sourceUrl: "/home-value",
        evidence: { ...hvC15.evidence, ...(hvC15.wordingHash ? { wording_hash: hvC15.wordingHash } : {}), agent_id: input.agentId, property_address: input.property.address ?? null },
        formOwner: { table: "agents", id: input.agentId },
      },
      brokerageId: input.brokerageId,
      ownerAgentId: input.agentId,           // agents.id (contacts.agent_id contract)
      source: "home_value_form",
      first_name: firstName,
      last_name: lastName,
      email: input.email || null,
      phone: input.phone || null,
      address: input.property.address || null,
      city: input.property.city || null,
      state: input.property.state || null,
      zip_code: input.property.zip || null,
      contact_type: "seller",                // clear seller intent
      preferred_channel: input.phone ? "phone" : "email",
      enrichmentProfile: {
        home_value_request: {
          property_address: input.property.address,
          estimated_value: input.property.estimatedValue,
          captured_via: "home_value_public_page",
          requested_at: new Date().toISOString(),
        },
      },
    })
    if (!result.ok || !result.contactId) return { success: false, error: result.reason ?? "Failed to capture contact" }
    contactId = result.contactId
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to capture contact" }
  }

  // Log the home-value-specific activity (carries the AVM context the generic capture doesn't).
  // Read the result: this row is the only record that the valuation was what
  // brought the lead in, and the follow-up copy keys off it.
  const { error: avmActivityError } = await svc.from("activities").insert({
    contact_id: contactId,
    brokerage_id: input.brokerageId,
    agent_user_id: input.agentUserId,
    activity_type: "home_value_lead_captured",
    title: "Home value lead captured",
    description: `Homeowner requested an estimate for ${input.property.address}, ${input.property.city}${
      input.property.estimatedValue ? ` — AVM: $${input.property.estimatedValue.toLocaleString()}` : ""
    }`,
    metadata: { property: input.property },
  })

  if (avmActivityError) {
    console.error("[home-value-lead] AVM activity NOT recorded:", avmActivityError.message)
  }

  // Notify the agent — surfaces in their morning brief with the AVM context.
  await sentinelWrite(svc, svc.from("notifications").insert({
    user_id: input.agentUserId,
    brokerage_id: input.brokerageId,
    title: "🏠 New home value lead",
    body: `${input.fullName} requested a value for ${input.property.address}${
      input.property.estimatedValue ? ` — est. $${input.property.estimatedValue.toLocaleString()}` : ""
    }`,
    type: "new_lead",
    entity_type: "contact",
    entity_id: contactId,
    priority: "high",
    is_read: false,
  }), { table: "notifications", flow: "home_value_lead_notify", brokerageId: input.brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })

  // MANAGER-ORCHESTRATED — a "what's my home worth" request is the strongest inbound SELLER intent.
  // Hand it to the Listing Concierge over the bus so it responds like a human listing lead (a gated
  // precise-CMA follow-up), instead of leaving the lead to rot in the agent's inbox. Best-effort.
  try {
    const { publishInboundSellerIntent } = await import("@/lib/intelligence/inbound-seller-intent-runner")
    await publishInboundSellerIntent({
      brokerageId: input.brokerageId, contactId, source: "home_value_tool",
      property: { address: input.property.address, city: input.property.city, state: input.property.state, estimatedValue: input.property.estimatedValue },
    }, svc)
  } catch (err) {
    console.warn("[home-value-lead] seller-intent handoff failed:", err)
  }

  return { success: true, contactId }
}
