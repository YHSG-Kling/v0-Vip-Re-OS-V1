#!/usr/bin/env tsx
/**
 * scripts/wave159-y5-guard.ts — WAVE 159 ROUND Y · LANE Y5: multi-agent ZIP territories (G159-N11) and the transaction-
 * coordinator pool (G159-N12), DRIVEN through the real doors over the in-memory database. Evidence class: SIMULATED.
 *
 * G159-N11 (manager data_steward; intake ai_isa). An admin approves an agent's ZIP territory and sets its terms through the real
 * door (app/actions/admin/lead-routing-settings.ts setTerritoryRoutingTerms — the tenant policy `territory_routing`); then the
 * real routers decide: lib/lead-assignment/tier-routing.ts autoAssignLead (every automatic lead path) and
 * lib/lead-assignment/contact-assignment.ts resolveAgentForContact (contact capture). Fixture, exactly as the owner set it:
 * Sally May covers 32583 and 32570, Betty White covers 32571, both in office one of one SIMULATED multi-office tenant.
 *   POSITIVE  each ZIP reaches its agent, method "geo_based", with the territory named in the routing reason; the contact path
 *             agrees; ZIP+4 is read as its five digits.
 *   NEGATIVE  wrong ZIP, wrong office (at the door and at routing time), an equal-priority overlap, a reassigned ZIP, an ended
 *             territory, a full territory, an unapproved / absent / inactive claim, another tenant's claim, an agent approving
 *             their own claim, and a refused read each go to a DOCUMENTED fallback (the territory's fallback agent, the rules,
 *             the default method, or a person) — never to the wrong agent. The decision is invariant to every non-ZIP lead field
 *             (persona, motivation, source, score, urgency, name, language), and the decider's source reads no such field.
 *
 * G159-N12 (manager deal_coordinator). Jake Kennedy and Gerald Key are the two coordinators of ONE office; an admin defines each
 * one's half as an explicit agent list through the real door (app/dashboard/settings/team/tc/tc-actions.ts saveTcAssignmentPool)
 * and runs it (applyTcAssignmentPool). Access is read through the real deal gate (lib/auth/deal-work-ownership.ts
 * loadDealWorkAccess); assignment through both real doors (app/actions/multi-persona.ts assignTransactionCoordinator — the deal
 * page's "Assign TC" panel — and tc-actions.ts assignTransactionToCoordinator).
 *   POSITIVE  each coordinator receives its own half's waiting deal, with an assignment row, a receipt naming the policy, and
 *             read/assist access to its own deals; renaming the people changes nothing (the split is ids, never names); leave and
 *             capacity fall to the pool's fallback; an admin's manual reassignment is recorded with its reason.
 *   NEGATIVE  a coordinator cannot take, hand out or read the OTHER coordinator's deals by virtue of the same office and seat:
 *             Jake naming himself (or anyone) on Gerald's deal is refused at both doors and the deal is unchanged; Jake cannot save
 *             or run a pool; Jake reads none of Gerald's deals; the compliance officer and another office's broker cannot assign;
 *             a schedule run is never recorded as a person; another tenant's coordinator or deal is refused.
 *   OWNER-HELD  the DATABASE half (row security): m1398 (a coordinator reads only its assigned deals) and m1399 (only admins
 *             write the roster and the assignment rows) are written, never applied here — no live database was touched.
 *
 * Stubbed (counted, never a product edit): server-only; lib/supabase/service + server (the in-memory client; the session user is
 * the fixture's); next/headers; next/cache; lib/identity (getAgentContext — the session seat); lib/ai/models; the lead handoff
 * lib/kernel/lead-acquisition-handlers handleLeadAssigned (RECORDED, not run: the conversion / notify chain is another lane's
 * proof); lib/kernel/resource-allocation consultLeadAssignmentRecommendation (mode "off" — the default "recommend" leaves the
 * rules' pick standing, which is the pick proved here); lib/agents/coverage-mode redirectForCoverage (no redirect). Nothing else
 * is replaced. No clock is read by a fixture (a lib-level sweep takes onDate "2026-12-09"; the doors' own "today" never decides
 * a fixture: no fixture term or leave is near it), no random id (every id fixed; the in-memory client numbers inserted rows), no
 * sleep, no write inside the repo tree.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-y5-guard.ts
 * Red at base:  W159Y5_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-y5-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159Y5_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}
const threw = (r: unknown): string | null => (r && typeof r === "object" && "__threw" in (r as Row) ? String((r as Row).__threw) : null)
const ok = (r: unknown) => !!r && typeof r === "object" && (r as Row).success === true
const errOf = (r: unknown) => threw(r) ?? String((r as Row | null)?.error ?? "")

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Y5 = { mem: null as MemClient | null, refuse: null as string | null, session: null as unknown, authUser: null as unknown, handed: [] as Row[] }
G.__Y5.db = () => {
  const m = G.__Y5.mem as MemClient
  const table = G.__Y5.refuse as string | null
  if (!table) return m
  const refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
  const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(refusal) : k === "maybeSingle" || k === "single" ? async () => refusal : () => chain), apply: () => chain })
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => (tb === table ? chain : t.from(tb)) : t[k]) })
}
const S = "globalThis.__Y5"
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const ACTING = aliasPath("lib/platform/acting-context")
const SESSION_CTX = `export async function getAgentContext(){ return ${S}.session ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.db().from(t) } }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-y5-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_cache(f){ return f }",
  "@/lib/ai/models": `export async function generateTextRouted(){ return { text: "fixture summary" } }`,
  "@/lib/identity/get-agent-context": SESSION_CTX,
  // lib/identity/index.ts re-exports getAgentContext RELATIVELY ("./get-agent-context"), so the index itself is replaced: the
  // session seat, plus the acting-context names it re-exports (unchanged, from the tree under test).
  "@/lib/identity": `${SESSION_CTX}${ACTING ? `; export { resolveWriteContext, resolveActingContext, READ_ONLY_ACTING_ERROR } from ${JSON.stringify(pathToFileURL(ACTING).href)}` : ""}`,
  // The lead handoff (conversion, lifecycle, notify) is RECORDED — the routing decision is what N11 proves.
  "@/lib/kernel/lead-acquisition-handlers": `export async function handleLeadAssigned(p){ ${S}.handed.push(p) }`,
  "@/lib/kernel/resource-allocation": `export async function consultLeadAssignmentRecommendation(){ return { mode: "off", note: "", consumeAgentId: null } }`,
  "@/lib/agents/coverage-mode": `export async function redirectForCoverage(){ return null }`,
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }
const rows = (t: string): Row[] => ((G.__Y5.mem as MemClient).tables[t] ?? []) as Row[]
const db = () => G.__Y5.db()

// ── fixed ids (uuid-shaped, hex only) ───────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const L1 = id("2", 1), L2 = id("2", 2), LB = id("2", 3)
const U_ADM = id("a", 1), U_ADM2 = id("a", 2), U_SALLY = id("a", 3), U_BETTY = id("a", 4), U_FRANK = id("a", 5), U_L2AG = id("a", 6)
const U_JAKE = id("a", 7), U_GERALD = id("a", 8), U_A1 = id("a", 9), U_A2 = id("a", 10), U_A3 = id("a", 11), U_A4 = id("a", 12), U_CO = id("a", 13)
const U_BADM = id("b", 1), U_BAG = id("b", 2)
const AG_SALLY = id("c", 1), AG_BETTY = id("c", 2), AG_FRANK = id("c", 3), AG_L2 = id("c", 4)
const AG_A1 = id("c", 5), AG_A2 = id("c", 6), AG_A3 = id("c", 7), AG_A4 = id("c", 8), AG_B = id("c", 9)
const CL_S1 = id("d", 1), CL_S2 = id("d", 2), CL_B1 = id("d", 3), CL_B2 = id("d", 4), CL_B3 = id("d", 5), CL_X = id("d", 9)
const TC_JAKE = id("7", 1), TC_GERALD = id("7", 2), TC_B = id("7", 3)
const D1 = id("6", 1), D2 = id("6", 2), D3 = id("6", 3), D4 = id("6", 4), DB1 = id("6", 9)
let leadSeq = 0
const nextLead = () => id("f", ++leadSeq)

const usr = (uid: string, b: string, t: string, loc: string | null, first: string, last: string): Row =>
  ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id: loc, team_id: null, first_name: first, last_name: last, email: `seat-${uid.slice(-2)}@example.test` })
const ag = (aid: string, uid: string, b: string, loc: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id: null, location_id: loc, is_active: true, created_at: "2026-01-01T00:00:00.000Z" })
const office = (lid: string, b: string, name: string, mgr: string | null): Row => ({ id: lid, brokerage_id: b, status: "active", name, managing_broker_user_id: mgr })
const claim = (cid: string, b: string, uid: string, zip: string): Row => ({ id: cid, brokerage_id: b, agent_user_id: uid, team_id: null, zip_code: zip, active: true, is_primary: false, city: null, state: "FL" })

/** The N11 world: tenant A (two offices), Sally May 32583 + 32570 and Betty White 32571 in office one; tenant B claims 32583. */
function n11World(): MemClient {
  return memSupabase({
    brokerages: [
      { id: BA, plan_tier: "multi_location", default_assignment_method: "manual", billing_metadata: {} },
      { id: BB, plan_tier: "multi_location", default_assignment_method: "manual", billing_metadata: {} },
    ],
    locations: [office(L1, BA, "Office One", U_ADM), office(L2, BA, "Office Two", U_ADM2), office(LB, BB, "Other Tenant Office", U_BADM)],
    users: [
      usr(U_ADM, BA, "broker", L1, "Avery", "Admin"), usr(U_ADM2, BA, "broker", L2, "Blake", "Broker"),
      usr(U_SALLY, BA, "agent", L1, "Sally", "May"), usr(U_BETTY, BA, "agent", L1, "Betty", "White"), usr(U_FRANK, BA, "agent", L1, "Frank", "Fallback"),
      usr(U_L2AG, BA, "agent", L2, "Owen", "Two"), usr(U_BADM, BB, "broker_owner", LB, "Other", "Owner"), usr(U_BAG, BB, "agent", LB, "Other", "Agent"),
    ],
    agents: [ag(AG_SALLY, U_SALLY, BA, L1), ag(AG_BETTY, U_BETTY, BA, L1), ag(AG_FRANK, U_FRANK, BA, L1), ag(AG_L2, U_L2AG, BA, L2), ag(AG_B, U_BAG, BB, LB)],
    // The claims as Settings → Territories writes them (agent grain: agent_user_id set). Tenant B's claim on 32583 is approved in
    // tenant B's own policy — it must never be read for tenant A.
    subscriber_service_areas: [claim(CL_S1, BA, U_SALLY, "32583"), claim(CL_S2, BA, U_SALLY, "32570"), claim(CL_B1, BA, U_BETTY, "32571"), claim(CL_X, BB, U_BAG, "32583")],
    brokerage_settings: [{ id: id("9", 2), brokerage_id: BB, updated_at: "2026-12-01T00:00:00.000Z", settings: { territory_routing: { claims: { [CL_X]: { eligible: true, officeId: LB, startsOn: null, endsOn: null, leadCapacity: null, priority: 1, fallbackAgentUserId: null } } } } }],
    leads: [], assignment_rules: [], assignment_log: [], raw_scraped_leads: [], user_role_assignments: [], organization_members: [],
    agent_action_ledger: [], tenant_policy_versions: [], teams: [], contacts: [],
  })
}

/** The N12 world: one office (office one) with Jake Kennedy and Gerald Key and four agents; deals D1/D3 assigned, D2/D4 waiting. */
function n12World(names: { jake: [string, string, string]; gerald: [string, string, string] } = { jake: ["Jake", "Kennedy", "Jake Kennedy"], gerald: ["Gerald", "Key", "Gerald Key"] }): MemClient {
  const deal = (did: string, b: string, agentId: string, coordinatorId: string | null): Row =>
    ({ id: did, brokerage_id: b, agent_id: agentId, buyer_agent_id: null, seller_agent_id: null, coordinator_id: coordinatorId, deal_type: "buyer", status: "active", stage: "UNDER_CONTRACT", deleted_at: null, property_address: `${did.slice(-1)} Fixture Way` })
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", billing_metadata: {} }, { id: BB, plan_tier: "multi_location", billing_metadata: {} }],
    locations: [office(L1, BA, "Office One", U_ADM), office(L2, BA, "Office Two", U_ADM2), office(LB, BB, "Other Tenant Office", U_BADM)],
    users: [
      usr(U_ADM, BA, "broker", L1, "Avery", "Admin"), usr(U_ADM2, BA, "broker", L2, "Blake", "Broker"), usr(U_CO, BA, "compliance_officer", null, "Casey", "Compliance"),
      usr(U_JAKE, BA, "tc", L1, names.jake[0], names.jake[1]), usr(U_GERALD, BA, "tc", L1, names.gerald[0], names.gerald[1]),
      usr(U_A1, BA, "agent", L1, "Agent", "One"), usr(U_A2, BA, "agent", L1, "Agent", "Two"), usr(U_A3, BA, "agent", L1, "Agent", "Three"), usr(U_A4, BA, "agent", L1, "Agent", "Four"),
      usr(U_BADM, BB, "broker_owner", LB, "Other", "Owner"), usr(U_BAG, BB, "agent", LB, "Other", "Agent"),
    ],
    agents: [ag(AG_A1, U_A1, BA, L1), ag(AG_A2, U_A2, BA, L1), ag(AG_A3, U_A3, BA, L1), ag(AG_A4, U_A4, BA, L1), ag(AG_B, U_BAG, BB, LB)],
    transaction_coordinators: [
      { id: TC_JAKE, brokerage_id: BA, user_id: U_JAKE, display_name: names.jake[2], is_active: true, max_active_deals: 25 },
      { id: TC_GERALD, brokerage_id: BA, user_id: U_GERALD, display_name: names.gerald[2], is_active: true, max_active_deals: 25 },
      { id: TC_B, brokerage_id: BB, user_id: null, display_name: "Other Tenant Coordinator", is_active: true, max_active_deals: 25 },
    ],
    transactions: [deal(D1, BA, AG_A1, TC_JAKE), deal(D2, BA, AG_A2, null), deal(D3, BA, AG_A3, TC_GERALD), deal(D4, BA, AG_A4, null), deal(DB1, BB, AG_B, null)],
    transaction_assignments: [
      { id: id("8", 1), brokerage_id: BA, transaction_id: D1, coordinator_id: TC_JAKE, is_primary: true, assigned_by: U_ADM },
      { id: id("8", 3), brokerage_id: BA, transaction_id: D3, coordinator_id: TC_GERALD, is_primary: true, assigned_by: U_ADM },
    ],
    brokerage_settings: [], notifications: [], user_role_assignments: [], organization_members: [], teams: [], agent_action_ledger: [], tenant_policy_versions: [],
  })
}

function seat(userId: string, brokerageId: string, userType: string, agentId: string | null = null) {
  G.__Y5.session = { userId, agentId, brokerageId, teamId: null, userType, role: userType, isAuthenticated: true }
  G.__Y5.authUser = { id: userId, email: null }
}

console.log(`wave159-y5-guard — ROOT ${AT_BASE ? `${ROOT} (BASE)` : "(this tree)"}`)

// ── modules (from ROOT) ─────────────────────────────────────────────────────────────────────────────────────────────────────
const rs = await load("app/actions/admin/lead-routing-settings.ts")
const tr = await load("lib/lead-assignment/tier-routing.ts")
const ca = await load("lib/lead-assignment/contact-assignment.ts")
const mp = await load("app/actions/multi-persona.ts")
const tca = await load("app/dashboard/settings/team/tc/tc-actions.ts")
const dwo = await load("lib/auth/deal-work-ownership.ts")
const pool = await load("lib/transactions/tc-pool.ts")

section("HARNESS — positive controls")
{
  const probe = memSupabase({ t: [] }); await probe.from("t").insert({ id: "x" })
  check("N11 POSITIVE — control: the in-memory client records a write", probe.writes.length === 1)
  check("N11 POSITIVE — control: the routers and the territory door loaded from ROOT", !tr.__err && !ca.__err && !rs.__err, tr.__err ?? ca.__err ?? rs.__err)
  check("N12 POSITIVE — control: the deal doors and the deal gate loaded from ROOT", !mp.__err && !tca.__err && !dwo.__err, mp.__err ?? tca.__err ?? dwo.__err)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// G159-N11 — multi-agent ZIP territories
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const T = (over: Row = {}): Row => ({ eligible: true, officeId: L1, startsOn: null, endsOn: null, leadCapacity: null, priority: 1, fallbackAgentUserId: null, ...over })
const saveTerms = (claimId: string, terms: Row | null, reason: string | null = "fixture approval") => quiet(() => rs.setTerritoryRoutingTerms({ claimId, terms, reason }))
const asAdmin = () => seat(U_ADM, BA, "broker")
/** A fresh N11 world with the owner's three territories approved THROUGH THE DOOR (office one; Betty's names Frank as fallback).
 *  `approved` is the scenario's precondition: a negative whose scenario could not be set up (the door absent or refusing — the
 *  base tree) is ABSENT, never a vacuous pass. */
let approved = false
async function approvedWorld(): Promise<boolean> {
  G.__Y5.mem = n11World(); G.__Y5.refuse = null
  asAdmin()
  const a = await saveTerms(CL_S1, T(), "Sally May covers 32583")
  const b = await saveTerms(CL_S2, T(), "Sally May covers 32570")
  const c = await saveTerms(CL_B1, T({ fallbackAgentUserId: U_FRANK }), "Betty White covers 32571")
  approved = ok(a) && ok(b) && ok(c)
  return approved
}
const ABSENT = "scenario not constructible: the approval door is absent or refused"
async function routeLead(zip: string, extra: Row = {}, brokerageId = BA): Promise<Row> {
  const leadId = nextLead()
  rows("leads").push({ id: leadId, brokerage_id: brokerageId, lifecycle_state: "consented", lead_stage: "qualified", lead_score: 70, property_zip_code: zip, source: "web", urgency_level: "medium", agent_id: null, motivation_type: "selling", persona: "downsizer", ...extra })
  G.__Y5.handed = []
  const r = await quiet(() => tr.autoAssignLead({ leadId, brokerageId, trigger: "ai_isa_qualified" }))
  return (threw(r) ? { assigned: false, reason: `threw: ${threw(r)}` } : r) as Row
}
const routeContact = (zip: string, more: Row = {}) => quiet(() => ca.resolveAgentForContact({ brokerageId: BA, propertyZipCode: zip, client: db(), ...more }))
const reasonOf = (r: Row) => String(r.reason ?? "")

section("N11 POSITIVE — Sally May 32583 + 32570, Betty White 32571 (office one), approved at the door, routed by the real routers")
{
  const saved = await approvedWorld()
  check("N11 POSITIVE — the admin's door saves the three approvals (setTerritoryRoutingTerms)", saved)
  const policy = rows("brokerage_settings").find((r) => r.brokerage_id === BA)?.settings?.territory_routing?.claims ?? {}
  check("N11 POSITIVE — the terms land in the tenant policy territory_routing, keyed by each claim (tenant A's row only)", !!policy[CL_S1] && !!policy[CL_S2] && !!policy[CL_B1] && !policy[CL_X], Object.keys(policy))
  check("N11 POSITIVE — the policy is VERSIONED (a tenant_policy_versions row for territory_routing, changed by the admin)", rows("tenant_policy_versions").some((v) => v.brokerage_id === BA && v.policy_key === "territory_routing" && v.changed_by === U_ADM), rows("tenant_policy_versions").map((v) => v.policy_key))
  check("N11 POSITIVE — each approval leaves a receipt (agent_action_ledger tenant.territory.routing_terms, actor the admin)", rows("agent_action_ledger").filter((l) => l.action === "tenant.territory.routing_terms" && l.actor_user_id === U_ADM).length === 3, rows("agent_action_ledger").map((l) => l.action))
  for (const [zip, agent, who] of [["32583", AG_SALLY, "Sally May"], ["32570", AG_SALLY, "Sally May"], ["32571", AG_BETTY, "Betty White"]] as const) {
    const r = await routeLead(zip)
    check(`N11 POSITIVE — a qualified lead in ${zip} is assigned to ${who} (autoAssignLead), method geo_based`, r.assigned === true && r.agentId === agent && r.method === "geo_based", { agentId: r.agentId, method: r.method, reason: r.reason })
    check(`N11 POSITIVE — ${zip}: the routing reason names the territory and its priority`, reasonOf(r).includes(`territory: ZIP ${zip} is in this agent's approved territory (priority 1)`), reasonOf(r))
    check(`N11 POSITIVE — ${zip}: the handoff is committed to ${who} with method geo_based (handleLeadAssigned)`, G.__Y5.handed.length === 1 && G.__Y5.handed[0].agentId === agent && G.__Y5.handed[0].method === "geo_based", G.__Y5.handed)
  }
  const plus4 = await routeLead("32583-1204")
  check("N11 POSITIVE — a ZIP+4 (32583-1204) is read as 32583 → Sally May", plus4.agentId === AG_SALLY && plus4.method === "geo_based", plus4)
  const c1 = await routeContact("32583"), c2 = await routeContact("32571")
  check("N11 POSITIVE — the contact path agrees: 32583 → Sally May, method territory (resolveAgentForContact)", (c1 as Row)?.agentId === AG_SALLY && (c1 as Row)?.method === "territory", c1)
  check("N11 POSITIVE — the contact path agrees: 32571 → Betty White, method territory", (c2 as Row)?.agentId === AG_BETTY && (c2 as Row)?.method === "territory", c2)
  const view = await quiet(() => rs.getTerritoryRoutingTerms())
  const v = view as Row
  check("N11 POSITIVE — the admin's view lists the three claims with names, ZIPs and saved terms, and no other tenant's claim", v?.ok === true && v.claims?.length === 3 && v.claims.every((c: Row) => c.terms?.eligible === true) && v.claims.some((c: Row) => c.agentName === "Sally May" && c.zipCode === "32570") && v.claims.some((c: Row) => c.agentName === "Betty White" && c.zipCode === "32571"), v)
}

section("N11 NEGATIVE — fallbacks are documented; nothing leaks")
{
  // WRONG ZIP — next door to Sally's, covered by nobody.
  await approvedWorld()
  const wrong = await routeLead("32584")
  check("N11 NEGATIVE — wrong ZIP (32584, beside Sally's approved 32583) reaches neither Sally nor Betty and is not a territory pick", approved && wrong.agentId !== AG_SALLY && wrong.agentId !== AG_BETTY && wrong.method !== "geo_based" && G.__Y5.handed.length === 0, approved ? wrong : ABSENT)
  check("N11 NEGATIVE — wrong ZIP: the documented fallback is the tenant's default method (Manual → held for a person)", approved && wrong.held === true && reasonOf(wrong).includes("default method is Manual"), approved ? reasonOf(wrong) : ABSENT)
  const ok32583 = await routeLead("32583")
  check("N11 NEGATIVE — control: in the same world 32583 still reaches Sally (the wrong-ZIP refusal is not a broken router)", ok32583.agentId === AG_SALLY, ok32583)

  // ABSENT / UNAPPROVED — claims exist but no admin approved them.
  G.__Y5.mem = n11World()
  const unapproved = await routeLead("32583")
  check("N11 NEGATIVE — an unapproved claim routes nothing: held, and the reason says the claim is not approved", unapproved.held === true && unapproved.agentId == null && reasonOf(unapproved).includes("no claim on it is approved"), reasonOf(unapproved))

  // AN AGENT CANNOT APPROVE THEIR OWN CLAIM.
  seat(U_SALLY, BA, "agent", AG_SALLY)
  const self = await saveTerms(CL_S1, T(), "self-approval")
  check("N11 NEGATIVE — Sally (an agent) cannot approve her own territory at the door, and nothing is saved", !ok(self) && /Only a broker, an admin or a team lead/.test(errOf(self)) && !rows("brokerage_settings").some((r) => r.brokerage_id === BA && r.settings?.territory_routing), errOf(self))
  asAdmin()

  // ANOTHER TENANT'S CLAIM — at the door and at routing time.
  const foreign = await saveTerms(CL_X, T({ officeId: LB }), "cross-tenant")
  check("N11 NEGATIVE — tenant A's admin cannot set terms on tenant B's claim (\"not in your brokerage\")", !ok(foreign) && /not in your brokerage/i.test(errOf(foreign)), errOf(foreign))
  await approvedWorld()
  const bLead = await routeLead("32583", {}, BB)
  check("N11 NEGATIVE — tenant B's lead in 32583 goes to tenant B's own territory agent, never to Sally", bLead.agentId === AG_B && bLead.agentId !== AG_SALLY, bLead)
  const aLead = await routeLead("32583")
  check("N11 NEGATIVE — tenant A's lead in 32583 never reaches tenant B's agent (B's approved claim is never read for A)", aLead.agentId === AG_SALLY, aLead)

  // WRONG OFFICE — at the door.
  await approvedWorld()
  const toL2 = await saveTerms(CL_B1, T({ officeId: L2 }), "wrong office")
  check("N11 NEGATIVE — the door refuses an office the agent does not work out of (Betty is in office one, terms say office two)", !ok(toL2) && /different office/i.test(errOf(toL2)), errOf(toL2))
  const fbOut = await saveTerms(CL_B1, T({ fallbackAgentUserId: U_L2AG }), "fallback in another office")
  check("N11 NEGATIVE — the door refuses a fallback agent from another office", !ok(fbOut) && /fallback agent works out of a different office/i.test(errOf(fbOut)), errOf(fbOut))
  const fbSelf = await saveTerms(CL_B1, T({ fallbackAgentUserId: U_BETTY }), "fallback is the claimant")
  check("N11 NEGATIVE — the door refuses a fallback who is the territory's own agent", !ok(fbSelf) && /someone other/i.test(errOf(fbSelf)), errOf(fbSelf))

  // WRONG OFFICE — at routing time (Betty moved to office two after approval): her fallback takes it, said.
  for (const t of ["users", "agents"]) for (const r of rows(t)) if (r.id === U_BETTY || r.id === AG_BETTY) r.location_id = L2
  const moved = await routeLead("32571")
  check("N11 NEGATIVE — Betty moved offices: 32571 goes to the territory's fallback agent (Frank, office one), never to Betty", moved.agentId === AG_FRANK && moved.method === "geo_based", moved)
  check("N11 NEGATIVE — wrong office: the reason documents it (different office → the fallback agent takes it)", /works out of a different office/.test(reasonOf(moved)) && /fallback agent takes it/.test(reasonOf(moved)), reasonOf(moved))
  // …and with no fallback: held for a person, said.
  await approvedWorld()
  await saveTerms(CL_B1, T(), "no fallback")
  for (const t of ["users", "agents"]) for (const r of rows(t)) if (r.id === U_BETTY || r.id === AG_BETTY) r.location_id = L2
  const movedNoFb = await routeLead("32571")
  check("N11 NEGATIVE — wrong office and no fallback: held for a person (not Betty), reason names the office mismatch", movedNoFb.held === true && movedNoFb.agentId == null && /different office/.test(reasonOf(movedNoFb)), reasonOf(movedNoFb))

  // OVERLAP — Betty files a claim on Sally's 32583; approved at the same priority.
  await approvedWorld()
  rows("subscriber_service_areas").push(claim(CL_B2, BA, U_BETTY, "32583"))
  const lap = await saveTerms(CL_B2, T(), "Betty also covers 32583")
  const overlap = await routeLead("32583")
  check("N11 NEGATIVE — an equal-priority overlap (Sally and Betty both approved on 32583) picks NOBODY: held for a person", ok(lap) && overlap.held === true && overlap.agentId == null, overlap)
  check("N11 NEGATIVE — overlap: the reason says an admin must choose and none was picked", /none was picked/.test(reasonOf(overlap)), reasonOf(overlap))
  await saveTerms(CL_B2, T({ priority: 2 }), "Sally first on 32583")
  const arbiter = await routeLead("32583")
  check("N11 NEGATIVE — control: once the admin orders them (Betty priority 2), the arbiter is deterministic → Sally", arbiter.agentId === AG_SALLY && reasonOf(arbiter).includes("(priority 1)"), arbiter)

  // REASSIGNMENT — the admin moves 32570 from Sally to Betty.
  await approvedWorld()
  const owned = nextLead()
  rows("leads").push({ id: owned, brokerage_id: BA, lifecycle_state: "assigned", lead_stage: "qualified", lead_score: 70, property_zip_code: "32570", source: "web", agent_id: AG_SALLY, motivation_type: "selling", persona: null })
  const stop = await saveTerms(CL_S2, null, "32570 moves to Betty")
  rows("subscriber_service_areas").push(claim(CL_B3, BA, U_BETTY, "32570"))
  const take = await saveTerms(CL_B3, T(), "Betty takes 32570")
  const after = await routeLead("32570")
  check("N11 NEGATIVE — reassignment: once 32570 is stopped for Sally and approved for Betty, a NEW lead goes to Betty, not Sally", ok(stop) && ok(take) && after.agentId === AG_BETTY, after)
  G.__Y5.handed = []
  const kept = await quiet(() => tr.autoAssignLead({ leadId: owned, brokerageId: BA, trigger: "ai_isa_qualified" })) as Row
  const moved32570 = approved && ok(stop) && ok(take)
  check("N11 NEGATIVE — reassignment never moves Sally's ALREADY-assigned 32570 lead (agent ownership preserved, no second handoff)", moved32570 && kept.alreadyAssigned === true && kept.agentId === AG_SALLY && G.__Y5.handed.length === 0, moved32570 ? kept : ABSENT)
  const ownedContact = await routeContact("32570", { ownerAgentId: AG_SALLY })
  check("N11 NEGATIVE — after the reassignment, a contact Sally already owns in 32570 stays hers (owner outranks territory)", moved32570 && (ownedContact as Row)?.agentId === AG_SALLY && (ownedContact as Row)?.method === "owner", moved32570 ? ownedContact : ABSENT)

  // ENDED — a territory whose end date has passed.
  await approvedWorld()
  await saveTerms(CL_S1, T({ endsOn: "2000-12-31" }), "ended")
  const ended = await routeLead("32583")
  check("N11 NEGATIVE — an ended territory (ended 2000-12-31) routes nothing: held, reason says it is not in effect", ended.held === true && ended.agentId == null && /not in effect/.test(reasonOf(ended)), reasonOf(ended))

  // CAPACITY — Sally's 32583 takes at most one open lead; Frank is the fallback.
  await approvedWorld()
  await saveTerms(CL_S1, T({ leadCapacity: 1, fallbackAgentUserId: U_FRANK }), "limit one")
  const under = await routeLead("32583")
  check("N11 NEGATIVE — control: under her limit, 32583 still reaches Sally", under.agentId === AG_SALLY, under)
  rows("leads").push({ id: nextLead(), brokerage_id: BA, lifecycle_state: "assigned", lead_stage: "qualified", property_zip_code: "32583", agent_id: AG_SALLY })
  const full = await routeLead("32583")
  check("N11 NEGATIVE — at her lead limit, 32583 goes to the territory's fallback (Frank), reason names the limit", full.agentId === AG_FRANK && /lead limit/.test(reasonOf(full)), full)

  // INACTIVE CLAIM ROW — the agent switched the claim off in Settings → Territories.
  await approvedWorld()
  for (const r of rows("subscriber_service_areas")) if (r.id === CL_S1) r.active = false
  const off = await routeLead("32583")
  check("N11 NEGATIVE — an approved claim switched inactive never routes (32583 → held, not Sally)", approved && off.agentId !== AG_SALLY && off.held === true, approved ? off : ABSENT)

  // A REFUSED READ — never a pick on a guess.
  await approvedWorld()
  G.__Y5.refuse = "subscriber_service_areas"
  const refused = await routeLead("32583")
  const refusedC = await routeContact("32583")
  G.__Y5.refuse = null
  check("N11 NEGATIVE — a refused territory read HOLDS the lead for a person (never a pick on facts nobody saw)", refused.held === true && refused.agentId == null && /held for a person rather than routed on a guess/.test(reasonOf(refused)), reasonOf(refused))
  check("N11 NEGATIVE — a refused territory read refuses the contact path too (it throws, no agent picked)", !!threw(refusedC) && /no agent picked on a guess/.test(threw(refusedC)!), refusedC)
}

section("N11 NEGATIVE — ZIP is a territory aid, never a proxy for a protected trait")
{
  await approvedWorld()
  const variants: Row[] = [
    { persona: "first_time_buyer", motivation_type: "buying", source: "zillow", lead_score: 12, urgency_level: "low", first_name: "Maria", last_name: "Garcia", preferred_language: "es" },
    { persona: "investor", motivation_type: "selling", source: "referral", lead_score: 99, urgency_level: "high", first_name: "Wei", last_name: "Chen", preferred_language: "zh" },
    { persona: "downsizer", motivation_type: "relocating", source: "open_house", lead_score: 50, urgency_level: "medium", first_name: "Jamal", last_name: "Washington", preferred_language: "en" },
    { persona: null, motivation_type: null, source: null, lead_score: null, urgency_level: null },
  ]
  const picks: Array<string | null> = []
  for (const v of variants) picks.push(((await routeLead("32583", v)).agentId as string | null) ?? null)
  check("N11 NEGATIVE — four leads in 32583 differing in persona, motivation, source, score, urgency, name and language all reach the SAME agent (Sally)", picks.every((p) => p === AG_SALLY), picks)
  // SOURCE: the decider reads no person field (comment-stripped, string literals blanked) — finder proven on a specimen first.
  const TRAIT = /\b(first_name|last_name|full_name|email|phone|persona|motivation_type|preferred_language|language|race|ethnicity|religion|gender|sex|age|familial_status|disability|national_origin|photo|lead_score|source|urgency_level)\b/
  check("N11 NEGATIVE — control: the trait finder flags a specimen that reads a person's field", TRAIT.test("const x = lead.preferred_language ?? lead.first_name"))
  const rm = raw("lib/lead-assignment/rule-matcher.ts")
  const start = rm.indexOf("export function decideTerritoryAssignment(")
  const body = start >= 0 ? blankStrings(stripComments(rm.slice(start, rm.indexOf("\n}\n", start) + 2))) : ""
  check("N11 NEGATIVE — the territory decider (decideTerritoryAssignment) reads no person field: only the ZIP, the day and the claims", body.length > 0 && !TRAIT.test(body) && /input\.zip/.test(body), body.length ? (body.match(TRAIT) ?? [])[0] : "decider absent")
  const rp = raw("lib/lead-assignment/routing-profiles.ts")
  const ls = rp.indexOf("export async function loadTerritoryClaimFacts(")
  const loader = ls >= 0 ? stripComments(rp.slice(ls)) : ""
  const selects = [...loader.matchAll(/\.select\("([^"]*)"\)/g)].map((m) => m[1])
  check("N11 NEGATIVE — control: the select finder recognises a name column in a specimen select", /\bfirst_name\b/.test([...`.select("id, first_name")`.matchAll(/\.select\("([^"]*)"\)/g)].map((m) => m[1]).join(",")))
  check("N11 NEGATIVE — the territory loader selects ids, ZIPs, offices, teams and counts only — no name or trait column", selects.length >= 4 && !TRAIT.test(selects.join(",")) && !/name/.test(selects.join(",")), selects)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// G159-N12 — Jake Kennedy and Gerald Key, each one admin-defined half of one office
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const HALVES = {
  method: "agent_roster",
  members: [
    { coordinatorId: TC_JAKE, weight: 1, agentIds: [AG_A1, AG_A2], dealTypes: [], unavailable: [] },
    { coordinatorId: TC_GERALD, weight: 1, agentIds: [AG_A3, AG_A4], dealTypes: [], unavailable: [] },
  ],
  fallbackCoordinatorId: null,
}
const deal = (did: string) => rows("transactions").find((t) => t.id === did) ?? {}
const junction = (did: string) => rows("transaction_assignments").filter((a) => a.transaction_id === did)
const access = async (userId: string, userType: string, did: string) => {
  const r = await quiet(() => dwo.loadDealWorkAccess(db(), { userId, brokerageId: BA, userType, transactionId: did })) as Row
  return { role: r?.access?.role ?? (threw(r) ? `threw: ${threw(r)}` : r?.error ?? "none?"), read: r?.access?.capabilities?.read === true, assist: r?.access?.capabilities?.assist === true }
}
const mpAssign = (transactionId: string, coordinatorId: string, reason?: string) => quiet(() => mp.assignTransactionCoordinator({ transactionId, coordinatorId, ...(reason === undefined ? {} : { reason }) }))

section("N12 POSITIVE — the admin defines each coordinator's half of office one; the pool assigns; each reads its own")
{
  G.__Y5.mem = n12World()
  seat(U_ADM, BA, "broker")
  const saved = await quiet(() => tca.saveTcAssignmentPool({ scope: L1, pool: HALVES, reason: "office one split by agent list" }))
  check("N12 POSITIVE — the office-one broker saves the pool: Jake Kennedy works agents one and two, Gerald Key agents three and four", ok(saved), saved)
  const pools = rows("brokerage_settings").find((r) => r.brokerage_id === BA)?.settings?.tc_assignment_pools?.pools ?? {}
  check("N12 POSITIVE — the pool lands in the tenant policy tc_assignment_pools for office one, keyed by coordinator ids (no name stored)", !!pools[L1] && pools[L1].members?.length === 2 && !JSON.stringify(pools).includes("Kennedy") && !JSON.stringify(pools).includes("Gerald"), pools)
  check("N12 POSITIVE — the pool policy is VERSIONED (tenant_policy_versions tc_assignment_pools, changed by the admin)", rows("tenant_policy_versions").some((v) => v.policy_key === "tc_assignment_pools" && v.changed_by === U_ADM), rows("tenant_policy_versions").map((v) => v.policy_key))
  const ran = await quiet(() => tca.applyTcAssignmentPool()) as Row
  check("N12 POSITIVE — \"Assign waiting deals now\" assigns the two waiting deals (applyTcAssignmentPool)", ok(ran) && ran.assigned?.length === 2 && (ran.held?.length ?? 0) === 0, ran)
  check("N12 POSITIVE — agent two's waiting deal (D2) goes to Jake Kennedy; agent four's (D4) to Gerald Key", deal(D2).coordinator_id === TC_JAKE && deal(D4).coordinator_id === TC_GERALD, { D2: deal(D2).coordinator_id, D4: deal(D4).coordinator_id })
  check("N12 POSITIVE — each assignment writes the row the coordinator dashboard reads (primary, assigned by the admin)", junction(D2).some((a) => a.coordinator_id === TC_JAKE && a.is_primary === true && a.assigned_by === U_ADM) && junction(D4).some((a) => a.coordinator_id === TC_GERALD && a.is_primary === true && a.assigned_by === U_ADM), { D2: junction(D2), D4: junction(D4) })
  const receipts = rows("agent_action_ledger").filter((l) => l.action === "transaction.coordinator.pool_assign")
  check("N12 POSITIVE — each assignment leaves one receipt naming the person who ran it and the policy version it ran under", receipts.length === 2 && receipts.every((l) => l.actor_user_id === U_ADM && String(l.policy_ref ?? "").startsWith("tc_assignment_pools@") && l.status === "executed"), receipts.map((l) => ({ actor: l.actor_user_id, ref: l.policy_ref, status: l.status })))
  check("N12 POSITIVE — the receipt says why in words (\"coordinates this agent's deals on the admin's list\")", receipts.length === 2 && receipts.every((l) => /coordinates this agent's deals on the admin's list/.test(String(l.reason_detail ?? ""))), receipts.map((l) => l.reason_detail))
  for (const [who, uid, dids] of [["Jake Kennedy", U_JAKE, [D1, D2]], ["Gerald Key", U_GERALD, [D3, D4]]] as const) {
    for (const did of dids) {
      const a = await access(uid, "tc", did)
      check(`N12 POSITIVE — ${who} may read and assist on deal ${did.slice(-1)} of his own half (loadDealWorkAccess: assisting_tc)`, a.role === "assisting_tc" && a.read && a.assist, a)
    }
  }
  // The admin's manual reassignment — recorded with its reason, and "no reason given" when none is typed.
  const moved = await mpAssign(D2, TC_GERALD, "Jake is out this week")
  check("N12 POSITIVE — the admin reassigns D2 to Gerald Key by hand on the deal page (assignTransactionCoordinator)", ok(moved) && deal(D2).coordinator_id === TC_GERALD && junction(D2).some((a) => a.coordinator_id === TC_GERALD && a.is_primary === true) && junction(D2).some((a) => a.coordinator_id === TC_JAKE && a.is_primary === false), { moved, D2: junction(D2) })
  const manual = rows("agent_action_ledger").filter((l) => l.action === "transaction.coordinator.assign")
  check("N12 POSITIVE — the manual reassignment's receipt carries the admin's reason", manual.some((l) => l.actor_user_id === U_ADM && l.detail?.override_reason === "Jake is out this week"), manual.map((l) => l.detail))
  await mpAssign(D2, TC_JAKE)
  check("N12 POSITIVE — a reassignment with no reason is recorded as \"no reason given\"", rows("agent_action_ledger").some((l) => l.action === "transaction.coordinator.assign" && l.detail?.override_reason === "no reason given"), rows("agent_action_ledger").filter((l) => l.action === "transaction.coordinator.assign").map((l) => l.detail))
}

section("N12 POSITIVE — the split is ids, never names: the same pool with the two people's names swapped")
{
  G.__Y5.mem = n12World({ jake: ["Gerald", "Key", "Gerald Key"], gerald: ["Jake", "Kennedy", "Jake Kennedy"] })
  seat(U_ADM, BA, "broker")
  const s = await quiet(() => tca.saveTcAssignmentPool({ scope: L1, pool: HALVES, reason: "same split, names swapped" }))
  const r = await quiet(() => tca.applyTcAssignmentPool())
  check("N12 POSITIVE — with every name swapped the pool assigns by coordinator id exactly as before (D2 → the first coordinator row, D4 → the second)", ok(s) && ok(r) && deal(D2).coordinator_id === TC_JAKE && deal(D4).coordinator_id === TC_GERALD, { D2: deal(D2).coordinator_id, D4: deal(D4).coordinator_id })
  const nameReads = [...stripComments(raw("lib/transactions/tc-pool.ts")).matchAll(/decideTcAssignment\(\{([^}]*)\}/g)].map((m) => m[1]).join(" ")
  check("N12 POSITIVE — the pool decision is handed ids, a side and counts only (no display_name, first_name or last_name)", nameReads.length > 0 && !/display_name|first_name|last_name|nameOf/.test(nameReads), nameReads || "decideTcAssignment call absent")
}

section("N12 POSITIVE — leave and capacity fall to the pool's fallback; a deal nobody can take is HELD and told (lib sweep, SIMULATED schedule)")
{
  if (pool.__err) check("N12 POSITIVE — the pool module exists (lib/transactions/tc-pool.ts)", false, "absent")
  else {
    G.__Y5.mem = n12World()
    const leave = { ...HALVES, members: [{ ...HALVES.members[0], unavailable: [{ from: "2026-12-01", to: "2026-12-31" }] }, HALVES.members[1]], fallbackCoordinatorId: TC_GERALD }
    rows("brokerage_settings").push({ id: id("9", 1), brokerage_id: BA, updated_at: null, settings: { tc_assignment_pools: { pools: { [L1]: leave } } } })
    const r = await quiet(() => pool.applyTcAssignmentPools(db(), BA, { onDate: "2026-12-09", actor: { kind: "schedule" } })) as Row
    const d2 = r?.assigned?.find((a: Row) => a.transactionId === D2)
    check("N12 POSITIVE — Jake on leave 2026-12-01..31: on 2026-12-09 his half's deal (D2) goes to the pool's fallback, Gerald Key", deal(D2).coordinator_id === TC_GERALD && /on leave that day/.test(String(d2?.words ?? "")) && /fallback coordinator/.test(String(d2?.words ?? "")), r)
    G.__Y5.mem = n12World()
    for (const c of rows("transaction_coordinators")) if (c.id === TC_JAKE) c.max_active_deals = 1
    rows("brokerage_settings").push({ id: id("9", 1), brokerage_id: BA, updated_at: null, settings: { tc_assignment_pools: { pools: { [L1]: HALVES } } } })
    const cap = await quiet(() => pool.applyTcAssignmentPools(db(), BA, { onDate: "2026-12-09", actor: { kind: "schedule" } })) as Row
    const held = cap?.held?.find((h: Row) => h.transactionId === D2)
    check("N12 NEGATIVE — Jake at his deal limit and no fallback: D2 is HELD (no coordinator guessed), in words", deal(D2).coordinator_id == null && junction(D2).length === 0 && /unavailable/.test(String(held?.words ?? "")), cap)
    check("N12 NEGATIVE — the held deal is told to the accountable people once (a tc_assignment_held notice)", held?.told === true && rows("notifications").filter((n) => n.type === "tc_assignment_held" && n.entity_id === D2).length >= 1, rows("notifications").map((n) => ({ type: n.type, to: n.user_id })))
    check("N12 NEGATIVE — a schedule run is never recorded as a person: D4's assignment row has assigned_by null", junction(D4).some((a) => a.coordinator_id === TC_GERALD && a.assigned_by === null), junction(D4))
    const sched = rows("agent_action_ledger").filter((l) => l.action === "transaction.coordinator.pool_assign")
    check("N12 NEGATIVE — the schedule's receipt names the deal_coordinator manager, never a user", sched.length === 1 && sched[0].actor_type === "manager" && sched[0].actor_manager_key === "deal_coordinator" && !sched[0].actor_user_id, sched.map((l) => ({ type: l.actor_type, key: l.actor_manager_key, user: l.actor_user_id })))
  }
}

section("N12 NEGATIVE — same office and same seat give a coordinator NOTHING of the other's deals")
{
  G.__Y5.mem = n12World()
  // READ: the deal gate, before any pool ran.
  for (const [who, uid, did] of [["Jake Kennedy", U_JAKE, D3], ["Jake Kennedy", U_JAKE, D4], ["Gerald Key", U_GERALD, D1], ["Gerald Key", U_GERALD, D2]] as const) {
    const a = await access(uid, "tc", did)
    check(`N12 NEGATIVE — ${who} cannot read or assist on deal ${did.slice(-1)} (the other half's) by being in the same office (role none)`, a.role === "none" && !a.read && !a.assist, a)
  }
  // EDIT / TAKE: the deal page's "Assign TC" door — Jake naming himself on Gerald's waiting deal and on Gerald's assigned deal.
  seat(U_JAKE, BA, "tc")
  const takeD4 = await mpAssign(D4, TC_JAKE)
  check("N12 NEGATIVE — Jake cannot take Gerald's waiting deal D4 at the deal page door (assignTransactionCoordinator refuses)", !ok(takeD4) && /Only your brokerage's admins assign transaction coordinators/.test(errOf(takeD4)), takeD4)
  check("N12 NEGATIVE — …and D4 is unchanged: no coordinator on the deal, no assignment row", deal(D4).coordinator_id == null && junction(D4).length === 0, { D4: deal(D4).coordinator_id, rows: junction(D4) })
  const takeD3 = await mpAssign(D3, TC_JAKE)
  check("N12 NEGATIVE — Jake cannot take Gerald's assigned deal D3 either; D3 stays Gerald's", !ok(takeD3) && /Only your brokerage's admins assign/.test(errOf(takeD3)) && deal(D3).coordinator_id === TC_GERALD && !junction(D3).some((a) => a.coordinator_id === TC_JAKE), { takeD3, D3: deal(D3).coordinator_id })
  const viaSettings = await quiet(() => tca.assignTransactionToCoordinator({ transactionId: D4, coordinatorId: TC_JAKE, brokerageId: BA }))
  check("N12 NEGATIVE — Jake cannot take D4 through Settings → Team → TC either (assignTransactionToCoordinator)", !ok(viaSettings) && /Only brokers and admins can manage transaction coordinators/.test(errOf(viaSettings)) && deal(D4).coordinator_id == null && junction(D4).length === 0, viaSettings)
  const ownPool = await quiet(() => tca.saveTcAssignmentPool({ scope: L1, pool: { ...HALVES, members: [{ ...HALVES.members[0], agentIds: [AG_A1, AG_A2, AG_A3, AG_A4] }, { ...HALVES.members[1], agentIds: [] }] }, reason: "take it all" }))
  check("N12 NEGATIVE — Jake cannot redraw the halves (saveTcAssignmentPool refuses a coordinator) and nothing is saved", !ok(ownPool) && /Only brokers and admins can manage transaction coordinators/.test(errOf(ownPool)) && !rows("brokerage_settings").some((r) => r.brokerage_id === BA && r.settings?.tc_assignment_pools), ownPool)
  const runPool = await quiet(() => tca.applyTcAssignmentPool())
  check("N12 NEGATIVE — Jake cannot run the pool (applyTcAssignmentPool refuses a coordinator) and no deal moved", !ok(runPool) && /Only brokers and admins can manage transaction coordinators/.test(errOf(runPool)) && deal(D2).coordinator_id == null && deal(D4).coordinator_id == null, runPool)
  // Other seats that are not the office's assigners.
  seat(U_CO, BA, "compliance_officer")
  const co = await mpAssign(D4, TC_GERALD)
  check("N12 NEGATIVE — the compliance officer (tenant-wide, read-only) cannot assign a coordinator; D4 unchanged", !ok(co) && /reviews deals but does not assign/.test(errOf(co)) && deal(D4).coordinator_id == null && junction(D4).length === 0, co)
  seat(U_ADM2, BA, "broker")
  const other = await mpAssign(D4, TC_GERALD)
  check("N12 NEGATIVE — office two's broker cannot assign office one's deal; D4 unchanged", !ok(other) && /not one you assign coordinators for/.test(errOf(other)) && deal(D4).coordinator_id == null && junction(D4).length === 0, other)
  const otherPool = await quiet(() => tca.saveTcAssignmentPool({ scope: L1, pool: HALVES, reason: "not my office" }))
  check("N12 NEGATIVE — office two's broker cannot set office one's pool", !ok(otherPool) && /not yours to set/.test(errOf(otherPool)), errOf(otherPool))
  // Another tenant's coordinator / deal, from office one's own broker.
  seat(U_ADM, BA, "broker")
  const fc = await mpAssign(D4, TC_B)
  check("N12 NEGATIVE — another tenant's coordinator is refused (\"not found in your brokerage\"); D4 unchanged", !ok(fc) && /not found in your brokerage/i.test(errOf(fc)) && deal(D4).coordinator_id == null, errOf(fc))
  const fd = await mpAssign(DB1, TC_GERALD)
  const db1 = rows("transactions").find((t) => t.id === DB1)
  check("N12 NEGATIVE — another tenant's deal is refused; it is unchanged", !ok(fd) && /not one you assign coordinators for/.test(errOf(fd)) && db1?.coordinator_id == null && !rows("transaction_assignments").some((a) => a.transaction_id === DB1), errOf(fd))
  // The parser: a split is what the admin TYPED — never derived — and one agent is never on both halves.
  const both = await quiet(() => tca.saveTcAssignmentPool({ scope: L1, pool: { ...HALVES, members: [{ ...HALVES.members[0], agentIds: [AG_A1, AG_A2, AG_A3] }, HALVES.members[1]] }, reason: "overlap" }))
  check("N12 NEGATIVE — a split that puts one agent on both halves is refused at the door, in words", !ok(both) && /on both coordinator/.test(errOf(both)), errOf(both))
  const noList = await quiet(() => tca.saveTcAssignmentPool({ scope: L1, pool: { ...HALVES, members: [{ ...HALVES.members[0], agentIds: [] }, { ...HALVES.members[1], agentIds: [] }] }, reason: "infer the halves" }))
  check("N12 NEGATIVE — a roster pool with no agent lists is refused: the halves are never inferred (from names or anything else)", !ok(noList) && /needs at least one agent/.test(errOf(noList)), errOf(noList))
  // Positive control for the "unchanged" finders above: the admin's own call on D4 lands, and the finders see it.
  const adm = await mpAssign(D4, TC_GERALD, "control")
  check("N12 NEGATIVE — control: office one's broker assigning D4 to Gerald lands, and the same finders see the row", ok(adm) && deal(D4).coordinator_id === TC_GERALD && junction(D4).length === 1, { adm, D4: junction(D4) })
}

section("N12 NEGATIVE — OWNER-HELD: the database half (row security), written as packets, not applied")
{
  const m98 = raw("supabase/migrations/m1398-a-coordinator-reads-only-the-deals-assigned-to-it.sql")
  const m99 = raw("supabase/migrations/m1399-the-coordinator-roster-and-deal-assignments-are-written-by-admins.sql")
  const HEAD = "-- OWNER SQL PACKET — NOT APPLIED — Wave 159"
  check("N12 NEGATIVE (owner-held) — m1398 exists, is headed NOT APPLIED, and narrows the coordinator arm of transactions_brokerage_staff_read to assigned deals", m98.split("\n")[0] === HEAD && /ALTER POLICY transactions_brokerage_staff_read/.test(stripComments(m98)) && /tc_assigned_to_transaction\(id, brokerage_id\)/.test(stripComments(m98)), m98.split("\n")[0] || "absent")
  check("N12 NEGATIVE (owner-held) — m1399 exists, is headed NOT APPLIED, and gives the roster and assignment rows an admin-only write policy", m99.split("\n")[0] === HEAD && /is_brokerage_admin\(\)/.test(stripComments(m99)) && /ENABLE ROW LEVEL SECURITY/.test(stripComments(m99)), m99.split("\n")[0] || "absent")
}

console.log(`\n${passed} passed, ${failed} failed`)
console.log(failed === 0 ? "WAVE159_Y5_PASS" : "WAVE159_Y5_FAIL")
if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
console.log([
  "BLIND SPOTS:",
  "SIMULATED — an in-memory database: no row security, no CHECK, no FK; the session is a fixture.",
  "The database half of N12 (m1398 read narrowing, m1399 admin-only roster/assignment writes) is OWNER-HELD: the packets are only checked for shape here; until applied, a coordinator's direct PostgREST read of public.transactions is still admitted tenant-wide by the live staff-read policy.",
  "The lead handoff (handleLeadAssigned), the allocation recommender and coverage mode are stubbed: a tenant on resource_allocation consume mode, or an agent in coverage mode, can still replace a territory pick after it is made (recorded in the reason).",
  "Contact capture on an agent's SESSION client cannot read brokerage_settings under row security, so there an approved territory reads as unapproved (falls through to the rules) — proven only on the service client here.",
  "Leads carry no office column: a territory's office is judged by its agent's (and fallback's) office against the terms' office, not the lead's.",
  "A refused open-lead count is treated as at the limit (fail closed) — not exercised separately.",
  "The pool sweep is run by an admin's button or a lib call; no cron runs it yet (CROSS-LANE).",
  "A manually reassigned coordinator keeps a non-primary helper row on the deal (one primary, many helpers — unchanged), so the deal gate still admits them as assisting.",
  "The territories and TC settings pages themselves are not rendered here (no RENDERED evidence).",
].join("\n  "))
process.exit(failed === 0 ? 0 : 1)
