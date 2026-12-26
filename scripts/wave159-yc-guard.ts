#!/usr/bin/env tsx
/**
 * scripts/wave159-yc-guard.ts (npm run test:wave159-yc) — WAVE 159 · ROUND QZ · PASS 11 · FIX LANE YC.
 *
 * TWO RULINGS, HELD THROUGH THEIR DOORS.
 *
 *   OI-P10-4 — OWNER, 2026-12-26, verbatim: "Rejecting a lead should prompt a reason". The Lead Desk's Reject opens a dialog
 *     that asks WHY before anything is written; the reason is required, from ONE fixed list (app/types/lead-management.ts
 *     LEAD_REJECTION_REASONS) with an optional note ("Other" needs one); the server action refuses without one — the dialog is
 *     never the only check — and the action ledger row records the reason CODE. Two faults in serviceRejectLead
 *     (lib/application/lead-application-service.ts) found by the integrator are fixed with it: it REPLACED `leads.notes`, and
 *     it filtered `.eq("agent_id", agentId)`, so an unassigned desk lead (or a desk seat with no agents row) could not be
 *     rejected at all.
 *   OI-P10-3 — the integrator's ruling: "the Lead Desk counts what a desk seat can act on now". "Assign leads (N)" counts the
 *     unassigned leads the assignment gate takes now; the awaiting line splits the unassigned total into ready / AI qualifying /
 *     not qualified yet, in the row badges' own words; the counts and the row labels agree.
 *
 *   R  reject: driven through rejectLead (app/actions/lead-management.ts) and serviceRejectLead with a COUNTED DOUBLE —
 *      no reason refused with nothing read, written or ledgered; each reason code stored on the receipt and its words in the
 *      notes; Other without a note refused; the notes a person wrote survive; an unassigned desk lead is rejected by a seat
 *      with no agents row and the counted row is 1; scope is the desk gate's (in scope 1 row, out of scope refused, nothing
 *      written); zero matched rows is a failure that says so; the ledger never carries the note's text
 *   D  the dialog on the page (stripped source): Reject opens it, it is named, focus lands on the first reason, Escape / Cancel
 *      write nothing, every target is ≥ 44px, every caller passes a reason; the list lives in ONE place
 *   C  the count rule: the database filters, the pure rule, the readiness evaluator and the pure assignment gate agree on every
 *      (lead_stage, lifecycle_state) pair; on the preview desk and on ready / not-ready fixtures the counts equal the row
 *      labels' tallies and the header and the awaiting line print them; the page wires the stat
 *   P  registration: package.json runs this guard exactly once in the chain
 *
 * THE COUNTED DOUBLE: scripts/in-memory-supabase.ts, with two corrections toward SQL, both needed for a faithful red at the base:
 * `.eq(col, null)` matches NOTHING (`= NULL` is never true; the double's own eq matched a NULL), and a planted RLS-shaped
 * table whose UPDATE silently matches no row while reads still see it (the live leads_update policy can do exactly that:
 * an update that matches nothing resolves as success — CLAUDE.md §3). Every write it receives is recorded and counted. The
 * count reads go through the preview fixture backend's PostgREST engine (scripts/preview/postgrest.ts runSelect) behind the
 * real supabase-js client, so `or=(…)`, `is.null`, `count=exact` and `HEAD` are PostgREST's grammar, not a fake's.
 *
 * SIMULATED: no live row read or written, no provider call, no model; global fetch refuses and counts (must stay 0).
 * Seams: server-only, next/headers, next/cache, and the two supabase clients (keyed by specifier and by resolved file).
 * Rule, not waypoint: no row count of the preview fixture is pinned; every expected number is DERIVED from the data each run.
 * Red at 5cb32e82c: every non-control check (the base has no reason list, overwrites notes, filters by agent, splits nothing).
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { blankComments, stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = process.cwd()
let passed = 0
let failed = 0
let controls = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : `\n      ${typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 600)}`}`) }
}
/** A POSITIVE CONTROL (CLAUDE.md §2): proves a finder or the double still sees what it was written for. Green at the base too. */
function control(name: string, ok: boolean, detail?: unknown) { controls++; check(`POSITIVE CONTROL — ${name}`, ok, detail) }
const section = (s: string) => console.log(`\n${s}`)
const read = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
const code = (p: string) => stripComments(read(p))

// ─── seams, before any app module loads ─────────────────────────────────────────────────────────────────────────────
const W = globalThis as any
const counters = { fetch: 0 }
let ACTIVE: any = null
W.__YC__ = { client: () => ACTIVE }
W.fetch = async () => { counters.fetch++; throw new Error("network is disabled in this proof") }
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/headers": "const s={getAll:()=>[],get:()=>undefined,has:()=>false,set(){},delete(){}};export async function cookies(){return s};export async function headers(){return new Map()};export async function draftMode(){return {isEnabled:false,enable(){},disable(){}}}",
  "next/cache": "export function revalidatePath(){};export function revalidateTag(){};export function unstable_cache(f){return f};export function unstable_noStore(){};export function unstable_expireTag(){}",
  "@/lib/supabase/server": "export async function createClient(){return globalThis.__YC__.client()};export { createClient as createServerClient }",
  "@/lib/supabase/service": "export function createServiceClient(){return globalThis.__YC__.client()}",
}
const LEAF_FILES: Array<[RegExp, string]> = [
  [/[\\/]lib[\\/]supabase[\\/]server\.ts$/, "@/lib/supabase/server"],
  [/[\\/]lib[\\/]supabase[\\/]service\.ts$/, "@/lib/supabase/service"],
]
const stubUrl = (k: string) => ({ url: `data:text/javascript,${encodeURIComponent(STUBS[k])}`, shortCircuit: true })
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : spec
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return stubUrl(spec)
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    for (const [re, k] of LEAF_FILES) if (re.test(r?.url ?? "")) return stubUrl(k)
    return r
  },
})
const load = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 400) } }
}
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
async function quiet<T>(f: () => Promise<T>): Promise<T> {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } finally { console.error = e; console.warn = w; console.log = l }
}
async function attempt(f: () => Promise<unknown>): Promise<any> { try { return await quiet(f as () => Promise<any>) } catch (e) { return { threw: String((e as Error)?.message ?? e) } } }

// ─── the tenant ─────────────────────────────────────────────────────────────────────────────────────────────────────
const B = "b0000000-0000-4000-8000-0000000000c1"
const B2 = "b0000000-0000-4000-8000-0000000000c2"
const U_OWNER = "a0000000-0000-4000-8000-0000000000c1"   // broker_owner, NO agents row (a desk seat that is not an agent)
const U_DESK_AGENT = "a0000000-0000-4000-8000-0000000000c2" // broker who also holds an agents row (A)
const U_TL = "a0000000-0000-4000-8000-0000000000c3"      // team_lead of team TM1 only, no agents row
const U2 = "a0000000-0000-4000-8000-0000000000c4"        // agent A2, team TM2
const U3 = "a0000000-0000-4000-8000-0000000000c5"        // agent A3, team TM1
const A = "c0000000-0000-4000-8000-0000000000c1"
const A2 = "c0000000-0000-4000-8000-0000000000c2"
const A3 = "c0000000-0000-4000-8000-0000000000c3"
const TM1 = "e0000000-0000-4000-8000-0000000000c1"
const TM2 = "e0000000-0000-4000-8000-0000000000c2"
const L = "d0000000-0000-4000-8000-0000000000c1"
const NOTE_SECRET = "call Zelda Quartermaine on 5550001111"
const SEATS: Record<string, Row> = {
  [U_OWNER]: { user_type: "broker_owner", agent_id: null, team_id: null },
  [U_DESK_AGENT]: { user_type: "broker", agent_id: A, team_id: null },
  [U_TL]: { user_type: "team_lead", agent_id: null, team_id: TM1 },
  [U2]: { user_type: "agent", agent_id: A2, team_id: TM2 },
}
const lead = (extra: Row = {}): Row => ({
  id: L, brokerage_id: B, agent_id: null, first_name: "Zelda", last_name: "Quartermaine", email: "zelda@private.test", phone: "5550001111",
  status: "new", notes: null, is_active: true, lead_stage: "new", lifecycle_state: "isa_qualifying", updated_at: "2026-12-01T00:00:00.000Z", ...extra,
})

/** One fresh world per scenario, signed in as `seat`. `rlsHidesLeadUpdates`: an UPDATE on leads silently matches no row. */
function world(leads: Row[], seat: string, opts: { rlsHidesLeadUpdates?: boolean } = {}) {
  const users = [U_OWNER, U_DESK_AGENT, U_TL, U2, U3].map((id) => ({
    id, brokerage_id: B, user_type: (SEATS[id] ?? { user_type: "agent" }).user_type, platform_role: null,
    team_id: id === U3 ? TM1 : (SEATS[id]?.team_id ?? null), email: `${id.slice(-2)}@proof.test`,
  }))
  const mem = memSupabase({
    brokerages: [{ id: B, name: "Proof Realty" }, { id: B2, name: "Other Realty" }],
    users,
    agents: [
      { id: A, user_id: U_DESK_AGENT, brokerage_id: B, is_active: true, team_id: null },
      { id: A2, user_id: U2, brokerage_id: B, is_active: true, team_id: TM2 },
      { id: A3, user_id: U3, brokerage_id: B, is_active: true, team_id: TM1 },
    ],
    user_role_assignments: Object.entries(SEATS).map(([uid, s], i) => ({ id: `ura-${i}`, user_id: uid, role: s.user_type, brokerage_id: B, team_id: s.team_id, agent_id: s.agent_id })),
    teams: [
      { id: TM1, brokerage_id: B, team_lead_id: U_TL, deleted_at: null, created_at: "2026-01-01T00:00:00.000Z" },
      { id: TM2, brokerage_id: B, team_lead_id: U2, deleted_at: null, created_at: "2026-01-02T00:00:00.000Z" },
    ],
    team_members: [],
    activities: [],
    agent_action_ledger: [],
    leads,
  }, { uuidIds: true })
  const from = (t: string) => {
    const b = mem.from(t) as any
    // SQL: `col = NULL` is never true. The double's eq matched a NULL, which would let the base's `.eq("agent_id", null)` pass.
    const eq = b.eq
    b.eq = (c: string, v: unknown) => (v === null ? eq(c, Symbol.for("never-equal")) : eq(c, v))
    if (opts.rlsHidesLeadUpdates && t === "leads") {
      const update = b.update
      b.update = (p: Row) => { update(p); return eq("__row_visible_to_update__", true) }
    }
    return b
  }
  const client = {
    from, tables: mem.tables, writes: mem.writes,
    auth: { getUser: async () => ({ data: { user: { id: seat, email: `${seat.slice(-2)}@proof.test`, user_metadata: {}, app_metadata: {} } }, error: null }) },
    rpc: async () => ({ data: null, error: null }),
  }
  ACTIVE = client
  return client
}
const leadWrites = (c: any) => (c.writes as Array<{ table: string; op: string; matched: number }>).filter((w) => w.table === "leads")
const receipts = (c: any): Row[] => (c.tables.agent_action_ledger ?? []) as Row[]
const leadRow = (c: any, id = L): Row | undefined => (c.tables.leads as Row[]).find((r) => r.id === id)

// ─── the preview fixture backend's PostgREST engine behind the real supabase-js client ─────────────────────────────────
async function engineClient(PG: any, db: Record<string, Row[]>) {
  const { createClient } = await import("@supabase/supabase-js")
  const asked: string[] = []
  const pgFetch = async (input: any, init?: any) => {
    const url = new URL(typeof input === "string" ? input : String(input?.url ?? input))
    const method = String(init?.method ?? "GET").toUpperCase()
    const headers = new Headers(init?.headers ?? {})
    const table = decodeURIComponent(url.pathname.replace(/^\/rest\/v1\//, "").split("/")[0])
    asked.push(`${method} ${table}?${decodeURIComponent(url.search.slice(1))}`)
    if (method !== "GET" && method !== "HEAD") return new Response(JSON.stringify({ code: "PGRST000", message: "this proof reads only" }), { status: 405, headers: { "content-type": "application/json" } })
    try {
      const { rows, total } = PG.runSelect({ db, visible: () => true }, table, PG.parseQuery(url.searchParams))
      const counted = /count=(exact|planned|estimated)/.test(headers.get("prefer") ?? "")
      const range = `${rows.length ? `0-${rows.length - 1}` : "*"}/${counted ? total : "*"}`
      return new Response(method === "HEAD" ? null : JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json", "content-range": range } })
    } catch (e: any) {
      return new Response(JSON.stringify({ code: e?.code ?? "PGRST100", message: String(e?.message ?? e), details: null, hint: null }), { status: Number(e?.status) || 400, headers: { "content-type": "application/json" } })
    }
  }
  const client: any = createClient("http://fixture.invalid", "proof-key", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: pgFetch as any } })
  return { client, asked }
}

async function main() {
  console.log("wave159-yc — the Lead Desk: a reason to reject, and counts a desk seat can act on now")

  const TYPES = await load("app/types/lead-management.ts")
  const ACT = await load("app/actions/lead-management.ts")
  const SVC = await load("lib/application/lead-application-service.ts")
  const LD = await load("app/leads/lead-desk-view.tsx")
  const LBL = await load("lib/lead-readiness/readiness-labels.ts")
  const EVAL = await load("lib/lead-readiness/readiness-evaluator.ts")
  const RM = await load("lib/lead-assignment/rule-matcher.ts")
  const PG = await load("scripts/preview/postgrest.ts")
  const FX = await load("scripts/preview/fixtures.ts")
  const CV = await load("scripts/check-vocabularies.ts")
  for (const [n, m] of Object.entries({ TYPES, ACT, SVC, LD, LBL, EVAL, RM, PG, FX, CV })) if ((m as any).__err) console.log(`  (${n} did not load: ${(m as any).__err})`)
  const rejectLead = fn(ACT, "rejectLead")
  const serviceRejectLead = fn(SVC, "serviceRejectLead")
  const REASONS: Array<{ code: string; label: string; noteRequired: boolean }> = Array.isArray(TYPES.LEAD_REJECTION_REASONS) ? TYPES.LEAD_REJECTION_REASONS : []
  const reject = async (c: any, input: unknown, id = L) => (rejectLead ? attempt(() => rejectLead(id, input)) : { threw: "rejectLead absent" })
  const refusedInWords = (r: any) => r?.success === false && typeof r?.error === "string" && /[a-z] [a-z]/i.test(r.error) && !/\[object|PostgrestError|PGRST|Error:/.test(r.error)

  // ═══ R · REJECT ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("R · reject asks why — driven through rejectLead and serviceRejectLead, with a counted double")
  {
    const probe = world([lead({ agent_id: null }), lead({ id: "d1", agent_id: A })], U_OWNER)
    const { data: viaEqNull } = await probe.from("leads").select("id").eq("agent_id", null)
    const { data: viaIsNull } = await probe.from("leads").select("id").is("agent_id", null)
    control("the counted double reads `= NULL` as SQL does (matches nothing) while `IS NULL` matches", (viaEqNull ?? []).length === 0 && (viaIsNull ?? []).length === 1, { viaEqNull, viaIsNull })
    const hidden = world([lead()], U_OWNER, { rlsHidesLeadUpdates: true })
    const { data: hidRows, error: hidErr } = await hidden.from("leads").update({ status: "x" }).eq("id", L).select("id")
    const { data: stillSeen } = await hidden.from("leads").select("id").eq("id", L)
    control("the planted RLS shape hides the row from an UPDATE (resolves, no error, 0 rows) while a read still sees it", !hidErr && (hidRows ?? []).length === 0 && (stillSeen ?? []).length === 1 && leadRow(hidden)?.status === "new")
  }

  // R1 — no reason: refused in words, nothing read, written or ledgered
  {
    const empties: Array<[string, unknown]> = [["no reason at all", undefined], ["an empty string", ""], ["a blank code", { code: "  " }], ["a code not on the list", { code: "too_expensive" }], ["null", null]]
    const bad: string[] = []
    for (const [why, input] of empties) {
      const c = world([lead({ notes: "Met at the open house." })], U_OWNER)
      const r = await reject(c, input)
      if (!(refusedInWords(r) && leadWrites(c).length === 0 && receipts(c).length === 0 && leadRow(c)?.status === "new")) bad.push(`${why}: ${JSON.stringify(r).slice(0, 160)} writes=${leadWrites(c).length} receipts=${receipts(c).length}`)
    }
    check("R1 rejectLead with no reason (nothing, \"\", a blank code, an unknown code, null) is REFUSED in plain words — no lead write, no receipt", rejectLead !== null && bad.length === 0, bad.join(" | ") || "rejectLead absent")
    const ok = world([lead()], U_OWNER)
    const r = await reject(ok, { code: REASONS[0]?.code ?? "duplicate" })
    control("the same harness with a listed reason DOES write one lead update and one receipt (the absence above is not a dead harness)", leadWrites(ok).length >= 1 || receipts(ok).length >= 1, { r, writes: leadWrites(ok).length, receipts: receipts(ok).length })
  }

  // R1s — the service refuses too (the UI and the action are never the only check)
  {
    const c = world([lead({ notes: "Wants a pool." })], U_OWNER)
    const r = serviceRejectLead ? await attempt(() => serviceRejectLead(null, B, L, undefined)) : { threw: "serviceRejectLead absent" }
    check("R1 serviceRejectLead with no reason refuses in words and writes nothing (the door below the action checks again)",
      r?.ok === false && typeof r?.error === "string" && leadWrites(c).length === 0 && leadRow(c)?.notes === "Wants a pool.", { r, writes: leadWrites(c).length })
  }

  // R2 — every reason code: stored on the receipt, its words in the notes, the lead rejected
  {
    const INTEGRATOR_LIST = [
      "Duplicate of another lead", "Wrong or unreachable contact details", "Not a real inquiry (spam or test)", "Already working with another agent",
      "Outside our service area", "Not looking to buy or sell", "Other",
    ]
    const codes = REASONS.map((r) => r.code)
    check("R2 the reason list is the integrator's seven, in plain labels, with stable distinct snake_case codes, and only Other needs a note",
      REASONS.length === INTEGRATOR_LIST.length && INTEGRATOR_LIST.every((l, i) => REASONS[i]?.label === l) && new Set(codes).size === codes.length &&
      codes.every((c) => /^[a-z][a-z_]*$/.test(c)) && REASONS.filter((r) => r.noteRequired).map((r) => r.label).join() === "Other",
      REASONS.map((r) => `${r.code}=${r.label}${r.noteRequired ? "*" : ""}`))
    const bad: string[] = []
    for (const reason of REASONS) {
      const c = world([lead()], U_OWNER)
      const r = await reject(c, { code: reason.code, note: reason.noteRequired ? "Asked for a rental" : undefined })
      const rec = receipts(c)[0]
      const row = leadRow(c)
      const good = r?.success === true && receipts(c).length === 1 && rec?.status === "executed" && rec?.action === "lead.lifecycle.reject" &&
        rec?.detail?.reason_code === reason.code && row?.status === "rejected" && String(row?.notes ?? "").includes(reason.label)
      if (!good) bad.push(`${reason.code}: ${JSON.stringify({ r, detail: rec?.detail, status: rec?.status, lead: row?.status, notes: row?.notes }).slice(0, 220)}`)
    }
    check(`R2 each of the ${REASONS.length || "(no)"} reason codes is STORED: the receipt settles executed with detail.reason_code, the lead reads rejected, and the reason's words are in its notes`,
      REASONS.length > 0 && bad.length === 0, bad.join(" | ") || "no reason list")
  }

  // R3 — Other needs a note
  {
    const other = REASONS.find((r) => r.noteRequired)?.code ?? "other"
    const bad: string[] = []
    for (const [why, input] of [["no note", { code: other }], ["a blank note", { code: other, note: "   " }], ["the bare code", other]] as Array<[string, unknown]>) {
      const c = world([lead()], U_OWNER)
      const r = await reject(c, input)
      if (!(refusedInWords(r) && /note/i.test(r?.error ?? "") && leadWrites(c).length === 0 && receipts(c).length === 0)) bad.push(`${why}: ${JSON.stringify(r).slice(0, 160)}`)
    }
    const withNote = world([lead()], U_OWNER)
    const ok = await reject(withNote, { code: other, note: "Buying a boat instead" })
    check("R3 Other without a note (none, blank, bare code) is refused in words that say to add a note, with nothing written — and Other WITH a note is accepted and kept",
      REASONS.length > 0 && bad.length === 0 && ok?.success === true && String(leadRow(withNote)?.notes ?? "").includes("Buying a boat instead"), bad.join(" | ") || ok)
  }

  // R4 — the notes a person wrote survive
  {
    const written = "Met at the Harbor open house.\nWants a 3-bed near the water — call after 6pm."
    const c = world([lead({ notes: written })], U_OWNER)
    const r = await reject(c, { code: REASONS[0]?.code ?? "duplicate" })
    const notes = String(leadRow(c)?.notes ?? "")
    const survives = (before: string, after: string, label: string) => after.startsWith(before) && after.length > before.length && after.slice(before.length).includes(label)
    check("R4 the notes already on the lead SURVIVE byte for byte, and the rejection is added after them",
      r?.success === true && survives(written, notes, REASONS[0]?.label ?? "Duplicate of another lead"), { r, notes })
    control("the survival finder flags the base's overwrite (notes replaced by \"Rejected: …\")", !survives(written, "Rejected: duplicate", "duplicate") && survives("a", "a\n\nRejected 2026-12-26: X", "X"))
    const blank = world([lead({ notes: null })], U_OWNER)
    await reject(blank, { code: REASONS[0]?.code ?? "duplicate" })
    check("R4 a lead with no notes gets just the one rejection line (no leading blank lines, no \"null\")",
      REASONS.length > 0 && /^Rejected \d{4}-\d{2}-\d{2}: /.test(String(leadRow(blank)?.notes ?? "")) && !/null/.test(String(leadRow(blank)?.notes ?? "")), leadRow(blank)?.notes)
  }

  // R5 — an unassigned desk lead, a desk seat with no agents row: rejected, the counted row is 1
  {
    const c = world([lead({ agent_id: null })], U_OWNER)
    const r = await reject(c, { code: REASONS[0]?.code ?? "duplicate" })
    const upd = leadWrites(c).filter((w) => w.op === "update")
    check("R5 an UNASSIGNED lead rejected by a desk seat with NO agents row: success, exactly one update, and the counted row is 1",
      r?.success === true && upd.length === 1 && upd[0].matched === 1 && leadRow(c)?.status === "rejected", { r, updates: upd })
    const c2 = world([lead({ agent_id: A2 })], U_DESK_AGENT)
    const r2 = await reject(c2, { code: REASONS[0]?.code ?? "duplicate" })
    const upd2 = leadWrites(c2).filter((w) => w.op === "update")
    check("R5 a desk seat that holds an agents row rejects a lead worked by ANOTHER agent (the desk decides, not the seat's agent id) — one row",
      r2?.success === true && upd2.length === 1 && upd2[0].matched === 1, { r: r2, updates: upd2 })
  }

  // R6 — scope is the desk gate's: in scope → 1 row; out of scope → refused, nothing written
  {
    const inTeam = world([lead({ agent_id: A3 })], U_TL)
    const rIn = await reject(inTeam, { code: REASONS[0]?.code ?? "duplicate" })
    const offBoard = world([lead({ agent_id: A2 })], U_TL)
    const rOff = await reject(offBoard, { code: REASONS[0]?.code ?? "duplicate" })
    const pool = world([lead({ agent_id: null })], U_TL)
    const rPool = await reject(pool, { code: REASONS[0]?.code ?? "duplicate" })
    check("R6 a team lead (no agents row) rejects a lead on their own team (one row), and is REFUSED in words on another team's lead and on the unassigned pool — nothing written",
      rIn?.success === true && leadWrites(inTeam).filter((w) => w.op === "update" && w.matched === 1).length === 1 &&
      refusedInWords(rOff) && leadWrites(offBoard).length === 0 && leadRow(offBoard)?.status === "new" &&
      refusedInWords(rPool) && leadWrites(pool).length === 0 && leadRow(pool)?.status === "new", { rIn, rOff, rPool })
    const otherTenant = world([lead({ brokerage_id: B2 })], U_OWNER)
    const rOther = await reject(otherTenant, { code: REASONS[0]?.code ?? "duplicate" })
    const agentSeat = world([lead({ agent_id: A2 })], U2)
    const rAgent = await reject(agentSeat, { code: REASONS[0]?.code ?? "duplicate" })
    const own = world([lead()], U_OWNER)
    const rOwn = await reject(own, { code: REASONS[0]?.code ?? "duplicate" })
    check("R6 another brokerage's lead is refused in words with NOTHING written to leads (the tenant is the session's), an agent seat is refused at the desk gate with nothing written or ledgered — while the same seat rejects its own tenant's lead",
      refusedInWords(rOther) && leadWrites(otherTenant).length === 0 && leadRow(otherTenant)?.status === "new" &&
      // The agent seat's refusal is the desk gate's own word ("Forbidden", requireLeadDesk) — that gate is not this lane's.
      rAgent?.success === false && typeof rAgent?.error === "string" && rAgent.error.length > 0 && leadWrites(agentSeat).length === 0 && receipts(agentSeat).length === 0 && rOwn?.success === true, { rOther, rAgent, rOwn })
  }

  // R7 — zero matched rows is a failure that says so
  {
    const c = world([lead({ notes: "Keep me." })], U_OWNER, { rlsHidesLeadUpdates: true })
    const r = await reject(c, { code: REASONS[0]?.code ?? "duplicate" })
    const rec = receipts(c)[0]
    check("R7 an update that matches NO row (RLS-shaped: resolves, no error, 0 rows) is a FAILURE that says nothing was changed — the receipt settles failed and the lead is untouched",
      r?.success === false && /nothing was changed/i.test(String(r?.error ?? "")) && rec?.status === "failed" && leadRow(c)?.status === "new" && leadRow(c)?.notes === "Keep me.", { r, receipt: rec?.status })
    const s = world([lead()], U_OWNER, { rlsHidesLeadUpdates: true })
    const sr = serviceRejectLead ? await attempt(() => serviceRejectLead(null, B, L, { code: REASONS[0]?.code ?? "duplicate" })) : null
    check("R7 …and the service says so itself ({ ok: false } in words), never a thrown database error",
      sr?.ok === false && /nothing was changed/i.test(String(sr?.error ?? "")) && !sr?.threw, sr)
  }

  // R8 — the ledger carries the code and whether a note was given, never the note's text
  {
    const other = REASONS.find((r) => r.noteRequired)?.code ?? "other"
    const c = world([lead()], U_OWNER)
    const r = await reject(c, { code: other, note: NOTE_SECRET })
    const det = receipts(c)[0]?.detail ?? {}
    const leaks = (d: unknown) => ["Zelda", "Quartermaine", "5550001111", "zelda@private.test"].some((s) => JSON.stringify(d ?? {}).includes(s))
    check("R8 the receipt records reason_code and note_given — and NOT the note's text (the ledger is readable tenant-wide); the note itself is kept on the lead",
      r?.success === true && det.reason_code === other && det.note_given === true && !leaks(det) && String(leadRow(c)?.notes ?? "").includes(NOTE_SECRET), { r, det })
    control("the leak scan flags a planted note in a receipt", leaks({ reason_code: "other", note: NOTE_SECRET }))
  }

  // ═══ D · THE DIALOG, AND THE ONE LIST ═════════════════════════════════════════════════════════════════════════════════
  section("D · the Reject dialog on the Lead Desk (stripped source), and the one reason list")
  {
    const page = code("app/leads/page.tsx")
    const rejectBtn = /<Button\b[^>]*?onClick=\{\(\) => (\w+)\(lead(?:\.id)?\)\}[^>]*?aria-label="Reject this lead"/.exec(page)
    const opener = rejectBtn?.[1] ?? ""
    const bodyOf = (name: string) => { const at = page.search(new RegExp(`const ${name} = (?:async )?\\(`)); if (at < 0) return ""; const end = page.indexOf("\n  }\n", at); return page.slice(at, end < 0 ? at + 2000 : end) }
    const openBody = bodyOf(opener)
    check("D1 the row's Reject button OPENS a dialog — it no longer calls rejectLead itself, and opening it writes nothing",
      !!opener && opener !== "handleReject" && !!openBody && !/rejectLead\(/.test(openBody) && /setRejectLeadTarget\(lead\)/.test(openBody), opener || "Reject's onClick not found")
    const dlgAt = page.indexOf("data-reject-lead-dialog")
    const dlgStart = dlgAt < 0 ? -1 : page.lastIndexOf("<AlertDialog ", dlgAt)
    const dlg = dlgStart < 0 ? "" : page.slice(dlgStart, page.indexOf("</AlertDialog>", dlgAt) + 14)
    const closeBody = bodyOf("closeRejectDialog")
    check("D2 the dialog is NAMED (AlertDialogTitle) and described, and asks for the reason in a fieldset with a legend built from the one list",
      /<AlertDialogTitle>[^<]+<\/AlertDialogTitle>/.test(dlg) && /<AlertDialogDescription>/.test(dlg) && /<fieldset\b/.test(dlg) && /<legend\b/.test(dlg) && /LEAD_REJECTION_REASONS\.map\(/.test(dlg) && /type="radio"/.test(dlg), dlg.slice(0, 300) || "no dialog")
    check("D3 focus lands on the first reason when it opens (onOpenAutoFocus → reject-reason-<first code>)",
      /onOpenAutoFocus=\{/.test(dlg) && /getElementById\(`reject-reason-\$\{LEAD_REJECTION_REASONS\[0\]\.code\}`\)\?\.focus\(\)/.test(dlg) && /id=\{`reject-reason-\$\{r\.code\}`\}/.test(dlg))
    check("D4 Escape, the overlay and Cancel close it through closeRejectDialog, which writes nothing (no rejectLead in it)",
      /onOpenChange=\{\(open\) => \{ if \(!open\) closeRejectDialog\(\) \}\}/.test(dlg) && !!closeBody && !/rejectLead\(/.test(closeBody) && /<AlertDialogCancel\b/.test(dlg))
    // A tag runs to its first `>` that is not an arrow's (`=>` inside an onChange is not the end of the tag).
    const targets = [...dlg.matchAll(/<(label|AlertDialogCancel|Button|Textarea)\b(?:=>|[^>])*>/g)].map((m) => m[0])
    check("D5 every target in the dialog is at least 44px tall (min-h-11): each reason row, the note, Cancel and Reject lead",
      targets.length >= 4 && targets.filter((t) => !/^<label\b/.test(t) || /htmlFor=\{`reject-reason/.test(t)).every((t) => /\bmin-h-11\b/.test(t)), targets.map((t) => t.slice(0, 90)))
    const handle = bodyOf("handleReject")
    check("D6 confirming checks with the action's own rule, then sends the chosen code and note to rejectLead; a refusal is shown in the dialog (role=alert)",
      /decideLeadRejectionReason\(\{ code: rejectReason, note: rejectNote \}\)/.test(handle) && /rejectLead\(lead\.id, \{ code: decided\.code, note: decided\.note \}\)/.test(handle) && /role="alert"/.test(dlg))
    // every caller of rejectLead anywhere passes a reason (a one-argument call is the base's shape)
    const ONE_ARG = /\brejectLead\(\s*[\w.]+\s*\)/
    const callers: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const p = `${dir}/${e.name}`
        if (e.isDirectory()) { if (!/node_modules|\.next/.test(e.name)) walk(p); continue }
        if (/\.(ts|tsx)$/.test(e.name)) callers.push(p)
      }
    }
    for (const d of ["app", "lib", "components"]) if (existsSync(join(ROOT, d))) walk(d)
    const oneArg = callers.filter((p) => ONE_ARG.test(stripComments(read(p))))
    check(`D7 no caller of rejectLead (${callers.length} app/lib files scanned, comments stripped) calls it without a reason`, callers.length > 0 && oneArg.length === 0 && /rejectLead\(lead\.id, \{/.test(page), oneArg)
    control("the one-argument finder flags the base's call `rejectLead(leadId)`", ONE_ARG.test("const result = await rejectLead(leadId)") && !ONE_ARG.test("await rejectLead(lead.id, { code })"))
    // the list lives in ONE place
    const LABELS = ["Wrong or unreachable contact details", "Not a real inquiry (spam or test)", "Already working with another agent", "Outside our service area", "Not looking to buy or sell"]
    const holds = (src: string) => LABELS.filter((l) => src.includes(l)).length >= 2
    const holders = callers.filter((p) => holds(blankComments(read(p))))
    check("D8 the reason list lives in ONE place — exactly one app/lib file spells its labels (comments blanked), and it is the lead vocabulary module",
      holders.length === 1 && holders[0] === "app/types/lead-management.ts", holders)
    control("the one-place finder sees a planted second copy of the labels, and not a comment naming them", holds(`const MINE = ["Outside our service area", "Not looking to buy or sell"]`) && !holds(blankComments(`// "Outside our service area", "Not looking to buy or sell"`)))
  }

  // ═══ C · THE COUNT RULE ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the Lead Desk counts what a desk seat can act on now — the counts and the row labels agree")
  const gate = fn(RM, "evaluateAssignmentEligibility")
  const expected = (stage: string | null, life: string | null) =>
    !gate ? "?" : gate(stage, life).ok ? "ready_for_assignment" : life === "isa_qualifying" ? "ai_qualifying" : "not_yet_qualified"
  const LIFECYCLES: Array<string | null> = [null, ...((CV.CHECK_VOCABULARIES?.leads?.lifecycle_state as string[] | undefined) ?? [])]
  const STAGES: Array<string | null> = [null, "new", "qualified", "stale", "claimed", "working", "nurture"]
  const grid: Row[] = []
  let gi = 0
  for (const s of STAGES) for (const l of LIFECYCLES) grid.push({ id: `g-${++gi}`, brokerage_id: B, is_active: true, agent_id: null, lead_stage: s, lifecycle_state: l, reengagement_status: "none" })
  const assignedTwins = grid.map((r) => ({ ...r, id: `${r.id}-a`, agent_id: A }))
  const retiredTwins = grid.slice(0, 5).map((r) => ({ ...r, id: `${r.id}-x`, is_active: false }))
  const foreignTwins = grid.slice(0, 5).map((r) => ({ ...r, id: `${r.id}-f`, brokerage_id: B2 }))
  const want = { ready_for_assignment: 0, ai_qualifying: 0, not_yet_qualified: 0 } as Record<string, number>
  for (const r of grid) want[expected(r.lead_stage, r.lifecycle_state)]++
  console.log(`    grid: ${STAGES.length} lead_stage × ${LIFECYCLES.length} lifecycle_state (from the live CHECK cache) = ${grid.length} unassigned leads; expected by the gate: ${JSON.stringify(want)}`)
  control("the grid holds every split (ready, AI qualifying, not qualified yet) — a grid of one kind would prove nothing", LIFECYCLES.length > 3 && Object.values(want).every((n) => n > 0), want)

  // C1 — the pure rule
  {
    const pure = fn(LBL, "unassignedReadinessState")
    const off = pure ? grid.filter((r) => pure(r.lead_stage, r.lifecycle_state) !== expected(r.lead_stage, r.lifecycle_state)) : grid
    check("C1 unassignedReadinessState is the assignment gate plus the ISA's lifecycle, on every (lead_stage, lifecycle_state) pair", !!pure && off.length === 0, off.slice(0, 4))
  }

  // C2 — the database filters partition the grid exactly as the gate does (PostgREST grammar, SQL NULL rules)
  const db0: Record<string, Row[]> = { leads: [...grid, ...assignedTwins, ...retiredTwins, ...foreignTwins] }
  const eng = !PG.__err ? await engineClient(PG, db0) : null
  {
    const READY = typeof LD.READY_TO_ASSIGN_FILTER === "string" ? LD.READY_TO_ASSIGN_FILTER : null
    const NOTQ = typeof LD.NOT_QUALIFIED_STAGE_FILTER === "string" ? LD.NOT_QUALIFIED_STAGE_FILTER : null
    const idsOf = async (q: any) => { const { data, error } = await q; return error ? { error: error.message } : new Set(((data ?? []) as Row[]).map((r) => r.id)) }
    const base = () => eng!.client.from("leads").select("id").eq("brokerage_id", B).eq("is_active", true).is("agent_id", null)
    const readyIds: any = eng && READY ? await idsOf(base().or(READY)) : { error: "absent" }
    const aiIds: any = eng && NOTQ ? await idsOf(base().eq("lifecycle_state", "isa_qualifying").or(NOTQ)) : { error: "absent" }
    const wrongReady = grid.filter((r) => !(readyIds instanceof Set) || readyIds.has(r.id) !== (expected(r.lead_stage, r.lifecycle_state) === "ready_for_assignment"))
    const wrongAi = grid.filter((r) => !(aiIds instanceof Set) || aiIds.has(r.id) !== (expected(r.lead_stage, r.lifecycle_state) === "ai_qualifying"))
    check("C2 READY_TO_ASSIGN_FILTER selects exactly the unassigned leads the gate takes, and the AI-qualifying filter exactly the ones the ISA is working that it refuses — every grid pair, NULLs included",
      readyIds instanceof Set && aiIds instanceof Set && wrongReady.length === 0 && wrongAi.length === 0, { readyErr: readyIds?.error, aiErr: aiIds?.error, wrongReady: wrongReady.slice(0, 3), wrongAi: wrongAi.slice(0, 3) })
    const naive: any = eng ? await idsOf(base().eq("lifecycle_state", "isa_qualifying").neq("lead_stage", "qualified")) : { error: "no engine" }
    control("the engine applies SQL's NULL rule — `lead_stage <> 'qualified'` alone drops the NULL-stage ISA lead, which is why the filter carries `is.null`",
      naive instanceof Set && grid.some((r) => r.lead_stage === null && r.lifecycle_state === "isa_qualifying" && !naive.has(r.id)), naive?.error)
    const narrow: any = eng ? await idsOf(base().or("lead_stage.eq.qualified,lead_stage.eq.qualified")) : { error: "no engine" }
    control("the partition check can fail — a ready filter missing the positive-intent arm disagrees with the gate on the grid",
      narrow instanceof Set && grid.some((r) => narrow.has(r.id) !== (expected(r.lead_stage, r.lifecycle_state) === "ready_for_assignment")))
  }

  // C3 — readLeadDeskStats over the grid: the split adds up, assigned / retired / other-tenant rows never counted
  {
    const readStats = fn(LD, "readLeadDeskStats")
    const got: any = readStats && eng ? await attempt(() => readStats(eng.client, { brokerageId: B, scope: { kind: "brokerage" } })) : null
    const st = got?.stats ?? {}
    const heads = (eng?.asked ?? []).filter((a) => a.startsWith("HEAD leads"))
    check("C3 readLeadDeskStats splits the unassigned count exactly as the gate does (ready + AI qualifying + not qualified yet = unassigned), counting no assigned, retired or other-tenant lead — every count a HEAD read pinned to the tenant and to active leads",
      got?.ok === true && st.unassigned === grid.length && st.ready_to_assign === want.ready_for_assignment && st.ai_qualifying === want.ai_qualifying &&
      st.not_qualified === want.not_yet_qualified && st.assigned === assignedTwins.length &&
      heads.length > 0 && heads.every((a) => a.includes(`brokerage_id=eq.${B}`) && a.includes("is_active=eq.true")), { got, want, heads: heads.slice(0, 3) })
  }

  // C4 — the readiness evaluator agrees with the rule on every grid pair, fresh and stale, enrichment pending or not
  const evaluate = fn(EVAL, "evaluateLeadReadiness")
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
  async function evaluateAll(leads: Row[], activities: Row[] = []): Promise<Record<string, string | null>> {
    const out: Record<string, string | null> = {}
    const mem = memSupabase({ leads, activities }, { uuidIds: true })
    ACTIVE = mem
    for (const l of leads) { const e: any = evaluate ? await attempt(() => evaluate(l.id)) : null; out[l.id] = e?.state ?? null }
    return out
  }
  {
    const variants: Row[] = []
    for (const r of grid) for (const [age, enr] of [[2, "completed"], [30, "completed"], [3, "pending"]] as Array<[number, string]>) {
      variants.push({ ...r, id: `${r.id}-${age}-${enr}`, lead_score: 46, enrichment_status: enr, created_at: daysAgo(age), last_contacted_at: null })
    }
    const states = await evaluateAll(variants)
    const off = variants.filter((v) => states[v.id] !== expected(v.lead_stage, v.lifecycle_state))
    check(`C4 the readiness evaluator gives every UNASSIGNED lead the rule's state — ${variants.length} cases (each grid pair fresh, 30 days quiet, enrichment pending): never "No activity 7+ days", never "AI qualifying" for a lead the ISA is not working`,
      !!evaluate && off.length === 0, off.slice(0, 4).map((v) => `${v.id} ${v.lead_stage}/${v.lifecycle_state} → ${states[v.id]} (want ${expected(v.lead_stage, v.lifecycle_state)})`))
    const stale = await evaluateAll([{ id: "s1", agent_id: A, lead_stage: "new", lifecycle_state: "assigned", lead_score: 60, enrichment_status: "completed", created_at: daysAgo(30), last_contacted_at: null }])
    control("the evaluator harness still reaches the quiet state — an ASSIGNED lead with nothing logged for 30 days reads stalled_no_response", stale.s1 === "stalled_no_response", stale)
  }

  // C5 — the preview Lead Desk: counts, header and awaiting line equal the row labels' tallies (derived from the data)
  const label = fn(LBL, "readinessLabel") ?? ((s: string) => s)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()
  const Header = LD.LeadDeskHeader
  const awaitLine = fn(LD, "awaitingAssignmentLine")
  const header = (stats: any) => (Header ? (() => { try { return renderToStaticMarkup(h(Header, { total: stats?.unassigned ?? 0, page: 1, totalPages: 1, unassigned: stats?.unassigned ?? null, assignable: stats?.ready_to_assign ?? null, onAssign: () => {}, renderImport: (p: boolean) => h("button", { "data-import": p ? "primary" : "secondary" }, "Import CSV") })) } catch (e) { return `THREW ${String((e as Error).message)}` } })() : "")
  const assignBtn = (html: string) => /<button[^>]*data-assign-leads[^>]*>[\s\S]*?<\/button>/.exec(html)?.[0] ?? ""
  // The ATTRIBUTE, not the word: the button's classes carry `disabled:` variants on every render.
  const isDisabled = (btn: string) => /^<button[^>]*\sdisabled=""/.test(btn)
  const titleOf = (btn: string) => (/^<button[^>]*\stitle="([^"]*)"/.exec(btn)?.[1] ?? "").replace(/&#x27;/g, "'")
  const names = (line: string, n: number, words: string) => {
    const w = words.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&")
    return new RegExp("(?:^|[ ,:])" + n + " " + w + "(?:,|$)").test(line)
  }
  async function desk(leads: Row[], tenant: string, activities: Row[] = []) {
    const e = await engineClient(PG, { leads })
    const readStats = fn(LD, "readLeadDeskStats")
    const got: any = readStats ? await attempt(() => readStats(e.client, { brokerageId: tenant, scope: { kind: "brokerage" } })) : null
    const mine = leads.filter((l) => l.brokerage_id === tenant && l.is_active && !l.agent_id)
    const states = await evaluateAll(mine.map((l) => ({ ...l })), activities)
    const tally: Record<string, number> = {}
    for (const l of mine) { const t = label(states[l.id]); tally[t] = (tally[t] ?? 0) + 1 }
    return { got, stats: got?.stats, tally, mine, html: header(got?.stats), line: got?.stats && awaitLine ? awaitLine(got.stats) : null }
  }
  const agrees = (d: Awaited<ReturnType<typeof desk>>) => {
    const ready = d.tally[label("ready_for_assignment")] ?? 0, ai = d.tally[label("ai_qualifying")] ?? 0, nq = d.tally[label("not_yet_qualified")] ?? 0
    const others = Object.keys(d.tally).filter((k) => ![label("ready_for_assignment"), label("ai_qualifying"), label("not_yet_qualified")].includes(k))
    const btn = visible(assignBtn(d.html))
    const btnOk = ready > 0 ? btn === `Assign leads (${ready})` && !isDisabled(assignBtn(d.html)) : isDisabled(assignBtn(d.html)) && !/\(\d+\)/.test(btn)
    const phrase = (s: string) => { const w = label(s); return /^[A-Z]{2}/.test(w) ? w : w.charAt(0).toLowerCase() + w.slice(1) }
    const line = String(d.line ?? "")
    const lineOk = line.startsWith(`${d.mine.length} unassigned`) &&
      ([["ready_for_assignment", ready], ["ai_qualifying", ai], ["not_yet_qualified", nq]] as Array<[string, number]>).every(([s, n]) => (n > 0) === names(line, n, phrase(s)))
    return { ok: d.got?.ok === true && d.stats.unassigned === d.mine.length && d.stats.ready_to_assign === ready && d.stats.ai_qualifying === ai && d.stats.not_qualified === nq && others.length === 0 && btnOk && lineOk,
      why: { stats: d.stats, tally: d.tally, others, btn, line } }
  }
  {
    const page = code("app/leads/page.tsx")
    const cardsAt = page.indexOf("data-lead-cards")
    const both = (page.match(/readinessLabel\(readiness\[lead\.id\]\)/g) ?? []).length >= 2 && cardsAt > 0 && page.slice(cardsAt).includes("readinessLabel(readiness[lead.id])")
    const db = FX.__err ? null : (FX.buildFixtures() as Record<string, Row[]>)
    const tenant = FX.TENANT as string
    const d = db ? await desk(db.leads ?? [], tenant, db.activities ?? []) : null
    const a = d ? agrees(d) : { ok: false, why: "fixtures did not load" }
    console.log(`    preview desk (derived this run): ${d ? `${d.mine.length} unassigned; labels ${JSON.stringify(d.tally)}; line "${d.line}"; button "${visible(assignBtn(d.html))}"` : "—"}`)
    check("C5 on the preview Lead Desk the counts are the row labels' tallies: \"Assign leads (N)\" is the number of rows that read \"Ready to assign\", the awaiting line names each label's count in its words, and no unassigned row carries a fourth label — at every width (the table and the phone cards print the same readiness map)",
      a.ok && both, a.why)
  }

  // C6 — ready and not-ready fixtures: the button, its title when nothing is ready, the line
  {
    const mk = (id: string, stage: string | null, life: string | null, extra: Row = {}): Row => ({ id, brokerage_id: B, is_active: true, agent_id: null, lead_stage: stage, lifecycle_state: life, reengagement_status: "none", lead_score: 55, enrichment_status: "completed", created_at: daysAgo(20), ...extra })
    const mixed = [mk("m1", "qualified", "isa_qualifying"), mk("m2", "new", "consented"), mk("m3", null, "appointment"), mk("m4", "new", "isa_qualifying", { enrichment_status: "pending", created_at: daysAgo(1) }), mk("m5", null, "unconsented"), mk("m6", "new", "long_term_nurture", { enrichment_status: "pending", lead_score: 30 })]
    const dm = await desk(mixed, B)
    const am = agrees(dm)
    check("C6 ready and not-ready leads together: the button counts only the ready ones, the line splits the rest by label, and each part is the row labels' tally",
      am.ok && (dm.stats?.ready_to_assign ?? 0) > 0 && (dm.stats?.not_qualified ?? 0) > 0 && (dm.stats?.ai_qualifying ?? 0) > 0, am.why)
    const notReady = [mk("n1", "new", "isa_qualifying"), mk("n2", null, "unconsented"), mk("n3", "stale", "raw")]
    const dn = await desk(notReady, B)
    const an = agrees(dn)
    const title = titleOf(assignBtn(dn.html))
    check("C6 none ready: Assign is DISABLED with no count, its title says why (none of the N unassigned leads is ready yet), and Import is the primary",
      an.ok && new RegExp(`None of the ${notReady.length} unassigned leads are ready to assign yet`).test(title) && /data-import="primary"/.test(dn.html), { ...an.why, title })
    const none = header({ unassigned: 0, ready_to_assign: 0, ai_qualifying: 0, not_qualified: 0 })
    control("the button finders read what React renders — with nothing unassigned the title says nothing is waiting and the disabled ATTRIBUTE is found; an enabled button's `disabled:` classes are not",
      titleOf(assignBtn(none)) === "No leads are waiting for assignment." && isDisabled(assignBtn(none)) && !isDisabled(`<button class="disabled:pointer-events-none" data-assign-leads>Assign leads (2)</button>`) &&
      names("24 unassigned: 6 ready to assign, 13 AI qualifying", 13, "AI qualifying") && !names("24 unassigned: 13 AI qualifying", 3, "AI qualifying"))
  }

  // C7 — the page wires the stat: the button's count, the line, the Unassigned tile
  {
    const page = code("app/leads/page.tsx")
    const tileAt = page.indexOf('<span className="text-xs text-amber-700 font-medium">Unassigned</span>')
    const tile = tileAt < 0 ? "" : page.slice(tileAt, page.indexOf("</button>", tileAt))
    check("C7 the page hands the header the ready count (assignable = ready_to_assign), prints the split line from the stat, and the Unassigned tile says how many are ready rather than \"Assign now\" over leads nobody may assign",
      /<LeadDeskHeader\b[\s\S]{0,500}?assignable=\{pipelineStats \? pipelineStats\.ready_to_assign : null\}/.test(page) && /awaitingAssignmentLine\(pipelineStats\)/.test(page) &&
      /pipelineStats\.ready_to_assign/.test(tile) && !/"Assign now"/.test(tile) && /readinessPhrase\("ready_for_assignment"\)/.test(tile), tile.slice(0, 300) || "tile not found")
  }

  // ═══ P · REGISTRATION ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("P · registration")
  {
    let pkg: any = null
    try { pkg = JSON.parse(read("package.json")) } catch { pkg = null }
    const chain = String(pkg?.scripts?.guard ?? "")
    check("P1 test:wave159-yc runs this file, and the guard chain runs it exactly once",
      pkg?.scripts?.["test:wave159-yc"] === "tsx scripts/wave159-yc-guard.ts" && (chain.match(/npm run test:wave159-yc(?![\w-])/g) ?? []).length === 1)
  }
  // A tripwire, not a check: any network call fails the run (global fetch refuses and counts).
  console.log(`    network calls: ${counters.fetch} (global fetch refuses and counts)`)
  if (counters.fetch !== 0) check("no network call was made", false, counters.fetch)

  console.log(`\n${passed} passed, ${failed} failed (${controls} of the checks are positive controls)`)
  console.log(failed === 0 ? "WAVE159_YC_PASS" : "WAVE159_YC_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_YC_FAIL"); process.exit(1) })
