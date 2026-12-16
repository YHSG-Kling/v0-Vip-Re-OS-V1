/**
 * scripts/wave159-y6-guard.ts — WAVE 159 ROUND Y, LANE Y6 (the owner's post-certification corrections of 2026-12-09).
 *
 *   G159-N13 — COMPLIANCE WRITE AUTHORITY ACROSS THE DEAL LIFECYCLE (addendum §2D). An authorized compliance officer reads,
 *              corrects, saves and reviews a deal inside their tenant AND office jurisdiction (their recorded compliance grant);
 *              never acts as a party (sign, amend an executed contract), never changes a commission term unilaterally, never
 *              holds the payment authority; after closing a change is an APPEND-ONLY correction entry with actor stamps; a
 *              signed original is never deleted; a coordinator sends an addendum only after the agent approved that EXACT revision.
 *   G159-N25 — PLATFORM STAFF ACT-AS FOR SELLER DECISIONS (addendum DG-09). Platform READ stays; a platform WRITE to a tenant's
 *              seller-decision log needs a recorded support grant on an active FULL session (reason, duration, tenant,
 *              before/after, audience, an INDEPENDENT approval — or a bounded break-glass that another staff member reviews);
 *              never self-approval; a bare platform role writes nothing (the N25 NEGATIVE).
 *
 * Every rule DRIVES the real product module (imported from ROOT) on the in-memory client (scripts/in-memory-supabase.ts) with the
 * session seams stubbed at the module boundary (createClient / createServiceClient / getAgentContext / next/*); the action ledger,
 * the compliance write rail, the deal desk, the support-grant decision and the decision logger are the REAL ones. Source checks
 * read comment-stripped source (scripts/strip-comments.ts) and carry a positive control. No live database, no provider, no send.
 * Dates are derived from the run's own clock (never a calendar fixture judged against the real clock). Nothing is written inside
 * the repository.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-y6-guard.ts
 * Red at base:  W159Y6_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-y6-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159Y6_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}
/** Plain English for a person: no snake_case token, no raw uuid. */
const ENGLISH = (s: unknown) => typeof s === "string" && s.length > 0 && !/\b[a-z]+_[a-z_]+\b/.test(s) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Y6 = { mem: null as MemClient | null, authUser: null as null | { id: string; email: string | null; last_sign_in_at?: string }, session: null as unknown }
const S = "globalThis.__Y6"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.mem.from(t), storage: { from: () => ({ remove: async () => ({ data: [], error: null }) }) } } }; export async function createServerClient(){ return (await createClient()) }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-y6-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){}",
  // No model is ever called in this proof: every value export of lib/ai/models.ts is present and the model calls refuse.
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam: no model call in this proof") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return ${S}.session ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }`,
  // teams.team_lead_id → the led team; agents.team_id → the agent's team (the real one asks a database function).
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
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
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const call = async (f: any, ...a: any[]): Promise<any> => (f ? quiet(() => f(...a)) : { absent: true })

// ── the world: one tenant with two offices, a second tenant, platform staff (fixed uuid-shaped ids) ─────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const U_OWN = id("a", 1), U_AG1 = id("a", 2), U_AG2 = id("a", 3), U_CO = id("a", 4), U_CO1 = id("a", 5), U_ADM = id("a", 6), U_AGB = id("b", 1)
const U_STAFF = id("5", 1), U_STAFF2 = id("5", 2), U_MKT = id("5", 3), U_STAFF3 = id("5", 4)
const AG1 = id("c", 1), AG2 = id("c", 2), AGB = id("c", 3)
const DA1 = id("d", 1), DA2 = id("d", 2), DA_CLOSED = id("d", 3), DB1 = id("d", 4)
const DOC_SIGNED = id("6", 1), DOC_CLOSED = id("6", 2), DOC_DRAFT = id("6", 3)
const LS_A1 = id("8", 1), LS_B1 = id("8", 2), SESS = id("9", 1)
const RUN = Date.now()
const at = (minutes: number) => new Date(RUN + minutes * 60_000).toISOString()
const V0 = at(-600), VSTALE = at(-900)
const WHY = "The buyer's legal name is misspelled on the deal record"
const SESSION_WHY = "Tenant asked support to repair the presentation log"

function seedOf(): Record<string, Row[]> {
  const usr = (uid: string, b: string | null, t: string | null, location_id: string | null = null, platform_role: string | null = null): Row => ({ id: uid, brokerage_id: b, user_type: t, platform_role, location_id, team_id: null, email: `seat-${uid.slice(-2)}@example.test` })
  const deal = (did: string, b: string, agent: string, status = "active", stage = "UNDER_CONTRACT"): Row =>
    ({ id: did, brokerage_id: b, agent_id: agent, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status, stage, updated_at: V0, deleted_at: null, property_address: "12 Elm Street", property_city: "Pace", property_state: "FL", property_zip: "32571", client_name: "Averey Buyer" })
  return {
    brokerages: [{ id: BA, plan_tier: "multi_location", billing_metadata: { provisioning: { owner_user_id: U_OWN } }, name: "Alpha Realty" }, { id: BB, plan_tier: "multi_location", billing_metadata: {}, name: "Beta Homes" }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LB1, brokerage_id: BB, status: "active", managing_broker_user_id: null }],
    teams: [],
    users: [
      usr(U_OWN, BA, "broker_owner"), usr(U_AG1, BA, "agent", LA1), usr(U_AG2, BA, "agent", LA2), usr(U_CO, BA, "compliance_officer"), usr(U_CO1, BA, "compliance_officer"),
      usr(U_ADM, BA, "admin"), usr(U_AGB, BB, "agent", LB1),
      // platform staff: platform_role only (CLAUDE.md §4). U_MKT's role does not include acting in a tenant.
      usr(U_STAFF, null, null, null, "support"), usr(U_STAFF2, null, null, null, "support"), usr(U_MKT, null, null, null, "marketing"), usr(U_STAFF3, null, null, null, "admin"),
    ],
    // Office staff grant extra rights through the EXISTING rights mechanism: the owner's tenant grant; the officer U_CO1's office-1 grant.
    organization_members: [
      { id: id("7", 1), brokerage_id: BA, user_id: U_OWN, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("7", 2), brokerage_id: BA, user_id: U_CO1, scope_kind: "location", location_id: LA1, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      { id: AG1, user_id: U_AG1, brokerage_id: BA, team_id: null, location_id: LA1, is_active: true }, { id: AG2, user_id: U_AG2, brokerage_id: BA, team_id: null, location_id: LA2, is_active: true },
      { id: AGB, user_id: U_AGB, brokerage_id: BB, team_id: null, location_id: LB1, is_active: true },
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [],
    transactions: [deal(DA1, BA, AG1), deal(DA2, BA, AG2), deal(DA_CLOSED, BA, AG1, "closed", "CLOSED"), deal(DB1, BB, AGB)],
    transaction_timeline: [],
    transaction_documents: [
      { id: DOC_SIGNED, brokerage_id: BA, transaction_id: DA1, status: "approved", signature_status: { is_signed: true }, storage_url: null, doc_type: "purchase_contract" },
      { id: DOC_CLOSED, brokerage_id: BA, transaction_id: DA_CLOSED, status: "approved", signature_status: null, storage_url: null, doc_type: "inspection_report" },
      { id: DOC_DRAFT, brokerage_id: BA, transaction_id: DA1, status: "uploaded", signature_status: null, storage_url: null, doc_type: "inspection_report" },
    ],
    listings: [{ id: LS_A1, brokerage_id: BA, agent_id: AG1, status: "active" }, { id: LS_B1, brokerage_id: BB, agent_id: AGB, status: "active" }],
    activities: [{ id: id("4", 1), brokerage_id: BA, listing_id: LS_A1, entity_type: "listing", entity_id: LS_A1, activity_type: "seller.decision.transition", metadata: { to_state: "SELLER_PRESENTATION_READY" }, created_at: at(-120) }],
    notifications: [], agent_action_ledger: [], superadmin_audit_log: [],
    platform_impersonation_sessions: [],
  }
}
function world(mutate?: (seed: Record<string, Row[]>) => void): MemClient {
  const seed = seedOf()
  if (mutate) mutate(seed)
  return memSupabase(seed, { uuidIds: true, stampCreatedAt: true } as any)
}
const rowsOf = (w: MemClient, t: string) => (w.tables[t] ?? []) as Row[]
const ledgerRows = (w: MemClient, action: string) => rowsOf(w, "agent_action_ledger").filter((r) => r.action === action)
const dealOf = (w: MemClient, did: string) => rowsOf(w, "transactions").find((r) => r.id === did)!
const sellerRows = (w: MemClient) => rowsOf(w, "activities").filter((r) => String(r.activity_type ?? "").startsWith("seller."))
const grantRows = (w: MemClient, action: string) => rowsOf(w, "superadmin_audit_log").filter((r) => r.action === action)

type Seat = { userId: string; userType: string; brokerageId: string | null; agentId?: string | null }
const seatOf: Record<string, Seat> = {
  agent1: { userId: U_AG1, userType: "agent", brokerageId: BA, agentId: AG1 }, agent2: { userId: U_AG2, userType: "agent", brokerageId: BA, agentId: AG2 },
  officerOffice1: { userId: U_CO1, userType: "compliance_officer", brokerageId: BA }, officerNoGrant: { userId: U_CO, userType: "compliance_officer", brokerageId: BA },
  owner: { userId: U_OWN, userType: "broker_owner", brokerageId: BA },
}
/** Sign a seat in (getAgentContext + the cookie client's auth user) on world `w` for the length of `f`. */
async function signedIn<R>(w: MemClient, s: Seat, f: () => Promise<R>, extra: Record<string, unknown> = {}): Promise<R> {
  const prev = { mem: G.__Y6.mem, session: G.__Y6.session, authUser: G.__Y6.authUser }
  G.__Y6.mem = w
  G.__Y6.session = { userId: s.userId, agentId: s.agentId ?? null, brokerageId: s.brokerageId, teamId: null, userType: s.userType, role: s.userType, isAuthenticated: true, isImpersonating: false, impersonatorUserId: null, ...extra }
  // last_sign_in_at (wave 159 round QZ, lane QP): a sign-in from this run, so a door that needs step-up (a FULL act-as on a
  // customer's workspace, lib/auth/platform-guard.ts:requirePlatformStepUp) sees a fresh session. Derived from the run clock.
  G.__Y6.authUser = { id: s.userId, email: `seat-${s.userId.slice(-2)}@example.test`, last_sign_in_at: new Date().toISOString() }
  try { return await f() } finally { G.__Y6.mem = prev.mem; G.__Y6.session = prev.session; G.__Y6.authUser = prev.authUser }
}
/** A platform staff member signed in (the cookie client's auth user only; their seat is resolved by the door). */
const staffIn = <R,>(w: MemClient, uid: string, f: () => Promise<R>) => signedIn(w, { userId: uid, userType: "", brokerageId: null }, f, { isAuthenticated: true })
const session = (mode: "full" | "read_only", target: string | null = U_AG1, actor = U_STAFF, reason: string | null = SESSION_WHY): Row =>
  ({ id: SESS, actor_user_id: actor, actor_email: "staff@example.test", target_brokerage_id: BA, target_user_id: target, mode, reason, started_at: at(-1), expires_at: at(29), ended_at: null })
let grantSeq = 0
const approval = (by: string, extra: Record<string, unknown> = {}): Row =>
  ({ id: id("3", ++grantSeq), action: "support_grant.approve", actor_user_id: by, target_type: "impersonation_session", target_id: SESS, created_at: at(0),
     details: { purpose: "seller_decision_log", brokerage_id: BA, session_actor_user_id: U_STAFF, audience: "listing_agent", reason: "Verified the tenant's ticket and the fix", expires_at: at(29), ...extra } })

async function main() {
  console.log(`WAVE 159 ROUND Y — LANE Y6 GUARD (G159-N13, G159-N25)  root: ${AT_BASE ? ROOT : "worktree"}`)
  G.__Y6.mem = world()

  // ═══ N13 · A — the deal desk: the compliance officer works deals inside the recorded jurisdiction, never as a party ══════════
  section("N13 · A — lib/transactions/role-guard.ts decideDealDesk: jurisdiction (addendum §2D) and the party act (OC-4)")
  const RG = await load("lib/transactions/role-guard.ts")
  const desk = fn(RG, "decideDealDesk")
  check("N13 the deal desk loads", !!desk, RG.__err)
  {
    const d = (s: Seat, tx: string, act?: "review" | "deal") => signedIn(G.__Y6.mem, s, () => call(desk, { userId: s.userId, role: s.userType, brokerageId: s.brokerageId, transactionId: tx, ...(act ? { act } : {}) }))
    const inGrant = await d(seatOf.officerOffice1, DA1), outGrant = await d(seatOf.officerOffice1, DA2), noGrant = await d(seatOf.officerNoGrant, DA1), party = await d(seatOf.officerOffice1, DA1, "deal")
    check("N13 POSITIVE — the officer granted office 1 works the office-1 deal on the desk (via compliance_review)", inGrant?.allowed === true && inGrant.via === "compliance_review", inGrant)
    check("N13 NEGATIVE (RED AT BASE) — the same officer is refused the office-2 deal, and an officer with NO recorded grant in this two-office tenant is refused the office-1 deal (outside_office, in words)",
      outGrant?.allowed === false && outGrant.code === "outside_office" && noGrant?.allowed === false && noGrant.code === "outside_office" && ENGLISH(outGrant.reason), { outGrant, noGrant })
    check("N13 NEGATIVE — a party act (sign, amend an executed contract, commit a party, move money: act \"deal\") refuses the officer even in grant (compliance_review)", party?.allowed === false && party.code === "compliance_review", party)
    const own = await d(seatOf.owner, DA2)
    check("N13 CONTROL — the owner (recorded tenant grant) still works the office-2 deal: only the officer's reach narrowed", own?.allowed === true, own)
    const oneOffice = world((s) => { s.locations[1].status = "inactive" })
    const single = await signedIn(oneOffice, seatOf.officerNoGrant, () => call(desk, { userId: U_CO, role: "compliance_officer", brokerageId: BA, transactionId: DA2 }))
    check("N13 CONTROL — in a tenant with ONE active office the officer with no recorded grant works every deal (unchanged: the tenant is the jurisdiction)", single?.allowed === true && single.via === "compliance_review", single)
  }

  // ═══ N13 · B — the deal record: the officer's correction, and the closed deal's append-only correction entry ═══════════════════
  section("N13 · B — app/actions/transactions.ts updateTransaction: in-jurisdiction correction, post-close correction entry, refusals")
  const TX = await load("app/actions/transactions.ts")
  const upd = fn(TX, "updateTransaction")
  check("N13 the deal record door loads (updateTransaction)", !!upd, TX.__err)
  {
    const w = world()
    const fix = (s: Seat, did: string, u: Record<string, unknown>, c?: Record<string, unknown>) => signedIn(w, s, () => call(upd, did, u, c))
    const C = { reason: WHY, expectedVersion: V0 }
    const pos = await fix(seatOf.officerOffice1, DA1, { client_name: "Avery Buyer" }, C)
    const posLedger = ledgerRows(w, "compliance.deal.correct")
    check("N13 POSITIVE (RED AT BASE) — the officer granted office 1 corrects the office-1 deal's client name with a reason and the version on screen: saved, the version moves, ONE executed compliance.deal.correct receipt carrying before → after",
      pos?.success === true && dealOf(w, DA1).client_name === "Avery Buyer" && dealOf(w, DA1).updated_at !== V0 && posLedger.length === 1 && posLedger[0].status === "executed"
        && JSON.stringify(posLedger[0]).includes("Averey Buyer") && JSON.stringify(posLedger[0]).includes("Avery Buyer"), { pos, posLedger })
    const before2 = JSON.stringify(dealOf(w, DA2))
    const far = await fix(seatOf.officerOffice1, DA2, { client_name: "Blake Buyer" }, C)
    const noGrant = await fix(seatOf.officerNoGrant, DA2, { client_name: "Blake Buyer" }, C)
    check("N13 NEGATIVE — the same officer on the office-2 deal, and an officer with no recorded grant: refused in plain English, the deal UNCHANGED",
      far?.success === false && ENGLISH(far.error) && noGrant?.success === false && JSON.stringify(dealOf(w, DA2)) === before2, { far, noGrant })
    // OC-4: a REFUSED compliance correction still leaves its audit row (settled failed, never executed) — the desk lets an officer
    // refused only for being outside the grant through to the ONE compliance write, which records the refusal.
    const refusedRows = ledgerRows(w, "compliance.deal.correct").filter((r) => r.status !== "executed")
    check("N13 NEGATIVE — each of those two refusals leaves ONE audit row (compliance.deal.correct, settled failed, the refusal code kept); positive control: the earlier save is the only executed row",
      refusedRows.length === 2 && refusedRows.every((r) => r.status === "failed" && JSON.stringify(r).includes("outside_scope"))
        && ledgerRows(w, "compliance.deal.correct").filter((r) => r.status === "executed").length === 1, refusedRows)
    const w2 = world()
    const fix2 = (s: Seat, did: string, u: Record<string, unknown>, c?: Record<string, unknown>) => signedIn(w2, s, () => call(upd, did, u, c))
    const before1 = JSON.stringify(dealOf(w2, DA1))
    const refused = {
      noReason: await fix2(seatOf.officerOffice1, DA1, { client_name: "Avery Buyer" }, { expectedVersion: V0 }),
      stale: await fix2(seatOf.officerOffice1, DA1, { client_name: "Avery Buyer" }, { reason: WHY, expectedVersion: VSTALE }),
      commission: await fix2(seatOf.officerOffice1, DA1, { commissionPercentage: 2.5 }, C),
      status: await fix2(seatOf.officerOffice1, DA1, { status: "closed" }, C),
      agent: await fix2(seatOf.officerOffice1, DA1, { agent_id: AG2 }, C),
    }
    check("N13 NEGATIVE — no reason, a stale version, a commission term (never changed unilaterally), the status (its own gated door) and a reassignment: each refused, the deal UNCHANGED",
      Object.values(refused).every((r: any) => r?.success === false && typeof r.error === "string") && JSON.stringify(dealOf(w2, DA1)) === before1, refused)

    // After closing: an append-only correction entry with actor stamps.
    const w3 = world()
    const fix3 = (s: Seat, did: string, u: Record<string, unknown>, c?: Record<string, unknown>) => signedIn(w3, s, () => call(upd, did, u, c))
    const closedBefore = JSON.stringify(dealOf(w3, DA_CLOSED))
    const agNoReason = await fix3(seatOf.agent1, DA_CLOSED, { client_name: "Avery Buyer" })
    const agStale = await fix3(seatOf.agent1, DA_CLOSED, { client_name: "Avery Buyer" }, { reason: WHY, expectedVersion: VSTALE })
    check("N13 NEGATIVE (RED AT BASE: a closed deal was overwritten like an open one) — the deal's own agent changes a CLOSED deal with no reason, or on a stale version: refused in plain English, the deal UNCHANGED, no history line",
      agNoReason?.success === false && ENGLISH(agNoReason.error) && agStale?.success === false && JSON.stringify(dealOf(w3, DA_CLOSED)) === closedBefore && rowsOf(w3, "transaction_timeline").length === 0, { agNoReason, agStale })
    const agFix = await fix3(seatOf.agent1, DA_CLOSED, { client_name: "Avery Buyer" }, C)
    const line = rowsOf(w3, "transaction_timeline").find((r) => r.activity_type === "transaction_corrected")
    const m = (line?.metadata ?? {}) as Record<string, any>
    check("N13 POSITIVE (RED AT BASE) — the same agent with a reason and the version: saved, and ONE correction entry APPENDED to the deal's history — who (performed_by), the seat, why, before → after, post_close",
      agFix?.success === true && dealOf(w3, DA_CLOSED).client_name === "Avery Buyer" && !!line && line.performed_by === U_AG1 && m.post_close === true && m.reason === WHY
        && m.before?.client_name === "Averey Buyer" && m.after?.client_name === "Avery Buyer" && m.seat === "agent" && ledgerRows(w3, "transaction.details.correct").length === 1, { agFix, line })
    const coFix = await signedIn(w3, seatOf.officerOffice1, () => call(upd, DA_CLOSED, { client_name: "Avery J. Buyer" }, { reason: WHY, expectedVersion: dealOf(w3, DA_CLOSED).updated_at }))
    const lines = rowsOf(w3, "transaction_timeline").filter((r) => r.activity_type === "transaction_corrected")
    check("N13 POSITIVE (RED AT BASE) — the officer granted office 1 corrects the same CLOSED deal after it: a SECOND entry is appended (the first is untouched), stamped with the officer and their grant",
      coFix?.success === true && lines.length === 2 && lines[0].performed_by === U_AG1 && (lines[0].metadata as any)?.after?.client_name === "Avery Buyer"
        && lines[1].performed_by === U_CO1 && (lines[1].metadata as any)?.seat === "compliance_officer" && !!(lines[1].metadata as any)?.grant_basis && (lines[1].metadata as any)?.post_close === true, { coFix, lines })
    const upd2 = w3.writes.filter((x) => x.table === "transaction_timeline" && x.op !== "insert").length
    check("N13 — the history is only ever INSERTED into (0 updates, 0 deletes of transaction_timeline across every correction above); positive control: the write log saw the 2 inserts",
      upd2 === 0 && w3.writes.filter((x) => x.table === "transaction_timeline" && x.op === "insert").length === 2, { upd2 })
  }

  // ═══ N13 · C — the signed original is kept ═════════════════════════════════════════════════════════════════════════════════
  section("N13 · C — app/actions/documents.ts deleteDocument: a signed original and a closed deal's documents are never deleted")
  const DOCS = await load("app/actions/documents.ts")
  const del = fn(DOCS, "deleteDocument")
  check("N13 the document door loads (deleteDocument)", !!del, DOCS.__err)
  {
    const w = world()
    const signed = await signedIn(w, seatOf.agent1, () => call(del, DOC_SIGNED))
    const closed = await signedIn(w, seatOf.agent1, () => call(del, DOC_CLOSED))
    const other = await signedIn(w, seatOf.agent2, () => call(del, DOC_DRAFT))
    const kept = (d: string) => rowsOf(w, "transaction_documents").some((r) => r.id === d)
    check("N13 NEGATIVE (RED AT BASE) — the deal's own agent cannot delete the SIGNED purchase contract, nor a document of a CLOSED deal; an agent of another office cannot delete the open deal's draft: each refused in plain English, every row kept",
      signed?.success === false && ENGLISH(signed.error) && closed?.success === false && ENGLISH(closed.error) && other?.success === false && kept(DOC_SIGNED) && kept(DOC_CLOSED) && kept(DOC_DRAFT), { signed, closed, other })
    const draft = await signedIn(w, seatOf.agent1, () => call(del, DOC_DRAFT))
    // (At base this control also reads red: the other office's agent had already deleted the draft, so the row is gone.)
    check("N13 POSITIVE CONTROL — the same agent deletes the unsigned draft of the open deal (the refusals above are the rule, not a broken door)", draft?.success === true && !kept(DOC_DRAFT), draft)
  }

  // ═══ N13 · D — the rules held elsewhere (source, comment-stripped, each with its positive control) ═══════════════════════════
  section("N13 · D — the addendum's exact-revision approval, the payment authority, and the listing branch of the review notes")
  {
    const add = code("lib/esign/addendum-signature-request.ts")
    const gateDef = /async function agentApprovalGate\([\s\S]*?\n}\n/.exec(add)?.[0] ?? ""
    const sends = (add.match(/await agentApprovalGate\(/g) ?? []).length
    check("N13 POSITIVE CONTROL — the finder sees the specimen's exact-revision compare", /d\.digest !== review\.digest/.test("if (d.digest !== review.digest) return refuse(\"approval_stale\")"))
    check("N13 — a coordinator's addendum is sent only after the assigned agent approved that EXACT revision: agentApprovalGate compares the revision's sha256 digest with the approved one (approval_stale) and both send paths ask it (driven by test:wave157-o1)",
      /d\.digest !== review\.digest\)\s*return refuse\("approval_stale"\)/.test(gateDef) && sends >= 2, { sends, gate: gateDef.length })
    const CDA = await load("lib/transactions/cda-signing-policy.ts")
    const sign = fn(CDA, "canBrokerSignCda"), send = fn(CDA, "canSendCdaToTitle")
    const ROLE = await load("lib/auth/resolve-user-role.ts")
    const fin: Set<string> | null = ROLE?.BROKERAGE_FINANCE_ADMIN_USER_TYPES instanceof Set ? ROLE.BROKERAGE_FINANCE_ADMIN_USER_TYPES : null
    const coSign = sign?.({ status: "approved", brokerSigned: false, role: "compliance_officer" }), brSign = sign?.({ status: "approved", brokerSigned: false, role: "broker" })
    const coSendUnsigned = send?.({ status: "approved", brokerSigned: false, role: "compliance_officer" }), coSendSigned = send?.({ status: "approved", brokerSigned: true, role: "compliance_officer" })
    check("N13 — the payment authority is never the compliance officer's: the officer cannot apply the broker's signature on a disbursement authorization (a broker can — positive control), cannot release one the broker has not signed, and is outside the brokerage finance tier (which holds broker)",
      coSign?.ok === false && brSign?.ok === true && coSendUnsigned?.ok === false && coSendUnsigned?.error === "broker_signature_required" && coSendSigned?.ok === true
        && !!fin && fin.has("broker") && !fin.has("compliance_officer"), { coSign, brSign, coSendUnsigned, coSendSigned, fin: fin ? [...fin] : null })
    const notes = code("app/actions/deal-review-notes.ts")
    check("N13 (RED AT BASE) — the review-notes door places a compliance officer's LISTING note through the officer's grant (complianceGrantReach), as the deal desk does (positive control: the desk asks it too)",
      /complianceGrantReach\(/.test(notes) && /complianceGrantReach\(/.test(code("lib/transactions/role-guard.ts")))
  }

  // ═══ N25 · A — the support-grant decision (PURE) ══════════════════════════════════════════════════════════════════════════════
  section("N25 · A — lib/platform/impersonation.ts decideSupportGrant: independent approval, bounded break-glass, never self-approval")
  const IMP = await load("lib/platform/impersonation.ts")
  const decide = fn(IMP, "decideSupportGrant")
  check("N25 the support-grant decision loads (RED AT BASE: it did not exist)", !!decide, IMP.__err ?? "decideSupportGrant absent")
  {
    const NOW = new Date(RUN)
    const sess = (over: Record<string, unknown> = {}) => ({ id: SESS, actorUserId: U_STAFF, targetBrokerageId: BA, targetUserId: U_AG1, mode: "full", reason: SESSION_WHY, startedAt: at(-1), expiresAt: at(29), endedAt: null, actorStillCan: true, ...over })
    const appr = (over: Record<string, unknown> = {}) => ({ approverUserId: U_STAFF2, approverStillCan: true, createdAt: at(0), purpose: "seller_decision_log", brokerageId: BA, sessionActorUserId: U_STAFF, audience: "listing_agent", reason: "Verified the ticket", expiresAt: at(29), ...over })
    const glass = (over: Record<string, unknown> = {}) => ({ declaredBy: U_STAFF, createdAt: at(0), purpose: "seller_decision_log", reason: "The seller's closing is in an hour and the log is wrong", audience: "tenant_admins", expiresAt: at(15), ...over })
    const D = (f: Record<string, unknown>, now = NOW): any => (decide ? decide({ session: sess(), approvals: [], breakGlass: [], reviews: [], now, tenantId: BA, purpose: "seller_decision_log", ...f }) : { ok: null })
    const approved = D({ approvals: [appr()] })
    check("N25 POSITIVE — another impersonate-capable staff member's standing approval (audience, reason) grants the session: basis approved, the approver named, valid only until the session ends",
      approved.ok === true && approved.basis === "approved" && approved.approverUserId === U_STAFF2 && approved.audience === "listing_agent" && Date.parse(approved.validUntil) <= Date.parse(at(29)), approved)
    const bg = D({ breakGlass: [glass()] }), bgUpheld = D({ breakGlass: [glass()], reviews: [{ reviewerUserId: U_STAFF2, reviewerStillCan: true, verdict: "upheld", createdAt: at(1) }] })
    check("N25 POSITIVE — a break-glass by the session's own actor grants for at most 15 minutes, review pending; upheld by another staff member, no longer pending",
      bg.ok === true && bg.basis === "break_glass" && bg.reviewPending === true && Date.parse(bg.validUntil) <= RUN + 15 * 60_000 + 1_000 && bgUpheld.ok === true && bgUpheld.reviewPending === false, { bg, bgUpheld })
    const neg: Record<string, any> = {
      self: D({ approvals: [appr({ approverUserId: U_STAFF })] }),
      none: D({}),
      noSession: D({ session: null }),
      readOnly: D({ session: sess({ mode: "read_only" }), approvals: [appr()] }),
      expired: D({ approvals: [appr()] }, new Date(RUN + 31 * 60_000)),
      otherTenant: D({ approvals: [appr()], tenantId: BB }),
      noReason: D({ session: sess({ reason: "" }), approvals: [appr()] }),
      tooLong: D({ session: sess({ expiresAt: at(24 * 60) }), approvals: [appr({ expiresAt: at(24 * 60) })] }),
      lostCap: D({ approvals: [appr({ approverStillCan: false })] }),
      actorLost: D({ session: sess({ actorStillCan: false }), approvals: [appr()] }),
      glassExpired: D({ breakGlass: [glass()] }, new Date(RUN + 16 * 60_000)),
      glassRejected: D({ breakGlass: [glass()], reviews: [{ reviewerUserId: U_STAFF2, reviewerStillCan: true, verdict: "rejected", createdAt: at(1) }] }),
      glassSelfReviewed: D({ breakGlass: [glass()], reviews: [{ reviewerUserId: U_STAFF, reviewerStillCan: true, verdict: "upheld", createdAt: at(1) }] }),
      glassShort: D({ breakGlass: [glass({ reason: "urgent" })] }),
      glassByOther: D({ breakGlass: [glass({ declaredBy: U_STAFF2 })] }),
      noAudience: D({ approvals: [appr({ audience: null })] }),
      purpose: D({ approvals: [appr()], purpose: "billing" }),
    }
    const want: Record<string, string | null> = { self: "self_approved", none: "not_approved", noSession: "no_session", readOnly: "read_only", expired: "session_expired", otherTenant: "tenant_mismatch", noReason: "reason_missing", tooLong: "duration_exceeded", lostCap: "approver_lost_capability", actorLost: "actor_cannot_impersonate", glassExpired: "break_glass_expired", glassRejected: "break_glass_rejected", glassShort: "reason_missing", glassByOther: "not_approved", noAudience: "not_approved", purpose: "unknown_purpose", glassSelfReviewed: null }
    const wrong = Object.entries(want).filter(([k, c]) => c === null ? !(neg[k]?.ok === true && neg[k].reviewPending === true) : !(neg[k]?.ok === false && neg[k].code === c && ENGLISH(neg[k].error))).map(([k]) => ({ k, got: neg[k] }))
    check("N25 NEGATIVE — self-approval, no approval, no session, a read-only session, an expired one, another tenant, no reason, a session longer than its limit, an approver who lost the capability, an actor who lost it, an expired / rejected / short-reasoned break-glass, another person's break-glass, no audience, an unknown purpose: each refused with its own code, in words; a SELF-review never clears the review",
      wrong.length === 0, wrong)
  }

  // ═══ N25 · B — the grant doors: an approval is recorded only by ANOTHER impersonate-capable staff member ═══════════════════════
  section("N25 · B — app/actions/superadmin/impersonation.ts decideSupportGrantAction / declareBreakGlassAction")
  const SA = await load("app/actions/superadmin/impersonation.ts")
  const approveDoor = fn(SA, "decideSupportGrantAction"), glassDoor = fn(SA, "declareBreakGlassAction")
  check("N25 the grant doors load (RED AT BASE: they did not exist)", !!approveDoor && !!glassDoor, SA.__err ?? "absent")
  {
    const w = world((s) => { s.platform_impersonation_sessions.push(session("full")) })
    const A = { sessionId: SESS, decision: "approve", reason: "Verified the tenant's ticket and the fix", audience: "listing_agent" }
    const self = await staffIn(w, U_STAFF, () => call(approveDoor, A))
    const mkt = await staffIn(w, U_MKT, () => call(approveDoor, A))
    const tenantSeat = await signedIn(w, seatOf.owner, () => call(approveDoor, A))
    check("N25 NEGATIVE — the staff member ON the session cannot approve it; a platform role without the act-in-a-tenant capability, and a tenant's own owner, cannot approve: refused in words, NO grant row",
      self?.ok === false && ENGLISH(self.error) && mkt?.ok === false && tenantSeat?.ok === false && grantRows(w, "support_grant.approve").length === 0, { self, mkt, tenantSeat })
    const ok = await staffIn(w, U_STAFF2, () => call(approveDoor, A))
    const row = grantRows(w, "support_grant.approve")[0]
    check("N25 POSITIVE — another support staff member approves: ONE support_grant.approve row on the platform audit log, naming the session, the approver, the tenant, the session's actor, the audience and the reason",
      ok?.ok === true && grantRows(w, "support_grant.approve").length === 1 && row?.actor_user_id === U_STAFF2 && row?.target_id === SESS && (row?.details as any)?.brokerage_id === BA
        && (row?.details as any)?.session_actor_user_id === U_STAFF && (row?.details as any)?.audience === "listing_agent" && String((row?.details as any)?.reason ?? "").length >= 10, { ok, row })
    const w2 = world((s) => { s.platform_impersonation_sessions.push(session("full")) })
    const short = await staffIn(w2, U_STAFF, () => call(glassDoor, { reason: "urgent", audience: "tenant_admins" }))
    const first = await staffIn(w2, U_STAFF, () => call(glassDoor, { reason: "The seller's closing is in an hour and the log is wrong", audience: "tenant_admins" }))
    const second = await staffIn(w2, U_STAFF, () => call(glassDoor, { reason: "Another emergency on the very same session", audience: "tenant_admins" }))
    const g = grantRows(w2, "support_grant.break_glass")
    check("N25 — a break-glass is bounded: a short reason is refused; the first is recorded once, valid at most 15 minutes; a second on the same session is refused",
      short?.ok === false && first?.ok === true && Date.parse(first.validUntil) <= Date.now() + 15 * 60_000 + 1_000 && second?.ok === false && g.length === 1 && g[0].actor_user_id === U_STAFF, { short, first, second, g: g.length })
    const selfReview = await staffIn(w2, U_STAFF, () => call(approveDoor, { sessionId: SESS, decision: "uphold", reason: "I reviewed my own break-glass" }))
    check("N25 NEGATIVE — the staff member who declared the break-glass cannot review it (independent review only); no review row", selfReview?.ok === false && grantRows(w2, "support_grant.break_glass_review").length === 0, selfReview)
  }

  // ═══ N25 · C — the seller-decision log: platform READ stays; a platform WRITE needs the grant ═════════════════════════════════
  section("N25 · C — app/actions/seller-decision-governance.ts: a bare platform role writes nothing; a granted support session writes with evidence")
  const SDG = await load("app/actions/seller-decision-governance.ts")
  const present = fn(SDG, "logPresentationActivity"), transition = fn(SDG, "logSellerDecisionTransition"), reversal = fn(SDG, "logSellerDecisionReversal"), history = fn(SDG, "getSellerDecisionHistory")
  check("N25 the seller-decision doors load", !!present && !!transition && !!reversal && !!history, SDG.__err)
  {
    const P = { listing_id: LS_A1, event_type: "assembled" }
    // The N25 NEGATIVE: a bare platform role (no session) writes nothing — in any tenant.
    const w0 = world()
    const bare = await staffIn(w0, U_STAFF, () => call(present, P))
    const bareAdmin = await staffIn(w0, U_STAFF3, () => call(present, { listing_id: LS_B1, event_type: "assembled" }))
    check("N25 NEGATIVE — a bare platform role with NO support session (support; platform admin) writes no tenant's seller-decision log: refused in words, 0 seller entries written",
      bare?.success === false && ENGLISH(bare.error) && bareAdmin?.success === false && sellerRows(w0).length === 1, { bare, bareAdmin })
    // A support session WITHOUT the grant: refused, and the refusal is recorded.
    const w1 = world((s) => { s.platform_impersonation_sessions.push(session("full")) })
    const ungranted = await staffIn(w1, U_STAFF, () => call(present, P))
    const refusedRow = grantRows(w1, "support_grant.write_refused")[0]
    check("N25 NEGATIVE (RED AT BASE: a support session wrote as the seat) — a FULL support session with no approval and no break-glass: refused in words, 0 seller entries written, ONE support_grant.write_refused row naming the door and why",
      ungranted?.success === false && ENGLISH(ungranted.error) && sellerRows(w1).length === 1 && grantRows(w1, "support_grant.write_refused").length === 1 && (refusedRow?.details as any)?.refused === "not_approved", { ungranted, refusedRow })
    const wSelf = world((s) => { s.platform_impersonation_sessions.push(session("full")); s.superadmin_audit_log.push(approval(U_STAFF)) })
    const selfApproved = await staffIn(wSelf, U_STAFF, () => call(present, P))
    const wRO = world((s) => { s.platform_impersonation_sessions.push(session("read_only")); s.superadmin_audit_log.push(approval(U_STAFF2)) })
    const readOnly = await staffIn(wRO, U_STAFF, () => call(present, P))
    const why = (w: MemClient) => (grantRows(w, "support_grant.write_refused")[0]?.details as any)?.refused ?? null
    check("N25 NEGATIVE — a session the staff member approved THEMSELVES, and a READ-ONLY session even with another's approval: refused, 0 seller entries written, each refusal recorded with its reason (self_approved, read_only)",
      selfApproved?.success === false && sellerRows(wSelf).length === 1 && why(wSelf) === "self_approved" && readOnly?.success === false && sellerRows(wRO).length === 1 && why(wRO) === "read_only",
      { selfApproved, readOnly, self: why(wSelf), ro: why(wRO) })
    const roRead = await staffIn(wRO, U_STAFF, () => call(history, LS_A1))
    check("N25 POSITIVE (RED AT BASE: the door read the staff member's own seat, which has no tenant) — platform READ stays: the read-only session reads the listing's decision history in the tenant it names",
      roRead?.success === true && Array.isArray(roRead.data) && roRead.data.length >= 1, roRead)
    // With ANOTHER staff member's approval: written, with the evidence.
    const w2 = world((s) => { s.platform_impersonation_sessions.push(session("full")); s.superadmin_audit_log.push(approval(U_STAFF2)) })
    const granted = await staffIn(w2, U_STAFF, () => call(present, P))
    const entry = sellerRows(w2).find((r) => r.activity_type === "seller.presentation.assembled")
    const acted = ((entry?.metadata ?? {}) as Record<string, any>).acted_as ?? {}
    const receipt = ledgerRows(w2, "seller.presentation.log_event")[0]
    const told = rowsOf(w2, "notifications")
    check("N25 POSITIVE (RED AT BASE) — with ANOTHER staff member's approval the session writes: ONE entry in the tenant, carrying acted_as (the session, the staff member, the seat acted for, basis approved, the approver, the reason, the audience, the window, BEFORE and AFTER)",
      granted?.success === true && !!entry && entry.brokerage_id === BA && acted.support_session_id === SESS && acted.impersonator_user_id === U_STAFF && acted.acting_for_user_id === U_AG1
        && acted.grant_basis === "approved" && acted.approver_user_id === U_STAFF2 && acted.audience === "listing_agent" && !!acted.grant_valid_until && acted.before?.activity_type === "seller.decision.transition" && acted.after?.activity_type === "seller.presentation", { granted, acted })
    check("N25 POSITIVE — the receipt names the accountable human (the staff member) with the support session and before → after; the audience (the listing's agent) is told in-app, in words",
      !!receipt && JSON.stringify(receipt).includes(U_STAFF) && JSON.stringify(receipt).includes("support_session") && told.length === 1 && told[0].user_id === U_AG1 && told[0].brokerage_id === BA && ENGLISH(told[0].title), { receipt: !!receipt, told })
    const declined = await staffIn(w2, U_STAFF, () => call(transition, { listing_id: LS_A1, from_state: "SELLER_PRESENTATION_READY", to_state: "SELLER_DECISION_DECLINED" }))
    const reversed = await staffIn(w2, U_STAFF, () => call(reversal, { listing_id: LS_A1, reversed_state: "SELLER_DECISION_READY", reversal_reason: "Wrong step recorded" }))
    check("N25 NEGATIVE — even with the grant, a support session never records the seller's own answer (declined) nor reverses a decision: refused, no new seller entry, each refusal recorded",
      declined?.success === false && reversed?.success === false && sellerRows(w2).length === 2 && grantRows(w2, "support_grant.write_refused").length === 2, { declined, reversed })
    // Break-glass: granted for 15 minutes, then refused.
    const w3 = world((s) => {
      s.platform_impersonation_sessions.push(session("full", null))
      s.superadmin_audit_log.push({ id: id("3", 900), action: "support_grant.break_glass", actor_user_id: U_STAFF, target_type: "impersonation_session", target_id: SESS, created_at: at(-20),
        details: { purpose: "seller_decision_log", brokerage_id: BA, session_actor_user_id: U_STAFF, audience: "tenant_admins", reason: "The seller's closing is in an hour and the log is wrong", expires_at: at(-5) } })
      s.platform_impersonation_sessions[0].started_at = at(-25)
      s.platform_impersonation_sessions[0].expires_at = at(5)
    })
    const lapsed = await staffIn(w3, U_STAFF, () => call(present, P))
    const lapsedRow = grantRows(w3, "support_grant.write_refused")[0]
    check("N25 NEGATIVE — on a tenant-level session, a break-glass declared 20 minutes ago has run out (15 minutes at most): refused, 0 seller entries written, the refusal recorded as break_glass_expired",
      lapsed?.success === false && sellerRows(w3).length === 1 && (lapsedRow?.details as any)?.refused === "break_glass_expired", { lapsed, lapsedRow })
    // Break-glass inside its window: written, basis break_glass, review pending, the tenant's admins told.
    const wg = world((s) => {
      s.platform_impersonation_sessions.push(session("full", null))
      s.superadmin_audit_log.push({ id: id("3", 901), action: "support_grant.break_glass", actor_user_id: U_STAFF, target_type: "impersonation_session", target_id: SESS, created_at: at(0),
        details: { purpose: "seller_decision_log", brokerage_id: BA, session_actor_user_id: U_STAFF, audience: "tenant_admins", reason: "The seller's closing is in an hour and the log is wrong", expires_at: at(15) } })
    })
    const glassed = await staffIn(wg, U_STAFF, () => call(present, P))
    const gEntry = sellerRows(wg).find((r) => r.activity_type === "seller.presentation.assembled")
    const gActed = ((gEntry?.metadata ?? {}) as Record<string, any>).acted_as ?? {}
    const gTold = rowsOf(wg, "notifications").map((n) => n.user_id).sort()
    check("N25 POSITIVE — a break-glass inside its 15 minutes writes on a tenant-level session: basis break_glass, no approver, review PENDING, acting for no named seat; the tenant's admins (owner and admin) are told",
      glassed?.success === true && !!gEntry && gActed.grant_basis === "break_glass" && gActed.approver_user_id === null && gActed.review_pending === true && gActed.acting_for_user_id === null
        && JSON.stringify(gTold) === JSON.stringify([U_OWN, U_ADM].sort()), { glassed, gActed, gTold })
    // Control: the listing's own agent (no session) writes as before, with no acted_as.
    const w4 = world()
    const agent = await signedIn(w4, seatOf.agent1, () => call(present, P))
    const own = sellerRows(w4).find((r) => r.activity_type === "seller.presentation.assembled")
    check("N25 CONTROL — the listing's own agent (no session) writes exactly as before: one entry, no acted_as, nobody notified", agent?.success === true && !!own && !((own.metadata ?? {}) as any).acted_as && rowsOf(w4, "notifications").length === 0, agent)
  }
  {
    // DG-09 "role-appropriate tenant selection": entering a customer's workspace is a support act (`impersonate`); a demo
    // workspace (brokerages.is_demo true) is a showroom any staff seat tours. Integrator, 2026-12-09, from Y6's finding.
    const enterDoor = fn(SA, "enterTenantAction")
    const BDEMO = id("1", 9)
    const sessionsOf = (w: MemClient) => rowsOf(w, "platform_impersonation_sessions")
    const withDemo = () => world((s) => { s.brokerages.push({ id: BDEMO, plan_tier: "solo_agent", billing_metadata: {}, name: "Showroom", is_demo: true }) })
    const wM = withDemo()
    const mktReal = await staffIn(wM, U_MKT, () => call(enterDoor, { brokerageId: BA, mode: "full", reason: "look around" }))
    check("N25 NEGATIVE (DG-09) — a marketing platform seat (no act-in-a-tenant capability) cannot open a customer's workspace: refused in words, NO session row, nothing audited (RED AT BASE: it opened one)",
      mktReal?.ok === false && ENGLISH(mktReal.error) && sessionsOf(wM).length === 0 && grantRows(wM, "impersonation.enter").length === 0, { mktReal, sessions: sessionsOf(wM).length })
    const wF = world((s) => { (s.brokerages[0] as any).is_demo = null })
    const mktNull = await staffIn(wF, U_MKT, () => call(enterDoor, { brokerageId: BA, mode: "full", reason: "look around" }))
    check("N25 NEGATIVE (fail closed) — a workspace whose demo flag is null is a customer's workspace: the marketing seat is refused, no session row",
      mktNull?.ok === false && sessionsOf(wF).length === 0, mktNull)
    const wD = withDemo()
    const mktDemo = await staffIn(wD, U_MKT, () => call(enterDoor, { brokerageId: BDEMO, mode: "full", reason: "demo showcase live tour" }))
    check("N25 POSITIVE (DG-09) — the same marketing seat tours the demo workspace: one session row on the showroom, actor the marketing seat",
      mktDemo?.ok === true && sessionsOf(wD).length === 1 && sessionsOf(wD)[0].target_brokerage_id === BDEMO && sessionsOf(wD)[0].actor_user_id === U_MKT, { mktDemo, sessions: sessionsOf(wD) })
    // Wave 159 round QZ (lane QP, QZ06): a customer's workspace is entered from the caller's own recorded support case (a
    // tenant_access.grant row naming purpose and case); the session reason is written FROM it, never from the body.
    const TA_GRANT = id("e", 1)
    const wS = world((s) => {
      s.brokerages.push({ id: BDEMO, plan_tier: "solo_agent", billing_metadata: {}, name: "Showroom", is_demo: true })
      s.superadmin_audit_log.push({ id: TA_GRANT, action: "tenant_access.grant", actor_user_id: U_STAFF, target_type: "brokerage", target_id: BA, created_at: at(-1),
        details: { purpose: "troubleshoot", case_kind: "customer_contact", case_id: "Call 2291", case_label: "Outside reference Call 2291 (not verified in this system)", note: SESSION_WHY, expires_at: at(59), scope: "read" } })
    })
    const sup = await staffIn(wS, U_STAFF, () => call(enterDoor, { brokerageId: BA, mode: "full", grantId: TA_GRANT }))
    check("N25 POSITIVE (DG-09) — a support seat (holds `impersonate`) opens the customer's workspace: one session row on tenant A, actor the support seat",
      sup?.ok === true && sessionsOf(wS).length === 1 && sessionsOf(wS)[0].target_brokerage_id === BA && sessionsOf(wS)[0].actor_user_id === U_STAFF, { sup, sessions: sessionsOf(wS) })
  }
  {
    const sdg = code("app/actions/seller-decision-governance.ts")
    check("N25 POSITIVE CONTROL — the second-resolver finder sees the session table read in lib/platform/impersonation.ts", /from\("platform_impersonation_sessions"\)/.test(code("lib/platform/impersonation.ts")))
    check("N25 — ONE act-as resolver: the seller-decision doors read no session table themselves (they ask resolveActiveImpersonation / resolveSupportGrant)",
      !/platform_impersonation_sessions/.test(sdg) && /resolveActiveImpersonation\(/.test(sdg) && /resolveSupportGrant\(/.test(sdg))
  }

  console.log(`\n${"═".repeat(72)}\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_Y6_PASS" : `WAVE159_Y6_FAIL — ${fails.slice(0, 6).join(" | ").slice(0, 600)}`)
  console.log(`BLIND SPOTS (published beside the number):
  - No live database: RLS is not exercised. The database half is OWNER SQL m1400 (a correction line and a signed original are kept;
    a compliance officer changes a deal only in jurisdiction) and m1401 (support-grant rows are honest history; a signed-in browser
    writes a seller decision only in its own tenant). Both are NOT APPLIED; the code above holds the rule without them.
  - The compliance officer's READ of deals and listings stays tenant-wide (reviewer reach) — an owner decision (R2A-06 / OI-F2-3),
    not judged here. The CDA approval gate's manual override (OI-Q-1) is not driven: the payment authority is driven as the PURE
    CDA policy (broker signature, release after it) and the finance tier — the approval door's override path stays an owner item.
  - The exact-revision approval of an addendum is a source check here; it is DRIVEN by test:wave157-o1.
  - Notifications are counted as in-app rows; no e-mail or text is sent. Two audiences (the listing's agent; the tenant's admins)
    are driven; the compliance audience shares the same writer.
  - The grant doors are driven with headers()/cookies() stubbed; the staff banner (impersonation-banner.tsx) is not rendered.
  - Only logPresentationActivity, logSellerDecisionTransition, logSellerDecisionReversal and getSellerDecisionHistory are driven;
    logCMAQuality and logNetSheetActivity share requireLogWriter / decisionWritePlan (test:ledger-receipts-customer1 drives the
    net-sheet door's receipt).`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_Y6_FAIL — the guard itself threw: ${String(e?.message ?? e).slice(0, 200)}\nBLIND SPOTS: the run did not finish.`); process.exit(1) })
