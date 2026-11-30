#!/usr/bin/env tsx
/**
 * scripts/wave157-m1-guard.ts — wave 157, lane 157M.1. THE SEVEN-DAY PRE-LISTING PRESELL: THE SCHEDULING CORE, DRIVEN.
 *
 * The survivor is the EXISTING listing.appointment_set chain (lib/workflow-orchestrator/chains/listing-appt-prep.ts) and its
 * planner (lib/listing-presentation/section-drip.ts planPresentationSections). Nothing here is a second funnel; every check
 * imports the product module and drives it. SIMULATED: the database is scripts/in-memory-supabase.ts; the lifecycle-event
 * core, the orchestrator dispatch, the engine's cancelRun, the postal-kit provider path and the lead converter are COUNTED
 * stubs installed with node:module registerHooks (no live database, no provider, no send, no charge).
 *
 * §A  THE ONE POLICY (lib/home-value/listing-appointment.ts decideListingAppointmentBooking) — seven FULL calendar days in the
 *     appointment's zone; the short-notice exception needs the agent's acknowledgment, the initiator and a reason; a
 *     seller-facing door can never grant it; slot suggestions favour eligible slots.            (F1, F4, W157-45)
 * §B  EVERY BOOKING / SCHEDULING / RESCHEDULING DOOR asks that policy — the door list is DERIVED from comment-stripped source
 *     (files that write a listing-appointment calendar row, fire the chain from a booking, or move one), with a control.
 * §C  THE PLANNER (the confirmed defect): a short runway is condensed and spaced, never every section on the booking instant;
 *     no appointment → the arbiter mode (no invented cadence); the four default chapter reels land on four sections.
 *                                                                                                 (F1, F4, W157-45)
 * §D  THE CHAIN'S START (driven on the in-memory client): one event / one run per booking from the agent calendar, the AI ISA
 *     and the seller's self-booking, with attribution; a prospect with NO listing row is prepared from the Contact/property;
 *     one with no property at all is TOLD to the agent, never silently dropped.                   (F1, F2, F10, W157-44)
 * §E  RESCHEDULE / CANCEL: a supersede-and-rebook moves the existing prep (no second event, run or CMA), only outstanding
 *     sections are re-planned and sent receipts are kept; a cancel withdraws outstanding sections and cancels the run; the
 *     postal kit re-reads the booking and the contact before any provider call.                    (F5, F6, W157-50)
 * §F  THE AI-ISA SELLER MILESTONE: an existing Contact is not converted or welcomed again; a too-soon request writes nothing.
 * §G  THE SAFETY NET: the per-tick ceiling never defers a booking into losing seven-day runway (ordered by proximity).
 * §H  F13 — one CMA per prep: the presentation step is handed step 1's CMA, never a second purchase; no CMA → no invented one.
 *
 * RED AT BASE: W157M_ROOT=<pre-wave tree> runs the same checks against 968ce599.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157M_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2)
const U_AGENT = u("a", 1), AG_A = u("e", 1)
const C_SELLER = u("1", 1), C_PROSPECT = u("1", 2), C_BARE = u("1", 3)
const L1 = u("4", 1)

// ── seams (installed BEFORE any product module loads) ─────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__M = { mem: null as MemClient | null, events: 0, runs: 0, cancelRuns: [] as string[], kitSends: 0, promotes: 0, welcomes: 0 }
G.__M.service = () => G.__M.mem
// The lifecycle-event core + the orchestrator's dispatch, COUNTED: the event row lands, and the orchestrator's one run keyed
// on it is recorded (workflow_runs.trigger_event_id = the event id) exactly as lib/orchestrator/internal.ts does.
G.__M.record = async (_svc: unknown, brokerageId: string, input: any) => {
  const m = G.__M.mem as MemClient
  const prior = (m.tables.lifecycle_events ?? []).find((r: Row) => r.brokerage_id === brokerageId && r.dedupe_key === input.dedupe_key)
  if (prior) return { ok: true, deduped: true, event: prior, dispatched: false }
  const ev = { id: `00000000-0000-4000-8157-${String(++G.__M.events).padStart(12, "0")}`, brokerage_id: brokerageId, event_type: input.event_type, dedupe_key: input.dedupe_key, metadata: input.payload, actor_user_id: input.user_id ?? null, created_at: new Date().toISOString() }
  ;(m.tables.lifecycle_events ??= []).push(ev)
  G.__M.runs++
  ;(m.tables.workflow_runs ??= []).push({ id: `00000000-0000-4000-8158-${String(G.__M.runs).padStart(12, "0")}`, chain_key: "listing-appt-prep", brokerage_id: brokerageId, trigger_event_id: ev.id, status: "running", started_at: new Date().toISOString(), metadata: input.payload })
  return { ok: true, deduped: false, event: ev, dispatched: true }
}
G.__M.cancelRun = async (runId: string) => {
  G.__M.cancelRuns.push(runId)
  const r = ((G.__M.mem as MemClient).tables.workflow_runs ?? []).find((x: Row) => x.id === runId)
  if (r) r.status = "cancelled"
  return { success: true, runId, status: "cancelled" }
}

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__M.service() }",
  "@/lib/events/lifecycle-event-core": "export const recordLifecycleEvent = (...a) => globalThis.__M.record(...a)",
  "@/lib/events/dispatcher-registry": "export function getRegisteredEventDispatcher(){ return async () => {} }",
  "@/lib/orchestrator/internal": "export async function orchestrateEvent(){}",
  "@/lib/workflow-orchestrator/engine": "export const cancelRun = (id, r) => globalThis.__M.cancelRun(id, r)",
  "@/lib/kernel/portal-value": "export async function pushPortalValueCard(){ return { pushed: false, reason: 'stub' } }",
  "@/lib/ai-isa/followup-arbiter": "export async function arbitrateSectionDelivery(){ return { deliver: true, holdUntil: null, rationale: 'stub', source: 'deterministic' } }",
  // The one-line address splitter (its real module carries the whole property rail) — a plain splitter, not under test.
  "@/lib/ai-isa/property-lookup-rail": "export function splitOneLineAddress(line){ const p = String(line).split(',').map(s => s.trim()); const m = /([A-Z]{2})\\s*(\\d{5})?$/.exec(p[p.length-1] || ''); return { street: p[0] || '', city: p.length > 2 ? p[1] : null, state: m ? m[1] : null, zip: m && m[2] ? m[2] : null } }",
  // THE POSTAL KIT'S PROVIDER PATH, COUNTED — the guard proves whether the chain REACHES it, never what it would mail.
  "@/lib/contacts/resolve-mailing-address": "export async function resolveMailingAddressForContact(){ return { street: '1 Main St', city: 'Austin', state: 'TX', zip: '78701', source: 'contact_verified' } }",
  "@/lib/direct-mail/piece-type": "export function routeMailFormat(){ return { ok: true, templates: { templateId: 'tmpl_stub' } } }",
  "@/lib/marketing/tracked-qr": "export async function mintTrackedQr(){ return null }",
  "@/lib/direct-mail/orchestrate-send": "export async function orchestrateRenderAndSend(){ globalThis.__M.kitSends++; return { success: true, messageId: 'lob_stub', rendered: true } }",
  "@/lib/kernel/agent-identity-resolver": "export async function resolveUserIdToAgentRecord(){ return null }; export async function resolveAgentRecordToUserId(id){ return id === '" + AG_A + "' ? '" + U_AGENT + "' : null }",
  // The AI-ISA milestone's collaborators (§F), COUNTED.
  "@/lib/contact-promotion/promote-lead-to-contact": "export async function promoteLeadToContactService(id){ globalThis.__M.promotes++; const l = (globalThis.__M.mem.tables.leads||[]).find(r => r.id === id); return l && l.contact_id ? { success: true, contactId: l.contact_id, message: 'already converted' } : { success: true, contactId: '" + C_SELLER + "', message: 'converted' } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(e){ if (e && e.event === 'contact_agent_assigned' || (e && String(e.event).toLowerCase().includes('agent_assigned'))) globalThis.__M.welcomes++; return {} }",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, q){ const r = await q; return !r.error }; export async function recordBestEffortLoss(){}",
  "@/lib/ai-isa/qualification-outcome-stamp": "export async function stampQualificationOutcome(){ return { ok: true } }",
}
// book-seller-appointment imports its scheduler RELATIVELY; the stub writes the calendar row the real one writes.
const RELATIVE_STUBS: Record<string, string> = {
  "./appointment-scheduler": "export async function scheduleISAAppointment(p){ const id = '00000000-0000-4000-8159-' + String(Date.now() % 1e12).padStart(12,'0'); (globalThis.__M.mem.tables.calendar_events ??= []).push({ id, brokerage_id: p.brokerageId, entity_type: 'contact', entity_id: p.contactId, event_type: p.eventType, status: 'scheduled', start_at: p.startAt.toISOString(), metadata: {}, agent_user_id: p.agentUserId, timezone_name: p.timezoneName }); return id }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (RELATIVE_STUBS[spec] !== undefined && String(ctx?.parentURL ?? "").includes("book-seller-appointment")) return { url: dataUrl(RELATIVE_STUBS[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <X,>(fn: () => Promise<X>): Promise<X> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive<X>(fn: () => Promise<X>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── TIME: every fixture is dated FROM THE RUN (no calendar-date fixture judged against the real clock). ───────────────────
const NOW = new Date()
const daysOut = (d: number, hourUtc = 15) => { const t = new Date(NOW.getTime() + d * 86_400_000); t.setUTCHours(hourUtc, 0, 0, 0); return t.toISOString() }

function world(extra: Record<string, Row[]> = {}): MemClient {
  return memSupabase({
    brokerages: [{ id: B1, state: "TX" }, { id: B2, state: "CA" }],
    users: [{ id: U_AGENT, brokerage_id: B1 }],
    agents: [{ id: AG_A, user_id: U_AGENT, brokerage_id: B1, team_id: null }],
    contacts: [
      { id: C_SELLER, brokerage_id: B1, contact_type: "seller", address: "742 Evergreen Ter", city: "Austin", state: "TX", zip_code: "78701", time_zone: "America/Chicago", direct_mail_opt_out: false, opted_out_at: null, first_name: "Sam", last_name: "Seller" },
      { id: C_PROSPECT, brokerage_id: B1, contact_type: null, address: null, city: null, state: null, zip_code: null, time_zone: null, direct_mail_opt_out: false, opted_out_at: null },
      { id: C_BARE, brokerage_id: B1, contact_type: "seller", address: null, city: null, state: null, zip_code: null, time_zone: null, direct_mail_opt_out: false, opted_out_at: null },
    ],
    valuation_requests: [{ contact_id: C_PROSPECT, brokerage_id: B1, property_address: "12 Oak Ln", city: "Austin", state: "TX", zip_code: "78702", bedrooms: 3, bathrooms: 2, square_feet: 1800, year_built: 1999, submitted_at: NOW.toISOString() }],
    listings: [], calendar_events: [], lifecycle_events: [], workflow_runs: [], listing_presentations: [], presentation_sections: [], notifications: [],
    leads: [], direct_mail_campaigns: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true })
}
const T = (t: string): Row[] => (G.__M.mem as MemClient).tables[t] ?? []
function fresh(extra: Record<string, Row[]> = {}) {
  G.__M.mem = world(extra)
  G.__M.events = 0; G.__M.runs = 0; G.__M.cancelRuns = []; G.__M.kitSends = 0; G.__M.promotes = 0; G.__M.welcomes = 0
}
const booking = (id: string, over: Row = {}): Row => ({ id, brokerage_id: B1, entity_type: "contact", entity_id: C_SELLER, event_type: "listing_appointment", status: "scheduled", start_at: daysOut(9), location: null, metadata: {}, agent_user_id: U_AGENT, timezone_name: null, ...over })

// ═══ §A — THE ONE POLICY ═════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA(policy: any) {
  section("§A · THE ONE LEAD-TIME POLICY — seven FULL calendar days, the appointment's zone, the agent's exception")
  const hasNew = typeof policy.decideListingAppointmentBooking === "function"
  // At base only earliestListingAppointmentAt existed (7 × 24 h, no zone): the adapter asks THAT, so each rule is judged the
  // same way against both trees.
  const ok = (start: string, now: Date, tz: string | null) =>
    hasNew ? policy.decideListingAppointmentBooking({ startAt: start, now, timeZone: tz }).ok === true : new Date(start) >= policy.earliestListingAppointmentAt(now)
  // A Monday 16:00 in New York, found from the run (the next Monday at least two weeks ahead).
  const mon = new Date(NOW.getTime() + 14 * 86_400_000); mon.setUTCHours(21, 0, 0, 0)
  while (new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(mon) !== "Mon") mon.setTime(mon.getTime() + 86_400_000)
  const plusH = (h: number) => new Date(mon.getTime() + h * 3_600_000).toISOString()
  check("F1 (positive) — an appointment eight days out is a normal booking", ok(plusH(8 * 24), mon, "America/New_York"))
  check("F1 (negative, red at base) — Monday 16:00 → next Monday 17:00 (7 × 24 h, but only SIX full days between) is REFUSED", !ok(plusH(7 * 24 + 1), mon, "America/New_York"))
  check("[control] the Tuesday after (seven full days between) is accepted", ok(plusH(7 * 24 + 18), mon, "America/New_York"))
  // ZONE: 01:00 UTC on day D0+8 is still the evening of D0+7 in Los Angeles — the appointment's REAL zone decides.
  const confirm = new Date(mon); confirm.setUTCHours(20, 0, 0, 0)
  const d8utc = new Date(Date.UTC(confirm.getUTCFullYear(), confirm.getUTCMonth(), confirm.getUTCDate() + 8, 1, 0, 0)).toISOString()
  check("ZONE (negative, red at base) — an instant on day+8 in UTC but day+7 in Los Angeles is REFUSED for a Los Angeles appointment", !ok(d8utc, confirm, "America/Los_Angeles"))
  check("[control] the same instant judged in UTC is accepted (the zone, not the instant, made the difference)", ok(d8utc, confirm, "UTC"))

  if (!hasNew) { check("F4 / W157-45 — the short-notice exception exists in the one policy (absent at base)", false, "decideListingAppointmentBooking not exported"); return }
  const three = plusH(3 * 24)
  const bare = policy.decideListingAppointmentBooking({ startAt: three, now: mon, timeZone: "America/New_York" })
  check("F4 (negative) — three days out with NO exception is refused, with words the agent can act on", bare.ok === false && bare.code === "short_notice_requires_exception" && /short-notice/i.test(bare.message), bare)
  const noSession = policy.decideListingAppointmentBooking({ startAt: three, now: mon, timeZone: "America/New_York", exception: { acknowledgedByUserId: null, initiatedBy: "seller", reason: "relocating for work" } })
  check("F4 (negative) — a body that claims the acknowledgment without a SESSION user cannot grant it", noSession.ok === false && noSession.code === "exception_incomplete")
  const noWhy = policy.decideListingAppointmentBooking({ startAt: three, now: mon, timeZone: "America/New_York", exception: { acknowledgedByUserId: U_AGENT, initiatedBy: "seller", reason: "" } })
  check("F4 (negative) — no reason → refused (who initiated it AND why are recorded, or nothing is)", noWhy.ok === false)
  const badWho = policy.decideListingAppointmentBooking({ startAt: three, now: mon, timeZone: "America/New_York", exception: { acknowledgedByUserId: U_AGENT, initiatedBy: "the model", reason: "it said so" } })
  check("F4 (negative) — an initiator outside the vocabulary (a model's invention) is refused", badWho.ok === false)
  const granted = policy.decideListingAppointmentBooking({ startAt: three, now: mon, timeZone: "America/New_York", exception: { acknowledgedByUserId: U_AGENT, initiatedBy: "seller", reason: "relocating for work" } })
  check("F4 (positive) — the agent's complete exception books it as short_notice, full programme NOT available, and says so", granted.ok === true && granted.mode === "short_notice" && granted.fullProgrammeAvailable === false && /not available/i.test(granted.notice ?? ""), granted)
  const stamp = granted.ok ? policy.listingAppointmentPolicyStamp(granted, mon, "agent_calendar") : {}
  check("F4 — the stamp records who acknowledged, who initiated and why, the zone and that the full programme is unavailable",
    stamp.mode === "short_notice" && stamp.full_programme_available === false && stamp.short_notice?.acknowledged_by_user_id === U_AGENT && stamp.short_notice?.initiated_by === "seller" && stamp.zone === "America/New_York")
  const sellerDoor = policy.decideListingAppointmentBooking({ startAt: three, now: mon, timeZone: "America/New_York", allowException: false, exception: { acknowledgedByUserId: U_AGENT, initiatedBy: "seller", reason: "relocating" } })
  check("F4 (negative) — a seller-facing door can never grant the exception, even handed one", sellerDoor.ok === false)
  const past = policy.decideListingAppointmentBooking({ startAt: new Date(mon.getTime() - 3_600_000).toISOString(), now: mon, timeZone: "UTC" })
  check("a time already past is refused", past.ok === false && past.code === "in_the_past")
  const ranked = policy.rankListingAppointmentSlots([{ s: plusH(48) }, { s: plusH(10 * 24) }, { s: plusH(9 * 24) }], (x: { s: string }) => x.s, { now: mon, timeZone: "America/New_York" })
  check("slot suggestions favour eligible 7+-full-day slots (eligible first, in time order; ineligible dropped)", ranked.length === 2 && ranked[0].s === plusH(9 * 24) && ranked.every((r: any) => r.sevenDayEligible))
  const keep = policy.rankListingAppointmentSlots([{ s: plusH(48) }, { s: plusH(9 * 24) }], (x: { s: string }) => x.s, { now: mon, timeZone: "America/New_York", keepIneligible: true })
  check("[control] an agent door may keep the ineligible slot — LAST, marked ineligible", keep.length === 2 && keep[1].sevenDayEligible === false)
}

// ═══ §B — THE DOORS, DERIVED FROM SOURCE ═════════════════════════════════════════════════════════════════════════════════
function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n.startsWith(".")) continue
    const p = join(dir, n)
    const st = statSync(p)
    if (st.isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(n)) out.push(p)
  }
  return out
}
/** A booking / scheduling / rescheduling DOOR of a listing appointment, judged on stripped source. */
function doorKind(src: string): string | null {
  // A WRITE THAT SETS WHEN OR WHAT: an insert/update of calendar_events whose payload names start_at or event_type — inline,
  // or through an update object the file fills (`calendarUpdates.start_at = …`). A status-only write (a no-show mark, a
  // deadline flag, a cancel) books nothing and moves nothing; the cancel path is held by §D/§E instead.
  const inlineWhenOrWhat = /\.from\(\s*["']calendar_events["']\s*\)\s*\.(insert|update)\(\s*\{[^;]*?\b(start_at|event_type)\b/.test(src)
  const objectWhenOrWhat = /\.from\(\s*["']calendar_events["']\s*\)\s*\.update\(\s*[A-Za-z_]\w*\s*\)/.test(src) && /\.\s*start_at\s*=|\bstart_at\s*:\s*updates\./.test(src)
  const listing = /["']listing_appointment["']|CalendarEventType\.LISTING_APPOINTMENT|canonicalCalendarEventType\(|spec\.eventType|eventType:\s*params\.eventType|event_type:\s*eventType/.test(src)
  const firesFromBooking = /fireListingAppointmentSetForBooking\(/.test(src)
  if ((inlineWhenOrWhat || objectWhenOrWhat) && listing) return "books/moves a listing-appointment row"
  if (firesFromBooking) return "starts prep from a booking"
  // A stage door that takes an appointment date from its caller and moves a listing to APPOINTMENT_SET.
  if (/toState:\s*["']APPOINTMENT_SET["']/.test(src) && /appointmentDate|appointment_date/.test(src) && /export async function/.test(src)) return "schedules a listing appointment stage"
  return null
}
const ASKS_POLICY = /decideListingAppointmentBooking\(/
// Doors that reach the policy through ONE named callee (the callee is itself checked to ask it).
const DELEGATES: Record<string, string> = {
  "app/actions/voice-assistant/helpers/command-executors.ts": "app/actions/seller-listing/execution-engine.ts",
  "lib/ai-isa/convert-seller-lead-on-intent.ts": "lib/ai-isa/book-seller-appointment.ts",
  "app/actions/portal-stream.ts": "lib/ai-isa/listing-appointment.ts",
}
// Not booking doors: they fire prep for a row ANOTHER door already judged (stated, with the reason).
const NOT_A_DOOR: Record<string, string> = {
  "app/api/cron/listing-presentation-prep/route.ts": "the safety net preps rows a booking door already wrote; the planner condenses an unstamped short one",
  "lib/workflow-orchestrator/chains/listing-appt-prep.ts": "the chain itself — it reads the door's stamp and evaluates the policy for an unstamped row",
  // Wave 157 (lane 157O.3, W157-40): the listing scheduler that lived in this file is RETIRED onto createAppointment (the agent
  // calendar door, which asks the policy). What remains here is advanceListingStage's prep start from the listing's EXISTING
  // booking (listings.appointment_event_id) — a row the booking door already judged; it books and moves nothing.
  "app/actions/listing-lifecycle.ts": "the stage pipeline starts prep from the listing's existing booking (appointment_event_id) — the booking door already judged it",
}
function sectionB() {
  section("§B · EVERY BOOKING / SCHEDULING / RESCHEDULING DOOR ASKS THE ONE POLICY (derived from stripped source)")
  const files = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "lib"))]
  const doors: Array<{ f: string; kind: string; asks: boolean; via?: string }> = []
  for (const abs of files) {
    const f = relative(ROOT, abs)
    const src = stripComments(readFileSync(abs, "utf8"))
    const kind = doorKind(src)
    if (!kind || NOT_A_DOOR[f]) continue
    // A calendar writer that only writes NON-listing kinds (demo, buyer) is excluded by the listing marker above.
    const via = DELEGATES[f]
    const asks = ASKS_POLICY.test(src) || (!!via && ASKS_POLICY.test(stripComments(raw(via))))
    doors.push({ f, kind, asks, via })
  }
  console.log(`  doors derived: ${doors.length} (exclusions stated: ${Object.keys(NOT_A_DOOR).join(", ")})`)
  for (const d of doors) console.log(`    ${d.asks ? "asks " : "MISSES"}  ${d.f} — ${d.kind}${d.via ? ` (via ${d.via})` : ""}`)
  // Wave 157 (lane 157O.3): the listing consult books through the agent calendar door (ai-calendar-management.ts) — the
  // lib/application/listing-lifecycle.ts scheduler is retired onto it (W157-40), so it is no longer a door of its own.
  const named = ["app/actions/ai-calendar-management.ts", "app/actions/home-value.ts", "lib/ai-isa/book-seller-appointment.ts", "lib/ai-isa/listing-appointment.ts", "app/actions/seller-listing/execution-engine.ts"]
  check("the derivation sees every door the brief names (agent calendar + reschedule, seller self-booking/report/portal, listing consult, AI-ISA milestone, AI-ISA/voice booking + confirm, the stage door)",
    named.every((n) => doors.some((d) => d.f === n)), doors.map((d) => d.f))
  const missing = doors.filter((d) => !d.asks)
  check("W157-45 / F4 (red at base) — every derived door asks decideListingAppointmentBooking (one policy, no private minimum)", missing.length === 0, missing.map((d) => d.f))
  const control = doorKind(stripComments(`await svc.from("calendar_events").insert({ event_type: "listing_appointment", start_at: x })`))
  check("[control] the door finder recognises a bare listing-appointment insert as a door, and it does not ask the policy",
    !!control && !ASKS_POLICY.test(`await svc.from("calendar_events").insert({ event_type: "listing_appointment" })`))
  check("[control] the door finder recognises a reschedule through an update object (`calendarUpdates.start_at = …`)",
    !!doorKind(`if (CalendarEventType.LISTING_APPOINTMENT) {} calendarUpdates.start_at = x; await s.from("calendar_events").update(calendarUpdates)`))
  check("[control] a status-only write (a no-show mark, a deadline flag) is NOT a booking door",
    doorKind(`await s.from("calendar_events").update({ status: "no_show" }); const t = "listing_appointment"`) === null &&
    doorKind(`await s.from('calendar_events').update({ deadline_notified: true }); CalendarEventType.LISTING_APPOINTMENT`) === null)
  // No private minimum survives: the old spellings (5-day stage floor, 7×24h arithmetic) are gone from the doors.
  const PRIVATE_MIN = /setDate\(.*?\+\s*5\s*\)|LISTING_APPOINTMENT_MIN_LEAD_DAYS\s*\*\s*24/
  const privateMin = doors.filter((d) => PRIVATE_MIN.test(stripComments(raw(d.f))))
  check("no door keeps a private minimum (the 5-day stage floor, a 7 × 24 h subtraction)", privateMin.length === 0, privateMin.map((d) => d.f))
  check("[control] the private-minimum finder sees the retired 5-day spelling", PRIVATE_MIN.test("minDate.setDate(minDate.getDate() + 5)"))
}

// ═══ §C — THE PLANNER ════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC(drip: any) {
  section("§C · THE PLANNER — spaced across the REAL runway, never every section on the booking instant")
  const now = new Date(NOW.getTime())
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000)
  const plan = (appt: Date | null) => drip.planPresentationSections({ presentationId: "p", brokerageId: B1, contactId: C_SELLER, appointmentAt: appt, now })
  const sched = (p: any[]) => p.filter((s) => (s.status ?? "scheduled") === "scheduled").map((s) => Date.parse(s.scheduled_for)).sort((a, b) => a - b)
  const onInstant = (p: any[]) => sched(p).filter((t) => Math.abs(t - now.getTime()) < 1000).length

  const eight = plan(at(8 * 24))
  const s8 = sched(eight)
  check("F1 — an eight-day booking plans seven scoped seller-safe sections, all scheduled, spread before appointment − buffer",
    eight.length === 7 && s8.length === 7 && s8.every((t: number, i: number) => i === 0 || t > s8[i - 1]) && s8[6] <= at(8 * 24 - 12).getTime() + 1000 && eight.every((s: any) => s.price_withheld === true))
  check("F1 — no section of an eight-day plan lands on the booking instant", onInstant(eight) === 0)

  const inBuffer = plan(at(10))
  check("W157-45 (negative, red at base) — an appointment inside the buffer does NOT make all seven due on the booking instant", onInstant(inBuffer) <= 1, { onInstant: onInstant(inBuffer) })
  const three = plan(at(72))
  const s3 = sched(three)
  check("F4 / W157-45 (red at base) — a three-day runway gets a SMALLER subset (< 7) at ≥ 12 h spacing, the first not at the booking instant",
    s3.length > 0 && s3.length < 7 && s3.every((t: number, i: number) => (i === 0 ? t - now.getTime() : t - s3[i - 1]) >= 12 * 3_600_000 - 1000), { scheduled: s3.length })
  const held = three.filter((s: any) => s.status === "pending")
  check("F4 — the sections the runway cannot carry are kept on the plan as 'pending' (never sent), each saying why",
    held.length === 7 - s3.length && held.every((s: any) => s.body?.plan?.state === "not_in_runway"))
  if (typeof drip.describeSectionRunway === "function") {
    const r = drip.describeSectionRunway({ appointmentAt: at(72), now })
    check("F4 — a condensed plan never reports a full programme", r.mode === "condensed" && r.fullProgramme === false)
    check("[control] an eight-day plan IS the full programme", drip.describeSectionRunway({ appointmentAt: at(8 * 24), now }).fullProgramme === true)
    check("the short-notice subset keeps who/what-to-expect/marketing first (useful before a meeting)", r.scheduledKeys[0] === "intro" && r.scheduledKeys.includes("process"))
  } else check("F4 — describeSectionRunway exists (absent at base)", false)
  const none = plan(null)
  check("NO appointment → every part due now for the delivery ARBITER (the retired 7-day fallback is not recreated)",
    none.length === 7 && none.every((s: any) => (s.status ?? "scheduled") === "scheduled" && Math.abs(Date.parse(s.scheduled_for) - now.getTime()) < 1000))
  const chapters = [
    { videoId: "v1", title: "Why I'm the Right Agent for You", focus: "credibility", chapterIndex: 0 },
    { videoId: "v2", title: "How I'll Price Your Home", focus: "pricing_strategy", chapterIndex: 1 },
    { videoId: "v3", title: "My Marketing Plan", focus: "marketing", chapterIndex: 2 },
    { videoId: "v4", title: "What to Expect at Our Appointment", focus: "expectations", chapterIndex: 3 },
  ]
  const mapped = drip.planChapterReelSections(chapters, drip.SECTION_SEQUENCE.map((s: any) => ({ section_key: s.key })))
  check("F1 — the four default chapter videos map to four DISTINCT canonical sections (no invented section)", new Set(mapped.map((m: any) => m.sectionKey)).size === 4 && mapped.every((m: any) => !m.isNewSection))
  const chainSrc = stripComments(raw("lib/workflow-orchestrator/chains/listing-appt-prep.ts"))
  check("F1 — the chain's DEFAULT_CHAPTERS are exactly those four focuses (source)", /DEFAULT_CHAPTERS\s*=\s*\[[\s\S]{0,400}credibility[\s\S]{0,200}pricing_strategy[\s\S]{0,200}marketing[\s\S]{0,200}expectations/.test(chainSrc))
}

// ═══ §D — THE CHAIN'S START ══════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD(chain: any) {
  section("§D · THE CHAIN'S START — one event, one run, correct attribution, the prospect with no listing row")
  const fire = (id: string, origin: string, extra: Row = {}) => drive(() => chain.fireListingAppointmentSetForBooking(G.__M.mem, { calendarEventId: id, origin, ...extra }))
  const E1 = u("c", 1)
  fresh({ calendar_events: [booking(E1, { metadata: { lead_time_policy: { mode: "standard", full_programme_available: true } } })] })
  const a = await fire(E1, "agent_calendar", { expectedBrokerageId: B1 })
  const b = await fire(E1, "agent_calendar", { expectedBrokerageId: B1 })
  check("F1 — an eight-day agent-calendar booking records ONE listing.appointment_set event and ONE run (a repeat is deduped)",
    a.r?.status === "started" && b.r?.status === "deduped" && T("lifecycle_events").length === 1 && T("workflow_runs").length === 1, { a: a.r?.status ?? a.threw, b: b.r?.status ?? b.threw, ev: T("lifecycle_events").length })
  const pay = T("lifecycle_events")[0]?.metadata ?? {}
  check("F1 — the event carries the booking, the seller, the agent, the origin and the presell programme the door decided",
    pay.appointment_id === E1 && pay.contact_id === C_SELLER && pay.agent_user_id === U_AGENT && pay.seller_prep?.origin === "agent_calendar" && pay.presell_programme?.mode === "standard", pay)
  const wrongTenant = await fire(E1, "agent_calendar", { expectedBrokerageId: B2 })
  check("[negative] another tenant's session cannot start (or re-start) this booking's prep", wrongTenant.r?.status === "refused" && T("lifecycle_events").length === 1)

  const E2 = u("c", 2), E3 = u("c", 3)
  fresh({ calendar_events: [booking(E2, { status: "scheduled" }), booking(E3, { entity_type: "agent", entity_id: AG_A, metadata: { contact_id: C_SELLER, agent_id: AG_A } })] })
  const isa = await fire(E2, "ai_isa_confirmed_booking", { expectedBrokerageId: B1 })
  const self = await fire(E3, "seller_self_booking", { expectedBrokerageId: B1 })
  const origins = T("lifecycle_events").map((e) => e.metadata?.seller_prep?.origin).sort()
  check("F2 — the AI-ISA booking and the seller's self-booking each start the SAME chain once, attributed to their own door",
    isa.r?.status === "started" && self.r?.status === "started" && T("workflow_runs").length === 2 && JSON.stringify(origins) === JSON.stringify(["ai_isa_confirmed_booking", "seller_self_booking"]), origins)
  check("F2 — an un-stamped booking is measured at the event and SAID so (never silently assumed a full programme)",
    T("lifecycle_events").every((e) => e.metadata?.presell_programme?.source === "evaluated_at_event" && e.metadata?.presell_programme?.mode === "standard"))

  const E4 = u("c", 4)
  fresh({ calendar_events: [booking(E4, { entity_id: C_PROSPECT })] })
  const prospect = await fire(E4, "seller_self_booking", { expectedBrokerageId: B1 })
  const pp = T("lifecycle_events")[0]?.metadata ?? {}
  check("W157-44 / F10 (positive) — a seller prospect with NO listing row is prepared from the Contact's own home-value request — no fake listing",
    prospect.r?.status === "started" && pp.listing_id === null && pp.property_data?.address === "12 Oak Ln" && pp.property_data?.state === "TX" && pp.seller_prep?.property_source === "valuation_request" && T("listings").length === 0, pp)
  const E5 = u("c", 5)
  fresh({ calendar_events: [booking(E5, { entity_id: C_BARE })] })
  const bare = await fire(E5, "agent_calendar", { expectedBrokerageId: B1 })
  const told = T("notifications").filter((n) => n.entity_id === E5 && n.user_id === U_AGENT)
  check("W157-44 (negative, red at base) — a seller with no property on file is NOT silently omitted: no run, and the agent is told what to add",
    bare.r?.status === "skipped" && T("workflow_runs").length === 0 && told.length === 1, { status: bare.r?.status, told: told.length })
  await fire(E5, "cron_safety_net")
  check("[control] the safety net re-trying the same booking does not repeat the notice", T("notifications").filter((n) => n.entity_id === E5).length === 1)

  const E6 = u("c", 6)
  fresh({ calendar_events: [booking(E6, { metadata: { cancelled: true } })] })
  const cancelledFlag = await fire(E6, "cron_safety_net")
  check("F6 (red at base) — a booking the calendar's cancel door flagged (metadata.cancelled) is NOT prepped by the safety net", cancelledFlag.r?.status === "skipped" && T("lifecycle_events").length === 0, cancelledFlag.r)
}

// ═══ §E — RESCHEDULE / CANCEL ════════════════════════════════════════════════════════════════════════════════════════════
async function sectionE(chain: any, drip: any) {
  section("§E · RESCHEDULE AND CANCEL — only outstanding parts move, receipts stay, no second CMA, no post-cancel postal order")
  const OLD = u("c", 11), NEW = u("c", 12), P1 = u("5", 1)
  const sec = (k: string, i: number, status: string, extra: Row = {}) => ({ id: u("6", i + 1), presentation_id: P1, brokerage_id: B1, contact_id: C_SELLER, section_key: k, section_order: i, title: k, body: { kind: k }, status, scheduled_for: new Date(NOW.getTime() + (i + 1) * 3_600_000).toISOString(), delivered_at: status === "delivered" ? NOW.toISOString() : null, channel: "both", ...extra })
  const keys = ["intro", "market", "credibility", "marketing", "process", "cma", "closing"]
  const seed = () => ({
    calendar_events: [booking(OLD, { status: "cancelled", start_at: daysOut(5) }), booking(NEW, { start_at: daysOut(12), metadata: { superseded_appointment_id: OLD } })],
    listing_presentations: [{ id: P1, brokerage_id: B1, contact_id: C_SELLER, appointment_id: OLD, appointment_at: daysOut(5) }],
    presentation_sections: keys.map((k, i) => sec(k, i, i < 2 ? "delivered" : "scheduled", i < 2 ? { body: { kind: k, email_delivery: { ok: true, message_id: `m${i}` } } } : {})),
    workflow_runs: [{ id: u("7", 1), chain_key: "listing-appt-prep", brokerage_id: B1, trigger_event_id: u("8", 1), status: "completed", metadata: { appointment_id: OLD } }],
  })
  fresh(seed())
  const before = JSON.stringify(T("presentation_sections").filter((s) => s.status === "delivered"))
  const res = await drive(() => chain.fireListingAppointmentSetForBooking(G.__M.mem, { calendarEventId: NEW, expectedBrokerageId: B1, origin: "ai_isa_confirmed_booking" }))
  check("F5 / W157-50 (negative, red at base) — a supersede-and-rebook records NO second event and starts NO second run (no second CMA)",
    T("lifecycle_events").length === 0 && T("workflow_runs").length === 1, { status: res.r?.status ?? res.threw, events: T("lifecycle_events").length, runs: T("workflow_runs").length })
  check("F5 (positive) — the existing presentation MOVES to the new booking", res.r?.status === "rescheduled" && T("listing_presentations")[0]?.appointment_id === NEW, res.r)
  check("F5 — already-sent sections and their email receipts are byte-identical", JSON.stringify(T("presentation_sections").filter((s) => s.status === "delivered")) === before)
  const out = T("presentation_sections").filter((s) => s.status !== "delivered")
  check("F5 — only the five outstanding sections were re-planned, onto the NEW runway (before the new appointment − buffer, after now)",
    res.r?.replanned === 5 && out.every((s) => Date.parse(s.scheduled_for) > NOW.getTime() && Date.parse(s.scheduled_for) <= Date.parse(daysOut(12)) - 12 * 3_600_000 + 1000), out.map((s) => s.scheduled_for))

  // The agent calendar's own reschedule door → the one handler.
  fresh(seed())
  ;(G.__M.mem as MemClient).tables.listing_presentations[0].appointment_id = NEW
  const moved = await drive(() => chain.handleListingAppointmentChanged(G.__M.mem, { brokerageId: B1, calendarEventId: NEW, change: "rescheduled" }))
  check("F5 — handleListingAppointmentChanged('rescheduled') re-plans outstanding parts only and buys/sends nothing (absent at base)",
    moved.r?.ok === true && moved.r?.replanned === 5 && moved.r?.preserved === 2 && T("lifecycle_events").length === 0 && G.__M.kitSends === 0, moved.r ?? moved.threw)
  const wrong = await drive(() => chain.handleListingAppointmentChanged(G.__M.mem, { brokerageId: B2, calendarEventId: NEW, change: "cancelled" }))
  check("[negative] another tenant cannot cancel this booking's drip", wrong.r?.ok === false && T("presentation_sections").every((s) => s.body?.plan?.state !== "withdrawn_cancelled"))

  // CANCEL
  fresh(seed())
  ;(G.__M.mem as MemClient).tables.listing_presentations[0].appointment_id = NEW
  ;(G.__M.mem as MemClient).tables.workflow_runs.push({ id: u("7", 2), chain_key: "listing-appt-prep", brokerage_id: B1, trigger_event_id: u("8", 2), status: "running", metadata: { appointment_id: NEW } })
  const c = await drive(() => chain.handleListingAppointmentChanged(G.__M.mem, { brokerageId: B1, calendarEventId: NEW, change: "cancelled", reason: "seller decided to wait" }))
  const due = T("presentation_sections").filter((s) => s.status === "scheduled")
  check("F6 / W157-50 — a cancellation leaves ZERO sections the drip would send ('scheduled'), withdrawn with the reason; sent ones kept",
    c.r?.ok === true && due.length === 0 && c.r?.withdrawn === 5 && T("presentation_sections").filter((s) => s.body?.plan?.state === "withdrawn_cancelled").every((s) => s.body.plan.reason === "seller decided to wait") && T("presentation_sections").filter((s) => s.status === "delivered").length === 2, c.r ?? c.threw)
  check("F6 — the in-flight prep run is cancelled (its later steps — renders, drip, postal kit — never run)", G.__M.cancelRuns.length === 1 && G.__M.cancelRuns[0] === u("7", 2))
  const again = await drive(() => chain.handleListingAppointmentChanged(G.__M.mem, { brokerageId: B1, calendarEventId: NEW, change: "rescheduled" }))
  check("F6 — a later reschedule does not resurrect a cancelled booking's withdrawn sections", again.r?.ok === true && T("presentation_sections").filter((s) => s.status === "scheduled").length === 0)

  // THE POSTAL KIT re-reads the booking and the contact before any provider call.
  const kit = chain.listingApptPrepChain.steps.find((s: any) => s.key === "send_pre_listing_kit")
  const kitCtx = (apptId: string) => ({ runId: "r", chainKey: "listing-appt-prep", brokerageId: B1, contactId: C_SELLER, agentUserId: U_AGENT, metadata: { appointment_id: apptId, appointment_date: daysOut(12), property_data: { address: "742 Evergreen Ter", city: "Austin" } }, previousStepOutputs: {} })
  fresh({ calendar_events: [booking(NEW, { start_at: daysOut(12), status: "cancelled" })] })
  const k1 = await drive(() => kit.handler(kitCtx(NEW)))
  check("F6 (negative, red at base) — a cancelled booking's run reaching the kit step places NO postal order", G.__M.kitSends === 0 && k1.r?.output?.skipped === true, k1.r ?? k1.threw)
  fresh({ calendar_events: [booking(NEW, { start_at: daysOut(12) })] })
  ;(G.__M.mem as MemClient).tables.contacts.find((x: Row) => x.id === C_SELLER)!.direct_mail_opt_out = true
  const k2 = await drive(() => kit.handler(kitCtx(NEW)))
  check("F6 (negative, red at base) — a Contact who opted out of direct mail gets NO postal order", G.__M.kitSends === 0 && k2.r?.output?.skipped === true, k2.r ?? k2.threw)
  fresh({ calendar_events: [booking(NEW, { start_at: daysOut(12) })] })
  const k3 = await drive(() => kit.handler(kitCtx(NEW)))
  check("[control] a live booking for a mailable Contact DOES reach the (stubbed) postal provider — the gate is not blind", G.__M.kitSends >= 1, k3.r ?? k3.threw)
  if (typeof drip.withdrawOutstandingSections !== "function") check("withdrawOutstandingSections exists (absent at base)", false)
}

// ═══ §F — THE AI-ISA SELLER MILESTONE ════════════════════════════════════════════════════════════════════════════════════
async function sectionF() {
  section("§F · THE AI-ISA SELLER MILESTONE — no double convert / welcome; a too-soon request writes nothing")
  const mod = await quiet(() => load("lib/ai-isa/book-seller-appointment.ts")).catch((e) => ({ __err: String(e) }))
  if ((mod as any).__err) { check("book-seller-appointment loads under the guard's seams", false, (mod as any).__err); return }
  const LEAD = u("9", 1)
  const run = (startAt: string) => drive(() => (mod as any).bookSellerListingAppointment({ brokerageId: B1, leadId: LEAD, agentId: AG_A, startAt: new Date(startAt), endAt: new Date(Date.parse(startAt) + 3_600_000), timezoneName: "America/Chicago", propertyData: { address: "742 Evergreen Ter", city: "Austin", state: "TX" } }))
  fresh({ leads: [{ id: LEAD, brokerage_id: B1, contact_id: C_SELLER, is_active: false, lifecycle_state: "converted", lead_stage: "qualified" }] })
  const ok = await run(daysOut(9))
  check("F2 — an existing Contact booked by the AI ISA eight+ days out: booked, ONE event, and NO second welcome",
    ok.r?.success === true && ok.r?.alreadyConverted === true && G.__M.welcomes === 0 && T("lifecycle_events").length === 1, { r: ok.r ?? ok.threw, welcomes: G.__M.welcomes })
  fresh({ leads: [{ id: LEAD, brokerage_id: B1, contact_id: C_SELLER, is_active: false, lifecycle_state: "converted", lead_stage: "qualified" }] })
  const soon = await run(daysOut(3))
  check("W157-45 (negative, red at base) — a three-day AI-ISA request is refused BEFORE anything is converted or written (the agent must take the exception)",
    soon.r?.success === false && G.__M.promotes === 0 && T("calendar_events").length === 0 && T("lifecycle_events").length === 0, { r: soon.r ?? soon.threw, promotes: G.__M.promotes, cal: T("calendar_events").length })
}

// ═══ §G — THE SAFETY NET'S CEILING ═══════════════════════════════════════════════════════════════════════════════════════
async function sectionG(chain: any) {
  section("§G · THE SAFETY NET — MAX_BUILDS_PER_TICK never defers a booking into losing runway (ordered by proximity)")
  const cron = stripComments(raw("app/api/cron/listing-presentation-prep/route.ts"))
  check("the net walks bookings in appointment-proximity order (start_at ascending)", /\.order\(\s*["']start_at["']\s*,\s*\{\s*ascending:\s*true\s*\}\s*\)/.test(cron))
  if (typeof chain.decideSafetyNetBudget !== "function") { check("decideSafetyNetBudget exists and the cron asks it (absent at base)", false); return }
  check("the cron asks decideSafetyNetBudget for every booking instead of a bare ceiling", /decideSafetyNetBudget\(/.test(cron) && !/if\s*\(\s*built\s*\+\s*started\s*>=\s*MAX_BUILDS_PER_TICK\s*\)/.test(cron))
  const d = (days: number, used: number) => chain.decideSafetyNetBudget({ startAt: daysOut(days), now: NOW, timeZone: "UTC", usedThisTick: used, ceiling: 25 })
  check("under the ceiling → build", d(5, 3) === "build")
  check("over the ceiling, 13 days out (still a full runway tomorrow) → defer", d(13, 25) === "defer")
  check("over the ceiling, 8 days out (tomorrow would cost the seller a day) → build NOW, over the ceiling", d(8, 25) === "build_over_ceiling")
  check("[control] over the ceiling, 3 days out → build now (never deferred toward the day before)", d(3, 25) === "build_over_ceiling")
}

// ═══ §H — F13: ONE CMA PER PREP ══════════════════════════════════════════════════════════════════════════════════════════
async function sectionH(chain: any) {
  section("§H · F13 — one CMA per prep; no CMA → none invented, never a second purchase")
  let cmaCalls = 0
  const seen: any[] = []
  chain.setListingApptPrepExecutors({
    generateCMA: async () => { cmaCalls++; return { success: true, id: "cma1", valuation: { estimatedValueLow: 400000, estimatedValue: 420000, estimatedValueHigh: 440000, confidenceScore: 0.62, narrative: "n" } } },
    generatePresentation: async (a: any) => { seen.push(a); return { success: true, presentationId: u("5", 9), chapters: [] } },
    generateChapterVideos: async () => ({ success: true, videoIds: [], chapterTitles: [] }),
  })
  const step = (k: string) => chain.listingApptPrepChain.steps.find((s: any) => s.key === k)
  const ctx: any = { runId: "r", chainKey: "listing-appt-prep", brokerageId: B1, contactId: C_SELLER, agentUserId: U_AGENT, listingId: null, metadata: { appointment_id: u("c", 21), appointment_date: daysOut(9), property_data: { address: "742 Evergreen Ter", city: "Austin", state: "TX", zip: "78701" } }, previousStepOutputs: {} }
  fresh()
  const s1 = await drive(() => step("generate_cma").handler(ctx))
  ctx.previousStepOutputs.generate_cma = s1.r?.output
  await drive(() => step("generate_presentation").handler(ctx))
  check("F13 — the presentation step is handed step 1's CMA (low/mid/high + 0..1 confidence) and buys none of its own", cmaCalls === 1 && seen[0]?.cma?.estimatedValueMid === 420000 && seen[0]?.cma?.confidenceScore === 0.62, { cmaCalls, cma: seen[0]?.cma })
  ctx.previousStepOutputs.generate_cma = { cmaId: null, valuation: null }
  seen.length = 0
  await drive(() => step("generate_presentation").handler(ctx))
  check("F13 — with no verified CMA (no provider key → no valuation) the presentation is NOT handed an invented one", seen.length === 1 && seen[0]?.cma === undefined)
  chain.setListingApptPrepExecutors(null)
}

// ═══ RUN ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function main() {
  console.log(`wave157-m1-guard — tree: ${ROOT}`)
  const policy = await quiet(() => load("lib/home-value/listing-appointment.ts"))
  const drip = await quiet(() => load("lib/listing-presentation/section-drip.ts"))
  const chain = await quiet(() => load("lib/workflow-orchestrator/chains/listing-appt-prep.ts"))
  G.__M.mem = world()
  await sectionA(policy)
  sectionB()
  await sectionC(drip)
  await sectionD(chain)
  await sectionE(chain, drip)
  await sectionF()
  await sectionG(chain)
  await sectionH(chain)
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE157_M1_PASS" : "WAVE157_M1_FAIL")
  if (failed) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log(`BLIND SPOTS:
  · SIMULATED: in-memory database; the lifecycle-event core + orchestrator dispatch, cancelRun, the postal provider path and the
    lead converter are counted stubs. The engine's step loop is not driven end to end here (test:listing-appt-prep does, live-gated).
  · §B judges doors by FILE on stripped source: a file that asks the policy once is assumed to ask it on every listing write it
    makes; a door reached only through an RPC, a DB trigger or a raw SQL string is invisible. Exclusions are printed above.
  · The agent calendar door (createAppointment / updateAppointment / cancelAppointment) and the seller self-booking door are
    source-derived here, not driven (their module graphs carry the AI SDK and the contact pipeline); the policy they ask is driven in §A.
  · The zone of a booking with no recorded zone is the property's / brokerage's state (lib/fatigue/after-hours.ts), else UTC —
    said on the stamp (zone_source), never silent. A multi-zone state is judged in its principal zone.
  · F13's no-key FALLBACK inside the CMA engine (cached/local facts, missing-field honesty) is M.2's printable-kit surface and is
    not driven here; only the no-double-purchase and no-invented-CMA hand-off is.
  · Sending (deliverDueSections), release approval, renders and engagement are lane M.3's; this guard proves only what is PLANNED.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
