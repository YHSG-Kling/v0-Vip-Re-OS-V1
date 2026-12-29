#!/usr/bin/env tsx
/**
 * scripts/wave159-au-guard.ts — test:wave159-au · WAVE 159 · ROUND QZ (Dec 23) · LANE AU — AUTHORITY AND REACH, DRIVEN.
 *
 * Gates N25 (no AI seat may approve — the app half, and the owner packet m1596's text), QZ34 (search and export reach for every
 * seat, across offices and tenants) and Z01 (the Command Center's tenant-wide items are the tenant principal's at the DATA SOURCE;
 * a team lead's scope is their team, never their office). QZ03 (QA-19 / QA-20 / QA-21) is driven in test:wave159-qa, beside the
 * grant doors it shares.
 * Every gate has a positive and a negative through a REAL door over the in-memory database (scripts/in-memory-supabase.ts):
 *   · the approval doors — app/actions/command-center.ts approveAgentAction (requireApprover) and the client-message decision
 *     (requireSessionSeat), recordMachineGrantAction, setDecisionCoverageAction; lib/kernel/approval-authority.ts
 *     machineDeciderRefusal, listDecisionCardsForActor / authorizeDecisionActor (judgeCandidate), standingPolicySignerPermitted,
 *     machineGrantSignerPermitted, requirePublishApprover, requireMarketingApprover, loadAuthorityControls (backups);
 *   · search — app/actions/global-search.ts searchWorkspaceRecords (the session's seat, through requireCaller);
 *   · exports — app/actions/financials.ts exportCommissionsCSV / exportExpensesCSV;
 *   · the Command Center's reads — app/actions/quarterly-review.ts getQuarterlyReviewAction, app/actions/critical-setup.ts
 *     getMyCriticalSetupReadiness, lib/kernel/egress-scope.ts resolveEgressScopeForViewer.
 * Seams installed before any product module loads: server-only, next/*, lib/supabase/{server,service} (the server client carries
 * the session of the person each call is made for), the model (counted, never reached), every other server-action module (inert).
 * SIMULATED: no live database, no row security, no CHECKs. The m1596 packet itself was proved on the live database in one rolled-back
 * block, then applied live 2026-12-29 and probed again (docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1596"); this guard
 * holds its TEXT.
 *
 * Red at base:  W159AU_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-au-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-au-guard.ts
 * Result:       WAVE159_AU_PASS | WAVE159_AU_FAIL, then "N passed, M failed", then BLIND SPOTS.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stagedState, withFirstLine, NEAR_MISS_HEADS } from "./packet-register"

const ROOT = process.env.W159AU_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}${process.env.W159AU_VERBOSE && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 900)}` : ""}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__AU = { mem: null as MemClient | null, seat: null as string | null, model: 0, net: 0 }
const Q = G.__AU
Q.clientFor = (s: string | null) => {
  const c = Object.create(Q.mem)
  c.auth = { getUser: async () => ({ data: { user: s ? { id: s, email: "seat@example.test", user_metadata: {} } : null }, error: null }) }
  return c
}
G.fetch = async () => { Q.net++; throw new Error("network blocked by the guard") }
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const S = "globalThis.__AU"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.clientFor(${S}.seat) }; export async function createServerClient(){ return ${S}.clientFor(${S}.seat) }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.model++; return { text: "{}" } }; export async function generateObjectRouted(){ ${S}.model++; return { object: {} } }; export async function streamTextRouted(){ ${S}.model++; return { textStream: (async function*(){ yield "x" })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.model++; return { data: null } }; export async function generateAIText(){ ${S}.model++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.model++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.model++; return { success: true, object: {} } }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/navigation": "export function redirect(){ throw new Error('redirect (fixture)') }; export function notFound(){ throw new Error('notFound (fixture)') }",
}
const DOORS = new Set(["app/actions/command-center.ts", "app/actions/global-search.ts", "app/actions/financials.ts", "app/actions/quarterly-review.ts", "app/actions/critical-setup.ts"].map((f) => realUrl(f)))
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "fixture stub" })`).join("\n") || "export {}"
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && !DOORS.has(path) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
async function quiet<R>(f: () => Promise<R>): Promise<{ r: R | undefined; threw: string | null }> {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
async function as<R>(seat: string | null, f: () => Promise<R>) { Q.seat = seat; return quiet(f) }
const refused = (x: { r: any; threw: string | null }) => !!x.threw || x.r === null || x.r === false || x.r?.success === false || x.r?.ok === false
const errOf = (x: { r: any; threw: string | null }) => String(x.threw ?? x.r?.error ?? x.r?.reason ?? "")

// ── the world: tenant A (two offices; office 1 holds two teams), tenant B, and the platform's own tenant P ───────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), BP = id("1", 3)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LP1 = id("2", 4)
const TA1 = id("3", 1), TA2 = id("3", 2), TA3 = id("3", 3)
const U = {
  OWN: id("a", 1), BRK1: id("a", 2), LEAD1: id("a", 3), AG1: id("a", 4), AG2: id("a", 5), AG3: id("a", 6), CO1: id("a", 7), TWO: id("a", 8),
  LEAD2: id("a", 9), LEAD3: id("a", 10), ISA: id("a", 11),
  MACH: id("d", 1), MBRK: id("d", 2), MSYS: id("d", 3), NAMED: id("d", 4),
  OWNB: id("b", 1), AGB: id("b", 2), PLAT: id("b", 3), BRKB: id("b", 4),
}
const A = { AG1: id("c", 1), AG2: id("c", 2), AG3: id("c", 3), LEAD1: id("c", 4), BRK1: id("c", 5), TWO: id("c", 6), AGB: id("c", 7), LEAD2: id("c", 8), LEAD3: id("c", 9) }
const C = { T1: id("e", 1), T3: id("e", 2), T2: id("e", 3), B: id("e", 4) }
const L = { T1: id("f", 1), T3: id("f", 2), T2: id("f", 3), B: id("f", 4) }
const X = { T1: id("5", 1), T3: id("5", 2), T2: id("5", 3), B: id("5", 4) }
const NOW = Date.now()
const iso = (ms: number) => new Date(NOW + ms).toISOString()

function fresh(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null, platform_role: string | null = null, first = "Pat"): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role, location_id, team_id, first_name: first, last_name: uid.slice(-2), email: `u${uid.slice(-2)}@example.test`, status: "active", deleted_at: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  let n = 0
  const mem = (b: string, user_id: string, scope_kind: string, location_id: string | null, team_id: string | null, access_level = "leadership", role: string | null = null): Row =>
    ({ id: id("9", ++n), brokerage_id: b, user_id, scope_kind, location_id, team_id, role, access_level, revoked_at: null, permissions: {} })
  const contact = (cid: string, b: string, agent_id: string, location_id: string, team_id: string | null, first: string): Row =>
    ({ id: cid, contact_id: cid, brokerage_id: b, agent_id, location_id, team_id, first_name: first, last_name: "Zedmore", email: `${first.toLowerCase()}@example.test`, phone: "+12125550123", city: "Harbor", contact_type: "buyer", deleted_at: null, tc_user_id: null })
  const listing = (lid: string, b: string, agent_id: string, location_id: string, team_id: string | null, street: string): Row =>
    ({ id: lid, brokerage_id: b, agent_id, location_id, team_id, address: `${street} Zedmore Lane`, city: "Harbor", state: "NY", zip: "10001", status: "active", mls_number: null, deleted_at: null })
  const tx = (tid: string, b: string, agent_id: string, name: string): Row =>
    ({ id: tid, brokerage_id: b, agent_id, seller_agent_id: null, buyer_agent_id: null, deal_name: `Zedmore ${name}`, client_name: name, property_address: `${name} Zedmore Lane`, property_city: "Harbor", stage: "active", status: "active", deleted_at: null, coordinator_id: null })
  const comm = (cid: string, b: string, agent_id: string): Row =>
    ({ id: cid, brokerage_id: b, agent_id, close_date: `${new Date().getFullYear()}-02-01`, gross_commission: 9000, agent_split_percent: 70, agent_commission: 6300, brokerage_commission: 2700, side: "listing", status: "paid", transaction_id: null })
  const m = memSupabase({
    brokerages: [
      // PIN MOVED (round B, lane MN2 — review A, P2-2): a naming counts only from the seat's OWN brokerage. Tenant A names NAMED (its
      // own broker seat — the named machine); tenant B names BRK1, tenant A's human broker — the regression control: another
      // tenant's naming must never make A's person a machine (BRK1 is admitted at every door below). MACH stays a machine by its own row.
      { id: BA, plan_tier: "multi_location", name: "Alder Realty", ai_isa_system_user_id: U.NAMED, billing_metadata: null },
      { id: BB, plan_tier: "brokerage", name: "Birch Homes", ai_isa_system_user_id: U.BRK1, billing_metadata: null },
      { id: BP, plan_tier: "brokerage", name: "Platform workspace", ai_isa_system_user_id: null, billing_metadata: null },
    ],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", name: "North office", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", name: "South office", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, status: "active", name: "Birch office", managing_broker_user_id: null }, { id: LP1, brokerage_id: BP, status: "active", name: "Platform office", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEAD1, name: "Harbor Team", deleted_at: null },
      { id: TA3, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEAD3, name: "Pier Team", deleted_at: null },
      { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U.LEAD2, name: "Dune Team", deleted_at: null },
    ],
    users: [
      usr(U.OWN, BA, "broker_owner", null, null, null, "Olive"), usr(U.BRK1, BA, "broker", LA1, null, null, "Brett"),
      usr(U.LEAD1, BA, "team_lead", LA1, TA1, null, "Lena"), usr(U.LEAD2, BA, "team_lead", LA2, TA2, null, "Liam"), usr(U.LEAD3, BA, "team_lead", LA1, TA3, null, "Lou"),
      usr(U.AG1, BA, "agent", LA1, TA1, null, "Ava"), usr(U.AG2, BA, "agent", LA2, TA2, null, "Abe"), usr(U.AG3, BA, "agent", LA1, TA3, null, "Ari"),
      usr(U.CO1, BA, "compliance_officer", LA1, null, null, "Cora"), usr(U.TWO, BA, "broker", null, null, null, "Tara"), usr(U.ISA, BA, "isa", null, null, null, "Ivy"),
      // THE MACHINES. MACH is the live shape (user_type 'system', platform_role 'ai_isa_system', named by tenant A). MBRK carries a
      // non-human platform_role but a PERSON's approver seat; MSYS the service seat type with no platform_role; NAMED a person's
      // approver seat and no platform role, but its OWN tenant (A) names it as its AI ISA — a machine moved into a broker's seat.
      usr(U.MACH, BA, "system", null, null, "ai_isa_system", "Assistant"), usr(U.MBRK, BA, "broker", null, null, "ai_isa_system", "Assistant"),
      usr(U.MSYS, BA, "system", null, null, null, "Service"), usr(U.NAMED, BA, "broker", null, null, null, "Moved"),
      usr(U.OWNB, BB, "broker_owner", null, null, null, "Bo"), usr(U.AGB, BB, "agent", LB1, null, null, "Bea"), usr(U.BRKB, BB, "broker", LB1, null, null, "Bram"),
      usr(U.PLAT, BP, "admin", null, null, "superadmin", "Petra"),
    ],
    organization_members: [
      mem(BA, U.OWN, "tenant", null, null), mem(BA, U.BRK1, "location", LA1, null), mem(BA, U.LEAD1, "team", LA1, TA1), mem(BA, U.LEAD2, "team", LA2, TA2), mem(BA, U.LEAD3, "team", LA1, TA3),
      mem(BA, U.AG1, "team", LA1, TA1, "member", "agent"), mem(BA, U.AG2, "team", LA2, TA2, "member", "agent"), mem(BA, U.AG3, "team", LA1, TA3, "member", "agent"),
      mem(BA, U.CO1, "location", LA1, null, "member", "compliance_officer"),
      // A SEAT WITH TWO RESPONSIBILITIES: the South office's broker who also leads the North office's Harbor Team.
      mem(BA, U.TWO, "location", LA2, null), mem(BA, U.TWO, "team", LA1, TA1),
      mem(BA, U.MBRK, "tenant", null, null), mem(BA, U.NAMED, "tenant", null, null), mem(BA, U.MACH, "tenant", null, null, "member", "isa"),
      mem(BB, U.OWNB, "tenant", null, null), mem(BB, U.BRKB, "location", LB1, null), mem(BP, U.PLAT, "tenant", null, null),
    ],
    agents: [
      ag(A.AG1, U.AG1, BA, TA1, LA1), ag(A.AG2, U.AG2, BA, TA2, LA2), ag(A.AG3, U.AG3, BA, TA3, LA1), ag(A.LEAD1, U.LEAD1, BA, TA1, LA1), ag(A.LEAD2, U.LEAD2, BA, TA2, LA2), ag(A.LEAD3, U.LEAD3, BA, TA3, LA1),
      ag(A.BRK1, U.BRK1, BA, null, LA1), ag(A.TWO, U.TWO, BA, null, LA2), ag(A.AGB, U.AGB, BB, null, LB1),
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], leads: [], platform_impersonation_sessions: [],
    contacts: [contact(C.T1, BA, A.AG1, LA1, TA1, "Nora"), contact(C.T3, BA, A.AG3, LA1, TA3, "Omar"), contact(C.T2, BA, A.AG2, LA2, TA2, "Paula"), contact(C.B, BB, A.AGB, LB1, null, "Wes")],
    listings: [listing(L.T1, BA, A.AG1, LA1, TA1, "1"), listing(L.T3, BA, A.AG3, LA1, TA3, "3"), listing(L.T2, BA, A.AG2, LA2, TA2, "2"), listing(L.B, BB, A.AGB, LB1, null, "9")],
    transactions: [tx(X.T1, BA, A.AG1, "Nora"), tx(X.T3, BA, A.AG3, "Omar"), tx(X.T2, BA, A.AG2, "Paula"), tx(X.B, BB, A.AGB, "Wes")],
    agent_commissions: [comm(id("4", 1), BA, A.AG1), comm(id("4", 2), BA, A.AG2), comm(id("4", 3), BB, A.AGB)],
    agent_client_messages: [], agent_action_ledger: [], marketing_agent_actions: [], brokerage_settings: [], notifications: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, missingColumns: { contacts: ["isa_user_id"] } }) as any
  m.rpc = async () => ({ data: null, error: { message: "rpc not available (fixture)", code: "PGRST202" } })
  Q.mem = m; Q.model = 0
  return m as MemClient
}

async function main() {
  console.log(`\nwave159-au-guard — authority and reach: no AI seat approves; search, exports and the Command Center reads per seat (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const AUTH = await load("lib/kernel/approval-authority.ts")
  const ROSTER = await load("lib/platform/platform-staff-roster.ts")
  const DOOR = await load("app/actions/command-center.ts")
  const SEARCH = await load("app/actions/global-search.ts")
  const FIN = await load("app/actions/financials.ts")
  const QBR = await load("app/actions/quarterly-review.ts")
  const SETUP = await load("app/actions/critical-setup.ts")
  const EGRESS = await load("lib/kernel/egress-scope.ts")
  check("the approval module, the roster, the decision door, the search door, the export door, the quarterly review, the setup checklist and the egress scope load",
    !AUTH.__err && !ROSTER.__err && !DOOR.__err && !SEARCH.__err && !FIN.__err && !QBR.__err && !SETUP.__err && !EGRESS.__err,
    { AUTH: AUTH.__err, ROSTER: ROSTER.__err, DOOR: DOOR.__err, SEARCH: SEARCH.__err, FIN: FIN.__err, QBR: QBR.__err, SETUP: SETUP.__err, EGRESS: EGRESS.__err })

  // ═══ N25 — NO AI SEAT MAY APPROVE (app half) ════════════════════════════════════════════════════════════════════════════════
  section("N25 · no AI seat may approve, sign, decide or stand in — at every approval door")
  const machineSeat = fn(ROSTER, "isMachineActorSeat"), refusal = fn(AUTH, "machineDeciderRefusal")
  {
    const shapes: Array<[string, string | null, string | null, boolean]> = [
      ["the live AI ISA (system / ai_isa_system)", "system", "ai_isa_system", true], ["a non-human platform_role on a broker seat", "broker", "ai_isa_system", true],
      ["the service seat type with no platform role", "system", null, true], ["a human platform superadmin", "admin", "superadmin", false],
      ["a broker", "broker", null, false], ["a human inside sales associate", "isa", null, false],
    ]
    const wrong = machineSeat ? shapes.filter(([, t, p, want]) => machineSeat(t, p) !== want).map(([l]) => l) : ["absent"]
    check("N25 POSITIVE/NEGATIVE the one machine predicate: either identity column makes a seat a machine (the live AI ISA, a non-human role on a broker seat, the service seat type), and a human superadmin, a broker and a human ISA are people",
      !!machineSeat && wrong.length === 0, machineSeat ? wrong : absent("isMachineActorSeat"))
    fresh()
    const verdicts: Record<string, string | null> = {}
    if (refusal) for (const [k, u] of Object.entries({ MACH: U.MACH, MBRK: U.MBRK, MSYS: U.MSYS, NAMED: U.NAMED, OWN: U.OWN, BRK1: U.BRK1, ISA: U.ISA, PLAT: U.PLAT })) verdicts[k] = (await quiet(() => refusal(Q.mem, u))).r as string | null
    check("N25 NEGATIVE the door check refuses all four machines — the live AI ISA, a non-human role on a broker seat, the service seat type, and a broker seat ITS OWN tenant names as its AI ISA",
      !!refusal && ["MACH", "MBRK", "MSYS", "NAMED"].every((k) => typeof verdicts[k] === "string" && /AI seat/.test(String(verdicts[k]))), refusal ? verdicts : absent("machineDeciderRefusal"))
    check("N25 POSITIVE the door check admits people: the owner, an office broker (whom ANOTHER tenant names as its AI ISA — lane MN2: that naming does not count here), a human ISA and a human platform superadmin",
      !!refusal && ["OWN", "BRK1", "ISA", "PLAT"].every((k) => verdicts[k] === null), refusal ? verdicts : absent("machineDeciderRefusal"))
    const denied = { data: null, error: { message: "permission denied", code: "42501" } }
    const failing = { from: (t: string) => (t === "users" || t === "brokerages" ? { select: () => ({ eq: () => ({ maybeSingle: async () => denied, limit: async () => denied }) }) } : Q.mem.from(t)) }
    const unreadable = refusal ? (await quiet(() => refusal(failing, U.OWN))).r : null
    check("N25 NEGATIVE fail closed: a seat read the database refuses is refused too — nobody checked is never \"a person\"",
      typeof unreadable === "string" && /could not be read/.test(unreadable), unreadable ?? absent("machineDeciderRefusal"))

    // The decision door (requireApprover → approveAgentAction for a marketing action). A person reaches the action lookup; a machine
    // never gets past the seat.
    fresh()
    Q.mem.tables.marketing_agent_actions = [{ id: id("6", 1), brokerage_id: BA, status: "proposed", action_type: "publish_social_post", action_input: {}, managed_agent_session_id: null, proposed_at: iso(-3_600_000), created_at: iso(-3_600_000) }]
    const approveMk = (seat: string) => as(seat, () => DOOR.approveAgentAction({ queue: "marketing", actionId: id("6", 1) }))
    const doorRows: string[] = []
    let machinesRefused = true
    for (const [label, seat] of [["MBRK", U.MBRK], ["NAMED", U.NAMED], ["MACH", U.MACH], ["MSYS", U.MSYS]] as const) {
      const x = await approveMk(seat)
      doorRows.push(`${label}: ${refused(x) ? errOf(x).slice(0, 80) : "ADMITTED"}`)
      if (!refused(x) || !/AI seat|Not authorized/.test(errOf(x))) machinesRefused = false
    }
    const mbrk = await approveMk(U.MBRK)
    check("N25 NEGATIVE (RED AT BASE) the agent-action door (requireApprover): a broker seat carrying the AI ISA's platform role, and a broker seat a tenant names as its AI ISA, are refused as AI seats — with the system seats; the action stays proposed",
      fn(DOOR, "approveAgentAction") !== null && machinesRefused && /AI seat/.test(errOf(mbrk)) && Q.mem.tables.marketing_agent_actions[0].status === "proposed", doorRows)
    const human = await approveMk(U.BRK1)
    check("N25 POSITIVE the same door admits a human broker past the seat (whatever the action's own checks then answer, it is not the machine refusal)",
      !/AI seat|Not authorized to approve/.test(errOf(human)), { human: human.r ?? human.threw })

    // The client-message decision and the grant / coverage doors (requireSessionSeat), and the authority module's own doors.
    fresh()
    Q.mem.tables.agent_client_messages = [{ id: id("6", 2), brokerage_id: BA, status: "proposed", channel: "email", recipient_contact_id: C.T1, recipient_lead_id: null, entity_type: "contact", entity_id: C.T1, audience: "buyer", agent_kind: "deal_coordinator", subject: "Update", body: "The inspection response is due Friday.", rationale: "deadline", proposed_at: iso(-3_600_000), created_at: iso(-3_600_000), approved_by: null, managed_agent_session_id: null }]
    const decideMbrk = await as(U.MBRK, () => DOOR.approveAgentAction({ queue: "client_message", actionId: id("6", 2) }))
    const grantNamed = fn(DOOR, "recordMachineGrantAction") ? await as(U.NAMED, () => DOOR.recordMachineGrantAction({ purposes: ["ai_isa"], channels: ["email"], audiences: ["buyer"], maxPerDay: 5, effectiveFrom: iso(-60_000), expiresAt: iso(86_400_000) })) : { r: null, threw: "absent" }
    const coverMbrk = fn(DOOR, "setDecisionCoverageAction") ? await as(U.MBRK, () => DOOR.setDecisionCoverageAction({ awayFrom: iso(-60_000), awayUntil: iso(86_400_000), backupUserIds: [] })) : { r: null, threw: "absent" }
    check("N25 NEGATIVE (RED AT BASE) the session-seat doors refuse a machine in a person's seat: the client-message decision (no send, still proposed), a standing grant (nothing written) and its own availability",
      refused(decideMbrk) && /AI seat/.test(errOf(decideMbrk)) && Q.mem.tables.agent_client_messages[0].status === "proposed" && refused(grantNamed) && /AI seat/.test(errOf(grantNamed)) && (Q.mem.tables.brokerage_settings ?? []).length === 0 && refused(coverMbrk) && /AI seat/.test(errOf(coverMbrk)),
      { decide: errOf(decideMbrk), grant: errOf(grantNamed), cover: errOf(coverMbrk) })
    const cardsFor = fn(AUTH, "listDecisionCardsForActor"), authorize = fn(AUTH, "authorizeDecisionActor")
    const mbrkCards = cardsFor ? (await quiet(() => cardsFor(Q.mem, { userId: U.MBRK, brokerageId: BA }))).r as any : null
    const ownCards = cardsFor ? (await quiet(() => cardsFor(Q.mem, { userId: U.OWN, brokerageId: BA }))).r as any : null
    const mbrkMay = authorize ? (await quiet(() => authorize(Q.mem, { brokerageId: BA, userId: U.MBRK, domain: "routine_message", resource: { kind: "client_message", id: id("6", 2) } }))).r as any : null
    check("N25 NEGATIVE (RED AT BASE) the one delegated-authority rule (judgeCandidate) shows a machine in a tenant-leadership seat no card and refuses it at execution — the owner (control) holds the card",
      !!cardsFor && !!authorize && !(mbrkCards?.actionIds ?? []).includes(id("6", 2)) && mbrkMay?.ok === false && /AI seat/.test(String(mbrkMay?.reason ?? "")) && (ownCards?.actionIds ?? []).includes(id("6", 2)),
      { mbrkCards: mbrkCards?.actionIds ?? mbrkCards, mbrkMay, ownCards: ownCards?.actionIds ?? ownCards })
    const signer = fn(AUTH, "standingPolicySignerPermitted"), grantSigner = fn(AUTH, "machineGrantSignerPermitted")
    const sNamed = signer ? (await quiet(() => signer(Q.mem, BA, U.NAMED))).r as any : null
    const sMbrk = grantSigner ? (await quiet(() => grantSigner(Q.mem, BA, U.MBRK))).r as any : null
    const sOwn = signer ? (await quiet(() => signer(Q.mem, BA, U.OWN))).r as any : null
    check("N25 NEGATIVE (RED AT BASE) a machine never signs a standing policy or a standing grant (so a grant one signed stops covering at the next send); the owner (control) may sign",
      sNamed?.ok === false && /AI seat/.test(String(sNamed?.reason)) && sMbrk?.ok === false && /AI seat/.test(String(sMbrk?.reason)) && sOwn?.ok === true, { sNamed, sMbrk, sOwn })
    const publish = fn(AUTH, "requirePublishApprover"), marketing = fn(AUTH, "requireMarketingApprover")
    const pub = publish ? (await quiet(() => publish({ brokerageId: BA, assetKind: "listing_video", assetTable: "video_projects", assetId: id("6", 3), approverUserId: U.MBRK, client: Q.mem }))).r as any : null
    const mkt = marketing ? (await quiet(() => marketing({ brokerageId: BA, approverUserId: U.NAMED, approverUserType: "broker", table: "marketing_agent_actions", id: id("6", 1), authority: "content_brand", client: Q.mem }))).r as any : null
    const pubOwn = publish ? (await quiet(() => publish({ brokerageId: BA, assetKind: "listing_video", assetTable: "video_projects", assetId: id("6", 3), approverUserId: U.OWN, client: Q.mem }))).r as any : null
    const mktOwn = marketing ? (await quiet(() => marketing({ brokerageId: BA, approverUserId: U.OWN, approverUserType: "broker_owner", table: "marketing_agent_actions", id: id("6", 1), authority: "content_brand", client: Q.mem }))).r as any : null
    check("N25 NEGATIVE (RED AT BASE) the publish and marketing approval doors refuse a machine before they read the asset (control: the owner gets past the seat to the asset's own checks)",
      pub?.ok === false && /AI seat/.test(String(pub?.reason)) && mkt?.ok === false && /AI seat/.test(String(mkt?.reason)) && !!pubOwn && !/AI seat/.test(String(pubOwn?.reason ?? "")) && !!mktOwn && !/AI seat/.test(String(mktOwn?.reason ?? "")),
      { pub, mkt, pubOwn: pubOwn?.reason ?? pubOwn?.ok, mktOwn: mktOwn?.reason ?? mktOwn?.ok })
    const controls = fn(AUTH, "loadAuthorityControls")
    const ctl = controls ? (await quiet(() => controls(Q.mem, { userId: U.AG1, brokerageId: BA }))).r as any : null
    const backups = ((ctl?.backupChoices ?? []) as Array<{ userId: string }>).map((b) => b.userId)
    check("N25 NEGATIVE a machine is never offered as anyone's backup (control: the owner is offered)",
      ctl?.ok === true && ![U.MACH, U.MBRK, U.MSYS, U.NAMED].some((u) => backups.includes(u)) && backups.includes(U.OWN), { ok: ctl?.ok, reason: ctl?.reason, backups: backups.length })
    const imp = code("app/actions/superadmin/impersonation.ts"), roster = code("lib/platform/platform-staff-roster.ts")
    check("N25 POSITIVE the support-grant doors (decideSupportGrantAction, declareBreakGlassAction) gate on requirePlatformCapability, whose identity resolver answers no platform role for 'ai_isa_system' — the app half there was already machine-refusing",
      /export async function decideSupportGrantAction[\s\S]*?requirePlatformCapability\(/.test(imp) && /export async function declareBreakGlassAction[\s\S]*?requirePlatformCapability\(/.test(imp) && /if \(isNonHumanPlatformRole\(platformRole\)\) return null/.test(roster))
  }

  // ═══ N25 — the database half: the owner packet m1596's TEXT ═══════════════════════════════════════════════════════════════════
  section("N25 · the owner packet m1596 (applied live 2026-12-29) — its body refuses every machine shape, its ROLLBACK is m1401's body byte for byte")
  {
    const pkt = raw("supabase/migrations/m1596-no-ai-seat-may-approve-a-support-grant.sql")
    const old = raw("supabase/migrations/m1401-a-platform-write-to-a-tenants-seller-decisions-needs-an-independently-approved-grant.sql")
    const body = (s: string, from = 0) => { const i = s.indexOf("\nCREATE OR REPLACE FUNCTION public.support_grant_row_is_honest()", from); return i < 0 ? "" : s.slice(i + 1, s.indexOf("\n$$;", i) + 4) }
    const lines = pkt.split("\n")
    const a = lines.findIndex((l) => l.startsWith("--   CREATE OR REPLACE FUNCTION public.support_grant_row_is_honest()"))
    const b = a < 0 ? -1 : lines.findIndex((l, k) => k > a && l === "--   $$;")
    const rollback = a < 0 || b < 0 ? "" : lines.slice(a, b + 1).map((l) => (l.startsWith("--   ") ? l.slice(5) : l)).join("\n")
    const live = body(pkt)
    // RULE MOVED BY THE OWNER (2026-12-29, "Apply m1596"): this check was pinned to the NOT APPLIED header — a waypoint pin that
    // went red BECAUSE the work finished (CLAUDE.md §2). It now asks the packet register's two-state rule (stagedState): the head is
    // either the unapplied header or the integrator's stamp, and a stamp must name its ledger row. Step 0's BEFORE pin is unchanged.
    // Control: a near-miss head is still refused, and the unapplied header still reads as unapplied.
    const head = pkt.split("\n", 1)[0], state = stagedState(pkt)
    check("N25 POSITIVE the packet's first line is an admitted head (NOT APPLIED, or the integrator's stamp naming its ledger row) and its Step 0 pins the BEFORE function (md5 853f76c0…) and both m1401 triggers",
      state !== null && (state === "unapplied" || /ledger \d{14} m1596_no_ai_seat_may_approve_a_support_grant/.test(head)) && /853f76c0c48ee235ea968784927c2aee/.test(pkt) && /bdcc6b158d03c3bf80aac8a2989135f8/.test(pkt) && /63e1101a85ea76c89a2d9c6430cfcdd7/.test(pkt), pkt ? { state } : absent("m1596"))
    check("N25 NEGATIVE POSITIVE CONTROL: the head rule still refuses every near-miss head and still reads the unapplied header as unapplied",
      !!pkt && NEAR_MISS_HEADS.every((h) => stagedState(withFirstLine(pkt, h)) === null) && stagedState(withFirstLine(pkt, "-- OWNER SQL PACKET — NOT APPLIED — Wave 159")) === "unapplied")
    check("N25 POSITIVE the packet's body refuses an author by EITHER identity column or by any tenant naming it, and names the human staff roles instead of `platform_role IS NOT NULL`",
      /u\.platform_role = 'ai_isa_system' OR u\.user_type = 'system'/.test(live) && /b\.ai_isa_system_user_id = NEW\.actor_user_id/.test(live) && /u\.platform_role IN \('superadmin', 'admin', 'marketing', 'support'\)/.test(live) && !/platform_role IS NOT NULL/.test(live))
    check("N25 NEGATIVE POSITIVE CONTROL: the m1401 body the packet replaces still carries the defect the finder looks for (`platform_role IS NOT NULL`, no machine branch)",
      /u\.platform_role IS NOT NULL/.test(body(old)) && !/ai_isa_system/.test(body(old)))
    check("N25 POSITIVE the packet's ROLLBACK text is m1401's function body byte for byte (the live probe restored md5 853f76c0… from it)",
      rollback.length > 0 && rollback === body(old), { rollbackLines: b - a + 1 })
    const roles = (ROSTER as any)?.PLATFORM_STAFF_ROLES as readonly string[] | undefined
    check("N25 POSITIVE the packet's human staff roles are exactly lib/platform/platform-staff-roster.ts PLATFORM_STAFF_ROLES (one vocabulary)",
      !!roles && roles.every((r) => live.includes(`'${r}'`)) && (live.match(/u\.platform_role IN \(([^)]*)\)/)?.[1].split(",").length ?? 0) === roles.length)
  }

  // ═══ QZ34 — SEARCH REACH, every seat, across offices and tenants ═══════════════════════════════════════════════════════════════
  section("QZ34 · search reach — the real search door, per seat, across offices, teams and tenants")
  const search = fn(SEARCH, "searchWorkspaceRecords")
  const found = async (seat: string) => {
    fresh()
    const x = await as(seat, () => search("zedmore"))
    const r = x.r as any
    return { ok: r?.ok === true, err: errOf(x), contacts: ((r?.contacts ?? []) as Array<{ id: string }>).map((h) => h.id), listings: ((r?.listings ?? []) as Array<{ id: string }>).map((h) => h.id), transactions: ((r?.transactions ?? []) as Array<{ id: string }>).map((h) => h.id), reach: r?.reach }
  }
  const same = (got: string[], want: string[]) => got.length === want.length && want.every((w) => got.includes(w))
  if (search) {
    const own = await found(U.OWN), brk = await found(U.BRK1), lead = await found(U.LEAD1), agent = await found(U.AG1), co = await found(U.CO1), two = await found(U.TWO), plat = await found(U.PLAT), ownB = await found(U.OWNB)
    check("QZ34 POSITIVE the owner (tenant leadership) finds every office's contacts, listings and deals of their tenant", own.ok && same(own.contacts, [C.T1, C.T3, C.T2]) && same(own.listings, [L.T1, L.T3, L.T2]) && same(own.transactions, [X.T1, X.T3, X.T2]), own)
    check("QZ34 NEGATIVE the owner never finds another tenant's records, and the other tenant's owner never finds theirs", !own.contacts.includes(C.B) && !own.listings.includes(L.B) && ownB.ok && same(ownB.contacts, [C.B]) && !ownB.transactions.includes(X.T1), { own: own.contacts, ownB: ownB.contacts })
    check("QZ34 POSITIVE the office broker finds both teams of their office (North: Harbor and Pier)", brk.ok && same(brk.contacts, [C.T1, C.T3]) && same(brk.listings, [L.T1, L.T3]) && same(brk.transactions, [X.T1, X.T3]), brk)
    check("QZ34 NEGATIVE the office broker finds nothing of the other office", !brk.contacts.includes(C.T2) && !brk.listings.includes(L.T2) && !brk.transactions.includes(X.T2), brk)
    check("QZ34 POSITIVE the team lead finds their own team's contacts and deals", lead.ok && lead.contacts.includes(C.T1) && lead.transactions.includes(X.T1), lead)
    check("QZ34 NEGATIVE the team lead pinned to the North office does NOT find the other team in their own office (Pier) — a team lead is scoped to their team, never their office — nor the other office",
      lead.ok && !lead.contacts.includes(C.T3) && !lead.transactions.includes(X.T3) && !lead.contacts.includes(C.T2) && !lead.transactions.includes(X.T2), lead)
    check("QZ34 POSITIVE the agent finds their own contact and deal", agent.ok && same(agent.contacts, [C.T1]) && same(agent.transactions, [X.T1]), agent)
    check("QZ34 NEGATIVE the agent finds no colleague's contact on another team of their office, and nothing of the other office", !agent.contacts.includes(C.T3) && !agent.contacts.includes(C.T2) && !agent.transactions.includes(X.T2), agent)
    check("QZ34 POSITIVE the compliance officer pinned to the North office finds the North office's contacts", co.ok && same(co.contacts, [C.T1, C.T3]), co)
    check("QZ34 NEGATIVE the compliance officer finds nothing of the South office", !co.contacts.includes(C.T2) && !co.listings.includes(L.T2) && !co.transactions.includes(X.T2), co)
    check("QZ34 POSITIVE a seat with TWO responsibilities (the South office's broker who also leads the North office's Harbor Team) finds BOTH: the South office's records and the Harbor Team's",
      two.ok && two.contacts.includes(C.T2) && two.contacts.includes(C.T1) && two.transactions.includes(X.T2) && two.transactions.includes(X.T1), two)
    check("QZ34 NEGATIVE the same two-responsibility seat finds nothing of the North office's OTHER team (Pier)", two.ok && !two.contacts.includes(C.T3) && !two.transactions.includes(X.T3), two)
    check("QZ34 NEGATIVE platform staff searching from their own workspace find nothing of any tenant's records (the search box is pinned to the session's workspace)",
      plat.ok && plat.contacts.length === 0 && plat.listings.length === 0 && plat.transactions.length === 0, plat)
  } else for (const n of ["owner", "office", "team lead", "agent", "compliance", "two responsibilities", "platform"]) check(`QZ34 POSITIVE search reach — ${n}`, false, absent(`searchWorkspaceRecords ${SEARCH.__err ?? ""}`))

  // ═══ QZ34 — EXPORT REACH ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("QZ34 · export reach — the commission and expense CSV doors, per seat, across offices and tenants")
  const exportC = fn(FIN, "exportCommissionsCSV"), exportE = fn(FIN, "exportExpensesCSV")
  if (exportC && exportE) {
    const ex = async (seat: string, agentId: string, which = exportC) => { fresh(); const x = await as(seat, () => which(agentId)); return { ok: (x.r as any)?.success === true, err: errOf(x), csv: String((x.r as any)?.csv ?? (x.r as any)?.data ?? "") } }
    const rows: Record<string, { ok: boolean; err: string }> = {
      agentOwn: await ex(U.AG1, A.AG1), agentOther: await ex(U.AG1, A.AG2), brkIn: await ex(U.BRK1, A.AG1), brkOut: await ex(U.BRK1, A.AG2),
      ownerAny: await ex(U.OWN, A.AG2), ownerOtherTenant: await ex(U.OWN, A.AGB), leadTeam: await ex(U.LEAD1, A.AG1), leadOther: await ex(U.LEAD1, A.AG2), coIn: await ex(U.CO1, A.AG1),
      platCross: await ex(U.PLAT, A.AG1),
      mBrk: await ex(U.MBRK, A.AG1), mNamed: await ex(U.NAMED, A.AG1), eMBrk: await ex(U.MBRK, A.AG1, exportE), eMNamed: await ex(U.NAMED, A.AG1, exportE),
      eAgentOther: await ex(U.AG1, A.AG2, exportE), eBrkOut: await ex(U.BRK1, A.AG2, exportE), eOwnerOtherTenant: await ex(U.OWN, A.AGB, exportE), eBrkIn: await ex(U.BRK1, A.AG1, exportE),
    }
    const view = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.ok ? "exported" : v.err.slice(0, 40)]))
    check("QZ34 POSITIVE exports reach what each seat keeps: an agent their own commissions, the office broker an agent of their office (commissions and expenses), the owner an agent of the other office",
      rows.agentOwn.ok && rows.brkIn.ok && rows.eBrkIn.ok && rows.ownerAny.ok, view)
    check("QZ34 NEGATIVE exports refuse across the line: an agent another agent's books, the office broker the other office's agent, the owner another tenant's agent, platform staff a tenant's agent — commissions and expenses alike",
      !rows.agentOther.ok && !rows.brkOut.ok && !rows.ownerOtherTenant.ok && !rows.platCross.ok && !rows.eAgentOther.ok && !rows.eBrkOut.ok && !rows.eOwnerOtherTenant.ok, view)
    check("EXPORT NEGATIVE (RED AT BASE) a machine never pulls the tenant's books: a seat carrying the AI ISA's platform role and a broker seat a tenant names as its AI ISA — both holding a broker's seat type and a tenant-wide membership — are refused at the commission and the expense export",
      !rows.mBrk.ok && !rows.mNamed.ok && !rows.eMBrk.ok && !rows.eMNamed.ok, view)
    check("EXPORT POSITIVE the same doors still serve a human broker (the office broker exports an agent of their office's commissions and expenses) and the owner",
      rows.brkIn.ok && rows.eBrkIn.ok && rows.ownerAny.ok, view)
    // PIN MOVED (wave 159 Dec 23, lane MN3 — owner ruling 26, "team leads can export their teams' numbers only"): the team lead was
    // refused every agent's commission export; the lead now exports an agent of a team they lead, SCOPED to the deals the payout
    // credits to that team (test:wave159-mn2, "MN3 EXPORT …" drives the scope). The fixture's records carry no deal, so the lead's
    // file holds the header alone and no brokerage column. Regression control: the same lead asking for another team's agent.
    const leadCsv = String((rows.leadTeam as unknown as { csv?: string }).csv ?? "")
    check("QZ34 POSITIVE (pin moved, MN3 — owner ruling 26) the team lead exports their own team's agent, scoped: their teams' deals only (none here — the fixture's records carry no deal) and no brokerage column; the compliance officer still exports no agent's commission books (compliance reads, never keeps — CLAUDE.md §4)",
      rows.leadTeam.ok && leadCsv.split("\n").length === 1 && !/Brokerage Commission/.test(leadCsv) && !rows.coIn.ok, { ...view, leadCsv })
    check("QZ34 NEGATIVE (the moved pin's regression control) the same team lead asking for another team's agent is refused 'Forbidden' — a team lead never exports past the teams they lead",
      !rows.leadOther.ok && rows.leadOther.err === "Forbidden", view)
  } else for (const n of ["exports reach", "exports refuse", "team lead / compliance"]) check(`QZ34 POSITIVE export reach — ${n}`, false, absent(`exportCommissionsCSV ${FIN.__err ?? ""}`))

  // ═══ Z01 — the Command Center's reads, scoped at the data source ════════════════════════════════════════════════════════════
  section("Z01 · the Command Center: a team lead's scope is their team; the tenant-wide review and checklist are the principal's at the source")
  const viewerScope = fn(EGRESS, "resolveEgressScopeForViewer")
  if (viewerScope) {
    const sc = async (uid: string, userType: string, extra: Record<string, unknown> = {}) => { fresh(); return ((await quiet(() => viewerScope(Q.mem, { userType, userId: uid, brokerageId: BA, ...extra }))).r as any)?.scope ?? null }
    const own = await sc(U.OWN, "broker_owner"), brk = await sc(U.BRK1, "broker"), lead = await sc(U.LEAD1, "team_lead", { locationId: LA1, teamId: TA1 }), agent = await sc(U.AG1, "agent"), two = await sc(U.TWO, "broker")
    check("Z01 POSITIVE per seat: the owner sees the whole brokerage, the office broker their office, the team lead their team, the agent their own work",
      own?.kind === "brokerage" && brk?.kind === "location" && brk?.locationId === LA1 && lead?.kind === "team" && (lead?.teamIds ?? [lead?.teamId]).includes(TA1) && agent?.kind === "agent",
      { own: own?.kind, brk: [brk?.kind, brk?.locationIds], lead: [lead?.kind, lead?.teamIds], agent: agent?.kind })
    check("Z01 NEGATIVE the team lead pinned to the North office is NOT scoped to that office — no office id, and only their own team (never the Pier Team of the same office)",
      lead?.kind === "team" && !lead?.locationId && !(lead?.locationIds ?? []).length && !(lead?.teamIds ?? []).includes(TA3), lead)
    check("Z01 POSITIVE a seat with two responsibilities is scoped to both (the South office and the Harbor Team), and to nothing else",
      two?.kind === "location" && (two?.locationIds ?? [two?.locationId]).includes(LA2) && !(two?.locationIds ?? []).includes(LA1) && (two?.teamIds ?? []).includes(TA1) && !(two?.teamIds ?? []).includes(TA3), two)
  } else for (const n of ["per seat", "team lead not office", "two responsibilities"]) check(`Z01 POSITIVE egress scope — ${n}`, false, absent("resolveEgressScopeForViewer"))
  const qbr = fn(QBR, "getQuarterlyReviewAction"), setup = fn(SETUP, "getMyCriticalSetupReadiness")
  if (qbr && setup) {
    const q = async (seat: string) => { fresh(); const x = await as(seat, () => qbr()); return { ok: (x.r as any)?.ok === true, err: errOf(x) } }
    const s = async (seat: string) => { fresh(); const x = await as(seat, () => setup()); return x.r ? "checklist" : (x.threw ? `threw ${x.threw.slice(0, 60)}` : "none") }
    const qOwn = await q(U.OWN), qBrk = await q(U.BRK1), qLead = await q(U.LEAD1), qCo = await q(U.CO1), qAgent = await q(U.AG1), qOwnB = await q(U.OWNB), qBrkB = await q(U.BRKB)
    check("Z01 POSITIVE the quarterly review answers the tenant's principal — the owner of a multi-office tenant, and the owner AND the broker of a single-office tenant (one office: nothing to narrow)",
      qOwn.ok && qOwnB.ok && qBrkB.ok, { own: qOwn, ownB: qOwnB, brkB: qBrkB })
    check("Z01 NEGATIVE (RED AT BASE) the quarterly review refuses the office broker AT THE DATA SOURCE (the endpoint, not the card) — their view is their own office; the team lead, the compliance officer and the agent are refused too",
      !qBrk.ok && /whole brokerage/.test(qBrk.err) && !qLead.ok && !qCo.ok && !qAgent.ok, { brk: qBrk.err, lead: qLead.err, co: qCo.err, agent: qAgent.err })
    const sOwn = await s(U.OWN), sBrk = await s(U.BRK1), sOwnB = await s(U.OWNB), sBrkB = await s(U.BRKB)
    check("Z01 POSITIVE the tenant's setup checklist answers the owner (multi-office), and the owner and the broker of a single-office tenant", sOwn === "checklist" && sOwnB === "checklist" && sBrkB === "checklist", { own: sOwn, ownB: sOwnB, brkB: sBrkB })
    check("Z01 NEGATIVE (RED AT BASE) the tenant's setup checklist is not served to the office broker of a multi-office tenant (the client meter's endpoint, not only the Command Center's card)", sBrk === "none", { brk: sBrk })
  } else for (const n of ["review principal", "review office broker", "setup principal", "setup office broker"]) check(`Z01 POSITIVE tenant-wide reads — ${n}`, false, absent(`getQuarterlyReviewAction ${QBR.__err ?? SETUP.__err ?? ""}`))
  {
    const page = code("app/dashboard/admin/command-center/page.tsx")
    // PIN MOVED (wave 159 round QZ pass 9, lane WC — the review, office broker: the scope stated four times). The "Offices in
    // this view" box and its "Showing: {scopeLabel}" line moved under the masthead's scope pill, which already shows that label
    // (ExceptionsFirstPanel's scopeLabel); its basis is the panel's scopeNote. The rule is unchanged: the label is drawn from
    // names (nameScope), the basis from plainScopeBasis, and the raw basis is never joined onto the page.
    check("Z01 POSITIVE the Command Center loads the tenant's setup facts only for the principal (tenantPrincipalView), hangs the coverage card and the acting-as log on the review's answer, and prints the \"Showing:\" line from names (namedScopeLabel / plainScopeBasis), never the raw basis",
      /if \(brokerageId && !isSuperadmin && tenantPrincipalView\) \{[\s\S]{0,200}loadCriticalSetupFacts/.test(page) && /if \(qbr\?\.ok && brokerageId\) \{[\s\S]{0,120}svc\.from\("agents"\)/.test(page)
        && /<ExceptionsFirstPanel\b[^>]*\bscopeLabel=\{scopeLabel\}/.test(page) && /scopeNote=\{scopeNote\}/.test(page) && /plainScopeBasis\(\[scopeRefusal\], scopeNames\)/.test(page) && /const scopeLabel = nameScope\(/.test(page) && !/baseScope\?\.basis\?\.join\(/.test(page))
  }

  console.log(`\n${failed === 0 ? "WAVE159_AU_PASS" : "WAVE159_AU_FAIL"}`)
  console.log(`${passed} passed, ${failed} failed`)
  if (failed) for (const f of fails) console.log(`  - ${f}`)
  console.log(`
BLIND SPOTS
  · SIMULATED database: no row security, no CHECKs (the live CHECK users_isa_actor_shape_check forbids a non-human platform_role on a
    broker seat; the app half refuses it anyway). The m1596 packet is proved on the LIVE database (applied 2026-12-29, probed in a rolled-back block), not here.
  · Leads are not judged in search here: the lead desk keeps its own rule (lib/auth/lead-visibility.ts) and test:scoped-search drives it.
  · Exports judged: the commission and expense CSV doors. Besides the seat type they now read the exporting seat's own row and refuse
    a machine (isMachineActorSeat, or a seat its own tenant names as its AI ISA — lane MN2: through machineDeciderRefusal). The report-kernel CSV, the audit-trail export and the platform tenant export
    are not driven here.
  · The NEXT BEST ACTION and the decision card naming one manager (manager-registry labels) is driven by test:wave159-qu0 C4 and
    test:wave159-qa; the Command Center page itself is not rendered here — its wiring is read from comment-stripped source.
  · The team lead's export: CLAUDE.md §5 shows commission AMOUNTS to the team lead for their teams, but the CSV door keeps books for the
    brokerage-finance tier only. Asserted as it stands; an owner question, not widened here.`)
  if (failed > 0) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
