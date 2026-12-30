/**
 * Schedule Showing adapter — creates a showing appointment.
 *
 * Routing logic:
 *   1. step.showing_property_id is set         → IN-HOUSE listing (one of our listings)
 *      • Read listings row, use listing_agent contact info
 *      • Try ShowingTime API if integration is active for the brokerage
 *      • Fall back to creating a showings row + emailing the listing agent
 *
 *   2. step.showing_external_source is set     → EXTERNAL listing (not ours)
 *      • Look up via RentCast / IDX (lib/property/rentcast.ts) when MLS id given,
 *        otherwise just use the supplied address
 *      • ShowingTime doesn't help for external listings unless we have the MLS id
 *      • Create a showings row with external_source / external_address /
 *        external_mls_id columns and notify the agent to confirm with the
 *        listing agent manually if no contact is resolved
 *
 *   Without either, this fails — we need a target property.
 */

import { createHash } from "node:crypto"
import { sequenceStepLedger, type ChannelAdapter, type StepContext, type StepResult } from "../channel-registry"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { resolveScopedConnection } from "@/lib/connections/resolve-scoped"
import { INTEGRATION_STATUS_CONNECTED } from "@/lib/integrations/integration-status"

/** A uuid fixed by (brokerage, enrollment, step). */
export function stepShowingId(brokerageId: string, enrollmentId: string, stepId: string): string {
  const h = createHash("sha256").update(`sequence_showing:${brokerageId}:${enrollmentId}:${stepId}`).digest("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

type Requester = { name: string | null; email: string | null; phone: string | null }

async function requestingAgent(supabase: StepContext["supabase"], brokerageId: string, userId: string | null): Promise<Requester> {
  if (!userId) return { name: null, email: null, phone: null }
  const { data, error } = await supabase.from("users").select("first_name, last_name, email, phone").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) console.error(`[schedule-showing] requesting agent not read: ${error.message}`)
  return { name: [data?.first_name, data?.last_name].filter(Boolean).join(" ") || null, email: data?.email ?? null, phone: data?.phone ?? null }
}

async function listingZone(ctx: StepContext, state: string | null): Promise<string> {
  const { data: firm, error } = await ctx.supabase.from("brokerages").select("state").eq("id", ctx.brokerageId).maybeSingle()
  if (error) console.error(`[schedule-showing] brokerage state not read: ${error.message}`)
  const { resolveListingAppointmentTimeZone } = await import("@/lib/home-value/listing-appointment")
  return resolveListingAppointmentTimeZone({ propertyState: state, brokerageState: firm?.state ?? null }).zone
}

/** 10:00 in the listing's zone on the first weekday at least max(1, offset) days out — never "now plus N days" at cron time. */
async function requestInstant(ctx: StepContext, state: string | null): Promise<string> {
  const zone = await listingZone(ctx, state)
  const { todayInTimeZone } = await import("@/lib/listings/compute-dom")
  const { zonedWallTimeToInstant } = await import("@/lib/compliance/trid-disclosure-clock")
  const day = new Date(`${todayInTimeZone(zone)}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + Math.max(1, ctx.step.tour_date_offset_days ?? 0))
  while (day.getUTCDay() === 0 || day.getUTCDay() === 6) day.setUTCDate(day.getUTCDate() + 1)
  const wall = `${day.toISOString().slice(0, 10)}T10:00`
  return zonedWallTimeToInstant(wall, zone) ?? `${wall}:00Z`
}

/** The assigned agent's bell; and the lead desk when there is no agent, or no listing-agent email to ask. */
async function alertShowing(ctx: StepContext, a: { listingId: string | null; address: string; noEmail: boolean }): Promise<void> {
  const { brokerageId, agentUserId, contact, supabase } = ctx
  // Only routes that exist: the listing for an in-house home, else the contact.
  const entity = a.listingId ? { entityType: "listing", entityId: a.listingId } : contact?.id ? { entityType: "contact", entityId: contact.id } : {}
  const body = a.noEmail
    ? `A showing of ${a.address} was booked, but there is no listing-agent email, so nobody was asked. Confirm the time by hand.`
    : `A showing of ${a.address} was requested from the listing agent. Confirm the time.`
  if (agentUserId) {
    const { error } = await supabase.from("notifications").insert({
      user_id: agentUserId, brokerage_id: brokerageId, type: "showing.request", title: "Showing request",
      body, entity_type: entity.entityType ?? null, entity_id: entity.entityId ?? null, priority: "high", channel: "in_app", is_read: false,
    })
    if (error) console.warn("[schedule-showing] notifications insert refused — the bell will not ring:", error.message)
  }
  if (!agentUserId || a.noEmail) {
    const { notifyLeadDesk } = await import("@/lib/notifications/brokerage-admins")
    await notifyLeadDesk(supabase, brokerageId, { type: "showing_manual_contact_required", title: "Showing request needs a person", body, ...entity })
  }
}

/** Ask the listing agent. No contactId: the send is to THEM, judged on their own address's suppressions, never the buyer's.
 *  Returns the refusal, or null. */
async function emailListingAgent(
  ctx: StepContext,
  a: { to: string; address: string; state: string | null; at: string; agent: Requester },
): Promise<string | null> {
  const { brokerageId, contact, step } = ctx
  const zone = await listingZone(ctx, a.state)
  const day = new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "full" }).format(new Date(a.at))
  const zoneName = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(new Date(a.at)).find((p) => p.type === "timeZoneName")?.value ?? zone
  const when = `${day}, between 10:00 AM and 4:00 PM ${zoneName}`
  const { escapeHtmlMinimal: esc } = await import("@/lib/format/html")
  const buyer = `${contact?.first_name ?? ""} ${contact?.last_name ?? ""}`.trim() || "my buyer"
  const who = [a.agent.name, a.agent.email, a.agent.phone].filter(Boolean).join(", ")
  const { dispatchEmail } = await import("@/lib/providers/dispatch")
  const ledger = sequenceStepLedger(ctx)
  // A provider failure is this step's error result, never a throw past the booking.
  const result: { success: boolean; error?: string } = await dispatchEmail({
    brokerageId,
    // A one-to-one business request, not the sequence's marketing: "sequence" would demand a marketing footer and refuse.
    systemSource: "showing_request",
    channelPurpose: "conversation",
    to: a.to,
    ...(a.agent.email ? { replyTo: a.agent.email } : {}),
    subject: `Showing Request — ${a.address}`,
    html: `<p>I'd like to schedule a showing of ${esc(a.address)} for ${esc(buyer)}.<br>Requested: ${esc(when)}<br>Duration: ${step.showing_duration_minutes} min${step.showing_notes ? `<br>Notes: ${esc(step.showing_notes)}` : ""}</p>${who ? `<p>Requested by ${esc(who)}</p>` : ""}`,
    ledger,
  }).catch((err: unknown) => ({ success: false, error: err instanceof Error ? err.message : JSON.stringify(err) }))
  return result.success ? null : (result.error ?? "the showing request email was not sent")
}

export const scheduleShowingAdapter: ChannelAdapter = {
  channel: "schedule_showing",

  async execute(ctx: StepContext): Promise<StepResult> {
    const { step, contact, brokerageId, agentId, supabase } = ctx

    const inHousePropertyId = step.showing_property_id
    const externalSource    = (step as any).showing_external_source as
      | "rentcast" | "mls" | "manual" | undefined
    const externalAddress   = (step as any).showing_external_address as string | undefined
    const externalMlsId     = (step as any).showing_external_mls_id   as string | undefined

    if (!inHousePropertyId && !externalSource) {
      return { status: "error", providerKey: "showings", error: "No property configured (need showing_property_id for in-house OR showing_external_source for external)" }
    }

    // ONE BOOKING PER (enrollment, step): the row's id is derived from them, so a re-run or a concurrent run hits the primary
    // key instead of booking again (no migration). The email's ledger key is (enrollment, step) too — one email.
    const showingId = stepShowingId(brokerageId, ctx.enrollmentId, String(step.id))
    const agent = await requestingAgent(supabase, brokerageId, ctx.agentUserId)

    // ── PATH A: in-house listing ────────────────────────────────────────────
    if (inHousePropertyId) {
      const { data: property, error: propertyError } = await supabase
        .from("listings")
        .select("id, address, city, state, zip, listing_agent_name, listing_agent_email")
        .eq("id", inHousePropertyId)
        .eq("brokerage_id", brokerageId)
        .maybeSingle()

      if (propertyError) return { status: "error", providerKey: "showings", error: `The listing could not be read: ${propertyError.message}` }
      if (!property) {
        return { status: "error", providerKey: "showings", error: "In-house listing not found" }
      }

      let requestedDate = await requestInstant(ctx, property.state)

      const { error: bookError } = await supabase.from("showings").insert({
        id:           showingId,
        brokerage_id: brokerageId,
        contact_id:   contact?.id ?? null,
        agent_id:     agentId,
        listing_id:   inHousePropertyId,
        status:       "requested",
        scheduled_at: requestedDate,
        duration_minutes: step.showing_duration_minutes,
        notes:        step.showing_notes ?? null,
        sync_source:  "workflow_sequence",
        created_at:   new Date().toISOString(),
      })
      const replay = (bookError as { code?: string } | null)?.code === "23505"
      if (bookError && !replay) return { status: "error", providerKey: "showings", error: bookError.message }
      // A replay speaks about the time already booked, and knows whether ShowingTime took it.
      let takenByShowingTime = false
      if (replay) {
        const { data: booked, error: bookedError } = await supabase.from("showings").select("scheduled_at, sync_source").eq("id", showingId).eq("brokerage_id", brokerageId).maybeSingle()
        if (bookedError || !booked) return { status: "error", providerKey: "showings", error: `The booked showing could not be read: ${bookedError?.message ?? "not found"}` }
        requestedDate = booked.scheduled_at ?? requestedDate
        takenByShowingTime = booked.sync_source === "showingtime"
      }

      // Resolve the ShowingTime key through the unified ownership cascade (the same primary the
      // tour-stop dispatcher uses), falling back to the legacy brokerage_integrations metadata key.
      const scoped = await resolveScopedConnection("showingtime", {
        agentUserId: agentId ?? null,
        teamId: null,
        brokerageId,
      }).catch(() => null)
      let integrationApiKey = scoped?.apiKey ?? null
      if (!integrationApiKey) {
        const { data: integration } = await supabase
          .from("brokerage_integrations")
          .select("metadata, status")
          .eq("brokerage_id", brokerageId)
          .eq("provider_type", "showingtime")
          .eq("status", INTEGRATION_STATUS_CONNECTED)
          .maybeSingle()
        integrationApiKey = (integration?.metadata as { api_key?: string } | null)?.api_key ?? null
      }

      // ShowingTime already has it → done. Otherwise a replay never posts to ShowingTime again (a concurrent run may be doing
      // so): it retries the email below, and with nobody to email it RAISES.
      if (takenByShowingTime) return { status: "sent", providerKey: "showingtime", messageId: showingId, output: { showing_id: showingId, already_booked: true } }
      if (replay && integrationApiKey && !property.listing_agent_email) {
        return { status: "error", providerKey: "showings", error: "The showing is recorded but ShowingTime never took it and there is no listing-agent email: nobody has been asked." }
      }
      if (integrationApiKey && !replay) {
        const stRes = await callConnector<{ id?: string }>({
          connector: "showingtime",
          baseUrl: "https://api.showingtime.com",
          path: "/v1/showings",
          method: "POST",
          auth: { style: "bearer", token: integrationApiKey },
          body: {
            listingId: inHousePropertyId,
            requestedDateTime: requestedDate,
            duration: step.showing_duration_minutes,
            agentNotes: step.showing_notes,
          },
        })
        if (stRes.ok) {
          const data = stRes.data ?? {}
          const { error: stampError } = await supabase.from("showings")
            .update({ showingtime_id: data?.id ?? null, sync_source: "showingtime" }).eq("id", showingId).eq("brokerage_id", brokerageId)
          if (stampError) console.error(`[schedule-showing] ShowingTime id not recorded on ${showingId}: ${stampError.message}`)
          await alertShowing(ctx, { listingId: inHousePropertyId, address: property.address, noEmail: false })
          return {
            status: "sent",
            providerKey: "showingtime",
            messageId: data?.id,
            output: { showing_id: data?.id, property_address: property.address, scheduled_at: requestedDate },
          }
        }
      }

      if (!replay) await alertShowing(ctx, { listingId: inHousePropertyId, address: property.address, noEmail: !property.listing_agent_email })

      if (property.listing_agent_email) {
        const failed = await emailListingAgent(ctx, { to: property.listing_agent_email, address: property.address, state: property.state, at: requestedDate, agent })
        if (failed) return { status: "error", providerKey: "showings", error: failed }
      }

      return {
        status: "sent",
        providerKey: "showings",
        messageId: showingId,
        output: {
          showing_id: showingId,
          property_address: `${property.address}, ${property.city}, ${property.state}`,
          scheduled_at: requestedDate,
          source: "in_house_listing",
        },
      }
    }

    // ── PATH B: external listing (RentCast / MLS / manual) ─────────────────
    let externalDetails: {
      address: string
      city?: string | null
      state?: string | null
      zip?: string | null
      listingAgentEmail?: string | null
      listingAgentName?:  string | null
      raw?: unknown
    } = {
      address: externalAddress ?? "External property",
      city:    (step as any).showing_external_city  ?? null,
      state:   (step as any).showing_external_state ?? null,
      zip:     (step as any).showing_external_zip   ?? null,
    }

    if (externalSource === "rentcast" && externalAddress) {
      try {
        const { searchRentcastSaleListings } = await import("@/lib/property/rentcast")
        const results = await searchRentcastSaleListings({
          address: externalAddress,
          city:  externalDetails.city  ?? undefined,
          state: externalDetails.state ?? undefined,
          zipCode: externalDetails.zip ?? undefined,
          limit: 1,
        } as any)
        const top = (results as any)?.listings?.[0] ?? (results as any)?.[0]
        if (top) {
          externalDetails = {
            address: top.formattedAddress ?? top.address ?? externalDetails.address,
            city:    top.city  ?? externalDetails.city,
            state:   top.state ?? externalDetails.state,
            zip:     top.zipCode ?? externalDetails.zip,
            listingAgentEmail: top.listingAgent?.email ?? null,
            listingAgentName:  top.listingAgent?.name  ?? null,
            raw: top,
          }
        }
      } catch { /* continue with what we have */ }
    } else if (externalSource === "mls" && externalMlsId) {
      try {
        const { searchExternalListings } = await import("@/lib/property/external-listings-search")
        const results = await searchExternalListings({ mlsId: externalMlsId } as any)
        const top = (results as any)?.listings?.[0]
        if (top) {
          externalDetails = {
            address: top.address ?? externalDetails.address,
            city:    top.city  ?? externalDetails.city,
            state:   top.state ?? externalDetails.state,
            zip:     top.zipCode ?? externalDetails.zip,
            listingAgentEmail: top.listingAgent?.email ?? null,
            listingAgentName:  top.listingAgent?.name  ?? null,
            raw: top,
          }
        }
      } catch { /* continue */ }
    }

    const requestedDate = await requestInstant(ctx, externalDetails.state ?? null)
    const { error: bookError } = await supabase.from("showings").insert({
      id:           showingId,
      brokerage_id: brokerageId,
      contact_id:   contact?.id ?? null,
      agent_id:     agentId,
      listing_id:   null,                                 // external — no in-house FK
      status:       "requested",
      scheduled_at: requestedDate,
      duration_minutes: step.showing_duration_minutes,
      notes:        step.showing_notes ?? null,
      external_source:  externalSource,
      external_address: externalDetails.address,
      external_mls_id:  externalMlsId ?? null,
      external_metadata: externalDetails.raw ?? null,
      sync_source:  "workflow_sequence",
      created_at:   new Date().toISOString(),
    })
    const replay = (bookError as { code?: string } | null)?.code === "23505"
    if (bookError && !replay) return { status: "error", providerKey: "showings", error: bookError.message }

    if (!replay) await alertShowing(ctx, { listingId: null, address: externalDetails.address, noEmail: !externalDetails.listingAgentEmail })

    if (externalDetails.listingAgentEmail) {
      const failed = await emailListingAgent(ctx, { to: externalDetails.listingAgentEmail, address: externalDetails.address, state: externalDetails.state ?? null, at: requestedDate, agent })
      if (failed) return { status: "error", providerKey: "showings", error: failed }
    }

    return {
      status: "sent",
      providerKey: "showings",
      messageId: showingId,
      output: {
        showing_id: showingId,
        property_address: externalDetails.address,
        scheduled_at: requestedDate,
        source: externalSource,
        listing_agent_email: externalDetails.listingAgentEmail ?? null,
      },
    }
  },
}
