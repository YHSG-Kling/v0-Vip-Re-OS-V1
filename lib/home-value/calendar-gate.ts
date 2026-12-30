/**
 * lib/home-value/calendar-gate.ts — THE ONE CALENDAR RULE FOR HOME-VALUE PAGES (owner, OI-W160-5: "the user shouldn't be able to
 * create a home value lead magnet until they connect their calendar"). Asked by every door that creates, publishes or resumes a
 * page that takes a home-value request, BEFORE anything is spent. "Readable" means the receiving agent's linked Google or
 * Microsoft calendar answered just now; anything else — no link, a refused read, an unreadable agent row — is a refusal.
 */
import type { createServiceClient } from "@/lib/supabase/service"

const CALENDAR_CONNECT_HREF = "/settings/connections"
const CALENDAR_UNCHECKED = "We could not read the calendar just now, so nothing was changed. Try again in a moment."
const CALENDAR_REQUIRED = `Connect your Google or Microsoft calendar first so homeowners can book a time with you. The agent who receives this page's appointments does it in Settings → Connections (${CALENDAR_CONNECT_HREF}).`

/** @proofSeam the shape of the linked-calendar read; production is linkedCalendarReadable. */
export type CalendarReadable = (agentUserId: string | null, brokerageId: string) => Promise<boolean | "unchecked">

const linkedCalendarReadable: CalendarReadable = async (agentUserId) => {
  if (!agentUserId) return false
  try {
    const { getBusyViaPersonal } = await import("@/lib/providers/calendar/personal-calendar")
    const now = Date.now()
    const read = await getBusyViaPersonal(agentUserId, { startDate: new Date(now).toISOString(), endDate: new Date(now + 86_400_000).toISOString() })
    if (read && !read.success && read.unchecked) return "unchecked"
    return !!read?.success
  } catch (e) {
    console.error("[calendar-gate] calendar read threw:", e instanceof Error ? e.message : String(e))
    return "unchecked"
  }
}

/** A custom form that asks for a property address IS a home-value page: every submission becomes a valuation request. */
export const asksForAnAddress = (fields: unknown): boolean => Array.isArray(fields) && fields.some((f) => (f as { name?: unknown } | null)?.name === "property_address")

export async function homeValueCalendarGate(
  db: { from: (t: string) => any }, // eslint-disable-line @typescript-eslint/no-explicit-any -- any supabase client
  owner: { brokerageId: string; agentId: string | null },
  readable: CalendarReadable = linkedCalendarReadable,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!owner.agentId) return { ok: false, error: CALENDAR_REQUIRED }
  const { data, error } = await db.from("agents").select("user_id, is_active").eq("id", owner.agentId).eq("brokerage_id", owner.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The calendar connection could not be checked, so nothing was changed. Try again in a moment." }
  const agent = data as { user_id: string | null; is_active: boolean | null } | null
  if (!agent || agent.is_active === false) return { ok: false, error: CALENDAR_REQUIRED }
  const read = await readable(agent.user_id, owner.brokerageId)
  return read === true ? { ok: true } : { ok: false, error: read === "unchecked" ? CALENDAR_UNCHECKED : CALENDAR_REQUIRED }
}

// ── THE CALENDAR-BROKEN LOOP (owner OI-W160-5; wave 160 F6 loops) ────────────────────────────────────────────────────────────
// Hourly, on the appointment-noshow cron. Slots stop on their own: the booking door reads the calendar on every request. This
// loop tells the people: the agent once, their supervisor after 24 h, and it closes on reconnect. Its state is its own ledger
// rows (no new table). Unreadable calendar = broken. An unreadable ledger, form list or agent row = "could not check": reported,
// never "fine". It sends nothing to a client and spends nothing.
const CALENDAR_ESCALATE_AFTER_HOURS = 24
const CAL_ACTIONS = { alert: "lead_magnet.calendar.alert", escalate: "lead_magnet.calendar.escalate", close: "lead_magnet.calendar.close" } as const
export interface CalendarLoopResult { checked: number; alerted: number; escalated: number; closed: number; errors: string[] }

const PAGE = 500, MAX_PAGES = 100
/** Every row, a page at a time; a result that would be cut off is an error ("could not check"), never a short list. */
async function readAll(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<{ data: unknown[]; error: { message: string } | null }> {
  const rows: unknown[] = []
  for (let n = 0; n < MAX_PAGES; n++) {
    const { data, error } = await page(n * PAGE, (n + 1) * PAGE - 1)
    if (error) return { data: rows, error }
    const got = (data ?? []) as unknown[]
    rows.push(...got)
    if (got.length < PAGE) return { data: rows, error: null }
  }
  return { data: rows, error: { message: `could not check fully: more than ${PAGE * MAX_PAGES} rows` } }
}

export async function runCalendarBrokenLoop(
  svc: ReturnType<typeof createServiceClient>,
  deps: { now?: Date; readable?: CalendarReadable } = {},
): Promise<CalendarLoopResult> {
  const out: CalendarLoopResult = { checked: 0, alerted: 0, escalated: 0, closed: 0, errors: [] }
  const now = deps.now ?? new Date()
  const readable = deps.readable ?? linkedCalendarReadable
  // The default /home-value/<slug> page needs no magnet row: it is watched where it is configured, or where a homeowner asked for
  // a value in the last 30 days (never every agent on the roster).
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString()
  const [forms, ledger, configs, asked] = await Promise.all([
    readAll((from, to) => svc.from("lead_capture_forms").select("id, brokerage_id, agent_id, magnet_type, fields, settings").eq("is_active", true).order("id").range(from, to)),
    readAll((from, to) => svc.from("agent_action_ledger").select("id, brokerage_id, action, status, subject_id, created_at").in("action", Object.values(CAL_ACTIONS)).order("created_at", { ascending: false }).range(from, to)),
    readAll((from, to) => svc.from("home_value_page_configs").select("agent_id, brokerage_id, show_scheduler").order("id").range(from, to)),
    readAll((from, to) => svc.from("valuation_requests").select("agent_id, brokerage_id").gte("submitted_at", since).order("submitted_at", { ascending: false }).range(from, to)),
  ])
  if (forms.error || ledger.error || configs.error || asked.error) {
    out.errors.push(`could not check: ${forms.error ? `live magnets (${forms.error.message})` : ledger.error ? `the loop's own record (${ledger.error.message})` : `default home-value pages (${(configs.error ?? asked.error)!.message})`}`)
    return out
  }
  const { deliverableSpecFor } = await import("@/lib/lead-magnets/deliverable-asset")
  const { supervisorsOfAgent, loopStep, ringSeats } = await import("@/lib/kernel/appointment-noshow-autopilot")
  const watch = new Map<string, { brokerageId: string; pages: number }>()
  for (const f of (forms.data ?? []) as Array<{ brokerage_id: string; agent_id: string | null; magnet_type: string | null; fields: unknown; settings: Record<string, unknown> | null }>) {
    const needs = f.magnet_type === "home_valuation" || (f.magnet_type === "generic_form" && asksForAnAddress(f.fields)) || deliverableSpecFor(f.magnet_type, f.settings ?? null)?.kind === "valuation"
    if (!needs || !f.agent_id) continue
    watch.set(f.agent_id, { brokerageId: f.brokerage_id, pages: (watch.get(f.agent_id)?.pages ?? 0) + 1 })
  }
  const noScheduler = new Set<string>()
  for (const c of (configs.data ?? []) as Array<{ agent_id: string | null; brokerage_id: string; show_scheduler: boolean | null }>) {
    if (!c.agent_id) continue
    if (c.show_scheduler === false) noScheduler.add(c.agent_id)
    else if (!watch.has(c.agent_id)) watch.set(c.agent_id, { brokerageId: c.brokerage_id, pages: 1 })
  }
  for (const r of (asked.data ?? []) as Array<{ agent_id: string | null; brokerage_id: string }>) {
    if (r.agent_id && !watch.has(r.agent_id) && !noScheduler.has(r.agent_id)) watch.set(r.agent_id, { brokerageId: r.brokerage_id, pages: 1 })
  }
  // The latest step that LANDED per agent (a failed step is retried under its own key).
  const last = new Map<string, { id: string; action: string; created_at: string; brokerage_id: string }>()
  for (const r of (ledger.data ?? []) as Array<{ id: string; brokerage_id: string; action: string; status: string; subject_id: string; created_at: string }>) {
    if (r.status === "failed") continue
    const seen = last.get(r.subject_id)
    if (!seen || Date.parse(r.created_at) > Date.parse(seen.created_at)) last.set(r.subject_id, r)
  }
  for (const [agentId, r] of last) if (r.action !== CAL_ACTIONS.close && !watch.has(agentId)) watch.set(agentId, { brokerageId: r.brokerage_id, pages: 0 })

  for (const [agentId, w] of watch) {
    const { data, error } = await svc.from("agents").select("id, user_id, team_id, is_active").eq("id", agentId).eq("brokerage_id", w.brokerageId).maybeSingle()
    if (error) { out.errors.push(`could not check agent ${agentId}: ${error.message}`); continue }
    const agent = data as { user_id: string | null; team_id: string | null; is_active: boolean | null } | null
    if (!agent) continue
    out.checked++
    const prior = last.get(agentId)
    const open = !!prior && prior.action !== CAL_ACTIONS.close
    const read = w.pages > 0 ? await readable(agent.user_id, w.brokerageId) : true
    // Not knowing is neither broken nor fixed: no reconnect alert, no escalation, no close.
    if (read === "unchecked") { out.errors.push(`agent ${agentId}: we could not read the calendar — nothing was changed`); continue }
    const broken = read === false
    const base = { brokerageId: w.brokerageId, managerKey: "campaign_orchestrator", subject: { type: "agent", id: agentId }, reasonCode: "AGENT_SLA_BREACH" }
    const tell = (ids: string[], title: string, body: string, type = "calendar_reconnect_required") => ringSeats(svc, w.brokerageId, ids, { type, title, body, entityType: "agent", entityId: agentId })
    const own = agent.user_id ? [agent.user_id] : []
    const pages = `${w.pages} live home-value page${w.pages === 1 ? "" : "s"}`
    let step: { acted: boolean; ok: boolean; error?: string } | null = null
    let counter: "alerted" | "escalated" | "closed" | null = null
    if (broken && !open) {
      counter = "alerted"
      step = await loopStep(svc, { ...base, action: CAL_ACTIONS.alert, key: `calendar-broken:${agentId}:alert:${prior?.id ?? "first"}`, detail: { pages: w.pages } }, () =>
        tell(own, "Reconnect your calendar", `Your calendar can't be read, so homeowners are not being offered times on ${pages}. Reconnect it: ${CALENDAR_CONNECT_HREF}`))
    } else if (broken && prior!.action === CAL_ACTIONS.alert && now.getTime() - Date.parse(prior!.created_at) >= CALENDAR_ESCALATE_AFTER_HOURS * 3_600_000) {
      counter = "escalated"
      step = await loopStep(svc, { ...base, action: CAL_ACTIONS.escalate, key: `calendar-broken:${agentId}:escalate:${prior!.id}` }, async () => {
        const sup = await supervisorsOfAgent(svc, w.brokerageId, { id: agentId, userId: agent.user_id, teamId: agent.team_id })
        return sup.ok ? tell(sup.ids, "An agent's calendar is still disconnected", `More than ${CALENDAR_ESCALATE_AFTER_HOURS} hours: homeowners are not being offered times on ${pages}. Ask the agent to reconnect.`) : { ok: false, outcome: "no_supervisor", error: sup.error }
      })
    } else if (!broken && open) {
      counter = "closed"
      step = await loopStep(svc, { ...base, action: CAL_ACTIONS.close, key: `calendar-broken:${agentId}:close:${prior!.id}`, detail: { why: w.pages ? "reconnected" : "no_live_page" } }, async () => {
        if (!own.length) return { ok: true, outcome: "closed" }
        const { error: readErr } = await svc.from("notifications").update({ is_read: true }).eq("brokerage_id", w.brokerageId).eq("entity_id", agentId).eq("type", "calendar_reconnect_required")
        if (readErr) return { ok: false, outcome: "task_not_cleared", error: readErr.message }
        return w.pages ? tell(own, "Calendar reconnected", "Homeowners can book a time with you again.", "calendar_reconnected") : { ok: true, outcome: "closed_no_live_page" }
      })
    }
    if (step?.error) out.errors.push(`agent ${agentId}: ${step.error}`)
    else if (step?.acted && counter) out[counter]++
  }
  return out
}
