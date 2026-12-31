// lib/kernel/appointment-noshow-autopilot.ts
//
// THE APPOINTMENT NO-SHOW / RESCHEDULE AUTOPILOT — protect every appointment the
// intent-router now auto-books. Two jobs, both GATED (nothing auto-sends):
//
//   · UPCOMING appointments inside the reminder window → propose ONE gated client
//     reminder (idempotent per appointment) so the client actually shows.
//   · MISSED appointments (start passed by a grace window, status still 'scheduled'
//     and never completed/cancelled) → mark the calendar_event status 'no_show'
//     (canonical, the column is free-text + nullable), drop an audit lifecycle_event,
//     propose a GATED warm re-book message ("sorry we missed you — here are new times"),
//     and FEED the contact to the EXISTING AI-ISA re-engage loop so the relationship
//     stays alive (no parallel re-engage system).
//
// OWNER: deal_coordinator. manager-registry maps the calendar_events table AND the
// appointment lifecycle (deadline_watcher, fire_drills, briefing_deal_risk) to
// deal_coordinator. These are POST-handoff converted-contact appointments — the deal
// calendar — so the Deal Coordinator owns it. (The AI ISA owns PRE-handoff lead nurture;
// the appointment-whisper is the agent's pre-meeting briefing, a different surface.)
//
// REUSE, NOT REBUILD:
//   · proposeClientMessage (lib/agents/agent-client-messages) — the gate.
//   · initiateAIISAContactEngagement (the canonical consent-aware re-engage entry the
//     stale-contact cron + ghost-reengagement already use) — keep-the-conversation-alive.
//   · idempotency mirrors client-pulse / referral-radar (rationale tag + 1-per-window).
//
// NOT server-only (simulator-driven, like the rest of the kernel loaders).

import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"

type Svc = ReturnType<typeof createServiceClient>

// ── Tunables ──────────────────────────────────────────────────────────────────

/** An appointment is "missed" only once its start is THIS many minutes in the past
 *  AND it is still 'scheduled' (never completed/cancelled/no_show). The grace window
 *  avoids firing on someone who is merely 10 minutes late. */
export const DEFAULT_GRACE_MINUTES = 90

/** Propose the reminder when the appointment starts within THIS many hours from now
 *  (and is still at least a few minutes out — we never "remind" a meeting that already
 *  started). */
export const DEFAULT_REMINDER_WINDOW_HOURS = 24
export const DEFAULT_REMINDER_MIN_LEAD_MINUTES = 30

/** The appointment event_types this autopilot protects — the client-facing consultations
 *  / showings the intent-router books. (NOT internal deadline/milestone calendar rows.) */
export const APPOINTMENT_EVENT_TYPES = [
  "isa_appointment",
  "showing",
  "buyer_consultation",
  // "listing_consultation" RETIRED (lane 87B2, §6) — merged onto "listing_appointment" below.
  "listing_presentation",
  "consultation",
  "appointment",
  "follow_up",
  // lib/ai-isa/listing-appointment.ts (wave 75C, owner: "the no obligation
  // meeting should be marked as a listing appointment...") — reuse this SAME
  // no-show/24h-reminder autopilot rather than a second one; the appointment's
  // OWN 5-day/2-day/morning-of cadence (sendAppointmentReminders — lane 76B rename, both kinds) is
  // additive, not a replacement for this generic within-24h client reminder.
  "listing_appointment",
] as const

/** Statuses that mean the appointment is STILL OPEN (eligible for no-show / reminder).
 *  null counts as scheduled (legacy rows). 'completed'/'cancelled'/'canceled'/'no_show'
 *  are terminal → 'ok'. */
const OPEN_STATUSES = new Set(["scheduled", "confirmed", "pending", "pending_agent_confirmation"])
const TERMINAL_STATUSES = new Set(["completed", "cancelled", "canceled", "no_show", "rescheduled"])

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AppointmentRow {
  id: string
  brokerage_id: string
  entity_type: string | null
  entity_id: string | null
  event_type: string | null
  start_at: string
  status: string | null
  title: string | null
  agent_user_id: string | null
  metadata: Record<string, unknown> | null
}

export type AppointmentClass = "upcoming_reminder_due" | "missed_noshow" | "ok"

export interface ClassifyOpts {
  graceMinutes?: number
  reminderWindowHours?: number
  reminderMinLeadMinutes?: number
}

export interface RebookProposal {
  brokerageId: string
  agentKind: "deal_coordinator"
  entityType: "calendar_event"
  entityId: string
  recipientContactId: string
  audience: "buyer" | "seller" | "lead"
  subject: string
  body: string
  rationale: string
  channel: "portal"
}

export interface ReminderContext {
  firstName: string | null
  title: string | null
  startAt: string
}

// ── classifyAppointment (PURE) ──────────────────────────────────────────────────

/**
 * Decide what (if anything) this appointment needs RIGHT NOW.
 *  · terminal status (completed/cancelled/no_show/rescheduled) → 'ok'
 *  · start in the past by ≥ grace AND still open → 'missed_noshow'
 *  · start within the reminder window (and ≥ min-lead out) AND still open → 'upcoming_reminder_due'
 *  · otherwise → 'ok'
 */
export function classifyAppointment(
  now: Date,
  appt: Pick<AppointmentRow, "start_at" | "status">,
  opts: ClassifyOpts = {},
): AppointmentClass {
  const grace = opts.graceMinutes ?? DEFAULT_GRACE_MINUTES
  const windowH = opts.reminderWindowHours ?? DEFAULT_REMINDER_WINDOW_HOURS
  const minLead = opts.reminderMinLeadMinutes ?? DEFAULT_REMINDER_MIN_LEAD_MINUTES

  const status = (appt.status ?? "scheduled").toLowerCase()
  if (TERMINAL_STATUSES.has(status)) return "ok"
  if (!OPEN_STATUSES.has(status)) return "ok" // unknown non-open status → leave alone

  const startMs = new Date(appt.start_at).getTime()
  if (Number.isNaN(startMs)) return "ok"
  const nowMs = now.getTime()
  const minutesFromNow = (startMs - nowMs) / 60_000

  // Past by at least the grace window → missed.
  if (minutesFromNow <= -grace) return "missed_noshow"

  // Still upcoming: inside [minLead, windowH*60] minutes from now → remind.
  if (minutesFromNow >= minLead && minutesFromNow <= windowH * 60) {
    return "upcoming_reminder_due"
  }

  return "ok"
}

// ── rebookPlan (PURE) ────────────────────────────────────────────────────────────

/** Resolve the gate audience from the contact's role on the appointment/contact row. */
function resolveAudience(contactType: string | null): "buyer" | "seller" | "lead" {
  const t = (contactType ?? "").toLowerCase()
  if (t.includes("seller")) return "seller"
  if (t.includes("buyer")) return "buyer"
  return "lead"
}

/**
 * The GATED warm re-book proposal shape for a MISSED appointment. Pure — frames the
 * "sorry we missed you, here are new times" message; the runner hands this to
 * proposeClientMessage. No times are invented — the agent picks them on approval.
 */
export function rebookPlan(
  appt: Pick<AppointmentRow, "id" | "brokerage_id" | "title">,
  contact: { id: string; first_name: string | null; contact_type: string | null },
): RebookProposal {
  const name = contact.first_name?.trim() || "there"
  const what = appt.title?.trim() || "our appointment"
  const body =
    `Hi ${name} — we had ${what} on the calendar and didn't get to connect. ` +
    `No worries at all, life happens! I'd still love to get you in. ` +
    `Here are a couple of new times that could work — just reply with what's best and I'll lock it in.`
  return {
    brokerageId: appt.brokerage_id,
    agentKind: "deal_coordinator",
    entityType: "calendar_event",
    entityId: appt.id,
    recipientContactId: contact.id,
    audience: resolveAudience(contact.contact_type),
    subject: `Let's reschedule ${what}`,
    body,
    rationale:
      `APPOINTMENT NO-SHOW — the client missed ${what}; warm gated re-book ` +
      `("sorry we missed you, here are new times") so the relationship and the booked intent stay alive.`,
    channel: "portal",
  }
}

/** PURE: the gated UPCOMING reminder body. */
export function reminderPlan(
  appt: Pick<AppointmentRow, "id" | "brokerage_id" | "title">,
  contact: { id: string; first_name: string | null; contact_type: string | null },
  ctx: ReminderContext,
): RebookProposal {
  const name = contact.first_name?.trim() || "there"
  const what = appt.title?.trim() || ctx.title?.trim() || "our appointment"
  const when = formatWhen(ctx.startAt)
  const body =
    `Hi ${name} — just a friendly reminder about ${what}${when ? ` ${when}` : ""}. ` +
    `Looking forward to it! If anything's changed and you need to reschedule, just reply here and we'll find a new time.`
  return {
    brokerageId: appt.brokerage_id,
    agentKind: "deal_coordinator",
    entityType: "calendar_event",
    entityId: appt.id,
    recipientContactId: contact.id,
    audience: resolveAudience(contact.contact_type),
    subject: `Reminder: ${what}`,
    body,
    rationale:
      `APPOINTMENT REMINDER — gated pre-appointment client reminder for ${what} so the ` +
      `auto-booked appointment actually gets honored (protects the booked intent).`,
    channel: "portal",
  }
}

/** Human-readable "on Friday at 2:00 PM" style. Pure, UTC-safe (no tz fabrication). */
function formatWhen(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  try {
    return `on ${d.toLocaleString("en-US", { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" })} (your local time may vary)`
  } catch {
    return `on ${iso.slice(0, 16).replace("T", " ")}`
  }
}

// ── Runner ────────────────────────────────────────────────────────────────────

export interface NoShowAutopilotOpts {
  now?: Date
  graceMinutes?: number
  reminderWindowHours?: number
  reminderMinLeadMinutes?: number
  /** cap per brokerage per run */
  maxBatch?: number
  /** seam: inject the re-engage entry so tests don't fire real outreach */
  reengage?: (contactId: string) => Promise<{ success: boolean; reason?: string }>
}

export interface NoShowAutopilotResult {
  scanned: number
  remindersProposed: number
  noShowsMarked: number
  rebooksProposed: number
  reengaged: number
  skipped: number
}

/** The rationale-tag idempotency markers (mirror client-pulse / referral-radar). */
const REMINDER_TAG = "APPOINTMENT REMINDER"
const REBOOK_TAG = "APPOINTMENT NO-SHOW"

/**
 * One sweep over a brokerage's open client appointments. UPCOMING → gated reminder
 * (idempotent per appt). MISSED → mark no_show + audit lifecycle_event + gated re-book +
 * feed the contact to the existing AI-ISA re-engage loop. Idempotent per (appt, stage);
 * honest skip when nothing is due. Never throws on a single-row failure.
 */
export async function runAppointmentNoShowAutopilot(
  brokerageId: string,
  opts: NoShowAutopilotOpts = {},
  client?: Svc,
): Promise<NoShowAutopilotResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  const grace = opts.graceMinutes ?? DEFAULT_GRACE_MINUTES
  const windowH = opts.reminderWindowHours ?? DEFAULT_REMINDER_WINDOW_HOURS
  const minLead = opts.reminderMinLeadMinutes ?? DEFAULT_REMINDER_MIN_LEAD_MINUTES
  const maxBatch = opts.maxBatch ?? 100

  const result: NoShowAutopilotResult = {
    scanned: 0, remindersProposed: 0, noShowsMarked: 0,
    rebooksProposed: 0, reengaged: 0, skipped: 0,
  }

  const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
  const reengage =
    opts.reengage ??
    (async (contactId: string) => {
      const { initiateAIISAContactEngagement } = await import(
        "@/app/actions/ai-isa/initiate-contact-engagement"
      )
      // Lane 86E: the autopilot has no session — it PRESENTS the internal secret.
      return initiateAIISAContactEngagement(contactId, undefined, { internalSecret: process.env.CRON_SECRET })
    })

  // Fetch open, client-facing appointments in the relevant window: anything starting
  // from (now - generous past horizon for no-shows) through (now + reminder window).
  // We over-fetch a couple of days of past so freshly-missed appointments are caught.
  const pastHorizon = new Date(now.getTime() - 3 * 86_400_000).toISOString()
  const futureHorizon = new Date(now.getTime() + windowH * 3_600_000).toISOString()

  const { data: rows } = await supabase
    .from("calendar_events")
    .select("id, brokerage_id, entity_type, entity_id, event_type, start_at, status, title, agent_user_id, metadata")
    .eq("brokerage_id", brokerageId)
    .eq("entity_type", "contact")
    .in("event_type", APPOINTMENT_EVENT_TYPES as unknown as string[])
    .gte("start_at", pastHorizon)
    .lte("start_at", futureHorizon)
    .order("start_at", { ascending: true })
    .limit(maxBatch)

  for (const r of (rows ?? []) as AppointmentRow[]) {
    result.scanned += 1
    try {
      if (!r.entity_id) { result.skipped += 1; continue }
      const klass = classifyAppointment(now, r, {
        graceMinutes: grace, reminderWindowHours: windowH, reminderMinLeadMinutes: minLead,
      })
      if (klass === "ok") { result.skipped += 1; continue }

      // Load the contact once; honor suppression (withdrawn never touched).
      const { data: c } = await supabase
        .from("contacts")
        .select("id, first_name, contact_type, nurture_status, dnc_status, isa_reengage_allowed, deleted_at")
        .eq("id", r.entity_id)
        .maybeSingle()
      const contact = c as
        | { id: string; first_name: string | null; contact_type: string | null; nurture_status: string | null; dnc_status: boolean | null; isa_reengage_allowed: boolean | null; deleted_at: string | null }
        | null
      if (!contact || contact.deleted_at || (contact.nurture_status ?? "") === "withdrawn") {
        result.skipped += 1
        continue
      }

      if (klass === "upcoming_reminder_due") {
        // Idempotency — one reminder per appointment (rationale tag + entity id).
        if (await alreadyProposed(supabase, brokerageId, r.id, REMINDER_TAG)) { result.skipped += 1; continue }
        const plan = reminderPlan(r, contact, {
          firstName: contact.first_name, title: r.title, startAt: r.start_at,
        })
        const res = await proposeClientMessage(plan, supabase)
        if (res.ok) result.remindersProposed += 1
        else result.skipped += 1
        continue
      }

      // ── MISSED ─────────────────────────────────────────────────────────────
      // 1) Mark the calendar_event no_show (canonical; column is free-text/nullable).
      //    Claim semantics: only flips a still-open row, so the no-show + re-book fire ONCE.
      const { data: claimed, error: noShowClaimErr } = await supabase
        .from("calendar_events")
        .update({
          status: "no_show",
          metadata: { ...(r.metadata ?? {}), no_show_marked_at: now.toISOString(), no_show_by: "appointment_noshow_autopilot" },
        })
        .eq("id", r.id)
        .or("status.is.null,status.eq.scheduled,status.eq.confirmed,status.eq.pending")
        .select("id")
        .maybeSingle()
      if (noShowClaimErr) console.error(`[noshow-autopilot] no-show claim refused: ${noShowClaimErr.message}`)

      if (!claimed) { result.skipped += 1; continue } // someone else already handled it
      result.noShowsMarked += 1

      // 2) Kernel event — audit row + reactor (a no-show is a fact the staff bell and
      //    any notification_rule keyed on it are entitled to hear; the bare insert
      //    reached neither). Loaded at call time: emit is server-only and this module
      //    is imported by scripts/appointment-noshow-simulator.ts under plain tsx.
      await import("@/lib/kernel/emit")
        .then(({ emitKernelEvent }) => emitKernelEvent({
          brokerageId,
          entityType: "contact",
          entityId: contact.id,
          contactId: contact.id,
          event: KernelEvent.APPOINTMENT_NO_SHOW,
          source: "cron",
          metadata: { calendar_event_id: r.id, appointment_title: r.title, start_at: r.start_at },
          createdAt: now.toISOString(),
        }))
        .then(() => void 0, () => void 0)

      // 3) Gated warm re-book proposal.
      const plan = rebookPlan(r, contact)
      const res = await proposeClientMessage(plan, supabase)
      if (res.ok) result.rebooksProposed += 1

      // 4) Keep the conversation alive — feed the contact to the EXISTING re-engage loop.
      //    Skip when the contact has explicitly opted out of ISA re-engage / is DNC.
      if (contact.isa_reengage_allowed !== false && contact.dnc_status !== true) {
        try {
          const rr = await reengage(contact.id)
          if (rr.success) result.reengaged += 1
        } catch { /* re-engage is best-effort; never fail the sweep */ }
      }
    } catch {
      result.skipped += 1
    }
  }

  return result
}

/** True when a proposal with this rationale tag already exists for this appointment. */
async function alreadyProposed(supabase: Svc, brokerageId: string, calendarEventId: string, tag: string): Promise<boolean> {
  // tenant anchor (scope burn-down): the appointment row came from a
  // brokerage-scoped sweep — pin the idempotency probe to the same tenant.
  const { data } = await supabase
    .from("agent_client_messages")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("entity_type", "calendar_event")
    .eq("entity_id", calendarEventId)
    .ilike("rationale", `${tag}%`)
    .limit(1)
    .maybeSingle()
  return !!data
}

// ── THE UNCONFIRMED-BOOKING LOOP (wave 160 F6 loops) ─────────────────────────────────────────────────────────────────────────
// A booking held at pending_agent_confirmation (the AI ISA / voice hold) is never left to run into its own start time:
// remind the agent, escalate to the supervisor 2 h before, and 1 h before (the last hourly tick) release the hold and tell the
// homeowner honestly. The message goes through the AI ISA's send-or-hold door (no standing grant → held for a person). With AI
// off or recommend-only nothing is released or sent: the people are told and the draft is filed for them.
const UNCONFIRMED_REMIND_AFTER_HOURS = 4
const UNCONFIRMED_ESCALATE_BEFORE_HOURS = 2
const UNCONFIRMED_GIVE_UP_BEFORE_MINUTES = 60
const PENDING = "pending_agent_confirmation"

function unconfirmedStage(now: Date, startAt: string, createdAt: string | null): "wait" | "remind" | "escalate" | "expire" {
  const left = Date.parse(startAt) - now.getTime()
  if (left <= UNCONFIRMED_GIVE_UP_BEFORE_MINUTES * 60_000) return "expire"
  if (left <= UNCONFIRMED_ESCALATE_BEFORE_HOURS * 3_600_000) return "escalate"
  const age = createdAt ? now.getTime() - Date.parse(createdAt) : Number.POSITIVE_INFINITY
  return age >= UNCONFIRMED_REMIND_AFTER_HOURS * 3_600_000 || left <= 86_400_000 ? "remind" : "wait"
}

export interface UnconfirmedLoopDeps {
  now?: Date
  /** @proofSeam the homeowner send. Production dispatches the email through the AI ISA's governed door. */
  send?: (m: { brokerageId: string; contactId: string; to: string; subject: string; html: string }) => Promise<{ success: boolean; providerKey?: string; error?: string }>
  /** @proofSeam next open times on the agent's calendar (never invented; none when it cannot be read). */
  findTimes?: (agentId: string, brokerageId: string, zone: string) => Promise<string[]>
}
export interface UnconfirmedLoopResult { scanned: number; reminded: number; escalated: number; expired: number; errors: string[] }

export async function runUnconfirmedBookingLoop(svc: Svc, deps: UnconfirmedLoopDeps = {}): Promise<UnconfirmedLoopResult> {
  const out: UnconfirmedLoopResult = { scanned: 0, reminded: 0, escalated: 0, expired: 0, errors: [] }
  const now = deps.now ?? new Date()
  type Booking = { id: string; brokerage_id: string; entity_id: string; agent_user_id: string | null; start_at: string; created_at: string | null; location: string | null; status: string; timezone_name: string | null; metadata: Record<string, unknown> | null }
  // Two reads: bookings still pending, and ones this loop released whose notices have not all landed yet (a released row is
  // no longer pending, so without the second read a failed notice was never tried again). Every page is read.
  const floor = new Date(now.getTime() - 3 * 86_400_000).toISOString()
  const rows: Booking[] = []
  for (const released of [false, true]) {
    for (let from = 0; ; from += 500) {
      let q = svc.from("calendar_events")
        .select("id, brokerage_id, entity_id, agent_user_id, start_at, created_at, location, status, timezone_name, metadata")
        .eq("status", released ? "cancelled" : PENDING).eq("entity_type", "contact").eq("event_type", "listing_appointment")
        .gte("start_at", floor)
      if (released) q = q.not("metadata->>expired_unconfirmed_at", "is", null)
      const { data, error } = await q.order("start_at", { ascending: true }).order("id").range(from, from + 499)
      if (error) { out.errors.push(`could not check unconfirmed bookings: ${error.message}`); return out }
      rows.push(...((data ?? []) as Booking[]))
      if ((data?.length ?? 0) < 500) break
      if (from >= 20_000) { out.errors.push("could not check fully: too many unconfirmed bookings"); break }
    }
  }
  for (const r of rows) {
    out.scanned++
    const released = r.status === "cancelled"
    const stage = released ? "expire" : unconfirmedStage(now, r.start_at, r.created_at)
    if (stage === "wait") continue
    const { data: a, error: agentError } = await svc.from("agents").select("id, user_id, team_id").eq("user_id", r.agent_user_id).eq("brokerage_id", r.brokerage_id).maybeSingle()
    if (agentError) { out.errors.push(`could not check booking ${r.id}: ${agentError.message}`); continue }
    const agent = a as { id: string; user_id: string; team_id: string | null } | null
    const zone = await bookingZoneOf(svc, r)
    const when = localTime(r.start_at, zone)
    const where = (r.metadata?.property_address as string | undefined) ?? r.location ?? "the property"
    const base = { brokerageId: r.brokerage_id, managerKey: "listing_concierge", subject: { type: "calendar_event", id: r.id }, reasonCode: "AGENT_SLA_BREACH" }
    const tell = (ids: string[], title: string, body: string) => ringSeats(svc, r.brokerage_id, ids, { type: "listing_appointment_confirmation_needed", title, body, entityType: "calendar_event", entityId: r.id })
    const own = r.agent_user_id ? [r.agent_user_id] : []
    const supervisors = async () => supervisorsOfAgent(svc, r.brokerage_id, { id: agent?.id ?? "", userId: r.agent_user_id, teamId: agent?.team_id ?? null })
    const record = (s: { acted: boolean; error?: string }, counter: "reminded" | "escalated" | "expired") => {
      if (s.error) out.errors.push(`booking ${r.id}: ${s.error}`)
      else if (s.acted) out[counter]++
    }

    if (stage === "remind") {
      record(await loopStep(svc, { ...base, action: "appointment.confirmation.remind", key: `unconfirmed:${r.id}:remind` }, () =>
        tell(own, "Confirm a listing appointment", `The homeowner is waiting for you to confirm ${when} at ${where}.`)), "reminded")
      continue
    }
    if (stage === "escalate") {
      record(await loopStep(svc, { ...base, action: "appointment.confirmation.escalate", key: `unconfirmed:${r.id}:escalate` }, async () => {
        const sup = await supervisors()
        if (!sup.ok) return { ok: false, outcome: "no_supervisor", error: sup.error }
        const mine = await tell(own, "Confirm now — the appointment is close", `${when} at ${where} is still unconfirmed.`)
        const theirs = await tell(sup.ids, "A listing appointment is still unconfirmed", `${when} at ${where}: confirm it or arrange cover. At ${UNCONFIRMED_GIVE_UP_BEFORE_MINUTES} minutes before, the homeowner is told it is not confirmed.`)
        return mine.ok ? theirs : mine
      }), "escalated")
      continue
    }

    // ── expire ──
    // What has landed is kept on the appointment itself (metadata.unconfirmed_followup), so a retry repeats only what failed.
    const { resolveManagerAutonomy } = await import("@/lib/managers/autonomy-gate")
    const aiOff = (await resolveManagerAutonomy(r.brokerage_id, "ai_isa", svc)) === "approval_required"
    let meta: Record<string, unknown> = r.metadata ?? {}
    const f = { ...((meta.unconfirmed_followup ?? {}) as Followup) }
    const settled = () => !!f.staff && !!f.homeowner && (aiOff || r.status === "cancelled")
    if (settled() || f.escalated) continue
    const save = async (): Promise<string | null> => {
      meta = { ...meta, unconfirmed_followup: { ...f } }
      const { error: saveError } = await svc.from("calendar_events").update({ metadata: meta }).eq("id", r.id).eq("brokerage_id", r.brokerage_id).eq("status", r.status)
      return saveError ? saveError.message : null
    }
    const escalate = async (why: string) => {
      const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
      await recordSelfHeal(svc, { brokerageId: r.brokerage_id, domain: "data_flow", subject: `calendar_event:${r.id}`, action: "unconfirmed_booking_unreached", outcome: "escalated", detail: { flow: "unconfirmed_booking_unreached", reason: `${when} at ${where}: ${why}. Contact them now.` } })
    }
    const tried = (f.attempts ?? 0) + 1
    if (tried > UNCONFIRMED_NOTICE_ATTEMPTS) {
      f.escalated = true
      await escalate(`the notices did not all go out after ${UNCONFIRMED_NOTICE_ATTEMPTS} tries (homeowner ${f.homeowner ?? "not told"}; staff ${f.staff ? "told" : "not told"})`)
      const unsaved = await save()
      if (unsaved) out.errors.push(`booking ${r.id}: ${unsaved}`)
      continue
    }
    record(await loopStep(svc, { ...base, action: "appointment.confirmation.expire", key: `unconfirmed:${r.id}:expire:${aiOff ? "held" : "release"}:${tried}`, detail: { ai_off: aiOff, attempt: tried } }, async () => {
      const { data: c, error: contactError } = await svc.from("contacts").select("first_name, email").eq("id", r.entity_id).eq("brokerage_id", r.brokerage_id).maybeSingle()
      if (!aiOff && r.status === PENDING) {
        // Compare-and-set: an agent confirming this same minute wins, and nothing is said to the homeowner.
        const stamped = { ...meta, expired_unconfirmed_at: now.toISOString() }
        const { data: done, error: releaseError } = await svc.from("calendar_events")
          .update({ status: "cancelled", metadata: stamped })
          .eq("id", r.id).eq("brokerage_id", r.brokerage_id).eq("status", PENDING).select("id")
        if (releaseError) return { ok: false, outcome: "not_released", error: releaseError.message }
        if (!(done ?? []).length) return { ok: true, outcome: "confirmed_meanwhile" }
        meta = stamped
        r.status = "cancelled"
        // The funnel is told, as at every cancel door (W157-50): the old date's unsent seller parts stop.
        const { handleListingAppointmentChanged } = await import("@/lib/workflow-orchestrator/chains/listing-appt-prep")
        const funnel = await handleListingAppointmentChanged(svc, { brokerageId: r.brokerage_id, calendarEventId: r.id, change: "cancelled", origin: "unconfirmed_expiry", reason: "the booking was never confirmed" })
        if (!funnel.ok) out.errors.push(`booking ${r.id}: the listing prep was not stopped (${funnel.error})`)
      }
      f.attempts = tried
      const unsaved = await save()
      if (unsaved) return { ok: false, outcome: "state_not_saved", error: unsaved }
      if (contactError) return { ok: false, outcome: "contact_unreadable", error: contactError.message }
      const contact = c as { first_name: string | null; email: string | null } | null
      const times = agent ? await (deps.findTimes ?? nextOpenTimes)(agent.id, r.brokerage_id, zone).catch(() => [] as string[]) : []
      const offer = times.length ? `These times are open: ${times.join("; ")}. Reply with the one you want.` : "We will reach out to set a new time."
      const body = `Hi ${contact?.first_name ?? "there"}, we could not confirm your visit on ${when} at ${where}. Please do not expect anyone at that time. ${offer}`
      if (!aiOff && !f.card) {
        const { error: cardError } = await svc.from("portal_event_stream").insert({
          brokerage_id: r.brokerage_id, contact_id: r.entity_id, agent_user_id: r.agent_user_id, event_type: "listing_appointment_unconfirmed",
          customer_copy: body, customer_icon: "calendar", agent_copy: `The unconfirmed appointment at ${where} was released.`,
          agent_action_required: false, severity: "high", metadata: { calendar_event_id: r.id }, occurred_at: now.toISOString(),
        })
        if (cardError) out.errors.push(`booking ${r.id}: the portal card was not written (${cardError.message})`)
        else f.card = true
        const { error: dismissError } = await svc.from("portal_event_stream").update({ agent_action_status: "dismissed" })
          .eq("brokerage_id", r.brokerage_id).eq("event_type", "listing_appointment_confirmation_needed").eq("metadata->>calendar_event_id", r.id)
        if (dismissError) out.errors.push(`booking ${r.id}: the confirm card was not dismissed (${dismissError.message})`)
      }
      let failed: string | null = null
      if (!f.homeowner) {
        const subject = "Your visit is not confirmed"
        if (!contact?.email) {
          f.homeowner = "not told: no email on file"
          await escalate("the homeowner has no email on file, so staff must reach them")
        } else if (aiOff) {
          const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
          const p = await proposeClientMessage({ brokerageId: r.brokerage_id, agentKind: "ai_isa", entityType: "contact", entityId: r.entity_id, recipientContactId: r.entity_id, audience: "seller", subject, body, channel: "email", rationale: "UNCONFIRMED APPOINTMENT — AI is off for this brokerage; a person sends this.", routeBy: "authority" }, svc)
          if (p.ok) f.homeowner = "not told yet: a draft is waiting for approval"
          else failed = `the draft was not filed (${p.error})`
        } else {
          const { sendOrHoldMachineMessage } = await import("@/lib/agents/agent-client-messages")
          const send = deps.send ?? (async (m) => (await import("@/lib/providers/dispatch")).dispatchEmail({ ...m, managerKey: "ai_isa", systemSource: "listing_appointment" }))
          const sent = await sendOrHoldMachineMessage({ brokerageId: r.brokerage_id, contactId: r.entity_id, channel: "email", audience: "seller", subject, body, why: "UNCONFIRMED APPOINTMENT — the homeowner must not wait for a visit nobody confirmed.", send: () => send({ brokerageId: r.brokerage_id, contactId: r.entity_id, to: contact.email!, subject, html: body }) }, svc)
          if (sent.outcome === "sent") f.homeowner = "told by email"
          else if (sent.outcome === "held") f.homeowner = "not told yet: the email is waiting for approval"
          else if (["compliance_gate", "consent_purpose_gate", "lead_channel_gate"].includes(sent.providerKey ?? "")) {
            // Consent or opt-out: trying again cannot change it, so a person reaches them.
            f.homeowner = `not told: ${sent.error}`
            await escalate(`the email was refused (${sent.error}), so staff must reach them`)
          } else failed = `the homeowner email failed (${sent.error})`
        }
      }
      const told = f.homeowner ?? `not told: ${failed}`
      if (!f.staff) {
        const sup = await supervisors()
        const rung = await tell([...new Set([...own, ...(sup.ok ? sup.ids : [])])], aiOff ? "Unconfirmed appointment — tell the homeowner now" : "Unconfirmed appointment released",
          `${when} at ${where} was never confirmed. Homeowner ${told}. ${told === "told by email" ? "" : "Contact them now."}`.trim())
        if (rung.ok) f.staff = true
        else failed = `${failed ? `${failed}; ` : ""}the staff notice failed (${rung.error})`
      }
      const notSaved = await save()
      if (notSaved) failed = `${failed ? `${failed}; ` : ""}${notSaved}`
      if (failed && tried >= UNCONFIRMED_NOTICE_ATTEMPTS) {
        f.escalated = true
        await escalate(`${failed}, after ${tried} tries`)
        const last = await save()
        if (last) failed = `${failed}; ${last}`
      }
      return failed ? { ok: false, outcome: "notice_incomplete", error: failed } : { ok: true, outcome: aiOff ? "held_ai_off" : `released; ${told}`.slice(0, 200) }
    }), "expired")
  }
  return out
}

const UNCONFIRMED_NOTICE_ATTEMPTS = 3
interface Followup { attempts?: number; homeowner?: string; staff?: boolean; card?: boolean; escalated?: boolean }

/** The listing's own time zone (the appointment's, then the property's state), else the brokerage's — the one resolver. */
async function bookingZoneOf(svc: Svc, r: { brokerage_id: string; timezone_name: string | null; metadata: Record<string, unknown> | null }): Promise<string> {
  const { data, error } = await svc.from("brokerages").select("state").eq("id", r.brokerage_id).maybeSingle()
  if (error) console.error("[unconfirmed-booking] brokerage zone unreadable:", error.message)
  const { resolveListingAppointmentTimeZone } = await import("@/lib/home-value/listing-appointment")
  return resolveListingAppointmentTimeZone({ appointmentZone: r.timezone_name, propertyState: (r.metadata?.property_state as string | undefined) ?? null, brokerageState: (data as { state?: string | null } | null)?.state ?? null }).zone
}

/** A time a person can act on. With no zone known, the clock time is left out rather than shown in UTC. */
function localTime(at: string, zone: string): string {
  const day = { weekday: "short", month: "short", day: "numeric" } as const
  return zone === "UTC"
    ? new Date(at).toLocaleDateString("en-US", { ...day, timeZone: "UTC" })
    : new Date(at).toLocaleString("en-US", { ...day, hour: "numeric", minute: "2-digit", timeZone: zone, timeZoneName: "short" })
}

/** Next open times on the agent's OWN connected calendar (the booking finder); none when it cannot be read. */
async function nextOpenTimes(agentId: string, brokerageId: string, zone: string): Promise<string[]> {
  const { findAgentAppointmentSlots } = await import("@/lib/ai-isa/listing-appointment")
  const found = await findAgentAppointmentSlots({ agentId, brokerageId, count: 2 })
  return found.success ? found.slots.map((s: { startTime: string }) => localTime(s.startTime, zone)) : []
}

/** WHO SUPERVISES AN AGENT, for a time-bound escalation (wave 160 F6 loops): their team's lead, else the brokerage staff who hold
 *  them in scope — never the agent. A refused team read is an error, never "nobody". */
export async function supervisorsOfAgent(svc: Svc, brokerageId: string, agent: { id: string; userId: string | null; teamId: string | null }): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  if (agent.teamId) {
    const { data, error } = await svc.from("teams").select("team_lead_id").eq("id", agent.teamId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, error: `the team could not be read (${error.message})` }
    const lead = (data as { team_lead_id?: string | null } | null)?.team_lead_id ?? null
    if (lead && lead !== agent.userId) return { ok: true, ids: [lead] }
  }
  const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
  const ids = (await resolveOrgRecipients(svc, brokerageId, { record: { agentId: agent.id }, soloFallback: false })).filter((id) => id !== agent.userId)
  return ids.length ? { ok: true, ids } : { ok: false, error: "no supervisor seat was found" }
}

/** ONE ledgered loop step: the idempotency key admits it once; a failed step is retried up to the ledger's cap. Every notice is
 *  one notifications row per person (the existing bell), and its refusal fails the step. */
export async function loopStep(
  svc: Svc,
  ctx: { brokerageId: string; action: string; managerKey: string; subject: { type: string; id: string }; key: string; reasonCode: string; detail?: Record<string, unknown> },
  run: () => Promise<{ ok: boolean; outcome: string; error?: string }>,
): Promise<{ acted: boolean; ok: boolean; outcome: string; error?: string }> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<{ acted: boolean; ok: boolean; outcome: string; error?: string }>(
    { brokerageId: ctx.brokerageId, action: ctx.action, actor: { type: "manager", managerKey: ctx.managerKey }, subject: ctx.subject, idempotencyKey: ctx.key, reasonCode: ctx.reasonCode, detail: ctx.detail ?? null },
    async () => ({ acted: true, ...(await run()) }),
    {
      settle: (r) => ({ status: r.ok ? "executed" : "failed", outcome: r.outcome, error: r.error ?? null }),
      replay: (claim) => ({ acted: false, ok: claim.kind !== "refused", outcome: claim.kind, ...(claim.kind === "refused" ? { error: claim.error } : {}) }),
    },
    { client: svc as never },
  )
}

export async function ringSeats(
  svc: Svc,
  brokerageId: string,
  userIds: string[],
  n: { type: string; title: string; body: string; entityType: string; entityId: string; priority?: "high" | "medium" },
): Promise<{ ok: boolean; outcome: string; error?: string }> {
  if (!userIds.length) return { ok: false, outcome: "nobody_to_tell", error: "no user seat to notify" }
  const { error } = await svc.from("notifications").insert(userIds.map((user_id) => ({
    user_id, brokerage_id: brokerageId, type: n.type, title: n.title, body: n.body, entity_type: n.entityType, entity_id: n.entityId,
    priority: n.priority ?? "high", is_read: false, channel: "in_app",
  })))
  return error ? { ok: false, outcome: "notice_not_written", error: error.message } : { ok: true, outcome: "told" }
}
