#!/usr/bin/env tsx
/**
 * scripts/wave160-f6-guard.ts — wave 160 lane F6: homeowner, seller and buyer truth; texting registration; home-value booking
 * and the two booking loops.
 *
 *   a  a home's value is a stored estimate or nothing (the annual report no longer compounds 4% a year)
 *   b  a visitor's words are not forwarded to the seller
 *   c  a contingency deadline is never assumed
 *   d  listing appointments: one agent, their own calendar, no double booking
 *   f  private listing terms are never voiced
 *   g  an inferred life event says it is unconfirmed
 *   h  only an IDX activity that says "saved" is recorded as a save
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=6144 npx tsx scripts/wave160-f6-guard.ts
 * Red at base:  F6_ROOT=<a 7bdd21065 tree> npx tsx scripts/wave160-f6-guard.ts   (every section has checks that fail there)
 * Harness: node module hooks and an in-memory PostgREST-shaped fake. No network, database, send or charge. Evidence: SIMULATED.
 * BLIND SPOTS: the fake is not Postgres (no RLS, no triggers; only the two unique rules below are enforced); no provider was called;
 * cards and pages are read as source, not rendered.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.F6_ROOT || process.cwd()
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
function fakeDb(seed: Record<string, Row[]> = {}) {
  const t: Record<string, Row[]> = clone(seed)
  const writes: Array<{ table: string; op: string; row: any }> = []
  const fail: Record<string, string> = {}
  let n = 0
  const unique = (table: string, row: Row, rows: Row[]) => {
    if (table === "calendar_events" && row.event_type === "listing_appointment" && row.status !== "cancelled")
      return rows.some((r) => r.event_type === "listing_appointment" && r.status !== "cancelled" && r.entity_id === row.entity_id && r.start_at === row.start_at)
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
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  "next/headers": "export async function headers(){ return { get(k){ return k === "x-forwarded-for" ? "ip-" + Math.random() : null } } }; export async function cookies(){ return { get(){}, getAll(){ return [] } } }",
  "@/lib/providers/calendar/personal-calendar": `export async function getBusyViaPersonal(){ const c = ${S}.cal; if (c === "throw") throw new Error("credential read refused"); return c === undefined ? { success: true, busy: [] } : c }; export async function hasPersonalCalendar(){ return true }`,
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
    brokerages: [{ id: B, name: "Harbour & Co." }], home_value_estimates: estimates,
  })
  const none = use(world([]))
  await mod.generateAnnualHomeValueReportsCronTick()
  check("no stored estimate → no email and no value on any touchpoint (was purchase price × 1.04^years)", G.__F6.sent.length === 0 && !(none.t.lifetime_customer_touchpoints ?? []).some((r) => r.engagement_data?.currentEstimatedValue), { sent: G.__F6.sent.length, t: none.t.lifetime_customer_touchpoints })
  const some = use(world([{ id: "e1", contact_id: "c1", brokerage_id: B, estimated_value_low: 440000, estimated_value_mid: 470000, estimated_value_high: 500000, generated_at: new Date().toISOString() }]))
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
  const world = () => ({ transactions: [{ id: "tx1", brokerage_id: B, contract_date: "2026-12-01", agent_id: "a1" }], offers: [{ id: "o1", transaction_id: "tx1", contingencies: ["home_sale", "Title Review", "inspection"] }] })
  const db = use(world())
  const r1 = await mod.ensureContingencyDeadlines(db, { transactionId: "tx1", brokerageId: B })
  const r2 = await mod.ensureContingencyDeadlines(db, { transactionId: "tx1", brokerageId: B })
  check("no deadline row is invented", (db.t.transaction_deadlines ?? []).length === 0, db.t.transaction_deadlines)
  check("one task names the deadlines NOT SET, once across two runs", (db.t.tasks ?? []).length === 1 && /NOT SET: home sale, title review/.test(db.t.tasks[0].title) && r1.taskRaised === true && !r2.taskRaised, db.t.tasks)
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
  const gone = world(); gone.agents[0].is_active = false
  const dbi = use(gone)
  await mod.getListingAppointmentSlots(B, "r1"); const told = await mod.getListingAppointmentSlots(B, "r1")
  check("an inactive agent: the lead desk is told once and the homeowner hears that", /brokerage has been asked/.test(told.error ?? "") && notices(dbi).filter((n) => n.type === "home_value_needs_agent").length === 1, { told, n: notices(dbi) })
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

const SECTIONS: Array<[string, () => Promise<void>]> = [["a", sectionA], ["b", sectionB], ["c", sectionC], ["d", sectionD], ["f", sectionF], ["g", sectionG], ["h", sectionH]]
async function main() {
  console.log(`WAVE 160 F6 — tree: ${ROOT}${ROOT === process.cwd() ? "" : " (BASE)"}`)
  for (const [name, run] of SECTIONS) {
    try { await run() } catch (e) { check(`section ${name} ran`, false, String((e as Error)?.message ?? e)) }
  }
  console.log(`\n${passed} passed, ${failed} failed${failed ? "" : " · WAVE160_F6_PASS"}`)
  process.exit(failed ? 1 : 0)
}
main()
