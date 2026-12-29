#!/usr/bin/env tsx
/**
 * scripts/wave159-sqpi-guard.ts — WAVE 159 round QZ, lane SQ-PI (owner register EN-14; packet
 * supabase/migrations/m1598-a-deal-health-intervention-is-changed-only-by-its-deals-agent-or-a-tenant-admin.sql; the independent
 * review's P1-1, P1-2 and P2 items).  `npm run test:wave159-sqpi`
 *
 * THE CLAIM. m1598 narrows the signed-in UPDATE of public.proactive_interventions to the deal's agent and the tenant-admin roster.
 * Its safety case is that every "Mark resolved" in the app — the deal page, the deal-health page and the coaching dashboard — goes
 * through ONE server door, app/actions/deal-health-actions.ts resolveInterventionAction, which writes as the service role BEHIND
 * the deal-work gate (lib/auth/deal-work-ownership.ts loadDealWorkAccess). So that door must:
 *   · land EXACTLY ONE stamped row (resolved = true, resolved_by = the session user, resolved_at set) for an assigned coordinator —
 *     named on the deal (transactions.coordinator_id) or by a transaction_assignments row — for the deal's agent on either side,
 *     and for a tenant admin, each with one EXECUTED ledger receipt;
 *   · refuse an unassigned coordinator, another agent, a vendor seat and a contact seat with 0 writes and no executed receipt;
 *   · answer another tenant's id "not found" with 0 writes, both directions;
 *   · report a zero-row update as a refusal, never as success;
 *   · fail closed when its own read, or a read the gate needs, is refused;
 *   · answer an already-resolved row with success ONLY to a seat that passes the gate (review P1-2: before, any seat of the tenant
 *     got success, and the ledger settled it as an executed receipt naming a person who could not have resolved it);
 *   · resolve a row whose nullable `resolved` is NULL (review P2: `.eq("resolved", false)` never matched one);
 *   · refuse an unsigned caller with no receipt.
 * And no page may write the table from the browser: the three handlers call the door and branch on its result (static, stripped).
 *
 * HOW. node:module registerHooks points the supabase clients at scripts/in-memory-supabase.ts (no network, no database), the
 * session resolvers (requireCaller, getAgentContext, the cookie client's auth.getUser) at the seat under test, and resolves every
 * `@/` import against ROOT. The gate, the coordinator crossing, the office scope and the action ledger run for real.
 * ROOT = W159SQPI_ROOT || cwd. The red-at-base runs point it at an exported copy (`git archive <sha> | tar -x`, node_modules
 * linked), never a stash.
 * RED AT 4b6ad3df5 (the lane's first code half): the already-resolved checks (vendor and peer get success), the NULL check
 * ("not changed"), and the coaching static check. RED AT 64b1f3345 (before the lane): every refusal check (the old door wrote
 * through the session client with no gate), the stamp, the zero-row check, the gate fail-closed check and every static check.
 *
 * BLIND SPOTS (published beside the number): RLS is not modelled in memory, so this proves the server door, not the policy — the
 * policy is proven by the rolled-back live proof ($S/wave159/roundQZ/sql/sqpi/m1598-proof.sql, pass=48 fail=0). The React
 * handlers are read statically, not rendered. The team-lead and compliance arms of the gate are held by test:wave159-a0 and
 * test:deal-desk, not re-driven here. Concurrency (two resolves racing) is not driven.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { blankComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159SQPI_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
const check = (label: string, ok: boolean, detail?: unknown) => {
  if (ok) { passed++; console.log(`  ✓ ${label}`) }
  else { failed++; fails.push(label); console.log(`  ✗ ${label}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 900)}` : ""}`) }
}
const section = (t: string) => console.log(`\n═══ ${t} ═══`)
const raw = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")

// ── ids (uuid-shaped: the door validates the id) ──────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), LA = id("2", 1), LB = id("2", 2)
const U_OWN = id("a", 1), U_BUY = id("a", 2), U_PEER = id("a", 3), U_TC = id("a", 4), U_TC2 = id("a", 5), U_VEN = id("a", 6), U_CON = id("a", 7), U_BRK = id("a", 8)
const U_BADM = id("b", 1), U_BAG = id("b", 2)
const AG_OWN = id("c", 1), AG_BUY = id("c", 2), AG_PEER = id("c", 3), AG_BRK = id("c", 4), AG_B = id("c", 5), AG_BADM = id("c", 6)
const TCR_1 = id("7", 1), TCR_2 = id("7", 2)
const DA1 = id("d", 1), DA2 = id("d", 2), DB1 = id("d", 3)
const PI1 = id("e", 1), PI2 = id("e", 2), PI_NULL = id("e", 3), PI_DONE = id("e", 4), PI_B = id("e", 5)
const DONE_AT = "2026-12-01T00:00:00.000Z"
const NO_ROW = "00000000-0000-4000-8000-000000000000"

type Seat = { userId: string; brokerageId: string; agentId: string | null; userType: string }
const SEATS: Record<string, Seat> = {
  own: { userId: U_OWN, brokerageId: BA, agentId: AG_OWN, userType: "agent" },
  buyerSide: { userId: U_BUY, brokerageId: BA, agentId: AG_BUY, userType: "agent" },
  peer: { userId: U_PEER, brokerageId: BA, agentId: AG_PEER, userType: "agent" },
  tc: { userId: U_TC, brokerageId: BA, agentId: null, userType: "tc" },
  tc2: { userId: U_TC2, brokerageId: BA, agentId: null, userType: "tc" },
  vendor: { userId: U_VEN, brokerageId: BA, agentId: null, userType: "vendor" },
  contact: { userId: U_CON, brokerageId: BA, agentId: null, userType: "contact" },
  broker: { userId: U_BRK, brokerageId: BA, agentId: AG_BRK, userType: "broker" },
  bAdmin: { userId: U_BADM, brokerageId: BB, agentId: AG_BADM, userType: "broker" },
}

function seed(): Record<string, Row[]> {
  const usr = (u: string, b: string, t: string): Row => ({ id: u, brokerage_id: b, user_type: t, platform_role: null, email: `seat-${u.slice(-2)}@example.test` })
  const ag = (a: string, u: string, b: string, loc: string): Row => ({ id: a, user_id: u, brokerage_id: b, team_id: null, location_id: loc, is_active: true })
  const pi = (i: string, tx: string, b: string, resolved: boolean | null, by: string | null = null, at: string | null = null): Row =>
    ({ id: i, transaction_id: tx, brokerage_id: b, issue_detected: "Fixture finding", severity: "high", ai_recommendation: null, resolved, resolved_at: at, resolved_by: by, client_impacted: false, created_at: "2026-11-30T00:00:00.000Z" })
  return {
    brokerages: [{ id: BA, name: "Fixture Realty A" }, { id: BB, name: "Fixture Realty B" }],
    // ONE office per tenant: the record-gate scope is tenant-wide (lib/kernel/resolve-user-office.ts resolveRecordGateScope).
    locations: [{ id: LA, brokerage_id: BA, status: "active" }, { id: LB, brokerage_id: BB, status: "active" }],
    users: [usr(U_OWN, BA, "agent"), usr(U_BUY, BA, "agent"), usr(U_PEER, BA, "agent"), usr(U_TC, BA, "tc"), usr(U_TC2, BA, "tc"), usr(U_VEN, BA, "vendor"),
      usr(U_CON, BA, "contact"), usr(U_BRK, BA, "broker"), usr(U_BADM, BB, "broker"), usr(U_BAG, BB, "agent")],
    agents: [ag(AG_OWN, U_OWN, BA, LA), ag(AG_BUY, U_BUY, BA, LA), ag(AG_PEER, U_PEER, BA, LA), ag(AG_BRK, U_BRK, BA, LA), ag(AG_B, U_BAG, BB, LB), ag(AG_BADM, U_BADM, BB, LB)],
    teams: [], team_members: [], user_role_assignments: [], organization_members: [],
    // the coordinator crossing: transaction_coordinators.id is neither a users.id nor an agents.id (CLAUDE.md §3).
    transaction_coordinators: [{ id: TCR_1, user_id: U_TC, brokerage_id: BA, is_active: true }, { id: TCR_2, user_id: U_TC2, brokerage_id: BA, is_active: true }],
    // U_TC2 is assigned DA2 by an assignment row — and nothing on DA1.
    transaction_assignments: [{ id: id("7", 10), brokerage_id: BA, transaction_id: DA2, coordinator_id: TCR_2, is_primary: true, assigned_at: "2026-11-01T00:00:00.000Z", ended_at: null }],
    transactions: [
      // DA1: the own agent's deal, a buyer-side agent on it, U_TC named as its coordinator.
      { id: DA1, brokerage_id: BA, agent_id: AG_OWN, buyer_agent_id: AG_BUY, seller_agent_id: null, coordinator_id: TCR_1, status: "active", stage: "UNDER_CONTRACT", deleted_at: null },
      { id: DA2, brokerage_id: BA, agent_id: AG_PEER, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", deleted_at: null },
      { id: DB1, brokerage_id: BB, agent_id: AG_B, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", deleted_at: null },
    ],
    proactive_interventions: [pi(PI1, DA1, BA, false), pi(PI2, DA2, BA, false), pi(PI_NULL, DA1, BA, null), pi(PI_DONE, DA1, BA, true, U_OWN, DONE_AT), pi(PI_B, DB1, BB, false)],
    agent_action_ledger: [],
  }
}

// ── the harness ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__SQ = { mem: null as MemClient | null, seat: null as Seat | null, forceZero: false }
/** The client every stub hands out. With forceZero, an UPDATE of the table is pinned to an id that matches nothing — the shape of a
 *  row that changed between the read and the write (or a predicate that refused): supabase-js resolves it with data [] and no error. */
G.__SQ.db = () => {
  const m = G.__SQ.mem as MemClient
  if (!G.__SQ.forceZero) return m
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => { const b = t.from(tb); if (tb !== "proactive_interventions") return b; const u = b.update.bind(b); b.update = (p: Row) => u(p).eq("id", NO_ROW); return b } : t[k]) })
}
G.__SQ.user = () => (G.__SQ.seat ? { id: G.__SQ.seat.userId, email: "seat@example.test" } : null)
const S = "globalThis.__SQ"
const real = (p: string) => pathToFileURL(join(ROOT, p)).href
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  // the cookie client — the base (64b1f3345) door read the session user here and wrote through it.
  "@/lib/supabase/server": `export async function createClient(){ const d = ${S}.db(); return new Proxy(d, { get: (t, k) => k === "auth" ? { getUser: async () => ({ data: { user: ${S}.user() }, error: null }) } : t[k] }) }; export const createServerClient = createClient`,
  "@/lib/identity/get-agent-context": `export * from '${real("lib/identity/get-agent-context.ts")}'; export async function getAgentContext(){ const s = ${S}.seat; return s ? { userId: s.userId, agentId: s.agentId, brokerageId: s.brokerageId, teamId: null, userType: s.userType, role: s.userType, platformRole: null, isAuthenticated: true, isImpersonating: false } : { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", platformRole: null, isAuthenticated: false, isImpersonating: false } }`,
  "@/lib/auth/require-caller": `export * from '${real("lib/auth/require-caller.ts")}'; const c = () => { const s = ${S}.seat; return s ? { ok: true, userId: s.userId, brokerageId: s.brokerageId, agentId: s.agentId, userType: s.userType, platformRole: null, teamId: null, supabase: ${S}.db() } : { ok: false, reason: "unauthenticated", error: "Unauthorized" } }; export async function requireCaller(){ return c() }; export async function resolveCaller(){ return c() }`,
  // the rescan's scorer is never run from here.
  "@/lib/deal-health/health-scorer": `export * from '${real("lib/deal-health/health-scorer.ts")}'; export async function calculateDealHealth(){ throw new Error("not driven") }`,
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(STUBS[spec])}`, shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
delete process.env.NEXT_PUBLIC_SUPABASE_URL
delete process.env.SUPABASE_SERVICE_ROLE_KEY

interface Drive { r: { success?: boolean; error?: string } | null; threw: string | null; mem: MemClient; writes: number; executed: number; receipts: Row[]; row: (i: string) => Row | undefined }
let resolveDoor: ((p: { interventionId: string }) => Promise<{ success: boolean; error?: string }>) | null = null
async function drive(seat: Seat | null, interventionId: string, opts: { refuse?: string; forceZero?: boolean } = {}): Promise<Drive> {
  const mem = memSupabase(seed(), { uuidIds: true, ...(opts.refuse ? { refuse: { [opts.refuse]: "permission denied (fixture)" } } : {}) })
  G.__SQ.mem = mem; G.__SQ.seat = seat; G.__SQ.forceZero = !!opts.forceZero
  let r: Drive["r"] = null, threw: string | null = null
  try { r = resolveDoor ? await resolveDoor({ interventionId }) : null } catch (e) { threw = (e as Error).message }
  const receipts = (mem.tables.agent_action_ledger ?? []).filter((x) => x.action === "transaction.deal_health_intervention.resolve")
  return {
    r, threw, mem, receipts,
    writes: mem.writes.filter((w) => w.table === "proactive_interventions" && w.op !== "insert" && w.matched > 0).length,
    executed: receipts.filter((x) => x.status === "executed").length,
    row: (i) => (mem.tables.proactive_interventions ?? []).find((x) => x.id === i),
  }
}
const unchanged = (d: Drive, i: string) => { const now = d.row(i), was = seed().proactive_interventions.find((x) => x.id === i); return JSON.stringify(now) === JSON.stringify(was) }
const view = (d: Drive, i: string) => ({ r: d.r, threw: d.threw, writes: d.writes, executed: d.executed, receipts: d.receipts.map((x) => `${x.status}:${x.actor_user_id?.slice(-2)}`), row: d.row(i) })
const stamped = (d: Drive, i: string, by: string) => { const x = d.row(i); return !!x && x.resolved === true && x.resolved_by === by && typeof x.resolved_at === "string" && x.resolved_at.length > 0 }

async function main() {
  console.log(`ROOT = ${ROOT}`)
  section("A · the door loads")
  try { resolveDoor = (await import(real("app/actions/deal-health-actions.ts"))).resolveInterventionAction ?? null } catch (e) { console.log(`  load failed: ${(e as Error).message}`) }
  check("app/actions/deal-health-actions.ts loads under the harness and exports resolveInterventionAction", typeof resolveDoor === "function")
  if (!resolveDoor) return

  // ═══ B · who lands the write ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("B · POSITIVE — the seats the gate admits land exactly one stamped row and one executed receipt")
  for (const [label, seat, pi] of [
    ["the assigned coordinator named on the deal (transactions.coordinator_id)", SEATS.tc, PI1],
    ["the assigned coordinator of a transaction_assignments row", SEATS.tc2, PI2],
    ["POSITIVE CONTROL — the deal's own agent", SEATS.own, PI1],
    ["the buyer-side agent on the deal", SEATS.buyerSide, PI1],
    ["a tenant admin (broker) of the deal's brokerage", SEATS.broker, PI1],
  ] as Array<[string, Seat, string]>) {
    const d = await drive(seat, pi)
    check(`B ${label}: success, exactly 1 row written, resolved = true / resolved_by = the session user / resolved_at set, 1 executed receipt`,
      d.r?.success === true && d.writes === 1 && stamped(d, pi, seat.userId) && d.executed === 1 && d.receipts.length === 1, view(d, pi))
  }

  // ═══ C · who is refused ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · NEGATIVE — every other seat of the tenant is refused: 0 writes, the row untouched, no executed receipt")
  for (const [label, seat] of [
    ["an unassigned coordinator (assigned another deal only)", SEATS.tc2],
    ["another agent of the same brokerage", SEATS.peer],
    ["a vendor seat", SEATS.vendor],
    ["a contact seat", SEATS.contact],
  ] as Array<[string, Seat]>) {
    const d = await drive(seat, PI1)
    check(`C ${label}: refused, 0 writes, the row unchanged, no executed receipt`, d.r?.success === false && d.writes === 0 && unchanged(d, PI1) && d.executed === 0, view(d, PI1))
  }
  {
    const ab = await drive(SEATS.broker, PI_B), ba = await drive(SEATS.bAdmin, PI1)
    check("C another tenant's id answers not found with 0 writes — tenant A's admin on B's row, and B's admin on A's row",
      ab.r?.success === false && /not found/i.test(ab.r?.error ?? "") && ab.writes === 0 && unchanged(ab, PI_B) && ab.executed === 0 &&
      ba.r?.success === false && /not found/i.test(ba.r?.error ?? "") && ba.writes === 0 && unchanged(ba, PI1) && ba.executed === 0, { ab: view(ab, PI_B), ba: view(ba, PI1) })
  }
  {
    const d = await drive(null, PI1)
    check("C nobody signed in: refused \"Unauthorized\", 0 writes, no receipt at all", d.r?.success === false && /unauthori/i.test(d.r?.error ?? "") && d.writes === 0 && d.receipts.length === 0, view(d, PI1))
  }

  // ═══ D · the write is counted, the gate fails closed ═══════════════════════════════════════════════════════════════════════
  section("D · a zero-row update is a refusal; a refused read fails closed")
  {
    const d = await drive(SEATS.own, PI1, { forceZero: true })
    check("D a zero-row UPDATE (data [], no error) is reported as \"not changed\", never success; its receipt settles failed",
      d.r?.success === false && /not changed/i.test(d.r?.error ?? "") && d.writes === 0 && unchanged(d, PI1) && d.executed === 0, view(d, PI1))
  }
  {
    const read = await drive(SEATS.own, PI1, { refuse: "proactive_interventions" })
    check("D the door's own read refused: refused (not \"not found\" — a refusal is not an absence), 0 writes, no executed receipt",
      read.r?.success === false && !/not found/i.test(read.r?.error ?? "") && read.writes === 0 && read.executed === 0, view(read, PI1))
    const roles = await drive(SEATS.tc, PI1, { refuse: "transaction_coordinators" })
    const agents = await drive(SEATS.own, PI1, { refuse: "agents" })
    check("D a read the gate needs refused (the coordinator crossing; the agents roster): refused, 0 writes, the row unchanged — fail closed",
      roles.r?.success === false && roles.writes === 0 && unchanged(roles, PI1) && roles.executed === 0 &&
      agents.r?.success === false && agents.writes === 0 && unchanged(agents, PI1) && agents.executed === 0, { roles: view(roles, PI1), agents: view(agents, PI1) })
  }

  // ═══ E · already resolved; NULL ════════════════════════════════════════════════════════════════════════════════════════════
  section("E · an already-resolved row answers success only past the gate; a NULL `resolved` is unresolved")
  {
    const ven = await drive(SEATS.vendor, PI_DONE), peer = await drive(SEATS.peer, PI_DONE), con = await drive(SEATS.contact, PI_DONE)
    check("E an already-resolved row, asked by a vendor, another agent or a contact: refused, never success, no executed receipt (review P1-2)",
      [ven, peer, con].every((d) => d.r?.success === false && d.writes === 0 && unchanged(d, PI_DONE) && d.executed === 0), { vendor: view(ven, PI_DONE), peer: view(peer, PI_DONE), contact: view(con, PI_DONE) })
    const own = await drive(SEATS.own, PI_DONE), tc = await drive(SEATS.tc, PI_DONE)
    check("E POSITIVE — the same row asked by seats the gate admits (the deal's agent, the assigned coordinator): success, 0 writes, the first resolution kept",
      [own, tc].every((d) => d.r?.success === true && d.writes === 0 && unchanged(d, PI_DONE)), { own: view(own, PI_DONE), tc: view(tc, PI_DONE) })
  }
  {
    const d = await drive(SEATS.own, PI_NULL)
    check("E a row whose nullable `resolved` is NULL is resolved by the deal's agent: success, exactly 1 stamped row (review P2: `.eq(\"resolved\", false)` never matched it)",
      d.r?.success === true && d.writes === 1 && stamped(d, PI_NULL, U_OWN) && d.executed === 1, view(d, PI_NULL))
  }

  // ═══ F · no page writes the table from the browser ═════════════════════════════════════════════════════════════════════════
  section("F · every \"Mark resolved\" handler calls the one door and branches on its result (comments blanked)")
  // A write is `.from("proactive_interventions")` followed, before the statement's end, by .update( / .delete( / .insert( / .upsert(.
  const browserWrite = (src: string) => /\.from\(\s*["'`]proactive_interventions["'`]\s*\)\s*\.(update|delete|insert|upsert)\s*\(/.test(src)
  /** The handler body: from its declaration (`const handleResolveIntervention` or `function handleResolveIntervention`) to the next
   *  `const handle…` / `function handle…` declaration (or 2,000 characters). */
  const handler = (src: string) => {
    const m = /(?:const|function)\s+handleResolveIntervention\b/.exec(src)
    if (!m) return ""
    const from = m.index + m[0].length
    const n = /(?:const|function)\s+handle[A-Z]/.exec(src.slice(from))
    return src.slice(m.index, n ? from + n.index : m.index + 2000)
  }
  const callsDoor = (h: string) => /await\s+resolveInterventionAction\s*\(/.test(h) && /\.success\b/.test(h)
  for (const f of ["app/dashboard/coaching/coaching-dashboard-client.tsx", "app/dashboard/transactions/[id]/health/page.tsx", "app/dashboard/transactions/[id]/transaction-detail-client.tsx"]) {
    const src = blankComments(raw(f)), h = handler(src)
    check(`F ${f}: no browser write of proactive_interventions; handleResolveIntervention awaits resolveInterventionAction and reads .success`,
      src.length > 0 && !browserWrite(src) && h.length > 0 && callsDoor(h), { len: src.length, browserWrite: browserWrite(src), handler: h.slice(0, 240) })
  }
  const oldCoaching = `const handleResolveIntervention = async (id: string) => {\n  const supabase = createClient()\n  await bestEffort(supabase\n    .from("proactive_interventions")\n    .update({ resolved: true })\n    .eq("id", id), "x")\n  toast.success("Intervention resolved")\n}\nconst handleSuggestionAction = 1`
  check("F POSITIVE CONTROL — the finder sees the old coaching handler's browser write and that it never asks the door",
    browserWrite(oldCoaching) && !callsDoor(handler(oldCoaching)) && callsDoor(handler("const handleResolveIntervention = async () => { const r = await resolveInterventionAction({ interventionId }); if (!r.success) return }\nconst handleX = 1")))
}

main().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) { console.log("FAILURES:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(failed ? "WAVE159_SQPI_FAIL" : "WAVE159_SQPI_PASS")
  process.exit(failed ? 1 : 0)
}).catch((e) => { console.error(e); console.log("WAVE159_SQPI_FAIL"); process.exit(1) })
