#!/usr/bin/env tsx
/**
 * WAVE 159 · ROUND Z · LANE ZL — LEAD OWNERSHIP AND CONTACT ASSIGNMENT (gates Z10, Z11, RA04).
 *
 *   Z10   a lead belongs to its brokerage; no cross-tenant promotion or re-homing without the lawful door (platform distribution
 *         of a PARKED lead); contacts go to ACTIVE agents of the tenant through the canonical path, with the reason recorded.
 *   Z11   territory collision (deterministic tie-break, said) · office transfer (reach follows the agent, history intact) ·
 *         inactive agent (never assigned) · two coordinators on one deal · opt-out (no outreach assignment) · manual override
 *         (authorized seat only, audited with its reason) · agent B never reads agent A's contacts · unknown settings → the
 *         brokerage's queue, never a random agent (fail closed).
 *   RA04  concurrent runs on the same lead / contact: no double spend (the action-ledger idempotency the enrichment door rides),
 *         no double contact and no raced assignment (the lead claim is a compare-and-set), no double distribution; the field
 *         arbiter picks the cheaper adequate source, never spends past the budget, never promotes a refused / unauthorized one.
 *
 * Every product door is driven for real over the in-memory client (scripts/in-memory-supabase.ts) with its state read back; only
 * leaf side effects (notifications, welcome, audiences, the action plan) are recorded stubs. Races are real interleavings: two
 * runs started together with Promise.all — the in-memory client answers at each await, so the runs interleave exactly where a
 * live database would let them.
 *
 * RED AT BASE: W159ZL_ROOT=<tree> loads every product module from that tree (the guard itself always runs from this tree).
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 node --conditions=react-server --import tsx scripts/wave159-zl-guard.ts
 *       (package.json: npm run test:wave159-zl)
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159ZL_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; out(`  ✓ ${name}`) }
  else { failed++; fails.push(name); out(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => out(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
// The guard's own output goes through the console captured HERE, once, before anything can replace it. `quiet` silences product
// logging by DEPTH: two quiet runs interleaved under Promise.all (the RA04 races) must not restore each other's silencer — a
// save-and-restore pair would leave the console muted for the rest of the run whenever the second run finishes first, and the
// guard would then exit with no verdict line at all.
const REAL = { error: console.error, warn: console.warn, log: console.log }
const out = (...a: unknown[]) => REAL.log(...a)
let quietDepth = 0
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  if (quietDepth++ === 0) { console.error = () => {}; console.warn = () => {}; console.log = () => {} }
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { if (--quietDepth === 0) { console.error = REAL.error; console.warn = REAL.warn; console.log = REAL.log } }
}
const threw = (r: unknown): string | null => (r && typeof r === "object" && "__threw" in (r as Row) ? String((r as Row).__threw) : null)

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZL = { mem: null as MemClient | null, session: null as unknown, events: [] as Row[], welcomes: 0 }

/** The in-memory client, plus `{ count: "exact" }` (the fake does not count): a counted write is re-read through `.select()`
 *  (the rows it matched), a counted read returns its row count — so count-based doors (reassignContactAction) run for real. */
function wrapBuilder(inner: any): any {
  let want: null | "write" | "head" | "rows" = null
  let cur = inner
  const p: any = new Proxy({}, {
    get(_o, k) {
      if (k === "then") {
        return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
          if (want === "write") return cur.select("id").then((r: Row) => res({ data: null, error: r.error ?? null, count: r.error ? null : (Array.isArray(r.data) ? r.data.length : 0) }), rej)
          if (want === "head" || want === "rows") return cur.then((r: Row) => res({ data: want === "head" ? null : r.data, error: r.error ?? null, count: r.error ? null : (Array.isArray(r.data) ? r.data.length : 0) }), rej)
          return cur.then(res, rej)
        }
      }
      return (...args: any[]) => {
        if ((k === "update" || k === "delete") && args[args.length - 1]?.count === "exact") { want = "write"; cur = k === "update" ? cur.update(args[0]) : cur.delete(); return p }
        if (k === "select" && args[1]?.count === "exact") { want = args[1].head ? "head" : "rows"; cur = cur.select(args[0]); return p }
        const r = cur[k](...args)
        if (k === "maybeSingle" || k === "single") return r
        cur = r
        return p
      }
    },
  })
  return p
}
G.__ZL.db = () => {
  const m = G.__ZL.mem as MemClient
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => wrapBuilder(t.from(tb)) : t[k]) })
}
const S = "globalThis.__ZL"
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const ACTING = aliasPath("lib/platform/acting-context")
const SESSION_CTX = `export async function getAgentContext(){ return ${S}.session ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.session ? { id: ${S}.session.userId } : null }, error: null }) }, from: (t) => ${S}.db().from(t) } }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-zl-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_cache(f){ return f }",
  "@/lib/ai/models": `export async function generateTextRouted(){ return { text: "fixture" } }`,
  "@/lib/identity/get-agent-context": SESSION_CTX,
  "@/lib/identity": `${SESSION_CTX}${ACTING ? `; export { resolveWriteContext, resolveActingContext, READ_ONLY_ACTING_ERROR } from ${JSON.stringify(pathToFileURL(ACTING).href)}` : ""}`,
  // Leaf side effects of the handoff — RECORDED, never sent. The handoff itself (claim, assignment_log, conversion) is real.
  "@/lib/kernel/write-sentinel": `export async function sentinelWrite(_svc, p){ try { return await p } catch (e) { return { data: null, error: { message: String(e) } } } } export async function recordBestEffortLoss(){}`,
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/lead-governance/multi-factor-scorer": "export function calculateLeadScore(){ return { score: 0 } }",
  "@/lib/lead-governance/routing-evaluator": "export function evaluateRoutingEligibility(){ return { eligible: true } }",
  "@/lib/contact-promotion/history-carry": "export async function carryLeadHistoryToContact(){ return { warnings: [], repointed: {}, moved: {} } }",
  "@/lib/contact-promotion/lead-deactivator": "export async function deactivateLead(){ return { success: true } }",
  "@/lib/agent-orchestration/action-plan-generator": `export async function generateAgentActionPlan(){ return { ok: false, reason: "fixture" } } export async function persistAgentActionPlan(){ return { written: 0, warnings: [] } }`,
  "@/lib/audiences/audience-sync": "export async function onLeadConvertedForAudience(){}",
  "@/lib/content/newsletter-enrollment": "export async function enrollContactInNewsletter(){}",
  "@/lib/contact-pipeline/contact-capture": "export async function queueContactEnrichmentAndScore(){}",
  "@/lib/contact-promotion/conversion-welcome": `export async function deliverConversionWelcome(){ ${S}.welcomes++; return { warnings: [], portalGranted: false, videoReason: "fixture", timing: "fixture", emailState: null, timingReason: "fixture" } }`,
  "@/lib/kernel/resource-allocation": `export async function consultLeadAssignmentRecommendation(){ return { mode: "off", note: "", consumeAgentId: null } }`,
  "@/lib/kernel/emit": `export async function emitKernelEvent(e){ ${S}.events.push(e); return { ok: true } } export function asWriteResult(){ return { data: null, error: null } }`,
  "@/lib/kernel/relationship-graph": "export async function deriveOpportunityOwnership(){ return { errors: [], degraded: false } }",
  "@/lib/kernel/tenancy-principal": "export async function isTenancyPrincipal(){ return false }",
  "@/lib/kernel/person-identity": `export async function resolvePerson(){ return { ok: false, reason: "no_identity_anchor" } } export async function linkPersonEvidence(){ return { ok: true } }`,
}
/** Stubs matched on the RESOLVED file (relative imports): the lead-cost lookup the converter makes is not under test. */
const SUFFIX_STUBS: Record<string, string> = {
  "/lib/contact-promotion/acquisition-cost.ts": "export async function resolveLeadAcquisitionCost(){ return { acquisitionCost: null, warnings: [] } }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
    for (const [suffix, code] of Object.entries(SUFFIX_STUBS)) if (String(r?.url ?? "").endsWith(suffix)) return { url: dataUrl(code), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }
const rows = (t: string): Row[] => ((G.__ZL.mem as MemClient).tables[t] ?? []) as Row[]
const db = () => G.__ZL.db()

// ── fixed ids (uuid-shaped, hex only) ───────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const L1 = id("2", 1), L2 = id("2", 2), LB = id("2", 3)
const U_ADM = id("a", 1), U_ADM2 = id("a", 2), U_SALLY = id("a", 3), U_BETTY = id("a", 4), U_FRANK = id("a", 5), U_GONE = id("a", 6)
const U_BADM = id("b", 1), U_BAG = id("b", 2)
const AG_SALLY = id("c", 1), AG_BETTY = id("c", 2), AG_FRANK = id("c", 3), AG_GONE = id("c", 4), AG_B = id("c", 9)
const CL_S = id("d", 1), CL_B = id("d", 4), CL_X = id("d", 9)
const C_SALLY = id("e", 1), C_BETTY = id("e", 2)
const TC_JAKE = id("7", 1), TC_GERALD = id("7", 2), TC_OFF = id("7", 3), TC_B = id("7", 4)
const D1 = id("6", 1)
let leadSeq = 0
const nextLead = () => id("f", ++leadSeq)

const usr = (uid: string, b: string, t: string, loc: string | null, first: string, last: string): Row =>
  ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id: loc, team_id: null, first_name: first, last_name: last, email: `seat-${uid.slice(-2)}@example.test` })
const ag = (aid: string, uid: string, b: string, loc: string | null, more: Row = {}): Row =>
  ({ id: aid, user_id: uid, brokerage_id: b, team_id: null, location_id: loc, is_active: true, specializations: [], languages: [], covering_agent_id: null, coverage_until: null, created_at: "2026-01-01T00:00:00.000Z", ...more })
const office = (lid: string, b: string, name: string, mgr: string | null): Row => ({ id: lid, brokerage_id: b, status: "active", name, managing_broker_user_id: mgr })
const claim = (cid: string, b: string, uid: string, zip: string): Row => ({ id: cid, brokerage_id: b, agent_user_id: uid, team_id: null, zip_code: zip, active: true, is_primary: false, city: null, state: "FL" })
const terms = (over: Row = {}): Row => ({ eligible: true, officeId: L1, startsOn: null, endsOn: null, leadCapacity: null, priority: 1, fallbackAgentUserId: null, ...over })

/** Tenant A: two offices (one: Sally May, Betty White, Frank; two: nobody yet), a departed agent; tenant B next door. */
function world(o: { defaultMethod?: string; collision?: boolean; memOpts?: Parameters<typeof memSupabase>[1]; betty?: Row } = {}): MemClient {
  const claims = o.collision ? [claim(CL_S, BA, U_SALLY, "32583"), claim(CL_B, BA, U_BETTY, "32583"), claim(CL_X, BB, U_BAG, "32583")] : []
  const policyA = o.collision ? { territory_routing: { claims: { [CL_S]: terms(), [CL_B]: terms() } } } : {}
  return memSupabase({
    brokerages: [
      { id: BA, plan_tier: "multi_location", default_assignment_method: o.defaultMethod ?? "load_balance", billing_metadata: {} },
      { id: BB, plan_tier: "multi_location", default_assignment_method: "load_balance", billing_metadata: {} },
    ],
    locations: [office(L1, BA, "Office One", U_ADM), office(L2, BA, "Office Two", U_ADM2), office(LB, BB, "Other Tenant Office", U_BADM)],
    users: [
      usr(U_ADM, BA, "broker", L1, "Avery", "Admin"), usr(U_ADM2, BA, "broker", L2, "Blake", "Broker"),
      usr(U_SALLY, BA, "agent", L1, "Sally", "May"), usr(U_BETTY, BA, "agent", L1, "Betty", "White"), usr(U_FRANK, BA, "agent", L1, "Frank", "Field"),
      usr(U_GONE, BA, "agent", L1, "Gwen", "Gone"), usr(U_BADM, BB, "broker_owner", LB, "Other", "Owner"), usr(U_BAG, BB, "agent", LB, "Other", "Agent"),
    ],
    agents: [
      ag(AG_SALLY, U_SALLY, BA, L1), ag(AG_BETTY, U_BETTY, BA, L1, { specializations: ["sellers"], languages: ["Spanish"], ...(o.betty ?? {}) }), ag(AG_FRANK, U_FRANK, BA, L1),
      ag(AG_GONE, U_GONE, BA, L1, { is_active: false }), ag(AG_B, U_BAG, BB, LB),
    ],
    subscriber_service_areas: claims,
    brokerage_settings: [
      { id: id("9", 1), brokerage_id: BA, updated_at: "2026-12-01T00:00:00.000Z", settings: policyA },
      { id: id("9", 2), brokerage_id: BB, updated_at: "2026-12-01T00:00:00.000Z", settings: { territory_routing: { claims: { [CL_X]: terms({ officeId: LB }) } } } },
    ],
    contacts: [
      { id: C_SALLY, contact_id: id("e", 11), brokerage_id: BA, agent_id: AG_SALLY, team_id: null, location_id: L1, first_name: "Carla", last_name: "Client", email: "carla@example.test", deleted_at: null },
      { id: C_BETTY, contact_id: id("e", 12), brokerage_id: BA, agent_id: AG_BETTY, team_id: null, location_id: L1, first_name: "Ben", last_name: "Buyer", email: "ben@example.test", deleted_at: null },
    ],
    assignment_log: [{ id: id("5", 1), lead_id: id("f", 900), brokerage_id: BA, agent_id: AG_SALLY, assignment_method: "geo_based", routing_reason: "territory: fixture history", created_at: "2026-11-01T00:00:00.000Z" }],
    leads: [], assignment_rules: [], lifecycle_events: [], lead_sla_tracking: [], teams: [], organization_members: [], user_role_assignments: [],
    agent_action_ledger: [], tenant_policy_versions: [], farm_territories: [], platform_lead_distributions: [], raw_scraped_leads: [],
    notifications: [], transactions: [], tasks: [], showings: [], agent_retention_scores: [], property_alerts: [], transaction_participants: [],
    platform_suppression_list: [],
  }, { uuidIds: true, ...(o.memOpts ?? {}) })
}

const lead = (over: Row = {}): Row => ({
  id: nextLead(), brokerage_id: BA, lifecycle_state: "consented", lead_stage: "qualified", lead_score: 70, property_zip_code: "32583",
  source: "web", urgency_level: "medium", agent_id: null, motivation_type: "selling", persona: "downsizer", lead_type: null, timeline: null,
  property_type: null, dnc_status: false, call_stop_flag: false, email_opt_out: false, sms_opt_out: false, phone_opt_out: false,
  opt_out_channels: [], reengagement_status: null, first_name: "Pat", last_name: "Person", email: null, phone: null, is_active: true,
  contact_id: null, source_origin: "brokerage", distribution_brokerage_id: null, raw_record_id: null, ...over,
})
function seat(userId: string, brokerageId: string, userType: string, agentId: string | null = null) {
  G.__ZL.session = { userId, agentId, brokerageId, teamId: null, userType, role: userType, isAuthenticated: true }
}

out(`wave159-zl-guard — ROOT ${AT_BASE ? `${ROOT} (BASE)` : "(this tree)"}`)
// Fail closed on a run that never reaches its verdict (an await that never settles, a crash past the checks): no verdict line is
// never read as a pass.
let verdictPrinted = false
process.on("exit", (code) => { if (!verdictPrinted) { REAL.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_ZL_FAIL\n  FAILED: the run ended before its verdict (exit ${code})`); process.exitCode = 1 } })

// ── modules (from ROOT) ─────────────────────────────────────────────────────────────────────────────────────────────────────
const tr = await load("lib/lead-assignment/tier-routing.ts")
const ca = await load("lib/lead-assignment/contact-assignment.ts")
const rm = await load("lib/lead-assignment/rule-matcher.ts")
const lah = await load("lib/kernel/lead-acquisition-handlers.ts")
const cc = await load("lib/contact-promotion/contact-creator.ts")
const de = await load("lib/platform/distribution-engine.ts")
const cra = await load("app/actions/contact-reassignment.ts")
const cacc = await load("lib/auth/contact-access.ts")
const pool = await load("lib/transactions/tc-pool.ts")
const cov = await load("lib/agents/coverage-mode.ts")
const ledger = await load("lib/kernel/action-ledger.ts")
const rail = await load("lib/ai-isa/property-lookup-rail.ts")

const autoAssign = async (l: Row): Promise<Row> => {
  rows("leads").push(l)
  const r = await quiet(() => tr.autoAssignLead({ leadId: l.id, brokerageId: l.brokerage_id, trigger: "ai_isa_qualified" }))
  return (threw(r) ? { assigned: false, reason: `threw: ${threw(r)}` } : r) as Row
}
const leadRow = (lid: string) => rows("leads").find((r) => r.id === lid) ?? {}
const contactsOf = (lid: string) => rows("contacts").filter((c) => String(c.notes ?? "").includes(lid) || c.source_lead_id === lid || rows("leads").some((l) => l.id === lid && l.contact_id === c.id))
const logsOf = (lid: string) => rows("assignment_log").filter((r) => r.lead_id === lid)
const newContacts = (before: number) => rows("contacts").slice(before)

section("HARNESS — positive controls")
{
  const probe = memSupabase({ t: [{ id: "a" }, { id: "b" }] }); G.__ZL.mem = probe
  const counted = await db().from("t").update({ x: 1 }, { count: "exact" }).eq("id", "a")
  check("HARNESS POSITIVE — control: a counted write through the harness reports what it matched (1), not undefined", counted.count === 1 && counted.error === null, counted)
  const none = await db().from("t").update({ x: 1 }, { count: "exact" }).eq("id", "zzz")
  check("HARNESS POSITIVE — control: a counted write that matched nothing reports 0", none.count === 0, none)
  check("HARNESS POSITIVE — control: the routers, the handoff and the converter loaded from ROOT", !tr.__err && !ca.__err && !lah.__err && !cc.__err, tr.__err ?? ca.__err ?? lah.__err ?? cc.__err)
  check("HARNESS POSITIVE — control: the distribution, reassignment, contact gate, coordinator pool and ledger loaded from ROOT", !de.__err && !cra.__err && !cacc.__err && !pool.__err && !ledger.__err, de.__err ?? cra.__err ?? cacc.__err ?? pool.__err ?? ledger.__err)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Z10 — a lead belongs to its brokerage
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
section("Z10 — a lead belongs to its brokerage; contacts go to ACTIVE agents of the tenant, with the reason")
{
  G.__ZL.mem = world()
  const before = rows("contacts").length
  const l = lead({ property_zip_code: "32501" })
  const r = await autoAssign(l)
  const made = newContacts(before)
  check("Z10 POSITIVE — a qualified lead of tenant A is assigned to an ACTIVE agent of tenant A (autoAssignLead → handleLeadAssigned)", r.assigned === true && [AG_SALLY, AG_BETTY, AG_FRANK].includes(String(r.agentId)) && leadRow(l.id).agent_id === r.agentId, r)
  check("Z10 POSITIVE — state read back: ONE assignment_log row, tenant A, the agent picked, with the routing reason recorded", logsOf(l.id).length === 1 && logsOf(l.id)[0].brokerage_id === BA && logsOf(l.id)[0].agent_id === r.agentId && String(logsOf(l.id)[0].routing_reason ?? "").length > 0, logsOf(l.id))
  check("Z10 POSITIVE — state read back: ONE contact, in tenant A, owned by that agent (the lossless converter)", made.length === 1 && made[0].brokerage_id === BA && made[0].agent_id === r.agentId, made.map((c) => ({ b: c.brokerage_id, a: c.agent_id })))
  check("Z10 POSITIVE — the departed agent (is_active false) is never the pick", r.agentId !== AG_GONE, r.agentId)

  // Cross-tenant handoff: tenant B's id + B's agent on A's lead.
  G.__ZL.mem = world()
  const la = lead(); rows("leads").push(la)
  const beforeB = rows("contacts").length
  const x = await quiet(() => lah.handleLeadAssigned({ leadId: la.id, brokerageId: BB, agentId: AG_B, method: "manual", scoreAtAssignment: 0 }))
  check("Z10 NEGATIVE — handleLeadAssigned with tenant B's id and agent on tenant A's lead is REFUSED (thrown) — no cross-tenant handoff", !!threw(x), x)
  check("Z10 NEGATIVE — read back: A's lead still has no owner, and no contact / assignment row was written in tenant B", !leadRow(la.id).agent_id && newContacts(beforeB).length === 0 && !rows("assignment_log").some((g) => g.lead_id === la.id), { agent: leadRow(la.id).agent_id, contacts: newContacts(beforeB).map((c) => c.brokerage_id) })

  // Another tenant's agent on this tenant's lead.
  G.__ZL.mem = world()
  const lb = lead(); rows("leads").push(lb)
  const y = await quiet(() => lah.handleLeadAssigned({ leadId: lb.id, brokerageId: BA, agentId: AG_B, method: "manual", scoreAtAssignment: 0 }))
  check("Z10 NEGATIVE — tenant A's lead cannot be handed to tenant B's agent (the agent read is pinned to the tenant): refused, nothing written", !!threw(y) && !leadRow(lb.id).agent_id && !rows("assignment_log").some((g) => g.lead_id === lb.id), { y, agent: leadRow(lb.id).agent_id })

  // Cross-tenant promotion at the converter itself.
  G.__ZL.mem = world()
  const lc = lead()
  const beforeC = rows("contacts").length
  const p = await quiet(() => cc.createContactFromLead(db(), { leadId: lc.id, lead: lc, agentId: AG_B, brokerageId: BB }))
  check("Z10 NEGATIVE — createContactFromLead refuses tenant A's lead for tenant B (no cross-tenant promotion without a transfer)", !!(p as Row)?.error && !(p as Row)?.contactId && newContacts(beforeC).length === 0, p)
  const parked = lead({ brokerage_id: null, source_origin: "platform" })
  const q = await quiet(() => cc.createContactFromLead(db(), { leadId: parked.id, lead: parked, agentId: AG_SALLY, brokerageId: BA }))
  check("Z10 NEGATIVE — a PARKED platform lead (no brokerage yet) cannot become any tenant's contact before it is distributed", !!(q as Row)?.error && newContacts(beforeC).length === 0, q)
  const own = await quiet(() => cc.createContactFromLead(db(), { leadId: lc.id, lead: lc, agentId: AG_SALLY, brokerageId: BA }))
  check("Z10 POSITIVE — control: the same converter promotes tenant A's lead for tenant A (the refusal is not a broken converter)", !!(own as Row)?.contactId && newContacts(beforeC).length === 1 && newContacts(beforeC)[0].brokerage_id === BA, own)

  // The one lawful door: platform distribution of a PARKED lead — and never of a lead a brokerage already holds.
  G.__ZL.mem = world()
  rows("subscriber_service_areas").push({ id: id("d", 20), brokerage_id: BB, agent_user_id: null, team_id: null, zip_code: "32583", active: true, joined_at: "2026-01-01T00:00:00.000Z" })
  const pl = lead({ brokerage_id: null, source_origin: "platform", property_zip_code: "32583", phone_digits: null }); rows("leads").push(pl)
  const d1 = await quiet(() => de.distributePlatformLead({ leadId: pl.id }))
  check("Z10 POSITIVE — the lawful transfer path: a PARKED platform lead is placed with the ZIP's subscriber (distributePlatformLead), one audit row", (d1 as Row)?.success === true && leadRow(pl.id).brokerage_id === BB && rows("platform_lead_distributions").filter((r) => r.lead_id === pl.id).length === 1, { d1, b: leadRow(pl.id).brokerage_id })
  const held = lead({ brokerage_id: BA, source_origin: "platform", property_zip_code: "32583", phone_digits: null }); rows("leads").push(held)
  const d2 = await quiet(() => de.distributePlatformLead({ leadId: held.id }))
  check("Z10 NEGATIVE — a platform-origin lead tenant A already holds is NEVER re-homed to the next subscriber: refused, still tenant A, no audit row", (d2 as Row)?.success !== true && leadRow(held.id).brokerage_id === BA && !rows("platform_lead_distributions").some((r) => r.lead_id === held.id), { d2, b: leadRow(held.id).brokerage_id })
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Z11 — the scenarios
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
section("Z11 territory collision — Sally May and Betty White both approved on 32583 at priority 1")
{
  G.__ZL.mem = world({ collision: true })
  const plain = await autoAssign(lead())
  G.__ZL.mem = world({ collision: true })
  const again = await autoAssign(lead())
  check("Z11 POSITIVE — collision: the tie is broken (assigned, method geo_based) to one of the TIED agents only", plain.assigned === true && plain.method === "geo_based" && [AG_SALLY, AG_BETTY].includes(String(plain.agentId)), plain)
  check("Z11 POSITIVE — collision: DETERMINISTIC — the same facts in a fresh world give the same agent", plain.agentId === again.agentId && !!plain.agentId, { first: plain.agentId, second: again.agentId })
  check("Z11 POSITIVE — collision: the reason says territory collision and names the tenant's default method that broke it", /territory collision/.test(String(plain.reason)) && /load balance/.test(String(plain.reason)), plain.reason)
  G.__ZL.mem = world({ collision: true })
  const seller = await autoAssign(lead({ lead_type: "seller" }))
  check("Z11 POSITIVE — collision, them-first: a SELLER goes to the tied agent who specializes in sellers (Betty), and the reason says so", seller.agentId === AG_BETTY && /specializes in sellers/.test(String(seller.reason)), seller)
  G.__ZL.mem = world({ collision: true })
  const c1 = await quiet(() => ca.resolveAgentForContact({ brokerageId: BA, propertyZipCode: "32583", preferredLanguage: "es", client: db() }))
  check("Z11 POSITIVE — collision on the CONTACT path, them-first: a client who asked for Spanish goes to the tied agent who speaks it (Betty)", (c1 as Row)?.agentId === AG_BETTY && (c1 as Row)?.method === "territory" && /speaks spanish/.test(String((c1 as Row)?.reason)), c1)
  check("Z11 NEGATIVE — collision: tenant B's agent, who also claims 32583 in tenant B, is never a candidate for tenant A", plain.agentId !== AG_B && seller.agentId !== AG_B && (c1 as Row)?.agentId !== AG_B, [plain.agentId, seller.agentId, (c1 as Row)?.agentId])
  G.__ZL.mem = world({ collision: true, defaultMethod: "manual" })
  const manual = await autoAssign(lead())
  check("Z11 NEGATIVE — collision with a Manual default: nobody is picked, the lead is held for a person (round-Y rule kept)", manual.assigned === false && manual.held === true && /none was picked/.test(String(manual.reason)), manual)
  G.__ZL.mem = world({ collision: true, memOpts: { missingColumns: { brokerages: ["default_assignment_method"] } } })
  const blind = lead(); const blindR = await autoAssign(blind)
  check("Z11 NEGATIVE — collision when the default method cannot be read: HELD (fail closed), nobody assigned, the lead stays with the brokerage", blindR.assigned === false && !leadRow(blind.id).agent_id && /could not be read/.test(String(blindR.reason)), blindR)
}

section("Z11 fail closed — unknown settings go to the brokerage's queue, never a random agent")
{
  G.__ZL.mem = world({ memOpts: { missingColumns: { brokerages: ["default_assignment_method"] } } })
  const l = lead({ property_zip_code: "32501" }); const r = await autoAssign(l)
  check("Z11 NEGATIVE — the assignment setting cannot be read: nobody is assigned, held, reason says the settings could not be read", r.assigned === false && r.held === true && !leadRow(l.id).agent_id && /assignment settings could not be read/.test(String(r.reason)), r)
  G.__ZL.mem = world({ memOpts: { refuse: { showings: "permission denied (fixture)" } } })
  const w = lead({ property_zip_code: "32501" }); const wr = await autoAssign(w)
  check("Z11 NEGATIVE — no candidate's workload can be read: nobody is assigned (a refused count is not 'room')", wr.assigned === false && !leadRow(w.id).agent_id, wr)
  G.__ZL.mem = world()
  const okL = lead({ property_zip_code: "32501" }); const okR = await autoAssign(okL)
  check("Z11 POSITIVE — control: in the same world with the reads answering, the lead is assigned (the refusals above are not a broken router)", okR.assigned === true, okR)
}

section("Z11 office transfer — Sally May moves from office one to office two")
{
  G.__ZL.mem = world()
  // The office move as placeSeat records it (lib/kernel/tenant-creation.ts): the person's office is pinned to office two.
  for (const u of rows("users")) if (u.id === U_SALLY) u.location_id = L2
  seat(U_ADM2, BA, "broker")
  const newBroker = await quiet(() => cacc.assertCanActOnContact(C_SALLY, { intent: "read" }))
  check("Z11 POSITIVE — office transfer: office two's broker now reaches Sally's existing contact (reach follows the agent)", (newBroker as Row)?.ok === true, newBroker)
  seat(U_ADM, BA, "broker")
  const oldBroker = await quiet(() => cacc.assertCanActOnContact(C_SALLY, { intent: "read" }))
  check("Z11 NEGATIVE — office transfer: office one's broker LOSES reach to the contact of the agent who left their office", (oldBroker as Row)?.ok === false, oldBroker)
  const betty = await quiet(() => cacc.assertCanActOnContact(C_BETTY, { intent: "read" }))
  check("Z11 POSITIVE — control: office one's broker still reaches Betty's contact (Betty did not move)", (betty as Row)?.ok === true, betty)
  const c = rows("contacts").find((r) => r.id === C_SALLY)
  check("Z11 POSITIVE — office transfer: history intact — the contact keeps its owner and its stamped office, the assignment log is untouched", c?.agent_id === AG_SALLY && c?.location_id === L1 && rows("assignment_log").length === 1 && rows("assignment_log")[0].agent_id === AG_SALLY, { c: { a: c?.agent_id, l: c?.location_id }, log: rows("assignment_log").length })
  const nl = lead(); rows("leads").push(nl)
  const before = rows("contacts").length
  await quiet(() => lah.handleLeadAssigned({ leadId: nl.id, brokerageId: BA, agentId: AG_SALLY, method: "manual", scoreAtAssignment: 0 }))
  const made = newContacts(before)
  check("Z11 POSITIVE — office transfer: a NEW contact assigned to Sally after the move is stamped with her NEW office (future work follows the agent)", made.length === 1 && made[0].location_id === L2, made.map((m) => m.location_id))
}

section("Z11 inactive agent — never assigned; a departed agent's book is held for the brokerage")
{
  G.__ZL.mem = world()
  const l = lead(); rows("leads").push(l)
  const r = await quiet(() => lah.handleLeadAssigned({ leadId: l.id, brokerageId: BA, agentId: AG_GONE, method: "manual", scoreAtAssignment: 0 }))
  check("Z11 NEGATIVE — inactive agent: the handoff to a deactivated agent is REFUSED at the one writer, nothing written", !!threw(r) && !leadRow(l.id).agent_id && !rows("assignment_log").some((g) => g.lead_id === l.id), { r, agent: leadRow(l.id).agent_id })
  for (const a of rows("agents")) if (a.id === AG_SALLY) { a.covering_agent_id = AG_GONE; a.coverage_until = "2999-01-01T00:00:00.000Z" }
  const cover = await quiet(() => cov.redirectForCoverage(db(), AG_SALLY))
  check("Z11 NEGATIVE — inactive agent: a coverage redirect to a DEACTIVATED cover is refused — the original pick stands", cover === AG_SALLY, cover)
  for (const a of rows("agents")) if (a.id === AG_SALLY) a.covering_agent_id = AG_B
  const foreign = await quiet(() => cov.redirectForCoverage(db(), AG_SALLY))
  check("Z11 NEGATIVE — coverage never redirects to another tenant's agent", foreign === AG_SALLY, foreign)
  for (const a of rows("agents")) if (a.id === AG_SALLY) a.covering_agent_id = AG_FRANK
  const fine = await quiet(() => cov.redirectForCoverage(db(), AG_SALLY))
  check("Z11 POSITIVE — availability: an agent on leave with an ACTIVE same-tenant cover → the cover takes new work", fine === AG_FRANK, fine)
  const all = await autoAssign(lead({ property_zip_code: "32501" }))
  check("Z11 POSITIVE — routing across the tenant never picks the departed agent (pool is active agents only)", all.assigned === true && all.agentId !== AG_GONE, all)
  // The book of a departed agent: the two writers of agents.is_active=false (stripped source, the structural half of this gate).
  const deact = stripComments(raw("lib/agents/agent-deactivation.ts")), sponsor = stripComments(raw("lib/kernel/sponsor-conversion.ts"))
  check("Z11 POSITIVE — departed agent's book (structural): executeAgentDeactivation requires a successor before it deactivates", /export async function executeAgentDeactivation/.test(deact) && /successor/i.test(deact) && /is_active:\s*false/.test(deact), "lib/agents/agent-deactivation.ts")
  check("Z11 POSITIVE — departed agent's book (structural): the sponsor conversion opens the brokerage's custody task to reassign contacts and leads", /Reassign a departed agent's contacts and leads/.test(sponsor) && /is_active:\s*false/.test(sponsor), "lib/kernel/sponsor-conversion.ts")
}

section("Z11 two coordinators on one deal")
{
  G.__ZL.mem = memSupabase({
    transactions: [{ id: D1, brokerage_id: BA, agent_id: AG_SALLY, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", deleted_at: null }],
    transaction_coordinators: [
      { id: TC_JAKE, brokerage_id: BA, user_id: null, display_name: "Jake Kennedy", is_active: true, max_active_deals: 25 },
      { id: TC_GERALD, brokerage_id: BA, user_id: null, display_name: "Gerald Key", is_active: true, max_active_deals: 25 },
      { id: TC_OFF, brokerage_id: BA, user_id: null, display_name: "Olive Off", is_active: false, max_active_deals: 25 },
      { id: TC_B, brokerage_id: BB, user_id: null, display_name: "Other Tenant Coordinator", is_active: true, max_active_deals: 25 },
    ],
    transaction_assignments: [],
  }, { uuidIds: true })
  const a = await quiet(() => pool.writeCoordinatorAssignment(db(), { brokerageId: BA, transactionId: D1, coordinatorId: TC_JAKE, assignedByUserId: U_ADM, enforceCapacity: true }))
  const b = await quiet(() => pool.writeCoordinatorAssignment(db(), { brokerageId: BA, transactionId: D1, coordinatorId: TC_GERALD, assignedByUserId: U_ADM, enforceCapacity: true }))
  const live = rows("transaction_assignments").filter((r) => r.transaction_id === D1)
  check("Z11 POSITIVE — two coordinators: Jake then Gerald on one deal → exactly ONE primary (Gerald), the deal names Gerald", (a as Row)?.ok === true && (b as Row)?.ok === true && live.filter((r) => r.is_primary === true).length === 1 && live.find((r) => r.is_primary === true)?.coordinator_id === TC_GERALD && rows("transactions")[0].coordinator_id === TC_GERALD, live)
  check("Z11 POSITIVE — two coordinators: Jake's assignment is ENDED, not deleted (history kept, is_primary false)", live.some((r) => r.coordinator_id === TC_JAKE && r.is_primary === false) && (b as Row)?.endedCoordinatorIds?.includes(TC_JAKE), live)
  const off = await quiet(() => pool.writeCoordinatorAssignment(db(), { brokerageId: BA, transactionId: D1, coordinatorId: TC_OFF, assignedByUserId: U_ADM, enforceCapacity: true }))
  const fb = await quiet(() => pool.writeCoordinatorAssignment(db(), { brokerageId: BA, transactionId: D1, coordinatorId: TC_B, assignedByUserId: U_ADM, enforceCapacity: true }))
  check("Z11 NEGATIVE — two coordinators: an inactive coordinator and another tenant's coordinator are refused; Gerald stays the one primary", (off as Row)?.ok === false && (fb as Row)?.ok === false && rows("transactions")[0].coordinator_id === TC_GERALD && rows("transaction_assignments").filter((r) => r.is_primary === true).length === 1, { off, fb })
}

section("Z11 opt-out — no outreach assignment")
{
  G.__ZL.mem = world()
  const before = rows("contacts").length
  const stop = lead({ property_zip_code: "32501", dnc_status: true, reengagement_status: "opted_out", opt_out_channels: ["email", "sms", "phone", "direct_mail"] })
  const r = await autoAssign(stop)
  check("Z11 NEGATIVE — opt-out: a person who stopped all outreach is NOT assigned to an agent — the lead stays with the brokerage", r.assigned === false && !leadRow(stop.id).agent_id && newContacts(before).length === 0 && !rows("assignment_log").some((g) => g.lead_id === stop.id), r)
  check("Z11 NEGATIVE — opt-out: the result says so in words (not assigned, opted out, stays with the brokerage)", /opted out|not to be contacted/.test(String(r.reason)) && /stays with the brokerage/.test(String(r.reason)), r.reason)
  const each = lead({ property_zip_code: "32501", email_opt_out: true, sms_opt_out: true, phone_opt_out: true })
  const er = await autoAssign(each)
  check("Z11 NEGATIVE — opt-out: email, text and telephone each refused one by one is the same stop — not assigned", er.assigned === false && !leadRow(each.id).agent_id, er)
  const one = lead({ property_zip_code: "32501", email_opt_out: true, opt_out_channels: ["email"] })
  const or = await autoAssign(one)
  check("Z11 POSITIVE — opt-out: a single-channel stop (email only) is NOT a stop to everything — the person is still assigned", or.assigned === true && !!leadRow(one.id).agent_id, or)
}

section("Z11 manual override — only an authorized seat, audited with its reason")
{
  G.__ZL.mem = world(); G.__ZL.events = []
  const r = await quiet(() => cra.reassignContactAction({ contactId: C_SALLY, toAgentId: AG_FRANK, reason: "client asked for an agent who knows the north side" }, { client: db(), actorUserId: U_ADM }))
  const ev = G.__ZL.events.find((e: Row) => e.event === "CONTACT_REASSIGNED")
  check("Z11 POSITIVE — manual override: the office broker moves Sally's contact to Frank (reassignContactAction); read back: the contact is Frank's", (r as Row)?.ok === true && rows("contacts").find((c) => c.id === C_SALLY)?.agent_id === AG_FRANK, r)
  check("Z11 POSITIVE — manual override: the audit row carries who, from, to and the REASON given", ev?.actorUserId === U_ADM && ev?.metadata?.from_agent === AG_SALLY && ev?.metadata?.to_agent === AG_FRANK && ev?.metadata?.override_reason === "client asked for an agent who knows the north side", ev?.metadata)
  G.__ZL.events = []
  const blank = await quiet(() => cra.reassignContactAction({ contactId: C_BETTY, toAgentId: AG_FRANK }, { client: db(), actorUserId: U_ADM }))
  const ev2 = G.__ZL.events.find((e: Row) => e.event === "CONTACT_REASSIGNED")
  check("Z11 POSITIVE — manual override with no reason: applied, and the audit row says \"no reason given\" (never silently empty)", (blank as Row)?.ok === true && ev2?.metadata?.override_reason === "no reason given", ev2?.metadata)
  const byAgent = await quiet(() => cra.reassignContactAction({ contactId: C_SALLY, toAgentId: AG_SALLY, reason: "taking it back" }, { client: db(), actorUserId: U_SALLY }))
  check("Z11 NEGATIVE — manual override: an agent seat cannot reassign (refused) and the contact does not move", (byAgent as Row)?.ok === false && rows("contacts").find((c) => c.id === C_SALLY)?.agent_id === AG_FRANK, byAgent)
}

section("Z11 agent B never reads agent A's contacts")
{
  G.__ZL.mem = world()
  seat(U_SALLY, BA, "agent", AG_SALLY)
  const own = await quiet(() => cacc.assertCanActOnContact(C_SALLY, { intent: "read" }))
  check("Z11 POSITIVE — Sally reads her own contact (basis own)", (own as Row)?.ok === true && (own as Row)?.basis === "own", own)
  seat(U_BETTY, BA, "agent", AG_BETTY)
  const other = await quiet(() => cacc.assertCanActOnContact(C_SALLY, { intent: "read" }))
  check("Z11 NEGATIVE — Betty (another agent, same office) cannot read Sally's contact", (other as Row)?.ok === false, other)
  seat(U_BAG, BB, "agent", AG_B)
  const tenantB = await quiet(() => cacc.assertCanActOnContact(C_SALLY, { intent: "read" }))
  check("Z11 NEGATIVE — tenant B's agent cannot read tenant A's contact", (tenantB as Row)?.ok === false, tenantB)
}

section("Z10/Z11 the them-first scorer (pure) — the client's needs before agent convenience, explainable, nothing protected")
{
  const rank = typeof rm.rankAgentsForClient === "function" ? rm.rankAgentsForClient : null
  const prof = { A: { languages: ["English"], specializations: [], zipCodes: [] }, B: { languages: ["Spanish"], specializations: ["first_time_buyers"], zipCodes: ["32583"] } }
  const cands = [{ agentId: "A", load: 1, band: "available" }, { agentId: "B", load: 9, band: "busy" }]
  const r1 = rank ? rank({ preferred_language: "Spanish", property_zip_code: "32583" }, cands, prof) : null
  check("Z10 POSITIVE — scorer: a client who asked for Spanish in 32583 is ranked to the Spanish-speaking agent who works 32583, over a less-loaded one", r1?.ranked?.[0]?.agentId === "B" && /speaks spanish/.test(r1?.explanation ?? "") && /works ZIP 32583/.test(r1?.explanation ?? ""), r1 ?? "rankAgentsForClient absent")
  const r2 = rank ? rank({}, cands, prof) : null
  check("Z10 POSITIVE — scorer: with no stated needs it is the least-loaded agent with room (the old answer)", r2?.ranked?.[0]?.agentId === "A", r2 ?? "absent")
  const r3 = rank ? rank({ preferred_language: "Tagalog" }, cands, prof) : null
  check("Z10 NEGATIVE — scorer: language never EXCLUDES — a client whose language nobody speaks is still ranked to an agent (nobody stranded)", (r3?.ranked?.length ?? 0) === 2 && !!r3?.ranked?.[0]?.agentId, r3 ?? "absent")
  const ra = rank ? rank({ property_zip_code: "32583", ...({ persona: "retiree", motivation_type: "divorce" } as Row) }, cands, prof) : null
  const rb = rank ? rank({ property_zip_code: "32583", ...({ persona: "young_family", motivation_type: "job_relocation" } as Row) }, cands, prof) : null
  check("Z10 NEGATIVE — scorer: persona and motivation are never scored (the ranking is identical whatever they say)", !!ra && JSON.stringify(ra?.ranked) === JSON.stringify(rb?.ranked), { ra: ra?.ranked?.map((x: Row) => x.agentId), rb: rb?.ranked?.map((x: Row) => x.agentId) })
  const r4 = rank ? rank({ timeline: "immediate" }, [{ agentId: "A", load: 3, band: "busy" }, { agentId: "B", load: 5, band: "available" }], {}) : null
  check("Z10 POSITIVE — scorer: a right-away timeline prefers the agent who is fully available, and says so", r4?.ranked?.[0]?.agentId === "B" && /room to start right away/.test(r4?.explanation ?? ""), r4 ?? "absent")
  const r5 = rank ? rank({}, [{ agentId: "A", load: 1, band: "over" }, { agentId: "B", load: 30, band: "available" }], {}) : null
  check("Z10 NEGATIVE — scorer: an agent with no room is never ranked above one with room on fit or load alone", r5?.ranked?.[0]?.agentId === "B", r5 ?? "absent")
  const bucket = typeof rm.timelineBucket === "function" ? rm.timelineBucket : null
  check("Z10 POSITIVE — scorer: timelines are BUCKETS (1-3 / 3-6 / 6-12), never 30/60/90", !!bucket && bucket("1-3_months") === "1-3" && bucket("3-6_months") === "3-6" && bucket("6-12_months") === "6-12" && bucket("immediate") === "now" && bucket("30_days") === null, bucket ? [bucket("1-3_months"), bucket("30_days")] : "absent")
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// RA04 — concurrent runs
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
section("RA04 — two runs on the same lead at once: one assignment, one contact")
{
  G.__ZL.mem = world()
  const l = lead({ property_zip_code: "32501" }); rows("leads").push(l)
  const before = rows("contacts").length
  const [a, b] = await Promise.all([
    quiet(() => tr.autoAssignLead({ leadId: l.id, brokerageId: BA, trigger: "ai_isa_qualified" })),
    quiet(() => tr.autoAssignLead({ leadId: l.id, brokerageId: BA, trigger: "lead_positive_reply" })),
  ]) as Row[]
  const made = newContacts(before)
  const wins = [a, b].filter((x) => x?.assigned === true)
  check("RA04 POSITIVE — interleaved: exactly ONE run assigns; the other is the idempotent no-op (alreadyAssigned), not an error", wins.length === 1 && [a, b].some((x) => x?.alreadyAssigned === true), [a, b].map((x) => ({ assigned: x?.assigned, already: x?.alreadyAssigned, threw: x?.__threw })))
  check("RA04 NEGATIVE — interleaved: no double contact — ONE contact for the person, and ONE assignment_log row", made.length === 1 && logsOf(l.id).length === 1, { contacts: made.length, logs: logsOf(l.id).length })
  // Two "winners" that happened to pick the same agent are still a race (two handoffs, two welcomes): exactly one winner is part of it.
  check("RA04 NEGATIVE — interleaved: no raced assignment — ONE winner, the lead's owner is that winner's agent and every contact agrees", wins.length === 1 && leadRow(l.id).agent_id === wins[0].agentId && made.length > 0 && made.every((c) => c.agent_id === wins[0].agentId), { winners: wins.length, lead: leadRow(l.id).agent_id, winner: wins[0]?.agentId, contacts: made.map((c) => c.agent_id) })

  G.__ZL.mem = world()
  rows("subscriber_service_areas").push({ id: id("d", 20), brokerage_id: BB, agent_user_id: null, team_id: null, zip_code: "32583", active: true, joined_at: "2026-01-01T00:00:00.000Z" })
  rows("subscriber_service_areas").push({ id: id("d", 21), brokerage_id: BA, agent_user_id: null, team_id: null, zip_code: "32583", active: true, joined_at: "2026-02-01T00:00:00.000Z" })
  const pl = lead({ brokerage_id: null, source_origin: "platform", property_zip_code: "32583", phone_digits: null }); rows("leads").push(pl)
  const [d1, d2] = await Promise.all([quiet(() => de.distributePlatformLead({ leadId: pl.id })), quiet(() => de.distributePlatformLead({ leadId: pl.id }))]) as Row[]
  const dist = rows("platform_lead_distributions").filter((r) => r.lead_id === pl.id)
  check("RA04 NEGATIVE — two distributions of one parked lead at once: ONE audit row, and the rotation advanced once", dist.length === 1, { rows: dist.length, d1, d2 })
  check("RA04 POSITIVE — two distributions at once: both runs report the SAME placement (the loser reads the winner's)", d1?.success === true && d2?.success === true && d1?.brokerageId === d2?.brokerageId && leadRow(pl.id).brokerage_id === d1?.brokerageId, { d1, d2, b: leadRow(pl.id).brokerage_id })

  G.__ZL.mem = world()
  const [m1, m2] = await Promise.all([
    quiet(() => cra.reassignContactAction({ contactId: C_SALLY, toAgentId: AG_FRANK, reason: "first" }, { client: db(), actorUserId: U_ADM })),
    quiet(() => cra.reassignContactAction({ contactId: C_SALLY, toAgentId: AG_BETTY, reason: "second" }, { client: db(), actorUserId: U_ADM })),
  ]) as Row[]
  check("RA04 NEGATIVE — two overrides of one contact decided on the same picture: ONE lands, the other is refused (no lost update)", [m1, m2].filter((x) => x?.ok === true).length === 1, [m1, m2].map((x) => ({ ok: x?.ok, e: x?.error })))
}

section("RA04 — the same contact enriched twice at once: one paid pass (the action-ledger idempotency the enrichment door rides)")
{
  const KEY = [BA, "contact", C_SALLY, "contact.enrich.direct", "auto:2026-12-13"].join(":")
  G.__ZL.mem = memSupabase({ agent_action_ledger: [], tenant_policy_versions: [], brokerage_settings: [] }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  let paid = 0
  const run = async () => { paid++; await Promise.resolve(); return { success: true, enriched: true } }
  const ctx = { brokerageId: BA, action: "contact.enrich.direct", actor: { type: "system" }, subject: { type: "contact", id: C_SALLY }, idempotencyKey: KEY, riskClass: "FINANCIAL", systemSource: "contact_enrichment" }
  const hooks = { settle: () => ({ status: "executed", outcome: "enriched", provider: "peopledata", costUsd: 0.1 }), replay: (c: Row) => ({ success: true, enriched: false, skipped: c.kind }) }
  const [e1, e2] = await Promise.all([quiet(() => ledger.withActionLedger(ctx, run, hooks, { client: db() })), quiet(() => ledger.withActionLedger(ctx, run, hooks, { client: db() }))]) as Row[]
  check("RA04 NEGATIVE — two enrichment runs on one contact at once: the provider is paid ONCE; the other replays the receipt", paid === 1 && [e1, e2].some((x) => x?.skipped), { paid, e1, e2 })
  check("RA04 POSITIVE — one receipt row for the key (the claim is the reservation, written before the paid call)", rows("agent_action_ledger").filter((r) => r.idempotency_key === KEY).length === 1, rows("agent_action_ledger").length)
  paid = 0
  await quiet(() => ledger.withActionLedger({ ...ctx, idempotencyKey: `${KEY}:other-day` }, run, hooks, { client: db() }))
  check("RA04 POSITIVE — control: a different key (another day) DOES run — the counter sees spend, the dedupe is the key, not a broken run", paid === 1, paid)
  const core = blankStrings(stripComments(raw("lib/enrichment/contact-enrichment-core.ts")))
  const coreSrc = stripComments(raw("lib/enrichment/contact-enrichment-core.ts"))
  check("RA04 POSITIVE — the enrichment door rides that ledger with a per-contact, per-day key (stripped source)", /withActionLedger<EnrichmentOutcome>\(/.test(core) && /idempotencyKey:\s*receiptKey/.test(core) && /const receiptKey = \[brokerageId, "contact", contactId/.test(coreSrc) && /toISOString\(\)\.slice\(0, 10\)/.test(coreSrc), "lib/enrichment/contact-enrichment-core.ts")
}

section("RA04 — the field arbiter: cheaper adequate source wins; never past the budget; never a refused source")
{
  const decide = typeof rail.decideFieldProvider === "function" ? rail.decideFieldProvider : null
  const catalog = (rail.PROVIDER_FIELD_CATALOG ?? []) as Row[]
  const permitted = { embeddedSaas: "permitted", aiProcessing: "permitted", displayToTenant: "permitted", storeInCrm: "permitted", marketingUse: "permitted", resale: "permitted" }
  const fields = [...new Set(catalog.map((c) => c.field))]
  let found: { field: string; providers: string[]; arb: Row } | null = null
  for (const field of fields) {
    const providers = [...new Set(catalog.filter((c) => c.field === field).map((c) => c.provider))]
    if (providers.length < 2 || !decide) continue
    const rights = Object.fromEntries(providers.map((p) => [p, permitted]))
    const arb = decide({ field, purpose: "agent_display", requestTenantId: BA, subjectTenantId: BA, budgetAllowed: true, estimatedRecords: 1, providers, contractedRights: rights }) as Row
    // ADEQUATE = the arbiter's own verdict: "fallback" is a usable source that only lost on cost; "lost" failed a gate (coverage,
    // activation, license) and carries the reason. The field judged needs a chosen source AND at least one adequate fallback.
    const fallbacks = (arb.candidates ?? []).filter((c: Row) => c.verdict === "fallback" && typeof c.effectiveCostPerUsableUsd === "number")
    if (arb.outcome === "buy" && fallbacks.length >= 1) { found = { field, providers, arb }; break }
  }
  check("RA04 POSITIVE — control: a field with a chosen source and an adequate costlier fallback exists to judge (else the checks below would be vacuous)", !!found, found ? found.field : "none found")
  if (found) {
    const chosen = found.arb.chosen as Row
    const adequate = (found.arb.candidates as Row[]).filter((c) => c.verdict === "fallback")
    check(`RA04 POSITIVE — the cheaper adequate source wins (${found.field}: the chosen cost per usable record ≤ every adequate fallback's)`, adequate.length > 0 && adequate.every((c) => chosen.effectiveCostPerUsableUsd <= c.effectiveCostPerUsableUsd), (found.arb.candidates as Row[]).map((c) => [c.provider, c.effectiveCostPerUsableUsd, c.verdict, c.lostBecause]))
    const lost = (found.arb.candidates as Row[]).filter((c) => c.verdict === "lost")
    check("RA04 NEGATIVE — a cheaper source that failed a gate is never silently promoted: it is 'lost' WITH its reason, and is not the pick", lost.every((c) => typeof c.lostBecause === "string" && c.lostBecause.length > 0 && c.provider !== chosen.provider), lost.map((c) => [c.provider, c.lostBecause]))
    const rights = Object.fromEntries(found.providers.map((p) => [p, permitted]))
    const over = decide!({ field: found.field, purpose: "agent_display", requestTenantId: BA, subjectTenantId: BA, budgetAllowed: false, estimatedRecords: 1, providers: found.providers, contractedRights: rights }) as Row
    check("RA04 NEGATIVE — over the budget: nothing is bought (no expensive fallback past the cap), planned spend 0", over.outcome !== "buy" && Number(over.plannedUsd ?? 0) === 0, { outcome: over.outcome, plannedUsd: over.plannedUsd })
    const unread = decide!({ field: found.field, purpose: "agent_display", requestTenantId: BA, subjectTenantId: BA, budgetAllowed: null, estimatedRecords: 1, providers: found.providers, contractedRights: rights }) as Row
    check("RA04 NEGATIVE — a budget that cannot be read holds the spend (fail closed)", unread.outcome !== "buy", unread.outcome)
    const refused = decide!({ field: found.field, purpose: "agent_display", requestTenantId: BA, subjectTenantId: BA, budgetAllowed: true, estimatedRecords: 1, providers: found.providers, contractedRights: rights, refusedBy: { [chosen.provider]: "fixture: the purpose gate refused it" } }) as Row
    check("RA04 NEGATIVE — a source a gate refused is never promoted (the arbiter does not choose it)", refused.chosen?.provider !== chosen.provider, { was: chosen.provider, now: refused.chosen?.provider ?? null, outcome: refused.outcome })
    const cross = decide!({ field: found.field, purpose: "agent_display", requestTenantId: BA, subjectTenantId: BB, budgetAllowed: true, estimatedRecords: 1, providers: found.providers, contractedRights: rights }) as Row
    const none = decide!({ field: found.field, purpose: "agent_display", requestTenantId: null, budgetAllowed: true, estimatedRecords: 1, providers: found.providers, contractedRights: rights }) as Row
    check("RA04 NEGATIVE — another tenant's subject, or no session tenant, is refused before any spend", cross.outcome === "refused" && none.outcome === "refused", [cross.outcome, none.outcome])
    const cached = decide!({ field: found.field, purpose: "agent_display", requestTenantId: BA, subjectTenantId: BA, budgetAllowed: true, estimatedRecords: 1, providers: found.providers, contractedRights: rights, cache: { verified: true, ageDays: 1, maxAgeDays: 30, ownerTenantId: BA } }) as Row
    check("RA04 POSITIVE — an own verified fact on file is reused at no cost (step 1 before any paid source)", cached.outcome === "reuse_cache" && Number(cached.plannedUsd ?? 0) === 0, cached.outcome)
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
section("WIRING — stripped source (each finder with its positive control)")
{
  const hl = stripComments(raw("lib/kernel/lead-acquisition-handlers.ts"))
  const casFinder = (s: string) => /\.from\('leads'\)\s*\.update\(\{[\s\S]{0,400}?\}\)\s*\.eq\('id', leadId\)\s*\.eq\('brokerage_id', brokerageId\)\s*\.is\('agent_id', null\)\s*\.select\(/.test(s)
  check("RA04 POSITIVE — control: the claim finder recognises a compare-and-set claim in a specimen", casFinder(`.from('leads')\n .update({ a: 1 })\n .eq('id', leadId)\n .eq('brokerage_id', brokerageId)\n .is('agent_id', null)\n .select('id')`) && !casFinder(`.from('leads').update({ a: 1 }).eq('id', leadId)`))
  check("RA04 POSITIVE — handleLeadAssigned's lead claim is a counted compare-and-set (unowned, this tenant) before any assignment row", casFinder(stripComments(raw("lib/kernel/lead-acquisition-handlers.ts"))) && hl.indexOf("LeadClaimLostError(leadId)") > 0 && hl.indexOf("LeadClaimLostError(leadId)") < hl.indexOf("from('assignment_log')"), "lib/kernel/lead-acquisition-handlers.ts")
  const tierSrc = stripComments(raw("lib/lead-assignment/tier-routing.ts"))
  check("Z11 POSITIVE — the opt-out gate runs BEFORE the routing decision in autoAssignLead", tierSrc.indexOf("assignmentOptOut(lead)") > 0 && tierSrc.indexOf("assignmentOptOut(lead)") < tierSrc.indexOf("await resolveTierRouting(supabase, brokerageId, lead)"), "lib/lead-assignment/tier-routing.ts")
  const capSrc = stripComments(raw("lib/lead-assignment/capacity-pick.ts"))
  check("Z11 POSITIVE — the capacity pick drops a candidate whose workload could not be read (one pick, extended — not a second picker)", /refusals\.length > 0\) \{ unreadable\.push\(id\); continue \}/.test(capSrc) && (capSrc.match(/export async function select\w+/g) ?? []).length === 1, capSrc.match(/export async function select\w+/g))
}

out(`\n${passed} passed, ${failed} failed`)
verdictPrinted = true
out(failed === 0 ? "WAVE159_ZL_PASS" : "WAVE159_ZL_FAIL")
if (failed) for (const f of fails) out(`  FAILED: ${f}`)
out(`BLIND SPOTS:
  · SIMULATED evidence only: every door ran over the in-memory client (scripts/in-memory-supabase.ts); no live database, no provider.
  · The in-memory client does not count; the harness re-reads a counted write's matched rows, so a count-based door is judged on the rows
    it matched — the same number PostgREST returns, but not PostgREST itself.
  · Races are interleavings at await points of ONE process; two serverless instances racing on the live database are modelled, not run.
    The lead claim and the distribution lock are single-statement compare-and-sets, which is what makes the model faithful.
  · The departed agent's book (re-queue with an exception) is proved STRUCTURALLY (stripped source of the two is_active=false writers),
    not driven; the round-Y coordinator pool and the arbiter are driven as they stand (regression locks, green at base by design).
  · Leaf side effects of the handoff (notifications, welcome, audiences, action plan, lead-cost lookup) are recorded stubs.
  · The arbiter checks pick the FIRST catalog field with two priced callable sources; other fields are not enumerated.`)
process.exit(failed === 0 ? 0 : 1)
