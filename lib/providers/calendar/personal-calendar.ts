// lib/providers/calendar/personal-calendar.ts
// Per-AGENT calendar via the agent's OWN connected Google / Microsoft account — the SAME
// OAuth token the email adapter uses (the Google/Microsoft consent already grants calendar
// scope). This is the calendar path now that Nylas is retired: a solo agent's bookings land
// on THEIR calendar. Returns null when no personal calendar is connected (index falls back
// to the mock no-credentials response).
//
// No stub — real Google Calendar v3 + Microsoft Graph calls. The pure slot computation is
// unit-tested in the simulator.

import "server-only"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { getFreshPersonalToken, type EmailOwner } from "@/lib/providers/email/personal-email-adapter"
import { computeFreeSlots, type WorkingHours } from "./free-slots"
import type {
  CalendarEvent,
  CreateEventResult,
  GetAvailabilityParams,
  GetAvailabilityResult,
  UpdateEventResult,
  DeleteEventResult,
} from "./index"

const GOOGLE_CAL = "https://www.googleapis.com/calendar/v3"
const GRAPH = "https://graph.microsoft.com/v1.0"

/** PURE: CalendarEvent.status → Microsoft Graph event `showAs`. Google's
 *  `status: "tentative"` is a lifecycle state; Graph has none for an
 *  organizer-created event, so the honest fallback is its AVAILABILITY
 *  field, which does carry `tentative` — and `busy` once confirmed. */
export function graphShowAsFor(status: "confirmed" | "tentative"): "tentative" | "busy" {
  return status === "tentative" ? "tentative" : "busy"
}

/**
 * READINESS PREDICATE for this connection: does this agent have a Google or
 * Microsoft account connected with a token we can still use? True means the
 * create/availability paths above will hit a REAL calendar; false means
 * lib/providers/calendar/index.ts takes its mock branch (a fabricated event id,
 * generic business-hours slots) and nothing lands anywhere.
 *
 * WIRED (w8): app/dashboard/settings/calendar/page.tsx — the "Your Bookings
 * Calendar" panel. That page previously only described
 * calendar_provider_accounts, a registry that stores no OAuth token, so the
 * connection that actually receives bookings had no status anywhere in the
 * product.
 *
 * False is deliberately not split into "never connected" vs "token expired":
 * getFreshPersonalToken cannot tell the two apart without a second read, and
 * the remedy — connect/reconnect the account — is the same either way. The
 * surface says exactly that rather than guessing.
 */
export async function hasPersonalCalendar(agentUserId: string, owner?: EmailOwner): Promise<boolean> {
  return (await getFreshPersonalToken(agentUserId, owner).catch(() => null)) != null
}

export async function createEventViaPersonal(agentUserId: string, event: CalendarEvent, owner?: EmailOwner): Promise<CreateEventResult | null> {
  const tok = await getFreshPersonalToken(agentUserId, owner).catch(() => null)
  if (!tok) return null

  if (tok.provider === "gmail") {
    const res = await callConnector<{ id?: string; hangoutLink?: string }>({
      connector: "google_calendar", baseUrl: GOOGLE_CAL, path: "/calendars/primary/events", method: "POST",
      query: { conferenceDataVersion: "1" }, auth: { style: "bearer", token: tok.accessToken },
      body: {
        summary: event.title,
        description: event.description,
        location: event.location,
        start: { dateTime: event.startTime },
        end: { dateTime: event.endTime },
        attendees: event.attendees?.map((a) => ({ email: a.email, displayName: a.name })),
        // Google Calendar's own status field — tentative until the agent
        // confirms (defaults to confirmed, Google's own default, when omitted).
        status: event.status,
      },
    })
    if (!res.ok) return { success: false, error: `Google Calendar (${res.status}): ${res.error ?? ""}` }
    return { success: true, eventId: res.data?.id, conferenceUrl: res.data?.hangoutLink }
  }

  const res = await callConnector<{ id?: string; onlineMeeting?: { joinUrl?: string } }>({
    connector: "outlook_calendar", baseUrl: GRAPH, path: "/me/events", method: "POST",
    auth: { style: "bearer", token: tok.accessToken },
    body: {
      subject: event.title,
      body: { contentType: "HTML", content: event.description ?? "" },
      start: { dateTime: event.startTime, timeZone: "UTC" },
      end: { dateTime: event.endTime, timeZone: "UTC" },
      location: event.location ? { displayName: event.location } : undefined,
      attendees: event.attendees?.map((a) => ({ emailAddress: { address: a.email, name: a.name }, type: "required" })),
      // Microsoft Graph's own free/busy status on the event body — `showAs`
      // takes free | tentative | busy | oof | workingElsewhere | unknown
      // (learn.microsoft.com/graph/api/resources/event, verified 2026-09-18,
      // lane 76C). This is the closest honest Graph equivalent of Google's
      // event `status: "tentative"`: an organizer-created Graph event has no
      // "unconfirmed" lifecycle state, but it DOES carry a tentative
      // availability that Outlook renders hatched until the agent confirms
      // and the PATCH below flips it to busy. Omitted when the caller gave
      // no status, so Graph's own default applies (never a fabricated one).
      ...(event.status ? { showAs: graphShowAsFor(event.status) } : {}),
    },
  })
  if (!res.ok) return { success: false, error: `Microsoft Graph (${res.status}): ${res.error ?? ""}` }
  return { success: true, eventId: res.data?.id, conferenceUrl: res.data?.onlineMeeting?.joinUrl }
}

/**
 * The agent's BUSY windows (epoch ms) in [startDate, endDate] — the one
 * free/busy read both availability shapes use (lane 86D extraction from
 * getAvailabilityViaPersonal below, behaviour unchanged there). A caller that
 * needs to judge an EXACT requested window (a caller on a live call naming
 * "2:30 Thursday", which the hourly free-slot grid can never contain) reads
 * the busy list itself: lib/kernel/self-book.ts::decideRequestedShowing.
 * null = no personal calendar connected (never an invented empty calendar).
 */
export async function getBusyViaPersonal(
  agentUserId: string, window: { startDate: string; endDate: string }, owner?: EmailOwner,
): Promise<{ success: true; busy: Array<{ start: number; end: number }> } | { success: false; error: string; unchecked?: true } | null> {
  // A refused read is "could not check", never "not connected" (wave 160 F6).
  let tok: Awaited<ReturnType<typeof getFreshPersonalToken>>
  try { tok = await getFreshPersonalToken(agentUserId, owner, { throwOnRefusedRead: true }) }
  catch (e) { return { success: false, error: e instanceof Error ? e.message : String(e), unchecked: true } }
  if (!tok) return null
  const timeMin = new Date(window.startDate).toISOString()
  const timeMax = new Date(window.endDate).toISOString()

  if (tok.provider === "gmail") {
    const res = await callConnector<{ calendars?: { primary?: { busy?: any[] } } }>({
      connector: "google_calendar", baseUrl: GOOGLE_CAL, path: "/freeBusy", method: "POST",
      auth: { style: "bearer", token: tok.accessToken },
      body: { timeMin, timeMax, items: [{ id: "primary" }] },
    })
    if (!res.ok) return { success: false, error: `Google freeBusy (${res.status})` }
    return { success: true, busy: (res.data?.calendars?.primary?.busy ?? []).map((b: any) => ({ start: Date.parse(b.start), end: Date.parse(b.end) })) }
  }
  // Every page is read (wave 160 F6): busy time left on a second page would be offered to a homeowner as free.
  const events: any[] = []
  let next: string | null = null
  for (let page = 0; ; page++) {
    if (page >= 20) return { success: false, error: "Microsoft calendarView returned too many pages" }
    const res: { ok: boolean; status: number; data?: { value?: any[]; "@odata.nextLink"?: string } | null } = await callConnector<{ value?: any[]; "@odata.nextLink"?: string }>({
      connector: "outlook_calendar", method: "GET",
      ...(next ? { url: next } : { baseUrl: GRAPH, path: "/me/calendarView", query: { startDateTime: timeMin, endDateTime: timeMax, "$select": "start,end", "$top": "200" } }),
      auth: { style: "bearer", token: tok.accessToken },
      headers: { Prefer: 'outlook.timezone="UTC"' },
    })
    if (!res.ok) return { success: false, error: `Microsoft calendarView (${res.status})` }
    events.push(...(res.data?.value ?? []))
    next = res.data?.["@odata.nextLink"] ?? null
    if (!next) break
  }
  return {
    success: true,
    busy: events
      .map((ev: any) => ({ start: Date.parse(`${ev.start?.dateTime}Z`), end: Date.parse(`${ev.end?.dateTime}Z`) }))
      .filter((b: any) => !Number.isNaN(b.start) && !Number.isNaN(b.end)),
  }
}

export async function getAvailabilityViaPersonal(agentUserId: string, params: GetAvailabilityParams, owner?: EmailOwner, hours?: WorkingHours): Promise<GetAvailabilityResult | null> {
  const read = await getBusyViaPersonal(agentUserId, params, owner)
  if (!read) return null
  if (!read.success) return { success: false, slots: [], error: read.error }
  const busy = read.busy
  return { success: true, slots: hours ? computeFreeSlots(busy, params, hours) : computeFreeSlots(busy, params) }
}

export async function updateEventViaPersonal(agentUserId: string, eventId: string, updates: Partial<CalendarEvent>, owner?: EmailOwner): Promise<UpdateEventResult | null> {
  const tok = await getFreshPersonalToken(agentUserId, owner).catch(() => null)
  if (!tok) return null

  if (tok.provider === "gmail") {
    const body: Record<string, any> = {}
    if (updates.title) body.summary = updates.title
    if (updates.description) body.description = updates.description
    if (updates.location) body.location = updates.location
    if (updates.startTime) body.start = { dateTime: updates.startTime }
    if (updates.endTime) body.end = { dateTime: updates.endTime }
    if (updates.status) body.status = updates.status
    const res = await callConnector({
      connector: "google_calendar", baseUrl: GOOGLE_CAL,
      path: `/calendars/primary/events/${encodeURIComponent(eventId)}`, method: "PATCH",
      auth: { style: "bearer", token: tok.accessToken }, body,
    })
    return res.ok ? { success: true } : { success: false, error: `Google Calendar update (${res.status})` }
  }

  const body: Record<string, any> = {}
  if (updates.title) body.subject = updates.title
  if (updates.description) body.body = { contentType: "HTML", content: updates.description }
  if (updates.location) body.location = { displayName: updates.location }
  if (updates.startTime) body.start = { dateTime: updates.startTime, timeZone: "UTC" }
  if (updates.endTime) body.end = { dateTime: updates.endTime, timeZone: "UTC" }
  // The confirm PATCH (lib/ai-isa/listing-appointment.ts) sends status:
  // "confirmed" — on Graph that is showAs: "busy", the hatched tentative
  // block becoming a solid one on the agent's Outlook calendar.
  if (updates.status) body.showAs = graphShowAsFor(updates.status)
  const res = await callConnector({
    connector: "outlook_calendar", baseUrl: GRAPH, path: `/me/events/${encodeURIComponent(eventId)}`, method: "PATCH",
    auth: { style: "bearer", token: tok.accessToken }, body,
  })
  return res.ok ? { success: true } : { success: false, error: `Microsoft Graph update (${res.status})` }
}

export async function deleteEventViaPersonal(agentUserId: string, eventId: string, owner?: EmailOwner): Promise<DeleteEventResult | null> {
  const tok = await getFreshPersonalToken(agentUserId, owner).catch(() => null)
  if (!tok) return null
  const res = tok.provider === "gmail"
    ? await callConnector({
        connector: "google_calendar", baseUrl: GOOGLE_CAL,
        path: `/calendars/primary/events/${encodeURIComponent(eventId)}`, method: "DELETE",
        auth: { style: "bearer", token: tok.accessToken },
      })
    : await callConnector({
        connector: "outlook_calendar", baseUrl: GRAPH,
        path: `/me/events/${encodeURIComponent(eventId)}`, method: "DELETE",
        auth: { style: "bearer", token: tok.accessToken },
      })
  // Google returns 410 if already deleted — treat as success.
  return res.ok || res.status === 410 ? { success: true } : { success: false, error: `Calendar delete (${res.status})` }
}
