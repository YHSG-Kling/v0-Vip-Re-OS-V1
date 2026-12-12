// lib/home-value/listing-appointment.ts
//
// THE 7-DAY RULE — one definition, no second copy anywhere.
//
// WAVE 157 (lane 157M.1) — THE ONE CANONICAL VALIDATION POLICY FOR EVERY BOOKING DOOR.
// Owner ruling (wave 157, rule 1): "the normal listing appointment is scheduled at least
// seven FULL CALENDAR days after confirmation, measured in the appointment's real
// timezone … booking UI, AI ISA, voice, agent calendar, seller self-booking, report page
// and reschedule paths must use one canonical validation policy, not different minima."
// Measured at base 968ce599: three minima lived in the tree — 7 × 24 h here (report page /
// portal), floor(24 h days) ≥ 7 in lib/ai-isa/listing-appointment.ts (AI ISA / voice), and
// 5 days in app/actions/seller-listing/execution-engine.ts — and the agent calendar, the
// listing consult, the reschedule door and the AI-ISA seller milestone checked NOTHING.
// decideListingAppointmentBooking below is the one policy every one of those doors now asks;
// LISTING_APPOINTMENT_MIN_DAYS_OUT in the AI-ISA module is a re-export of the constant here.
//
// WHAT "SEVEN FULL CALENDAR DAYS" MEANS, so it is not re-derived differently twice:
// take the LOCAL calendar day of the confirmation (D0) and of the appointment (DA), both in
// the appointment's own time zone. Seven full days must lie wholly between them
// (D0+1 … D0+7), so DA ≥ D0 + 8. Confirm on a Monday → the earliest normal appointment is
// the Tuesday of the following week, at any hour. A 24-hour count is NOT the rule: Monday
// 16:00 → next Monday 17:00 is "7 × 24 h" and leaves the seller six full days.
//
// THE SHORT-NOTICE EXCEPTION (rule 1, second half): a seller who genuinely wants an earlier
// meeting is not lost and not blasted. The booking is allowed only with the AGENT's explicit
// acknowledgment (the acknowledging user comes from the door's SESSION, never a body), who
// initiated it (seller or agent) and why. The decision says the full seven-day programme is
// NOT available; the stamp (listingAppointmentPolicyStamp) rides on calendar_events.metadata
// and the listing.appointment_set event, and the section planner (planPresentationSections)
// fits only the touches the real runway can carry. A seller-facing door can never grant it.
//
// ONE MEETING, NOT TWO. The owner's ruling: "the 7 day floor is only for listing
// appointments (also called home value appointments)". The appointment a home-value
// seller books IS the listing appointment — the sit-down where the agent walks the
// property, presents the pricing strategy and the marketing plan, and asks for the
// listing. There is no second, earlier "walk-through evaluation" booking in this lane:
// this module used to argue for one with a 48-hour lead, and that split is retired.
// The home-value lane offers exactly one appointment and it carries the constant below.
//
// SCOPE OF THE FLOOR, stated so it does not spread. "ONLY for listing appointments."
// Showings, closings, buyer consultations and every other calendar_events.event_type
// have their own lead times and none of them read this constant. Grep before adding a
// caller: if the thing being booked is not the listing/home-value appointment, this is
// the wrong module.
//
// WHY SEVEN, stated so nobody "optimises" it away as an arbitrary delay:
// the pre-listing seller drip (lib/listing-presentation/section-drip.ts) schedules the
// listing presentation's SEVEN sections across the window between now and
// `appointmentAt - buffer`. That window IS the seven days. Book the meeting for
// Thursday and the drip has to fire the whole sequence into two days, which is not a
// drip — it is a blast, and the seller walks into the meeting having skimmed none of
// it. The lead time is the runway the sequence needs to do its job.
//
// SELLER-SAFETY BOUNDARY, kept explicit: that drip is deliberately PRICE-WITHHELD —
// it sells the market and the team and defers the home's number to the meeting. The
// home-value report this lane sends is the opposite by design: it shows this seller
// THEIR OWN estimated value, because that is the thing they asked for. Neither
// discipline belongs in the other, and nothing in this module carries a price.
//
// PURE (no server import) — the seller's booking card (a client component) reads it too.

import { timeZoneForState } from "@/lib/fatigue/after-hours"
import { todayInTimeZone, calendarDaysBetween } from "@/lib/listings/compute-dom"
import { localReceiptDay, zonedWallTimeToInstant } from "@/lib/compliance/trid-disclosure-clock"

/**
 * Seven FULL calendar days must lie between the confirmation's local day and the
 * appointment's local day. The ONE definition of the rule — server enforcement, offered
 * slots, portal copy and email copy all read it from here so a UI can never show a time
 * the server will refuse.
 */
export const LISTING_APPOINTMENT_MIN_FULL_DAYS = 7

/** The same number under its original name (portal / report-email copy reads it). */
export const LISTING_APPOINTMENT_MIN_LEAD_DAYS = LISTING_APPOINTMENT_MIN_FULL_DAYS

/** The zone used when nothing on file names one — SAID on every decision, never silent. */
const LISTING_APPOINTMENT_FALLBACK_ZONE = "UTC"

function usableZone(zone: string | null | undefined): string | null {
  const z = (zone ?? "").trim()
  if (!z) return null
  try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return z } catch { return null }
}

export type AppointmentZoneSource = "appointment" | "property_state" | "contact" | "brokerage_state" | "fallback"

/**
 * PURE — the appointment's REAL time zone. Order: the zone the booking itself recorded
 * (calendar_events.timezone_name; a literal "UTC" written by a writer that never knew the
 * zone is the weakest evidence and only wins when nothing else does), the subject
 * property's state, the seller's own recorded zone (contacts.time_zone), the brokerage's
 * state, then UTC — and the source is returned so a fallback is never mistaken for a fact.
 */
export function resolveListingAppointmentTimeZone(input: {
  appointmentZone?: string | null
  propertyState?: string | null
  contactZone?: string | null
  brokerageState?: string | null
}): { zone: string; source: AppointmentZoneSource } {
  const appt = usableZone(input.appointmentZone)
  if (appt && appt.toUpperCase() !== "UTC") return { zone: appt, source: "appointment" }
  const byProperty = timeZoneForState(input.propertyState)
  if (byProperty) return { zone: byProperty, source: "property_state" }
  const contact = usableZone(input.contactZone)
  if (contact) return { zone: contact, source: "contact" }
  const byBrokerage = timeZoneForState(input.brokerageState)
  if (byBrokerage) return { zone: byBrokerage, source: "brokerage_state" }
  if (appt) return { zone: appt, source: "appointment" }
  return { zone: LISTING_APPOINTMENT_FALLBACK_ZONE, source: "fallback" }
}

export interface ListingAppointmentLeadTime {
  /** Whole calendar days wholly between the confirmation day and the appointment day. */
  fullDaysBetween: number
  eligible: boolean
  zone: string
  confirmationDay: string
  appointmentDay: string
  /** The first local calendar day a normal appointment may fall on (yyyy-mm-dd). */
  earliestEligibleDay: string
}

/**
 * PURE — the lead time of ONE appointment against the rule, in the appointment's zone.
 * Null on an unreadable instant.
 */
export function listingAppointmentLeadTime(input: { startAt: string | Date; confirmedAt?: Date; timeZone?: string | null }): ListingAppointmentLeadTime | null {
  const zone = usableZone(input.timeZone) ?? LISTING_APPOINTMENT_FALLBACK_ZONE
  const confirmedAt = input.confirmedAt ?? new Date()
  const startIso = input.startAt instanceof Date ? input.startAt.toISOString() : String(input.startAt)
  if (Number.isNaN(Date.parse(startIso))) return null
  const confirmationDay = todayInTimeZone(zone, confirmedAt)
  const appointmentDay = localReceiptDay(startIso, zone)
  if (!appointmentDay) return null
  const fullDaysBetween = calendarDaysBetween(confirmationDay, appointmentDay) - 1
  const earliest = new Date(Date.parse(`${confirmationDay}T00:00:00Z`) + (LISTING_APPOINTMENT_MIN_FULL_DAYS + 1) * 86_400_000)
  return {
    fullDaysBetween,
    eligible: fullDaysBetween >= LISTING_APPOINTMENT_MIN_FULL_DAYS,
    zone,
    confirmationDay,
    appointmentDay,
    earliestEligibleDay: earliest.toISOString().slice(0, 10),
  }
}

/**
 * The earliest instant a normal listing appointment may start: local midnight of the
 * first eligible day, in the appointment's zone. Pure — `now` and the zone are injectable
 * so the server, the slot generators and any test all agree on the same boundary.
 */
export function earliestListingAppointmentAt(now: Date = new Date(), timeZone?: string | null): Date {
  const zone = usableZone(timeZone) ?? LISTING_APPOINTMENT_FALLBACK_ZONE
  const lt = listingAppointmentLeadTime({ startAt: now, confirmedAt: now, timeZone: zone })
  const day = lt?.earliestEligibleDay ?? new Date(now.getTime() + (LISTING_APPOINTMENT_MIN_FULL_DAYS + 1) * 86_400_000).toISOString().slice(0, 10)
  const iso = zonedWallTimeToInstant(`${day}T00:00`, zone)
  return iso ? new Date(iso) : new Date(`${day}T00:00:00Z`)
}

/** PURE — is this instant an eligible NORMAL listing appointment? (No exception considered.) */
function isEligibleListingAppointmentStart(startAt: string | Date, now: Date = new Date(), timeZone?: string | null): boolean {
  return listingAppointmentLeadTime({ startAt, confirmedAt: now, timeZone })?.eligible === true
}

/**
 * THE RULE IN PLAIN WORDS — the ONE phrase every surface a person reads uses (wave 157 round 2: the seller card, the portal
 * card, the report email, the agent's scheduler and every refusal said "at least 7 days out", which reads as 7 × 24 h; the
 * rule is seven FULL days between booking and meeting, i.e. the eighth day or later).
 */
export const LISTING_APPOINTMENT_RULE_PLAIN = `at least ${LISTING_APPOINTMENT_MIN_FULL_DAYS} full days after booking (the ${LISTING_APPOINTMENT_MIN_FULL_DAYS + 1}th day or later)`

/** PURE — the first eligible day in words ("Tuesday, March 12"), in the appointment's zone. */
export function formatFirstEligibleListingDay(now: Date = new Date(), timeZone?: string | null): string {
  const zone = usableZone(timeZone) ?? LISTING_APPOINTMENT_FALLBACK_ZONE
  const day = listingAppointmentLeadTime({ startAt: now, confirmedAt: now, timeZone: zone })?.earliestEligibleDay
  if (!day) return `the ${LISTING_APPOINTMENT_MIN_FULL_DAYS + 1}th day from today`
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(`${day}T12:00:00Z`))
}

/**
 * What the seller is told when a posted time is inside the window. A client can post
 * any timestamp it likes; the server refuses with this and offers no alternative it
 * would also refuse.
 */
const LISTING_APPOINTMENT_TOO_SOON_ERROR =
  `A listing appointment has to be ${LISTING_APPOINTMENT_RULE_PLAIN} — ` +
  `that lead time is what lets your agent prepare your listing plan properly. ` +
  `Please pick a later time.`

/** What an AGENT-facing door says when it refuses a short-notice time without the exception. */
const LISTING_APPOINTMENT_NEEDS_EXCEPTION_ERROR =
  `This listing appointment is not ${LISTING_APPOINTMENT_RULE_PLAIN}, so the seller's ` +
  `full pre-appointment programme cannot run. If the seller genuinely wants the earlier meeting, book it as a ` +
  `short-notice exception: confirm you acknowledge it, say who asked for it and why — a smaller set of ` +
  `touches is planned for the time there is. Otherwise pick a later time.`

/** Who asked for a short-notice meeting. One vocabulary (§6). */
const SHORT_NOTICE_INITIATORS = ["seller", "agent"] as const
export type ShortNoticeInitiator = (typeof SHORT_NOTICE_INITIATORS)[number]

/** The exception a door may carry. `acknowledgedByUserId` is the SESSION user of the door. */
export interface ShortNoticeException {
  acknowledgedByUserId: string | null
  initiatedBy: string | null
  reason: string | null
}

export type ListingAppointmentBookingDecision =
  | {
      ok: true
      mode: "standard" | "short_notice"
      /** False whenever the seven-day programme cannot run — the planner condenses, metrics never claim it. */
      fullProgrammeAvailable: boolean
      leadTime: ListingAppointmentLeadTime
      zoneSource: AppointmentZoneSource | "caller"
      exception: { acknowledged_by_user_id: string; initiated_by: ShortNoticeInitiator; reason: string } | null
      /** Plain words for the agent: shown by the door, carried on the stamp. */
      notice: string | null
    }
  | { ok: false; code: "invalid_time" | "in_the_past" | "short_notice_requires_exception" | "exception_incomplete"; message: string; leadTime: ListingAppointmentLeadTime | null }

/**
 * THE ONE POLICY. Every listing-appointment booking, confirmation and reschedule door asks
 * this before it writes. PURE.
 *   · ≥ 7 full local days → standard;
 *   · fewer, with a COMPLETE agent exception (session user + initiator in the vocabulary +
 *     a reason) and `allowException` (a seller-facing door passes false) → short_notice,
 *     fullProgrammeAvailable false;
 *   · fewer otherwise → refused with the code the door turns into plain words;
 *   · a start already past, or unreadable → refused.
 */
export function decideListingAppointmentBooking(input: {
  startAt: string | Date
  now?: Date
  timeZone?: string | null
  zoneSource?: AppointmentZoneSource | "caller"
  exception?: ShortNoticeException | null
  allowException?: boolean
}): ListingAppointmentBookingDecision {
  const now = input.now ?? new Date()
  const leadTime = listingAppointmentLeadTime({ startAt: input.startAt, confirmedAt: now, timeZone: input.timeZone })
  if (!leadTime) return { ok: false, code: "invalid_time", message: "That appointment time is not valid. Please pick another.", leadTime: null }
  const startMs = Date.parse(input.startAt instanceof Date ? input.startAt.toISOString() : String(input.startAt))
  if (startMs <= now.getTime()) return { ok: false, code: "in_the_past", message: "That appointment time has already passed. Please pick a later time.", leadTime }
  const zoneSource = input.zoneSource ?? "caller"
  if (leadTime.eligible) return { ok: true, mode: "standard", fullProgrammeAvailable: true, leadTime, zoneSource, exception: null, notice: null }

  const ex = input.exception ?? null
  if (!ex || input.allowException === false) {
    return {
      ok: false,
      code: "short_notice_requires_exception",
      message: `${input.allowException === false ? LISTING_APPOINTMENT_TOO_SOON_ERROR : LISTING_APPOINTMENT_NEEDS_EXCEPTION_ERROR} The first normal day is ${formatFirstEligibleListingDay(now, leadTime.zone)}.`,
      leadTime,
    }
  }
  const ackBy = (ex.acknowledgedByUserId ?? "").trim()
  const initiator = (ex.initiatedBy ?? "").trim().toLowerCase()
  const reason = (ex.reason ?? "").trim()
  if (!ackBy || !(SHORT_NOTICE_INITIATORS as readonly string[]).includes(initiator) || reason.length < 3) {
    return {
      ok: false,
      code: "exception_incomplete",
      message: "A short-notice listing appointment needs the agent's acknowledgment, who asked for the earlier meeting (seller or agent) and why.",
      leadTime,
    }
  }
  return {
    ok: true,
    mode: "short_notice",
    fullProgrammeAvailable: false,
    leadTime,
    zoneSource,
    exception: { acknowledged_by_user_id: ackBy, initiated_by: initiator as ShortNoticeInitiator, reason },
    notice:
      `Short-notice appointment: ${Math.max(0, leadTime.fullDaysBetween)} full day(s) before the meeting instead of ` +
      `${LISTING_APPOINTMENT_MIN_FULL_DAYS}. The full seven-day pre-appointment programme is not available — only the ` +
      `touches that fit the time left are planned, and this booking never counts as a completed full programme.`,
  }
}

/**
 * The record a door writes onto calendar_events.metadata.lead_time_policy (and the chain
 * carries on the listing.appointment_set payload): what was decided, in which zone, and —
 * for an exception — who acknowledged it, who initiated it and why. PURE.
 */
export function listingAppointmentPolicyStamp(
  d: Extract<ListingAppointmentBookingDecision, { ok: true }>,
  decidedAt: Date = new Date(),
  door?: string,
): Record<string, unknown> {
  return {
    policy: "listing_appointment_min_full_days",
    min_full_days: LISTING_APPOINTMENT_MIN_FULL_DAYS,
    mode: d.mode,
    full_programme_available: d.fullProgrammeAvailable,
    full_days_between: d.leadTime.fullDaysBetween,
    zone: d.leadTime.zone,
    zone_source: d.zoneSource,
    confirmation_day: d.leadTime.confirmationDay,
    appointment_day: d.leadTime.appointmentDay,
    decided_at: decidedAt.toISOString(),
    ...(door ? { door } : {}),
    ...(d.exception ? { short_notice: { ...d.exception, acknowledged_at: decidedAt.toISOString() } } : {}),
  }
}

/**
 * PURE — slot suggestions FAVOUR eligible 7+-full-day slots: eligible ones first (in time
 * order), and an ineligible one is kept only when `keepIneligible` (an agent door that can
 * then take the short-notice exception), marked so the UI can say why.
 */
export function rankListingAppointmentSlots<T extends object>(
  slots: readonly T[],
  startOf: (s: T) => string,
  opts: { now?: Date; timeZone?: string | null; keepIneligible?: boolean } = {},
): Array<T & { sevenDayEligible: boolean }> {
  const now = opts.now ?? new Date()
  const marked = slots.map((s) => ({ ...s, sevenDayEligible: isEligibleListingAppointmentStart(startOf(s), now, opts.timeZone) }))
  const eligible = marked.filter((s) => s.sevenDayEligible).sort((a, b) => Date.parse(startOf(a)) - Date.parse(startOf(b)))
  const ineligible = opts.keepIneligible ? marked.filter((s) => !s.sevenDayEligible) : []
  return [...eligible, ...ineligible]
}
