"use server"

/**
 * Outside-agent showing request — public submission path for buyer agents
 * at OTHER brokerages who want to request a showing on one of our listings.
 * They don't have portal access, so this lives on the listing's public page.
 *
 * Creates a showing_requests row with:
 *   - listing_id set (this is always an in-house listing)
 *   - contact_id NULL (the buyer is not in our system; outside agent
 *     represents them)
 *   - source = 'external_agent'
 *   - buyer_agent_* fields populated from the form
 *
 * Notifies the in-house listing agent + the seller in their portal exactly
 * the same way the in-portal request flow does.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

export interface OutsideAgentShowingInput {
  listingId: string
  // Outside buyer-agent identity
  buyerAgentName:    string
  buyerAgentEmail:   string
  buyerAgentPhone:   string
  buyerAgentLicense?: string
  buyerAgentBrokerage?: string
  // Showing request details
  preferredDate:     string  // YYYY-MM-DD
  preferredStartTime: string // HH:MM
  preferredEndTime?:  string  // HH:MM
  message?:          string
  // Optional buyer name (no email/phone — outside agent owns that contact)
  buyerName?:        string
}

export async function submitOutsideAgentShowingRequest(
  input: OutsideAgentShowingInput,
): Promise<{ success: boolean; error?: string; requestId?: string }> {
  // Basic validation — these come from a public form, must not trust shape.
  if (!input.listingId || !input.buyerAgentName || !input.buyerAgentEmail) {
    return { success: false, error: "Agent name and email are required" }
  }
  if (!input.preferredDate || !input.preferredStartTime) {
    return { success: false, error: "Preferred date and time are required" }
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.buyerAgentEmail)) {
    return { success: false, error: "Invalid email address" }
  }

  const supabase = createServiceClient()

  // Resolve the listing's brokerage so we can tag the request + notify the
  // right people. Don't trust client-provided brokerage info.
  // WAVE 155 (lane 155R18 — G10): as the DECISION's opt-in read, BEFORE the request row or any notification — the per-IP cap,
  // then the TENANT'S OWN OPT-IN: a listing in a PUBLICLY VISIBLE status (the one shared predicate the public listing page
  // serves, lib/listings/listing-status-sync.ts publiclyVisibleListingStatuses). A draft or withdrawn listing takes no request.
  const { decidePublicDoor, publicCallerIp } = await import("@/lib/security/public-rate-limit")
  const { publicShowingRefusal, publiclyVisibleListingStatuses } = await import("@/lib/listings/listing-status-sync")
  type ListingRow = { id: string; brokerage_id: string | null; agent_id: string | null; seller_contact_id: string | null; address: string | null; city: string | null; state: string | null; status?: string | null }
  const seen: { listing: ListingRow | null } = { listing: null }
  const door = await decidePublicDoor({
    surface: "outside-agent-showing", callerKey: await publicCallerIp(), cap: { limit: 10, windowMs: 10 * 60_000 },
    optIn: async () => {
      const { data, error } = await supabase
        .from("listings")
        .select("id, brokerage_id, agent_id, seller_contact_id, address, city, state, status")
        .eq("id", input.listingId)
        .in("status", publiclyVisibleListingStatuses())
        .maybeSingle()
      const row = data as ListingRow | null
      if (error || !row?.brokerage_id) return null
      seen.listing = row
      return { brokerageId: row.brokerage_id, basis: "listings.status publicly visible" }
    },
  })
  if (!door.allowed) {
    return { success: false, error: door.reason === "rate_limited" ? "Too many requests from this connection — try again shortly." : "Listing not found" }
  }
  const listing = { ...seen.listing!, brokerage_id: door.brokerageId as string }
  // THE SERVER MATCHES THE PAGE (wave 159 round QZ, lane YI — owner ruling 2026-12-26): the listing page shows no outside-agent
  // form for a home under contract or sold, so a request posted straight here is refused too, before any row or notification
  // (lib/listings/listing-status-sync.ts publicShowingRefusal — the same words as the buyer's showing door).
  // Owner, 2026-12-29: under contract answers from readShowingHold — the one exception is showings the agent opened for backups.
  const { readShowingHold } = await import("@/lib/transactions/contingency-deadlines")
  const notOpen = (listing.status === "pending" ? null : publicShowingRefusal(listing.status)) ?? await readShowingHold(supabase, input.listingId, listing.brokerage_id)
  if (notOpen) return { success: false, error: notOpen }

  // Compute a 30-min default end time if the form didn't supply one
  const startHHMM = input.preferredStartTime
  const endHHMM = input.preferredEndTime ?? (() => {
    const [h, m] = startHHMM.split(":").map(Number)
    const total = (h ?? 0) * 60 + (m ?? 0) + 30
    const eh = Math.floor(total / 60) % 24
    const em = total % 60
    return `${String(eh).padStart(2,"0")}:${String(em).padStart(2,"0")}`
  })()

  const propertyAddress = [listing.address, listing.city, listing.state]
    .filter(Boolean).join(", ")
  const buyerLabel = input.buyerName || "(name withheld by buyer agent)"

  const messageBody = [
    `Outside-agent showing request from ${input.buyerAgentName}`,
    input.buyerAgentBrokerage ? ` (${input.buyerAgentBrokerage})` : "",
    `${input.buyerAgentLicense ? ` — License #${input.buyerAgentLicense}` : ""}.`,
    ` Buyer: ${buyerLabel}.`,
    input.message ? ` Notes: ${input.message}` : "",
  ].join("")

  const { data: showing, error: insertError } = await supabase
    .from("showing_requests")
    .insert({
      listing_id:           listing.id,
      brokerage_id:         listing.brokerage_id,
      contact_id:           null,                 // outside agent represents the buyer
      source:               "external_agent",
      buyer_agent_name:     input.buyerAgentName,
      buyer_agent_email:    input.buyerAgentEmail,
      buyer_agent_phone:    input.buyerAgentPhone,
      buyer_agent_license:  input.buyerAgentLicense ?? null,
      property_address:     propertyAddress,
      requested_date:       input.preferredDate,
      requested_start_time: `${startHHMM}:00`,
      requested_end_time:   `${endHHMM}:00`,
      message:              messageBody,
      status:               "pending",
    })
    .select("id")
    .single()

  if (insertError || !showing) {
    return { success: false, error: insertError?.message ?? "Failed to submit request" }
  }

  // Notify the in-house listing agent (via agents → users.id resolution).
  if (listing.agent_id) {
    try {
      const { data: agentRow } = await supabase
        .from("agents")
        .select("user_id")
        .eq("id", listing.agent_id)
        .maybeSingle()
      if (agentRow?.user_id) {
        // Blind-spot burn-down (lane 75D, notification fan-out census) —
        // sentinelWrite: `supabase` here is the service-role client.
        await sentinelWrite(supabase, supabase.from("notifications").insert({
          user_id:      agentRow.user_id,
          brokerage_id: listing.brokerage_id,
          type:         "showing.request.listing.external_agent",
          title:        "Showing request from outside agent",
          body:         `${input.buyerAgentName}${input.buyerAgentBrokerage ? ` (${input.buyerAgentBrokerage})` : ""} wants to show ${propertyAddress}. Confirm or send alternatives.`,
          entity_type:  "showing_request",
          entity_id:    showing.id,
          priority:     "high",
          channel:      "in_app",
        }), { table: "notifications", flow: "outside_agent_showing_listing_agent_notify", brokerageId: listing.brokerage_id, reason: "the showing request itself already saved; this is only the agent heads-up" })
      }
    } catch { /* non-critical */ }
  }

  // Surface to the seller's portal too.
  if (listing.seller_contact_id) {
    try {
      await sentinelWrite(supabase, supabase.from("notifications").insert({
        contact_id:   listing.seller_contact_id,
        brokerage_id: listing.brokerage_id,
        type:         "showing.request.seller",
        title:        "Showing request on your home",
        body:         `An outside agent wants to show ${propertyAddress} to their buyer. Your agent will follow up.`,
        entity_type:  "showing_request",
        entity_id:    showing.id,
        priority:     "high",
        channel:      "in_app",
      }), { table: "notifications", flow: "outside_agent_showing_seller_notify", brokerageId: listing.brokerage_id, reason: "the showing request itself already saved; this is only the seller's portal heads-up" })
    } catch { /* non-critical */ }
  }

  return { success: true, requestId: showing.id }
}
