#!/usr/bin/env tsx
/**
 * scripts/wave160-f6-guard.ts — wave 160 lane F6: homeowner, seller and buyer truth; texting registration; home-value booking
 * and the two booking loops.
 *
 *   a  a home's value is a stored estimate or nothing (the annual report no longer compounds 4% a year)
 *   b  a visitor's words are not forwarded to the seller
 *   c  a contingency deadline is never assumed
 *   d  listing appointments: one agent, their own calendar, no double booking
 *   e  texting registration: one filing at a time, no stale save, a failed campaign re-filed only by a person, every number
 *      pooled or said to be waiting, a mock that writes nothing (and a real run that does)
 *   f  private listing terms are never voiced
 *   g  an inferred life event says it is unconfirmed
 *   h  only an IDX activity that says "saved" is recorded as a save
 *   i  an unconfirmed booking is reminded, escalated, released and told
 *   j  a broken calendar behind a home-value page is pushed, escalated and closed
 *   k  no home-value page without a readable calendar; the m1603 index
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=6144 npx tsx scripts/wave160-f6-guard.ts
 * Red at base:  F6_ROOT=<a 7bdd21065 tree> npx tsx scripts/wave160-f6-guard.ts   (every section has checks that fail there)
 * Then each key check is mutated (the calendar gate, the gate order, seller truth, the report's address match, the claim on
 * saves, the check on a post-POST save, the unique booking rule) and its section must go red; the source is restored.
 * Harness: node module hooks and an in-memory PostgREST-shaped fake. No network, database, send or charge. Evidence: SIMULATED.
 * BLIND SPOTS: the fake is not Postgres (no RLS, no triggers; only the two unique rules below are enforced); no provider was called;
 * cards and pages are read as source, not rendered.
 */
import { registerHooks } from "node:module"
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { readFileSync, existsSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.F6_ROOT || process.cwd()
/** The booking index's columns AS THE MIGRATION WRITES THEM: the fake enforces the unique rule m1603 will, or none. */
const M1603 = "supabase/migrations/m1603-one-live-listing-appointment-per-entity-and-start.sql"
const BOOKING_KEY: string[] = (() => { const p = join(ROOT, M1603); const m = existsSync(p) ? readFileSync(p, "utf8").match(/^\s*on public\.calendar_events \(([^)]+)\)/m) : null; return m ? m[1]!.split(",").map((c) => c.trim()) : [] })()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 300)}`}`) }
}
const code = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }

// ── the fake database ────────────────────────────────────────────────────────────────────────────────────────────────────
type Row = Record<string, any>
const G = globalThis as any
G.__F6 = { sent: [] as any[], notices: [] as any[] }
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
const at = (row: Row, col: string) => col.split(/->>?/).reduce<any>((v, k) => (v == null ? v : v[k]), row)
/** The partial index's predicate AS WRITTEN, with Postgres's NULL rule: `status <> 'cancelled'` leaves a blank status out. */
const INDEX_SQL = existsSync(join(ROOT, M1603)) ? readFileSync(join(ROOT, M1603), "utf8").replace(/--.*$/gm, "") : ""
let BLANK_IS_LIVE = /status is distinct from 'cancelled'/i.test(INDEX_SQL)
const indexed = (status: unknown) => (status == null ? BLANK_IS_LIVE : status !== "cancelled")
function fakeDb(seed: Record<string, Row[]> = {}) {
  const t: Record<string, Row[]> = clone(seed)
  const writes: Array<{ table: string; op: string; row: any }> = []
  const fail: Record<string, string> = {}
  let n = 0
  const unique = (table: string, row: Row, rows: Row[]) => {
    if (table === "calendar_events" && row.event_type === "listing_appointment" && indexed(row.status))
      return BOOKING_KEY.length > 0 && BOOKING_KEY.every((c) => row[c] != null) && rows.some((r) => r.event_type === "listing_appointment" && indexed(r.status) && BOOKING_KEY.every((c) => r[c] === row[c]))
    if (table === "agent_action_ledger" && row.idempotency_key) return rows.some((r) => r.idempotency_key === row.idempotency_key && r.brokerage_id === row.brokerage_id)
    return false
  }
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = []
    let op = "select", payload: any = null, one: "maybe" | "single" | null = null, returning = false, head = false, lim = Infinity, off = 0, conflict = ""
    const orders: Array<[string, boolean]> = []
    const q: any = {
      select: (_c?: string, o?: { head?: boolean }) => { if (op === "select") head = !!o?.head; else returning = true; return q },
      insert: (p: any) => { op = "insert"; payload = p; return q },
      upsert: (p: any, o?: { onConflict?: string }) => { op = "upsert"; payload = p; conflict = o?.onConflict ?? "id"; return q },
      update: (p: any) => { op = "update"; payload = p; return q },
      delete: () => { op = "delete"; return q },
      eq: (c: string, v: any) => (filters.push((r) => at(r, c) === v), q),
      neq: (c: string, v: any) => (filters.push((r) => at(r, c) !== v), q),
      in: (c: string, v: any[]) => (filters.push((r) => v.includes(at(r, c))), q),
      is: (c: string, v: any) => (filters.push((r) => (at(r, c) ?? null) === v), q),
      not: (c: string, o: string, v: any) => (filters.push((r) => (o === "is" ? (at(r, c) ?? null) !== v : o === "in" ? !String(v).replace(/[()"]/g, "").split(",").includes(String(at(r, c))) : at(r, c) !== v)), q),
      gt: (c: string, v: any) => (filters.push((r) => at(r, c) > v), q),
      gte: (c: string, v: any) => (filters.push((r) => at(r, c) >= v), q),
      lt: (c: string, v: any) => (filters.push((r) => at(r, c) < v), q),
      lte: (c: string, v: any) => (filters.push((r) => at(r, c) <= v), q),
      ilike: (c: string, v: string) => { const re = new RegExp("^" + v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", "i"); filters.push((r) => re.test(String(at(r, c) ?? ""))); return q },
      or: () => q, contains: () => q, filter: () => q,
      order: (c: string, o?: { ascending?: boolean }) => (orders.push([c, o?.ascending !== false]), q),
      limit: (v: number) => ((lim = v), q),
      range: (a: number, b: number) => ((off = a), (lim = b - a + 1), q),
      maybeSingle: () => ((one = "maybe"), q),
      single: () => ((one = "single"), q),
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    }
    const run = () => {
      if (fail[`${table}:${op}`] || (op === "select" && fail[table])) return { data: null, error: { message: fail[`${table}:${op}`] ?? fail[table], code: "XX000" }, count: null }
      const rows = (t[table] ??= [])
      let out: Row[]
      if (op === "insert" || op === "upsert") {
        out = []
        for (const p of Array.isArray(payload) ? payload : [payload]) {
          const hit = op === "upsert" ? rows.find((r) => conflict.split(",").every((c) => r[c.trim()] === p[c.trim()])) : undefined
          if (hit) { Object.assign(hit, clone(p)); out.push(hit); writes.push({ table, op, row: clone(p) }); continue }
          const row = { id: `${table}-${++n}`, created_at: new Date().toISOString(), ...clone(p) }
          if (unique(table, row, rows)) return { data: null, error: { message: "duplicate key value violates unique constraint", code: "23505" } }
          rows.push(row); out.push(row); writes.push({ table, op, row: clone(row) })
        }
      } else {
        out = rows.filter((r) => filters.every((f) => f(r)))
        if (op === "update") for (const r of out) { Object.assign(r, clone(payload)); writes.push({ table, op, row: clone(r) }) }
        if (op === "delete") { t[table] = rows.filter((r) => !out.includes(r)); for (const r of out) writes.push({ table, op, row: clone(r) }) }
      }
      for (const [c, asc] of [...orders].reverse()) out = [...out].sort((a, b) => (at(a, c) > at(b, c) ? 1 : at(a, c) < at(b, c) ? -1 : 0) * (asc ? 1 : -1))
      const count = out.length
      out = out.slice(off, off + Math.min(lim, out.length))
      const data: any = head ? null : one ? (out[0] ? clone(out[0]) : null) : op !== "select" && !returning ? null : clone(out)
      return { data, error: one === "single" && !out[0] ? { message: "no rows", code: "PGRST116" } : null, count }
    }
    return q
  }
  return { from, rpc: async () => ({ data: null, error: null }), t, writes, fail }
}
const use = (seed: Record<string, Row[]> = {}) => { const db = fakeDb(seed); G.__F6 = { db, sent: [], notices: [] }; return db }

// ── module seams ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const S = "globalThis.__F6"
const BY_SPEC: Record<string, string> = {
  "@/lib/avm/provider-chain": `export function computeEquityRatio(){ return null }; export function parseLengthOfResidence(){ return null }; export async function requestPropertyValuation(r){ (${S}.avm ??= []).push(r); const v = ${S}.valuation ?? null; return { valuation: v, rentcastMiss: v ? null : "no key", overBudget: false, providersTried: [], skipped: v ? [] : [{ provider: "rentcast", reason: "no sandbox key" }], costUsd: 0 } }`,
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  "next/headers": "export async function headers(){ return { get(k){ return k === 'x-forwarded-for' ? 'ip-' + Math.random() : null } } }; export async function cookies(){ return { get(){}, getAll(){ return [] } } }",
  "@/lib/providers/calendar/personal-calendar": `export async function getBusyViaPersonal(){ const c = ${S}.cal; if (c === "throw") throw new Error("credential read refused"); return c === undefined ? { success: true, busy: [] } : c }; export async function hasPersonalCalendar(){ return true }; export async function graphShowAsFor(){ return null }; export async function createEventViaPersonal(){ return null }; export async function getAvailabilityViaPersonal(){ return null }; export async function updateEventViaPersonal(){ return null }; export async function deleteEventViaPersonal(){ return null }`,
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(a){ (${S}.connector ??= []).push({ method: a.method, path: a.path }); return { ok: true, status: 200, data: { sid: "BUX", status: "compliant", results: [] } } }; export async function loadProviderHealth(){ return null }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/providers/dispatch": `export async function dispatchEmail(a){ ${S}.sent.push(a); return { success: true, providerKey: "stub" } }; export async function dispatchSms(a){ ${S}.sent.push(a); return { success: true } }`,
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec.startsWith("@/")) for (const ext of [".ts", ".tsx", "/index.ts", ""]) { const p = join(ROOT, spec.slice(2) + ext); if (existsSync(p) && /\.[tj]sx?$/.test(p)) return next(pathToFileURL(p).href, ctx) }
    return next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }

// ── sections ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const B = "brokerage-a"

async function sectionA() {
  console.log("\n[a] a home's value is a stored estimate or nothing")
  const mod = await load("lib/marketing/annual-home-value-report.ts")
  const closed = new Date(); closed.setFullYear(closed.getFullYear() - 2)
  const world = (estimates: Row[]) => ({
    transactions: [{ id: "tx1", brokerage_id: B, agent_id: null, close_date: closed.toISOString().slice(0, 10) + "T12:00:00Z", status: "closed", buyer_contact_id: "c1", property_address: "12 Harbor Lane", purchase_price: 400000 }],
    contacts: [{ id: "c1", brokerage_id: B, first_name: "Dana", last_name: "Reyes", email: "dana@example.test", agent_id: null }],
    brokerages: [{ id: B, name: "Harbour & Co.", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13): the report is held without a logo; control below */ }], home_value_estimates: estimates,
  })
  const none = use(world([]))
  await mod.generateAnnualHomeValueReportsCronTick()
  check("no stored estimate → no email and no value on any touchpoint (was purchase price × 1.04^years)", G.__F6.sent.length === 0 && !(none.t.lifetime_customer_touchpoints ?? []).some((r) => r.engagement_data?.currentEstimatedValue), { sent: G.__F6.sent.length, t: none.t.lifetime_customer_touchpoints })
  const stored = (o: Row = {}) => ({ id: "e1", contact_id: "c1", brokerage_id: B, property_address: "12 Harbor Lane", methodology: "ai_cma", estimated_value_low: 440000, estimated_value_mid: 470000, estimated_value_high: 500000, generated_at: new Date().toISOString(), ...o })
  for (const [label, row] of [["a four-year-old flat-rate figure", stored({ methodology: "sqft_regional_average", generated_at: "2022-01-01T00:00:00Z" })], ["a fresh flat-rate figure", stored({ methodology: "sqft_regional_average" })], ["a comparable-sales figure 45 days old", stored({ generated_at: new Date(Date.now() - 45 * 86_400_000).toISOString() })], ["an estimate for another address", stored({ property_address: "99 Other Road" })]] as const) {
    const db = use(world([row]))
    await mod.generateAnnualHomeValueReportsCronTick()
    check(`${label} is never emailed`, G.__F6.sent.length === 0 && !(db.t.lifetime_customer_touchpoints ?? []).some((r) => r.engagement_data?.currentEstimatedValue), G.__F6.sent)
  }
  const fresh = use(world([stored({ methodology: "sqft_regional_average" })])); G.__F6.valuation = { value: 512000, rangeLow: 490000, rangeHigh: 530000, confidence: 0.8, source: "rentcast", fetchedAt: new Date().toISOString() }
  await mod.generateAnnualHomeValueReportsCronTick()
  const mail = `${G.__F6.sent[0]?.subject} ${G.__F6.sent[0]?.html}`
  check("a fresh valuation through the chain is asked for and is the figure sent", G.__F6.avm?.[0]?.systemSource === "annual_home_value_report" && fresh.t.lifetime_customer_touchpoints?.[0]?.engagement_data?.currentEstimatedValue === 512000, { avm: G.__F6.avm, t: fresh.t.lifetime_customer_touchpoints })
  check("the email calls it an automated model's estimate with its date, never \"worth approximately\"", /automated model estimates your home at \$512,000/i.test(mail) && /Estimate dated [A-Z][a-z]+ \d{1,2}, \d{4}/.test(mail) && !/worth approximately|home is worth/i.test(mail) && !/Based on 0 comparable/.test(mail), mail.slice(0, 200))
  // FIXTURE MOVED (OI-W160-13) control: the same fresh figure with no logo on file is held, and nothing is sent.
  const bare = world([stored({ methodology: "sqft_regional_average" })]); delete (bare.brokerages[0] as Row).logo_url; use(bare)
  await mod.generateAnnualHomeValueReportsCronTick()
  check("[control] with no logo on file the report is held, not sent", G.__F6.sent.length === 0, G.__F6.sent)
  const some = use(world([stored()]))
  await mod.generateAnnualHomeValueReportsCronTick()
  check("[control] with a stored estimate the report carries exactly that figure", (some.t.lifetime_customer_touchpoints ?? [])[0]?.engagement_data?.currentEstimatedValue === 470000 && G.__F6.sent.length === 1, some.t.lifetime_customer_touchpoints)
}

async function sectionB() {
  console.log("\n[b] a visitor's words are not forwarded to the seller")
  const mod = await load("lib/portal/resolve-seller-context.ts")
  const db = use({
    showings: [{ id: "s1", listing_id: "l1", scheduled_at: "2026-12-01T10:00:00Z" }],
    showing_feedback: [{ id: "f1", showing_id: "s1", specific_concerns: "too close to the church", additional_notes: "buyer is divorcing", buyer_favorite_features: "kitchen", ai_summary: "private", sentiment_score: 0.8, price_opinion: "priced_right", created_at: "2026-12-01" }],
  })
  const r = await mod.readRecentFeedback(db, "l1", 3)
  const s = JSON.stringify(r.feedback)
  check("the seller's feedback read carries no free text", r.feedback.length === 1 && !/church|divorcing|kitchen|private/.test(s), s)
  check("[control] ratings and fixed verdicts still travel", r.feedback[0]?.sentiment_score === 0.8 && r.feedback[0]?.price_opinion === "priced_right", s)
  const pulse = code("lib/kernel/client-pulse.ts")
  check("the weekly seller pulse is handed no snippet", /feedbackSnippet: null,\s*socialPosts: socialCount/.test(pulse.replace(/\n\s*/g, " ")) && !/feedbackSnippet: showRows/.test(pulse))
}

async function sectionC() {
  console.log("\n[c] a contingency deadline is never assumed")
  const mod = await load("lib/transactions/contingency-deadlines.ts")
  const world = () => ({ transactions: [{ id: "tx1", brokerage_id: B, contract_date: "2026-12-01", agent_id: "a1" }], offers: [{ id: "o1", transaction_id: "tx1", contingencies: ["home_sale", "Title Review", "inspection"] }],
    agents: [{ id: "a1", brokerage_id: B, user_id: null, is_active: true }] }) // FIXTURE MOVED (integration): the task holder is verified on file (TR2c)
  const db = use(world())
  const r1 = await mod.ensureContingencyDeadlines(db, { transactionId: "tx1", brokerageId: B })
  const r2 = await mod.ensureContingencyDeadlines(db, { transactionId: "tx1", brokerageId: B })
  check("no deadline row is invented", (db.t.transaction_deadlines ?? []).length === 0, db.t.transaction_deadlines)
  check("one task names the deadlines NOT SET, once across two runs", (db.t.tasks ?? []).length === 1 && /NOT SET: home sale, title review/.test(db.t.tasks[0].title) && r1.taskRaised === true && !r2.taskRaised, db.t.tasks)
  // stricter assertion (integration, TR2c): a deal with nobody to hold the task writes none and says so.
  const none = use({ ...world(), agents: [], users: [] })
  const { taskAssignee } = await load("lib/notifications/brokerage-admins.ts")
  const unheld = await mod.ensureContingencyDeadlines(none, { transactionId: "tx1", brokerageId: B, assignee: (preferred: string | null, title: string) => taskAssignee(none, B, { preferred, title, flow: "f6", notify: false }) })
  check("the offer bridge hands the task-holder resolver in", /ensureContingencyDeadlines\(supabase, \{[^\n]*assignee: \(preferred, title\) => taskAssignee\(/.test(code("lib/transactions/offer-bridge.ts")))
  check("with nobody to hold it no task is written and the run says unread", (none.t.tasks ?? []).length === 0 && unheld.taskRaised === false && !!unheld.unread, { unheld, tasks: none.t.tasks })
  const bad = use(world()); bad.fail.offers = "permission denied"
  const r3 = await mod.ensureContingencyDeadlines(bad, { transactionId: "tx1", brokerageId: B })
  check("a refused offer read is `unread`, never \"nothing to set\"", r3.unread === "permission denied", r3)
}

async function sectionD() {
  console.log("\n[d] listing appointments: one agent, their own calendar, no double booking")
  const mod = await load("app/actions/home-value.ts")
  if (mod.__err) { check("home-value actions load", false, mod.__err); return }
  const world = () => ({
    brokerages: [{ id: B, state: "TX" }],
    agents: [{ id: "a1", brokerage_id: B, user_id: "u1", is_active: true, phone_mobile: "+15555550100", users: { first_name: "Sam", last_name: "Ortiz", email: "sam@example.test" } }],
    contacts: [{ id: "c1", brokerage_id: B, first_name: "Dana", last_name: "Reyes" }],
    valuation_requests: [{ id: "r1", brokerage_id: B, contact_id: "c1", agent_id: "a1", property_address: "12 Harbor Lane", submitted_at: "2026-12-01" }],
    users: [{ id: "lead-desk", brokerage_id: B, user_type: "broker" }],
  })
  const notices = (db: any) => (db.t.notifications ?? []) as Row[]
  use(world())
  const ok = await mod.getListingAppointmentSlots(B, "r1")
  const slots = ok.agents?.[0]?.slots ?? []
  check("[control] a readable calendar offers the request's agent's times", ok.success === true && ok.agents.length === 1 && slots.length > 0, ok)
  check("…and nothing returned names an email, a phone or a user id", !/example\.test|5555550100|"u1"/.test(JSON.stringify(ok)))
  use(world())
  const stranger = await mod.getListingAppointmentSlots(B, "not-a-request")
  check("a brokerage id with no request of its own lists nobody", stranger.success === false && !stranger.agents, stranger)
  const book = (startAt: string) => mod.scheduleSellerListingAppointment({ contactId: "c1", agentId: "a1", brokerageId: B, startAt, endAt: new Date(Date.parse(startAt) + 3_600_000).toISOString(), propertyAddress: "POSTED WORDS", contactName: "POSTED NAME" })
  for (const [label, cal] of [["not connected", null], ["a failed read", { success: false, error: "503" }], ["a thrown read", "throw"]] as const) {
    const db = use(world()); G.__F6.cal = cal
    const list = await mod.getListingAppointmentSlots(B, "r1")
    await mod.getListingAppointmentSlots(B, "r1")
    const tried = await book(slots[0]?.startAt ?? new Date(Date.now() + 20 * 86_400_000).toISOString())
    check(`calendar ${label}: no times, no booking, the homeowner is told who will reach out`, list.success === false && /Sam will reach out/.test(list.error) && tried.success === false && (db.t.calendar_events ?? []).length === 0, { list, tried })
    check(`calendar ${label}: the agent is told once that day, not per click`, notices(db).filter((n) => n.type === "calendar_unreadable").length === 1, notices(db))
  }
  const db = use(world())
  const first = await book(slots[0].startAt)
  const again = await book(slots[0].startAt)
  const half = await book(new Date(Date.parse(slots[0].startAt) + 1_800_000).toISOString())
  const ev = (db.t.calendar_events ?? [])[0]
  check("[control] an offered time books once", first.success === true && db.t.calendar_events.length === 1, first)
  check("the same hour and a half-hour across it are both refused", again.success === false && half.success === false && db.t.calendar_events.length === 1, { again, half })
  check("the record's name and address are stamped, not the posted words", ev?.metadata?.contact_name === "Dana Reyes" && ev?.metadata?.property_address === "12 Harbor Lane", ev?.metadata)
  use(world()); G.__F6.cal = { success: true, busy: [{ start: Date.parse(slots[0].startAt), end: Date.parse(slots[0].endAt) }] }
  const busy = await mod.getListingAppointmentSlots(B, "r1")
  const taken = await book(slots[0].startAt)
  check("an external busy hour is neither offered nor bookable", busy.success === true && busy.agents[0].slots.every((x: any) => x.startAt !== slots[0].startAt) && taken.success === false, taken)
  const two = world(); two.agents.push({ id: "a2", brokerage_id: B, user_id: "u2", is_active: true, users: { first_name: "Lee" } } as any)
  const dbt = use(two)
  const other = await mod.scheduleSellerListingAppointment({ contactId: "c1", agentId: "a2", brokerageId: B, requestId: "r1", startAt: slots[0].startAt, endAt: slots[0].endAt, propertyAddress: "x", contactName: "x" })
  check("another active agent of the brokerage cannot be booked: only the request's assigned agent", other.success === false && (dbt.t.calendar_events ?? []).length === 0, other)
  const dbn = use(world()); G.__F6.cal = null
  await mod.getListingAppointmentSlots(B, "r1")
  check("the calendar notice names the homeowner who is waiting", notices(dbn).some((n) => n.type === "calendar_unreadable" && /Dana Reyes/.test(n.body)), notices(dbn))
  // Seller truth: no comparable sales, and the provider chain answers or does not.
  const page = () => ({ ...world(), brokerages: [{ id: B, state: "TX", slug: "kling", name: "Kling", status: "active" }], agents: [{ ...world().agents[0], public_slug: "sam" }], contacts: [] as Row[], valuation_requests: [] as Row[] })
  const form = { propertyAddress: "12 Harbor Lane", city: "Austin", state: "TX", zipCode: "78701", bedrooms: 3, bathrooms: 2, squareFeet: 2000, yearBuilt: 1990, condition: "good", propertyType: "single_family", firstName: "Dana", lastName: "Reyes", email: "dana@example.test", phone: "", agentSlug: "sam", tcpaConsent: false, tcpaConsentText: "" }
  const submit = async (valuation: Row | null) => { const db = use(page()); G.__F6.valuation = valuation; const r = await quiet(() => mod.submitHomeValueRequest(form)) as any; const seen = r.requestId ? await quiet(() => mod.getHomeValueResult(r.requestId)) as any : null; return { db, r, seen } }
  const none = await submit(null)
  const everything = JSON.stringify(none.db.t) + JSON.stringify(G.__F6.sent)
  check("no provider answer: the request stands, no estimate row, no number anywhere (was 2000 sq ft x $200)", none.r.success === true && (none.db.t.home_value_estimates ?? []).length === 0 && !/400000|400,000|360000|440000/.test(everything), { r: none.r, e: none.db.t.home_value_estimates })
  check("…the homeowner reads \"Sam will prepare your value\" and the reason is recorded", none.seen?.estimate === null && none.seen?.pendingLine === "Sam will prepare your value." && (none.db.t.activities ?? []).some((a) => /no sandbox key/.test(a.description ?? "")), { seen: none.seen, a: none.db.t.activities })
  const got = await submit({ value: 612000, rangeLow: 590000, rangeHigh: 640000, confidence: 0.82, source: "rentcast", fetchedAt: new Date().toISOString() })
  check("[control] a provider answer is stored under the provider's own name and shown", got.db.t.home_value_estimates?.[0]?.methodology === "rentcast" && got.seen?.estimate?.valueRange?.mid !== undefined ? true : got.db.t.home_value_estimates?.[0]?.estimated_value_mid === 612000 && got.db.t.home_value_estimates[0].methodology === "rentcast", { e: got.db.t.home_value_estimates, seen: got.seen })
  G.__F6.valuation = null

  const gone = world(); gone.agents[0].is_active = false
  const dbi = use(gone)
  await mod.getListingAppointmentSlots(B, "r1"); const told = await mod.getListingAppointmentSlots(B, "r1")
  check("an inactive agent: the lead desk is told once and the homeowner hears that", /brokerage has been asked/.test(told.error ?? "") && notices(dbi).filter((n) => n.type === "home_value_needs_agent").length === 1, { told, n: notices(dbi) })
}

async function sectionE() {
  console.log("\n[e] texting registration")
  process.env.NEXT_PUBLIC_APP_URL = "https://example.test"
  process.env.TWILIO_ACCOUNT_SID = "AC0"; process.env.TWILIO_AUTH_TOKEN = "t"
  const A = await load("lib/voice/a2p-registration.ts")
  const L = await load("lib/voice/carrier-registration-loop.ts")
  if (A.__err || L.__err) { check("the registration modules load", false, A.__err ?? L.__err); return }
  const approved = { customer_profile_sid: "BU1", trust_product_sid: "BU2", brand_sid: "BN1", brand_status: "APPROVED", messaging_service_sid: "MG1", number_attached: true, campaign_sid: "QE1", campaign_status: "VERIFIED" }
  const numbers = (n: number) => Array.from({ length: n }, (_, i) => ({ brokerage_id: B, is_active: true, phone_number: `+1555201${String(i).padStart(4, "0")}`, twilio_number_sid: `PN${String(i).padStart(4, "0")}` }))
  const seed = (config: Row, n = 1) => use({
    platform_credentials: [{ id: "cred1", brokerage_id: B, platform: "twilio_a2p", is_active: true, config }],
    tenant_phone_numbers: numbers(n),
    brokerages: [{ id: B, name: "Kling Realty Group LLC", address: "100 Congress Ave", city: "Austin", state: "TX", zip: "78701", phone: "+15125550100", email: "office@kling.example", website: "https://kling.example", slug: "kling" }],
    users: [{ id: "u-owner", brokerage_id: B, user_type: "broker_owner", first_name: "Dana", last_name: "Kling", email: "dana@kling.example", phone: "+15125550111", deleted_at: null }],
    brokerage_settings: [{ id: "bs1", brokerage_id: B, settings: { business_registration: { ein: "123456789", businessType: "Limited Liability Corporation", privacyPolicyUrl: "https://kling.example/privacy", termsUrl: "https://kling.example/terms" } } }],
  })
  const calls: Array<{ method: string; path: string }> = []
  const writes = () => calls.filter((c) => c.method !== "GET")
  const answer: Record<string, any> = {}
  const deps = {
    transport: async (r: any) => { calls.push({ method: r.method, path: r.path }); return answer[r.method + " " + r.path] ?? { ok: true, status: 200, data: { sid: "XX1", status: "compliant", campaign_status: "PENDING" } } },
    master: { accountSid: "AC0", authToken: "t" }, tenantCreds: async () => ({ accountSid: "AC1", authToken: "t", tier: "subaccount" }),
  }
  const state = (db: any) => db.t.platform_credentials[0].config as Row
  const reset = () => { calls.length = 0 }
  const run = (db: any, o: Row = {}) => A.runA2pRegistration(db, B, { deps, ...o })
  const filed = () => calls.filter((c) => c.method === "POST" && /Usa2p$/.test(c.path)).length

  let db = seed({ ...approved }, 11); reset()
  const r11 = await run(db)
  check("eleven lines: all eleven join the sender pool (was ten)", (state(db).attached_number_sids ?? []).length === 11, { r: r11.error, n: state(db).attached_number_sids?.length })
  db = seed({ ...approved }, 501); reset(); await run(db)
  check("501 lines are read a page at a time and all join", (state(db).attached_number_sids ?? []).length === 501, state(db).attached_number_sids?.length)
  const st = { ...approved, attached_number_sids: ["PN0000"] }
  check("a line outside the pool is \"registered\", not \"approved\"; [control] the pooled one is approved", A.registrationOfNumber(st, "+15552010001", "PN0001") === "registered" && A.registrationOfNumber(st, "+15552010000", "PN0000") === "approved")
  const ready = A.assessPhoneTestReadiness(st, numbers(2))
  const view = L.carrierRegistrationPhase(st, numbers(2), [])
  check("an unpooled number is not test-ready and not \"under carrier review\"", ready.ready === false && /Waiting to be added/.test(ready.reason ?? "") && view.phase === "filing", { ready, view })
  check("a line with no Twilio record is told the true next step", /contact support/.test(A.assessPhoneTestReadiness(st, [{ phone_number: "+15552010009", twilio_number_sid: null }]).reason ?? ""))

  for (const [label, cfg] of [["a fresh tenant", {}], ["a failed campaign", { ...approved, campaign_status: "FAILED" }], ["an unpooled line", { ...approved }]] as const) {
    db = seed({ ...cfg }); reset()
    await run(db, { mock: true, resume: true })
    const mocked = writes().length
    db = seed({ ...cfg }); reset()
    await run(db, { resume: true })
    check(`mock on ${label}: zero provider writes; [control] the real run writes`, mocked === 0 && writes().length > 0, { mocked, real: writes().length })
  }
  G.__F6.connector = []
  const vdb = seed({ ...approved }); G.__F6.connector = []
  await A.runVoiceIntegrityRegistration(vdb, B, { mock: true })
  const vm = G.__F6.connector.filter((c: any) => c.method !== "GET").length
  const vdb2 = seed({ ...approved }); G.__F6.connector = []
  const vr = await A.runVoiceIntegrityRegistration(vdb2, B)
  check("voice integrity mock: zero provider writes; [control] the real run writes", vm === 0 && G.__F6.connector.filter((c: any) => c.method !== "GET").length > 0, { vm, real: G.__F6.connector.length, e: vr.error })

  const failedCfg = { ...approved, campaign_status: "FAILED", attached_number_sids: ["PN0000"] }
  db = seed({ ...failedCfg }); reset(); await run(db)
  check("the hourly run never deletes or re-files a failed campaign", writes().length === 0, writes())
  db = seed({ ...failedCfg }); reset()
  await run(db, { resume: true }); await run(db, { resume: true })
  check("a person's resume removes it and files one campaign, also after a second press", calls.filter((c) => c.method === "DELETE").length === 1 && filed() === 1, calls)
  db = seed({ ...failedCfg }); reset()
  answer["DELETE /v1/Services/MG1/Compliance/Usa2p/QE1"] = { ok: false, status: 403, error: "forbidden" }
  const no = await run(db, { resume: true })
  check("a refused delete is named and nothing is re-filed", /Could not remove the failed campaign \(forbidden\)/.test(no.error ?? "") && !calls.some((c) => c.method === "POST"), no.error)
  delete answer["DELETE /v1/Services/MG1/Compliance/Usa2p/QE1"]

  db = seed({ ...failedCfg }); reset()
  const both = await Promise.all([run(db, { resume: true }), run(db, { resume: true })])
  check("two resumes at once file one campaign and the other is refused", filed() === 1 && both.filter((r: any) => r.refused).length === 1 && state(db).campaign_sid === "XX1" && !state(db).campaign_claimed_at, { both: both.map((r: any) => r.error), s: state(db) })
  db = seed({ ...failedCfg, campaign_claimed_at: new Date().toISOString() }); reset()
  const synced = await L.syncA2pStatus(db, B, { resume: true, deps: { carrier: deps, port: { creds: null } } })
  check("a resume while another run holds the claim says so and writes nothing", synced.refused === true && /Another run is filing/.test(synced.reason) && writes().length === 0, synced.reason)
  db = seed({ ...failedCfg }); reset(); db.fail["platform_credentials:update"] = "disk full"
  const unsaved = await run(db, { resume: true })
  check("a refused claim write is named and nothing is filed", /could not be claimed \(disk full\)/.test(unsaved.error ?? "") && writes().length === 0, unsaved.error)

  const tf = () => { const d = seed({}); d.t.tenant_phone_numbers = [{ brokerage_id: B, is_active: true, phone_number: "+18005550100", twilio_number_sid: "PNTF" }]; return d }
  db = tf(); reset()
  await Promise.all([A.runTollfreeVerification(db, B, { deps }), A.runTollfreeVerification(db, B, { deps })])
  check("two toll-free runs file one verification", calls.filter((c) => c.method === "POST").length === 1, calls)
  const action = code("app/actions/a2p-registration.ts")
  check("the fee-bearing resume is on the action ledger and its audit insert reads its error", /platform\.business_registration\.resume/.test(action) && /withActionLedger/.test(action) && /error: auditError/.test(action))
}

async function sectionE2() {
  const A = await load("lib/voice/a2p-registration.ts")
  if (A.__err) return
  const base = { customer_profile_sid: "BU1", trust_product_sid: "BU2" }
  const seed = (config: Row) => use({
    platform_credentials: [{ id: "cred1", brokerage_id: B, platform: "twilio_a2p", is_active: true, config }],
    tenant_phone_numbers: [{ brokerage_id: B, is_active: true, phone_number: "+15552010000", twilio_number_sid: "PN0000" }, { brokerage_id: B, is_active: true, phone_number: "+18005550100", twilio_number_sid: "PNTF" }],
    brokerages: [{ id: B, name: "Kling Realty Group LLC", address: "100 Congress Ave", city: "Austin", state: "TX", zip: "78701", phone: "+15125550100", email: "office@kling.example", website: "https://kling.example", slug: "kling" }],
    users: [{ id: "u-owner", brokerage_id: B, user_type: "broker_owner", first_name: "Dana", last_name: "Kling", email: "dana@kling.example", phone: "+15125550111", deleted_at: null }],
    brokerage_settings: [{ id: "bs1", brokerage_id: B, settings: { business_registration: { ein: "123456789", businessType: "Limited Liability Corporation", privacyPolicyUrl: "https://kling.example/privacy", termsUrl: "https://kling.example/terms" } } }],
  })
  let posts: string[] = [], during: null | (() => Promise<unknown>) = null
  const deps = {
    transport: async (r: any) => { if (r.method === "POST") posts.push(r.path); if (r.method === "POST" && /BrandRegistrations$/.test(r.path) && during) { const f = during; during = null; await f() } return { ok: true, status: 201, data: { sid: /BrandRegistrations/.test(r.path) ? "BN1" : /Services$/.test(r.path) ? "MG1" : "XX1", status: "APPROVED", campaign_status: "PENDING" } } },
    master: { accountSid: "AC0", authToken: "t" }, tenantCreds: async () => ({ accountSid: "AC1", authToken: "t", tier: "subaccount" }),
  }
  const count = (re: RegExp) => posts.filter((p) => re.test(p)).length
  const age = (db: any) => { const c = db.t.platform_credentials[0].config; if (c.campaign_claimed_at) c.campaign_claimed_at = "2020-01-01T00:00:00Z" }
  for (const [label, other] of [["a toll-free poll", (db: any) => A.runTollfreeVerification(db, B, { deps })], ["a mock run", (db: any) => A.runA2pRegistration(db, B, { deps, mock: true })], ["the loop's phase note", (db: any) => A.recordLoopPhase(db, B, "filing")]] as const) {
    const db = seed({ ...base, tollfree_verification_sid: "HH1", tollfree_status: "PENDING_REVIEW" }); posts = []; during = () => other(db)
    const r1 = await quiet(() => A.runA2pRegistration(db, B, { deps })) as any
    check(`${label}: the filing run keeps its claim and succeeds`, r1.ok === true && (db.t.self_heal_events ?? []).length === 0, { r1: r1.error, e: db.t.self_heal_events })
    age(db)
    await quiet(() => A.runA2pRegistration(db, B, { deps }))
    check(`${label} during the brand POST: still one brand POST and one messaging-service POST across two runs`, count(/BrandRegistrations$/) === 1 && count(/\/v1\/Services$/) === 1 && db.t.platform_credentials[0].config.brand_sid === "BN1", { posts, r: r1.error })
  }
  const db = seed({ ...base }); posts = []
  during = async () => { const c = db.t.platform_credentials[0].config; c.updated_at = new Date(Date.now() + 60_000).toISOString() }
  const lost = await quiet(() => A.runA2pRegistration(db, B, { deps })) as any
  const esc = (db.t.self_heal_events ?? []).filter((e) => e.outcome === "escalated" && e.detail?.flow === "a2p_paid_result_not_saved")
  check("a save lost after the brand POST is never ok: it is escalated with the id and the run stops", lost.ok === false && esc.length === 1 && esc[0]!.detail.brand_sid === "BN1" && count(/\/v1\/Services$/) === 0, { lost: lost.error, e: db.t.self_heal_events })
  await quiet(() => A.runA2pRegistration(db, B, { deps })); age(db); await quiet(() => A.runA2pRegistration(db, B, { deps }))
  check("…and the brand is not filed again", count(/BrandRegistrations$/) === 1, posts)
  const T = await load("lib/voice/twilio-tenancy.ts")
  const line = seed({ campaign_sid: "QE1", campaign_status: "PENDING" })
  line.t.tenant_phone_numbers = [{ brokerage_id: B, is_active: true, phone_number: "+15552010000", twilio_number_sid: "PN0000", scope_type: "brokerage" }]
  line.t.platform_credentials.push({ id: "tw", brokerage_id: B, platform: "twilio", is_active: true, owner_type: "brokerage", account_id: "AC1", config: { subaccount_sid: "AC1", subaccount_auth_token: "t" } })
  process.env.TWILIO_ACCOUNT_SID = "AC0"
  const held = await quiet(() => T.resolveTelephoneSender(line, { brokerageId: B, sender: { kind: "brokerage" }, purpose: "sms" })) as any
  const big = seed({ campaign_sid: "QE1", campaign_status: "PENDING" })
  big.t.tenant_phone_numbers = Array.from({ length: 1000 }, (_, i) => ({ brokerage_id: B, is_active: true, phone_number: `+1555300${String(i).padStart(4, "0")}`, twilio_number_sid: `PN${i}` }))
  const L = await load("lib/voice/carrier-registration-loop.ts")
  const cut = await quiet(() => L.advanceTenantCarrier(big, B, { carrier: deps })) as any
  check("a number list cut off at the row cap is \"could not check fully\", and nothing is run", /could not check fully/.test(cut.error ?? "") && cut.ran.length === 0, cut)
  check("the held-text message is plain words, never \"registration is registered\"", held.ok === false && held.reason === "not_registered" && /has been filed, but the carriers have not cleared/.test(held.message) && !/registration is registered/.test(held.message), held)
}

async function sectionF() {
  console.log("\n[f] private listing terms are never voiced")
  const mod = await load("lib/cma/customer-facing-guard.ts")
  const find = mod.findPrivateNarrationTerms ?? (() => [])
  for (const t of ["We suggest a list price of $525,000.", "Your home is worth $512,000 today.", "Our commission is 2.75% on this listing.", "You will net about $80,000.", "Because of the divorce we should move fast."])
    check(`refused: "${t}"`, find(t).length > 0)
  check("[control] relationship and market narration passes", !!mod.findPrivateNarrationTerms && find("Homes in your area sold in a median of 21 days, and we market your home on every major site.").length === 0)
  const o = code("lib/listing-presentation/section-narration-orchestrator.ts")
  check("the narration door drops the script when a term is found", /findPrivateNarrationTerms\(fit\.script\)/.test(o) && /privateHits\.length > 0[\s\S]{0,80}script = ""/.test(o))
}

async function sectionG() {
  console.log("\n[g] an inferred life event says it is unconfirmed")
  const mod = await load("lib/predictive-listing/signal-generators.ts")
  const fn = Object.entries(mod).find(([k]) => /life/i.test(k) && typeof (mod as any)[k] === "function")?.[1] as any
  const out = fn?.({ contact: { id: "c1", life_events: [{ event: "retirement", source: "vendor" }] } }) ?? []
  check("the signal label says unconfirmed and names its source", out.length === 1 && /Unconfirmed signal: [^"]*\(source: vendor\)/.test(JSON.stringify(out[0])), out)
  const p = code("app/crm/contacts/[contactId]/components/enrichment-panel.tsx")
  check("the contact panel heads them \"Possible life changes (unconfirmed)\"", /Possible life changes \(unconfirmed\)/.test(p) && !/Detected life changes/.test(p))
}

async function sectionH() {
  console.log("\n[h] only an IDX activity that says saved is recorded as a save")
  const src = code("lib/intent/external-activity.ts")
  const body = src.slice(src.indexOf("for (const act of poll.items)"))
  check("the sync derives the kind from the activity's own type and skips an unknown one", /const kind = idxActivityKind\(act\.type\)\s*if \(!kind\)/.test(body) && /activity: \{ kind,/.test(body))
  check("[control] the finder sees the hard-coded save", /activity: \{ kind: "listing_saved"/.test(`activity: { kind: "listing_saved",`) && !/activity: \{ kind: "listing_saved", propertyAddress: act/.test(body))
}

// ── i, j, k ─ the two loops and the calendar gate: SIMULATED journeys on the in-memory database ──────────────────────────
const HOUR = 3_600_000
const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn() } finally { console.error = e; console.warn = w } }

async function sectionI() {
  console.log("\n[i] a booking nobody confirms: remind, escalate, release, tell")
  const P = await load("lib/kernel/appointment-noshow-autopilot.ts")
  const L = await load("lib/ai-isa/listing-appointment.ts")
  if (L.__err) check("the booking module loads", false, L.__err)
  if (!P.runUnconfirmedBookingLoop) { check("the unconfirmed-booking loop exists", false, P.__err ?? "no export"); return }
  const start = Date.now() + 8 * 24 * HOUR
  const world = (brk: string, halted = false) => use({
    calendar_events: [{ id: "ev1", brokerage_id: brk, entity_type: "contact", entity_id: "c1", agent_user_id: "u1", event_type: "listing_appointment", status: "pending_agent_confirmation", start_at: new Date(start).toISOString(), created_at: new Date(Date.now() - 6 * HOUR).toISOString(), location: "1 A St", metadata: {} }],
    agents: [{ id: "ag1", user_id: "u1", brokerage_id: brk, team_id: "t1", is_active: true }], teams: [{ id: "t1", brokerage_id: brk, team_lead_id: "lead1" }],
    contacts: [{ id: "c1", brokerage_id: brk, first_name: "Dana", email: "dana@example.test" }], users: [], brokerages: [{ id: brk, state: "TX" }],
    portal_event_stream: [{ id: "card1", brokerage_id: brk, event_type: "listing_appointment_confirmation_needed", metadata: { calendar_event_id: "ev1" }, agent_action_status: "open" }],
    feature_access_overrides: halted ? [{ brokerage_id: brk, feature_key: "autonomy", override_type: "disable", user_id: null, team_id: null }] : [],
  })
  const sends: any[] = []
  const answers = { sent: { success: true, providerKey: "test" }, held: { success: false, providerKey: "autonomy_gate", error: "Outbound held: no standing grant" }, noGrant: { success: false, providerKey: "compliance_gate", error: "no email consent on file" } }
  const run = (db: any, now: number, answer: keyof typeof answers = "sent") => quiet(() => P.runUnconfirmedBookingLoop(db, { now: new Date(now), findTimes: async () => ["Mon 10:00"], send: async (m: any) => { sends.push(m); return answers[answer] } })) as Promise<any>
  const rows = (db: any, t: string) => (db.t[t] ?? []) as Row[]
  const told = (db: any, user: string) => rows(db, "notifications").filter((n) => n.user_id === user).length
  const acts = (db: any) => rows(db, "agent_action_ledger").filter((r) => r.action.startsWith("appointment.confirmation.")).map((r) => `${r.action.split(".").pop()}:${r.status}`)

  const db = world("lb1")
  const r1 = await run(db, Date.now()); await run(db, Date.now())
  check("remind: the agent is reminded once, also across a duplicate tick", r1.reminded === 1 && told(db, "u1") === 1 && told(db, "lead1") === 0, { r1, n: db.t.notifications })
  const r2 = await run(db, start - 2 * HOUR); await run(db, start - 2 * HOUR)
  check("escalate 2 h before: the team lead is told once; the hold stands and the homeowner is not yet written", r2.escalated === 1 && told(db, "lead1") === 1 && told(db, "u1") === 2 && db.t.calendar_events[0]!.status === "pending_agent_confirmation" && sends.length === 0, { r2, acts: acts(db) })
  const r3 = await run(db, start - HOUR); await run(db, start - HOUR)
  const card = rows(db, "portal_event_stream").find((c) => c.event_type === "listing_appointment_unconfirmed")
  check("1 h before: hold released, homeowner told once with a new time, confirm card dismissed, staff told", r3.expired === 1 && db.t.calendar_events[0]!.status === "cancelled" && sends.length === 1 && /could not confirm/.test(sends[0].html) && /Mon 10:00/.test(sends[0].html) && !!card && db.t.portal_event_stream[0]!.agent_action_status === "dismissed" && told(db, "lead1") === 2, { r3, sends, acts: acts(db) })
  check("every step is on the ledger as executed", JSON.stringify(acts(db).sort()) === JSON.stringify(["escalate:executed", "expire:executed", "remind:executed"]), acts(db))
  const late = await quiet(() => L.confirmListingAppointment({ brokerageId: "lb1", calendarEventId: "ev1", confirmedByUserId: "u1" })) as any
  check("a late confirm after release is refused and says why", !late.success && /not confirmed in time/.test(late.error), late)

  const held = world("lb2"); sends.length = 0
  await run(held, start - HOUR, "held")
  check("no standing grant: the message is HELD for a person and the staff are told the homeowner has not been told", rows(held, "agent_client_messages").length === 1 && rows(held, "notifications").some((n) => /not told yet/.test(n.body)), { m: held.t.agent_client_messages, n: held.t.notifications })
  const escalated = (d: any) => rows(d, "self_heal_events").filter((e) => e.outcome === "escalated" && e.detail?.flow === "unconfirmed_booking_unreached")
  for (const gate of ["consent_purpose_gate", "lead_channel_gate"]) {
    const final = world(`lb-${gate}`); sends.length = 0
    await quiet(() => P.runUnconfirmedBookingLoop(final, { now: new Date(start - HOUR), findTimes: async () => [], send: async (m: any) => { sends.push(m); return { success: false, providerKey: gate, error: "Outbound blocked" } } }))
    await run(final, start - HOUR + 60_000)
    check(`a ${gate} refusal is final: escalated at once, never retried`, sends.length === 1 && escalated(final).length === 1, { sends: sends.length, e: final.t.self_heal_events })
  }
  const dry = world("lb6"); sends.length = 0
  await run(dry, start - HOUR, "noGrant")
  check("no email grant: the portal carries the notice and the staff are told to contact them now", rows(dry, "portal_event_stream").some((c) => c.event_type === "listing_appointment_unconfirmed" && /could not confirm/.test(c.customer_copy)) && rows(dry, "notifications").some((n) => /not told: no email consent/.test(n.body) && /Contact them now/.test(n.body)), { n: dry.t.notifications })
  const off = world("lb3", true); sends.length = 0
  await run(off, start - HOUR); await run(off, start - HOUR)
  check("AI off: nothing is released or sent; the people are told and a draft is filed once", off.t.calendar_events[0]!.status === "pending_agent_confirmation" && sends.length === 0 && rows(off, "agent_client_messages").length === 1 && rows(off, "notifications").some((n) => /tell the homeowner now/.test(n.title)), { n: off.t.notifications, m: off.t.agent_client_messages })
  check("the homeowner reads the time in the market's zone, never UTC", /C[SD]T/.test(card?.customer_copy ?? "") && !/UTC/.test(card?.customer_copy ?? ""), card?.customer_copy)
  const flaky = world("lb7"); sends.length = 0; flaky.fail["notifications:insert"] = "boom"
  await run(flaky, start - HOUR)
  delete flaky.fail["notifications:insert"]
  await run(flaky, start - HOUR + 60_000); await run(flaky, start - HOUR + 120_000)
  check("a staff notice that fails after the release is tried again, and the homeowner is written once", told(flaky, "u1") === 1 && sends.length === 1 && escalated(flaky).length === 0, { n: flaky.t.notifications, sends: sends.length })
  const dead = world("lb8"); sends.length = 0; dead.fail["notifications:insert"] = "boom"
  for (let i = 0; i < 6; i++) await run(dead, start - HOUR + i * 60_000)
  check("…and when it keeps failing it becomes ONE exception item after 3 tries, never a silent failed row", escalated(dead).length === 1 && sends.length === 1 && rows(dead, "agent_action_ledger").filter((r) => r.action === "appointment.confirmation.expire").length === 3, { e: dead.t.self_heal_events, l: acts(dead) })
  const mute = world("lb9"); mute.t.contacts[0]!.email = null; sends.length = 0
  await run(mute, start - HOUR); await run(mute, start - HOUR + 60_000)
  check("a homeowner with no email becomes a \"staff must reach them\" item, once", escalated(mute).length === 1 && /staff must reach them/.test(escalated(mute)[0]!.detail.reason) && rows(mute, "notifications").some((n) => /no email on file/.test(n.body)), mute.t.self_heal_events)
  const lots = world("lb10"); sends.length = 0
  lots.t.calendar_events = [...Array.from({ length: 600 }, (_, i) => ({ ...lots.t.calendar_events[0]!, id: `far${String(i).padStart(4, "0")}`, start_at: new Date(start - HOUR + 30 * 86_400_000 + i).toISOString(), created_at: new Date(start - HOUR).toISOString() })), ...lots.t.calendar_events]
  lots.t.calendar_events.at(-1)!.start_at = new Date(start + 60 * 86_400_000).toISOString()
  const lr = await run(lots, start - HOUR)
  check("unconfirmed bookings past the first 500 are still scanned", lr.scanned === 601, { scanned: lr.scanned })
  const blind = world("lb4"); blind.fail["calendar_events:select"] = "boom"
  const rb = await run(blind, start - HOUR)
  check("unreadable bookings are \"could not check\", never nothing due", rb.errors.some((e: string) => /could not check/.test(e)) && rows(blind, "notifications").length === 0, rb)
  const done = world("lb5"); done.t.calendar_events[0]!.status = "scheduled"
  const rd = await run(done, start - HOUR)
  check("[control] a confirmed booking is left alone", rd.scanned === 0 && rows(done, "notifications").length === 0 && done.t.calendar_events[0]!.status === "scheduled", rd)
}

async function sectionJ() {
  console.log("\n[j] a live home-value page whose calendar breaks")
  const C = await load("lib/home-value/calendar-gate.ts")
  if (!C.runCalendarBrokenLoop) { check("the calendar loop exists", false, C.__err ?? "no export"); return }
  const world = (extra: Record<string, Row[]> = {}) => use({
    lead_capture_forms: [{ id: "f1", brokerage_id: "cb1", agent_id: "ag1", magnet_type: "home_valuation", is_active: true, settings: {}, fields: [] }, { id: "f2", brokerage_id: "cb1", agent_id: "ag2", magnet_type: "buyer_guide", is_active: true, settings: {}, fields: [] }],
    agents: [{ id: "ag1", user_id: "u1", brokerage_id: "cb1", team_id: "t1", is_active: true }, { id: "ag2", user_id: "u2", brokerage_id: "cb1", team_id: null, is_active: true }, { id: "ag3", user_id: "u3", brokerage_id: "cb1", team_id: null, is_active: true }],
    teams: [{ id: "t1", brokerage_id: "cb1", team_lead_id: "lead1" }], users: [], ...extra,
  })
  const run = (db: any, readable: boolean, hours = 0) => quiet(() => C.runCalendarBrokenLoop(db, { now: new Date(Date.now() + hours * HOUR), readable: async () => readable })) as Promise<any>
  const rows = (db: any, t: string) => (db.t[t] ?? []) as Row[]
  const told = (db: any, user: string) => rows(db, "notifications").filter((n) => n.user_id === user).length
  const fine = world(); const rf = await run(fine, true)
  check("[control] a readable calendar raises nothing", rf.checked === 1 && rows(fine, "notifications").length === 0 && rows(fine, "agent_action_ledger").length === 0, rf)
  const db = world()
  const a1 = await run(db, false); await run(db, false)
  check("broken: the agent gets one reconnect task, also across a duplicate tick; a page with no home value is ignored", a1.alerted === 1 && told(db, "u1") === 1 && told(db, "u2") === 0 && told(db, "u3") === 0 && told(db, "lead1") === 0, { a1, n: db.t.notifications })
  await run(db, false, 23)
  check("before 24 h the supervisor is not told", told(db, "lead1") === 0)
  const e1 = await run(db, false, 25); await run(db, false, 26)
  check("after 24 h the supervisor is told once", e1.escalated === 1 && told(db, "lead1") === 1, { e1, n: db.t.notifications })
  const c1 = await run(db, true, 27); await run(db, true, 28)
  check("reconnected mid-escalation: the loop closes once and the task is cleared", c1.closed === 1 && rows(db, "notifications").filter((n) => n.type === "calendar_reconnected").length === 1 && rows(db, "notifications").filter((n) => n.type === "calendar_reconnect_required" && n.user_id === "u1").every((n) => n.is_read === true), { c1, n: db.t.notifications })
  const dflt = world({ valuation_requests: [{ id: "v1", brokerage_id: "cb1", agent_id: "ag3", submitted_at: new Date().toISOString() }] }); await run(dflt, false)
  check("the default page (no magnet, a homeowner asked) is watched too", told(dflt, "u3") === 1, dflt.t.notifications)
  const blind = world(); blind.fail["agent_action_ledger:select"] = "boom"
  const rb = await run(blind, false)
  check("an unreadable ledger is \"could not check\" and alerts nothing", rb.errors.some((e: string) => /could not check/.test(e)) && rows(blind, "notifications").length === 0, rb)
  const rv = world(); G.__F6.cal = { success: false, error: "token revoked" }
  const ru = await quiet(() => C.runCalendarBrokenLoop(rv)) as any
  check("the REAL readiness read: a refused calendar counts as broken", ru.alerted === 1, ru)
  const unk = world()
  const ur = await quiet(() => C.runCalendarBrokenLoop(unk, { readable: async () => "unchecked" })) as any
  check("a calendar that cannot be checked is said so: no reconnect alert, no escalation", ur.alerted === 0 && ur.escalated === 0 && rows(unk, "notifications").length === 0 && ur.errors.some((e: string) => /we could not read the calendar/.test(e)), ur)
  const cred = world(); cred.fail.agent_api_credentials = "permission denied"; cred.fail.platform_credentials = "permission denied"
  const PC = await load("lib/providers/calendar/personal-calendar.ts")
  const busy = await quiet(() => PC.getBusyViaPersonal("u1", { startDate: new Date().toISOString(), endDate: new Date(Date.now() + HOUR).toISOString() })) as any
  check("a refused credential read is \"could not check\", not \"not connected\"", busy?.success === false && busy.unchecked === true, busy)
  const many = world()
  many.t.lead_capture_forms = [...Array.from({ length: 1200 }, (_, i) => ({ id: `f${String(i).padStart(5, "0")}`, brokerage_id: "cb1", agent_id: "ag2", magnet_type: "buyer_guide", is_active: true, settings: {}, fields: [] })), { id: "zz", brokerage_id: "cb1", agent_id: "ag1", magnet_type: "home_valuation", is_active: true, settings: {}, fields: [] }]
  const paged = await run(many, false)
  check("a home-value page past the first 500 forms is still watched", paged.alerted === 1 && paged.errors.length === 0, paged)
  check("both loops run on the hourly appointment-noshow cron", /runUnconfirmedBookingLoop\(supabase\)[\s\S]*runCalendarBrokenLoop\(supabase\)/.test(code("app/api/cron/appointment-noshow/route.ts")))
}

async function sectionK() {
  console.log("\n[k] no home-value page without a readable calendar")
  const C = await load("lib/home-value/calendar-gate.ts")
  const K = await load("lib/kernel/lead-magnets.ts")
  if (C.__err || K.__err) { check("the gate and the magnet kernel load", false, C.__err ?? K.__err); return }
  const world = () => use({ agents: [{ id: "ag1", user_id: "u1", brokerage_id: B, is_active: true }], lead_capture_forms: [] })
  const create = (db: any, magnetType: string, readable: boolean, fields?: any[]) => quiet(() => K.createLeadMagnet({ title: "Value", description: "", magnetType, brokerageId: B, agentId: "ag1", createdBy: "u1", publishState: "draft", fields }, { client: db, calendarReadable: async () => readable })) as Promise<any>
  for (const [label, type, fields] of [["home value", "home_valuation", undefined], ["a custom form asking for an address", "generic_form", [{ name: "property_address", type: "text", label: "Address" }]]] as const) {
    const no = world(); const r = await create(no, type, false, fields as any)
    check(`${label}: refused without a calendar, nothing written`, !r.success && /Connect your Google or Microsoft calendar/.test(r.error ?? "") && (no.t.lead_capture_forms ?? []).length === 0 && no.writes.length === 0, r)
    const yes = world(); const r2 = await create(yes, type, true, fields as any)
    check(`[control] ${label}: created once the calendar reads`, r2.success === true && yes.t.lead_capture_forms.length === 1, r2)
  }
  const plain = world(); const rp = await create(plain, "generic_form", false, [{ name: "email", type: "email", label: "Email" }])
  check("[control] a form with no address needs no calendar", rp.success === true, rp)
  const f = code("lib/lead-magnets/magnet-funnel.ts"), pb = code("app/actions/creative-playbooks.ts"), d = code("lib/lead-magnets/ai-draft.ts")
  check("funnel, playbook and AI draft ask the gate before they spend", f.indexOf("calendarRefusal()") > 0 && f.indexOf("calendarRefusal()") < f.indexOf("await readFunnelContext(") && pb.indexOf("homeValueCalendarGate(") > 0 && pb.indexOf("homeValueCalendarGate(") < pb.indexOf("await author(\"lead_magnet\"") && d.indexOf("homeValueCalendarGate(") > 0 && d.indexOf("homeValueCalendarGate(") < d.indexOf("await gate({"))
  const F = await load("lib/lead-magnets/magnet-funnel.ts")
  use({ brokerages: [{ id: B, name: "Kling", slug: "kling" }], agents: [{ id: "ag1", user_id: "u1", brokerage_id: B, is_active: true }], users: [{ id: "u1", first_name: "Sam" }] })
  let planCalls = 0
  const funnel = await quiet(() => F.createMagnetFunnel({ brokerageId: B, agentId: "ag1", createdBy: "u1", audience: "empty nesters in the suburbs", benefit: "a calm, organised move", outcome: "a moving timeline they trust" }, { client: G.__F6.db, entitlement: async () => ({ allowed: true, reason: "ok" }), calendarReadable: async () => false, plan: async () => { planCalls++; return null as any } })) as any
  check("funnel with no readable calendar and a brief the planner could make a valuation: 0 planner calls, then the refusal", planCalls === 0 && funnel.ok === false && /Connect your Google or Microsoft calendar/.test(funnel.error ?? ""), { planCalls, funnel })

  const H = await load("app/actions/home-value.ts")
  const world2 = () => use({ brokerages: [{ id: B, state: "TX" }], agents: [{ id: "a1", brokerage_id: B, user_id: "u1", is_active: true, users: { first_name: "Sam" } }], contacts: [{ id: "c1", brokerage_id: B, first_name: "Dana" }, { id: "c2", brokerage_id: B, first_name: "Ana" }], valuation_requests: [{ id: "r1", brokerage_id: B, contact_id: "c1", agent_id: "a1", property_address: "12 Harbor Lane", submitted_at: "2026-12-01" }, { id: "r2", brokerage_id: B, contact_id: "c2", agent_id: "a1", property_address: "14 Harbor Lane", submitted_at: "2026-12-01" }] })
  world2()
  const offered = await H.getListingAppointmentSlots(B, "r1")
  const slot = offered.agents?.[0]?.slots?.[0]
  const race = world2()
  const book = (contactId: string) => quiet(() => H.scheduleSellerListingAppointment({ contactId, agentId: "a1", brokerageId: B, startAt: slot.startAt, endAt: slot.endAt, propertyAddress: "x", contactName: "x" })) as Promise<any>
  const both = slot ? await Promise.all([book("c1"), book("c2")]) : []
  check("two bookings at once: one success, one \"no longer available\" (under m1603's own columns)", both.filter((r) => r.success).length === 1 && both.some((r) => /no longer available/.test(r.error ?? "")) && race.t.calendar_events.length === 1, { both, key: BOOKING_KEY })
  check("the seller page writes a status (blank is the column's default)", race.t.calendar_events[0]?.status === "scheduled", race.t.calendar_events)
  const blankRow = { brokerage_id: B, entity_type: "agent", entity_id: "a1", agent_user_id: "u1", event_type: "listing_appointment", start_at: slot?.startAt }
  const twice = async () => { const d = world2(); await d.from("calendar_events").insert(blankRow); await d.from("calendar_events").insert(blankRow); return d.t.calendar_events.length }
  const now = await twice(); const was = BLANK_IS_LIVE; BLANK_IS_LIVE = false; const old = await twice(); BLANK_IS_LIVE = was
  check("two seller-page rows with a blank status: 1 lands under m1603; [control] the old `<>` predicate lets 2 through", now === 1 && old === 2, { now, old })
  const hold = world2()
  const isa = await hold.from("calendar_events").insert({ brokerage_id: B, entity_type: "contact", entity_id: "c2", agent_user_id: "u1", event_type: "listing_appointment", status: "pending_agent_confirmation", start_at: slot?.startAt }) as any
  const clash = await hold.from("calendar_events").insert({ brokerage_id: B, entity_type: "agent", entity_id: "a1", agent_user_id: "u1", event_type: "listing_appointment", start_at: slot?.startAt }) as any
  check("an AI ISA hold (contact) and a seller-door booking (agent) collide on the agent's slot", !isa.error && clash.error?.code === "23505", { isa: isa.error, clash: clash.error, key: BOOKING_KEY })
  const m = existsSync(join(ROOT, M1603)) ? readFileSync(join(ROOT, M1603), "utf8") : ""
  check("m1603 says booking is not safe until it is applied", /CONCURRENT BOOKING IS NOT SAFE UNTIL THIS IS APPLIED/.test(m) && !/safe before this is applied/.test(m))
}

const SECTIONS: Array<[string, () => Promise<void>]> = [["a", sectionA], ["b", sectionB], ["c", sectionC], ["d", sectionD], ["e", async () => { await sectionE(); await sectionE2() }], ["f", sectionF], ["g", sectionG], ["h", sectionH], ["i", sectionI], ["j", sectionJ], ["k", sectionK]]
/** [section, file, find, replace] — each removes one fix; its section must go red. */
const MUTATIONS: Array<[string, string, string, string]> = [
  ["k", M1603, "where event_type = 'listing_appointment' and status is distinct from 'cancelled';", "where event_type = 'listing_appointment' and status <> 'cancelled';"],
  ["k", "app/actions/home-value.ts", `status: "scheduled",\n      start_at: slot.startAt,`, "start_at: slot.startAt,"],
  ["k", "lib/kernel/lead-magnets.ts", "return cal.ok ? null : cal.error", "return null"],
  ["k", "lib/lead-magnets/magnet-funnel.ts", `if (reads === "home_valuation" || reads === "generic_form") {`, "if (false) {"],
  ["d", "app/actions/home-value.ts", "const v = outcome.valuation\n", `const v = outcome.valuation ?? { value: propertyData.squareFeet * 200, rangeLow: propertyData.squareFeet * 180, rangeHigh: propertyData.squareFeet * 220, confidence: 0.35, source: "rentcast" as const, fetchedAt: new Date().toISOString() }\n`],
  ["a", "lib/marketing/annual-home-value-report.ts", `!!wanted && normalizeAddress(String(r.property_address ?? "")) === wanted &&`, ""],
  ["e", "lib/voice/a2p-registration.ts", "if (!ref.holdsClaim && claimIsLive(ref.readClaim)) {", "if (false) {"],
  ["e", "lib/voice/a2p-registration.ts", "if (await saveA2pState(svc, brokerageId, ref, state)) return null\n  let recovered", "await saveA2pState(svc, brokerageId, ref, state); return null\n  let recovered"],
  ["k", M1603, "on public.calendar_events (agent_user_id, start_at)", "on public.calendar_events (entity_id, start_at)"],
]

async function main() {
  console.log(`WAVE 160 F6 — tree: ${ROOT}${ROOT === process.cwd() ? "" : " (BASE)"}`)
  const only = process.env.F6_ONLY
  for (const [name, run] of SECTIONS.filter(([n]) => !only || n === only)) {
    try { await run() } catch (e) { check(`section ${name} ran`, false, String((e as Error)?.message ?? e)) }
  }
  if (!only && ROOT === process.cwd()) {
    console.log("\n[mutations] each key check goes red when its fix is removed")
    for (const [key, file, find, replace] of MUTATIONS) {
      const path = join(ROOT, file), original = readFileSync(path, "utf8")
      if (!original.includes(find)) { check(`control ${key} (${file}): the mutation point exists`, false, find); continue }
      try {
        writeFileSync(path, original.replace(find, () => replace))
        const child = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], { env: { ...process.env, F6_ONLY: key }, encoding: "utf8", timeout: 300_000 })
        const red = child.status === 1 && /✗ /.test(child.stdout) && !/✗ section \w ran/.test(child.stdout)
        check(`control ${key}: ${file} without ${JSON.stringify(find.slice(0, 40))} → section ${key} goes red`, red, { status: child.status, tail: (child.stdout + child.stderr).slice(-300) })
      } finally { writeFileSync(path, original) }
    }
  }
  console.log(`\n${passed} passed, ${failed} failed${failed ? "" : " · WAVE160_F6_PASS"}`)
  process.exit(failed ? 1 : 0)
}
main()
