#!/usr/bin/env tsx
/**
 * scripts/wave159-yk-guard.ts (npm run test:wave159-yk) — WAVE 159 · ROUND QZ · PASS 11 · FIX LANE YK.
 *
 * A REJECTED LEAD IS CLOSED. INTEGRATOR RULING under the owner's 2026-12-26 delegation, completing the owner's "Rejecting a lead
 * should prompt a reason": it leaves every active count, desk queue, readiness label and assignment door (one predicate,
 * app/types/lead-management.ts isLeadRejected / LEAD_NOT_REJECTED_FILTER), stays findable under status "rejected" with its
 * reason, has its queued work stopped (ledgered) with no consent record changed, is refused by manual / auto / bulk assignment,
 * and comes back only by a reopen with a reason, as not qualified yet.
 *
 *   R reject through rejectLead: retired, queues stopped and counted on the receipt, consent untouched
 *   N off the counts, the list, the readiness label; a fresh lead stays (positive control)
 *   I the AI ISA picks it up nowhere; no send, conversion, enrichment or re-scrape mints it again
 *   A assignment refuses it through every door; the panel's list is the button's count
 *   O reopen: refused without a reason with nothing written; with one, open again and not qualified yet
 *   P registration
 *
 * SIMULATED: scripts/in-memory-supabase.ts (counted writes) for the doors, the preview PostgREST engine for the filtered reads;
 * global fetch refuses and counts (must stay 0). No live row, no provider, no model.
 * Red at 703c22c93: every non-control check.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = process.cwd()
let passed = 0
let failed = 0
let controls = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : `\n      ${typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 600)}`}`) }
}
/** A POSITIVE CONTROL (CLAUDE.md §2). Green at the base too. */
function control(name: string, ok: boolean, detail?: unknown) { controls++; check(`POSITIVE CONTROL — ${name}`, ok, detail) }
const section = (s: string) => console.log(`\n${s}`)
const read = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
const code = (p: string) => stripComments(read(p))

// ─── seams, before any app module loads ─────────────────────────────────────────────────────────────────────────────
const W = globalThis as any
const counters = { fetch: 0 }
let ACTIVE: any = null
W.__YK__ = { client: () => ACTIVE }
W.fetch = async () => { counters.fetch++; throw new Error("network is disabled in this proof") }
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/headers": "const s={getAll:()=>[],get:()=>undefined,has:()=>false,set(){},delete(){}};export async function cookies(){return s};export async function headers(){return new Map()};export async function draftMode(){return {isEnabled:false,enable(){},disable(){}}}",
  "next/cache": "export function revalidatePath(){};export function revalidateTag(){};export function unstable_cache(f){return f};export function unstable_noStore(){};export function unstable_expireTag(){}",
  "@/lib/supabase/server": "export async function createClient(){return globalThis.__YK__.client()};export { createClient as createServerClient }",
  "@/lib/supabase/service": "export function createServiceClient(){return globalThis.__YK__.client()}",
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

// ─── the tenant ──────────────────────────────────────────────────────────────────────────────────────────────────────
const B = "b0000000-0000-4000-8000-0000000000d1"
const U_OWNER = "a0000000-0000-4000-8000-0000000000d1"
const U_AGENT = "a0000000-0000-4000-8000-0000000000d2"
const A = "c0000000-0000-4000-8000-0000000000d1"
const L = "d0000000-0000-4000-8000-0000000000d1"       // the lead that gets rejected (it WOULD be ready to assign)
const F = "d0000000-0000-4000-8000-0000000000d2"       // a fresh, ready lead
const G = "d0000000-0000-4000-8000-0000000000d3"       // a quiet lead the ISA is qualifying
const OLD = "2026-01-01T00:00:00.000Z"
const lead = (id: string, extra: Row = {}): Row => ({
  id, brokerage_id: B, agent_id: null, contact_id: null, first_name: "Zelda", last_name: id.slice(-2), email: `z${id.slice(-2)}@private.test`,
  phone: "5550001111", phone_digits: "5550001111", status: "new", notes: "Called twice.", is_active: true, ai_isa_owner: true,
  lead_stage: "new", lifecycle_state: "consented", tcpa_consent: true, tcpa_consent_source: "web_form", dnc_status: false,
  reengagement_status: null, created_at: OLD, updated_at: OLD, last_activity_at: OLD, motivation_confidence: 0.5, ...extra,
})
const QUEUES: Array<[string, string, Row]> = [
  ["sequences", "sequence_enrollments", { lead_id: L, status: "active" }],
  ["drafts", "agent_client_messages", { recipient_lead_id: L, recipient_contact_id: null, status: "proposed" }],
  ["mail", "direct_mail_campaigns", { lead_id: L, contact_id: null, status: "planning", approval_status: "approved" }],
  ["slaTimers", "lead_sla_tracking", { lead_id: L, completed_at: null }],
  ["followUpTasks", "activities", { entity_type: "lead", entity_id: L, status: "pending" }],
  ["autopilotPlans", "ai_autopilot_plans", { lead_id: L, is_active: true }],
]
const openWork = (table: string, r: Row) =>
  table === "lead_sla_tracking" ? r.completed_at === null : table === "ai_autopilot_plans" ? r.is_active === true : ["active", "planning", "proposed", "pending"].includes(r.status)

function world(leads: Row[], seat: string) {
  const tables: Record<string, Row[]> = {
    brokerages: [{ id: B, name: "Proof Realty" }],
    users: [{ id: U_OWNER, brokerage_id: B, user_type: "broker_owner", platform_role: null }, { id: U_AGENT, brokerage_id: B, user_type: "agent", platform_role: null }],
    agents: [{ id: A, user_id: U_AGENT, brokerage_id: B, is_active: true, team_id: null }],
    user_role_assignments: [], teams: [], team_members: [], agent_action_ledger: [], notifications: [], contacts: [], assignment_log: [],
    contact_suppression_list: [], lead_enrichment_queue: [], leads,
  }
  QUEUES.forEach(([, table, row], i) => {
    tables[table] = [...(tables[table] ?? []), { id: `q-${i}`, brokerage_id: B, ...row }, { id: `other-${i}`, brokerage_id: B, ...row, ...(table === "activities" ? { entity_id: F } : table === "agent_client_messages" ? { recipient_lead_id: F } : { lead_id: F }) }]
  })
  const mem = memSupabase(tables, { uuidIds: true })
  const client = {
    from: (t: string) => mem.from(t), tables: mem.tables, writes: mem.writes,
    auth: { getUser: async () => ({ data: { user: { id: seat, email: "seat@proof.test", user_metadata: {}, app_metadata: {} } }, error: null }) },
    rpc: async () => ({ data: null, error: null }),
  }
  ACTIVE = client
  return client
}
const row = (c: any, id: string): Row => (c.tables.leads as Row[]).find((r) => r.id === id) ?? {}
const receipts = (c: any): Row[] => (c.tables.agent_action_ledger ?? []) as Row[]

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
  console.log("wave159-yk — a rejected lead is closed")
  const [TYPES, ACT, SVC, PG, GATE, LABELS, DESK, FIN, ASSIGN, HANDLERS, TIER, LIFE, GHOST, STALE, ISA, SCRAPE, CREATOR, ENRICH, APP] = [
    await load("app/types/lead-management.ts"), await load("app/actions/lead-management.ts"), await load("lib/application/lead-application-service.ts"),
    await load("scripts/preview/postgrest.ts"), await load("lib/lead-assignment/rule-matcher.ts"), await load("lib/lead-readiness/readiness-labels.ts"),
    await load("app/leads/lead-desk-view.tsx"), await load("lib/contact-promotion/conversion-finality.ts"), await load("app/actions/lead-assignment/assign-lead.ts"),
    await load("lib/kernel/lead-acquisition-handlers.ts"), await load("lib/lead-assignment/tier-routing.ts"), await load("app/actions/lead-lifecycle.ts"),
    await load("lib/ai-isa/ghost-reengagement.ts"), await load("lib/lead-assignment/stale-lead-detector.ts"), await load("lib/kernel/ai-isa.ts"),
    await load("lib/kernel/scraping.ts"), await load("lib/contact-promotion/contact-creator.ts"), await load("lib/enrichment/lead-enrichment-core.ts"), null,
  ]
  const said = (v: unknown) => JSON.stringify(v ?? null)

  section("R — reject: retired, its queued work stopped and ledgered, consent untouched")
  const c = world([lead(L), lead(F), lead(G, { lifecycle_state: "isa_qualifying", tcpa_consent: false, reengagement_status: "active" })], U_OWNER)
  control("before the reject every queue holds open work for the lead", QUEUES.every(([, t]) => (c.tables[t] as Row[]).some((r) => r.id.startsWith("q-") && openWork(t, r))))
  const rejected = await attempt(() => fn(ACT, "rejectLead")!(L, { code: "has_another_agent" }))
  control("the reject itself lands (status rejected)", rejected?.success === true && row(c, L).status === "rejected", rejected)
  check("R1 the rejected lead is retired: is_active false and the AI ISA no longer owns it", row(c, L).is_active === false && row(c, L).ai_isa_owner === false, row(c, L))
  for (const [queue, table] of QUEUES) {
    const rows = (c.tables[table] ?? []) as Row[]
    const mine = rows.find((r) => r.id.startsWith("q-"))
    check(`R2 queued ${queue} stopped`, !!mine && !openWork(table, mine), mine)
    control(`another lead's ${queue} is left alone`, rows.some((r) => r.id.startsWith("other-") && openWork(table, r)))
  }
  const stopped = (receipts(c)[0]?.detail as any)?.governance?.stopped_work
  check("R3 the ledger row says what was stopped, per queue, with nothing refused", !!stopped && QUEUES.every(([q]) => stopped[q] === 1) && Array.isArray(stopped.notStopped) && stopped.notStopped.length === 0, receipts(c)[0]?.detail)
  const consent = row(c, L)
  check("R4 a rejection is not an opt-out: consent columns unchanged, no suppression row, no opt-out stamp",
    row(c, L).status === "rejected" && row(c, L).is_active === false && consent.tcpa_consent === true && consent.tcpa_consent_source === "web_form" && consent.dnc_status === false && !consent.opted_out_at && (c.tables.contact_suppression_list as Row[]).length === 0, consent)

  section("N — off every live surface, findable as rejected")
  const not = TYPES.LEAD_NOT_REJECTED_FILTER
  // A row rejected BEFORE this change is still is_active: the predicate, not the flag, must close it.
  const legacy = { ...row(c, L), id: "d0000000-0000-4000-8000-0000000000d4", is_active: true, ai_isa_owner: true, lifecycle_state: "isa_qualifying", reengagement_status: "active", first_name: "Legacy" }
  const db: Record<string, Row[]> = { ...(c.tables as Record<string, Row[]>), leads: [...(c.tables.leads as Row[]), legacy] }
  const engine = await engineClient(PG, db)
  const seat = (id: string) => ({ from: (t: string) => engine.client.from(t), rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: { id } }, error: null }) } })
  ACTIVE = seat(U_OWNER)
  const stats = await attempt(() => fn(DESK, "readLeadDeskStats")!(ACTIVE, { brokerageId: B, scope: { kind: "brokerage", brokerageId: B } }))
  const s = stats?.stats ?? {}
  check("N1 the desk counts leave the rejected leads out (2 unassigned, 1 ready, 1 AI qualifying)", s.unassigned === 2 && s.ready_to_assign === 1 && s.ai_qualifying === 1 && s.isa_working === 1, stats)
  control("the fresh lead is in those counts", s.ready_to_assign >= 1, stats)
  const list = await attempt(() => fn(SVC, "serviceGetLeads")!(null, B, { adminView: true }))
  const ids = (list?.leads ?? []).map((r: Row) => r.id)
  check("N2 the desk list (no status filter) omits rejected leads, legacy ones too", ids.length > 0 && !ids.includes(L) && !ids.includes(legacy.id) && list.total === 2, said(ids))
  control("the desk list holds the fresh lead", ids.includes(F), said(ids))
  const found = await attempt(() => fn(SVC, "serviceGetLeads")!(null, B, { adminView: true, status: "rejected" }))
  control("status rejected finds it, with its reason in the notes", (found?.leads ?? []).some((r: Row) => r.id === L && /Rejected \d{4}-\d{2}-\d{2}: Already working with another agent/.test(r.notes)), found)
  check("N3 the reason shown on the desk is that line", /^Rejected .*Already working with another agent$/.test(fn(TYPES, "leadRejectionLine")?.(row(c, L).notes) ?? ""), row(c, L).notes)
  check("N4 the readiness words are Rejected, never Ready to assign", fn(LABELS, "readinessLabel")?.("rejected") === "Rejected" && /state: "rejected"/.test(code("lib/lead-readiness/readiness-evaluator.ts")))
  check("N5 the one predicate's database spelling keeps a NULL status and drops rejected", typeof not === "string" && /status\.is\.null/.test(not) && /status\.neq\.rejected/.test(not))

  section("I — nothing works it")
  const ghosts: string[] = await attempt(() => fn(GHOST, "detectGhostLeads")!(B, 7))
  check("I1 the ISA ghost picker skips a rejected lead", Array.isArray(ghosts) && ghosts.length > 0 && !ghosts.includes(L) && !ghosts.includes(legacy.id), said(ghosts))
  control("the ghost picker still picks the quiet lead the ISA is working", Array.isArray(ghosts) && ghosts.includes(G), said(ghosts))
  const stale: any[] = await attempt(() => fn(STALE, "detectStaleLeads")!(B))
  check("I2 the stale sweep raises no alert for a rejected lead", Array.isArray(stale) && stale.length > 0 && !stale.some((r) => r.id === L || r.id === legacy.id), said(stale?.map?.((r) => r.id)))
  const ws = await attempt(() => fn(ISA, "loadAiIsaWorkspace")!({ ctx: { brokerageId: B } }))
  const queue = (ws?.data?.queue ?? []).map((r: Row) => r.id)
  check("I3 the AI ISA's queue does not hold the lead the desk just rejected", queue.length > 0 && !queue.includes(L), ws?.error ?? said(queue))
  ACTIVE = c
  const elig = await attempt(() => fn(ISA, "evaluateAiIsaEligibility")!({ ctx: { brokerageId: B }, leadId: L }))
  check("I4 AI ISA eligibility blocks it", /rejected/i.test(said(elig?.data?.blockers)), elig)
  const send = await attempt(() => fn(FIN, "assertLeadNotConverted")!(c, L, { brokerageId: B }))
  check("I5 the send / booking / sequence guard refuses it (lead_rejected)", send?.allowed === false && send?.code === "lead_rejected", send)
  const open = await attempt(() => fn(FIN, "assertLeadNotConverted")!(c, F, { brokerageId: B }))
  control("the guard still allows the fresh lead", open?.allowed === true, open)
  const part = await attempt(() => fn(FIN, "partitionConvertedLeads")!(c, [L, F]))
  check("I6 a batch sweep does not get it back as open", said(part?.open) === said([F]), part)
  const contactsBefore = (c.tables.contacts as Row[]).length
  const conv = await attempt(() => fn(CREATOR, "createContactFromLead")!(c, { leadId: L, lead: row(c, L), agentId: A, brokerageId: B }))
  check("I7 it is never converted into a contact", /rejected/i.test(said(conv)) && (c.tables.contacts as Row[]).length === contactsBefore, conv)
  const enr = await attempt(() => fn(ENRICH, "queueLeadEnrichment")!({ leadId: L, brokerageId: B, triggerType: "manual_request", supabase: c }))
  check("I8 nothing is bought about it (enrichment refused, nothing queued)", enr?.queued === false && /rejected/i.test(said(enr)) && (c.tables.lead_enrichment_queue as Row[]).length === 0, enr)
  ACTIVE = seat(U_OWNER)
  const dup = await attempt(() => fn(SCRAPE, "dedupRawAgainstLeadAndContact")!({ brokerageId: B, rawRecordId: "r-1", email: row(c, L).email }))
  check("I9 a re-scrape matches the rejected lead instead of minting the person again", dup?.isDuplicate === true && dup?.matchId === L, dup)

  section("A — assignment refuses it; the panel agrees with the button")
  const gate = fn(GATE, "evaluateAssignmentEligibility")!
  const g = gate("qualified", "consented", "rejected")
  check("A1 THE assignment gate refuses a rejected lead in plain words", g.ok === false && /rejected/i.test(g.reason) && /Reopen/.test(g.reason), g)
  control("the same stage and state without the rejection passes", gate("qualified", "consented", "new").ok === true && gate("qualified", "consented").ok === true)
  const c2 = world([lead(L, { status: "rejected", is_active: true }), lead(F)], U_OWNER)
  const writesBefore = c2.writes.length
  const manual = await attempt(() => fn(ASSIGN, "manualAssignLead")!(L, A))
  check("A2 manual assignment refuses it, writing nothing", /rejected/i.test(said(manual)) && c2.writes.length === writesBefore, manual)
  const auto = await attempt(() => fn(ASSIGN, "assignLead")!(L))
  check("A3 auto-assign (the panel's per-lead and Assign all) refuses it", auto?.assigned === false && /rejected/i.test(auto?.reason ?? "") && !row(c2, L).agent_id, auto)
  const tier = await attempt(() => fn(TIER, "autoAssignLead")!({ leadId: L, brokerageId: B, trigger: "positive_feedback" }))
  check("A4 the unattended assigner refuses it", tier?.assigned === false && /rejected/i.test(tier?.reason ?? ""), tier)
  const hand = await attempt(() => fn(HANDLERS, "handleLeadAssigned")!({ leadId: L, brokerageId: B, agentId: A, method: "manual", scoreAtAssignment: 0 }))
  check("A5 the one commit door every assignment uses refuses it", /rejected/i.test(said(hand?.threw)) && !row(c2, L).agent_id, hand)
  const engine2 = await engineClient(PG, { ...(c.tables as Record<string, Row[]>), leads: [...(c.tables.leads as Row[]), legacy] })
  ACTIVE = { from: (t: string) => engine2.client.from(t), rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: { id: U_OWNER } }, error: null }) } }
  const panel = await attempt(() => fn(LIFE, "listUnassignedLeads")!({ brokerageId: B, limit: 500 }))
  const listed = (panel?.leads ?? []).map((r: Row) => r.id)
  check("A6 the panel lists exactly the leads the button counts, and counts the rest", said(listed) === said([F]) && panel.total === s.ready_to_assign && panel.waiting?.ai_qualifying === 1 && panel.waiting?.not_qualified === 0, panel)
  const panelSrc = code("app/components/leads/AdminAssignmentPanel.tsx")
  check("A7 the panel says Assign all ready (N), prints the rest by label and truncates nothing", /Assign all ready \(\{pendingLeads\.length\}\)/.test(panelSrc) && /readinessPhrase\("ai_qualifying"\)/.test(panelSrc) && !/leads\.slice\(0, 10\)/.test(panelSrc))

  section("O — reopen: a reason, or nothing")
  const c3 = world([lead(L), lead(F)], U_OWNER)
  await attempt(() => fn(ACT, "rejectLead")!(L, { code: "duplicate" }))
  const reopen = fn(ACT, "reopenLead")
  const w0 = c3.writes.length
  const none = reopen ? await attempt(() => reopen(L, "   ")) : null
  check("O1 a reopen with no reason is refused and nothing is written or ledgered", none?.success === false && /why/i.test(none?.error ?? "") && c3.writes.length === w0 && row(c3, L).status === "rejected", none)
  ACTIVE = { ...c3, auth: { getUser: async () => ({ data: { user: { id: U_AGENT, user_metadata: {}, app_metadata: {} } }, error: null }) } }
  const asAgent = reopen ? await attempt(() => reopen(L, "please")) : null
  check("O2 an agent seat cannot reopen", asAgent?.success === false && row(c3, L).status === "rejected", asAgent)
  ACTIVE = c3
  const back = reopen ? await attempt(() => reopen(L, "Not a duplicate after all")) : null
  const r = row(c3, L)
  check("O3 a reopen with a reason restores it (open, active)", back?.success === true && r.status === "new" && r.is_active === true, back)
  check("O4 it comes back not qualified yet (the gate refuses it)", r.status === "new" && gate(r.lead_stage, r.lifecycle_state, r.status).ok === false && fn(LABELS, "unassignedReadinessState")!(r.lead_stage, r.lifecycle_state) === "not_yet_qualified", r)
  check("O5 the notes keep what was there, the rejection line, and gain the reopen line", /^Called twice\.\n\nRejected \d{4}-\d{2}-\d{2}: Duplicate of another lead\n\nReopened \d{4}-\d{2}-\d{2}: Not a duplicate after all$/.test(r.notes ?? ""), r.notes)
  check("O6 the reopen is ledgered, without the reason's text; consent unchanged", receipts(c3).some((x) => x.action === "lead.lifecycle.reopen" && x.status === "executed") && !/after all/.test(said(receipts(c3))) && r.tcpa_consent === true, receipts(c3).map((x) => [x.action, x.status]))
  const twice = reopen ? await attempt(() => reopen(F, "why not")) : null
  check("O7 reopening a lead that is not rejected is refused", twice?.success === false && /not rejected/i.test(twice?.error ?? ""), twice)
  const page = code("app/leads/page.tsx")
  check("O8 the desk offers Reopen on a rejected row, shows its reason, and asks through the action's own rule", /isLeadRejected\(lead\.status\)/.test(page) && /data-reopen-lead-dialog/.test(page) && /decideLeadReopenReason\(reopenReason\)/.test(page) && /reopenLead\(lead\.id/.test(page) && /data-rejection-reason/.test(page))

  section("P — registration")
  const pkg = JSON.parse(read("package.json") || "{}")
  check("P1 test:wave159-yk runs exactly once in the chain", pkg.scripts?.["test:wave159-yk"] === "tsx scripts/wave159-yk-guard.ts" && (String(pkg.scripts?.guard ?? "").match(/npm run test:wave159-yk(?![\w-])/g) ?? []).length === 1)
  check("P2 no network call was made", counters.fetch === 0 && rejected?.success === true, counters.fetch)

  console.log(`\n${passed} passed, ${failed} failed (${controls} positive controls)`)
  if (failed === 0) console.log("WAVE159_YK_PASS")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
