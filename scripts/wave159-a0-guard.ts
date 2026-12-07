#!/usr/bin/env tsx
/**
 * scripts/wave159-a0-guard.ts — WAVE 159 · LANE 159A0: the shared reach primitives the security lanes call.
 *
 * Directive §3 Lane 159A ("binding reach rules", report Q33) and the read-only ADMIN-ROSTER-REACH-AUDIT §4 rule 3 (the two
 * deal-desk rules disagree, 26 rows). Three primitives, each the EXTENSION of a survivor — no second resolver:
 *   1. lib/auth/agent-work-oversight.ts assertOverseesAgentWork(svc, viewer, { agentId }) — the agents.id-owner form.
 *   2. lib/auth/agent-work-oversight.ts resolveAgentWorkListScope / agentWorkInListScope / applyAgentWorkListScope — which
 *      records an aggregate or list may include, derived from the same seat classes and scope resolvers.
 *   3. lib/transactions/role-guard.ts decideDealDesk — the "brokerage" tier office-aware for the roster's office admins, in
 *      agreement with lib/auth/deal-work-ownership.ts loadDealWorkAccess on every fixture.
 *
 * DRIVES THE REAL MODULES over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159A0_ROOT (default: this
 * tree) so the same file run against the pre-wave tree shows which cases were red there. The world: 2 tenants × 2 offices ×
 * 2 teams; seats owner (a recorded tenant leadership grant), owner title WITHOUT a grant, office-1 broker, office-2 broker
 * admin, two team leads, three agents, compliance officer, isa, coordinator (tc), vendor, contact — and the other tenant's
 * owner, broker, team lead, agent and compliance officer. Every negative has a positive control beside it; every "0 found"
 * finder is shown recognising the defect it hunts. No clock, no random id, no sleep: every id is fixed.
 *
 * Stubbed (counted, never a product edit): server-only; lib/supabase/service (the in-memory client); lib/teams/team-scope
 * leadsAgentsTeam (its database function, answered from the fixture's teams.team_lead_id + agents.team_id — its own rule is
 * test:team-scope's). Nothing else is replaced. SIMULATED: no live database, no row security, no CHECK or FK.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a0-guard.ts
 * Red at base:  W159A0_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a0-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159A0_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__A0 = { mem: null as MemClient | null, refuse: null as string | null, teamScopeCalls: 0 }
/** The service client: the in-memory database, or the same client with ONE table refused (a refused read — CLAUDE.md §3). */
G.__A0.db = () => {
  const m = G.__A0.mem as MemClient
  const table = G.__A0.refuse as string | null
  if (!table) return m
  const refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
  const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(refusal) : k === "maybeSingle" || k === "single" ? async () => refusal : () => chain), apply: () => chain })
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => (tb === table ? chain : t.from(tb)) : t[k]) })
}
const S = "globalThis.__A0"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  // teams.team_lead_id → the led team; agents.team_id → the agent's team (the real one asks a database function).
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(svc, userId, agentId){ ${S}.teamScopeCalls++; const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }

// ── the world: 2 tenants × 2 offices × 2 teams (fixed uuid-shaped ids) ───────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LB2 = id("2", 4)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3), TB2 = id("3", 4)
const U_OWNA = id("a", 1), U_OWNA_NG = id("a", 2), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6)
const U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_AGA3 = id("a", 9), U_COA = id("a", 10), U_ISAA = id("a", 11), U_TCA = id("a", 12)
const U_VENA = id("a", 13), U_CONA = id("a", 14)
const U_OWNB = id("b", 1), U_BRKB1 = id("b", 2), U_LEADB1 = id("b", 3), U_AGB1 = id("b", 4), U_COB = id("b", 5)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA3 = id("c", 5), AGA_BRK1 = id("c", 6)
const AGB1 = id("c", 7), AGB_L1 = id("c", 8)
const DA1 = id("d", 1), DA2 = id("d", 2), DA_NONE = id("d", 3), DA_MIX = id("d", 4), DA_BRKOWN = id("d", 5), DA_FOREIGN = id("d", 6), DB1 = id("d", 7)
const C_A1 = id("e", 1), C_A2 = id("e", 2), C_A3 = id("e", 3), C_B1 = id("e", 4), E_A1 = id("f", 1), E_A2 = id("f", 2), E_B1 = id("f", 3)

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row => ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const deal = (did: string, b: string, agent_id: string | null, buyer: string | null = null, seller: string | null = null): Row =>
    ({ id: did, brokerage_id: b, agent_id, buyer_agent_id: buyer, seller_agent_id: seller, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", deleted_at: null })
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location" }, { id: BB, plan_tier: "multi_location" }],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, status: "active", managing_broker_user_id: null }, { id: LB2, brokerage_id: BB, status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: U_LEADB1, deleted_at: null }, { id: TB2, brokerage_id: BB, location_id: LB2, team_lead_id: null, deleted_at: null },
    ],
    users: [
      usr(U_OWNA, BA, "broker_owner"), usr(U_OWNA_NG, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_BRKA2, BA, "broker_admin", LA2),
      usr(U_LEADA1, BA, "team_lead"), usr(U_LEADA2, BA, "team_lead"), usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2),
      usr(U_AGA3, BA, "agent", LA1), usr(U_COA, BA, "compliance_officer"), usr(U_ISAA, BA, "isa"), usr(U_TCA, BA, "tc"), usr(U_VENA, BA, "vendor"), usr(U_CONA, BA, "contact"),
      usr(U_OWNB, BB, "broker_owner"), usr(U_BRKB1, BB, "broker", LB1), usr(U_LEADB1, BB, "team_lead"), usr(U_AGB1, BB, "agent", LB1, TB1), usr(U_COB, BB, "compliance_officer"),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2),
      ag(AGA3, U_AGA3, BA, null, LA1), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1), ag(AGB_L1, U_LEADB1, BB, TB1, LB1),
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [],
    transactions: [
      deal(DA1, BA, AGA1), deal(DA2, BA, AGA2), deal(DA_NONE, BA, null), deal(DA_MIX, BA, AGA2, AGA1),
      // the office-1 broker is ALSO the seller-side agent of an office-2 deal: outside their office, still their own deal.
      deal(DA_BRKOWN, BA, AGA2, null, AGA_BRK1),
      // an anomaly: a tenant-A deal whose agent row is tenant B's — judged as a deal with no agent, never as B's agent.
      deal(DA_FOREIGN, BA, AGB1),
      deal(DB1, BB, AGB1),
    ],
    // §2 apply: a table keyed by agents.id and one keyed by users.id.
    contacts: [{ id: C_A1, brokerage_id: BA, agent_id: AGA1 }, { id: C_A2, brokerage_id: BA, agent_id: AGA2 }, { id: C_A3, brokerage_id: BA, agent_id: AGA3 }, { id: C_B1, brokerage_id: BB, agent_id: AGB1 }],
    calendar_events: [{ id: E_A1, brokerage_id: BA, agent_user_id: U_AGA1 }, { id: E_A2, brokerage_id: BA, agent_user_id: U_AGA2 }, { id: E_B1, brokerage_id: BB, agent_user_id: U_AGB1 }],
  }, { uuidIds: true })
}
G.__A0.mem = world()
const T = (t: string): Row[] => ((G.__A0.mem as MemClient).tables[t] ?? []) as Row[]
const svc = () => G.__A0.db()
const withRefused = async <R,>(table: string, f: () => Promise<R>): Promise<R> => { G.__A0.refuse = table; try { return await f() } finally { G.__A0.refuse = null } }
const withOneOfficeA = async <R,>(f: () => Promise<R>): Promise<R> => { const o = T("locations").find((x) => x.id === LA2)!; o.status = "inactive"; try { return await f() } finally { o.status = "active" } }

type Seat = { label: string; userId: string; userType: string; brokerageId: string }
const seat = (label: string, userId: string, userType: string, brokerageId = BA): Seat => ({ label, userId, userType, brokerageId })
const SEATS_A: Seat[] = [
  seat("owner (tenant leadership grant)", U_OWNA, "broker_owner"), seat("owner title WITHOUT a grant", U_OWNA_NG, "broker_owner"),
  seat("office-1 broker", U_BRKA1, "broker"), seat("office-2 broker admin", U_BRKA2, "broker_admin"),
  seat("team-1 lead", U_LEADA1, "team_lead"), seat("team-2 lead", U_LEADA2, "team_lead"),
  seat("agent 1 (team 1, office 1)", U_AGA1, "agent"), seat("agent 2 (team 2, office 2)", U_AGA2, "agent"), seat("agent 3 (office 1, no team)", U_AGA3, "agent"),
  seat("compliance officer", U_COA, "compliance_officer"), seat("isa", U_ISAA, "isa"), seat("coordinator (tc)", U_TCA, "tc"),
  seat("vendor", U_VENA, "vendor"), seat("contact", U_CONA, "contact"),
]
const AGENTS_A = [AGA_L1, AGA_L2, AGA1, AGA2, AGA3, AGA_BRK1]
const USERS_A = [U_OWNA, U_OWNA_NG, U_BRKA1, U_BRKA2, U_LEADA1, U_LEADA2, U_AGA1, U_AGA2, U_AGA3, U_COA, U_ISAA, U_TCA, U_VENA, U_CONA]
const DEALS_A = [DA1, DA2, DA_NONE, DA_MIX, DA_BRKOWN, DA_FOREIGN]
const sameSet = (a: string[], b: string[]) => a.length === new Set(a).size && new Set(a).size === new Set(b).size && b.every((x) => a.includes(x))
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)

async function main() {
  console.log(`\nwave159-a0-guard — the shared reach primitives (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const OV = await load("lib/auth/agent-work-oversight.ts")
  const RG = await load("lib/transactions/role-guard.ts")
  const DW = await load("lib/auth/deal-work-ownership.ts")
  check("the three modules load", !OV.__err && !RG.__err && !DW.__err, { ov: OV.__err, rg: RG.__err, dw: DW.__err })
  const assertO = fn(OV, "assertOverseesAgentWork")
  const listScope = fn(OV, "resolveAgentWorkListScope"), inList = fn(OV, "agentWorkInListScope"), applyList = fn(OV, "applyAgentWorkListScope")
  const desk = fn(RG, "decideDealDesk"), dealWork = fn(DW, "loadDealWorkAccess")
  const over = async (s: Seat, owner: unknown, db: unknown = svc()): Promise<any> =>
    assertO ? quiet(() => assertO(db, { userId: s.userId, brokerageId: s.brokerageId, userType: s.userType }, owner, "record")) : { ok: null, absent: true }
  const byLabel = (l: string) => SEATS_A.find((s) => s.label === l)!
  const OWN = byLabel("owner (tenant leadership grant)"), OWN_NG = byLabel("owner title WITHOUT a grant"), BRK1 = byLabel("office-1 broker"), BRK2 = byLabel("office-2 broker admin")
  const LEAD1 = byLabel("team-1 lead"), AG1S = byLabel("agent 1 (team 1, office 1)"), AG2S = byLabel("agent 2 (team 2, office 2)"), CO = byLabel("compliance officer")
  const ISA = byLabel("isa"), TC = byLabel("coordinator (tc)"), VEN = byLabel("vendor"), CON = byLabel("contact")
  const OWNB = seat("tenant B owner (grant in B)", U_OWNB, "broker_owner", BB)

  // ═══ §1 — assertOverseesAgentWork({ agentId }) ═══════════════════════════════════════════════════════════════════════════
  section("§1 · P1 — the agents.id-owner form of assertOverseesAgentWork (agents.id ≠ users.id; crossed through agents.user_id)")
  {
    const r = {
      brk1_ag1: await over(BRK1, { agentId: AGA1 }), brk1_ag3: await over(BRK1, { agentId: AGA3 }), own_ag2: await over(OWN, { agentId: AGA2 }),
      co_ag2: await over(CO, { agentId: AGA2 }), lead1_ag1: await over(LEAD1, { agentId: AGA1 }), self: await over(AG1S, { agentId: AGA1 }), brk2_ag2: await over(BRK2, { agentId: AGA2 }),
    }
    check("P1 POSITIVE — the office-1 broker over an office-1 agent (on a team, and with no team), the owner (grant) and the compliance officer over an office-2 agent, the team-1 lead over a team-1 agent, the office-2 broker admin over an office-2 agent, and the agent over their OWN agents row (crossed through agents.user_id: 'own work')",
      r.brk1_ag1.ok === true && r.brk1_ag3.ok === true && r.own_ag2.ok === true && r.co_ag2.ok === true && r.lead1_ag1.ok === true && r.brk2_ag2.ok === true && r.self.ok === true && r.self.basis === "own work", r)
    const n = {
      brk1_ag2: await over(BRK1, { agentId: AGA2 }), lead1_ag2: await over(LEAD1, { agentId: AGA2 }), ag2_ag1: await over(AG2S, { agentId: AGA1 }),
      ven: await over(VEN, { agentId: AGA1 }), ng: await over(OWN_NG, { agentId: AGA1 }),
    }
    check("P1 NEGATIVE — the office-1 broker over an office-2 agent and the team-1 lead over a team-2 agent are refused in words that say why; another agent, a vendor and an owner TITLE without the recorded grant are refused",
      n.brk1_ag2.ok === false && /office outside your assignment/.test(String(n.brk1_ag2.error)) && n.lead1_ag2.ok === false && /another team/.test(String(n.lead1_ag2.error))
      && n.ag2_ag1.ok === false && n.ven.ok === false && n.ng.ok === false, n)
    const x = { bOwnerA: await over(OWNB, { agentId: AGA1 }), bOwnerB: await over(OWNB, { agentId: AGB1 }), userForm: await over(OWNB, U_AGA1) }
    check("P1 NEGATIVE (cross-tenant, the IDOR shape) — another tenant's OWNER naming this tenant's agents id is refused (the id does not resolve in THEIR session tenant); POSITIVE CONTROL: the same owner over their own tenant's agent is admitted",
      x.bOwnerA.ok === false && x.bOwnerA.ownerOutsideTenant === true && /not in your brokerage/.test(String(x.bOwnerA.error)) && x.bOwnerB.ok === true, x)
    const blind = {
      agents: await withRefused("agents", () => over(BRK1, { agentId: AGA1 })), locations: await withRefused("locations", () => over(BRK1, { agentId: AGA1 })),
      teams: await withRefused("teams", () => over(LEAD1, { agentId: AGA1 })), users: await withRefused("users", () => over(BRK1, { agentId: AGA1 })),
    }
    check("P1 NEGATIVE (fail closed) — the agents row, the offices, the teams or the agent's person row that cannot be READ refuse the seats the rule admits above (never 'no office', never tenant-wide), marked unreadable",
      Object.values(blind).every((b: any) => b.ok === false && b.unreadable === true && /held until it can/.test(String(b.error))), blind)
    const ab = { brk1: await over(BRK1, { agentId: null }), own: await over(OWN, { agentId: null }), co: await over(CO, { agentId: null }), lead: await over(LEAD1, { agentId: null }) }
    check("P1 — { agentId: null } is an owner with no office and no team: only a tenant-wide seat (the owner's grant, the compliance officer) oversees it; the office broker and the team lead do not",
      ab.own.ok === true && ab.co.ok === true && ab.brk1.ok === false && /not assigned to any office/.test(String(ab.brk1.error)) && ab.lead.ok === false, ab)
    // The users.id form is UNCHANGED for its callers: the same answers as before on the same seats (and the same words).
    const u = { brk1_u1: await over(BRK1, U_AGA1), brk1_u2: await over(BRK1, U_AGA2), lead1_u1: await over(LEAD1, U_AGA1), lead1_u2: await over(LEAD1, U_AGA2), self: await over(AG1S, U_AGA1), ag2: await over(AG2S, U_AGA1) }
    check("P1 CONTROL — the users.id form keeps its answers and its words (office broker / team lead admitted in reach, refused outside it; an agent's own work; 'Only the record's agent or a brokerage admin')",
      u.brk1_u1.ok === true && u.brk1_u2.ok === false && /office outside your assignment/.test(String(u.brk1_u2.error)) && u.lead1_u1.ok === true && u.lead1_u2.ok === false && u.self.ok === true
      && u.ag2.ok === false && /Only the record's agent or a brokerage admin/.test(String(u.ag2.error)), u)
    const one = await withOneOfficeA(async () => ({ brk1_ag2: await over(BRK1, { agentId: AGA2 }), lead1_ag2: await over(LEAD1, { agentId: AGA2 }) }))
    check("P1 CONTROL (single office) — with ONE active office the office-1 broker oversees the office-2 agent (nothing to narrow: no single-office tenant is locked out); the other team's lead is STILL refused",
      one.brk1_ag2.ok === true && one.lead1_ag2.ok === false, one)
  }

  // ═══ §2 — the list scope ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("§2 · P2 — resolveAgentWorkListScope: which records a list may include, the same rule as the single-record gate")
  if (!listScope || !inList || !applyList) {
    check("P2 — resolveAgentWorkListScope, agentWorkInListScope and applyAgentWorkListScope are exported by lib/auth/agent-work-oversight.ts", false, AT_BASE ? "ABSENT AT BASE (the primitive did not exist)" : Object.keys(OV))
  } else {
    const ls = async (s: Seat, db: unknown = svc()): Promise<any> => quiet(() => listScope(db, { userId: s.userId, brokerageId: s.brokerageId, userType: s.userType }))
    const sc: Record<string, any> = {}
    for (const s of SEATS_A) sc[s.label] = await ls(s)
    const k = (l: string) => sc[l]?.scope?.kind
    check("P2 — every seat of tenant A resolves (no read fails on a readable database)", SEATS_A.every((s) => sc[s.label]?.ok === true), Object.fromEntries(SEATS_A.map((s) => [s.label, sc[s.label]?.ok ?? sc[s.label]])))
    // POSITIVE: the seat classes.
    const own = sc[OWN.label].scope, brk = sc[BRK1.label].scope, lead = sc[LEAD1.label].scope, co = sc[CO.label].scope
    check("P2 POSITIVE — the owner with the recorded tenant leadership grant: TENANT-WIDE, every agent of the tenant with its OFFICE TAG (the books' office-tagged view), may write",
      own?.kind === "tenant" && own.canWrite === true && sameSet(own.agentIds, AGENTS_A) && own.agentOffice[AGA1] === LA1 && own.agentOffice[AGA2] === LA2 && sameSet(own.locationIds, [LA1, LA2]), own)
    check("P2 POSITIVE — the compliance officer: TENANT-WIDE and READ ONLY (canWrite false — m467: reads the books, never keeps them)", co?.kind === "tenant" && co.canWrite === false && sameSet(co.agentIds, AGENTS_A), co)
    check("P2 POSITIVE — the office-1 broker: OFFICE scope — office 1's agents (on a team, without one, and their own agents row) and those agents' users, plus themselves",
      brk?.kind === "offices" && sameSet(brk.agentIds, [AGA_L1, AGA1, AGA3, AGA_BRK1]) && [U_AGA1, U_LEADA1, U_AGA3, U_BRKA1].every((u) => brk.userIds.includes(u)) && sameSet(brk.locationIds, [LA1]), brk)
    check("P2 POSITIVE — the team-1 lead: LED TEAMS — team 1's agents only (not office 1's teamless agent, not team 2)", lead?.kind === "teams" && sameSet(lead.agentIds, [AGA_L1, AGA1]) && sameSet(lead.teamIds, [TA1]), lead)
    check("P2 POSITIVE — an agent and the coordinator: OWN work only (the agent's own agents row and users id; the coordinator's own users id)",
      k(AG1S.label) === "own" && sameSet(sc[AG1S.label].scope.agentIds, [AGA1]) && sameSet(sc[AG1S.label].scope.userIds, [U_AGA1]) && k(TC.label) === "own" && sameSet(sc[TC.label].scope.userIds, [U_TCA]) && sc[TC.label].scope.agentIds.length === 0,
      { agent: sc[AG1S.label].scope, tc: sc[TC.label].scope })
    check("P2 POSITIVE — the isa: the LEAD DESK (lib/auth/lead-visibility.ts — the brokerage's leads) and NO agent's records",
      k(ISA.label) === "lead_desk" && sc[ISA.label].scope.leads?.kind === "brokerage" && sc[ISA.label].scope.agentIds.length === 0 && sc[ISA.label].scope.canWrite === false, sc[ISA.label].scope)
    // NEGATIVE: narrower seats exclude what is not theirs (each beside its positive control above).
    check("P2 NEGATIVE — the office-1 broker's list excludes office 2's agents and their users (AGA2, the team-2 lead's row; U_AGA2)",
      !brk.agentIds.includes(AGA2) && !brk.agentIds.includes(AGA_L2) && !brk.userIds.includes(U_AGA2) && inList(brk, { brokerageId: BA, agentId: AGA2 }) === false && inList(brk, { brokerageId: BA, agentId: AGA1 }) === true, brk)
    check("P2 NEGATIVE — the team-1 lead's list excludes team 2 and office 1's teamless agent", !lead.agentIds.includes(AGA2) && !lead.agentIds.includes(AGA3) && inList(lead, { agentId: AGA3 }) === false && inList(lead, { agentId: AGA1 }) === true, lead)
    check("P2 NEGATIVE — an owner TITLE without the recorded grant is NOT tenant-wide in a multi-office tenant (own work only)", k(OWN_NG.label) === "own" && sc[OWN_NG.label].scope.agentIds.length === 0, sc[OWN_NG.label].scope)
    check("P2 NEGATIVE — the vendor and the contact: NOTHING (and the applicator turns that into no rows)",
      k(VEN.label) === "none" && k(CON.label) === "none" && sc[VEN.label].scope.agentIds.length === 0 && inList(sc[VEN.label].scope, { brokerageId: BA, agentId: AGA1 }) === false, { v: sc[VEN.label].scope, c: sc[CON.label].scope })
    // CROSS-TENANT.
    const xb = await ls({ ...OWNB, brokerageId: BA }), b = await ls(OWNB)
    check("P2 NEGATIVE (cross-tenant) — tenant B's owner asking for tenant A's list is REFUSED (not a seat of that tenant); POSITIVE CONTROL: their own tenant's list holds only tenant B's agents",
      xb.ok === false && /not in this brokerage/.test(String(xb.error)) && b.ok === true && b.scope.kind === "tenant" && sameSet(b.scope.agentIds, [AGB1, AGB_L1]) && inList(b.scope, { brokerageId: BA, agentId: AGA1 }) === false, { xb, b: b.scope })
    // FAIL CLOSED.
    const blind = { agents: await withRefused("agents", () => ls(BRK1)), offices: await withRefused("locations", () => ls(BRK1)), teams: await withRefused("teams", () => ls(LEAD1)), users: await withRefused("users", () => ls(CO)) }
    check("P2 NEGATIVE (fail closed) — a refused read of the roster, the offices, the teams or the viewer's own row is { ok: false } — never an empty list and never tenant-wide (POSITIVE CONTROL: the same seats resolve above)",
      Object.values(blind).every((x: any) => x.ok === false && typeof x.error === "string"), blind)
    // SINGLE-OFFICE: office scope equals tenant.
    const one = await withOneOfficeA(async () => ({ brk: await ls(BRK1), owner: await ls(OWN) }))
    check("P2 — SINGLE-OFFICE TENANT: with one active office the office-1 broker's scope IS the tenant — the same kind and exactly the same agents as the tenant owner's",
      one.brk.ok && one.owner.ok && one.brk.scope.kind === "tenant" && sameSet(one.brk.scope.agentIds, one.owner.scope.agentIds) && sameSet(one.brk.scope.agentIds, AGENTS_A), { brk: one.brk.scope?.agentIds, owner: one.owner.scope?.agentIds })
    // THE SAME RULE: for every seat whose list holds agent work, every agent (by agents.id) and every user (by users.id) is in the
    // list EXACTLY when assertOverseesAgentWork admits that owner — form by form.
    const disagreements = async (s: Seat, scope: any): Promise<string[]> => {
      const out: string[] = []
      for (const a of AGENTS_A) { const one = await over(s, { agentId: a }); if (!!one.ok !== inList(scope, { brokerageId: BA, agentId: a })) out.push(`${s.label} agent ${a.slice(0, 8)}…${a.slice(-2)}: gate ${one.ok}, list ${!one.ok}`) }
      for (const u of USERS_A) { const one = await over(s, u); if (!!one.ok !== inList(scope, { brokerageId: BA, userId: u })) out.push(`${s.label} user …${u.slice(-2)}: gate ${one.ok}, list ${!one.ok}`) }
      return out
    }
    const listing = SEATS_A.filter((s) => !["none", "lead_desk"].includes(k(s.label)))
    const all: string[] = []
    for (const s of listing) all.push(...(await disagreements(s, sc[s.label].scope)))
    check(`P2 — ONE RULE: for ${listing.length} seats × ${AGENTS_A.length} agents (agents.id form) and × ${USERS_A.length} users (users.id form), the list includes a record EXACTLY when assertOverseesAgentWork admits it`, all.length === 0, all.slice(0, 8))
    const tampered = { ...brk, agentIds: brk.agentIds.filter((x: string) => x !== AGA1) }
    check("P2 POSITIVE CONTROL — the agreement finder recognises a list that drops one agent the gate admits", (await disagreements(BRK1, tampered)).length === 1)
    // THE APPLICATOR — the query form of the same answer, on a table keyed by agents.id and one keyed by users.id.
    const run = async (table: string, scope: any, cols: Record<string, string>) => { const { data, error } = await applyList(svc().from(table).select("id"), scope, cols); return error ? `error ${error.message}` : ((data ?? []) as Row[]).map((r) => r.id).sort() }
    const ap = {
      brkContacts: await run("contacts", brk, { agent: "agent_id" }), ownContacts: await run("contacts", own, { agent: "agent_id" }), venContacts: await run("contacts", sc[VEN.label].scope, { agent: "agent_id" }),
      brkEvents: await run("calendar_events", brk, { user: "agent_user_id" }), bContacts: await run("contacts", b.scope, { agent: "agent_id" }), noCol: await run("contacts", brk, {}),
    }
    check("P2 — applyAgentWorkListScope: the office-1 broker's query returns office 1's records only (by agents.id and by users.id); the owner's returns the tenant's; tenant B's owner never sees tenant A's",
      sameSet(ap.brkContacts as string[], [C_A1, C_A3]) && sameSet(ap.ownContacts as string[], [C_A1, C_A2, C_A3]) && sameSet(ap.brkEvents as string[], [E_A1]) && sameSet(ap.bContacts as string[], [C_B1]), ap)
    check("P2 NEGATIVE — applyAgentWorkListScope: nothing for a seat with no list, and NO ROWS (never 'no filter') when a narrowed scope meets a table that names no owner column",
      Array.isArray(ap.venContacts) && ap.venContacts.length === 0 && Array.isArray(ap.noCol) && ap.noCol.length === 0, ap)
    const rows = T("contacts")
    const pred = rows.filter((r) => inList(brk, { brokerageId: r.brokerage_id, agentId: r.agent_id })).map((r) => r.id).sort()
    check("P2 — the predicate and the applicator give the SAME rows for the same scope", JSON.stringify(pred) === JSON.stringify(ap.brkContacts), { pred, applied: ap.brkContacts })
    check("P2 — a configuration row that names no owner is judged by its own team / office (the team lead's team: in; another team: out)",
      inList(lead, { brokerageId: BA, teamId: TA1 }) === true && inList(lead, { brokerageId: BA, teamId: TA2 }) === false && inList(brk, { brokerageId: BA, locationId: LA1 }) === true && inList(brk, { brokerageId: BA, locationId: LA2 }) === false)
  }

  // ═══ §3 — the office-aware deal desk ═════════════════════════════════════════════════════════════════════════════════════
  section("§3 · P3 — decideDealDesk: the 'brokerage' tier asks the office for the roster's office admins, and agrees with loadDealWorkAccess")
  if (!desk || !dealWork) check("P3 — decideDealDesk and loadDealWorkAccess load", false)
  else {
    const d = async (s: Seat, tx: string): Promise<any> => quiet(() => desk({ userId: s.userId, role: s.userType, brokerageId: s.brokerageId, transactionId: tx }))
    const red = await d(BRK1, DA2)
    check("P3 NEGATIVE (the finding; RED AT BASE) — the office-1 broker is REFUSED an office-2 deal (the deal's agent sits in office 2), in words that say why",
      red.allowed === false && red.code === "outside_office" && /office outside your assignment/.test(String(red.reason)), red)
    const pos = { brk1_da1: await d(BRK1, DA1), brk2_da2: await d(BRK2, DA2), own_da1: await d(OWN, DA1), own_da2: await d(OWN, DA2), co_da2: await d(CO, DA2), tc_da2: await d(TC, DA2) }
    check("P3 POSITIVE — the office-1 broker works an office-1 deal and the office-2 broker admin an office-2 deal; the owner (grant) works both; the compliance officer and the coordinator stay tenant-wide (as loadDealWorkAccess keeps them)",
      Object.values(pos).every((x: any) => x.allowed === true && x.tier === "brokerage"), pos)
    const deal = { ag1: await d(AG1S, DA1), lead1: await d(LEAD1, DA1), brkOwn: await d(BRK1, DA_BRKOWN), ag2_da1: await d(AG2S, DA1) }
    check("P3 — the deal tier is unchanged: the deal's agent (own_deal), the agent's team lead (led_team); an office broker OUTSIDE their office still works a deal they are an agent on (own_deal); another agent is refused",
      deal.ag1.allowed && deal.ag1.via === "own_deal" && deal.lead1.allowed && deal.lead1.via === "led_team" && deal.brkOwn.allowed === true && deal.brkOwn.via === "own_deal" && deal.ag2_da1.allowed === false && deal.ag2_da1.code === "not_your_deal", deal)
    const neg = { ng_da1: await d(OWN_NG, DA1), brk1_none: await d(BRK1, DA_NONE), own_none: await d(OWN, DA_NONE), brk1_mix: await d(BRK1, DA_MIX), bOwner: await d(OWNB, DA1), bOwnerForged: await d({ ...OWNB, brokerageId: BA }, DA1) }
    check("P3 NEGATIVE — an owner TITLE without the recorded grant is office-scoped (refused); the office broker is refused a deal with no agent (the owner works it — control); another tenant's owner never finds the deal, even naming this tenant",
      neg.ng_da1.allowed === false && neg.brk1_none.allowed === false && neg.brk1_none.code === "outside_office" && neg.own_none.allowed === true && neg.bOwner.allowed === false && neg.bOwner.code === "deal_not_found" && neg.bOwnerForged.allowed === false, neg)
    const blind = await withRefused("locations", () => d(BRK1, DA1))
    check("P3 NEGATIVE (fail closed) — offices that cannot be READ refuse the broker's office-1 deal (office_unreadable), the deal the broker works above (positive control)",
      blind.allowed === false && blind.code === "office_unreadable", blind)
    const one = await withOneOfficeA(async () => ({ brk1_da2: await d(BRK1, DA2), lead1_da2: await d(LEAD1, DA2) }))
    check("P3 CONTROL (single office) — with one active office the office-1 broker works the office-2 deal again (no single-office tenant is locked out); the other team's lead is still refused",
      one.brk1_da2.allowed === true && one.lead1_da2.allowed === false, one)
    const foreign = { own: await d(OWN, DA_FOREIGN), co: await d(CO, DA_FOREIGN), brk1: await d(BRK1, DA_FOREIGN) }
    check("P3 — a deal whose agent row is another tenant's (an anomaly) is judged as a deal with NO agent: the tenant-wide seats work it, the office broker does not (as loadDealWorkAccess places it)",
      foreign.own.allowed === true && foreign.co.allowed === true && foreign.brk1.allowed === false, foreign)
    // ONE RULE: the desk and loadDealWorkAccess, every seat × every deal, multi-office and single-office.
    const agree = async (): Promise<string[]> => {
      const out: string[] = []
      for (const s of SEATS_A) for (const tx of DEALS_A) {
        const a = await d(s, tx)
        const w: any = await quiet(() => dealWork(svc(), { userId: s.userId, brokerageId: s.brokerageId, userType: s.userType, transactionId: tx }))
        const works = w?.ok === true && w.access.role !== "none"
        if (w?.ok !== true) out.push(`${s.label} × deal …${tx.slice(-2)}: loadDealWorkAccess did not resolve (${JSON.stringify(w).slice(0, 80)})`)
        else if (!!a.allowed !== works) out.push(`${s.label} × deal …${tx.slice(-2)}: desk ${a.allowed ? "admits" : "refuses"} (${a.via ?? a.code}), loadDealWorkAccess ${works ? w.access.role : "none"}`)
      }
      return out
    }
    const multi = await agree(), single = await withOneOfficeA(agree)
    check(`P3 — ONE RULE (RED AT BASE): for ${SEATS_A.length} seats × ${DEALS_A.length} deals the desk admits EXACTLY the seats loadDealWorkAccess gives a role — in the two-office tenant`, multi.length === 0, multi.slice(0, 8))
    check(`P3 — …and again with one active office`, single.length === 0, single.slice(0, 8))
    check("P3 POSITIVE CONTROL — the agreement finder recognises a desk that admits a seat loadDealWorkAccess refuses (the base rule: every broker on every deal)",
      (await quiet(() => dealWork(svc(), { userId: U_BRKA1, brokerageId: BA, userType: "broker", transactionId: DA2 })) as any)?.access?.role === "none")
    check("P3 — the desk, the list scope and the single gate agree on the finding: office 1's broker has no reach over office 2's agent by any of the three",
      red.allowed === false && (await over(BRK1, { agentId: AGA2 })).ok === false && (!listScope || inList((await quiet(() => listScope(svc(), { userId: U_BRKA1, brokerageId: BA, userType: "broker" })) as any).scope, { agentId: AGA2 }) === false))
    check("P3 — the team-scope seam was asked (the deal tier ran through the survivor, not around it)", G.__A0.teamScopeCalls > 0, G.__A0.teamScopeCalls)
  }

  // ═══ §4 — nothing written; the source rules ══════════════════════════════════════════════════════════════════════════════
  section("§4 · no write, no restated roster, every read pinned to the session tenant (comment-stripped source)")
  check("the three primitives WROTE NOTHING across every call above", (G.__A0.mem as MemClient).writes.length === 0, (G.__A0.mem as MemClient).writes.slice(0, 3))
  { const probe = memSupabase({ t: [] }); await probe.from("t").insert({ id: "x" }); check("POSITIVE CONTROL — the in-memory client does record a write", probe.writes.length === 1) }
  const ov = stripComments(raw("lib/auth/agent-work-oversight.ts")), rg = stripComments(raw("lib/transactions/role-guard.ts"))
  const restated = (src: string) => /\[\s*["'](?:admin|broker|broker_owner|broker_admin|team_lead|compliance_officer|agent|isa|tc)["']\s*,\s*["'](?:admin|broker|broker_owner|broker_admin|team_lead|compliance_officer|agent|isa|tc)["']/.test(src)
  check("neither file restates a role list (every set is DERIVED from TENANT_ADMIN_USER_TYPES / LEAD_DESK_USER_TYPES by named subtraction)", !restated(ov) && !restated(rg))
  check("POSITIVE CONTROL — the finder recognises a restated list", restated(`const X = new Set(["admin", "broker", "broker_owner"])`))
  // Every `.from(` is judged — a chain continued on the next line (`await svc\n  .from(...)`) included — and the denominator is
  // DERIVED: the judged lines must be every `.from(` in the stripped source, so a read the finder cannot parse fails the check.
  const fromLines = (src: string) => src.split("\n").filter((l) => /\.from\(\s*["']\w+["']\s*\)/.test(l))
  const allFroms = (src: string) => (src.match(/\.from\(/g) ?? []).length
  const unpinned = (src: string) => fromLines(src).filter((l) => !/\.eq\(\s*["']brokerage_id["']/.test(l))
  check(`every service read in lib/auth/agent-work-oversight.ts is pinned to the SESSION tenant (${fromLines(ov).length} judged of ${allFroms(ov)} .from( calls)`,
    fromLines(ov).length > 0 && fromLines(ov).length === allFroms(ov) && unpinned(ov).length === 0, { unpinned: unpinned(ov), judged: fromLines(ov).length, all: allFroms(ov) })
  check("POSITIVE CONTROL — the pin finder recognises an unpinned read", unpinned(`const r = await svc.from("agents").select("id").eq("id", agentId).maybeSingle()`).length === 1)
  const deskBody = (() => { const i = rg.search(/export\s+async\s+function\s+decideDealDesk\b/); const j = rg.indexOf("\nexport ", i + 10); return i < 0 ? "" : rg.slice(i, j < 0 ? undefined : j) })()
  check("decideDealDesk still derives its tiers from stageTransitionTier(context.role) and now asks the ONE reach rule (assertOverseesAgentWork with the deal's agents id) — no office logic of its own",
    /\bstageTransitionTier\s*\(\s*context\.role\s*\)/.test(deskBody) && /assertOverseesAgentWork\(\s*supabase\s*,\s*viewer\s*,\s*\{\s*agentId:/.test(deskBody) && !/resolveRecordGateScope|resolveViewerHierarchy|recordInScope/.test(deskBody), deskBody.slice(0, 200))

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) { console.log(`WAVE159_A0_FAIL — ${fails.slice(0, 10).join(" | ")}`) } else console.log("WAVE159_A0_PASS")
  console.log(`BLIND SPOTS: in-memory database (no row security, CHECK or FK) — SIMULATED; lib/teams/team-scope leadsAgentsTeam is a fixture
  answered from teams.team_lead_id + agents.team_id; user_role_assignments grants are not consulted by assertOverseesAgentWork or the list
  scope (user_type only — a second seat granted by role is the deal desk's and loadDealWorkAccess's question, not these); the two id forms
  place an agent by different precedence when the agent's own office and their team's office are both set and differ (each list follows
  its own form); a deal is placed by its PRIMARY agent (agent_id, else the first side) on both deal rules; no live readback.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
