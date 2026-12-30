import { LISTING_PUBLIC_COLUMNS } from "@/lib/constants"
import { createClient } from "@/lib/supabase/server"
import { isValidUUID } from "@/lib/validations"
/**
 * Open-house communications.
 *
 * WHAT THIS FILE USED TO BE, because it explains every choice below. All four
 * exports built a message payload into a local variable and then never read it
 * again — the send site was an empty comment. Three of them nevertheless wrote
 * an `activities` row with `outcome: "completed"` and a title reading "Open
 * house invitation sent for 123 Main St", and returned `{ success: true }`
 * unconditionally. Nothing was ever transmitted.
 *
 * That is worse than a broken button. `activities` is not an inert log: the
 * kernel's conversation memory (lib/kernel/conversation-memory.ts) reads
 * channel/outcome/title straight into the AI's contact memory, so a fabricated
 * "we already invited them" became ground truth the assistant reasoned from and
 * suppressed real follow-up with. It is also the row a broker would hand a
 * regulator as evidence of what was sent. Manufacturing compliance evidence for
 * a message that does not exist is the most damaging form of the defect this
 * sweep exists to remove.
 *
 * THE RULES THIS FILE NOW FOLLOWS:
 *
 *  1. Every send goes through lib/providers/dispatch — the canonical gate. It
 *     runs suppression, DNC, quiet hours, opt-out, de-confliction, content
 *     safety and the vendor budget preflight before a provider is touched. The
 *     old code bypassed all of it and would have messaged contacts with no
 *     consent check whatsoever. Voice/SMS is Twilio; nothing here knows any
 *     other vendor.
 *
 *  2. An evidence row is written AFTER the dispatch and reports what the
 *     dispatch actually returned. `completed_at` stays null unless a provider
 *     accepted the message. A refusal is recorded as a refusal, with the
 *     reason, because "we tried and the contact is on the DNC list" is a fact
 *     the agent needs and the old code erased.
 *
 *  3. dispatchEmail/dispatchSms RETURN { success: false, error } — they do not
 *     throw. A try/catch around them is dead code. Every call site here reads
 *     the returned result.
 *
 * IDENTITY. `contacts.agent_id` FKs agents(id) (m114 repointed it off users),
 * and `activities.agent_id` FKs agents(id) as well, so the value carries across
 * unchanged and no resolve is needed. The one place a resolve IS needed is the
 * weather alert, which is addressed to the agent's own mailbox — see there.
 */

export interface SendInvitationParams {
  contactId: string
  eventId: string
  method: "email" | "sms" | "both"
  personalizedMessage?: string
  /**
   * The AI-written SMS body. generatePersonalizedInvite returns email_subject,
   * email_body, sms_message and reasoning per contact — and sms_message was read
   * by nothing in the repo, so a contact whose preference resolved to SMS got
   * the generic template while their personalisation sat unused in the response.
   * Falls back to the template when absent; never silently discarded.
   */
  personalizedSms?: string
  /**
   * The `open_house_invitations` row this send belongs to.
   *
   * ── ORPHAN-ROUTE SWEEP (lane G): THE RSVP LINK POINTED AT NOTHING. ─────────
   * Both channels below used to mint `${APP_URL}/open-house/rsvp/${event.id}`.
   * NO SUCH ROUTE EXISTS — `find app/open-house -name page.tsx` returns exactly
   * three pages, and the RSVP one is
   * `app/open-house/[eventId]/rsvp/[invitationId]/page.tsx`. Every open-house
   * invitation this product has ever sent carried a 404.
   *
   * The consequence was not cosmetic. `handleRSVP` — a complete, hardened writer
   * that verifies the invitation belongs to the event and refuses a zero-row
   * update — had no caller, that page was listed as an orphan route by
   * test:orphan-routes, and `open_house_invitations.rsvp_response` (which the
   * listing's Marketing tab reads and reports on) stayed permanently NULL for
   * everyone. A dangling link and an unreachable page, each other's missing half.
   *
   * THE PAIR IS THE CREDENTIAL. The invitee is anonymous: the unguessable
   * (eventId, invitationId) pair is what authorises the RSVP, and `handleRSVP`
   * re-checks that the invitation really belongs to that event, so holding one id
   * is not enough. That is why this has to be threaded in rather than derived —
   * only the caller that staged the row knows its id.
   *
   * OPTIONAL, AND FAILS SAFE. When it is absent no RSVP link is rendered at all,
   * rather than falling back to the 404 this replaces: an invitation with no
   * button is a smaller failure than one whose button dead-ends.
   */
  invitationId?: string
}

export interface SendFeedbackRequestParams {
  contactId: string
  eventId: string
  feedbackUrl: string
}

/** What a channel attempt actually did. `null` = the channel was not requested. */
export interface ChannelOutcome {
  delivered: boolean
  error?: string
  /**
   * The provider's own id for this send.
   *
   * It was already being read out of the dispatch result two lines below and
   * handed to `logChannelAttempt` for the activity metadata — and then dropped,
   * so the CALLER never saw it. That is why `open_house_invitations.message_id`
   * was NULL on every invitation this product has ever mailed, and therefore
   * why `opened_at`/`clicked_at` on that table — read by the listing Marketing
   * tab — had no writer: the SendGrid webhook had no id to correlate on.
   */
  messageId?: string | null
}

export interface SendInvitationResult {
  success: boolean
  email?: ChannelOutcome
  sms?: ChannelOutcome
  error?: string
}

/**
 * Record the attempt on the contact timeline. Called once per channel ACTUALLY
 * attempted, and it tells the truth about the attempt — including a failure,
 * which is more useful to the agent than silence.
 */
async function logChannelAttempt(
  supabase: Awaited<ReturnType<typeof createClient>>,
  args: {
    contactId: string
    agentId: string | null
    brokerageId: string | null
    activityType: string
    channel: "email" | "sms"
    subject: string
    delivered: boolean
    error?: string
    providerKey?: string
    messageId?: string
    eventId: string
  },
) {
  // activities.agent_id FKs agents(id) and brokerage_id is NOT NULL; without
  // both, the row cannot be written. Skipping the row is correct — inventing a
  // tenant to satisfy the insert is how a log stops meaning anything.
  if (!args.agentId || !args.brokerageId) return

  await supabase.from("activities").insert({
    contact_id: args.contactId,
    agent_id: args.agentId,
    brokerage_id: args.brokerageId,
    entity_type: "contact",
    activity_type: args.activityType,
    channel: args.channel,
    title: args.delivered ? args.subject : `${args.subject} — not delivered`,
    notes: args.delivered ? null : (args.error ?? "The provider did not accept the message"),
    outcome: args.delivered ? "completed" : "failed",
    status: args.delivered ? "completed" : "failed",
    // There is no sent_at on activities; completed_at is the honest timestamp,
    // and it stays null when nothing went out.
    completed_at: args.delivered ? new Date().toISOString() : null,
    metadata: {
      event_id: args.eventId,
      provider_key: args.providerKey ?? null,
      provider_message_id: args.messageId ?? null,
    },
  })
}

/**
 * Send an open house invitation over the requested channel(s).
 *
 * NOT transactional. An open-house invitation is unsolicited marketing, so the
 * SMS path deliberately leaves `transactional` unset and the express-written-
 * consent rule applies in full. Expect the gate to refuse a real share of
 * recipients — that refusal is the product working, and it is reported rather
 * than hidden.
 */
export async function sendOpenHouseInvitation(params: SendInvitationParams): Promise<SendInvitationResult> {
  if (!isValidUUID(params.contactId) || !isValidUUID(params.eventId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const supabase = await createClient()
  const { dispatchEmail, dispatchSms } = await import("@/lib/providers/dispatch")

  try {
    const { data: event } = await supabase
      .from("open_house_events")
      .select(`*, listings(${LISTING_PUBLIC_COLUMNS})`)
      .eq("id", params.eventId)
      .single()

    const { data: contact } = await supabase.from("contacts").select("*").eq("id", params.contactId).single()

    if (!event || !contact) {
      return { success: false, error: "Event or contact not found" }
    }
    if (!contact.brokerage_id) {
      return { success: false, error: "This contact has no brokerage, so the send cannot be billed or gated" }
    }

    // A webinar / education session / client gathering has no listing (m924/m926): the "where" is the event's own address or title.
    const property = (event.listings ?? { address: event.property_address ?? event.title ?? "our event", featured_image: "" }) as { address: string; featured_image?: string | null }
    // C32 (wave 149, lane 149F — owner ruling 15): the invitation speaks in the CREATING tenant's brand (THE cascade, via the event
    // brand reader) — never the platform's, never a generic "our open house" with no name on it.
    const { resolveEventBrand, eventFrontDoorPath } = await import("@/lib/open-house/event-marketing")
    const brand = await resolveEventBrand(supabase as never, { id: event.id, brokerage_id: event.brokerage_id ?? contact.brokerage_id, agent_id: event.agent_id ?? null, created_by: event.created_by ?? null })
    if (brand.owner !== "platform") if (!brand.logoUrl) return { success: false, error: "Not sent — add your logo under Settings, Branding; all marketing carries it." }
    const eventDate = new Date(event.event_date).toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
    })

    // ── THE RSVP LINK (orphan-route sweep, lane G) ───────────────────────────
    // Built ONCE, for both channels, against the route that actually exists:
    // app/open-house/[eventId]/rsvp/[invitationId]/page.tsx. See
    // SendInvitationParams.invitationId for the full history of the
    // `/open-house/rsvp/${event.id}` link this replaces, which resolved to
    // nothing on every invitation ever sent.
    //
    // NULL rather than a guess when either half is missing. The app URL is read,
    // not assumed: an unset NEXT_PUBLIC_APP_URL used to interpolate as the
    // literal string "undefined", minting "undefined/open-house/…" — a link no
    // mail client can resolve. `.replace(/\/$/, "")` because a configured value
    // with a trailing slash would mint a double slash.
    const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
    const rsvpLink =
      appUrl && params.invitationId
        ? `${appUrl}/open-house/${params.eventId}/rsvp/${params.invitationId}`
        : null
    // THE VIRTUAL OPEN HOUSE JOIN LINK (wave 147, lane 147Z): a virtual open house (app/actions/open-house.ts createOpenHouse,
    // eventType "virtual_open_house") is attended through app/open-house/[eventId]/join/route.ts, which records the invited
    // contact's attendance from the SAME (eventId, invitationId) credential before forwarding to the event's meeting URL.
    // Same rule as the RSVP link: null rather than a guess when either half is missing.
    // WAVE 148 (148Z — lane 148H Outside-lane 2): EVERY ONLINE KIND, not only "virtual_open_house" — a webinar or an online
    // education session invited here got no link at all. The registry decides what is online (isOnlineEvent: the kind's venue +
    // the event's provider) and where a person enters: a kind whose registry entry REQUIRES registration links its branded
    // registration page (the C15 form — the join door already redirects a Zoom invitee there); the rest link the join door.
    const { isOnlineEvent, isEventKind, EVENT_PRODUCER_REGISTRY } = await import("@/lib/open-house/event-registry")
    const evKind = (event as { event_type?: string | null }).event_type ?? null
    const evProvider = (event as { virtual_provider?: string | null }).virtual_provider ?? null
    const online = isOnlineEvent(evKind, evProvider)
    const registrationRequired = isEventKind(evKind) && EVENT_PRODUCER_REGISTRY[evKind].registration.required === true
    const joinLink =
      online && appUrl && params.invitationId
        ? registrationRequired
          // Rulings 11 + 12: the registration page INSIDE the tenant's own website (its storefront path; the platform-origin page only
          // for a tenant with no site).
          ? `${appUrl}${await eventFrontDoorPath(supabase as never, { id: params.eventId, brokerage_id: event.brokerage_id ?? contact.brokerage_id, event_type: evKind })}`
          : `${appUrl}/open-house/${params.eventId}/join?i=${params.invitationId}`
        : null

    let email: ChannelOutcome | undefined
    let sms: ChannelOutcome | undefined

    if (params.method === "email" || params.method === "both") {
      if (!contact.email) {
        email = { delivered: false, error: "No email address on file" }
      } else {
        const subject = `${brand.displayName}: you're invited — ${event.title?.trim() || `open house at ${property.address}`}`.slice(0, 180)
        const res = await dispatchEmail({
          brokerageId: contact.brokerage_id,
          contactId: params.contactId,
          agentId: contact.agent_id ?? undefined, // agents.id — contacts.agent_id FKs agents (m114)
          to: contact.email,
          subject,
          html: generateInvitationEmailHTML({
            contactName: `${contact.first_name} ${contact.last_name}`,
            propertyAddress: property.address,
            eventDate,
            eventTime: `${event.start_time} - ${event.end_time}`,
            propertyImage: property.featured_image || "",
            rsvpLink,
            joinLink,
            joinLabel: registrationRequired ? "Register to Join Online" : "Join Online",
            personalizedOpening: params.personalizedMessage,
            brand: { name: brand.displayName, website: brand.website, primaryColor: brand.primaryColor, logoUrl: brand.logoUrl, fairHousingLine: brand.fairHousingLine, agentName: brand.agentName },
          }),
          channelPurpose: "campaign",
          systemSource: "open_house_invitation",
        })
        email = {
          delivered: res.success,
          error: res.success ? undefined : (res.error ?? "Email was not delivered"),
          messageId: res.messageId ?? null,
        }
        await logChannelAttempt(supabase, {
          contactId: params.contactId,
          agentId: contact.agent_id,
          brokerageId: contact.brokerage_id,
          activityType: "open_house_invitation_email",
          channel: "email",
          subject: `Open house invitation emailed for ${property.address}`,
          delivered: res.success,
          error: res.error,
          providerKey: res.providerKey,
          eventId: params.eventId,
        })
      }
    }

    if (params.method === "sms" || params.method === "both") {
      if (!contact.phone) {
        sms = { delivered: false, error: "No phone number on file" }
      } else {
        const res = await dispatchSms({
          brokerageId: contact.brokerage_id,
          contactId: params.contactId,
          userId: (await supabase.auth.getUser()).data?.user?.id, // the presser's own line (TR2b)
          agentId: contact.agent_id ?? undefined,
          to: contact.phone,
          message:
            (params.personalizedSms?.trim() ||
            `Hi ${contact.first_name}! ${brand.displayName} invites you to ${event.title?.trim() || `an open house at ${property.address}`} on ${eventDate} from ${event.start_time} to ${event.end_time}.${rsvpLink ? ` RSVP: ${rsvpLink}` : ""}`) +
            (joinLink ? `${registrationRequired ? " Register to join online" : " Join online"}: ${joinLink}` : ""),
          systemSource: "open_house_invitation",
          // WAVE 148 (148Z): an open-house invitation is MARKETING (its email twin above already says "campaign") — the
          // dispatch consent-purpose gate refuses it to a person whose SMS consent covers only service delivery.
          channelPurpose: "campaign",
        })
        sms = {
          delivered: res.success,
          error: res.success ? undefined : (res.error ?? "Text was not delivered"),
          messageId: res.messageId ?? null,
        }
        await logChannelAttempt(supabase, {
          contactId: params.contactId,
          agentId: contact.agent_id,
          brokerageId: contact.brokerage_id,
          activityType: "open_house_invitation_sms",
          channel: "sms",
          subject: `Open house invitation texted for ${property.address}`,
          delivered: res.success,
          error: res.error,
          providerKey: res.providerKey,
          messageId: res.messageId,
          eventId: params.eventId,
        })
      }
    }

    const delivered = Boolean(email?.delivered || sms?.delivered)
    return {
      success: delivered,
      email,
      sms,
      error: delivered
        ? undefined
        : [email?.error, sms?.error].filter(Boolean).join("; ") || "No channel delivered",
    }
  } catch (error) {
    console.error("[open-house] Send invitation error:", error)
    return { success: false, error: "Failed to send invitation" }
  }
}

/**
 * Ask an attendee what they thought.
 *
 * Both channels are attempted and each gets its OWN evidence row. The previous
 * version built an email payload AND an SMS payload, sent neither, and wrote a
 * single row claiming channel "email" — so even the shape of the claim was
 * wrong. Still not marked transactional: the recipient walked through a house,
 * which is not the same as asking to be texted.
 */
export async function sendFeedbackRequest(params: SendFeedbackRequestParams): Promise<SendInvitationResult> {
  if (!isValidUUID(params.contactId) || !isValidUUID(params.eventId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const supabase = await createClient()
  const { dispatchEmail, dispatchSms } = await import("@/lib/providers/dispatch")

  try {
    const { data: event } = await supabase
      .from("open_house_events")
      .select(`*, listings(${LISTING_PUBLIC_COLUMNS})`)
      .eq("id", params.eventId)
      .single()

    const { data: contact } = await supabase.from("contacts").select("*").eq("id", params.contactId).single()

    if (!event || !contact) {
      return { success: false, error: "Event or contact not found" }
    }
    if (!contact.brokerage_id) {
      return { success: false, error: "This contact has no brokerage, so the send cannot be billed or gated" }
    }

    const property = event.listings
    let email: ChannelOutcome | undefined
    let sms: ChannelOutcome | undefined

    if (contact.email) {
      const res = await dispatchEmail({
        brokerageId: contact.brokerage_id,
        contactId: params.contactId,
        agentId: contact.agent_id ?? undefined,
        to: contact.email,
        subject: `How was the open house at ${property.address}?`,
        html: generateFeedbackEmailHTML({
          contactName: `${contact.first_name} ${contact.last_name}`,
          propertyAddress: property.address,
          feedbackUrl: params.feedbackUrl,
        }),
        channelPurpose: "conversation",
        systemSource: "open_house_feedback_request",
      })
      email = { delivered: res.success, error: res.success ? undefined : (res.error ?? "Email was not delivered") }
      await logChannelAttempt(supabase, {
        contactId: params.contactId,
        agentId: contact.agent_id,
        brokerageId: contact.brokerage_id,
        activityType: "open_house_feedback_request",
        channel: "email",
        subject: `Feedback request emailed for open house at ${property.address}`,
        delivered: res.success,
        error: res.error,
        providerKey: res.providerKey,
        eventId: params.eventId,
      })
    } else {
      email = { delivered: false, error: "No email address on file" }
    }

    if (contact.phone) {
      const res = await dispatchSms({
        brokerageId: contact.brokerage_id,
        contactId: params.contactId,
        userId: (await supabase.auth.getUser()).data?.user?.id, // the presser's own line (TR2b)
        agentId: contact.agent_id ?? undefined,
        to: contact.phone,
        message: `Hi ${contact.first_name}! Thanks for visiting ${property.address}. We'd love your feedback: ${params.feedbackUrl}`,
        systemSource: "open_house_feedback_request",
        channelPurpose: "campaign", // D11 (157R.1): an automated ask sent to an event's visitor list — promotional (PENDING COUNSEL)
      })
      sms = { delivered: res.success, error: res.success ? undefined : (res.error ?? "Text was not delivered") }
      await logChannelAttempt(supabase, {
        contactId: params.contactId,
        agentId: contact.agent_id,
        brokerageId: contact.brokerage_id,
        activityType: "open_house_feedback_request",
        channel: "sms",
        subject: `Feedback request texted for open house at ${property.address}`,
        delivered: res.success,
        error: res.error,
        providerKey: res.providerKey,
        messageId: res.messageId,
        eventId: params.eventId,
      })
    } else {
      sms = { delivered: false, error: "No phone number on file" }
    }

    const delivered = Boolean(email?.delivered || sms?.delivered)
    return {
      success: delivered,
      email,
      sms,
      error: delivered
        ? undefined
        : [email?.error, sms?.error].filter(Boolean).join("; ") || "No channel delivered",
    }
  } catch (error) {
    console.error("[open-house] Send feedback request error:", error)
    return { success: false, error: "Failed to send feedback request" }
  }
}

/**
 * Tell the agent the forecast is against them.
 *
 * THE IDENTITY BUG THIS FIXES, which made the function unreachable rather than
 * merely silent: it looked the agent up with `.from("users").eq("id", agentId)`
 * while its only caller passes `open_house_events.agent_id`, which FKs
 * agents(id). An agents id never matches a users id, so the lookup returned
 * null and every single invocation exited at "Agent or event not found" —
 * before reaching the (empty) send site. Crossing the two classes is a RESOLVE,
 * never a coincidence.
 *
 * This one IS transactional: it goes to the agent's own mailbox about their own
 * event. No contactId is passed, so the consumer-protection gates correctly do
 * not engage — they exist to protect the recipient, and here the recipient is
 * the sender's own team.
 */
export async function sendWeatherAlertToAgent(params: { eventId: string; agentId: string; weatherData: any }) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.eventId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const supabase = await createClient()

  try {
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const agentUserId = await resolveUserIdForAgentRecord(supabase, params.agentId)
    if (!agentUserId) {
      return { success: false, error: "That agent has no linked user account, so there is no mailbox to alert" }
    }

    const { data: agent } = await supabase
      .from("users")
      .select("id, email, first_name")
      .eq("id", agentUserId)
      .maybeSingle()

    const { data: event } = await supabase
      .from("open_house_events")
      .select(`*, listings(${LISTING_PUBLIC_COLUMNS})`)
      .eq("id", params.eventId)
      .single()

    if (!agent || !event) {
      return { success: false, error: "Agent or event not found" }
    }
    if (!agent.email) {
      return { success: false, error: "That agent has no email address on file" }
    }
    if (!event.brokerage_id) {
      return { success: false, error: "This event has no brokerage, so the alert cannot be billed" }
    }

    const address = event.listings?.address ?? "your listing"
    const alertMessage = `Weather Alert: ${params.weatherData?.condition ?? "poor conditions"} expected at your open house on ${event.event_date} at ${address}. Consider rescheduling or preparing indoor viewing areas.`

    const { dispatchEmail } = await import("@/lib/providers/dispatch")
    const res = await dispatchEmail({
      brokerageId: event.brokerage_id,
      userId: agentUserId,
      to: agent.email,
      subject: `Weather alert for your open house at ${address}`,
      html: `<p>Hi ${agent.first_name ?? "there"},</p><p>${alertMessage}</p>`,
      text: alertMessage,
      channelPurpose: "transactional",
      systemSource: "open_house_weather_alert",
    })

    return res.success
      ? { success: true }
      : { success: false, error: res.error ?? "The weather alert was not delivered" }
  } catch (error) {
    console.error("[open-house] Send weather alert error:", error)
    return { success: false, error: "Failed to send weather alert" }
  }
}

// HTML Email Templates
function generateInvitationEmailHTML(data: {
  contactName: string
  propertyAddress: string
  eventDate: string
  eventTime: string
  propertyImage: string
  /** Absent when the caller could not supply an invitation id — see
   *  SendInvitationParams.invitationId. No link is better than a 404. */
  rsvpLink: string | null
  /** A virtual open house's join link (the attendance-recording door); null for an in-person event. */
  joinLink?: string | null
  /** Wave 148Z: "Register to Join Online" when the link is the kind's registration page. */
  joinLabel?: string
  personalizedOpening?: string
  /** C32 (wave 149): the creating tenant's brand — the only business named on the piece. */
  brand: { name: string; website: string | null; primaryColor: string | null; logoUrl: string | null; fairHousingLine: string | null; agentName: string | null }
}) {
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  const accent = data.brand.primaryColor && /^#[0-9a-f]{3,8}$/i.test(data.brand.primaryColor) ? data.brand.primaryColor : "#0F172A"
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background: ${accent}; color: white; padding: 30px; text-align: center; }
        .footer { color: #6b7280; font-size: 12px; padding: 16px 0; text-align: center; }
        .content { background: #f9fafb; padding: 30px; }
        .property-image { width: 100%; height: 300px; object-fit: cover; border-radius: 8px; margin: 20px 0; }
        .cta-button { display: inline-block; background: ${accent}; color: white; padding: 15px 30px; text-decoration: none; border-radius: 5px; margin: 20px 0; }
        .details { background: white; padding: 20px; border-left: 4px solid ${accent}; margin: 20px 0; }
        .personalized { background: white; padding: 16px 20px; border-radius: 8px; margin-bottom: 20px; font-style: italic; color: #4b5563; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          ${data.brand.logoUrl && /^https:\/\//.test(data.brand.logoUrl) ? `<img src="${esc(data.brand.logoUrl)}" alt="${esc(data.brand.name)}" style="max-height:40px" /><br/>` : `<p style="margin:0;font-weight:600">${esc(data.brand.name)}</p>`}
          <h1>You're invited</h1>
        </div>
        <div class="content">
          <p>Hi ${data.contactName},</p>
          ${data.personalizedOpening
            ? `<div class="personalized">${data.personalizedOpening}</div>`
            : `<p>${esc(data.brand.name)} would love to show you around. Come see the home, ask anything, and leave with the details you need.</p>`
          }

          ${data.propertyImage ? `<img src="${data.propertyImage}" alt="Property" class="property-image" />` : ""}

          <div class="details">
            <h3>Event Details</h3>
            <p><strong>📍 Location:</strong> ${data.propertyAddress}</p>
            <p><strong>📅 Date:</strong> ${data.eventDate}</p>
            <p><strong>⏰ Time:</strong> ${data.eventTime}</p>
          </div>

          <p>Questions before then? Just reply to this email${data.brand.agentName ? ` — ${esc(data.brand.agentName)} will get back to you` : ""}.</p>

          ${data.rsvpLink ? `<a href="${data.rsvpLink}" class="cta-button">RSVP Now</a>` : ""}
          ${data.joinLink ? `<a href="${data.joinLink}" class="cta-button">${data.joinLabel ?? "Join Online"}</a>` : ""}

          <p>We look forward to seeing you there!</p>
        </div>
        <div class="footer">${esc(data.brand.name)}${data.brand.website ? ` · ${esc(data.brand.website)}` : ""}${data.brand.fairHousingLine ? `<br/>${esc(data.brand.fairHousingLine)}` : ""}</div>
      </div>
    </body>
    </html>
  `
}

function generateFeedbackEmailHTML(data: { contactName: string; propertyAddress: string; feedbackUrl: string }) {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background: #667eea; color: white; padding: 20px; text-align: center; }
        .content { background: #f9fafb; padding: 30px; }
        .cta-button { display: inline-block; background: #10b981; color: white; padding: 15px 30px; text-decoration: none; border-radius: 5px; margin: 20px 0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h2>Thanks for Visiting!</h2>
        </div>
        <div class="content">
          <p>Hi ${data.contactName},</p>
          <p>Thank you for attending the open house at ${data.propertyAddress}!</p>
          <p>We'd love to hear your thoughts about the property. Your feedback helps us serve you better.</p>
          <a href="${data.feedbackUrl}" class="cta-button">Share Your Feedback</a>
          <p>It only takes 2 minutes, and we truly appreciate your time!</p>
        </div>
      </div>
    </body>
    </html>
  `
}
