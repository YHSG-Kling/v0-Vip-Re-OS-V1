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
 * test:team-scope's); for the doors (§6, §7) the session (lib/identity/get-agent-context, the cookie client's auth.getUser),
 * next/headers, next/cache, and lib/deal-health/health-scorer calculateDealHealth (the stage door's fire-and-forget rescan —
 * counted, never run, so no late write lands in another database). Nothing else is replaced. SIMULATED: no live database, no row
 * security, no CHECK or FK.
 *
 * §7 (coordinator pass 3, owner OC-4 "compliance needs to also have write capabilities to fix"): the two correction acts —
 * correct_contact_record and move_controlled_stage — at the kernel and through their doors (updateContact,
 * advanceTransactionStage); and lane A3's OC-5 claim about loadDealWorkAccess, driven (BARE-TC).
 *
 * §8 (coordinator follow-up, owner OC-4/5/6): THE CONTACT EDIT DOOR. updateContact ran no record gate and spread any key into a
 * service-client UPDATE. Driven through the real exports (updateContact, setContactDormancy, archiveContact, getContactEditAccess):
 * own contact written / another agent's refused; unassigned coordinator and ISA refused, assigned ones only their seat's fields; team
 * lead off-team, office broker off-office, another tenant refused; a forbidden or unknown key refuses the WHOLE write; the compliance
 * officer refused at the ordinary door and pointed to Correct record; the officer's correction (reason + version) written with its
 * receipt on the contact's audit trail (the flight recorder), refused without a reason, on a stale version, and for an agent; a
 * 0-row update told in words. Each negative has its positive control beside it. U7 (review R2B-01): the `contact`, `vendor` and
 * row-less `agent` seats DRIVEN through the three doors, each refusal matched to the primitive line that says it.
 *
 * §9 (follow-up 2, review R2B-02): assertCanActOnContact refuses the compliance officer's WRITE by default (a compliance-write door
 * opts in; none does — censused); the officer through the channel door changes nothing; the officer's Correct record still works.
 * THE CALL-STOP RULE (lib/lead-intent/lead-opt-out.ts): a PERSON's stop is cleared by none of the three old paths (the contact
 * panel, the handoffs cockpit's and the ISA console's server door) and is lifted by the person's own reply
 * (reopenLeadOnInboundConsent); a STAFF hold is put on and lifted by seats in reach with ONE ledger row each carrying the REAL seat;
 * an agent never touches a lead's hold; an unknown or unreadable origin refuses; the two browser writes are gone (stripped source).
 *
 * §10 THE COORDINATOR CROSSING: transactions.coordinator_id / transaction_assignments.coordinator_id FK transaction_coordinators.id —
 * neither a users.id nor an agents.id (CLAUDE.md §3). The ONE crossing to the person (transaction_coordinators.user_id, same tenant,
 * ACTIVE rows only) lives beside resolveAssignedWork, with three faces: a person → their rows, rows → the person, a deal → its
 * coordinators. DRIVEN: each face positive beside its negatives (an INACTIVE row, another tenant's row, a users.id or an agents.id
 * in the column), fail closed on each refused table, the order a single-assignee caller takes the first of, and the inverse and
 * forward directions agreeing deal for deal. The coordinator's daily brief is DRIVEN through a recorder that keeps every read's
 * pins: only the assigned deals are counted, every read is tenant-pinned, an inactive coordinator reads nothing, and a refused
 * read is "could not be read", never a quiet day. SOURCE (comment-stripped lib/ app/ components/): no second resolver names the
 * roster table, and no line takes the column for a person — each finder proven on the line it was written for.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a0-guard.ts
 * Red at base:  W159A0_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a0-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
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
G.__A0 = { mem: null as MemClient | null, refuse: null as string | null, teamScopeCalls: 0, session: null as unknown, isaWriteAbsent: false, pgrst204Writes: 0, zeroRowUpdate: false }
/** The service client: the in-memory database, or the same client with ONE table refused (a refused read — CLAUDE.md §3). */
G.__A0.db = () => {
  const m = G.__A0.mem as MemClient
  const table = G.__A0.refuse as string | null
  // §6 (the assignment door): the LIVE write shape before OWNER SQL m1350 — PostgREST refuses an UPDATE naming contacts.isa_user_id
  // ENTIRELY with PGRST204 (CLAUDE.md §3). Only that write is answered so; reads keep the in-memory client's 42703 (missingColumns).
  // §6 D6: an UPDATE that matches NOTHING resolves `{ data: [], error: null }` — byte-identical to one that worked (CLAUDE.md §3).
  if (G.__A0.zeroRowUpdate) {
    const r = { data: [], error: null }
    const none: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(r) : () => none), apply: () => none })
    return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => { const b = t.from(tb); if (tb !== "contacts") return b; b.update = () => none; return b } : t[k]) })
  }
  if (G.__A0.isaWriteAbsent) {
    const r = { data: null, error: { message: "Could not find the 'isa_user_id' column of 'contacts' in the schema cache", code: "PGRST204" } }
    const refused: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(r) : k === "maybeSingle" || k === "single" ? async () => r : () => refused), apply: () => refused })
    return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => { const b = t.from(tb); if (tb !== "contacts") return b; const upd = b.update.bind(b); b.update = (p: Row) => ("isa_user_id" in (p ?? {}) ? (G.__A0.pgrst204Writes++, refused) : upd(p)); return b } : t[k]) })
  }
  if (!table) return m
  const refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
  const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(refusal) : k === "maybeSingle" || k === "single" ? async () => refusal : () => chain), apply: () => chain })
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => (tb === table ? chain : t.from(tb)) : t[k]) })
}
const S = "globalThis.__A0"
G.__A0.authUser = null as null | { id: string; email: string | null }
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  // The cookie client (lib/platform/staff-action-gate.ts gateStaffAction): the session user is the fixture's; its reads go to the same database.
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.db().from(t) } }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-a0-guard"]]) }`,
  // §6 (the assignment door, a "use server" action): the SESSION seat is the fixture's; nobody signed in reads as unauthenticated.
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){}",
  // §10 D7 (the coordinator's brief): the one-sentence summary is the model's — never called from a proof; a fixed line stands in.
  "@/lib/ai/models": `export async function generateTextRouted(){ return { text: "fixture summary" } }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return ${S}.session ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }`,
  // §7: the stage door's fire-and-forget health rescan is counted, never run — a late write must not land in another database.
  "@/lib/deal-health/health-scorer": `export * from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/deal-health/health-scorer.ts")).href)}; export async function calculateDealHealth(){ ${S}.healthCalls = (${S}.healthCalls ?? 0) + 1; return { overallScore: 0, riskLevel: "low", interventions: [] } }`,
  // teams.team_lead_id → the led team; agents.team_id → the agent's team (the real one asks a database function).
  "@/lib/teams/team-scope":`export async function leadsAgentsTeam(svc, userId, agentId){ ${S}.teamScopeCalls++; const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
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
// wave 159 resume (owner canaries): the owner of record with no grant yet, an office-granted compliance officer, a second
// (unassigned) coordinator, a tenant admin, two platform-staff rows, coordinator rows, listings, documents and a campaign.
const U_OWNA_R = id("a", 15), U_COA2 = id("a", 16), U_TCA2 = id("a", 17), U_TADMIN = id("a", 18)
const U_STAFF = id("5", 1), U_STAFF_REV = id("5", 2), U_STAFF_SYS = id("5", 3)
const TCR_A = id("7", 1), TCR_A2 = id("7", 2), LS_A1 = id("8", 1), LS_A2 = id("8", 2), LS_B1 = id("8", 3)
const DOC_A1 = id("6", 1), DOC_A2 = id("6", 2), DOC_B1 = id("6", 3), CAMP_A1 = id("6", 4), CAMP_A2 = id("6", 5), C_COLL = id("e", 9)

function seedOf(): Record<string, Row[]> {
  const usr = (uid: string, b: string | null, t: string | null, location_id: string | null = null, team_id: string | null = null, platform_role: string | null = null): Row => ({ id: uid, brokerage_id: b, user_type: t, platform_role, location_id, team_id, email: `seat-${uid.slice(-2)}@example.test` })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const deal = (did: string, b: string, agent_id: string | null, buyer: string | null = null, seller: string | null = null, coordinator_id: string | null = null, listing_id: string | null = null): Row =>
    ({ id: did, brokerage_id: b, agent_id, buyer_agent_id: buyer, seller_agent_id: seller, coordinator_id, listing_id, status: "active", stage: "UNDER_CONTRACT", deleted_at: null })
  return {
    // The ONE owner-of-record fact the live schema holds (LIVE READ 2026-12-07): the tenant-creation record. Tenant B's record
    // names an AGENT seat — evidence that names a non-owner seat widens nobody.
    brokerages: [{ id: BA, plan_tier: "multi_location", billing_metadata: { provisioning: { owner_user_id: U_OWNA_R } } }, { id: BB, plan_tier: "multi_location", billing_metadata: { provisioning: { owner_user_id: U_AGB1 } } }],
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
      usr(U_OWNA_R, BA, "broker_owner"), usr(U_COA2, BA, "compliance_officer"), usr(U_TCA2, BA, "tc"), usr(U_TADMIN, BA, "admin"),
      // platform staff: platform_role only (CLAUDE.md §4); a legacy user_type='superadmin' row with no platform_role is NOT staff; a service account is not staff.
      usr(U_STAFF, null, null, null, null, "support"), usr(U_STAFF_REV, null, "superadmin"), usr(U_STAFF_SYS, null, null, null, null, "ai_isa_system"),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      // OC-4: compliance officers' GRANTED scope — office 1 in tenant A; the whole of tenant B.
      { id: id("9", 3), brokerage_id: BA, user_id: U_COA2, scope_kind: "location", location_id: LA1, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 4), brokerage_id: BB, user_id: U_COB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2),
      ag(AGA3, U_AGA3, BA, null, LA1), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1), ag(AGB_L1, U_LEADB1, BB, TB1, LB1),
    ],
    team_members: [], user_role_assignments: [],
    // OC-5: coordinator U_TCA is assigned deal DA1 by name and DA_MIX by an assignment row; U_TCA2's coordinator row is INACTIVE
    // (named on DA2 — assigns nothing). A tenant-B assignment row naming U_TCA's coordinator id is an anomaly the pin excludes.
    transaction_coordinators: [{ id: TCR_A, user_id: U_TCA, brokerage_id: BA, is_active: true }, { id: TCR_A2, user_id: U_TCA2, brokerage_id: BA, is_active: false }],
    transaction_assignments: [{ id: id("7", 10), brokerage_id: BA, transaction_id: DA_MIX, coordinator_id: TCR_A }, { id: id("7", 11), brokerage_id: BB, transaction_id: DB1, coordinator_id: TCR_A }],
    listings: [{ id: LS_A1, brokerage_id: BA }, { id: LS_A2, brokerage_id: BA }, { id: LS_B1, brokerage_id: BB }],
    transactions: [
      deal(DA1, BA, AGA1, null, null, TCR_A, LS_A1), deal(DA2, BA, AGA2, null, null, TCR_A2, LS_A2), deal(DA_NONE, BA, null), deal(DA_MIX, BA, AGA2, AGA1),
      // the office-1 broker is ALSO the seller-side agent of an office-2 deal: outside their office, still their own deal.
      deal(DA_BRKOWN, BA, AGA2, null, AGA_BRK1),
      // an anomaly: a tenant-A deal whose agent row is tenant B's — judged as a deal with no agent, never as B's agent.
      deal(DA_FOREIGN, BA, AGB1),
      deal(DB1, BB, AGB1, null, null, null, LS_B1),
    ],
    // §2 apply: a table keyed by agents.id and one keyed by users.id. OC-5: C_A1 is the coordinator's, C_A2 the human ISA's
    // (contacts.isa_user_id — m1350's column); tenant B's contact names both (an anomaly the tenant pin excludes).
    contacts: [{ id: C_A1, brokerage_id: BA, agent_id: AGA1, tc_user_id: U_TCA, isa_user_id: null }, { id: C_A2, brokerage_id: BA, agent_id: AGA2, tc_user_id: null, isa_user_id: U_ISAA },
      { id: C_A3, brokerage_id: BA, agent_id: AGA3, tc_user_id: null, isa_user_id: null }, { id: C_B1, brokerage_id: BB, agent_id: AGB1, tc_user_id: U_TCA, isa_user_id: U_ISAA }],
    calendar_events: [{ id: E_A1, brokerage_id: BA, agent_user_id: U_AGA1 }, { id: E_A2, brokerage_id: BA, agent_user_id: U_AGA2 }, { id: E_B1, brokerage_id: BB, agent_user_id: U_AGB1 }],
    // OC-4 writes (their own databases, never the read world): documents on deals of office 1 / office 2 / tenant B; campaigns.
    documents: [{ id: DOC_A1, brokerage_id: BA, transaction_id: DA1, version: 3, body: "draft" }, { id: DOC_A2, brokerage_id: BA, transaction_id: DA2, version: 1, body: "draft" }, { id: DOC_B1, brokerage_id: BB, transaction_id: DB1, version: 1, body: "draft" }],
    campaigns: [{ id: CAMP_A1, brokerage_id: BA, agent_id: AGA1, version: 1, status: "pending_approval" }, { id: CAMP_A2, brokerage_id: BA, agent_id: AGA2, version: 1, status: "pending_approval" }],
    agent_action_ledger: [], superadmin_audit_log: [],
  }
}
function world(mutate?: (seed: Record<string, Row[]>) => void, opts: Record<string, unknown> = {}): MemClient {
  const seed = seedOf()
  if (mutate) mutate(seed)
  return memSupabase(seed, { uuidIds: true, ...opts })
}
G.__A0.mem = world()
/** Run against ANOTHER database (the write canaries): the read world above stays write-free, and is restored after. */
const withWorld = async <R,>(w: MemClient, f: () => Promise<R>): Promise<R> => { const prev = G.__A0.mem; G.__A0.mem = w; try { return await f() } finally { G.__A0.mem = prev } }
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
  const TC2_SEAT = seat("unassigned coordinator", U_TCA2, "tc")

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
    // OWNER RULING OC-5 (wave 159 resume, 2026-12-07) REPLACES the two assertions that pinned the coordinator to "own work only"
    // and the ISA to "the lead desk, no records": both now hold exactly the Contacts / Listings / Deals ASSIGNED to them — not
    // tenant-wide, not refused outright — beside their own work (and, for the ISA, the lead desk's leads).
    check("P2 POSITIVE — an agent: OWN work only (the agent's own agents row and users id)",
      k(AG1S.label) === "own" && sameSet(sc[AG1S.label].scope.agentIds, [AGA1]) && sameSet(sc[AG1S.label].scope.userIds, [U_AGA1]), sc[AG1S.label].scope)
    check("P2 POSITIVE (OC-5, replaces 'the coordinator: own work only') — the coordinator: ASSIGNED — their own users id, no agent's records by owner, and exactly the contact (C_A1), deals (DA1 by name, DA_MIX by an assignment row) and listing (LS_A1) assigned to them",
      k(TC.label) === "assigned" && sameSet(sc[TC.label].scope.userIds, [U_TCA]) && sc[TC.label].scope.agentIds.length === 0
      && sameSet(sc[TC.label].scope.assigned?.contactIds ?? [], [C_A1]) && sameSet(sc[TC.label].scope.assigned?.dealIds ?? [], [DA1, DA_MIX]) && sameSet(sc[TC.label].scope.assigned?.listingIds ?? [], [LS_A1]), sc[TC.label].scope)
    check("P2 POSITIVE (OC-5, replaces 'the isa: the lead desk and no records') — the human ISA: ASSIGNED — the contact assigned to them (C_A2) beside the LEAD DESK's leads (lib/auth/lead-visibility.ts), no agent's records by owner",
      k(ISA.label) === "assigned" && sc[ISA.label].scope.leads?.kind === "brokerage" && sc[ISA.label].scope.agentIds.length === 0 && sameSet(sc[ISA.label].scope.assigned?.contactIds ?? [], [C_A2])
      && (sc[ISA.label].scope.assigned?.dealIds ?? []).length === 0 && (sc[ISA.label].scope.assigned?.listingIds ?? []).length === 0, sc[ISA.label].scope)
    // NEGATIVE: narrower seats exclude what is not theirs (each beside its positive control above).
    check("P2 NEGATIVE — the office-1 broker's list excludes office 2's agents and their users (AGA2, the team-2 lead's row; U_AGA2)",
      !brk.agentIds.includes(AGA2) && !brk.agentIds.includes(AGA_L2) && !brk.userIds.includes(U_AGA2) && inList(brk, { brokerageId: BA, agentId: AGA2 }) === false && inList(brk, { brokerageId: BA, agentId: AGA1 }) === true, brk)
    check("P2 NEGATIVE — the team-1 lead's list excludes team 2 and office 1's teamless agent", !lead.agentIds.includes(AGA2) && !lead.agentIds.includes(AGA3) && inList(lead, { agentId: AGA3 }) === false && inList(lead, { agentId: AGA1 }) === true, lead)
    check("P2 NEGATIVE — an owner TITLE with neither the recorded grant nor owner-of-record evidence is NOT tenant-wide in a multi-office tenant (own work only — OC-1 keeps a claim alone failing closed)", k(OWN_NG.label) === "own" && sc[OWN_NG.label].scope.agentIds.length === 0, sc[OWN_NG.label].scope)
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
    const pos = { brk1_da1: await d(BRK1, DA1), brk2_da2: await d(BRK2, DA2), own_da1: await d(OWN, DA1), own_da2: await d(OWN, DA2) }
    check("P3 POSITIVE — the office-1 broker works an office-1 deal and the office-2 broker admin an office-2 deal; the owner (grant) works both",
      Object.values(pos).every((x: any) => x.allowed === true && x.tier === "brokerage"), pos)
    // OWNER RULING 2026-12-09 (ADDENDUM §2D, gate G159-N13 — wave 159 round Y, lane Y6) REPLACES "…the compliance officer stays
    // tenant-wide": compliance works deals "under the correct tenant and brokerage jurisdiction … refuse cross-tenant/cross-location
    // access". The officer is admitted (via compliance_review) on a deal inside their CURRENT compliance grant and refused
    // (outside_office) outside it — the placement rule their own write rail already used; a single-office tenant is unchanged.
    const COG = seat("compliance officer granted office 1", U_COA2, "compliance_officer")
    const coDesk = { granted_da1: await d(COG, DA1), granted_da2: await d(COG, DA2), ungranted_da2: await d(CO, DA2), ungranted_da1: await d(CO, DA1) }
    check("P3 POSITIVE (Dec 9 §2D, G159-N13 — replaces 'the compliance officer stays tenant-wide') — the officer granted office 1 works an office-1 deal (via compliance_review, tier brokerage)",
      coDesk.granted_da1.allowed === true && coDesk.granted_da1.via === "compliance_review" && coDesk.granted_da1.tier === "brokerage", coDesk)
    check("P3 DENIED (Dec 9 §2D, G159-N13, RED AT BASE) — the same officer is refused the office-2 deal, and an officer with NO recorded grant in this two-office tenant is refused both (outside_office, in words that point to Settings → Offices)",
      coDesk.granted_da2.allowed === false && coDesk.granted_da2.code === "outside_office" && /outside the offices and teams your compliance grant covers/.test(String(coDesk.granted_da2.reason))
        && coDesk.ungranted_da2.allowed === false && coDesk.ungranted_da2.code === "outside_office" && coDesk.ungranted_da1.allowed === false && /Settings → Offices/.test(String(coDesk.ungranted_da1.reason)), coDesk)
    const coOne = await withOneOfficeA(async () => ({ ungranted_da2: await d(CO, DA2), granted_da2: await d(COG, DA2) }))
    check("P3 CONTROL (Dec 9 §2D, single office) — with one active office every compliance officer works every deal again (via compliance_review): no single-office tenant is locked out",
      coOne.ungranted_da2.allowed === true && coOne.ungranted_da2.via === "compliance_review" && coOne.granted_da2.allowed === true && coOne.granted_da2.via === "compliance_review", coOne)
    // OWNER RULING OC-5 (wave 159 resume, 2026-12-07) REPLACES "…and the coordinator stay tenant-wide": the coordinator works the
    // deals ASSIGNED to it on the desk (via "assigned"), and is refused an unassigned deal of the same tenant (RED AT BASE).
    const tcDesk = { da1: await d(TC, DA1), mix: await d(TC, DA_MIX), da2: await d(TC, DA2), none: await d(TC, DA_NONE), tc2_da2: await d(TC2_SEAT, DA2) }
    check("P3 POSITIVE (OC-5, replaces 'the coordinator stays tenant-wide') — the desk admits the coordinator on the deal named for it and the deal an assignment row gives it (via assigned)",
      tcDesk.da1.allowed === true && tcDesk.da1.via === "assigned" && tcDesk.mix.allowed === true && tcDesk.mix.via === "assigned", tcDesk)
    check("P3 DENIED (OC-5, RED AT BASE) — the desk refuses the coordinator an unassigned deal and a deal with no agent (not_assigned, in words), and the coordinator whose row is INACTIVE the deal it names",
      tcDesk.da2.allowed === false && tcDesk.da2.code === "not_assigned" && /not assigned to you/.test(String(tcDesk.da2.reason)) && tcDesk.none.allowed === false && tcDesk.none.code === "not_assigned" && tcDesk.tc2_da2.allowed === false, tcDesk)
    const tcBlind = await withRefused("transaction_coordinators", () => d(TC, DA1))
    check("P3 DENIED (fail closed) — a coordinator assignment that cannot be READ refuses the assigned deal (assignment_unreadable), the deal admitted above (positive control)",
      tcBlind.allowed === false && tcBlind.code === "assignment_unreadable", tcBlind)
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
    const foreign = { own: await d(OWN, DA_FOREIGN), co: await d(CO, DA_FOREIGN), cog: await d(COG, DA_FOREIGN), brk1: await d(BRK1, DA_FOREIGN) }
    const foreignOne = await withOneOfficeA(async () => ({ co: await d(CO, DA_FOREIGN) }))
    // Dec 9 §2D (G159-N13) REPLACES "the compliance officer works it": a deal placed in NO office is reached only by a TENANT-WIDE
    // grant — the owner (tenant grant) works it; an office-granted or ungranted officer does not; one office = the whole tenant.
    check("P3 — a deal whose agent row is another tenant's (an anomaly) is judged as a deal with NO agent: the tenant-wide owner works it, the office broker and an office-scoped compliance officer do not (as loadDealWorkAccess places it); with one office the officer works it (control)",
      foreign.own.allowed === true && foreign.brk1.allowed === false && foreign.co.allowed === false && foreign.cog.allowed === false && foreignOne.co.allowed === true, { ...foreign, foreignOne })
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

  // ═══ §5 — the OWNER CANARIES (wave 159 resume, ADDENDUM §L) ══════════════════════════════════════════════════════════════
  section("§5 · OWNER CANARIES 1 2 3 4 6 7 8 9 10 11 12 13 58 (ADDENDUM §L) — each POSITIVE beside DENIED, 2 tenants × 2 offices × 2 teams")
  const RUO = await load("lib/kernel/resolve-user-office.ts"), TCM = await load("lib/kernel/tenant-creation.ts")
  const SAG = await load("lib/platform/staff-action-gate.ts"), EG = await load("lib/kernel/egress-scope.ts"), RUR = await load("lib/auth/resolve-user-role.ts")
  const call = async (f: any, ...a: any[]): Promise<any> => (f ? quiet(() => f(...a)) : { ok: null, absent: true })
  const v = (s: Seat) => ({ userId: s.userId, brokerageId: s.brokerageId, userType: s.userType })
  const deskOf = async (s: Seat, tx: string): Promise<any> => call(desk, { userId: s.userId, role: s.userType, brokerageId: s.brokerageId, transactionId: tx })
  const workOf = async (s: Seat, tx: string): Promise<any> => call(dealWork, svc(), { ...v(s), transactionId: tx })
  const listOf = async (s: Seat, db: unknown = svc()): Promise<any> => call(listScope, db, v(s))
  const gateScope = async (s: Seat, db: unknown = svc()): Promise<any> => call(fn(RUO, "resolveRecordGateScope"), db, { userId: s.userId, brokerageId: s.brokerageId })
  const OWNR = seat("owner of record (no grant recorded yet)", U_OWNA_R, "broker_owner"), CO2 = seat("compliance officer granted office 1", U_COA2, "compliance_officer")
  const LEAD2 = byLabel("team-2 lead"), TC2 = seat("unassigned coordinator", U_TCA2, "tc"), AG3S = byLabel("agent 3 (office 1, no team)")
  const BRKB = seat("tenant B office-1 broker", U_BRKB1, "broker", BB), LEADB = seat("tenant B team lead", U_LEADB1, "team_lead", BB), AGB = seat("tenant B agent", U_AGB1, "agent", BB)
  const COB = seat("tenant B compliance officer (tenant grant)", U_COB, "compliance_officer", BB), TADMIN = seat("tenant admin", U_TADMIN, "admin")
  const rowsOf = (w: MemClient, t: string) => (w.tables[t] ?? []) as Row[]

  // CANARY 1 — a true broker owner reaches every office; an unrelated office broker does not (OC-1: recorded, or on record).
  {
    const pos = {
      grant_a1: await over(OWN, { agentId: AGA1 }), grant_a2: await over(OWN, { agentId: AGA2 }), grant_d2: await deskOf(OWN, DA2),
      rec_a1: await over(OWNR, { agentId: AGA1 }), rec_a2: await over(OWNR, { agentId: AGA2 }), rec_d1: await deskOf(OWNR, DA1), rec_d2: await deskOf(OWNR, DA2),
      rec_w2: await workOf(OWNR, DA2), rec_gate: await gateScope(OWNR), rec_list: await listOf(OWNR),
    }
    check("CANARY 1 POSITIVE (OC-1) — the owner with the recorded grant AND the owner of record whose grant is not yet recorded both reach agents and deals in BOTH offices (oversight, the deal desk, loadDealWorkAccess, the list); the owner of record is tenant-wide BY the creation record, flagged ownerGrantMissing",
      pos.grant_a1.ok === true && pos.grant_a2.ok === true && pos.grant_d2.allowed === true && pos.rec_a1.ok === true && pos.rec_a2.ok === true && pos.rec_d1.allowed === true && pos.rec_d2.allowed === true
      && pos.rec_w2?.ok === true && pos.rec_w2.access.role !== "none" && pos.rec_gate?.ok === true && pos.rec_gate.scope.kind === "tenant" && pos.rec_gate.scope.ownerGrantMissing === true
      && pos.rec_list?.ok === true && pos.rec_list.scope.kind === "tenant" && sameSet(pos.rec_list.scope.agentIds, AGENTS_A), pos)
    const neg = {
      brk1_a2: await over(BRK1, { agentId: AGA2 }), brk1_d2: await deskOf(BRK1, DA2), brk2_d1: await deskOf(BRK2, DA1),
      claim_a2: await over(OWN_NG, { agentId: AGA2 }), claim_d2: await deskOf(OWN_NG, DA2), claim_gate: await gateScope(OWN_NG),
      rec_inB: await over({ ...OWNR, brokerageId: BB }, { agentId: AGB1 }), rec_listB: await listOf({ ...OWNR, brokerageId: BB }), bOwn_a1: await over(OWNB, { agentId: AGA1 }),
      bRecordNamesAgent: await gateScope(AGB), bAgentList: await listOf(AGB),
    }
    check("CANARY 1 DENIED — an office broker is refused the other office's agent and deal (both offices, both directions); a seat that only CLAIMS broker_owner (no grant, no owner-of-record evidence) is refused and is not tenant-wide; the owner of record of tenant A reaches nothing in tenant B; tenant B's owner reaches nothing in A; a creation record naming an AGENT seat widens nobody",
      neg.brk1_a2.ok === false && neg.brk1_d2.allowed === false && neg.brk2_d1.allowed === false && neg.claim_a2.ok === false && neg.claim_d2.allowed === false
      && neg.claim_gate?.ok === true && neg.claim_gate.scope.kind !== "tenant" && neg.rec_inB.ok === false && neg.rec_listB.ok === false && neg.bOwn_a1.ok === false
      && neg.bRecordNamesAgent?.ok === true && neg.bRecordNamesAgent.scope.kind !== "tenant" && neg.bAgentList?.scope?.kind === "own", neg)
    // The grant is RECORDED — at creation (provisionTenantStructure, unchanged) and for an existing owner (materializeOwnerLeadershipGrant).
    const materialize = fn(TCM, "materializeOwnerLeadershipGrant")
    const W = world()
    const first = await call(materialize, W, { brokerageId: BA, userId: U_OWNA_R, actorUserId: null })
    const again = await call(materialize, W, { brokerageId: BA, userId: U_OWNA_R, actorUserId: null })
    const rows = rowsOf(W, "organization_members").filter((r) => r.user_id === U_OWNA_R)
    const after = await gateScope(OWNR, W)
    check("CANARY 1 POSITIVE (recorded) — materializeOwnerLeadershipGrant RECORDS the owner of record's tenant leadership grant once (created, then reused — idempotent), audited in the row (source provisioning, evidence naming the creation record); the owner is then tenant-wide by the GRANT",
      first?.ok === true && first.created === true && again?.ok === true && again.created === false && rows.length === 1 && rows[0].scope_kind === "tenant" && rows[0].access_level === "leadership"
      && rows[0].brokerage_id === BA && rows[0].source === "provisioning" && rows[0].evidence?.basis === "owner_of_record" && !rows[0].revoked_at && after?.ok === true && after.scope.kind === "tenant" && !after.scope.ownerGrantMissing,
      { first, again, rows, after: after?.scope })
    const W2 = world()
    const nm = {
      claim: await call(materialize, W2, { brokerageId: BA, userId: U_OWNA_NG, actorUserId: null }), crossTenant: await call(materialize, W2, { brokerageId: BB, userId: U_OWNA_R, actorUserId: null }),
      agentNamed: await call(materialize, W2, { brokerageId: BB, userId: U_AGB1, actorUserId: null }),
      blind: await call(materialize, world(undefined, { refuse: { brokerages: "permission denied (fixture)" } }), { brokerageId: BA, userId: U_OWNA_R, actorUserId: null }),
    }
    check("CANARY 1 DENIED (recorded) — no grant is recorded on a claim alone (no_evidence), across tenants (the owner of A named in B: no_evidence), for a record naming an agent seat (no_evidence), or when the evidence cannot be read (unreadable); NOTHING is written",
      nm.claim?.ok === false && nm.claim.code === "no_evidence" && nm.crossTenant?.ok === false && nm.crossTenant.code === "no_evidence" && nm.agentNamed?.ok === false && nm.agentNamed.code === "no_evidence"
      && nm.blind?.ok === false && nm.blind.code === "unreadable" && W2.writes.length === 0, { nm, writes: W2.writes.length })
    // The OWNER SQL PACKET (owner-held): the rule, not a waypoint — same tenant, owner seats only (DERIVED from the code's roster), a rollback of exactly its rows.
    const dir = join(ROOT, "supabase/migrations")
    const pkt = existsSync(dir) ? (readdirSync(dir).find((f) => /^m\d+-every-owner-of-record-holds-a-recorded-tenant-leadership-grant\.sql$/.test(f)) ?? null) : null
    const sql = pkt ? readFileSync(join(dir, pkt), "utf8") : ""
    const sqlBody = sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n")
    const roster: Set<string> | null = RUR?.TENANT_ADMIN_USER_TYPES instanceof Set ? RUR.TENANT_ADMIN_USER_TYPES : null
    const ownerSeats = roster ? [...roster].filter((t) => t !== "team_lead" && t !== "compliance_officer").sort() : []
    const seatLists = [...sql.matchAll(/user_type in \(([^)]*)\)/g)].map((m) => m[1].split(",").map((x) => x.trim().replace(/'/g, "")).sort().join(","))
    check("CANARY 1 — the owner SQL packet: every seat list it names is EXACTLY the code's owner seats (TENANT_ADMIN_USER_TYPES minus team_lead minus compliance_officer, derived — not restated here); its insert joins the owner to the SAME tenant (u.brokerage_id = b.id); its rollback deletes only the rows it marked",
      !!pkt && seatLists.length >= 3 && seatLists.every((s) => s === ownerSeats.join(",")) && /insert into public\.organization_members/.test(sqlBody) && /u\.brokerage_id\s*=\s*b\.id/.test(sqlBody)
      && /delete from public\.organization_members where evidence \? 'm1349_backfill'/.test(sql), { pkt, seatLists, ownerSeats })
    check("POSITIVE CONTROL — the seat-list finder recognises a packet that adds team_lead to an owner seat list",
      [..."u.user_type in ('admin','broker','broker_owner','broker_admin','team_lead')".matchAll(/user_type in \(([^)]*)\)/g)].map((m) => m[1].split(",").map((x) => x.trim().replace(/'/g, "")).sort().join(",")).every((s) => s === ownerSeats.join(",")) === false)
  }

  // CANARY 2 — a team lead cannot open another team's deal (OC-3, unchanged — confirmed).
  {
    const lead1List = await listOf(LEAD1)
    const pos = { l1_d1: await deskOf(LEAD1, DA1), l1_w1: await workOf(LEAD1, DA1), l2_d2: await deskOf(LEAD2, DA2), l2_w2: await workOf(LEAD2, DA2) }
    check("CANARY 2 POSITIVE — each team lead works their OWN team's deal (desk via led_team; loadDealWorkAccess gives a role) and lists their team's agent",
      pos.l1_d1.allowed === true && pos.l1_d1.via === "led_team" && pos.l1_w1?.access?.role !== "none" && pos.l2_d2.allowed === true && pos.l2_w2?.access?.role !== "none"
      && lead1List?.ok === true && inList?.(lead1List.scope, { brokerageId: BA, agentId: AGA1 }) === true, pos)
    const neg = { l1_d2: await deskOf(LEAD1, DA2), l1_w2: await workOf(LEAD1, DA2), l2_d1: await deskOf(LEAD2, DA1), l2_w1: await workOf(LEAD2, DA1), lB_d1: await deskOf(LEADB, DA1), lB_forged: await deskOf({ ...LEADB, brokerageId: BA }, DA1) }
    check("CANARY 2 DENIED — the team-1 lead is refused team 2's deal and the team-2 lead team 1's (desk AND loadDealWorkAccess), the other team's agent is not in the lead's list, and tenant B's lead never finds tenant A's deal (even naming tenant A)",
      neg.l1_d2.allowed === false && neg.l1_w2?.access?.role === "none" && neg.l2_d1.allowed === false && neg.l2_w1?.access?.role === "none" && neg.lB_d1.allowed === false && neg.lB_forged.allowed === false
      && lead1List?.ok === true && inList?.(lead1List.scope, { brokerageId: BA, agentId: AGA2 }) === false, neg)
  }

  // CANARY 3 — an office broker opens ONLY their office's billing (OC-2); payment changes stay with the owner / finance.
  {
    const bill = fn(OV, "assertOfficeBillingReach")
    const b = async (s: Seat, locationId: string | null, act = "read") => call(bill, svc(), v(s), { locationId, act })
    const pos = { brk1_l1: await b(BRK1, LA1), brk2_l2: await b(BRK2, LA2), own_l2: await b(OWN, LA2), own_pay: await b(OWN, LA1, "change_payment"), own_acct: await b(OWN, null, "change_payment"), rec_pay: await b(OWNR, LA2, "change_payment"), co_read: await b(CO, LA2), brkB: await b(BRKB, LB1) }
    check("CANARY 3 POSITIVE — the office-1 broker opens office 1's billing and the office-2 broker admin office 2's; the owner (grant) and the owner of record open every office and the tenant account and may change a payment; the compliance officer READS; tenant B's broker opens their own office",
      Object.values(pos).every((x: any) => x?.ok === true) && pos.brk1_l1.tenantWide === false && pos.own_pay.tenantWide === true, pos)
    const neg = {
      brk1_l2: await b(BRK1, LA2), brk2_l1: await b(BRK2, LA1), brk1_pay: await b(BRK1, LA1, "change_payment"), brk1_acct: await b(BRK1, null), co_pay: await b(CO, LA1, "change_payment"),
      lead: await b(LEAD1, LA1), agent: await b(AG1S, LA1), claim: await b(OWN_NG, LA1), brkB_LA1: await b(BRKB, LA1), brkB_forged: await b({ ...BRKB, brokerageId: BA }, LA1),
      blind: await withRefused("locations", () => b(BRK1, LA1)),
    }
    check("CANARY 3 DENIED — an office broker is refused the OTHER office's billing (both directions), any payment change and the tenant account; the compliance officer changes no payment; a team lead, an agent and an owner CLAIM are refused; tenant B's broker never opens tenant A's office (even naming tenant A); offices that cannot be read refuse (unreadable)",
      Object.values(neg).every((x: any) => x?.ok === false) && /outside your assignment/.test(String(neg.brk1_l2.error)) && /owner's or finance's authority/.test(String(neg.brk1_pay.error)) && neg.blind.unreadable === true, neg)
  }

  // CANARIES 4 & 6 — the compliance officer's recorded, version-checked, audited write (OC-4); no other seat writes through it.
  {
    const W = world(undefined, { unique: { agent_action_ledger: [["idempotency_key"]] } })
    const cw = fn(OV, "withComplianceWrite")
    const door = async (viewer: Seat, table: "documents" | "campaigns", rid: string, act: string, target: (row: Row) => unknown, over_?: { expected?: unknown; current?: unknown }): Promise<any> => {
      const { data: row, error } = await W.from(table).select("*").eq("id", rid).eq("brokerage_id", viewer.brokerageId).maybeSingle()
      if (error || !row) return { ok: false, code: "door_not_found" }
      const r = row as Row
      return call(cw, W, v(viewer), { act, target: target(r), record: { table, id: rid }, expectedVersion: over_?.expected ?? r.version, currentVersion: over_?.current ?? r.version, reason: "Correct the disclosure date to the signed date" },
        async (g: { expectedVersion: string }) => {
          const patch = table === "documents" ? { body: `corrected (${act})`, version: Number(g.expectedVersion) + 1 } : { status: act === "send_campaign" ? "sent" : "approved", version: Number(g.expectedVersion) + 1 }
          const { data, error: e } = await W.from(table).update(patch).eq("id", rid).eq("brokerage_id", viewer.brokerageId).eq("version", Number(g.expectedVersion)).select("id")
          return e ? { error: e.message } : { rows: ((data ?? []) as Row[]).length, result: data }
        })
    }
    const onDeal = (r: Row) => ({ kind: "deal", transactionId: r.transaction_id })
    const onAgent = (r: Row) => ({ kind: "agent_work", owner: { agentId: r.agent_id } })
    const doc = (x: string) => rowsOf(W, "documents").find((r) => r.id === x)!
    const ledger = () => rowsOf(W, "agent_action_ledger")
    const p = { a1: await door(CO2, "documents", DOC_A1, "correct_document", onDeal), camp: await door(CO2, "campaigns", CAMP_A1, "approve_campaign", onAgent), b1: await door(COB, "documents", DOC_B1, "amend_compliance_document", onDeal) }
    const l1 = ledger().find((r) => r.subject_id === DOC_A1)
    check("CANARY 4 POSITIVE — the compliance officer granted office 1 CORRECTS a document on an office-1 deal: written once (version 3 → 4), audited BEFORE the write and settled (compliance.document.correct, the officer, the record, the reason, executed / applied, keyed on the version); they APPROVE an office-1 agent's campaign; tenant B's officer (tenant grant) amends a tenant-B document",
      p.a1?.ok === true && doc(DOC_A1).version === 4 && /corrected/.test(doc(DOC_A1).body) && !!l1 && l1.action === "compliance.document.correct" && l1.actor_user_id === U_COA2 && l1.brokerage_id === BA
      && l1.status === "executed" && l1.outcome === "applied" && /v3$/.test(String(l1.idempotency_key)) && /disclosure/.test(String(l1.reason_detail))
      && p.camp?.ok === true && rowsOf(W, "campaigns").find((r) => r.id === CAMP_A1)!.status === "approved" && p.b1?.ok === true && doc(DOC_B1).version === 2, { p, l1 })
    const ledgerBefore = ledger().length
    const n = {
      otherOffice: await door(CO2, "documents", DOC_A2, "correct_document", onDeal), ungranted: await door(CO, "documents", DOC_A1, "correct_document", onDeal),
      reserved: await door(CO2, "documents", DOC_A1, "signed_contract_change", onDeal), funds: await door(CO2, "documents", DOC_A1, "funds", onDeal),
      stale: await door(CO2, "documents", DOC_A1, "correct_document", onDeal, { expected: 3 }),
      crossTenant: await call(fn(OV, "authorizeComplianceWrite"), W, v(COB), { act: "correct_document", target: { kind: "deal", transactionId: DA1 }, record: { table: "documents", id: DOC_A1 }, expectedVersion: 4, currentVersion: 4 }),
      forged: await call(fn(OV, "authorizeComplianceWrite"), W, { ...v(COB), brokerageId: BA }, { act: "correct_document", target: { kind: "deal", transactionId: DA1 }, record: { table: "documents", id: DOC_A1 }, expectedVersion: 4, currentVersion: 4 }),
    }
    check("CANARY 4 DENIED — the same officer is refused a document on an OFFICE-2 deal (outside_scope); an officer with NO recorded grant in a multi-office tenant is refused (outside_scope); signed-contract changes and funds are refused BY NAME (reserved_act); a stale version is refused (version_conflict); tenant B's officer never reaches tenant A's deal (not_found / not in this brokerage) — and none of these writes or audits anything",
      n.otherOffice?.code === "outside_scope" && n.ungranted?.code === "outside_scope" && n.reserved?.code === "reserved_act" && n.funds?.code === "reserved_act" && n.stale?.code === "version_conflict"
      && n.crossTenant?.code === "not_found" && n.forged?.ok === false && doc(DOC_A2).version === 1 && doc(DOC_A1).version === 4 && ledger().length === ledgerBefore, { n, ledger: ledger().length - ledgerBefore })
    // At most once, and a compare-and-set that matches nothing is never a success.
    const replay = await door(CO2, "documents", DOC_A1, "correct_document", onDeal, { expected: 3, current: 3 })
    const race = await door(CO2, "documents", DOC_A1, "correct_document", onDeal, { expected: 9, current: 9 })
    const raceRow = ledger().find((r) => /v9$/.test(String(r.idempotency_key)))
    check("CANARY 4 DENIED (replay, race) — the identical change replayed is NOT written twice (not_recorded: 'already recorded'); a write whose compare-and-set matches no row is a version_conflict and its audit row settles FAILED — never 'applied'",
      replay?.code === "not_recorded" && /already recorded/.test(String(replay.error)) && doc(DOC_A1).version === 4 && race?.code === "version_conflict" && raceRow?.status === "failed" && raceRow?.outcome === "version_conflict", { replay, race, raceRow })
    const writesBefore = W.writes.length
    const six = {
      agent: await door(AG1S, "campaigns", CAMP_A1, "approve_campaign", onAgent), owner: await door(OWN, "campaigns", CAMP_A2, "approve_campaign", onAgent),
      tc: await door(TC, "campaigns", CAMP_A2, "send_campaign", onAgent), unknownAct: await door(CO2, "campaigns", CAMP_A1, "approve_everything", onAgent),
    }
    // RULE MOVED BY THE OWNER (2026-12-28: "a compliance officer role should have grants to the brokerages marketing studio"). This
    // canary also refused the officer's approve of an OFFICE-2 agent's campaign (outside_scope). A campaign is marketing, and the role
    // now holds the brokerage's marketing (lib/auth/agent-work-oversight.ts placeInGrant, COMPLIANCE_MARKETING_ACTS); the grant still
    // decides every correction — CANARY 4 above proves that refusal on an office-2 deal's document.
    check("CANARY 6 DENIED — an agent, the owner and a coordinator cannot approve or send through the compliance door (not_compliance_seat — it is no bypass for another seat); an unnamed act is refused (unknown_act); NOTHING written or audited",
      six.agent?.code === "not_compliance_seat" && six.owner?.code === "not_compliance_seat" && six.tc?.code === "not_compliance_seat" && six.unknownAct?.code === "unknown_act"
      && rowsOf(W, "campaigns").find((r) => r.id === CAMP_A2)!.status === "pending_approval" && W.writes.length === writesBefore, six)
    check("CANARY 6 POSITIVE — the GRANTED compliance officer did approve the office-1 campaign above (the same door, the right seat and scope)", p.camp?.ok === true)
    const office2Camp = await door(CO2, "campaigns", CAMP_A2, "approve_campaign", onAgent)
    check("CANARY 6 (owner, 2026-12-28) — the same officer, whose grant names office 1 only, approves an OFFICE-2 agent's campaign: the brokerage's marketing is the compliance officer role's, and the recorded basis says so",
      office2Camp?.ok === true && /the brokerage's marketing/.test(String(office2Camp?.basis ?? JSON.stringify(office2Camp))), office2Camp)
  }

  // CANARIES 7 & 8 — platform staff: platform_role, reason, audit row, expiry, secrets masked (OC-7); a tenant seat is never staff.
  {
    const gateStaff = fn(SAG, "gateStaffAction"), begin = fn(SAG, "beginPrivilegedStaffAct"), live = fn(SAG, "privilegedStaffActLive"), mask = fn(SAG, "maskStaffSecret"), audit = fn(SAG, "auditStaffAction")
    const FIXED = new Date("2026-12-07T15:00:00.000Z"), at = (min: number) => new Date(FIXED.getTime() + min * 60_000)
    const SECRET = "sk_live_" + "Q".repeat(20) + "9a7Z"
    const asUser = async <R,>(uid: string | null, f: () => Promise<R>): Promise<R> => { G.__A0.authUser = uid ? { id: uid, email: null } : null; try { return await f() } finally { G.__A0.authUser = null } }
    const W = world()
    const r = await withWorld(W, () => asUser(U_STAFF, async () => {
      const gate = await call(gateStaff, "tenants")
      const act = await call(begin, gate, { action: "tenant.support_session", targetBrokerageId: BA, reason: "Ticket 4411 — the office billing page shows a blank invoice", minutes: 240, now: FIXED, details: { api_key: SECRET, note: `key ${SECRET}` } })
      const noted = await call(audit, gate, "tenant.note", BA, { client_secret: "abc123", n: 1 })
      return { gate, act, noted }
    }))
    const logRows = rowsOf(W, "superadmin_audit_log"), row = logRows.find((x) => x.action === "privileged:tenant.support_session")
    check("CANARY 7 POSITIVE — a platform_role staff seat begins a privileged act on a tenant: an audit row is written FIRST naming who, which tenant, what, WHY (the reason) and UNTIL WHEN (asked 240 min, capped at 60); the act is live at 59 min and expired at 61; the secret is masked in the row (by field and by shape) and shown to staff as its last four only",
      r.gate?.ok === true && r.gate.platformRole === "support" && r.act?.ok === true && r.act.act.expiresAt === at(60).toISOString() && !!row && row.actor_user_id === U_STAFF && row.target_id === BA
      && row.details?.reason === "Ticket 4411 — the office billing page shows a blank invoice" && row.details?.expires_at === at(60).toISOString() && row.details?.privileged === true
      && !JSON.stringify(logRows).includes(SECRET) && live?.(r.act.act, at(59)) === true && live?.(r.act.act, at(61)) === false
      && mask?.(SECRET) === "••••9a7Z" && mask?.("short") === "••••" && r.noted?.ok === true && !JSON.stringify(logRows).includes("abc123"), { r, row })
    const Wn = world(), Wr = world(undefined, { refuse: { superadmin_audit_log: "permission denied (fixture)" } })
    const n = {
      noReason: await withWorld(Wn, () => asUser(U_STAFF, async () => call(begin, await call(gateStaff, "tenants"), { action: "tenant.support_session", targetBrokerageId: BA, reason: "  ", now: FIXED }))),
      noTenant: await withWorld(Wn, () => asUser(U_STAFF, async () => call(begin, await call(gateStaff, "tenants"), { action: "tenant.support_session", targetBrokerageId: "", reason: "Ticket 4411 — blank invoice", now: FIXED }))),
      auditRefused: await withWorld(Wr, () => asUser(U_STAFF, async () => call(begin, await call(gateStaff, "tenants"), { action: "tenant.support_session", targetBrokerageId: BA, reason: "Ticket 4411 — blank invoice", now: FIXED }))),
      noteRefused: await withWorld(Wr, () => asUser(U_STAFF, async () => call(audit, await call(gateStaff, "tenants"), "tenant.note", BA, { n: 1 }))),
    }
    check("CANARY 7 DENIED — no privileged act begins without a written reason or a named tenant, and an audit row that cannot be written REFUSES the act (fail closed); a refused staff audit is REPORTED (ok: false), never silent; nothing is logged for the refused acts",
      n.noReason?.ok === false && n.noTenant?.ok === false && n.auditRefused?.ok === false && /not started/.test(String(n.auditRefused.error)) && n.noteRefused?.ok === false && rowsOf(Wn, "superadmin_audit_log").length === 0, n)
    const W8 = world()
    const e = {
      tenantAdmin: await withWorld(W8, () => asUser(U_TADMIN, async () => { const g = await call(gateStaff, "tenants"); return { g, act: await call(begin, g, { action: "tenant.support_session", targetBrokerageId: BA, reason: "Looking around the platform console", now: FIXED }) } })),
      owner: await withWorld(W8, () => asUser(U_OWNA, () => call(gateStaff, "tenants"))),
      legacySuperadmin: await withWorld(W8, () => asUser(U_STAFF_REV, () => call(gateStaff, "tenants"))),
      serviceAccount: await withWorld(W8, () => asUser(U_STAFF_SYS, () => call(gateStaff, "tenants"))),
      anonymous: await withWorld(W8, () => asUser(null, () => call(gateStaff, "tenants"))),
      blind: await withWorld(W8, () => asUser(U_STAFF, () => withRefused("users", () => call(gateStaff, "tenants")))),
    }
    check("CANARY 8 DENIED — a tenant admin and a broker owner (no platform_role) cannot open platform administration, and no privileged act begins for them; a legacy user_type='superadmin' row with no platform_role (a revoked staff grant) and a service account are not staff; no session is Unauthenticated; a staff row that cannot be READ refuses in words (never 'not staff, carry on') — and nothing is logged",
      e.tenantAdmin.g?.ok === false && /Forbidden/.test(String(e.tenantAdmin.g.error)) && e.tenantAdmin.act?.ok === false && e.owner?.ok === false && e.legacySuperadmin?.ok === false && e.serviceAccount?.ok === false
      && e.anonymous?.ok === false && e.blind?.ok === false && /could not be read/.test(String(e.blind.error)) && rowsOf(W8, "superadmin_audit_log").length === 0, e)
    check("CANARY 8 POSITIVE — the platform_role staff seat IS admitted to the same administration (control)", r.gate?.ok === true && r.act?.ok === true)
  }

  // CANARIES 9 & 10 — an assigned coordinator reads / writes only the Contacts, Listings and Deals assigned to them (OC-5).
  {
    const aw = fn(OV, "assertAssignedWork")
    const a = async (s: Seat, kind: string, rid: string) => call(aw, svc(), v(s), { kind, id: rid })
    const tcScope = await listOf(TC)
    const rows = async (table: string, scope: any, cols: Record<string, string>) => { if (!applyList || !scope) return ["absent"]; const { data, error } = await applyList(svc().from(table).select("id"), scope, cols); return error ? [`error ${error.message}`] : ((data ?? []) as Row[]).map((r) => r.id).sort() }
    const pos9 = { c1: await a(TC, "contact", C_A1), list: await rows("contacts", tcScope?.scope, { agent: "agent_id", record: "contact" }), canWrite: tcScope?.scope?.canWrite }
    check("CANARY 9 POSITIVE — the coordinator works the contact assigned to them (contacts.tc_user_id): the single-record door admits it, the list returns exactly it, and the scope may write",
      pos9.c1?.ok === true && sameSet(pos9.list as string[], [C_A1]) && pos9.canWrite === true, pos9)
    const neg9 = { c2: await a(TC, "contact", C_A2), c3: await a(TC, "contact", C_A3), cB: await a(TC, "contact", C_B1), tc2: await a(TC2, "contact", C_A1), agentSeat: await a(AG1S, "contact", C_A1),
      blind: await withRefused("contacts", () => a(TC, "contact", C_A1)), inList: inList?.(tcScope?.scope, { brokerageId: BA, record: { kind: "contact", id: C_A2 } }) }
    check("CANARY 9 DENIED — the coordinator is refused every contact not assigned to them (another agent's, a teamless agent's, tenant B's that names them), an unassigned coordinator (inactive coordinator row) is refused the assigned one, an agent seat is not an assignment seat, a refused read refuses (unreadable — never 'nothing assigned'), and the list excludes the unassigned contact",
      neg9.c2?.ok === false && neg9.c3?.ok === false && neg9.cB?.ok === false && neg9.tc2?.ok === false && neg9.agentSeat?.ok === false && neg9.blind?.ok === false && neg9.blind.unreadable === true && neg9.inList === false, neg9)
    const pos10 = { d1: await a(TC, "deal", DA1), dMix: await a(TC, "deal", DA_MIX), l1: await a(TC, "listing", LS_A1), deals: await rows("transactions", tcScope?.scope, { agent: "agent_id", record: "deal" }), listings: await rows("listings", tcScope?.scope, { record: "listing" }) }
    check("CANARY 10 POSITIVE — the coordinator reads the deal named for them (transactions.coordinator_id), the deal an assignment row gives them (crossed through transaction_coordinators.user_id), and the listing of an assigned deal — and the lists return exactly those",
      pos10.d1?.ok === true && pos10.dMix?.ok === true && pos10.l1?.ok === true && sameSet(pos10.deals as string[], [DA1, DA_MIX]) && sameSet(pos10.listings as string[], [LS_A1]), pos10)
    const neg10 = { d2: await a(TC, "deal", DA2), dNone: await a(TC, "deal", DA_NONE), dB: await a(TC, "deal", DB1), l2: await a(TC, "listing", LS_A2), lB: await a(TC, "listing", LS_B1), tc2_d2: await a(TC2, "deal", DA2),
      tcB: await a({ ...TC, brokerageId: BB }, "deal", DB1), blind: await withRefused("transaction_assignments", () => a(TC, "deal", DA_MIX)) }
    check("CANARY 10 DENIED — the coordinator is refused an unassigned deal, a deal with no agent, tenant B's deal an anomalous tenant-B assignment row names them on, an unassigned listing and tenant B's listing; the coordinator whose row is INACTIVE is refused the deal it names; naming tenant B as the session tenant is refused (not a seat there); a refused assignment read refuses",
      Object.values(neg10).every((x: any) => x?.ok === false) && neg10.blind.unreadable === true, neg10)
  }

  // CANARY 11 — a human ISA sees the Contacts assigned to them only (OC-5; contacts.isa_user_id is m1350, owner-held).
  {
    const isaScope = await listOf(ISA)
    const list = isaScope?.ok && applyList ? await (async () => { const { data, error } = await applyList(svc().from("contacts").select("id"), isaScope.scope, { agent: "agent_id", record: "contact" }); return error ? [`error ${error.message}`] : ((data ?? []) as Row[]).map((r) => r.id).sort() })() : ["absent"]
    const pos = { c2: await call(fn(OV, "assertAssignedWork"), svc(), v(ISA), { kind: "contact", id: C_A2 }), list }
    check("CANARY 11 POSITIVE — the human ISA sees the contact assigned to them (and only it) once contacts.isa_user_id is recorded",
      pos.c2?.ok === true && sameSet(list as string[], [C_A2]), pos)
    const live = world(undefined, { missingColumns: { contacts: ["isa_user_id"] } })
    const neg = {
      c1: await call(fn(OV, "assertAssignedWork"), svc(), v(ISA), { kind: "contact", id: C_A1 }), cB: await call(fn(OV, "assertAssignedWork"), svc(), v(ISA), { kind: "contact", id: C_B1 }),
      deal: await call(fn(OV, "assertAssignedWork"), svc(), v(ISA), { kind: "deal", id: DA1 }),
      liveShape: await call(fn(OV, "resolveAssignedWork"), live, v(ISA)), liveList: await listOf(ISA, live),
    }
    check("CANARY 11 DENIED — the ISA is refused another contact, tenant B's contact that names them, and any deal (no ISA deal assignment exists); on the LIVE schema today (no isa_user_id column — m1350 owner-held) the ISA is REFUSED in words that say why, never shown a tenant-wide or silently empty list",
      neg.c1?.ok === false && neg.cB?.ok === false && neg.deal?.ok === false && neg.liveShape?.ok === false && /not recorded yet/.test(String(neg.liveShape.error)) && neg.liveList?.ok === false, neg)
  }

  // CANARIES 12 & 13 — the agent keyed on users.id edits their OWN contact; another agent cannot; the id classes never mix (OC-6).
  {
    const own = fn(OV, "assertAgentOwnsContact")
    const o = async (s: Seat, cid: string, db: unknown = svc()) => call(own, db, { userId: s.userId, brokerageId: s.brokerageId }, cid)
    const pos = { a1: await o(AG1S, C_A1), a2: await o(AG2S, C_A2), a3: await o(AG3S, C_A3), b1: await o(AGB, C_B1) }
    check("CANARY 12 POSITIVE — each agent (their users.id, crossed through agents.user_id) owns their OWN contact, in both tenants, and the answer names their agents id",
      pos.a1?.ok === true && pos.a1.agentId === AGA1 && pos.a2?.ok === true && pos.a3?.ok === true && pos.b1?.ok === true && pos.b1.agentId === AGB1, pos)
    // A same-string cross-class collision: an agents row whose id EQUALS agent 2's users.id, belonging to agent 3, owning C_COLL.
    const coll = world((s) => { s.agents.push({ id: U_AGA2, user_id: U_AGA3, brokerage_id: BA, team_id: null, location_id: LA1, is_active: true }); s.contacts.push({ id: C_COLL, brokerage_id: BA, agent_id: U_AGA2, tc_user_id: null, isa_user_id: null }) })
    const c = { a2: await o(AG2S, C_COLL, coll), a3: await o(AG3S, C_COLL, coll) }
    check("CANARY 12 (id classes) — a contact whose agents.id is the SAME STRING as agent 2's users.id is agent 3's (the agents row's person), never agent 2's: the users.id is never compared to an agents.id",
      c.a2?.ok === false && c.a3?.ok === true && c.a3.agentId === U_AGA2, c)
    const naive = (cid: string, uid: string) => rowsOf(coll, "contacts").find((r) => r.id === cid)?.agent_id === uid
    check("POSITIVE CONTROL — a naive users.id = agent_id comparison WOULD admit agent 2 to that contact (the defect the canary hunts)", naive(C_COLL, U_AGA2) === true)
    const neg = { a2_c1: await o(AG2S, C_A1), a1_c2: await o(AG1S, C_A2), b_c1: await o(AGB, C_A1), forged: await o({ ...AGB, brokerageId: BA }, C_A1), lead: await o(LEAD1, C_A2), blind: await withRefused("agents", () => o(AG1S, C_A1)) }
    check("CANARY 13 DENIED — another agent cannot act on the contact (both directions), tenant B's agent cannot (not found in their brokerage; naming tenant A does not admit them), the owner-check is not a lead's or admin's door, and a refused agents read refuses (unreadable)",
      Object.values(neg).every((x: any) => x?.ok === false) && /not your contact/.test(String(neg.a2_c1.error)) && neg.blind.unreadable === true, neg)
  }

  // CANARY 58 — the authorized owner has tenant-wide Command Center oversight; the office broker is restricted.
  {
    const egress = fn(EG, "resolveEgressScopeForViewer")
    const e = async (s: Seat) => call(egress, svc(), { userType: s.userType, userId: s.userId, brokerageId: s.brokerageId })
    const pos = { grant: await e(OWN), record: await e(OWNR), bOwner: await e(OWNB) }
    check("CANARY 58 POSITIVE — the Command Center scope (lib/kernel/egress-scope.ts resolveEgressScopeForViewer) of the owner with the grant, the owner of RECORD (no grant yet) and tenant B's owner is the whole brokerage, every location",
      Object.values(pos).every((x: any) => x?.scope?.kind === "brokerage" && x.scope.seesAllLocations === true && x.refusal === null), pos)
    const neg = { brk1: await e(BRK1), brk2: await e(BRK2), claim: await e(OWN_NG), recInB: await e({ ...OWNR, brokerageId: BB }) }
    check("CANARY 58 DENIED — the office brokers' Command Center is THEIR office only (office 1 / office 2, never all locations); an owner CLAIM is narrowed to own work; tenant A's owner of record gets nothing of tenant B",
      neg.brk1?.scope?.kind === "location" && neg.brk1.scope.seesAllLocations === false && sameSet(neg.brk1.scope.locationIds ?? [neg.brk1.scope.locationId], [LA1]) && neg.brk2?.scope?.kind === "location" && sameSet(neg.brk2.scope.locationIds ?? [neg.brk2.scope.locationId], [LA2])
      && neg.claim?.scope?.kind === "agent" && neg.recInB?.scope?.kind === "agent" && neg.recInB.refusal !== null, neg)
  }

  // ═══ §6 — THE ASSIGNMENT DOOR (integrator, CLAUDE.md §1 rule 2: contacts.tc_user_id had five readers and no writer) ═════════
  // Driven through the REAL "use server" export with the SESSION seam (lib/identity/get-agent-context), each write in its OWN
  // database (the read world above stays write-free). At base the export does not exist: every check below is red there.
  section("§6 · contactHelperAssignmentAction — the ONE writer of contacts.tc_user_id / isa_user_id (app/actions/contact-reassignment.ts)")
  {
    const CR = await load("app/actions/contact-reassignment.ts")
    const door = fn(CR, "contactHelperAssignmentAction"), assigned = fn(OV, "resolveAssignedWork")
    check("§6 the door is an export of the EXISTING contact-assignment action file (no new module)", !!door && !CR.__err, CR.__err ?? Object.keys(CR ?? {}))
    const U_TCB = id("b", 9)
    const fresh = (opts: Record<string, unknown> = {}) => world((s) => { s.users.push({ id: U_TCB, brokerage_id: BB, user_type: "tc", location_id: null, team_id: null, platform_role: null }) }, opts)
    const agentsIdOf: Record<string, string> = { [U_AGA1]: AGA1, [U_AGA2]: AGA2, [U_AGA3]: AGA3, [U_LEADA1]: AGA_L1, [U_LEADA2]: AGA_L2, [U_BRKA1]: AGA_BRK1, [U_AGB1]: AGB1 }
    const as = (s: Seat, extra: Record<string, unknown> = {}) => { G.__A0.session = { userId: s.userId, agentId: agentsIdOf[s.userId] ?? null, brokerageId: s.brokerageId, teamId: null, userType: s.userType, role: s.userType, isAuthenticated: true, ...extra } }
    const run = async (w: MemClient, s: Seat | null, input: unknown, extra: Record<string, unknown> = {}): Promise<any> =>
      withWorld(w, async () => { if (s) as(s, extra); else G.__A0.session = null; try { return await call(door, input) } finally { G.__A0.session = null } })
    const contactRow = (w: MemClient, cid: string) => rowsOf(w, "contacts").find((r) => r.id === cid) ?? {}
    const ledger = (w: MemClient, status?: string) => rowsOf(w, "agent_action_ledger").filter((r) => String(r.action).startsWith("contact.assignment.") && (!status || r.status === status))
    const assignedTo = async (w: MemClient, s: Seat) => { const r = await call(assigned, w, v(s)); return r?.ok ? (r.scope.contactIds as string[]) : [`refused: ${r?.error ?? "absent"}`] }
    const setTc = (cid: string, to: string | null) => ({ contactId: cid, set: { seat: "tc", assigneeUserId: to } })
    const setIsa = (cid: string, to: string | null) => ({ contactId: cid, set: { seat: "isa", assigneeUserId: to } }); // the semicolon is load-bearing: without it tsc reads `({ … })` + the block below as an arrow function missing its `=>` (TS1003/TS1005)

    // P1 — the round trip: the contact's OWN agent assigns a coordinator → the coordinator's assignments include it → clear → not.
    {
      const w = fresh()
      const before = await assignedTo(w, TC)
      const a = await run(w, AG3S, setTc(C_A3, U_TCA))
      const during = await assignedTo(w, TC)
      const ledA = ledger(w, "executed").map((r) => ({ action: r.action, actor: r.actor_user_id, subject: r.subject_id, detail: r.detail, why: r.reason_detail }))
      const cl = await run(w, AG3S, setTc(C_A3, null))
      const after = await assignedTo(w, TC)
      check("§6 P1 ROUND TRIP — agent 3 (their users.id owns the contact) assigns coordinator U_TCA to C_A3 → resolveAssignedWork(coordinator) now includes C_A3; clearing it → it does not; the row says so at each step",
        a?.ok === true && a.changed === true && !before.includes(C_A3) && during.includes(C_A3) && during.includes(C_A1) && cl?.ok === true && !after.includes(C_A3) && after.includes(C_A1) && contactRow(w, C_A3).tc_user_id === null,
        { a, before, during, cl, after })
      check("§6 P1 EVIDENCE — each change is ONE executed action-ledger row: who (the agent's users.id), the contact, from → to, and which rule admitted them",
        ledA.length === 1 && ledA[0].action === "contact.assignment.coordinator" && ledA[0].actor === U_AGA3 && ledA[0].subject === C_A3 && (ledA[0].detail as any)?.to === U_TCA && (ledA[0].detail as any)?.from === null
        && /contact's own agent/.test(String((ledA[0].detail as any)?.admitted_by)) && ledger(w, "executed").length === 2, ledA)
      const again = await run(w, AG3S, setTc(C_A3, null))
      check("§6 P1 an assignment that already says so writes nothing and says so (changed: false, no second ledger row)", again?.ok === true && again.changed === false && ledger(w).length === 2, again)
    }
    // P2 — the admin tiers in reach: the owner (tenant-wide), the office-1 broker for an office-1 agent's contact, the team-1 lead for a team-1 agent's.
    {
      const w = fresh()
      const own = await run(w, OWN, setTc(C_A2, U_TCA)), brk = await run(w, BRK1, setTc(C_A3, U_TCA)), lead = await run(w, LEAD1, setTc(C_A1, U_TCA2))
      check("§6 P2 ADMIN TIERS — the owner with the leadership grant (C_A2, office 2), the office-1 broker (agent 3's C_A3, office 1) and the team-1 lead (agent 1's C_A1, team 1) each assign a coordinator",
        own?.ok === true && brk?.ok === true && lead?.ok === true && contactRow(w, C_A2).tc_user_id === U_TCA && contactRow(w, C_A3).tc_user_id === U_TCA && contactRow(w, C_A1).tc_user_id === U_TCA2 && ledger(w, "executed").length === 3, { own, brk, lead })
      const read = await run(w, AG3S, { contactId: C_A3 })
      check("§6 P2 READ — the same gate answers the current helpers and the choices: the tenant's coordinators only (users.id), and — with the ISA column recorded — its ISA seats",
        read?.ok === true && read.coordinatorUserId === U_TCA && sameSet(read.coordinators.map((c: any) => c.userId), [U_TCA, U_TCA2]) && read.isaRecorded === true && sameSet(read.isas.map((c: any) => c.userId), [U_ISAA]), read)
    }
    // P3 — the human ISA, once OWNER SQL m1350 is applied (this world carries contacts.isa_user_id).
    {
      const w = fresh()
      const a = await run(w, AG3S, setIsa(C_A3, U_ISAA))
      const during = await assignedTo(w, ISA)
      const cl = await run(w, AG3S, setIsa(C_A3, null))
      const after = await assignedTo(w, ISA)
      check("§6 P3 ISA ROUND TRIP (m1350 applied) — agent 3 assigns the human ISA to C_A3 → resolveAssignedWork(ISA) includes it beside C_A2; clear → only C_A2",
        a?.ok === true && sameSet(during, [C_A2, C_A3]) && cl?.ok === true && sameSet(after, [C_A2]) && ledger(w, "executed").filter((r) => r.action === "contact.assignment.isa").length === 2, { a, during, cl, after })
    }
    // DENIED — each refused in words; the contact row unchanged; no executed ledger row.
    {
      const w = fresh()
      const before = JSON.stringify(rowsOf(w, "contacts"))
      const d = {
        nobody: await run(w, null, setTc(C_A3, U_TCA)),
        otherTenantsContact: await run(w, AG3S, setTc(C_B1, U_TCA)),
        tenantBSeatNamesA: await run(w, AGB, setTc(C_A3, U_TCB)),
        anotherAgentsContact: await run(w, AG2S, setTc(C_A3, U_TCA)),
        anotherAgentsRead: await run(w, AG2S, { contactId: C_A3 }),
        assigneeOtherBrokerage: await run(w, AG3S, setTc(C_A3, U_TCB)),
        assigneeNotCoordinator: await run(w, AG3S, setTc(C_A3, U_AGA1)),
        coordinatorAsIsa: await run(w, AG3S, setIsa(C_A3, U_TCA)),
        agentsIdNotUsersId: await run(w, AG3S, setTc(C_A3, AGA1)),
        coordinatorSelf: await run(w, TC, setTc(C_A3, U_TCA)),
        isaSelf: await run(w, ISA, setIsa(C_A3, U_ISAA)),
        compliance: await run(w, CO, setTc(C_A3, U_TCA)),
        office2Broker: await run(w, BRK2, setTc(C_A3, U_TCA)),
        team2Lead: await run(w, LEAD2, setTc(C_A1, U_TCA)),
        readOnlyImpersonation: await run(w, OWN, setTc(C_A3, U_TCA), { isImpersonating: true, impersonationMode: "read_only" }),
      }
      const words: Record<string, RegExp> = {
        nobody: /Not authenticated/, otherTenantsContact: /not found in your brokerage/, tenantBSeatNamesA: /not found in your brokerage/,
        anotherAgentsContact: /agent or a brokerage admin/, anotherAgentsRead: /agent or a brokerage admin/, assigneeOtherBrokerage: /not a seat in your brokerage/,
        assigneeNotCoordinator: /not a transaction coordinator/, coordinatorAsIsa: /not an inside sales \(ISA\) seat/, agentsIdNotUsersId: /not a seat in your brokerage/,
        coordinatorSelf: /coordinator or ISA works the contacts assigned to them/, isaSelf: /coordinator or ISA works the contacts assigned to them/,
        compliance: /compliance officer reads every contact but assigns no one/, office2Broker: /office outside your assignment/, team2Lead: /another team/,
        readOnlyImpersonation: /read-only impersonation changes nothing/,
      }
      const wrong = Object.entries(d).filter(([k, r]) => !(r?.ok === false && words[k].test(String(r.error)))).map(([k, r]) => ({ k, r }))
      check("§6 D1–D5 DENIED — no session; another tenant's contact (both directions); another agent's contact (write and read); an assignee from another brokerage, not a coordinator / not an ISA, or an agents.id; a coordinator or ISA assigning (themselves included); the compliance officer; an office broker / team lead outside reach; a read-only impersonation — each refused in its own words",
        wrong.length === 0, wrong)
      check("§6 D1–D5 …and NOTHING was written: every contact row unchanged, no executed ledger row", JSON.stringify(rowsOf(w, "contacts")) === before && ledger(w, "executed").length === 0, ledger(w))
    }
    // D6 — a zero-row update is a refusal nobody would otherwise be told about.
    {
      const w = fresh()
      G.__A0.zeroRowUpdate = true
      let z: any
      try { z = await run(w, AG3S, setTc(C_A3, U_TCA)) } finally { G.__A0.zeroRowUpdate = false }
      check("§6 D6 ZERO-ROW UPDATE — the update resolves { data: [], error: null } (byte-identical to success): the door COUNTS it, refuses in words, and the ledger row is settled failed, never executed",
        z?.ok === false && /nothing was changed/.test(String(z.error)) && contactRow(w, C_A3).tc_user_id === null && ledger(w, "executed").length === 0 && ledger(w, "failed").length === 1, { z, ledger: ledger(w) })
    }
    // D7 — the LIVE schema today: no contacts.isa_user_id (OWNER SQL m1350 owner-held). Reads 42703, the write PGRST204.
    {
      const w = fresh({ missingColumns: { contacts: ["isa_user_id"] } })
      G.__A0.isaWriteAbsent = true; G.__A0.pgrst204Writes = 0
      let isa: any, read: any, tc: any, ledIsa: Row[] = []
      try {
        isa = await run(w, AG3S, setIsa(C_A3, U_ISAA))
        ledIsa = ledger(w).map((r) => ({ action: r.action, status: r.status, outcome: r.outcome, error: r.error }))
        read = await run(w, AG3S, { contactId: C_A3 })
        tc = await run(w, AG3S, setTc(C_A3, U_TCA))
      } finally { G.__A0.isaWriteAbsent = false }
      check("§6 D7 ISA BEFORE m1350 — the write naming contacts.isa_user_id is refused ENTIRELY by PostgREST (PGRST204, simulated): the door reads it and answers in words, never success; the ledger row is settled failed",
        isa?.ok === false && /ISA assignment is not recorded yet in this workspace — owner action pending/.test(String(isa.error)) && G.__A0.pgrst204Writes === 1
        && ledIsa.length === 1 && ledIsa[0].action === "contact.assignment.isa" && ledIsa[0].status === "failed" && ledIsa[0].outcome === "isa_column_not_recorded",
        { writes: G.__A0.pgrst204Writes, ledIsa, isa: isa?.error })
      check("§6 D7 ISA PROBE — the read's ONE isolated probe (42703) reports isaRecorded: false and offers NO ISA choice (no inert control), while the coordinator choice works today",
        read?.ok === true && read.isaRecorded === false && read.isas.length === 0 && read.isaUserId === null && sameSet(read.coordinators.map((c: any) => c.userId), [U_TCA, U_TCA2]) && tc?.ok === true && contactRow(w, C_A3).tc_user_id === U_TCA, { read, tc })
    }
    // SOURCE — the tenant is the SESSION's, every read pinned; the seat spelling is the ONE resolver's.
    {
      const src = stripComments(raw("app/actions/contact-reassignment.ts"))
      const i = src.search(/export\s+async\s+function\s+contactHelperAssignmentAction\b/)
      const body = i < 0 ? "" : src.slice(i, (() => { const j = src.indexOf("\nexport ", i + 10); return j < 0 ? undefined : j })())
      const chains = (s: string) => { const lines = s.split("\n"); const out: string[] = []; lines.forEach((l, k) => { if (!/\.from\(/.test(l)) return; let c = l; for (let n = k + 1; n < lines.length && /^\s*\./.test(lines[n]); n++) c += lines[n]; out.push(c) }); return out }
      const unpinned = (s: string) => chains(s).filter((c) => !/\.eq\(\s*"brokerage_id"\s*,\s*B\s*\)/.test(c))
      const signature = body.slice(0, body.indexOf("): Promise<"))
      check(`§6 SOURCE — every .from( in the door is pinned to the SESSION tenant B = ctx.brokerageId (${chains(body).length} judged of ${(body.match(/\.from\(/g) ?? []).length}); the input carries no tenant; the seat spelling is assignedSeatOf (no restated role list)`,
        chains(body).length > 0 && chains(body).length === (body.match(/\.from\(/g) ?? []).length && unpinned(body).length === 0 && /const B = ctx\.brokerageId/.test(body) && !/brokerage/i.test(signature) && /assignedSeatOf\(/.test(body) && !/\[\s*"tc"\s*,/.test(body),
        { unpinned: unpinned(body), signature })
      check("§6 POSITIVE CONTROL — the pin finder recognises an unpinned multi-line chain", unpinned(`const { data } = await svc\n  .from("users")\n  .select("id")\n  .eq("id", to)`).length === 1)
    }
  }

  // ═══ §7 — OC-4 CORRECTIONS (coordinator pass 3) and lane A3's OC-5 claim ═══════════════════════════════════════════════════
  // Owner: "compliance needs to also have write capabilities to fix". Lanes A3 (a contact record) and A2 (a deal's stage) could
  // not build their doors: COMPLIANCE_WRITE_ACTIONS had no act for either. Two acts join the ONE vocabulary and both doors go
  // through withComplianceWrite. Every case runs in its OWN database (the read world above stays write-free). At base the acts
  // do not exist: the kernel refuses them as unknown_act, leaves no audit row, and the doors take the old paths.
  section("§7 · correct_contact_record and move_controlled_stage through withComplianceWrite — and their two doors (updateContact, advanceTransactionStage)")
  {
    const V0 = "2026-12-01T00:00:00.000Z", VSTALE = "2026-11-30T00:00:00.000Z", V1 = "2026-12-02T00:00:00.000Z"
    const WHY = "The buyer's legal first name is misspelled on the record", MOVE_WHY = "Lender confirmed clear to close in writing"
    const ENGLISH = (s: unknown) => typeof s === "string" && s.length > 0 && !/\b[a-z]+_[a-z_]+\b/.test(s) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)
    const cw = fn(OV, "withComplianceWrite")
    const fresh = (mut?: (s: Record<string, Row[]>) => void) => world((s) => {
      for (const c of s.contacts) Object.assign(c, { updated_at: V0, deleted_at: null, first_name: "Avery", last_name: "One", email: "one@example.test", tcpa_consent: false, sms_opt_out: true, location_id: null, team_id: null })
      for (const d of s.transactions) Object.assign(d, { updated_at: V0 })
      s.transaction_compliance_log = []; s.transaction_milestones = []; s.lifecycle_events = []
      mut?.(s)
    })
    /** Deal A1 carries its contract date and compliance pass (the prerequisites CLOSING_PREP asks); `failing` adds a FAILED blocking check. */
    const cleared = (s: Record<string, Row[]>) => { const d = s.transactions.find((x) => x.id === DA1)!; d.compliance_passed_at = "2026-01-02T00:00:00.000Z"; d.contract_date = "2026-01-01" }
    const failing = (s: Record<string, Row[]>) => { cleared(s); s.transaction_compliance_log.push({ id: id("9", 41), brokerage_id: BA, transaction_id: DA1, check_type: "property_disclosure", check_label: "Property Disclosure Signed", status: "fail", is_blocking: true, created_at: "2026-01-01T00:00:00.000Z" }) }
    const audit = (w: MemClient, action: string, from = 0) => [...rowsOf(w, "agent_action_ledger"), ...rowsOf(w, "action_ledger")].slice(from).filter((r) => r.action === action)
    const ledgerLen = (w: MemClient) => rowsOf(w, "agent_action_ledger").length + rowsOf(w, "action_ledger").length
    const contactOf = (w: MemClient, cid: string) => rowsOf(w, "contacts").find((r) => r.id === cid)!
    const dealOf = (w: MemClient, did: string) => rowsOf(w, "transactions").find((r) => r.id === did)!
    const wroteTo = (w: MemClient, t: string, from: number) => w.writes.slice(from).filter((x) => x.table === t && String(x.op) !== "select").length

    // K — the kernel act, driven with a compare-and-set write of each door's shape.
    const fixContact = (w: MemClient, s: Seat, cid: string, o: { patch?: Record<string, unknown>; reason?: string | null; expected?: string | null } = {}): Promise<any> => withWorld(w, async () => {
      const patch = o.patch ?? { first_name: "Averie" }
      const { data: row } = await w.from("contacts").select("id, updated_at").eq("id", cid).eq("brokerage_id", s.brokerageId).maybeSingle()
      return call(cw, w, v(s), {
        act: "correct_contact_record", target: { kind: "contact", contactId: cid }, record: { table: "contacts", id: cid },
        expectedVersion: o.expected === undefined ? V0 : o.expected, currentVersion: (row as Row | null)?.updated_at ?? null,
        reason: o.reason === undefined ? WHY : o.reason, fields: Object.keys(patch),
      }, async (g: { expectedVersion: string }) => {
        const { data, error } = await w.from("contacts").update({ ...patch, updated_at: V1 }).eq("id", cid).eq("brokerage_id", s.brokerageId).eq("updated_at", g.expectedVersion).select("id")
        return error ? { error: error.message } : { rows: ((data ?? []) as Row[]).length, result: data }
      })
    })
    {
      const w = fresh()
      const a = await fixContact(w, CO2, C_A1), b = await fixContact(w, COB, C_B1)
      const row = audit(w, "compliance.contact.correct").find((r) => r.subject_id === C_A1)
      check("§7 K1 POSITIVE — correct_contact_record ('compliance.contact.correct'): the officer granted office 1 corrects an office-1 contact's first name — written once (V0 → V1), ONE executed audit row naming the officer, the contact, the field and the reason; tenant B's officer (tenant grant) corrects a tenant-B contact",
        a?.ok === true && contactOf(w, C_A1).first_name === "Averie" && contactOf(w, C_A1).updated_at === V1 && !!row && row.status === "executed" && row.actor_user_id === U_COA2 && row.brokerage_id === BA
        && JSON.stringify((row.detail as Row | undefined)?.fields) === JSON.stringify(["first_name"]) && /misspelled/.test(String(row.reason_detail)) && b?.ok === true && contactOf(w, C_B1).first_name === "Averie", { a, b, row })
    }
    {
      const w = fresh()
      const before = JSON.stringify(rowsOf(w, "contacts"))
      const got: Record<string, { r: any; rows: Row[] }> = {}
      const one = async (k: string, p: () => Promise<any>) => { const n = ledgerLen(w); const r = await p(); got[k] = { r, rows: audit(w, "compliance.contact.correct", n) } }
      await one("otherTenant", () => fixContact(w, COB, C_A1))
      await one("outsideGrant", () => fixContact(w, CO2, C_A2))
      await one("noGrant", () => fixContact(w, CO, C_A1))
      await one("noReason", () => fixContact(w, CO2, C_A1, { reason: "   " }))
      await one("stale", () => fixContact(w, CO2, C_A1, { expected: VSTALE }))
      await one("noVersion", () => fixContact(w, CO2, C_A1, { expected: null }))
      await one("agent", () => fixContact(w, CO2, C_A1, { patch: { agent_id: AGA2 } }))
      await one("assignment", () => fixContact(w, CO2, C_A1, { patch: { first_name: "Averie", tc_user_id: U_TCA } }))
      await one("consent", () => fixContact(w, CO2, C_A1, { patch: { tcpa_consent: true } }))
      await one("optOut", () => fixContact(w, CO2, C_A1, { patch: { sms_opt_out: false } }))
      await one("commission", () => fixContact(w, CO2, C_A1, { patch: { commission_rate: 0.03 } }))
      await one("nothingNamed", () => fixContact(w, CO2, C_A1, { patch: {} }))
      await one("notOfficer", () => fixContact(w, AG1S, C_A1))
      const want: Record<string, [string, string, string]> = {
        otherTenant: ["not_found", U_COB, BB], outsideGrant: ["outside_scope", U_COA2, BA], noGrant: ["outside_scope", U_COA, BA], noReason: ["reason_missing", U_COA2, BA],
        stale: ["version_conflict", U_COA2, BA], noVersion: ["version_missing", U_COA2, BA], agent: ["field_not_correctable", U_COA2, BA], assignment: ["field_not_correctable", U_COA2, BA],
        consent: ["field_not_correctable", U_COA2, BA], optOut: ["field_not_correctable", U_COA2, BA], commission: ["field_not_correctable", U_COA2, BA], nothingNamed: ["field_not_correctable", U_COA2, BA],
        notOfficer: ["not_compliance_seat", U_AGA1, BA],
      }
      const wrong = Object.entries(want).filter(([k, [code, actor, tenant]]) => {
        const g = got[k], r0 = g?.rows?.[0]
        return !(g?.r?.ok === false && g.r.code === code && ENGLISH(g.r.error) && g.rows.length === 1 && r0.status === "failed" && r0.outcome === code && r0.actor_user_id === actor && r0.brokerage_id === tenant
          && r0.subject_id === (k === "outsideGrant" ? C_A2 : C_A1))
      }).map(([k]) => ({ k, code: got[k]?.r?.code, error: got[k]?.r?.error, rows: got[k]?.rows?.map((r) => ({ status: r.status, outcome: r.outcome, actor: r.actor_user_id })) }))
      check("§7 K2 DENIED — another tenant's officer (not_found); an officer outside their office grant, and one with no grant in a multi-office tenant (outside_scope); no reason; a stale version; no version; a field outside the act's list — the agent, an assignment, a consent flag (a correction never grants consent), an opt-out, a commission term, or nothing named; a seat that is not compliance — each refused in plain English, the contact rows UNCHANGED, and each refusal leaves exactly ONE failed compliance.contact.correct audit row (who, which contact, why refused)",
        wrong.length === 0 && JSON.stringify(rowsOf(w, "contacts")) === before, wrong)
    }
    {
      const w = fresh()
      const move = (s: Seat, did: string, blockedBy: string[]): Promise<any> => withWorld(w, () => call(cw, w, v(s), {
        act: "move_controlled_stage", target: { kind: "deal", transactionId: did }, record: { table: "transactions", id: did },
        expectedVersion: V0, currentVersion: dealOf(w, did).updated_at, reason: MOVE_WHY, fields: ["stage", "status"], blockedBy,
      }, async (g: { expectedVersion: string }) => {
        const { data, error } = await w.from("transactions").update({ stage: "CLOSING_PREP", updated_at: V1 }).eq("id", did).eq("brokerage_id", s.brokerageId).eq("updated_at", g.expectedVersion).select("id")
        return error ? { error: error.message } : { rows: ((data ?? []) as Row[]).length, result: null }
      }))
      const held = await move(CO2, DA1, ["Compliance failed: Property Disclosure Signed"])
      const heldStage = dealOf(w, DA1).stage, heldRows = audit(w, "compliance.stage.move")
      const far = await move(CO2, DA2, ["Compliance failed: Property Disclosure Signed"])
      check("§7 K3 DENIED — move_controlled_stage ('compliance.stage.move') NEVER passes a gate of the deal's own: a failed blocking compliance check holds it (blocked, the check named), the deal unmoved, ONE failed audit row; an officer outside their grant is refused for SCOPE (outside_scope) and is never shown the deal's gates",
        held?.code === "blocked" && /Property Disclosure Signed/.test(String(held.error)) && heldStage === "UNDER_CONTRACT" && heldRows.length === 1 && heldRows[0].status === "failed" && heldRows[0].outcome === "blocked"
        && far?.code === "outside_scope" && !/Property Disclosure/.test(String(far.error)) && dealOf(w, DA2).stage === "UNDER_CONTRACT", { held, far, heldRows })
      const ok = await move(CO2, DA1, [])
      check("§7 K3 POSITIVE CONTROL — the same officer on the same deal with nothing holding it: moved once, ONE executed compliance.stage.move row",
        ok?.ok === true && dealOf(w, DA1).stage === "CLOSING_PREP" && audit(w, "compliance.stage.move").filter((r) => r.status === "executed").length === 1, { ok })
    }

    // D — the two doors, driven through the REAL "use server" exports with the SESSION seams (getAgentContext, createClient).
    const CT = await load("app/actions/contacts.ts"), TSM = await load("app/actions/transaction-stage-machine.ts")
    const upd = fn(CT, "updateContact"), adv = fn(TSM, "advanceTransactionStage")
    check("§7 the two doors load (app/actions/contacts.ts updateContact, app/actions/transaction-stage-machine.ts advanceTransactionStage)", !!upd && !!adv, { ct: CT.__err, tsm: TSM.__err })
    const agentOf: Record<string, string> = { [U_AGA1]: AGA1, [U_BRKA1]: AGA_BRK1 }
    const signedIn = async <R,>(w: MemClient, s: Seat, f: () => Promise<R>): Promise<R> => withWorld(w, async () => {
      G.__A0.session = { userId: s.userId, agentId: agentOf[s.userId] ?? null, brokerageId: s.brokerageId, teamId: null, userType: s.userType, role: s.userType, isAuthenticated: true }
      G.__A0.authUser = { id: s.userId, email: null }
      try { return await f() } finally { G.__A0.session = null; G.__A0.authUser = null }
    })
    {
      const w = fresh()
      const before = JSON.stringify(rowsOf(w, "contacts"))
      const fix = (s: Seat, cid: string, updates: Record<string, unknown>, corr?: Record<string, unknown>) => signedIn(w, s, () => call(upd, cid, updates, corr))
      const got: Record<string, { r: any; rows: Row[]; wrote: number }> = {}
      const one = async (k: string, p: () => Promise<any>) => { const n = ledgerLen(w), m = w.writes.length; const r = await p(); got[k] = { r, rows: audit(w, "compliance.contact.correct", n), wrote: wroteTo(w, "contacts", m) } }
      const C = { expectedVersion: V0, reason: WHY }
      await one("consent", () => fix(CO2, C_A1, { tcpa_consent: true }, C))
      await one("pipeline", () => fix(CO2, C_A1, { buyer_stage: "BUYER_UNDER_CONTRACT" }, C))
      await one("noReason", () => fix(CO2, C_A1, { first_name: "Averie" }, { expectedVersion: V0 }))
      await one("todaysCall", () => fix(CO2, C_A1, { preferred_language: "es" }))
      await one("stale", () => fix(CO2, C_A1, { first_name: "Averie" }, { expectedVersion: VSTALE, reason: WHY }))
      await one("outsideGrant", () => fix(CO2, C_A2, { first_name: "Blake" }, C))
      await one("noGrant", () => fix(CO, C_A1, { first_name: "Averie" }, C))
      await one("otherTenant", () => fix(COB, C_A1, { first_name: "Averie" }, C))
      const want: Record<string, string> = { consent: "field_not_correctable", pipeline: "field_not_correctable", noReason: "reason_missing", todaysCall: "reason_missing", stale: "version_conflict", outsideGrant: "outside_scope", noGrant: "outside_scope", otherTenant: "not_found" }
      const wrong = Object.entries(want).filter(([k, code]) => { const g = got[k]; return !(g?.r?.success === false && ENGLISH(g.r.error) && g.wrote === 0 && g.rows.length === 1 && g.rows[0].status === "failed" && g.rows[0].outcome === code) })
        .map(([k]) => ({ k, r: got[k]?.r, wrote: got[k]?.wrote, rows: got[k]?.rows?.map((r) => ({ status: r.status, outcome: r.outcome })) }))
      check("§7 D1 DENIED (updateContact, a compliance officer's session) — a consent flag, a pipeline field, no reason (today's call carries none), a stale version, a contact outside the officer's office grant, an ungranted officer, another tenant's contact: each refused in plain English with 0 contact writes and ONE failed compliance.contact.correct audit row",
        wrong.length === 0 && JSON.stringify(rowsOf(w, "contacts")) === before, wrong)
      const n = ledgerLen(w)
      const pos = await fix(CO2, C_A1, { first_name: "Averie", email: "averie@example.test" }, C)
      const posRows = audit(w, "compliance.contact.correct", n)
      check("§7 D1 POSITIVE — the same door, the officer granted office 1, an office-1 contact, a reason and the version on screen: the name and e-mail are corrected and the row's version moves; ONE executed compliance.contact.correct row carries both fields",
        pos?.success === true && contactOf(w, C_A1).first_name === "Averie" && contactOf(w, C_A1).email === "averie@example.test" && contactOf(w, C_A1).updated_at !== V0
        && posRows.length === 1 && posRows[0].status === "executed" && sameSet(((posRows[0].detail as Row | undefined)?.fields ?? []) as string[], ["first_name", "email"]), { pos, posRows })
      const m = ledgerLen(w)
      const agentEdit = await fix(AG1S, C_A1, { last_name: "Onestone" })
      check("§7 D1 POSITIVE CONTROL — the contact's own agent edits on the ordinary path (no reason, no version, no compliance audit row): the branch is the compliance seat's alone",
        agentEdit?.success === true && contactOf(w, C_A1).last_name === "Onestone" && audit(w, "compliance.contact.correct", m).length === 0, agentEdit)
    }
    {
      const go = (w: MemClient, s: Seat, did: string, o: { override?: boolean; version?: string | null; brokerageId?: string; target?: string } = {}) =>
        signedIn(w, s, () => call(adv, { transactionId: did, brokerageId: o.brokerageId ?? s.brokerageId, targetStage: o.target ?? "CLOSING_PREP", ...(o.override === false ? {} : { overrideReason: MOVE_WHY }), expectedVersion: o.version === undefined ? V0 : o.version }))
      const drove = async (s: Seat, did: string, prep: ((x: Record<string, Row[]>) => void) | undefined, o: Parameters<typeof go>[3] = {}) => {
        const w = fresh(prep); const r = await go(w, s, did, o)
        return { r, w, dealWrites: wroteTo(w, "transactions", 0), moved: audit(w, "compliance.stage.move"), c23: audit(w, "transaction.stage.override") }
      }
      /** Deal A2 (office 2) cleared too — so only the officer's SCOPE can refuse it; deal A1 ready for the ladder's next step (INSPECTION). */
      const bothCleared = (s: Record<string, Row[]>) => { cleared(s); const d = s.transactions.find((x) => x.id === DA2)!; d.compliance_passed_at = "2026-01-02T00:00:00.000Z"; d.contract_date = "2026-01-01" }
      const inspectable = (s: Record<string, Row[]>) => { cleared(s); s.transaction_milestones.push({ id: id("9", 42), brokerage_id: BA, transaction_id: DA1, milestone_name: "inspection_deadline", status: "completed", completed_at: "2026-01-03T00:00:00.000Z" }) }
      const held = await drove(CO2, DA1, failing)
      const far = await drove(CO2, DA2, bothCleared)
      const farCtl = await drove(OWN, DA2, bothCleared)
      const stale = await drove(CO2, DA1, cleared, { version: VSTALE })
      const noVersion = await drove(CO2, DA1, cleared, { version: null })
      const plain = await drove(CO2, DA1, inspectable, { override: false, target: "INSPECTION" })
      const plainCtl = await drove(BRK1, DA1, inspectable, { override: false, target: "INSPECTION" })
      const otherTenant = await drove(COB, DA1, cleared)
      const failedRow = (d: { moved: Row[] }, code: string) => d.moved.length === 1 && d.moved[0].status === "failed" && d.moved[0].outcome === code
      check("§7 D2 DENIED (advanceTransactionStage, a compliance officer's override) — over a FAILED blocking compliance check (the check named; the reason's words waive nothing), on a deal outside the officer's office grant, with a stale or a missing version: each refused, 0 deal writes, and ONE failed compliance.stage.move audit row",
        held.r?.success === false && /Property Disclosure Signed/.test(String(held.r.error)) && held.dealWrites === 0 && failedRow(held, "blocked")
        && far.r?.success === false && /outside the offices and teams your compliance grant covers/.test(String(far.r.error)) && far.dealWrites === 0 && failedRow(far, "outside_scope")
        && stale.r?.success === false && stale.dealWrites === 0 && failedRow(stale, "version_conflict") && noVersion.r?.success === false && noVersion.dealWrites === 0 && failedRow(noVersion, "version_missing"),
        { held: [held.r, held.moved.map((r) => r.outcome)], far: [far.r, far.moved.map((r) => r.outcome)], stale: [stale.r, stale.moved.map((r) => r.outcome)], noVersion: [noVersion.r, noVersion.moved.map((r) => r.outcome)] })
      check("§7 D2 DENIED (the other ways in) — the officer's ordinary advance to the ladder's next step (no override: no reason, no version, no grant check) is refused and pointed to the correction; tenant B's officer never moves a tenant-A deal; 0 deal writes",
        plain.r?.success === false && /use Override with a written reason/.test(String(plain.r.error)) && plain.dealWrites === 0 && otherTenant.r?.success === false && otherTenant.dealWrites === 0,
        { plain: plain.r, otherTenant: otherTenant.r })
      check("§7 D2 POSITIVE CONTROLS for the two denials above — the tenant owner's override moves the same office-2 deal (so only the officer's SCOPE refused it), and the office-1 broker's ordinary advance moves the same deal to INSPECTION (so the ladder did not refuse the officer)",
        farCtl.r?.success === true && dealOf(farCtl.w, DA2).stage === "CLOSING_PREP" && plainCtl.r?.success === true && dealOf(plainCtl.w, DA1).stage === "INSPECTION", { farCtl: farCtl.r, plainCtl: plainCtl.r })
      const pos = await drove(CO2, DA1, cleared)
      const brk = await drove(BRK1, DA1, cleared)
      check("§7 D2 POSITIVE — the officer granted office 1 moves an office-1 deal (compliance passed, nothing failing) with a reason and the version on screen: the deal is at CLOSING_PREP, ONE executed compliance.stage.move row (from → to), and NOT the broker's C23 row",
        pos.r?.success === true && dealOf(pos.w, DA1).stage === "CLOSING_PREP" && pos.moved.length === 1 && pos.moved[0].status === "executed" && (pos.moved[0].detail as Row | undefined)?.to_stage === "CLOSING_PREP" && pos.c23.length === 0,
        { r: pos.r, moved: pos.moved.map((r) => [r.status, r.outcome]), c23: pos.c23.length })
      check("§7 D2 POSITIVE CONTROL — the office-1 broker's override of the same deal is unchanged: the C23 path (one transaction.stage.override row), no compliance row",
        brk.r?.success === true && dealOf(brk.w, DA1).stage === "CLOSING_PREP" && brk.c23.length >= 1 && brk.moved.length === 0, { r: brk.r, c23: brk.c23.length, moved: brk.moved.length })
    }
    {
      const ov = stripComments(raw("lib/auth/agent-work-oversight.ts"))
      const actBlock = (() => { const i = ov.indexOf("COMPLIANCE_WRITE_ACTIONS"); const j = ov.indexOf("}", i); return i < 0 ? "" : ov.slice(i, j) })()
      const acts = [...actBlock.matchAll(/^\s*(\w+):\s*"compliance\.[a-z]+\.[a-z]+"/gm)].map((m) => m[1])
      check(`§7 ONE VOCABULARY — the two correction acts are entries of COMPLIANCE_WRITE_ACTIONS (${acts.length} acts), each named once; the reserved acts are still not among them`,
        acts.includes("correct_contact_record") && acts.includes("move_controlled_stage") && acts.length === new Set(acts).size && !acts.some((a) => ["signed_contract_change", "legal_representation", "regulated_waiver", "funds"].includes(a)), acts)
      check("§7 POSITIVE CONTROL — the act finder reads a specimen vocabulary", [...`COMPLIANCE_WRITE_ACTIONS = {\n  a_b: "compliance.x.y",\n}`.matchAll(/^\s*(\w+):\s*"compliance\.[a-z]+\.[a-z]+"/gm)].length === 1)
    }

    // OC-5 — lane A3's claim, driven: "loadDealWorkAccess still gives a bare coordinator assisting_tc on every deal".
    {
      const U_TC0 = id("a", 19)
      const w = fresh((s) => {
        cleared(s)
        s.users.push({ id: U_TC0, brokerage_id: BA, user_type: "tc", platform_role: null, location_id: null, team_id: null })
        s.user_role_assignments.push({ id: id("9", 50), user_id: U_AGA3, brokerage_id: BA, role: "tc" })
      })
      const TC0 = seat("coordinator with NO coordinator row", U_TC0, "tc"), AG3TC = { ...AG3S, label: "agent 3 holding a tc GRANT" }
      const access = (s: Seat, did: string): Promise<any> => withWorld(w, () => call(dealWork, w, { userId: s.userId, brokerageId: s.brokerageId, userType: s.userType, transactionId: did }))
      const UNASSIGNED_TCA = [DA2, DA_NONE, DA_BRKOWN, DA_FOREIGN]
      const admitted: string[] = []
      let cells = 0
      for (const [s, deals] of [[TC0, DEALS_A], [TC2_SEAT, DEALS_A], [TC, UNASSIGNED_TCA], [AG3TC, [DA2, DA_NONE, DA_MIX]]] as Array<[Seat, string[]]>) for (const d of deals) {
        cells++
        const r = await access(s, d)
        if (!(r?.ok === true && !r.access.roles.includes("assisting_tc") && r.assignedTc === false && r.access.capabilities.assist === false && (s === AG3TC || (r.access.role === "none" && r.access.capabilities.read === false))))
          admitted.push(`${s.label} × deal ${d.slice(-1)}: ${JSON.stringify(r?.ok ? { roles: r.access.roles, assignedTc: r.assignedTc } : r)}`)
      }
      check(`§7 BARE-TC — lane A3's claim is STALE on this tree: loadDealWorkAccess gives NO coordinator the assisting role without an explicit assignment (${cells} cells: a tc seat with no coordinator row and one whose row is INACTIVE, on all 6 tenant deals; the ACTIVE coordinator on its 4 unassigned deals; an agent holding a tc GRANT) — role none / no assist / assignedTc false`,
        cells === 19 && admitted.length === 0, admitted)
      const pc = [await access(TC, DA1), await access(TC, DA_MIX)]
      check("§7 BARE-TC POSITIVE CONTROL — the same resolver, the same coordinator, its two ASSIGNED deals (coordinator_id; a transaction_assignments row): assisting_tc, assist, assignedTc true",
        pc.every((r) => r?.ok === true && r.access.roles.includes("assisting_tc") && r.access.capabilities.assist === true && r.assignedTc === true), pc.map((r) => r?.access?.roles))
      // …and every reader of it that a coordinator reaches by a door: each refuses the unassigned coordinator before any write.
      const TRID = await load("app/actions/trid-disclosure-receipt.ts"), NOTES = await load("app/actions/deal-review-notes.ts")
      const HAZ = await load("app/actions/transaction-hazard-insurance.ts"), HEALTH = await load("app/actions/deal-health-actions.ts")
      const readers: Array<[string, (d: string) => Promise<any>, RegExp]> = [
        ["getTridDisclosureStatusAction", (d) => call(fn(TRID, "getTridDisclosureStatusAction"), d), /do not have access to this deal/],
        ["reportClosingDisclosureReceiptAction", (d) => call(fn(TRID, "reportClosingDisclosureReceiptAction"), { transactionId: d, lenderContactName: "Loan officer", lenderContactMethod: "phone", receivedAt: "2026-01-05T00:00:00.000Z" }), /Only the deal's agent or its transaction coordinator/],
        ["listDealReviewNotesAction", (d) => call(fn(NOTES, "listDealReviewNotesAction"), { entityType: "transaction", entityId: d }), /do not have access to this transaction/],
        ["recordInsuranceRequirementFromLenderAction", (d) => call(fn(HAZ, "recordInsuranceRequirementFromLenderAction"), { transactionId: d, required: true, coverages: [] }), /Only the deal's agent or its transaction coordinator/],
        ["rescanDealHealthAction", (d) => call(fn(HEALTH, "rescanDealHealthAction"), { transactionId: d }), /Transaction not found/],
      ]
      check("§7 BARE-TC the five reader doors load", readers.every(([n]) => [TRID, NOTES, HAZ, HEALTH].some((m) => !!fn(m, n))), { trid: TRID.__err, notes: NOTES.__err, haz: HAZ.__err, health: HEALTH.__err })
      const leaks: string[] = [], controls: string[] = []
      for (const [name, f, refusal] of readers) {
        for (const [s, d] of [[TC0, DA1], [TC2_SEAT, DA2], [TC, DA2]] as Array<[Seat, string]>) {
          const m = w.writes.length
          const r = await signedIn(w, s, () => f(d))
          if (!(r?.success === false && refusal.test(String(r.error)) && w.writes.length === m)) leaks.push(`${name} · ${s.label} × deal ${d.slice(-1)}: ${JSON.stringify(r).slice(0, 160)} (writes ${w.writes.length - m})`)
        }
        const r = await signedIn(w, TC, () => f(DA1))
        if (refusal.test(String(r?.error ?? ""))) controls.push(`${name}: ${String(r?.error).slice(0, 120)}`)
      }
      check("§7 BARE-TC READERS — five doors that read loadDealWorkAccess (Closing Disclosure status and report, review notes, the lender's insurance requirement, the health rescan) each REFUSE the coordinator with no row, the one whose row is inactive, and the active coordinator on a deal not assigned to it — in their own words, nothing written",
        leaks.length === 0, leaks)
      check("§7 BARE-TC READERS POSITIVE CONTROL — the active coordinator on its ASSIGNED deal is not refused by any of the five access gates (a later input check may still answer)", controls.length === 0, controls)
    }

    // ═══ §8 — THE CONTACT EDIT DOOR (coordinator follow-up; owner rulings OC-4 / OC-5 / OC-6) ═══════════════════════════════════════
    // updateContact ran only the act-as seam and a brokerage check, then spread ANY key the client sent into a service-client UPDATE
    // pinned to the tenant (and to the agent only for an agent seat): a coordinator, an ISA or a portal contact rewrote another agent's
    // contact — its agent, its tenant, its consent. Now the ONE reach primitive (lib/auth/contact-access.ts assertCanActOnContact) and
    // a CLOSED field list per seat class (authorizeContactEdit) answer before the write; the compliance officer writes only through
    // withComplianceWrite. Every case drives the REAL "use server" exports over a fresh in-memory world with the session seam.
    section("§8 · the contact edit door — reach, the field list per seat, the officer's correction (updateContact, setContactDormancy, archiveContact, getContactEditAccess)")
    {
      const dorm = fn(CT, "setContactDormancy"), arch = fn(CT, "archiveContact"), probe = fn(CT, "getContactEditAccess")
      const CA = await load("lib/auth/contact-access.ts")
      check("§8 the doors and the field rule load (setContactDormancy, archiveContact, getContactEditAccess; lib/auth/contact-access.ts authorizeContactEdit)",
        !!dorm && !!arch && !!probe && !!fn(CA, "authorizeContactEdit"), { ct: CT.__err, ca: CA.__err, probe: !!probe, rule: !!fn(CA, "authorizeContactEdit") })
      type Drive = { r: any; wrote: number; after: Row }
      const edit = async (w: MemClient, s: Seat, cid: string, updates: Record<string, unknown>, corr?: Record<string, unknown>): Promise<Drive> => {
        const m = w.writes.length
        const r = await signedIn(w, s, () => call(upd, cid, updates, corr))
        return { r, wrote: wroteTo(w, "contacts", m), after: { ...contactOf(w, cid) } }
      }
      const refusedClean = (d: { r: any; wrote: number }) => d.r?.success === false && ENGLISH(d.r.error) && d.wrote === 0
      check("§8 POSITIVE CONTROL — the refusal judge flags a column name in the words, a write that happened, and a success",
        !refusedClean({ r: { success: false, error: "Could not find the agent_id column" }, wrote: 0 }) && !refusedClean({ r: { success: false, error: "Nothing was changed." }, wrote: 1 })
        && !refusedClean({ r: { success: true }, wrote: 0 }) && refusedClean({ r: { success: false, error: "Nothing was changed." }, wrote: 0 }))

      // U1 — OC-6: an agent has FULL rights over THEIR contacts and none over another agent's.
      {
        const w = fresh()
        const other = await edit(w, AG2S, C_A1, { last_name: "Twostone" })
        check("§8 U1 DENIED — agent 2 edits agent 1's contact: refused in plain English, 0 contact writes, the row unchanged",
          refusedClean(other) && other.after.last_name === "One", { r: other.r, wrote: other.wrote })
        const own = await edit(w, AG1S, C_A1, { last_name: "Onestone", notes: "Prefers mornings", buyer_stage: "BUYER_SEARCHING" })
        check("§8 U1 POSITIVE CONTROL — the contact's own agent edits the same contact (a name, notes, the buyer stage): written",
          own.r?.success === true && own.after.last_name === "Onestone" && own.after.buyer_stage === "BUYER_SEARCHING", own.r)
      }
      // U2 — OC-5: a coordinator / human ISA reaches ONLY the contacts assigned to them.
      {
        const w = fresh()
        const before = JSON.stringify(rowsOf(w, "contacts"))
        const tcOff = await edit(w, TC2_SEAT, C_A1, { phone: "+15125550111" })
        const tcOther = await edit(w, TC, C_A2, { phone: "+15125550112" })
        const isaOff = await edit(w, ISA, C_A1, { notes: "Called twice" })
        check("§8 U2 DENIED — an unassigned coordinator; the active coordinator on a contact not assigned to them; the human ISA on a contact not assigned to them: each refused in plain English, 0 contact writes",
          [tcOff, tcOther, isaOff].every(refusedClean) && JSON.stringify(rowsOf(w, "contacts")) === before, [tcOff, tcOther, isaOff].map((d) => [d.r, d.wrote]))
        const tcOwn = await edit(w, TC, C_A1, { phone: "+15125550113" })
        const isaOwn = await edit(w, ISA, C_A2, { notes: "Prefers texts after five" })
        check("§8 U2 POSITIVE CONTROL — the same coordinator on the contact assigned to them (tc_user_id), the same ISA on theirs (isa_user_id — OWNER SQL m1350's column, present in this SIMULATED world): written",
          tcOwn.r?.success === true && tcOwn.after.phone === "+15125550113" && isaOwn.r?.success === true && isaOwn.after.notes === "Prefers texts after five", [tcOwn.r, isaOwn.r])
      }
      // U3 — the ASSIGNED seat's own list: how to reach the person and the notes; never the contact's pipeline.
      {
        const w = fresh()
        const before = JSON.stringify(rowsOf(w, "contacts"))
        const stage = await edit(w, TC, C_A1, { buyer_stage: "BUYER_SEARCHING" })
        const mixed = await edit(w, TC, C_A1, { phone: "+15125550114", status: "inactive" })
        check("§8 U3 DENIED — the ASSIGNED coordinator asks for a field outside their seat's list (the buyer stage; a phone WITH a status): the WHOLE write refused in words that name what the seat may change — the phone is not written either",
          refusedClean(stage) && refusedClean(mixed) && /coordinator or ISA/.test(String(mixed.r?.error)) && /phone/.test(String(mixed.r?.error)) && JSON.stringify(rowsOf(w, "contacts")) === before, [stage.r, mixed.r])
        const ok = await edit(w, TC, C_A1, { phone: "+15125550114", notes: "Inspection on Tuesday" })
        check("§8 U3 POSITIVE CONTROL — the same coordinator, the same contact, only their seat's fields (phone, notes): written",
          ok.r?.success === true && ok.after.phone === "+15125550114" && ok.after.notes === "Inspection on Tuesday", ok.r)
      }
      // U4 — a team lead their team's; an office broker their office's; nobody another tenant's.
      {
        const w = fresh()
        const before = JSON.stringify(rowsOf(w, "contacts"))
        const offTeam = await edit(w, LEAD2, C_A1, { notes: "x" }), offOffice = await edit(w, BRK1, C_A2, { notes: "x" })
        const otherOwner = await edit(w, OWNB, C_A1, { notes: "x" }), otherAgent = await edit(w, AGB, C_A1, { notes: "x" })
        check("§8 U4 DENIED — the team-2 lead on a team-1 contact; the office-1 broker on an office-2 contact; tenant B's owner and tenant B's agent on a tenant-A contact: each refused in plain English, 0 contact writes",
          [offTeam, offOffice, otherOwner, otherAgent].every(refusedClean) && JSON.stringify(rowsOf(w, "contacts")) === before, [offTeam, offOffice, otherOwner, otherAgent].map((d) => [d.r, d.wrote]))
        const team = await edit(w, LEAD1, C_A1, { notes: "Team note" }), office = await edit(w, BRK1, C_A3, { notes: "Office note" }), tenant = await edit(w, OWN, C_A2, { notes: "Owner note" })
        check("§8 U4 POSITIVE CONTROLS — the team-1 lead on their team's contact, the office-1 broker on an office-1 contact, the tenant owner (tenant grant) on an office-2 contact: each written",
          team.r?.success === true && team.after.notes === "Team note" && office.r?.success === true && office.after.notes === "Office note" && tenant.r?.success === true && tenant.after.notes === "Owner note", [team.r, office.r, tenant.r])
      }
      // U5 — the CLOSED field list: identity, ownership, assignment, consent, suppression and type columns each have their own door.
      {
        const w = fresh()
        const before = JSON.stringify(rowsOf(w, "contacts"))
        const asks: Record<string, Record<string, unknown>> = {
          owner: { last_name: "Onestone", agent_id: AGA2 }, brokerage: { last_name: "Onestone", brokerage_id: BB }, consent: { last_name: "Onestone", tcpa_consent: true },
          optOut: { sms_opt_out: false }, contactType: { contact_type: "buyer" }, persona: { contact_persona: "investor" }, assignment: { tc_user_id: U_TCA2 },
          madeUp: { last_name: "Onestone", favourite_colour: "teal" }, nothing: {},
        }
        const got: Record<string, Drive> = {}
        for (const [k, u] of Object.entries(asks)) got[k] = await edit(w, AG1S, C_A1, u)
        const wrong = Object.entries(got).filter(([, d]) => !refusedClean(d)).map(([k, d]) => ({ k, r: d.r, wrote: d.wrote }))
        check("§8 U5 DENIED — the contact's OWN agent asks, beside an allowed field, for its owner (agent), its brokerage, a consent flag, an opt-out, the contact type, the persona, an assignment, a made-up column, or nothing at all: the WHOLE write refused in words (the allowed last name is not written either), 0 contact writes — never silently dropped, never a swallowed schema refusal",
          wrong.length === 0 && JSON.stringify(rowsOf(w, "contacts")) === before, wrong)
        check("§8 U5 each refusal names where the change belongs (Reassign · the consent controls · the type control) — never a column name",
          /Reassign/.test(String(got.owner.r?.error)) && /consent/.test(String(got.consent.r?.error)) && /type/.test(String(got.contactType.r?.error)) && /assignment/.test(String(got.assignment.r?.error)),
          [got.owner.r?.error, got.consent.r?.error, got.contactType.r?.error, got.assignment.r?.error])
        const ctl = await edit(w, AG1S, C_A1, { last_name: "Onestone" })
        check("§8 U5 POSITIVE CONTROL — the same agent, the same contact, the allowed field alone: written", ctl.r?.success === true && ctl.after.last_name === "Onestone", ctl.r)
      }
      // U6 — the compliance officer through the ORDINARY door: refused and pointed to the act (OC-4: compliance writes only through withComplianceWrite).
      {
        const w = fresh()
        const n = ledgerLen(w)
        const d = await edit(w, CO2, C_A1, { first_name: "Averie" })
        const rows = audit(w, "compliance.contact.correct", n)
        const dz = await signedIn(w, CO2, () => call(dorm, C_A1, true)), az = await signedIn(w, CO2, () => call(arch, C_A1))
        check("§8 U6 DENIED — a compliance officer through the ORDINARY edit (no correction sent): refused and pointed to Correct record (a written reason and the version), 0 contact writes, the attempt on the audit trail (ONE failed compliance.contact.correct row); Mark dormant and Archive refuse the officer too",
          refusedClean(d) && /Correct record/.test(String(d.r?.error)) && /reason/.test(String(d.r?.error)) && rows.length === 1 && rows[0].status === "failed"
          && dz?.success === false && /Correct record/.test(String(dz.error)) && az?.success === false && ENGLISH(az.error) && !contactOf(w, C_A1).deleted_at, { d: d.r, rows: rows.length, dz, az })
      }
      // U7 — R2B-01 (independent review, wave 159 follow-up 2): §8 proved these three seats refused by READING only. Now DRIVEN through
      // the three real doors. WHICH LINE REFUSES (lib/auth/contact-access.ts assertCanActOnContact, relayed as said by
      // authorizeContactEdit): a `contact` or a `vendor` seat matches none of the gate's seat branches (agent, team lead, the record
      // admins, the assigned seats, the compliance reviewer) and falls to its LAST line, `return { ok: false, error: "Forbidden" }`; an
      // `agent` whose agents row does not resolve gets no agents id and is refused by the agent branch, "Forbidden — not your contact".
      // (U1 above passes on the unfixed code too — it is kept, and not counted as evidence of the fix.)
      {
        const U_AGNR = id("a", 19)
        const w = fresh((s) => { s.users.push({ id: U_AGNR, brokerage_id: BA, user_type: "agent", platform_role: null, location_id: LA1, team_id: TA1, email: "seat-19@example.test" }) })
        const AGNR = seat("agent whose agents row does not resolve", U_AGNR, "agent")
        const before = JSON.stringify(rowsOf(w, "contacts"))
        const m = w.writes.length
        const got: Array<[string, string, any]> = []
        for (const s of [CON, VEN, AGNR]) {
          got.push([s.label, "updateContact", await signedIn(w, s, () => call(upd, C_A1, { notes: "Moved to another agent" }))])
          got.push([s.label, "setContactDormancy", await signedIn(w, s, () => call(dorm, C_A1, true))])
          got.push([s.label, "archiveContact", await signedIn(w, s, () => call(arch, C_A1))])
        }
        const words = (label: string) => (label === AGNR.label ? "Forbidden — not your contact" : "Forbidden")
        const wrong = got.filter(([l, , r]) => !(r?.success === false && ENGLISH(r.error) && r.error === words(l)))
        check("§8 U7 DENIED (R2B-01, DRIVEN) — a `contact` seat, a `vendor` seat and an `agent` whose agents row does not resolve, each through updateContact, setContactDormancy and archiveContact: 9 refusals in plain English, each the reach primitive's own words from the line that refuses (contact / vendor: its last line, 'Forbidden'; the row-less agent: its agent branch, 'Forbidden — not your contact'), 0 contact writes, every row unchanged",
          got.length === 9 && wrong.length === 0 && wroteTo(w, "contacts", m) === 0 && JSON.stringify(rowsOf(w, "contacts")) === before && !contactOf(w, C_A1).deleted_at,
          wrong.map(([l, d, r]) => [l, d, r]))
        const ctl = await signedIn(w, AG1S, () => call(upd, C_A1, { notes: "Own note" }))
        check("§8 U7 POSITIVE CONTROL — the same world, the contact's own agent (agents row resolved) through updateContact: written", ctl?.success === true && contactOf(w, C_A1).notes === "Own note", ctl)
      }
      // O — ITEM 2: the officer's correction path the contact screen now drives (a reason, the version it read).
      {
        const w = fresh()
        const before = JSON.stringify(rowsOf(w, "contacts"))
        const noReason = await edit(w, CO2, C_A1, { first_name: "Averie" }, { expectedVersion: V0, reason: "   " })
        const stale = await edit(w, CO2, C_A1, { first_name: "Averie" }, { expectedVersion: VSTALE, reason: WHY })
        const agentPath = await edit(w, AG1S, C_A1, { first_name: "Averie" }, { expectedVersion: V0, reason: WHY })
        check("§8 O1 DENIED — the officer's correction with no reason; with a stale version (the words say it changed and to reload); the contact's own agent using the officer's path: each refused in plain English, 0 contact writes",
          refusedClean(noReason) && refusedClean(stale) && /changed/.test(String(stale.r?.error)) && /reload/i.test(String(stale.r?.error)) && refusedClean(agentPath) && /Only a compliance officer/.test(String(agentPath.r?.error))
          && JSON.stringify(rowsOf(w, "contacts")) === before, [noReason.r, stale.r, agentPath.r])
        const m = ledgerLen(w)
        const pos = await edit(w, CO2, C_A1, { first_name: "Averie", legal_first_name: "Averie", preferred_language: "es" }, { expectedVersion: V0, reason: WHY })
        const row = audit(w, "compliance.contact.correct", m).find((r) => r.status === "executed")
        const det = (row?.detail ?? {}) as Row
        check("§8 O1 POSITIVE — the officer granted office 1, a reason and the version on screen: written; ONE executed compliance.contact.correct row on the CONTACT (subject type 'contact' — the audit trail's spelling) naming the officer, the reason, the fields, the rule that permitted it and the grant; the receipt comes back in words",
          pos.r?.success === true && pos.after.first_name === "Averie" && pos.after.legal_first_name === "Averie" && !!row && row.subject_type === "contact" && row.subject_id === C_A1 && row.actor_user_id === U_COA2
          && /misspelled/.test(String(row.reason_detail)) && det.policy === "Compliance correction of a contact record" && typeof det.grant_basis === "string" && sameSet((det.fields ?? []) as string[], ["first_name", "legal_first_name", "preferred_language"])
          && pos.r?.receipt?.policy === "Compliance correction of a contact record" && ENGLISH(pos.r?.receipt?.grant) && /misspelled/.test(String(pos.r?.receipt?.reason)),
          { r: pos.r, row: row ? { subject_type: row.subject_type, status: row.status, detail: row.detail } : null })
        const FR = await load("app/actions/flight-recorder.ts")
        const chain = await signedIn(w, CO2, () => call(fn(FR, "getEntityCausalChain"), { entityType: "contact", entityId: C_A1 }))
        const link = chain?.ok ? (chain.chain as any[]).find((l) => l.name === "compliance.contact.correct" && l.status === "executed") : null
        check("§8 O2 — the receipt is on the record's AUDIT TRAIL: the flight recorder (getEntityCausalChain, the officer's session, entity contact) shows the correction with who (actor), why (reasonDetail), what changed (fields) and which rule permitted it (policy)",
          !!link && link.actor === U_COA2 && /misspelled/.test(String(link.reasonDetail)) && link.detail?.policy === "Compliance correction of a contact record" && sameSet((link.detail?.fields ?? []) as string[], ["first_name", "legal_first_name", "preferred_language"]),
          chain?.ok ? (chain.chain as any[]).map((l) => [l.kind, l.name, l.status]).slice(0, 8) : { chain, err: FR.__err })
        check("§8 O2 POSITIVE CONTROL — the same trail, read for ANOTHER contact (agent 3's, no correction on it), shows no correction",
          await signedIn(w, OWN, () => call(fn(FR, "getEntityCausalChain"), { entityType: "contact", entityId: C_A3 })).then((c: any) => c?.ok === true && !(c.chain as any[]).some((l) => l.name === "compliance.contact.correct")))
      }
      // P — the probe the screen asks so no control is inert.
      {
        const w = fresh()
        const m = w.writes.length
        const pr = (s: Seat, cid: string): Promise<any> => signedIn(w, s, () => call(probe, cid))
        const agent = await pr(AG1S, C_A1), tcA = await pr(TC, C_A1), officer = await pr(CO2, C_A1)
        const nones = [await pr(TC2_SEAT, C_A1), await pr(ISA, C_A1), await pr(CO2, C_A2), await pr(COB, C_A1), await pr(VEN, C_A1), await pr(LEAD2, C_A1), await pr(AG2S, C_A1)]
        check("§8 P1 — the probe gives each seat the ONE control it may use: the agent 'edit' (status and buyer stage among the fields); the assigned coordinator 'edit' WITHOUT status or buyer stage; the officer in grant 'correct' with the version on record and the values to edit; and 'none' (with why, in words) for an unassigned coordinator, an unassigned ISA, the officer outside their grant, another tenant's officer, a vendor, another team's lead, another agent — writing nothing",
          agent?.mode === "edit" && agent.fields.includes("status") && agent.fields.includes("buyer_stage")
          && tcA?.mode === "edit" && tcA.fields.includes("phone") && !tcA.fields.includes("status") && !tcA.fields.includes("buyer_stage")
          && officer?.mode === "correct" && officer.version === V0 && officer.values?.first_name === "Avery" && officer.fields.includes("legal_first_name") && !officer.fields.includes("agent_id") && ENGLISH(officer.grant)
          && nones.every((r) => r?.success === true && r.mode === "none" && ENGLISH(r.why)) && w.writes.slice(m).filter((x) => String(x.op) !== "select").length === 0,
          { agent, tcA, officer: officer && { mode: officer.mode, version: officer.version, grant: officer.grant }, nones: nones.map((r) => r && [r.mode, r.why]) })
      }
      // D — Mark dormant and Archive: the same gap (the kernel pinned only an agent seat), the same rule.
      {
        const w = fresh()
        const before = JSON.stringify(rowsOf(w, "contacts"))
        const tries = [await signedIn(w, TC2_SEAT, () => call(dorm, C_A1, true)), await signedIn(w, TC, () => call(dorm, C_A1, true)), await signedIn(w, AG2S, () => call(dorm, C_A1, true)),
          await signedIn(w, TC2_SEAT, () => call(arch, C_A1)), await signedIn(w, TC, () => call(arch, C_A1)), await signedIn(w, AG2S, () => call(arch, C_A1))]
        check("§8 D1 DENIED — Mark dormant and Archive by an unassigned coordinator, by the ASSIGNED coordinator (a contact's status and its removal are its record seat's), and by another agent: each refused in plain English, the contacts unchanged",
          tries.every((r) => r?.success === false && ENGLISH(r.error)) && JSON.stringify(rowsOf(w, "contacts")) === before, tries)
        const dOk = await signedIn(w, AG1S, () => call(dorm, C_A1, true)), aOk = await signedIn(w, AG3S, () => call(arch, C_A3))
        check("§8 D1 POSITIVE CONTROL — the contact's own agent marks it dormant (status inactive); agent 3 archives their own contact (deleted_at stamped)",
          dOk?.success === true && contactOf(w, C_A1).status === "inactive" && aOk?.success === true && !!contactOf(w, C_A3).deleted_at, [dOk, aOk])
      }
      // Z — a reachable contact whose UPDATE matches no row is a refusal the caller is told about (CLAUDE.md §3).
      {
        const w = fresh((s) => { s.contacts.find((x) => x.id === C_A1)!.deleted_at = "2026-12-01T00:00:00.000Z" })
        const z = await edit(w, AG1S, C_A1, { last_name: "Onestone" })
        check("§8 Z1 — the contact's own agent edits a contact archived since the screen opened: the UPDATE matches NO row, and the caller is told in words that nothing changed (never a success, never the bare 'not found' that hides why)",
          z.r?.success === false && /not changed/.test(String(z.r?.error)) && /archived/.test(String(z.r?.error)) && ENGLISH(z.r?.error), z.r)
        const live = await edit(fresh(), AG1S, C_A1, { last_name: "Onestone" })
        check("§8 Z1 POSITIVE CONTROL — the same edit on the contact before it was archived: written", live.r?.success === true && live.after.last_name === "Onestone", live.r)
      }
    }

    // ═══ §9 — THE CALL-STOP RULE and the officer's write (follow-up 2, review finding R2B-02) ═══════════════════════════════════
    // assertCanActOnContact answered a compliance officer's WRITE ok (basis compliance_review), so any door that took `ok` without the
    // basis became an officer write — app/actions/contacts/update-channel-controls.ts let the officer clear a call stop, a preferred
    // channel and the outbound handles of any contact in the tenant. Fixed at the PRIMITIVE (refused by default; a compliance-write door
    // opts in). And call_stop_flag carried the PERSON's stop and a STAFF hold under one toggle, cleared by the contact panel for every
    // seat in reach and from the BROWSER by the handoffs cockpit and the ISA console. Now one rule (lib/lead-intent/lead-opt-out.ts):
    // a person's stop is lifted only by their own reply (reopenLeadOnInboundConsent); a staff hold by a seat that may apply it, through
    // the server door, with a reason, ledgered; an unknown origin is the person's. Driven through the real doors, fresh worlds.
    section("§9 · R2B-02 — the officer's write refused at the primitive; the call-stop rule through its three doors (contact panel, handoffs cockpit, ISA console)")
    {
      const CHAN = await load("app/actions/contacts/update-channel-controls.ts"), LOO = await load("lib/lead-intent/lead-opt-out.ts"), CA = await load("lib/auth/contact-access.ts")
      const ucc = fn(CHAN, "updateChannelControls"), hold = fn(CHAN, "setCallStopHold"), getCC = fn(CHAN, "getContactChannelControls")
      const reopen = fn(LOO, "reopenLeadOnInboundConsent"), applyOpt = fn(LOO, "applyLeadOptOut"), originOf = fn(LOO, "readCallStopOrigin"), gate = fn(CA, "assertCanActOnContact")
      check("§9 the doors load (updateChannelControls, setCallStopHold, getContactChannelControls; reopenLeadOnInboundConsent, applyLeadOptOut, readCallStopOrigin; assertCanActOnContact)",
        !!ucc && !!hold && !!getCC && !!reopen && !!applyOpt && !!originOf && !!gate, { chan: CHAN.__err, loo: LOO.__err, ca: CA.__err, hold: !!hold, origin: !!originOf })
      const L_A1 = id("4", 1), L_A2 = id("4", 2), L_A3 = id("4", 3)
      // The STOP webhook's shape on a contact (addSuppression: call stop + DNC + phone opt-out) — the PERSON said stop.
      const PERSON = { call_stop_flag: true, phone_opt_out: true, dnc_status: true, opt_out_source: "webhook", opted_out_at: V0, opt_out_channels: ["phone"] }
      const lead = (lid: string, agent_id: string, contact_id: string | null): Row => ({ id: lid, brokerage_id: BA, agent_id, contact_id, email: `lead-${lid.slice(-1)}@example.test`, phone: `+1512555010${lid.slice(-1)}`, phone_digits: `512555010${lid.slice(-1)}`,
        call_stop_flag: false, phone_opt_out: false, dnc_status: false, opt_out_source: null, opted_out_at: null, opt_out_channels: [], updated_at: V0 })
      const stopWorld = (mut?: (s: Record<string, Row[]>) => void) => fresh((s) => {
        for (const c of s.contacts) Object.assign(c, { call_stop_flag: false, phone_opt_out: false, dnc_status: false, opt_out_source: null, opted_out_at: null, opt_out_channels: [], preferred_channel: "email", social_handles: null })
        // L_A1 / L_A3: unconverted leads of agents 1 and 2; L_A2: contact C_A1's converted twin (contact_id).
        s.leads = [lead(L_A1, AGA1, null), lead(L_A2, AGA1, C_A1), lead(L_A3, AGA2, null)]
        s.compliance_events = []; s.contact_suppression_list = []; s.lifecycle_events = []
        mut?.(s)
      })
      const staffHold = (s: Record<string, Row[]>, subject: "contact" | "lead", eid: string, n: number) => {
        Object.assign((subject === "contact" ? s.contacts : s.leads).find((x) => x.id === eid)!, { call_stop_flag: true })
        s.compliance_events.push({ id: id("9", n), brokerage_id: BA, gate_name: "call_stop_hold_applied", entity_type: subject, entity_id: eid, actor_role: "broker_owner", actor_user_id: U_OWNA, details: { hold: "staff", reason: "Asked by the seller's attorney", mirrored_lead_ids: [] }, created_at: V0 })
      }
      const leadOf = (w: MemClient, lid: string) => rowsOf(w, "leads").find((r) => r.id === lid)!
      const events = (w: MemClient, gateName?: string) => rowsOf(w, "compliance_events").filter((e) => !gateName || e.gate_name === gateName)
      const wroteAny = (w: MemClient, from: number) => w.writes.slice(from).filter((x) => String(x.op) !== "select" && ["contacts", "leads", "compliance_events", "contact_suppression_list"].includes(x.table)).length
      const snap = (w: MemClient) => JSON.stringify([rowsOf(w, "contacts"), rowsOf(w, "leads"), rowsOf(w, "compliance_events")])

      // P0 — THE PRIMITIVE: the officer's write refused by default; the read kept; an explicit opt-in admitted.
      {
        const w = stopWorld()
        const g = await signedIn(w, CO2, () => call(gate, C_A1, { intent: "write" })), gr = await signedIn(w, CO2, () => call(gate, C_A1, { intent: "read" }))
        const go = await signedIn(w, CO2, () => call(gate, C_A1, { intent: "write", complianceWrite: true })), ag = await signedIn(w, AG1S, () => call(gate, C_A1, { intent: "write" }))
        check("§9 P0 THE PRIMITIVE (red at base) — assertCanActOnContact refuses the compliance officer's WRITE by default (code compliance_act, words pointing to Correct record); the officer still READS tenant-wide (basis compliance_review); a door that IS the compliance write opts in explicitly ({ complianceWrite: true }) and is admitted; the contact's own agent writes (basis own)",
          g?.ok === false && g.code === "compliance_act" && /Correct record/.test(String(g.error)) && ENGLISH(g.error) && gr?.ok === true && gr.basis === "compliance_review" && go?.ok === true && go.basis === "compliance_review" && ag?.ok === true && ag.basis === "own", { g, gr, go, ag })
      }
      // P1 — the officer through the channel door: nothing changes (red at base — the officer cleared the stop and the channel).
      {
        const w = stopWorld((s) => { Object.assign(s.contacts.find((x) => x.id === C_A1)!, PERSON) })
        const before = snap(w), m = w.writes.length
        const a = await signedIn(w, CO2, () => call(ucc, { contactId: C_A1, callStopFlag: false, callStopReason: WHY, preferredChannel: "sms", socialHandles: { facebook: "facebook.com/someone-else" } }))
        const b = await signedIn(w, CO, () => call(ucc, { contactId: C_A3, preferredChannel: "phone" }))
        const c = await signedIn(w, CO2, () => call(hold, { subject: "contact", id: C_A1, hold: false, reason: WHY }))
        check("§9 P1 NEGATIVE (red at base) — the compliance officer through updateChannelControls (clearing a PERSON's call stop with a channel and an outbound handle; the preferred channel alone on another contact) and through the hold door: each refused in words that point to Correct record, 0 contact / lead / ledger writes, every row unchanged",
          [a, b, c].every((r) => r?.success === false && /Correct record/.test(String(r.error)) && ENGLISH(r.error)) && wroteAny(w, m) === 0 && snap(w) === before && contactOf(w, C_A1).call_stop_flag === true, { a, b, c })
        const own = await signedIn(w, AG1S, () => call(ucc, { contactId: C_A1, preferredChannel: "sms" }))
        check("§9 P1 POSITIVE CONTROL — the contact's own agent changes the same contact's preferred channel through the same door: written, the person's stop untouched", own?.success === true && contactOf(w, C_A1).preferred_channel === "sms" && contactOf(w, C_A1).call_stop_flag === true, own)
      }
      // P2 — the officer's ONE compliance write still works.
      {
        const w = stopWorld()
        const pos = await signedIn(w, CO2, () => call(upd, C_A1, { first_name: "Averie" }, { expectedVersion: V0, reason: WHY }))
        check("§9 P2 POSITIVE — the officer's Correct record still works with a reason and the version (updateContact's correction never asked the contact gate; withComplianceWrite is its own grant check)",
          pos?.success === true && contactOf(w, C_A1).first_name === "Averie" && pos.receipt?.policy === "Compliance correction of a contact record", pos)
      }
      // P3 — the census of opt-ins: no door passes { complianceWrite: true } today.
      {
        const walk = (dir: string, out: string[] = []): string[] => {
          if (!existsSync(join(ROOT, dir))) return out
          for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
            const p = `${dir}/${e.name}`
            if (e.isDirectory()) { if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(p, out) } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
          }
          return out
        }
        const files = [...walk("app"), ...walk("lib"), ...walk("components")]
        const optIn = (s: string) => /complianceWrite\s*:\s*true/.test(s)
        const hits = files.filter((f) => f !== "lib/auth/contact-access.ts" && optIn(raw(f)) && optIn(stripComments(raw(f))))
        check(`§9 P3 CENSUS — no door opts in to the officer's write ({ complianceWrite: true }); ${files.length} .ts/.tsx files under app/ lib/ components/ read, comment-stripped (the gate's own file excluded)`, files.length > 1000 && hits.length === 0, hits)
        check("§9 P3 POSITIVE CONTROL — the finder recognises an opt-in, and not the parameter's declaration", optIn(`assertCanActOnContact(id, { intent: "write", complianceWrite: true })`) && !optIn(`opts?: { intent?: "read" | "write"; complianceWrite?: true }`))
      }
      // S1 — a PERSON's stop: none of the three old paths clears it, whatever the seat or reason (red at base).
      {
        const w = stopWorld((s) => {
          Object.assign(s.contacts.find((x) => x.id === C_A1)!, PERSON)
          Object.assign(s.leads.find((x) => x.id === L_A1)!, { call_stop_flag: true, phone_opt_out: true, opt_out_source: "inbound_sms", opted_out_at: V0, opt_out_channels: ["phone"] })
        })
        const before = snap(w), m = w.writes.length
        const why = "The customer called to say calls are fine"
        const panel = await signedIn(w, AG1S, () => call(ucc, { contactId: C_A1, callStopFlag: false, callStopReason: why }))
        const cockpit = await signedIn(w, AG1S, () => call(hold, { subject: "contact", id: C_A1, hold: false, reason: why }))
        const isaConsole = await signedIn(w, OWN, () => call(hold, { subject: "lead", id: L_A1, hold: false, reason: why }))
        const all = [panel, cockpit, isaConsole]
        check("§9 S1 NEGATIVE (red at base) — a PERSON's call stop (the STOP webhook's shape: phone opt-out, DNC, an opt-out source) is cleared by NONE of the three old paths, even by a seat in reach with a reason: the contact panel (updateChannelControls, the contact's own agent), the handoffs cockpit's door (setCallStopHold on the contact), the ISA console's door (setCallStopHold on the lead, the tenant owner on the Lead Desk) — each refused in words that say how a stop IS lifted (the person texts or e-mails back), 0 writes, both stops still on",
          all.every((r) => r?.success === false && /text or e-mail back/.test(String(r.error)) && ENGLISH(r.error)) && cockpit.refusedBecause === "person" && isaConsole.refusedBecause === "person"
          && wroteAny(w, m) === 0 && snap(w) === before && contactOf(w, C_A1).call_stop_flag === true && leadOf(w, L_A1).call_stop_flag === true, all)
      }
      // S2 — the two BROWSER writes are gone; both buttons call the server door (comment-stripped source — a tombstone is not a call site).
      {
        const src = (f: string) => stripComments(raw(f))
        const browserStop = (s: string) => /\.update\(\s*\{[^}]*\bcall_stop_flag\b/.test(s)
        const cockpit = src("app/dashboard/communications/handoffs/handoffs-cockpit-client.tsx"), isa = src("app/dashboard/isa/ai-isa-console-client.tsx")
        check("§9 S2 THE BROWSER WRITES ARE GONE (red at base) — neither the handoffs cockpit nor the ISA console writes call_stop_flag from the browser client; the cockpit calls setCallStopHold for its contact and the console for its lead",
          cockpit.length > 0 && isa.length > 0 && !browserStop(cockpit) && !browserStop(isa) && /setCallStopHold\(\s*\{\s*subject:\s*["']contact["']/.test(cockpit) && /setCallStopHold\(\s*\{\s*subject:\s*["']lead["']/.test(isa),
          { cockpitWrites: browserStop(cockpit), isaWrites: browserStop(isa) })
        check("§9 S2 POSITIVE CONTROL — the finder recognises both old browser writes", browserStop(`await supabase.from("contacts").update({ call_stop_flag: false }).eq("id", contactId)`) && browserStop(`.from('leads').update({ call_stop_flag: hold, updated_at: x })`))
      }
      // S3 — the PERSON's own reply reopens through the one evidence-backed reopen.
      {
        const w = stopWorld()
        const opted = await withWorld(w, () => call(applyOpt, { brokerageId: BA, leadId: L_A3, channel: "phone", source: "inbound_sms", rawMessage: "Stop calling me" }))
        const o1 = await withWorld(w, () => call(originOf, svc(), { subject: "lead", id: L_A3, brokerageId: BA }))
        const owner = await signedIn(w, OWN, () => call(hold, { subject: "lead", id: L_A3, hold: false, reason: WHY }))
        const noWords = await withWorld(w, () => call(reopen, { brokerageId: BA, leadId: L_A3, source: "inbound_sms", rawMessage: "   " }))
        const back = await withWorld(w, () => call(reopen, { brokerageId: BA, leadId: L_A3, source: "inbound_sms", rawMessage: "Yes, please call me about the house", intent: { side: "positive", reason: "asked for a call" } }))
        const o2 = await withWorld(w, () => call(originOf, svc(), { subject: "lead", id: L_A3, brokerageId: BA }))
        check("§9 S3 POSITIVE — the PERSON's own reply reopens their stop through reopenLeadOnInboundConsent: their STOP (applyLeadOptOut) reads as the person's; the tenant owner cannot lift it; the reopen refuses without their words; with their message the stop is lifted (call_stop_flag false — not stopped)",
          opted?.applied === true && o1?.ok === true && o1.stopped === true && o1.origin === "person" && owner?.success === false && owner.refusedBecause === "person"
          && noWords?.reopened === false && back?.reopened === true && leadOf(w, L_A3).call_stop_flag === false && o2?.ok === true && o2.stopped === false, { opted, o1, owner, noWords, back, o2 })
      }
      // S3b — the PERSON's stop recorded only on the SUPPRESSION LIST outranks a staff hold (integrator, 2026-12-23: the suppression
      // arm named a tombstoned constant, PHONE_STOP_CHANNELS, so any contact holding a suppression row threw instead of answering —
      // the worlds above seed the list EMPTY, so no check ever reached it). A legacy spelling ("voice") is the telephone stop.
      {
        const withRow = (channel: string) => stopWorld((s) => {
          staffHold(s, "contact", C_A2, 77)
          s.contact_suppression_list.push({ id: id("9", 78), brokerage_id: BA, contact_id: C_A2, channel })
        })
        const wv = withRow("voice"), we = withRow("email")
        const ov = await withWorld(wv, () => call(originOf, svc(), { subject: "contact", id: C_A2, brokerageId: BA }))
        const oe = await withWorld(we, () => call(originOf, svc(), { subject: "contact", id: C_A2, brokerageId: BA }))
        check("§9 S3b POSITIVE — a 'voice' suppression row is the PERSON's call stop, ahead of the staff hold on the same contact (the suppression arm answers instead of throwing)",
          ov?.ok === true && ov.stopped === true && ov.origin === "person", { ov })
        check("§9 S3b CONTROL — an 'email' suppression row is not a call stop: the same contact's stop reads as the staff hold the ledger records",
          oe?.ok === true && oe.stopped === true && oe.origin === "staff_hold", { oe })
      }
      // S4 — a STAFF hold on a contact: put on and lifted by seats in reach, ONE ledger row each, the REAL seat on each.
      {
        const w = stopWorld()
        const m0 = events(w).length
        const on = await signedIn(w, AG1S, () => call(ucc, { contactId: C_A1, callStopFlag: true }))
        const applied = events(w, "call_stop_hold_applied")
        const read = await signedIn(w, AG1S, () => call(getCC, C_A1))
        check("§9 S4 POSITIVE — a STAFF hold put on by a seat in reach (the contact's own agent, through the contact panel): the contact's calls stop, its unstopped lead (the converted twin) stops with it and is named on the hold, ONE ledger row (call_stop_hold_applied) with the REAL seat ('agent' — no longer hardcoded), the actor and the contact; the panel now reads the origin 'staff_hold'",
          on?.success === true && contactOf(w, C_A1).call_stop_flag === true && leadOf(w, L_A2).call_stop_flag === true && applied.length === 1 && applied[0].actor_role === "agent" && applied[0].actor_user_id === U_AGA1
          && applied[0].entity_type === "contact" && applied[0].entity_id === C_A1 && JSON.stringify((applied[0].details as Row | undefined)?.mirrored_lead_ids) === JSON.stringify([L_A2]) && read?.callStopOrigin === "staff_hold", { on, applied, read })
        // S4b — THE HOLD'S RECORD REFUSED (wave 159 integrator, swallowed-refusal-census): the stop is taken back off the contact
        // AND its mirrored lead, and the caller is told the truth about each. The mirrored-lead rollback used to drop its result, so
        // a refused release still said "Nothing was changed" while the lead stayed stopped with no record — read as the PERSON's
        // own stop forever. Driven straight through applyCallStopHold with a scripted client (the refusal is chosen per write).
        {
          const applyHold = fn(LOO, "applyCallStopHold")
          const scripted = (refuse: (table: string, op: string, patch: Row | undefined) => boolean) => {
            const ops: Array<{ table: string; op: string; patch?: Row }> = []
            const db = { from(table: string) {
              let op = "select"; let patch: Row | undefined
              const b: Record<string, unknown> = {}
              for (const k of ["select", "eq", "in", "or", "maybeSingle", "single"]) b[k] = () => b
              b.update = (x: Row) => { op = "update"; patch = x; return b }
              b.insert = (x: Row) => { op = "insert"; patch = x; return b }
              b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
                ops.push({ table, op, patch })
                const error = refuse(table, op, patch) ? { message: "permission denied (fixture)" } : null
                const data = error ? null
                  : table === "contacts" && op === "select" ? { id: "c-1", call_stop_flag: false }
                  : table === "leads" && op === "select" ? [{ id: "l-1", call_stop_flag: false }]
                  : (table === "contacts" || table === "leads") && op === "update" ? [{ id: table === "leads" ? "l-1" : "c-1" }]
                  : table === "compliance_events" ? null // the hold's record: refused below, or resolved with no row
                  : null
                return Promise.resolve({ data, error }).then(res, rej)
              }
              return b
            } }
            return { db, ops }
          }
          const req = { subject: "contact", id: "c-1", brokerageId: BA, actor: { userId: U_OWNA, role: "broker_owner" }, reason: "fixture" }
          const ledgerOnly = scripted((t, o) => t === "compliance_events" && o === "insert")
          const r1 = applyHold ? await applyHold(ledgerOnly.db, req) : null
          const released = (x: { ops: Array<{ table: string; op: string; patch?: Row }> }, t: string) => x.ops.some((w) => w.table === t && w.op === "update" && w.patch?.call_stop_flag === false)
          check("§9 S4b POSITIVE CONTROL — the hold's record refused, both rollbacks land: refused, 'Nothing was changed', and the contact AND its mirrored lead are released",
            r1?.ok === false && /Nothing was changed/.test(String(r1?.error)) && released(ledgerOnly, "contacts") && released(ledgerOnly, "leads"), r1)
          const leadStuck = scripted((t, o, x) => (t === "compliance_events" && o === "insert") || (t === "leads" && o === "update" && x?.call_stop_flag === false))
          const r2 = applyHold ? await applyHold(leadStuck.db, req) : null
          check("§9 S4b NEGATIVE — the mirrored lead's release ALSO refused: the caller is told the lead stays stopped as the person's own (never 'Nothing was changed')",
            r2?.ok === false && !/Nothing was changed/.test(String(r2?.error)) && /linked lead/.test(String(r2?.error)) && /compliance officer/.test(String(r2?.error)), r2)
        }
        const again = await signedIn(w, AG1S, () => call(ucc, { contactId: C_A1, callStopFlag: true }))
        check("§9 S4 a hold asked for on a stop already on changes nothing and records nothing (recorded only on its false→true transition)", again?.success === true && events(w, "call_stop_hold_applied").length === 1, again)
        const m = w.writes.length
        const noWhy = await signedIn(w, LEAD1, () => call(hold, { subject: "contact", id: C_A1, hold: false }))
        check("§9 S4 NEGATIVE — lifting the staff hold with no reason (the team-1 lead, a seat that may apply it, through the handoffs cockpit's door): refused, the reason asked for, 0 writes",
          noWhy?.success === false && noWhy.needsReason === true && ENGLISH(noWhy.error) && wroteAny(w, m) === 0 && contactOf(w, C_A1).call_stop_flag === true, noWhy)
        const off = await signedIn(w, LEAD1, () => call(hold, { subject: "contact", id: C_A1, hold: false, reason: "The hold was put on the wrong contact" }))
        const lifted = events(w, "call_stop_hold_lifted")
        check("§9 S4 POSITIVE — the same team lead lifts the STAFF hold with a reason: the contact's calls resume, the lead the hold stopped is released, ONE ledger row (call_stop_hold_lifted) naming the hold it closes, who lifted it (the REAL seat 'team_lead') and why — two ledger rows in all",
          off?.success === true && contactOf(w, C_A1).call_stop_flag === false && leadOf(w, L_A2).call_stop_flag === false && lifted.length === 1 && (lifted[0].details as Row | undefined)?.lifted_hold_id === applied[0]?.id
          && lifted[0].actor_role === "team_lead" && lifted[0].actor_user_id === U_LEADA1 && /wrong contact/.test(String((lifted[0].details as Row | undefined)?.reason)) && events(w).length === m0 + 2, { off, lifted })
      }
      // S5 — a STAFF hold on a lead (the ISA console's door): the Lead Desk puts it on and lifts it, ONE ledger row each.
      {
        const w = stopWorld()
        const on = await signedIn(w, OWN, () => call(hold, { subject: "lead", id: L_A1, hold: true }))
        const off = await signedIn(w, BRK1, () => call(hold, { subject: "lead", id: L_A1, hold: false, reason: "The seller asked us to resume after the inspection" }))
        const a = events(w, "call_stop_hold_applied"), l = events(w, "call_stop_hold_lifted")
        check("§9 S5 POSITIVE — the ISA console's door on a LEAD: the tenant owner puts a hold on (the lead's calls stop) and an office broker on the Lead Desk lifts it with a reason (calls resume); ONE call_stop_hold_applied row (entity 'lead', REAL seat 'broker_owner') and ONE call_stop_hold_lifted row (REAL seat 'broker', naming that hold, the reason kept)",
          on?.success === true && on.changed === true && off?.success === true && leadOf(w, L_A1).call_stop_flag === false && a.length === 1 && l.length === 1 && a[0].entity_type === "lead" && a[0].entity_id === L_A1 && a[0].actor_role === "broker_owner"
          && l[0].actor_role === "broker" && l[0].actor_user_id === U_BRKA1 && (l[0].details as Row | undefined)?.lifted_hold_id === a[0].id && /inspection/.test(String((l[0].details as Row | undefined)?.reason)), { on, off, a, l })
      }
      // S6 — an agent never touches a LEAD's hold (agents never see leads, CLAUDE.md §5); nor does the compliance officer (off the Lead Desk).
      {
        const w = stopWorld((s) => staffHold(s, "lead", L_A1, 71))
        const before = snap(w), m = w.writes.length
        const tries = [
          await signedIn(w, AG1S, () => call(hold, { subject: "lead", id: L_A1, hold: false, reason: WHY })),
          await signedIn(w, AG1S, () => call(hold, { subject: "lead", id: L_A3, hold: true })),
          await signedIn(w, CO2, () => call(hold, { subject: "lead", id: L_A1, hold: false, reason: WHY })),
        ]
        check("§9 S6 NEGATIVE — an agent seat lifting a LEAD's staff hold (its own agent's lead) or putting one on, and the compliance officer lifting it: each refused in words naming the Lead Desk, 0 lead / ledger writes, the hold still on",
          tries.every((r) => r?.success === false && /Lead Desk/.test(String(r.error)) && ENGLISH(r.error)) && wroteAny(w, m) === 0 && snap(w) === before && leadOf(w, L_A1).call_stop_flag === true, tries)
        const ctl = await signedIn(w, OWN, () => call(hold, { subject: "lead", id: L_A1, hold: false, reason: "Recorded in error" }))
        check("§9 S6 POSITIVE CONTROL — the tenant owner (on the Lead Desk) lifts the same hold with a reason: lifted", ctl?.success === true && leadOf(w, L_A1).call_stop_flag === false, ctl)
      }
      // S7 — an UNKNOWN or UNREADABLE origin is the person's (fail closed).
      {
        const w = stopWorld((s) => {
          // A stop with no person evidence and no hold of its own — the old toggle's row (call_stop_flag_set) proves nothing.
          Object.assign(s.contacts.find((x) => x.id === C_A3)!, { call_stop_flag: true })
          s.compliance_events.push({ id: id("9", 72), brokerage_id: BA, gate_name: "call_stop_flag_set", entity_type: "contact", entity_id: C_A3, actor_role: "agent", actor_user_id: U_AGA3, details: null, created_at: V0 })
          staffHold(s, "contact", C_A2, 73)
        })
        const before = snap(w), m = w.writes.length
        const owner = await signedIn(w, OWN, () => call(hold, { subject: "contact", id: C_A3, hold: false, reason: WHY }))
        const panel = await signedIn(w, AG3S, () => call(ucc, { contactId: C_A3, callStopFlag: false, callStopReason: WHY }))
        const blind = await withRefused("compliance_events", () => signedIn(w, OWN, () => call(hold, { subject: "contact", id: C_A2, hold: false, reason: WHY })))
        check("§9 S7 NEGATIVE — an UNKNOWN origin (a stop with no person evidence and no hold of its own; the old toggle's row does not count) refused to the tenant owner's door and to its own agent's panel, in words that it is treated as the person's; an UNREADABLE record (the ledger read refused) refused too — 0 writes, every stop still on",
          [owner, panel].every((r) => r?.success === false && /treated as the person's/.test(String(r.error)) && ENGLISH(r.error)) && owner.refusedBecause === "unknown"
          && blind?.success === false && /could not be read/.test(String(blind.error)) && ENGLISH(blind.error) && wroteAny(w, m) === 0 && snap(w) === before, { owner, panel, blind })
        const ctl = await signedIn(w, OWN, () => call(hold, { subject: "contact", id: C_A2, hold: false, reason: "Recorded in error" }))
        check("§9 S7 POSITIVE CONTROL — the same staff-held contact, its ledger readable: the owner lifts it with a reason", ctl?.success === true && contactOf(w, C_A2).call_stop_flag === false, ctl)
      }
    }
  }

  // ═══ §10 — THE COORDINATOR CROSSING ═══════════════════════════════════════════════════════════════════════════════════════
  // transactions.coordinator_id and transaction_assignments.coordinator_id FK transaction_coordinators.id — a third id class,
  // neither a users.id nor an agents.id (CLAUDE.md §3). The person is transaction_coordinators.user_id, in the same tenant, and
  // only a row whose is_active is not false counts. ONE resolver holds that rule (lib/auth/agent-work-oversight.ts), with three
  // faces: a person → their rows, rows → the person, a deal → its coordinators. This section drives the three faces, drives
  // the coordinator's daily brief (the reader that filtered the column by the viewer's users.id), and reads every .ts/.tsx
  // file under lib/ app/ components/ for a second resolver or a line that takes the column for a person.
  section("§10 · THE COORDINATOR CROSSING — one resolver between a transaction_coordinators row and a person; every reader of coordinator_id rides it")
  {
    // The doors are loaded by name (any): `ask` is `quiet` with the answer typed as the door's own (any), read field by field below.
    const ask = (f: () => Promise<unknown>): Promise<any> => quiet(f)
    const recordsOf = fn(OV, "resolveCoordinatorRecordIdsForUser"), usersOf = fn(OV, "resolveUserIdsForCoordinatorRecords")
    const dealCoords = fn(OV, "resolveDealCoordinatorUserIds"), assignedWork = fn(OV, "resolveAssignedWork")
    check("§10 the crossing's three faces and resolveAssignedWork are exported from lib/auth/agent-work-oversight.ts (red at base)", !!recordsOf && !!usersOf && !!dealCoords && !!assignedWork)
    const onDeal = (r: any, d: string): string[] | undefined => (r?.ok === true ? r.userIdsByDeal.get(d) : undefined)
    const same = (a: string[] | undefined, b: string[]) => !!a && sameSet(a, b)
    const inOrder = (a: string[] | undefined, b: string[]) => JSON.stringify(a ?? null) === JSON.stringify(b)
    if (recordsOf && usersOf && dealCoords && assignedWork) {

      // D1 — a person → their coordinator rows.
      const mine = await ask(() => recordsOf(svc(), BA, U_TCA)), off = await ask(() => recordsOf(svc(), BA, U_TCA2))
      const elsewhere = await ask(() => recordsOf(svc(), BB, U_TCA)), agentSeat = await ask(() => recordsOf(svc(), BA, U_AGA1))
      check("§10 D1 a PERSON → their ACTIVE coordinator rows in the caller's tenant: the coordinator has their one row; NEGATIVE — a person whose row is INACTIVE has none, the same person asked for in another tenant has none, an agent has none",
        mine?.ok === true && same(mine.coordinatorIds, [TCR_A]) && off?.ok === true && off.coordinatorIds.length === 0 && elsewhere?.ok === true && elsewhere.coordinatorIds.length === 0 && agentSeat?.ok === true && agentSeat.coordinatorIds.length === 0,
        { mine, off, elsewhere, agentSeat })

      // D2 — coordinator rows → the person.
      const crossed = await ask(() => usersOf(svc(), BA, [TCR_A, TCR_A2, AGA1, U_TCA, U_AGA1, null, undefined, TCR_A]))
      const entries: Array<[string, string]> | null = crossed?.ok === true ? [...crossed.userIdByCoordinatorId.entries()] : null
      check("§10 D2 coordinator rows → the PERSON (transaction_coordinators.user_id): only the active row crosses; NEGATIVE — an INACTIVE row, an agents.id, a users.id and a blank each cross to NOTHING (a caller can never fall back to the id it held)",
        !!entries && entries.length === 1 && entries[0][0] === TCR_A && entries[0][1] === U_TCA, entries ?? crossed)
      const crossedB = await ask(() => usersOf(svc(), BB, [TCR_A]))
      check("§10 D2 NEGATIVE — tenant A's coordinator row asked for from tenant B crosses to nobody (the read is pinned to the caller's tenant)", crossedB?.ok === true && crossedB.userIdByCoordinatorId.size === 0, crossedB)

      // D3 — a deal → its coordinators.
      const byDeal = await ask(() => dealCoords(svc(), BA, [DA1, DA2, DA_MIX, DA_NONE, DB1, null]))
      check("§10 D3 a DEAL → its coordinators as users.id: named by the deal's own column (DA1) or ONLY by an assignment row (DA_MIX) → the coordinator; NEGATIVE — naming an INACTIVE row (DA2) or nobody (DA_NONE) → an empty list; another tenant's deal (DB1) has NO entry",
        same(onDeal(byDeal, DA1), [U_TCA]) && same(onDeal(byDeal, DA_MIX), [U_TCA]) && onDeal(byDeal, DA2)?.length === 0 && onDeal(byDeal, DA_NONE)?.length === 0 && byDeal?.ok === true && !byDeal.userIdsByDeal.has(DB1),
        byDeal?.ok === true ? [...byDeal.userIdsByDeal.entries()] : byDeal)
      const inB = await ask(() => dealCoords(svc(), BB, [DB1, DA1]))
      check("§10 D3 NEGATIVE — tenant B's deal carries an assignment row naming tenant A's coordinator (the fixture's anomaly): asked for in tenant B it has an entry with NOBODY on it, and tenant A's deal has no entry there",
        inB?.ok === true && onDeal(inB, DB1)?.length === 0 && !inB.userIdsByDeal.has(DA1), inB?.ok === true ? [...inB.userIdsByDeal.entries()] : inB)
      const wrongClass = await withWorld(world((s) => {
        s.transactions.find((t) => t.id === DA_NONE)!.coordinator_id = U_TCA   // the coordinator's users.id in the column
        s.transactions.find((t) => t.id === DA_BRKOWN)!.coordinator_id = AGA1  // an agents.id in the column
      }), () => ask(() => dealCoords(svc(), BA, [DA_NONE, DA_BRKOWN, DA1])))
      check("§10 D3 NEGATIVE (the defect's shape) — a deal whose column holds a users.id, or an agents.id, has NO coordinator: neither id is read as the person; POSITIVE CONTROL — the deal naming the real row beside them still resolves",
        onDeal(wrongClass, DA_NONE)?.length === 0 && onDeal(wrongClass, DA_BRKOWN)?.length === 0 && same(onDeal(wrongClass, DA1), [U_TCA]), wrongClass?.ok === true ? [...wrongClass.userIdsByDeal.entries()] : wrongClass)

      // D4 — the inverse (resolveAssignedWork: a person's deals) and the forward (a deal's people) are ONE rule.
      const all = await ask(() => dealCoords(svc(), BA, DEALS_A))
      const disagree: string[] = []
      const forwardOf = (userId: string) => DEALS_A.filter((d) => (onDeal(all, d) ?? []).includes(userId))
      for (const s of [TC, TC2_SEAT]) {
        const w = await ask(() => assignedWork(svc(), { userId: s.userId, brokerageId: s.brokerageId, userType: s.userType }))
        if (!(w?.ok === true && sameSet(w.scope.dealIds, forwardOf(s.userId)))) disagree.push(`${s.label}: assigned ${JSON.stringify(w?.ok === true ? w.scope.dealIds : w)} vs crossing ${JSON.stringify(forwardOf(s.userId))}`)
      }
      check("§10 D4 ONE RULE FROM BOTH ENDS — for each coordinator seat the deals resolveAssignedWork returns are exactly the deals whose resolveDealCoordinatorUserIds answer names that person (the assigned coordinator: DA1 + DA_MIX; the inactive one: none)",
        disagree.length === 0 && sameSet(forwardOf(U_TCA), [DA1, DA_MIX]) && forwardOf(U_TCA2).length === 0, { disagree, tc: forwardOf(U_TCA), inactive: forwardOf(U_TCA2) })

      // D5 — a refused read is a refusal (CLAUDE.md §3: supabase-js RESOLVES refusals).
      const r1 = await withRefused("transaction_coordinators", () => ask(() => recordsOf(svc(), BA, U_TCA)))
      const r2 = await withRefused("transaction_coordinators", () => ask(() => usersOf(svc(), BA, [TCR_A])))
      const r3 = await withRefused("transaction_coordinators", () => ask(() => dealCoords(svc(), BA, [DA1])))
      const r4 = await withRefused("transaction_assignments", () => ask(() => dealCoords(svc(), BA, [DA1])))
      const r5 = await withRefused("transactions", () => ask(() => dealCoords(svc(), BA, [DA1])))
      check("§10 D5 FAIL CLOSED — a refused read is { ok: false } naming the table, never 'no coordinator': transaction_coordinators refused to each of the three faces; transaction_assignments, then transactions, refused to the deal face",
        [r1, r2, r3].every((r) => r?.ok === false && /transaction_coordinators read refused/.test(String(r.error))) && r4?.ok === false && /transaction_assignments read refused/.test(String(r4.error)) && r5?.ok === false && /transactions .*read refused/.test(String(r5.error)),
        { r1, r2, r3, r4, r5 })
      const c1 = await ask(() => recordsOf(svc(), BA, U_TCA)), c2 = await ask(() => usersOf(svc(), BA, [TCR_A])), c3 = await ask(() => dealCoords(svc(), BA, [DA1]))
      check("§10 D5 POSITIVE CONTROL — the same three calls with nothing refused answer ok", c1?.ok === true && c2?.ok === true && c3?.ok === true, { c1, c2, c3 })

      // D6 — the order a single-assignee caller (a task's assignee) takes the first of.
      const ordered = await withWorld(world((s) => {
        s.transaction_coordinators.find((r) => r.id === TCR_A2)!.is_active = true
        s.transaction_assignments.push(
          { id: id("0", 1), brokerage_id: BA, transaction_id: DA1, coordinator_id: TCR_A2, is_primary: true, assigned_at: "2026-01-02T00:00:00Z" },
          { id: id("0", 2), brokerage_id: BA, transaction_id: DA_MIX, coordinator_id: TCR_A2, is_primary: true, assigned_at: "2026-01-03T00:00:00Z" },
          { id: id("0", 3), brokerage_id: BA, transaction_id: DA2, coordinator_id: TCR_A2, is_primary: false, assigned_at: "2026-01-04T00:00:00Z" },
        )
      }), () => ask(() => dealCoords(svc(), BA, [DA1, DA_MIX, DA2])))
      check("§10 D6 ORDER — the deal's own column first, then its assignment rows primary-first: DA1 (column A, a primary assignment B) → [A, B]; DA_MIX (an assignment A, a PRIMARY assignment B) → [B, A]; a coordinator named by the column AND an assignment row (DA2) appears once",
        inOrder(onDeal(ordered, DA1), [U_TCA, U_TCA2]) && inOrder(onDeal(ordered, DA_MIX), [U_TCA2, U_TCA]) && inOrder(onDeal(ordered, DA2), [U_TCA2]), ordered?.ok === true ? [...ordered.userIdsByDeal.entries()] : ordered)
    }

    // ── D7: THE COORDINATOR'S DAILY BRIEF, driven (owner ruling OC-5: a coordinator works only the deals assigned to it) ──
    // The in-memory database has no embed and no head-count, so a thin recorder stands in front of it: it answers the brief's
    // `transactions!inner(property_address)` embed and its `{ count, head }` read from the same rows, and records every
    // read's table, its .eq() pins and its .in() lists — so the checks below judge what each read was PINNED to.
    const BR = await load("lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts")
    const tcBrief = fn(BR, "generateTcBrief")
    check("§10 D7 the coordinator's brief loads (generateTcBrief)", !!tcBrief, BR.__err)
    if (tcBrief) {
      type Q = { table: string; eq: Record<string, unknown>; in: Record<string, string[]> }
      const recording = (m: MemClient, log: Q[]): MemClient => new Proxy(m as any, { get: (t, k) => (k !== "from" ? t[k] : (table: string) => {
        const q: Q = { table, eq: {}, in: {} }; log.push(q)
        const b = t.from(table), sel = b.select, eq = b.eq, inn = b.in, then = b.then
        let head = false, embed = false
        b.select = (c?: string, o?: { head?: boolean }) => { head = o?.head === true; embed = /\btransactions!inner\(/.test(c ?? ""); return sel((c ?? "*").replace(/,\s*transactions!inner\([^)]*\)/, "")) }
        b.eq = (c: string, v: unknown) => { q.eq[c] = v; return eq(c, v) }
        b.in = (c: string, vs: string[]) => { q.in[c] = [...vs]; return inn(c, vs) }
        b.then = (res: (v: any) => unknown, rej?: (e: unknown) => unknown) => then((r: any) => {
          if (r.error || !Array.isArray(r.data)) return res(r)
          if (head) return res({ data: null, count: r.data.length, error: null })
          if (embed) return res({ data: r.data.flatMap((row: Row) => { const d = ((t.tables.transactions ?? []) as Row[]).find((x) => x.id === row.transaction_id); return d ? [{ ...row, transactions: { property_address: d.property_address ?? null } }] : [] }), error: null })
          return res(r)
        }, rej)
        return b
      }) }) as MemClient
      const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
      const ADDR: Record<string, string> = { [DA1]: "1 Named St", [DA2]: "2 Inactive Rd", [DA_MIX]: "3 Assigned Ave", [DA_NONE]: "4 Nobody Ln", [DB1]: "5 Other Tenant Blvd" }
      const briefWorld = (mutate?: (s: Record<string, Row[]>) => void) => world((s) => {
        for (const d of s.transactions) { d.close_date = soon; d.property_address = ADDR[d.id] ?? "9 Elsewhere Ct" }
        s.deal_health_scores = [
          { id: id("0", 11), brokerage_id: BA, transaction_id: DA1, overall_score: 20, risk_level: "critical" },
          { id: id("0", 12), brokerage_id: BA, transaction_id: DA2, overall_score: 10, risk_level: "critical" },
          { id: id("0", 13), brokerage_id: BA, transaction_id: DA_NONE, overall_score: 30, risk_level: "at_risk" },
          { id: id("0", 14), brokerage_id: BB, transaction_id: DB1, overall_score: 5, risk_level: "critical" },
        ]
        s.proactive_interventions = [
          { id: id("0", 21), brokerage_id: BA, transaction_id: DA_MIX, issue_detected: "issue on the assigned deal", severity: "high", resolved: false, created_at: "2026-12-01T00:00:00Z" },
          { id: id("0", 22), brokerage_id: BA, transaction_id: DA2, issue_detected: "issue on another coordinator's deal", severity: "high", resolved: false, created_at: "2026-12-02T00:00:00Z" },
          { id: id("0", 23), brokerage_id: BB, transaction_id: DB1, issue_detected: "issue in another tenant", severity: "high", resolved: false, created_at: "2026-12-03T00:00:00Z" },
          // an anomaly: ANOTHER tenant's row naming this coordinator's deal — the tenant pin excludes it.
          { id: id("0", 24), brokerage_id: BB, transaction_id: DA1, issue_detected: "another tenant's row naming this deal", severity: "high", resolved: false, created_at: "2026-12-04T00:00:00Z" },
        ]
        s.ai_daily_briefings = []
        mutate?.(s)
      })
      const runBrief = async (userId: string, o: { mutate?: (s: Record<string, Row[]>) => void; refuse?: string } = {}) => {
        const log: Q[] = [], w = briefWorld(o.mutate)
        const go = () => ask(() => tcBrief({ userId, brokerageId: BA, forceRegenerate: true }))
        const out: any = await withWorld(recording(w, log), () => (o.refuse ? withRefused(o.refuse, go) : go()))
        return { out, log, saved: w.writes.filter((x) => x.table === "ai_daily_briefings").length }
      }
      const metric = (b: any, label: string) => ((b?.metrics ?? []) as Array<{ label: string; value: unknown }>).find((m) => m.label === label)?.value
      const zeros = (b: any) => ["Active txns", "Closings 7d", "At-risk", "Open interventions"].every((l) => metric(b, l) === 0) && Array.isArray(b?.priorities) && b.priorities.length === 0
      const DEAL_TABLES = ["deal_health_scores", "proactive_interventions"]
      const dealReads = (log: Q[]) => log.filter((q) => DEAL_TABLES.includes(q.table))

      const yes = await runBrief(U_TCA)
      const told = JSON.stringify(yes.out?.priorities ?? yes.out)
      check("§10 D7 POSITIVE — the assigned coordinator's brief counts ONLY their deals (DA1 by the deal's column, DA_MIX by an assignment row): 2 active, 2 closing this week, 1 at risk, 1 open intervention; it names their deals and nobody else's",
        metric(yes.out, "Active txns") === 2 && metric(yes.out, "Closings 7d") === 2 && metric(yes.out, "At-risk") === 1 && metric(yes.out, "Open interventions") === 1
        && told.includes(ADDR[DA1]) && told.includes("issue on the assigned deal") && ![ADDR[DA2], ADDR[DA_NONE], ADDR[DB1], "another coordinator", "another tenant"].some((x) => told.includes(x)), yes.out)
      const reads = yes.log.filter((q) => q.table !== "ai_daily_briefings")
      const unpinnedReads = reads.filter((q) => q.eq.brokerage_id !== BA)
      const strays = reads.filter((q) => (DEAL_TABLES.includes(q.table) && !same(q.in.transaction_id, [DA1, DA_MIX])) || (q.table === "transactions" && !!q.in.id && !q.in.id.every((d) => [DA1, DA_MIX].includes(d))))
      check(`§10 D7 every read behind that brief is pinned to the SESSION tenant, and each read of deal health and open interventions names exactly the assigned deals (${reads.length} reads recorded; ${dealReads(yes.log).length} of deal health / interventions)`,
        reads.length >= 6 && dealReads(yes.log).length === 2 && unpinnedReads.length === 0 && strays.length === 0, { unpinnedReads, strays })
      check("§10 D7 POSITIVE CONTROL — a brief that was read is saved once (so 'not saved' below is a finding, not a blind recorder)", yes.saved === 1, yes.saved)

      const inactive = await runBrief(U_TCA2)
      check("§10 D7 NEGATIVE — a coordinator whose row is INACTIVE (named on DA2) sees nothing: every count 0, no priority, and deal health / interventions are NOT READ AT ALL (never run without the deal filter)",
        zeros(inactive.out) && dealReads(inactive.log).length === 0, { out: inactive.out, dealReads: dealReads(inactive.log) })
      const usersIdInColumn = await runBrief(U_TCA2, { mutate: (s) => { s.transactions.find((t) => t.id === DA2)!.coordinator_id = U_TCA2; s.transactions.find((t) => t.id === DA_NONE)!.coordinator_id = U_TCA2 } })
      check("§10 D7 NEGATIVE (red at base — the retired filter `coordinator_id = <the viewer's users.id>`) — deals whose column holds the viewer's users.id are NOT theirs: every count 0, no priority",
        zeros(usersIdInColumn.out) && dealReads(usersIdInColumn.log).length === 0, usersIdInColumn.out)
      const noRow = await runBrief(U_AGA1)
      check("§10 D7 NEGATIVE — a person with NO coordinator row (an agent's users.id, who is the agent of DA1) asked for the coordinator's brief sees nothing: every count 0, no priority, deal health / interventions not read",
        zeros(noRow.out) && dealReads(noRow.log).length === 0, noRow.out)
      const blindRoster = await runBrief(U_TCA, { refuse: "transaction_coordinators" })
      const blindHealth = await runBrief(U_TCA, { refuse: "deal_health_scores" })
      const unreadable = (r: { out: any; saved: number }) => /could not be read/.test(String(r.out?.summary)) && (r.out?.priorities ?? [0]).length === 0 && (r.out?.metrics ?? [0]).length === 0 && r.saved === 0
      check("§10 D7 FAIL CLOSED — the coordinator roster refused, or one of the four reads refused: the brief says it could not be read, shows no deal and no count, and is NOT saved (the next open reads again) — never 'a quiet day'",
        unreadable(blindRoster) && dealReads(blindRoster.log).length === 0 && unreadable(blindHealth), { roster: blindRoster.out, health: blindHealth.out, saved: [blindRoster.saved, blindHealth.saved] })
    }

    // ── the source rules (comment-stripped; a tombstone is not a call site — CLAUDE.md §2) ──
    const walkSrc = (dir: string, out: string[] = []): string[] => {
      if (!existsSync(join(ROOT, dir))) return out
      for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const p = `${dir}/${e.name}`
        if (e.isDirectory()) { if (e.name !== "node_modules" && !e.name.startsWith(".")) walkSrc(p, out) } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
      }
      return out
    }
    const files = [...walkSrc("lib"), ...walkSrc("app"), ...walkSrc("components")]
    const CROSSING = "lib/auth/agent-work-oversight.ts"
    // The roster's OWN surfaces: they read or write the coordinator ROW itself (its name, its seat, its lifecycle) — not the
    // crossing from a deal's coordinator_id to a person. Every other file asks the crossing.
    const ROSTER_SURFACES = [
      "app/dashboard/settings/team/tc/page.tsx",          // Settings → Team → TC: the roster's own page …
      "app/dashboard/settings/team/tc/tc-actions.ts",     // … and its add / deactivate / assign actions
      "lib/kernel/users.ts",                              // seat provisioning writes the coordinator row beside the users row
      "lib/kernel/tenant-creation-rollback.ts",           // the tenant rollback deletes it
      "lib/kernel/seat-usage.ts",                         // the account-setup check (readAccountSetupGaps): who holds a coordinator
                                                          // row — read by the admin user list AND Business administration (moved
                                                          // from app/dashboard/admin/users/page.tsx, wave 159 round QZ lane UF)
      "app/dashboard/transactions/[id]/page.tsx",         // the deal page's "Assign TC" picker lists the roster …
      "app/actions/multi-persona.ts",                     // … its writer, and the coordinator dashboard's own row
      "app/dashboard/coordinator/page.tsx",               // the coordinator's dashboard finds its own row
      "lib/transactions/tc-pool.ts",                      // THE assignment writer (moved out of multi-persona, wave 159 Y5) and
                                                          // the TC pool's roster facts: active, deal limit, live load
    ]
    const namesRoster = (src: string) => /["'`]transaction_coordinators["'`]/.test(src)
    const naming = files.filter((f) => raw(f).includes("transaction_coordinators") && namesRoster(stripComments(raw(f))))
    const secondResolvers = naming.filter((f) => f !== CROSSING && !ROSTER_SURFACES.includes(f))
    const deadEntries = ROSTER_SURFACES.filter((f) => !naming.includes(f))
    check(`§10 S1 ONE RESOLVER — the roster table is named in code by the crossing, by the roster's own ${ROSTER_SURFACES.length} surfaces (each still naming it — the list cannot hold a dead entry) and by NO other file; ${files.length} .ts/.tsx files under lib/ app/ components/ read, comment-stripped; ${naming.length} name it`,
      files.length > 1000 && naming.includes(CROSSING) && secondResolvers.length === 0 && deadEntries.length === 0, { secondResolvers, deadEntries })
    check("§10 S1 POSITIVE CONTROL — the finder recognises a read of the roster table in either quote style, and not a comment or a tombstone naming it",
      namesRoster(`const r = await svc.from("transaction_coordinators").select("id, user_id")`) && namesRoster(`read('transaction_coordinators', q)`)
      && !namesRoster(stripComments(`// transaction_coordinators.user_id is the person\nconst x = 1`)) && !namesRoster(stripComments(`/* TOMBSTONE: .from("transaction_coordinators") moved to the crossing */\nconst y = 2`)))

    // The shapes that take the column for a PERSON. Each finder is proven below on the line it was written for, quoted from
    // the commit before this section existed, and on the survivor that must NOT trip it.
    const PERSON = /user|agent/i
    const filteredByPerson = (src: string): string[] => [...src.matchAll(/\.(?:eq|neq|in)\(\s*["'](?:\w+\.)?coordinator_id["']\s*,\s*([^)]*)\)/g)].filter((m) => PERSON.test(m[1])).map((m) => m[0])
    const comparedToPerson = (src: string): string[] => [
      ...src.matchAll(/\bcoordinator_id\s*\)?\s*(?:===|!==|==|!=)\s*([\w.?!()[\]]+)/g),
      ...src.matchAll(/([\w.?!()[\]]+)\s*(?:===|!==|==|!=)\s*\(?[\w.?!\s]*\bcoordinator_id\b/g),
    ].filter((m) => PERSON.test(m[1])).map((m) => m[0])
    const toldAsPerson = (src: string): string[] => [...src.matchAll(/\b\w*(?:recipient|user|notif|audience|assignee|watcher)\w*\.(?:add|push)\(\s*[\w.?!()\s]*\bcoordinator_id\b[^)]*\)/gi)].map((m) => m[0])
    const aliasedToPerson = (src: string): string[] => src.split("\n").filter((l) =>
      /\b\w*(?:user|agent|assignee|recipient)\w*\s*(?::[^=\n]+)?=\s*\(?[\w.?!\s()]*?\bcoordinator_id\b(?:\s+as\s+[\w |]+)?\)?(?:\s*\?\?\s*null)?\s*;?\s*$/i.test(l)
      || /\b\w*(?:user|agent|assignee|recipient)\w*\s*:\s*[\w.?!]*\bcoordinator_id\b\s*(?:\?\?\s*null\s*)?[,}]/i.test(l))
    const lookedUpAsPerson = (src: string): string[] => [
      ...src.matchAll(/\b(?:agentIdToUser|resolveUserIdForAgentRecord|resolveUserIdsForAgentRecords)\([^)]*\bcoordinator_id\b/g),
      ...src.matchAll(/\.from\(\s*["'](?:users|agents)["']\s*\)(?:(?!\.from\()[^;]){0,300}?\.(?:eq|in)\(\s*["'](?:id|user_id)["']\s*,\s*[^)]*\bcoordinator_id\b/g),
    ].map((m) => m[0])
    const crossings = (src: string): string[] => [...filteredByPerson(src), ...comparedToPerson(src), ...toldAsPerson(src), ...aliasedToPerson(src), ...lookedUpAsPerson(src)]
    const naming2 = files.filter((f) => raw(f).includes("coordinator_id"))
    const hits = naming2.flatMap((f) => crossings(stripComments(raw(f))).map((h) => `${f}: ${h.trim().slice(0, 150)}`))
    check(`§10 S2 NO CLASS CROSSING — in the ${naming2.length} file(s) naming coordinator_id (of ${files.length} read, comment-stripped) no line filters the column by a person, compares it to one, puts it in a recipient list, names it as a user/agent value or hands it to a users/agents lookup`,
      naming2.length > 10 && hits.length === 0, hits.slice(0, 8))
    check("§10 S2 POSITIVE CONTROL — each finder recognises the line it was written for (the nine lines this lane retired, quoted from the commit before it)",
      filteredByPerson(`.eq("coordinator_id", params.userId)`).length === 1 && filteredByPerson(`.eq("transactions.coordinator_id", params.userId)`).length === 1
      && comparedToPerson(`return !!(txn as { coordinator_id?: string | null } | null)?.coordinator_id && (txn as { coordinator_id?: string | null }).coordinator_id === auth.userId`).length === 1
      && toldAsPerson(`if (txn?.coordinator_id) recipients.add(txn.coordinator_id)`).length === 1 && toldAsPerson(`if (txn.coordinator_id) recipients.push(txn.coordinator_id)`).length === 1
      && aliasedToPerson(`  const tcUserId = (txnFull as any)?.coordinator_id ?? null`).length === 1 && aliasedToPerson(`          assigneeUserId = tx?.coordinator_id ?? null`).length === 1
      && lookedUpAsPerson(`let coordinatorUserId = await agentIdToUser(supabase, row.coordinator_id as string | null)`).length === 1
      && lookedUpAsPerson(`const { data: u } = await supabase.from("users").select("id").eq("id", row.coordinator_id as string).maybeSingle()`).length === 1
      // …and the shapes nobody had written yet: the comparison the other way round, and the value named as a person in an object.
      && comparedToPerson(`if (auth.userId === t.coordinator_id) return true`).length === 1 && aliasedToPerson(`    user_id: txn.coordinator_id,`).length === 1)
    check("§10 S2 NEGATIVE CONTROL — the finders do not accuse the survivors: a filter by coordinator rows, the crossing's own lookup, a typeof test, a coordinator-row comparison, the row list the crossing builds, and the deal page's own alias",
      crossings(`svc.from("transactions").select("id").eq("brokerage_id", b).in("coordinator_id", mine.coordinatorIds)`).length === 0
      && crossings(`const coordinatorUserId: string | null = t.coordinator_id ? coordinator.userIdByCoordinatorId.get(t.coordinator_id) ?? null : null`).length === 0
      && crossings(`agentIds, coordinatorIds: typeof row.coordinator_id === "string" ? [row.coordinator_id] : [], teamIds: [],`).length === 0
      && crossings(`return assignments.filter((a) => a.coordinator_id === coordinatorId)`).length === 0
      && crossings(`if (onDeal && a.coordinator_id && !onDeal.includes(a.coordinator_id)) onDeal.push(a.coordinator_id)`).length === 0
      && crossings(`const currentCoordinatorId = txnCoordinatorRow?.coordinator_id ?? null`).length === 0
      && crossings(`agentId: d.agent_id ?? null, coordinatorUserId: d.coordinator_id ? coordUser.get(String(d.coordinator_id)) ?? null : null })`).length === 0)

    // The four readers this lane was opened for each ride the crossing (the three notifiers are DRIVEN by their own proofs:
    // test:deal-save-huddle, test:wave157-n, test:wave158-m and the cda-closing canary; the brief is driven above).
    const ridesBoth = (src: string) => /\bresolveDealCoordinatorUserIds\(/.test(src) && /\bresolveUserIds?ForAgentRecords?\(/.test(src)
    const huddle = stripComments(raw("lib/kernel/deal-save-huddle.ts")), escalation = stripComments(raw("lib/transactions/notification-service.ts")), reaper = stripComments(raw("lib/transactions/cda-delivery-reaper.ts"))
    const briefSrc = stripComments(raw("lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts"))
    check("§10 S3 the save huddle's deal team, the delivery-failure escalation and the CDA delivery reaper each cross the coordinator through resolveDealCoordinatorUserIds and the agent through lib/kernel/agent-identity; the coordinator's brief asks resolveAssignedWork and names coordinator_id nowhere",
      ridesBoth(huddle) && ridesBoth(escalation) && ridesBoth(reaper) && /\bresolveAssignedWork\(/.test(briefSrc) && !/coordinator_id/.test(briefSrc),
      { huddle: ridesBoth(huddle), escalation: ridesBoth(escalation), reaper: ridesBoth(reaper), brief: /\bresolveAssignedWork\(/.test(briefSrc), briefNamesColumn: /coordinator_id/.test(briefSrc) })
    check("§10 S3 POSITIVE CONTROL — the finder needs BOTH crossings: the coordinator's alone, or the agent's alone, does not pass",
      !ridesBoth(`const c = await resolveDealCoordinatorUserIds(svc, b, [id])`) && !ridesBoth(`const u = await resolveUserIdForAgentRecord(svc, row.agent_id)`) && ridesBoth(`await resolveUserIdsForAgentRecords(s, b, [a]); await resolveDealCoordinatorUserIds(s, b, [t])`))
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
  // WORDING MOVED (LP2): the brokerages table's tenant key is its own id, so the tenant's own row pinned by the session's
  // brokerageId is pinned. Any other table, or any other id, is still a finding.
  const unpinned = (src: string) => fromLines(src).filter((l) => !/\.eq\(\s*["']brokerage_id["']/.test(l) && !/\.from\("brokerages"\)[^\n]*\.eq\("id", viewer\.brokerageId\)/.test(l))
  check("POSITIVE CONTROL — a brokerages row read by any other id is still unpinned", unpinned(`await svc.from("brokerages").select("name").eq("id", input.brokerageId)`).length === 1)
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
  its own form); a deal is placed by its PRIMARY agent (agent_id, else the first side) on both deal rules; no live readback.
  §9: the two client components are judged by their comment-stripped source and the server door they call, not rendered; the race
  between the origin read and the lift (the person stopping in between) is held by the lift's own predicates, not driven; a staff
  hold left open by the person's reopen and followed by an evidence-less system stop would read as that staff hold (none live).
  §10: the source finders read one line (the users/agents lookup: one statement) — a column value carried through a neutrally named
  variable, a recipient list under another name, or a table name held in a variable is not seen; a quoted call inside a string
  would be counted (none today). The brief's embed and head-count are answered by the recorder from the same rows, not by
  PostgREST; its cache is read by user and day with no tenant pin (forceRegenerate skips it here). The CLOSING gates and the
  tutor read the deal's own column only — a coordinator assigned ONLY by an assignment row is on the deal desk and in every
  notice, and is not admitted at those gates (an owner decision, not judged here). The three notifiers are driven by their own
  proofs (test:deal-save-huddle, test:wave157-n, test:wave158-m, the cda-closing canary); the "use server" portal doors and the
  delivery-failure escalation are held by S2/S3 alone. Nothing here is a live readback: the tenant has 0 coordinator rows.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
