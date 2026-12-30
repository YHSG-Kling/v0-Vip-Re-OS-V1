// lib/kernel/calendar-deadline-watcher.ts
//
// Polls calendar_events for upcoming deadlines (within 24h — or, for transaction
// deadlines, the tenant's optimized reminder lead, wave 137E) and emits a
// KernelEvent notification for each unnotified event.
//
// Constraints:
// - No any
// - TypeScript strict
// - Uses existing processKernelEvent signature
// - deadline_notified is set to true AFTER all notifications fire

import { createServiceClient } from '@/lib/supabase/service'
import { KernelEvent } from './events'
// emitKernelEvent, not processKernelEvent (integrator, 2026-09-03): the five
// *_DUE events have LIVE notification_rules rows but processKernelEvent writes
// no lifecycle_events audit row, so a fired deadline left no record. The
// survivor (lib/kernel/emit.ts) writes the row AND fans out.
import { emitKernelEvent } from './emit'
import { CalendarEventType } from './calendar-types'

// ─── CALENDAR EVENT TYPE → KERNEL EVENT MAP ───────────────────────────────────
// Lane 76B — CalendarEventType.DEMO_APPOINTMENT (a PLATFORM prospect's product
// demo, entity_type 'platform_prospect', keyed to the sales rep's brokerage)
// is deliberately EXCLUDED from this map by its type: it has no tenant
// lifecycle and must never fire a tenant KernelEvent. The loop below marks
// such rows notified without emitting, so they do not re-log as "Unknown
// event_type" on every run. Its own reminders ride
// lib/ai-isa/listing-appointment.ts::sendAppointmentReminders.
type TenantCalendarEventType = Exclude<CalendarEventType, CalendarEventType.DEMO_APPOINTMENT>
const CALENDAR_TYPE_TO_KERNEL_EVENT: Record<TenantCalendarEventType, KernelEvent> = {
  [CalendarEventType.INSPECTION]:          KernelEvent.INSPECTION_DUE,
  [CalendarEventType.APPRAISAL]:           KernelEvent.APPRAISAL_DUE,
  [CalendarEventType.FINANCING_DEADLINE]:  KernelEvent.FINANCING_DUE,
  [CalendarEventType.WALKTHROUGH]:         KernelEvent.WALKTHROUGH_DUE,
  [CalendarEventType.CLOSING]:             KernelEvent.CLOSING_SCHEDULED,
  [CalendarEventType.TASK_DUE]:            KernelEvent.TASK_DUE,
  // The fifth of the "five *_DUE events" the comment above names — see
  // lib/kernel/calendar-types.ts CLOSING_DISCLOSURE (lane Z1, 2026-09-08 hunt 2).
  [CalendarEventType.CLOSING_DISCLOSURE]:  KernelEvent.CD_DUE,
  isa_outreach_email:                      KernelEvent.ISA_OUTREACH_SENT,
  isa_followup_email:                      KernelEvent.ISA_OUTREACH_SENT,
  isa_direct_mail:                         KernelEvent.ISA_OUTREACH_SENT,
  isa_video_send:                          KernelEvent.ISA_OUTREACH_SENT,
  [CalendarEventType.ISA_APPOINTMENT]:     KernelEvent.ISA_APPOINTMENT_SCHEDULED,
  [CalendarEventType.LISTING_APPOINTMENT]: KernelEvent.LISTING_STAGE_CHANGED,
  [CalendarEventType.OPEN_HOUSE]:          KernelEvent.OPEN_HOUSE_SCHEDULED,
}

/** The contract deadlines whose reminder lead a tenant's optimization may move (wave 137E). */
const TRANSACTION_DEADLINE_TYPES: ReadonlySet<CalendarEventType> = new Set([
  CalendarEventType.INSPECTION, CalendarEventType.APPRAISAL, CalendarEventType.FINANCING_DEADLINE,
  CalendarEventType.WALKTHROUGH, CalendarEventType.CLOSING, CalendarEventType.CLOSING_DISCLOSURE,
])

// ─── SHAPE OF A CALENDAR_EVENTS ROW ──────────────────────────────────────────
interface CalendarEventRow {
  id:                  string
  brokerage_id:        string
  entity_type:         'transaction' | 'contact'
  entity_id:           string
  event_type:          CalendarEventType
  start_at:            string
  deadline_notified:   boolean
}

// ─── MAIN EXPORT ──────────────────────────────────────────────────────────────

/**
 * checkUpcomingDeadlines
 *
 * Queries calendar_events for rows with start_at within the next 24 hours
 * that have not yet been notified. Fires a KernelEvent notification for each,
 * then marks all processed rows with deadline_notified = true.
 *
 * Designed to be called from a cron route (e.g. /api/cron/deadline-watcher).
 */
export async function checkUpcomingDeadlines(
  client?: ReturnType<typeof createServiceClient>,
): Promise<void> {
  // Cron context — no user session, so the cookie-bound server client sees nothing
  // under RLS. The service client (or an injected one, for the simulator) is required.
  const supabase = client ?? createServiceClient()

  const now   = new Date()
  // Wave 137E: TRANSACTION deadlines notify on the tenant's reminder lead (optimization_tuning
  // .deadline_reminder_hours — the transaction_reminder_timing optimization class, promoted only through
  // the improvement-proposal kernel); every other event type keeps the historic 24h. The query reaches the
  // widest allowed lead; each row is then judged against ITS tenant's horizon.
  const { DEADLINE_REMINDER_DEFAULT_HOURS, DEADLINE_REMINDER_MAX_HOURS, loadDeadlineReminderHours } = await import('./self-optimization')
  const horizonEnd = new Date(now.getTime() + DEADLINE_REMINDER_MAX_HOURS * 60 * 60 * 1000)

  // ── Step 1: Query upcoming, unnotified calendar events ────────────────────
  // Lower bound at NOW: a deadline that already passed is not worth a "due soon"
  // notification (and without the floor, the first scheduled run would flood every
  // ancient unnotified event).
  const { data: events, error: fetchError } = await supabase
    .from('calendar_events')
    .select('id, brokerage_id, entity_type, entity_id, event_type, start_at, deadline_notified')
    .gte('start_at', now.toISOString())
    .lte('start_at', horizonEnd.toISOString())
    .eq('deadline_notified', false)

  if (fetchError) {
    throw new Error(`[calendar-deadline-watcher] Failed to query calendar_events: ${fetchError.message}`)
  }

  if (!events || events.length === 0) {
    return
  }

  const rows = events as CalendarEventRow[]
  const tenantLead = await loadDeadlineReminderHours(supabase, rows.filter((e) => TRANSACTION_DEADLINE_TYPES.has(e.event_type)).map((e) => e.brokerage_id))
  const leadHoursFor = (e: CalendarEventRow): number =>
    TRANSACTION_DEADLINE_TYPES.has(e.event_type) ? tenantLead.get(e.brokerage_id) ?? DEADLINE_REMINDER_DEFAULT_HOURS : DEADLINE_REMINDER_DEFAULT_HOURS

  const notifiedIds: string[] = []

  // ── Step 2: Emit one KernelEvent notification per calendar event ──────────
  for (const calEvent of rows) {
    // Not yet inside this row's reminder lead — leave it unnotified for a later run.
    if (Date.parse(calEvent.start_at) > now.getTime() + leadHoursFor(calEvent) * 60 * 60 * 1000) continue
    // A platform demo is not a tenant deadline (see the map's header) — mark
    // it seen so it stops matching, and emit nothing.
    if (calEvent.event_type === CalendarEventType.DEMO_APPOINTMENT) {
      notifiedIds.push(calEvent.id)
      continue
    }
    const kernelEventType = CALENDAR_TYPE_TO_KERNEL_EVENT[calEvent.event_type]

    if (!kernelEventType) {
      console.error(
        `[calendar-deadline-watcher] Unknown event_type "${calEvent.event_type}" for calendar_event ${calEvent.id} — skipping`
      )
      continue
    }

    try {
      // emitKernelEvent NEVER THROWS — it RESOLVES a refusal as `{ error }` (lib/kernel/emit.ts). This loop
      // used to ignore the result, so a refused lifecycle insert (or a missing service credential) still
      // pushed the id below and marked the deadline notified: the inspection / appraisal / financing / CD
      // reminder was lost for good and nothing retried it (wave 153, lane 153Q). Now a refusal leaves the
      // row unnotified for the next run, the event lands on the SAME client as the mark (the injected one
      // in a proof), and a per-calendar-event dedupe key keeps a retry after a failed MARK from firing twice.
      const emitted = await emitKernelEvent({
        event:       kernelEventType,
        brokerageId: calEvent.brokerage_id,
        entityType:  calEvent.entity_type,
        entityId:    calEvent.entity_id,
        source:      "cron",
        metadata:    { calendar_event_id: calEvent.id, start_at: calEvent.start_at, event_type: calEvent.event_type },
        client:      supabase,
        dedupeKey:   `deadline:${calEvent.id}`,
        dedupeWindowSec: 7 * 86_400,
      })
      if (emitted.error) {
        console.error(
          `[calendar-deadline-watcher] emit REFUSED for calendar_event ${calEvent.id} — left unnotified for the next run: ${emitted.error}`
        )
        continue
      }

      notifiedIds.push(calEvent.id)
    } catch (err) {
      console.error(
        `[calendar-deadline-watcher] emitKernelEvent failed for calendar_event ${calEvent.id}:`,
        err
      )
      // INTENTIONAL: skip this event and continue — do not mark as notified
    }
  }

  // ── Step 3: Mark successfully notified events ─────────────────────────────
  if (notifiedIds.length === 0) {
    return
  }

  const { error: updateError } = await supabase
    .from('calendar_events')
    .update({ deadline_notified: true })
    .in('id', notifiedIds)

  if (updateError) {
    throw new Error(
      `[calendar-deadline-watcher] Notifications fired but failed to mark deadline_notified: ${updateError.message}`
    )
  }
}

// ─── DEAL DEADLINE LOOPS (wave 160, pilot A) ──────────────────────────────────
// Three deadlines a person misses: a contingency that passed with nothing recorded, an offer or counter about to expire, and a
// backup that can become the deal. Each step is deduped on (entity, stage, deadline), ledgered, and escalates one level once.
// Observe and tell only: no step changes a deal, a listing or an offer's status, and no model is asked. An unreadable read
// says "could not check", never "clear".

type Db = ReturnType<typeof createServiceClient>
const HOUR = 3_600_000
const COUNTER_REMINDER_HOURS = [2, 24] as const
const CONTINGENCY_ESCALATE_AFTER_HOURS = 24
const BACKUP_PROPOSAL_HOURS = 72
const CONTINGENCIES = ["inspection", "appraisal", "financing"] as const
const DEAD_OFFER = ["expired", "rejected", "withdrawn", "voided", "closed", "declined"]

interface Bell {
  brokerageId: string
  type: string
  entityType: "offer" | "transaction" | "brokerage"
  entityId: string
  priority: "high" | "critical"
  title: string
  body: string
  userIds?: Array<string | null | undefined>
  contactIds?: Array<string | null | undefined>
}

/** Ring each person once per (type, entity). Returns how many bells were written. */
async function ring(svc: Db, b: Bell): Promise<number> {
  const { data: rang, error } = await svc.from("notifications").select("user_id, contact_id").eq("brokerage_id", b.brokerageId).eq("type", b.type).eq("entity_id", b.entityId)
  if (error) throw new Error(`[deal-deadline-loops] earlier notices could not be read: ${error.message}`)
  const told = new Set(((rang ?? []) as Array<{ user_id: string | null; contact_id: string | null }>).map((n) => n.user_id ?? n.contact_id))
  const fresh = (ids: Bell["userIds"]) => [...new Set((ids ?? []).filter((id): id is string => !!id && !told.has(id)))]
  const rows = [...fresh(b.userIds).map((user_id) => ({ user_id })), ...fresh(b.contactIds).map((contact_id) => ({ contact_id }))]
    .map((who) => ({ ...who, brokerage_id: b.brokerageId, type: b.type, title: b.title, body: b.body, entity_type: b.entityType, entity_id: b.entityId, priority: b.priority, channel: "in_app", is_read: false }))
  if (rows.length === 0) return 0
  const { ledgerSessionAction } = await import("./action-ledger")
  const done = await ledgerSessionAction<{ success: boolean; error?: string }>(
    { brokerageId: b.brokerageId, action: `deal.deadline.${b.type.split(":")[0]}`, actor: { type: "manager", managerKey: "deal_coordinator" }, reasonCode: "TRANSACTION_DEADLINE", subject: { type: b.entityType, id: b.entityId }, riskClass: "LOW_RISK_WRITE", detail: { recipients: rows.length } },
    async () => {
      const { error: insertError } = await svc.from("notifications").insert(rows)
      return insertError ? { success: false, error: insertError.message } : { success: true }
    },
    { client: svc as never },
  )
  if (!done.success) throw new Error(`[deal-deadline-loops] the notice was not saved: ${done.error}`)
  return rows.length
}

async function userOfAgent(svc: Db, agentId: string | null | undefined): Promise<string | null> {
  if (!agentId) return null
  const { data, error } = await svc.from("agents").select("user_id").eq("id", agentId).maybeSingle()
  if (error) throw new Error(`[deal-deadline-loops] the agent could not be read: ${error.message}`)
  return (data as { user_id: string | null } | null)?.user_id ?? null
}

/** Who is above this agent: their team's lead, else the brokers. */
async function seatsAbove(svc: Db, brokerageId: string, agentUserId: string | null): Promise<string[]> {
  if (agentUserId) {
    const { data: me, error } = await svc.from("users").select("team_id").eq("id", agentUserId).maybeSingle()
    if (error) throw new Error(`[deal-deadline-loops] the agent's team could not be read: ${error.message}`)
    const teamId = (me as { team_id: string | null } | null)?.team_id
    if (teamId) {
      const { data: team, error: teamError } = await svc.from("teams").select("team_lead_id").eq("id", teamId).eq("brokerage_id", brokerageId).maybeSingle()
      if (teamError) throw new Error(`[deal-deadline-loops] the team could not be read: ${teamError.message}`)
      const lead = (team as { team_lead_id: string | null } | null)?.team_lead_id
      if (lead && lead !== agentUserId) return [lead]
    }
  }
  const { data, error } = await svc.from("users").select("id").eq("brokerage_id", brokerageId).in("user_type", ["broker", "broker_owner", "broker_admin"])
  if (error) throw new Error(`[deal-deadline-loops] the brokers could not be read: ${error.message}`)
  return ((data ?? []) as Array<{ id: string }>).map((u) => u.id)
}

async function sidesOf(svc: Db, offer: { brokerage_id: string; agent_id: string | null; contact_id: string | null; listing_id: string | null }) {
  let listing: { agent_id: string | null; seller_contact_id: string | null } | null = null
  if (offer.listing_id) {
    const { data, error } = await svc.from("listings").select("agent_id, seller_contact_id").eq("id", offer.listing_id).eq("brokerage_id", offer.brokerage_id).maybeSingle()
    if (error) throw new Error(`[deal-deadline-loops] the listing could not be read: ${error.message}`)
    listing = data as typeof listing
  }
  return {
    agents: { buyer: await userOfAgent(svc, offer.agent_id), listing: await userOfAgent(svc, listing?.agent_id) },
    contacts: { buyer: offer.contact_id, seller: listing?.seller_contact_id ?? null },
  }
}

/** Which side sent this offer or counter: the other side is the one that must answer. */
function offerSender(o: { parent_offer_id?: string | null; buyer_signed_at?: string | null; seller_signed_at?: string | null; metadata?: unknown }): "buyer" | "seller" {
  if (!o.parent_offer_id) return "buyer"
  const issued = (o.metadata as { outside_loop?: { issued_by?: string } } | null | undefined)?.outside_loop?.issued_by
  if (issued) return issued === "buyer" ? "buyer" : "seller"
  return o.seller_signed_at && !o.buyer_signed_at ? "seller" : "buyer"
}

/** An offer or counter has expired: both agents and the people they represent are told. Called by the expiry sweep. */
export async function tellBothSidesExpired(svc: Db, brokerageId: string, offerId: string): Promise<void> {
  const { data: o, error } = await svc.from("offers").select("id, brokerage_id, agent_id, contact_id, listing_id, parent_offer_id, property_address, response_deadline").eq("id", offerId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error || !o) throw new Error(`[deal-deadline-loops] the expired offer could not be read: ${error?.message ?? "not found"}`)
  const s = await sidesOf(svc, o as never)
  const what = o.parent_offer_id ? "counter" : "offer"
  await ring(svc, { brokerageId, type: `offer_expired:${o.response_deadline}`, entityType: "offer", entityId: offerId, priority: "high", title: `The ${what} on ${o.property_address ?? "the property"} expired`, body: "No answer arrived before the response deadline, so it is no longer open. A new one is needed to continue.", userIds: [s.agents.buyer, s.agents.listing], contactIds: [s.contacts.buyer, s.contacts.seller] })
}

async function remindCounterDeadlines(svc: Db, brokerageId: string, now: Date): Promise<number> {
  const { data, error } = await svc.from("offers").select("id, brokerage_id, agent_id, contact_id, listing_id, parent_offer_id, property_address, response_deadline, status, metadata, buyer_signed_at, seller_signed_at")
    .eq("brokerage_id", brokerageId).gte("response_deadline", now.toISOString()).lte("response_deadline", new Date(now.getTime() + COUNTER_REMINDER_HOURS[1] * HOUR).toISOString())
  if (error) throw new Error(`counter deadlines: ${error.message}`)
  let sent = 0
  for (const o of (data ?? []) as Array<Record<string, any>>) {
    if (DEAD_OFFER.includes(String(o.status)) || o.status === "accepted" || (o.buyer_signed_at && o.seller_signed_at)) continue
    const left = Date.parse(o.response_deadline) - now.getTime()
    const stage = COUNTER_REMINDER_HOURS.find((h) => left <= h * HOUR)
    if (!stage) continue
    const from = offerSender(o)
    const s = await sidesOf(svc, o as never)
    sent += await ring(svc, {
      brokerageId, type: `offer_deadline_${stage}h:${o.response_deadline}`, entityType: "offer", entityId: o.id, priority: stage === 2 ? "critical" : "high",
      title: `${stage === 2 ? "2 hours" : "24 hours"} or less to answer on ${o.property_address ?? "the property"}`,
      body: `The ${o.parent_offer_id ? "counter" : "offer"} expires ${new Date(o.response_deadline).toLocaleString("en-US", { timeZoneName: "short" })}.`,
      userIds: [from !== "buyer" ? s.agents.buyer : null, from !== "seller" ? s.agents.listing : null],
      contactIds: [from !== "buyer" ? s.contacts.buyer : null, from !== "seller" ? s.contacts.seller : null],
    })
  }
  return sent
}

async function escalateContingencies(svc: Db, brokerageId: string, now: Date): Promise<number> {
  const { data, error } = await svc.from("transactions").select("id, agent_id, property_address, inspection_deadline, appraisal_deadline, financing_deadline, inspection_contingency_removed_at, appraisal_contingency_removed_at, financing_contingency_removed_at, deleted_at")
    .eq("brokerage_id", brokerageId).eq("status", "under_contract")
  if (error) throw new Error(`contingency deadlines: ${error.message}`)
  const deals = ((data ?? []) as Array<Record<string, any>>).filter((t) => !t.deleted_at)
  // The non-standard ones (home sale, HOA, title, survey …) live as transaction_deadlines rows
  // (lib/transactions/contingency-deadlines.ts ensureContingencyDeadlines) and escalate the same way.
  const { data: extra, error: extraError } = deals.length
    ? await svc.from("transaction_deadlines").select("transaction_id, deadline_type, deadline_date, extension_date, completed_at, status").eq("brokerage_id", brokerageId).in("transaction_id", deals.map((t) => t.id)).is("completed_at", null)
    : { data: [], error: null }
  if (extraError) throw new Error(`contingency deadlines: ${extraError.message}`)
  let sent = 0
  for (const t of deals) {
    const open: Array<{ kind: string; label: string; deadline: string }> = []
    for (const kind of CONTINGENCIES) {
      const deadline = t[`${kind}_deadline`] as string | null
      if (deadline && !t[`${kind}_contingency_removed_at`]) open.push({ kind, label: kind, deadline })
    }
    for (const r of (extra ?? []) as Array<Record<string, any>>) {
      const type = String(r.deadline_type ?? "")
      if (r.transaction_id !== t.id || !type.startsWith("contingency_") || ["completed", "waived", "cancelled"].includes(String(r.status))) continue
      const kind = type.slice("contingency_".length)
      const deadline = (r.extension_date ?? r.deadline_date) as string | null
      if (deadline) open.push({ kind, label: kind.replace(/_/g, " "), deadline })
    }
    for (const { kind, label, deadline } of open) {
      // a date-only deadline runs to the end of that day
      const due = Date.parse(deadline.length <= 10 ? `${deadline}T23:59:59Z` : deadline)
      if (!Number.isFinite(due)) throw new Error(`contingency deadlines: transaction ${t.id} holds an unreadable ${label} deadline "${deadline}"`)
      if (now.getTime() <= due) continue
      const agent = await userOfAgent(svc, t.agent_id)
      const base = { brokerageId, entityType: "transaction" as const, entityId: t.id as string, priority: "critical" as const }
      const where = t.property_address ?? "a deal"
      sent += await ring(svc, { ...base, type: `contingency_${kind}_passed:${deadline}`, title: `${label} deadline passed on ${where}`, body: `The ${label} contingency is still open past ${deadline}. Record the removal, or file the extension or notice.`, userIds: [agent] })
      if (now.getTime() > due + CONTINGENCY_ESCALATE_AFTER_HOURS * HOUR) {
        sent += await ring(svc, { ...base, type: `contingency_${kind}_escalated:${deadline}`, title: `No action on a passed ${label} deadline: ${where}`, body: `The ${label} deadline was ${deadline} and nothing has been recorded ${CONTINGENCY_ESCALATE_AFTER_HOURS} hours later.`, userIds: await seatsAbove(svc, brokerageId, agent) })
      }
    }
  }
  return sent
}

/**
 * The first contract on a listing ended: PROPOSE the next backup to the listing agent. Only on the seller's recorded yes
 * (listings.metadata.backup_offers, OI-W160-9). Never promotes: promoteBackupOffer needs the agent and the seller's yes.
 */
export async function proposeBackupPromotion(svc: Db, brokerageId: string, listingId: string, now: Date = new Date()): Promise<"proposed" | "escalated" | "expired" | "waiting" | "none"> {
  const { data: listing, error } = await svc.from("listings").select("id, agent_id, address, metadata").eq("id", listingId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error || !listing) throw new Error(`backup: the listing could not be read (${error?.message ?? "not found"})`)
  if ((listing.metadata as { backup_offers?: { accepting?: boolean } } | null)?.backup_offers?.accepting !== true) return "none"
  const { data: deals, error: dealError } = await svc.from("transactions").select("id, status, stage, deleted_at").eq("brokerage_id", brokerageId).eq("listing_id", listingId)
  if (dealError) throw new Error(`backup: the listing's deals could not be read (${dealError.message})`)
  const rows = (deals ?? []) as Array<Record<string, any>>
  const ended = (t: Record<string, any>) => t.status === "lost" || t.stage === "LOST" || !!t.deleted_at
  if (rows.length === 0 || !rows.every(ended)) return "none"
  const { data: offers, error: offerError } = await svc.from("offers").select("id, status, transaction_id, metadata, offer_price").eq("brokerage_id", brokerageId).eq("listing_id", listingId)
  if (offerError) throw new Error(`backup: the offers could not be read (${offerError.message})`)
  const position = (o: Record<string, any>) => Number(o.metadata?.backup?.position ?? 0)
  const next = ((offers ?? []) as Array<Record<string, any>>).filter((o) => position(o) > 1 && !o.transaction_id && !DEAD_OFFER.includes(String(o.status))).sort((a, b) => position(a) - position(b))[0]
  if (!next) return "none"
  const proposal = (next.metadata.backup.proposal ?? null) as { proposed_at: string; escalated_at?: string; closed_at?: string } | null
  if (proposal?.closed_at) return "none"
  const agent = await userOfAgent(svc, listing.agent_id as string | null)
  const bell = { brokerageId, entityType: "offer" as const, entityId: next.id as string, priority: "high" as const }
  const where = (listing.address as string | null) ?? "the listing"
  const save = async (p: Record<string, unknown>) => {
    const { data: saved, error: saveError } = await svc.from("offers").update({ metadata: { ...next.metadata, backup: { ...next.metadata.backup, proposal: p } } }).eq("id", next.id).eq("brokerage_id", brokerageId).select("id")
    if (saveError || (saved ?? []).length === 0) throw new Error(`backup: the proposal state was not saved (${saveError?.message ?? "no row"})`)
  }
  const age = proposal ? now.getTime() - Date.parse(proposal.escalated_at ?? proposal.proposed_at) : 0
  if (!proposal) {
    await ring(svc, { ...bell, type: "backup_promotion_proposed", title: `Backup ready on ${where}`, body: `The first contract ended. Backup position ${position(next)} is fully signed. Confirm with the seller, then make it the contract on the offer page. This proposal expires in ${BACKUP_PROPOSAL_HOURS} hours.`, userIds: agent ? [agent] : await seatsAbove(svc, brokerageId, null) })
    const { publishManagerSignal } = await import("./manager-signals")
    const signal = await publishManagerSignal({ brokerageId, fromManager: "deal_coordinator", toManager: "listing_concierge", signalType: "backup_promotion_proposed", entityType: "offer", entityId: next.id as string, message: `Backup position ${position(next)} can be promoted on ${where}; needs the listing agent and the seller.` } as never, svc as never)
    if (!signal.ok) console.error(`[deal-deadline-loops] backup proposal signal refused: ${signal.reason}`)
    await save({ proposed_at: now.toISOString() })
    return "proposed"
  }
  if (age <= BACKUP_PROPOSAL_HOURS * HOUR) return "waiting"
  if (!proposal.escalated_at) {
    await ring(svc, { ...bell, type: "backup_promotion_escalated", title: `Nobody has acted on a backup: ${where}`, body: `The first contract ended ${BACKUP_PROPOSAL_HOURS} hours ago and the backup has not been promoted or declined.`, userIds: await seatsAbove(svc, brokerageId, agent) })
    await save({ ...proposal, escalated_at: now.toISOString() })
    return "escalated"
  }
  await ring(svc, { ...bell, type: "backup_promotion_expired", title: `Backup proposal expired: ${where}`, body: "Nobody acted, so the proposal is closed. The backup offer is unchanged and can still be promoted by hand.", userIds: [agent, ...(await seatsAbove(svc, brokerageId, agent))] })
  await save({ ...proposal, closed_at: now.toISOString() })
  return "expired"
}

interface DealDeadlineLoopResult { contingency: number; counter: number; backup: number; couldNotCheck: string[] }

/** One tick over every brokerage. A tenant whose read fails is told "could not check"; the others still run. */
export async function runDealDeadlineLoops(client?: Db, now: Date = new Date()): Promise<DealDeadlineLoopResult> {
  const svc = client ?? createServiceClient()
  const { data: tenants, error } = await svc.from("brokerages").select("id")
  if (error) throw new Error(`[deal-deadline-loops] the brokerages could not be read: ${error.message}`)
  const out: DealDeadlineLoopResult = { contingency: 0, counter: 0, backup: 0, couldNotCheck: [] }
  for (const { id } of (tenants ?? []) as Array<{ id: string }>) {
    const step = async (name: "contingency" | "counter" | "backup", run: () => Promise<number>) => {
      try { out[name] += await run() } catch (e) {
        const why = e instanceof Error ? e.message : String(e)
        out.couldNotCheck.push(`${id} ${name}: ${why}`)
        console.error(`[deal-deadline-loops] could not check ${name} for ${id}: ${why}`)
        await ring(svc, { brokerageId: id, type: `deadlines_unchecked_${name}:${now.toISOString().slice(0, 10)}`, entityType: "brokerage", entityId: id, priority: "critical", title: `Could not check ${name} deadlines`, body: "The system could not read them, so none of them is confirmed clear. Check your open deals by hand today.", userIds: await seatsAbove(svc, id, null) })
          .catch((err) => console.error(`[deal-deadline-loops] the could-not-check notice failed for ${id}:`, err))
      }
    }
    await step("contingency", () => escalateContingencies(svc, id, now))
    await step("counter", () => remindCounterDeadlines(svc, id, now))
    await step("backup", async () => {
      const { data, error: waitingError } = await svc.from("offers").select("listing_id, metadata, transaction_id").eq("brokerage_id", id).not("listing_id", "is", null).is("transaction_id", null).not("metadata->backup->>position", "is", null)
      if (waitingError) throw new Error(`backup offers: ${waitingError.message}`)
      let acted = 0
      for (const listingId of new Set(((data ?? []) as Array<{ listing_id: string }>).map((o) => o.listing_id))) {
        if (["proposed", "escalated", "expired"].includes(await proposeBackupPromotion(svc, id, listingId, now))) acted++
      }
      return acted
    })
  }
  return out
}
