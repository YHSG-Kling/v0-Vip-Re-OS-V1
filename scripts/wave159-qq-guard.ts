#!/usr/bin/env tsx
/**
 * scripts/wave159-qq-guard.ts — WAVE 159 · ROUND QZ · LANE QQ. Gates QZ05, QZ32 and the team-lead items of QZ02, plus the
 * EVAL-SPEC rows EV-SCOPE-01 and EV-SCOPE-07. Every door is DRIVEN over the in-memory client (scripts/in-memory-supabase.ts)
 * through the real product module, each NEGATIVE beside its POSITIVE control:
 *
 *   QZ02  team-lead reach — the work board (lib/auth/agent-work-oversight.ts loadAgentWorkBoard: deals, listings, buyer shopping,
 *         Academy, support, tasks, marketing), the deal list (app/actions/transactions.ts getTransactions), the task list / detail /
 *         reassignment (app/actions/tasks.ts), the team roll-up (app/actions/multi-persona.ts getTeamDashboard): the led team's
 *         agents' work, never another team's, never the tenant; an old lead loses it when the lead changes and the new lead gets it;
 *         the sole-team branch (a team-tier tenant's only team lead is the tenant principal; a brokerage-tier tenant with one live
 *         team is NOT a reason for tenant-wide reach); the team page asks the list scope in every operating panel (source scan).
 *         A SINGLE-office team lead's hierarchy (lib/kernel/resolve-user-office.ts resolveViewerHierarchy) is the team they
 *         lead — another team's contact and deal are outside it, the QR authority follows it, the m526 principal keeps the
 *         tenant; the team announcement's audience (app/actions/communications.ts) is offered and enforced from one rule.
 *   QZ05  closing compliance evidence — the deal's agent and its ASSIGNED coordinator submit evidence for a blocking item
 *         (app/actions/transaction-compliance.ts submitComplianceEvidence) → in review; a coordinator / team lead cannot mark it
 *         verified; the person who submitted the evidence cannot verify it (even a broker); an independent reviewer (the compliance
 *         officer, a broker not on the deal) verifies it; a deal-file document that IS the item, read with high confidence, final
 *         and fully signed is verified by rule (lib/transactions/closing-compliance-core.ts decideEvidenceAutoVerify) and nothing
 *         less is; a computed row and another deal's document are refused; a closed deal still takes evidence and its close gate
 *         (canProceedToClosingPrep) still holds an item in review; the submission is ledgered (compliance.evidence.submit).
 *   QZ32  two agents with distinct ZIP territories (lib/lead-assignment/contact-assignment.ts resolveAgentForContact), an overlap
 *         and an unclaimed ZIP; two coordinators with different agent rosters (lib/transactions/tc-pool.ts applyTcAssignmentPools)
 *         and what each then sees (deals, tasks, board); two office brokers in different offices; an overlapping deal (both
 *         offices) and an unassigned one (no agent).
 *   EV-SCOPE-01  a team A lead is refused a team B deal at the deal desk (lib/transactions/role-guard.ts decideDealDesk) and the
 *         team B deal's card is not on their board or list.
 *   EV-SCOPE-07  an agent in office 1 who also holds a coordinator row assigned to a team B deal sees the UNION of the two scoped
 *         sets — their own work plus that one deal — never team B's other deals, never the tenant.
 *   SHOW  requestShowing (app/actions/showings.ts) on the session lane asks the one contact gate first.
 *
 * Loaded from W159QQ_ROOT (default: this tree) so the same file run against the base tree shows each NEGATIVE red there.
 * SIMULATED: no live database, no row security, no CHECK / FK, no provider, no model, no send. Every id is fixed; no check judges
 * a date against the real clock (the pool sweep is handed a fixed day; stamps are only read for presence). Console output of
 * product code is silenced. Nothing is written inside the repository.
 *
 * Stubbed with registerHooks (counted, never a product edit): server-only, next/cache, next/headers, next/navigation; the
 * supabase clients (the in-memory client; auth.getUser answers the seat; rpc agent_team_id and the learning_modules ( title )
 * embed MODELED from their documented definitions, any other rpc refused, never faked); the model router; every
 * dispatcher; the kernel event emitter and lifecycle transition; the buyer-broker agreement gate and the buyer financial gate of
 * requestShowing (passed — scripts/bba-gate guards hold them; the CONTACT gate is the rule under test).
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-qq-guard.ts
 * Red at base:  W159QQ_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-qq-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, writeFileSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, resolve, sep } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159QQ_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
const DEBUG = process.env.W159QQ_DEBUG === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}${DEBUG && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 900)}` : ""}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 900)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QQ = { mem: null as MemClient | null, seat: null as string | null, refuse: null as null | ((table: string, method: string, args: unknown[]) => boolean),
  calls: { model: 0, provider: 0, sends: 0, emit: 0, lifecycle: 0, bba: 0, finGate: 0 } }
const REFUSAL = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
G.__QQ.base = () => {
  const m = G.__QQ.mem as MemClient
  const client: any = m as any
  client.auth = { getUser: async () => ({ data: { user: G.__QQ.seat ? { id: G.__QQ.seat, email: `${String(G.__QQ.seat).slice(0, 4)}@staff.example.test`, user_metadata: {}, app_metadata: {} } : null }, error: G.__QQ.seat ? null : { message: "no session" } }) }
  // public.agent_team_id(p_agent_id) — MODELED from the SQL function's documented resolution order (lib/teams/team-scope.ts
  // header: the lead's own team → users.team_id → an active team_members row → agents.team_id). Any other rpc is refused, never faked.
  client.rpc = async (fn: string, args?: Record<string, unknown>) => {
    if (fn === "agent_team_id") {
      const tb = m.tables
      const a = (tb.agents ?? []).find((x: Row) => x.id === args?.p_agent_id)
      if (!a) return { data: null, error: null }
      const led = (tb.teams ?? []).find((t: Row) => t.team_lead_id === a.user_id && !t.deleted_at && t.brokerage_id === a.brokerage_id)
      const u = (tb.users ?? []).find((x: Row) => x.id === a.user_id)
      const tm = (tb.team_members ?? []).find((x: Row) => x.agent_id === a.id && x.is_active === true)
      return { data: (led?.id ?? u?.team_id ?? tm?.team_id ?? a.team_id ?? null) as string | null, error: null }
    }
    return { data: null, error: { message: `rpc ${fn} is not modeled (refused, not faked)`, code: "42883" } }
  }
  // The PostgREST embed `learning_modules ( title )` on learning_assignments — MODELED (module_id → learning_modules.id, the one
  // FK between them in scripts/schema-fk-map.ts; a missing module row embeds as null, as PostgREST does). No other embed is modeled.
  if (!client.__memFrom) {
    client.__memFrom = m.from.bind(m)
    const want = /,\s*learning_modules\s*\(\s*title\s*\)/
    client.from = (table: string) => {
      const b: any = client.__memFrom(table)
      if (table !== "learning_assignments") return b
      let embed = false
      const p: any = new Proxy(b, { get: (bt, bk) => {
        if (bk === "select") return (c?: string, ...rest: unknown[]) => { if (c && want.test(c)) { embed = true; c = c.replace(want, "") } const r = bt.select(c, ...rest); return r === bt ? p : r }
        if (bk === "then") return (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => bt.then((r: any) => res(embed && Array.isArray(r?.data)
          ? { ...r, data: r.data.map((row: Row) => { const mod = (m.tables.learning_modules ?? []).find((x: Row) => x.id === row.module_id); return { ...row, learning_modules: mod ? { title: mod.title } : null } }) }
          : r), rej)
        const v = bt[bk]
        if (typeof v !== "function") return v
        return (...args: unknown[]) => { const r = v.apply(bt, args); return r === bt ? p : r }
      } })
      return p
    }
  }
  const rule = G.__QQ.refuse as null | ((t: string, k: string, a: unknown[]) => boolean)
  if (!rule) return client
  const realFrom = m.from.bind(m)
  return new Proxy(client, { get: (t, k) => (k !== "from" ? t[k] : (table: string) => {
    const b: any = realFrom(table)
    let refused = false
    const p: any = new Proxy(b, { get: (bt, bk) => {
      if (bk === "then") return refused ? (res: (v: unknown) => unknown) => res(REFUSAL) : bt.then.bind(bt)
      if (bk === "maybeSingle" || bk === "single") return refused ? async () => REFUSAL : bt[bk].bind(bt)
      const v = bt[bk]
      if (typeof v !== "function") return v
      return (...args: unknown[]) => { if (rule(table, String(bk), args)) refused = true; const r = v.apply(bt, args); return r === bt ? p : r }
    } })
    return p
  }) })
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const C = "globalThis.__QQ.calls"
const OVERRIDE: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__QQ.base() }; export async function createServerClient(){ return globalThis.__QQ.base() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__QQ.base() }",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${C}.model++; return { text: 'stub', usage: {} } }; export async function generateObjectRouted(){ ${C}.model++; return { object: {}, usage: {} } }`,
  "lib/providers/dispatch.ts": `const s = () => { ${C}.sends++; return { success: true, providerKey: 'simulated', messageId: 'sim-' + ${C}.sends } }; export async function dispatchEmail(){ return s() }; export async function dispatchPlatformEmail(){ return s() }; export async function dispatchSms(){ return s() }; export async function dispatchDirectMail(){ return s() }; export async function dispatchVideo(){ return s() }`,
  "lib/kernel/emit.ts": `export async function emitKernelEvent(){ ${C}.emit++; return { inserted: true, lifecycleEventId: 'ev-' + ${C}.emit, fanOutOk: true, error: null } }`,
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ ${C}.lifecycle++; return { success: true } }`,
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
  // requestShowing's two gates AFTER the contact gate — passed here (their own guards hold them); the contact gate is under test.
  "lib/buyer-broker/gate.ts": `export async function requireActiveBBA(){ ${C}.bba++; return { allowed: true } }`,
  "lib/buyer-execution/showing-financial-policy.ts": `export async function guardShowingFinancialGate(){ ${C}.finGate++; return { blocked: false } }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/navigation": "export function redirect(u){ throw new Error('REDIRECT:' + u) }; export function notFound(){ throw new Error('NOT_FOUND') }; export function useRouter(){ return {} }; export function usePathname(){ return '' }; export function useSearchParams(){ return new URLSearchParams() }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function clientStub(file: string): string | null {
  let src = ""
  try { src = readFileSync(file, "utf8") } catch { return null }
  if (!/^\s*["']use client["']/.test(stripComments(src))) return null
  const names = new Set<string>()
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1])
  const hasDefault = /^export\s+default\b/m.test(src)
  return [...names].map((n) => `export function ${n}(){ return null }`).join("; ") + (hasDefault ? "; export default function ClientStub(){ return null }" : "")
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const parent = String(ctx?.parentURL ?? "").split("?")[0]
    const aliased = spec.startsWith("@/components/") ? (aliasPath(`app/${spec.slice(2)}`) ?? aliasPath(spec.slice(2))) : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (parent.startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    if (path.startsWith("file:") && /\.(tsx|jsx)$/.test(path)) { const stub = clientStub(fileURLToPath(path)); if (stub !== null) return { url: dataUrl(stub), shortCircuit: true } }
    return r
  },
})
const load = async (p: string): Promise<any> => {
  try { const m: any = await import(pathToFileURL(join(ROOT, p)).href); return m?.default && typeof m.default === "object" && !Array.isArray(m.default) && m.default.default ? { ...m.default, ...m } : m }
  catch (e) { const err = String((e as Error)?.message ?? e).slice(0, 400); check(`module loads: ${p}`, false, err); return { __err: err } }
}
const fnOf = (m: any, name: string) => (typeof m?.[name] === "function" ? m[name] : async () => ({ __missing: `${name} is not exported by this tree` }))

// ── ids (fixed, uuid-shaped) ────────────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), BS = id("1", 3)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3), TS = id("3", 4)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6), U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_AGA3 = id("a", 9)
const U_COA = id("a", 10), U_TC1 = id("a", 12), U_TC2 = id("a", 13), U_AGX = id("a", 14), U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const U_LEADS = id("b", 7), U_AGS1 = id("b", 8), U_AGS2 = id("b", 9)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA3 = id("c", 5), AGA_BRK1 = id("c", 6), AGB1 = id("c", 7), AGAX = id("c", 9)
const AGS_L = id("c", 11), AGS1 = id("c", 12), AGS2 = id("c", 13)
const TC1 = id("9", 31), TC2 = id("9", 32), TCX = id("9", 33)
const DA1 = id("d", 1), DA2 = id("d", 2), DA3 = id("d", 3), DA2B = id("d", 4), DA_BRKOWN = id("d", 5), DAXO = id("d", 6), DB1 = id("d", 7), DA_OV = id("d", 8), DA_NONE = id("d", 9)
const DS1 = id("d", 21), DS2 = id("d", 22)
const C1 = id("e", 1), C2 = id("e", 2), C3 = id("e", 3), CB = id("e", 4)
const TK1 = id("f", 1), TK2 = id("f", 2), TK3 = id("f", 3), TK_L1 = id("f", 4), TK_X = id("f", 5), TK2B = id("f", 6), TKB = id("f", 7)
const LS1 = id("5", 1), LS2 = id("5", 2), LSB = id("5", 3)
const LM1 = id("5", 11), LAS1 = id("5", 12), LAS2 = id("5", 13), LASB = id("5", 14)
const ST1 = id("5", 21), ST2 = id("5", 22), STB = id("5", 23)
const MK1 = id("5", 31), MK2 = id("5", 32), MKB = id("5", 33)
const SR1 = id("5", 41), SR2 = id("5", 42), SRB = id("5", 43)
const SA1 = id("6", 1), SA2 = id("6", 2), SA3A = id("6", 3), SA3B = id("6", 4)
const DOC_OK = id("7", 1), DOC_LOW = id("7", 2), DOC_UNSIGNED = id("7", 3), DOC_WRONG = id("7", 4), DOC_FOREIGN = id("7", 5), TD1 = id("7", 11)
// compliance rows per deal: hoa (non-blocking), property disclosure (blocking), agency disclosure (blocking, rule-verifiable),
// TRID timing (blocking, COMPUTED)
const CL = (d: string) => `${d.slice(0, 9)}2222-4000-8000-${d.slice(-12)}`
const BL = (d: string) => `${d.slice(0, 9)}6666-4000-8000-${d.slice(-12)}`
const AD = (d: string) => `${d.slice(0, 9)}7777-4000-8000-${d.slice(-12)}`
const TR = (d: string) => `${d.slice(0, 9)}8888-4000-8000-${d.slice(-12)}`
const V0 = "2026-01-01T00:00:00.000Z"
const POOL_DAY = "2026-06-15"

const FIRST: Record<string, [string, string]> = {
  [U_OWNA]: ["Olivia", "Owner"], [U_BRKA1]: ["Brooke", "North"], [U_BRKA2]: ["Bennett", "South"], [U_LEADA1]: ["Lena", "Lead"], [U_LEADA2]: ["Marcus", "Lead"],
  [U_AGA1]: ["Avery", "Stone"], [U_AGA2]: ["Riley", "Banks"], [U_AGA3]: ["Jordan", "Reed"], [U_COA]: ["Casey", "Review"], [U_TC1]: ["Taylor", "Coord"], [U_TC2]: ["Morgan", "Coord"],
  [U_AGX]: ["Quinn", "Dual"], [U_OWNB]: ["Other", "Owner"], [U_AGB1]: ["Other", "Agent"], [U_LEADS]: ["Sole", "Lead"], [U_AGS1]: ["Sam", "Teamed"], [U_AGS2]: ["Pat", "Solo"],
}
const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
  ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, team_role: null, email: `${uid.slice(0, 4)}@staff.example.test`, first_name: FIRST[uid]?.[0] ?? "Staff", last_name: FIRST[uid]?.[1] ?? "Member" })
const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
const deal = (did: string, b: string, agent_id: string | null, extra: Row = {}): Row =>
  ({ id: did, brokerage_id: b, agent_id, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, listing_id: null, deal_type: "buyer", status: "active", stage: "UNDER_CONTRACT", deleted_at: null,
    property_address: `${did.slice(-2)} Deal Lane`, deal_name: null, estimated_close_date: "2026-07-01", created_at: `2026-02-${did.slice(-2)}T00:00:00.000Z`, updated_at: `2026-03-${did.slice(-2)}T00:00:00.000Z`, ...extra })
const task = (tid: string, b: string, agentId: string, transactionId: string | null, contactId: string | null = null): Row =>
  ({ id: tid, brokerage_id: b, title: `Task ${tid.slice(-2)}`, status: "pending", priority: "high", due_date: "2026-06-20", completed_at: null, assigned_to_agent_id: agentId, created_by_agent_id: agentId,
    transaction_id: transactionId, contact_id: contactId, listing_id: null, description: null, source: null, created_at: V0 })
const complianceRows = (d: string, b: string): Row[] => [
  { id: CL(d), brokerage_id: b, transaction_id: d, check_type: "hoa_documents", check_label: "HOA Documents Delivered", status: "pending", is_blocking: false, created_at: V0, updated_at: null, checked_by: null },
  { id: BL(d), brokerage_id: b, transaction_id: d, check_type: "property_disclosure", check_label: "Property Disclosure Signed", status: "pending", is_blocking: true, created_at: V0, updated_at: null, checked_by: null },
  { id: AD(d), brokerage_id: b, transaction_id: d, check_type: "agency_disclosure", check_label: "Agency Disclosure", status: "pending", is_blocking: true, created_at: V0, updated_at: null, checked_by: null },
  { id: TR(d), brokerage_id: b, transaction_id: d, check_type: "trid_timing", check_label: "TRID Timing Verified", status: "pending", is_blocking: true, created_at: V0, updated_at: null, checked_by: null },
]
const signedFully = { signatures: [{ party: "buyer", signed: true }, { party: "seller", signed: true }], initials: [{ page: 1, all_required_initials_present: true }] }
const doc = (did: string, tx: string, extra: Row = {}): Row => ({ id: did, brokerage_id: BA, transaction_id: tx, classification: "agency_disclosure", classification_confidence: "high", status: "signed", signature_completeness: signedFully, metadata: {}, ...extra })

/** THE WORLD. Tenant A: two offices (LA1 north, LA2 south), team 1 (LA1, lead Lena) and team 2 (LA2, lead Marcus), an office
 *  broker per office, agents on each team plus one with no team, a compliance officer, two coordinators, and Quinn — an agent in
 *  office 1 who also holds a coordinator row assigned to one team 2 deal (DA2B). Tenant B: one of everything. `coordinated`
 *  seeds the coordinators exactly as the pool sweep assigns them (QZ32 proves the sweep makes that assignment itself). */
function qqWorld(opts: { coordinated?: boolean; pools?: boolean } = {}): MemClient {
  const coordinated = opts.coordinated !== false
  const co = (d: string): string | null => (!coordinated ? null : d === DA1 || d === DA3 || d === DA_OV ? TC1 : d === DA2 ? TC2 : null)
  const territory = { claims: { [SA1]: { eligible: true, priority: 1 }, [SA2]: { eligible: true, priority: 1 }, [SA3A]: { eligible: true, priority: 1 }, [SA3B]: { eligible: true, priority: 1 } } }
  const pools = { pools: { tenant: { method: "agent_roster", members: [{ coordinatorId: TC1, agentIds: [AGA1, AGA3] }, { coordinatorId: TC2, agentIds: [AGA2] }], fallbackCoordinatorId: null } } }
  return memSupabase({
    brokerages: [{ id: BA, name: "Tenant A", plan_tier: "multi_location", default_assignment_method: "round_robin", billing_metadata: {} }, { id: BB, name: "Tenant B", plan_tier: "multi_location", default_assignment_method: "round_robin", billing_metadata: {} }],
    brokerage_settings: [{ id: id("8", 1), brokerage_id: BA, settings: { territory_routing: territory, ...(opts.pools ? { tc_assignment_pools: pools } : {}) } }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", name: "North office", managing_broker_user_id: U_BRKA1 }, { id: LA2, brokerage_id: BA, status: "active", name: "South office", managing_broker_user_id: U_BRKA2 },
      { id: LB1, brokerage_id: BB, status: "active", name: "B office", managing_broker_user_id: null }],
    teams: [{ id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null, name: "North team" }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null, name: "South team" },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null, name: "B team" }],
    users: [usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_BRKA2, BA, "broker", LA2), usr(U_LEADA1, BA, "team_lead", LA1, TA1), usr(U_LEADA2, BA, "team_lead", LA2, TA2),
      usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2), usr(U_AGA3, BA, "agent", LA1), usr(U_AGX, BA, "agent", LA1), usr(U_COA, BA, "compliance_officer"),
      usr(U_TC1, BA, "tc"), usr(U_TC2, BA, "tc"), usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1)],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 3), brokerage_id: BA, user_id: U_COA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2), ag(AGA3, U_AGA3, BA, null, LA1),
      ag(AGAX, U_AGX, BA, null, LA1), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1)],
    transaction_coordinators: [
      { id: TC1, brokerage_id: BA, user_id: U_TC1, is_active: true, display_name: "Taylor Coord", max_active_deals: null },
      { id: TC2, brokerage_id: BA, user_id: U_TC2, is_active: true, display_name: "Morgan Coord", max_active_deals: null },
      { id: TCX, brokerage_id: BA, user_id: U_AGX, is_active: true, display_name: "Quinn Dual", max_active_deals: null },
    ],
    transaction_assignments: [],
    transactions: [
      deal(DA1, BA, AGA1, { coordinator_id: co(DA1), contact_id: C1 }), deal(DA2, BA, AGA2, { coordinator_id: co(DA2) }), deal(DA3, BA, AGA3, { coordinator_id: co(DA3) }),
      deal(DA2B, BA, AGA2, { coordinator_id: TCX }), deal(DAXO, BA, AGAX), deal(DA_BRKOWN, BA, AGA_BRK1),
      deal(DA_OV, BA, AGA1, { buyer_agent_id: AGA2, coordinator_id: co(DA_OV) }), deal(DA_NONE, BA, null), deal(DB1, BB, AGB1),
    ],
    transaction_compliance_log: [...complianceRows(DA1, BA), ...complianceRows(DA2, BA), ...complianceRows(DA3, BA), ...complianceRows(DB1, BB)],
    transaction_timeline: [],
    documents: [doc(DOC_OK, DA1), doc(DOC_LOW, DA1, { classification_confidence: "medium" }), doc(DOC_UNSIGNED, DA1, { signature_completeness: { signatures: [{ party: "buyer", signed: true }, { party: "seller", signed: false }], initials: [] } }),
      doc(DOC_WRONG, DA1, { classification: "signed_contract" }), doc(DOC_FOREIGN, DA2)],
    transaction_documents: [{ id: TD1, brokerage_id: BA, transaction_id: DA1, doc_label: "Seller property disclosure (signed)", doc_type: "disclosure", status: "uploaded" }],
    tasks: [task(TK1, BA, AGA1, DA1, C1), task(TK2, BA, AGA2, DA2, C2), task(TK3, BA, AGA3, DA3), task(TK_L1, BA, AGA_L1, null), task(TK_X, BA, AGAX, DAXO), task(TK2B, BA, AGA2, DA2B), task(TKB, BB, AGB1, DB1)],
    listings: [{ id: LS1, brokerage_id: BA, agent_id: AGA1, address: "101 Oak St", city: "Austin", status: "active", list_price: 450000, deleted_at: null, updated_at: "2026-03-01T00:00:00.000Z" },
      { id: LS2, brokerage_id: BA, agent_id: AGA2, address: "202 Elm St", city: "Austin", status: "active", list_price: 520000, deleted_at: null, updated_at: "2026-03-02T00:00:00.000Z" },
      { id: LSB, brokerage_id: BB, agent_id: AGB1, address: "9 Other Rd", city: "Dallas", status: "active", list_price: 300000, deleted_at: null, updated_at: "2026-03-03T00:00:00.000Z" }],
    learning_modules: [{ id: LM1, brokerage_id: null, title: "Contract basics" }],
    learning_assignments: [{ id: LAS1, brokerage_id: BA, agent_user_id: U_AGA1, module_id: LM1, status: "assigned", due_at: "2026-06-30", completed_at: null, dismissed_at: null, created_at: "2026-03-01T00:00:00.000Z" },
      { id: LAS2, brokerage_id: BA, agent_user_id: U_AGA2, module_id: LM1, status: "in_progress", due_at: "2026-06-30", completed_at: null, dismissed_at: null, created_at: "2026-03-02T00:00:00.000Z" },
      { id: LASB, brokerage_id: BB, agent_user_id: U_AGB1, module_id: LM1, status: "assigned", due_at: null, completed_at: null, dismissed_at: null, created_at: "2026-03-03T00:00:00.000Z" }],
    support_tickets: [{ id: ST1, brokerage_id: BA, subject: "Lockbox code not working", status: "open", priority: "high", agent_id: AGA1, submitted_by_user_id: U_AGA1, created_at: "2026-03-01T00:00:00.000Z" },
      { id: ST2, brokerage_id: BA, subject: "MLS login reset", status: "open", priority: "low", agent_id: AGA2, submitted_by_user_id: U_AGA2, created_at: "2026-03-02T00:00:00.000Z" },
      { id: STB, brokerage_id: BB, subject: "Other tenant ticket", status: "open", priority: "low", agent_id: AGB1, submitted_by_user_id: U_AGB1, created_at: "2026-03-03T00:00:00.000Z" }],
    marketing_assets: [{ id: MK1, brokerage_id: BA, asset_name: "Open house flyer — Oak St", asset_type: "flyer", approval_status: "pending", agent_user_id: U_AGA1, team_id: TA1, created_at: "2026-03-01T00:00:00.000Z" },
      { id: MK2, brokerage_id: BA, asset_name: "Just listed — Elm St", asset_type: "social_post", approval_status: "approved", agent_user_id: U_AGA2, team_id: TA2, created_at: "2026-03-02T00:00:00.000Z" },
      { id: MKB, brokerage_id: BB, asset_name: "Other tenant flyer", asset_type: "flyer", approval_status: "pending", agent_user_id: U_AGB1, team_id: TB1, created_at: "2026-03-03T00:00:00.000Z" }],
    contacts: [
      { id: C1, contact_id: id("e", 11), brokerage_id: BA, agent_id: AGA1, team_id: TA1, location_id: LA1, first_name: "Dana", last_name: "Buyer", email: "dana@example.test", status: "active", deleted_at: null, contact_user_id: null },
      { id: C2, contact_id: id("e", 12), brokerage_id: BA, agent_id: AGA2, team_id: TA2, location_id: LA2, first_name: "Eli", last_name: "Buyer", email: "eli@example.test", status: "active", deleted_at: null, contact_user_id: null },
      { id: C3, contact_id: id("e", 13), brokerage_id: BA, agent_id: AGA3, team_id: null, location_id: LA1, first_name: "Fran", last_name: "Buyer", email: "fran@example.test", status: "active", deleted_at: null, contact_user_id: null },
      { id: CB, contact_id: id("e", 14), brokerage_id: BB, agent_id: AGB1, team_id: TB1, location_id: LB1, first_name: "Gus", last_name: "Other", email: "gus@example.test", status: "active", deleted_at: null, contact_user_id: null },
    ],
    showing_requests: [{ id: SR1, brokerage_id: BA, contact_id: C1, property_address: "101 Oak St", property_city: "Austin", status: "pending", requested_date: "2026-06-18", created_at: "2026-03-01T00:00:00.000Z" },
      { id: SR2, brokerage_id: BA, contact_id: C2, property_address: "202 Elm St", property_city: "Austin", status: "pending", requested_date: "2026-06-19", created_at: "2026-03-02T00:00:00.000Z" },
      { id: SRB, brokerage_id: BB, contact_id: CB, property_address: "9 Other Rd", property_city: "Dallas", status: "pending", requested_date: "2026-06-19", created_at: "2026-03-03T00:00:00.000Z" }],
    subscriber_service_areas: [{ id: SA1, brokerage_id: BA, agent_user_id: U_AGA1, zip_code: "78701", active: true }, { id: SA2, brokerage_id: BA, agent_user_id: U_AGA2, zip_code: "78702", active: true },
      { id: SA3A, brokerage_id: BA, agent_user_id: U_AGA1, zip_code: "78703", active: true }, { id: SA3B, brokerage_id: BA, agent_user_id: U_AGA2, zip_code: "78703", active: true }],
    team_members: [], user_role_assignments: [], impersonation_sessions: [], agent_action_ledger: [], action_ledger: [], notifications: [], activities: [], assignment_rules: [], leads: [],
    portal_contact_invites: [], agent_vacation_coverage: [],
  }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
}

/** The sole-team tenant: one team, one lead, one teamed agent and one agent on no team. `tier` decides whether the lead is the
 *  tenant principal (team) or not (brokerage). */
function soleWorld(tier: string): MemClient {
  return memSupabase({
    brokerages: [{ id: BS, name: "Sole", plan_tier: tier, billing_metadata: {} }],
    locations: [], teams: [{ id: TS, brokerage_id: BS, location_id: null, team_lead_id: U_LEADS, deleted_at: null, name: "The team" }],
    users: [usr(U_LEADS, BS, "team_lead", null, TS), usr(U_AGS1, BS, "agent", null, TS), usr(U_AGS2, BS, "agent")],
    agents: [ag(AGS_L, U_LEADS, BS, TS, null), ag(AGS1, U_AGS1, BS, TS, null), ag(AGS2, U_AGS2, BS, null, null)],
    transactions: [deal(DS1, BS, AGS1), deal(DS2, BS, AGS2)],
    organization_members: [], team_members: [], transaction_coordinators: [], transaction_assignments: [], user_role_assignments: [], impersonation_sessions: [],
  }, { uuidIds: true })
}

type Drive = { r: any; writes: Array<{ table: string; op: string; matched: number }>; calls: Record<string, number> }
async function drive(seat: string | null, f: () => Promise<any>, opts: { world?: () => MemClient; prep?: (t: Record<string, Row[]>) => void; refuse?: (table: string, method: string, args: unknown[]) => boolean; keep?: boolean } = {}): Promise<Drive> {
  if (!opts.keep) G.__QQ.mem = (opts.world ?? (() => qqWorld()))()
  G.__QQ.seat = seat; G.__QQ.refuse = opts.refuse ?? null
  for (const k of Object.keys(G.__QQ.calls)) G.__QQ.calls[k] = 0
  if (opts.prep) opts.prep((G.__QQ.mem as MemClient).tables)
  const before = ((G.__QQ.mem as MemClient).writes ?? []).length
  const e = console.error, w = console.warn, l = console.log, i = console.info
  if (!DEBUG) { console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {} }
  let r: any
  try { r = await f() } catch (x) { r = { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i; G.__QQ.refuse = null }
  const writes = ((G.__QQ.mem as MemClient).writes ?? []).slice(before).map((x: any) => ({ table: x.table, op: x.op, matched: x.matched }))
  return { r, writes, calls: { ...G.__QQ.calls } }
}
const T = (t: string): Row[] => ((G.__QQ.mem as MemClient).tables[t] ?? []) as Row[]
const wrote = (d: Drive, table: string) => d.writes.filter((w) => w.table === table && w.matched > 0).length
const errOf = (r: any): string => String(r?.error ?? r?.message ?? r?.__threw ?? r?.__missing ?? "")
const ENGLISH = (s: string) => s.length > 0 && !/\b[a-z]+_[a-z_]+\b/.test(s) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)
const ids = (rows: unknown): string[] => (Array.isArray(rows) ? (rows as Array<{ id?: string }>).map((r) => String(r?.id ?? "")) : [])
const has = (list: string[], ...want: string[]) => want.every((x) => list.includes(x))
const lacks = (list: string[], ...not: string[]) => not.every((x) => !list.includes(x))
const fmt = (list: string[]) => list.map((x) => x.slice(-2)).sort().join(",")
const svc = () => G.__QQ.base()

async function main() {
  console.log(`wave159-qq-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  const TXA = await load("app/actions/transactions.ts")
  const TKA = await load("app/actions/tasks.ts")
  const MP = await load("app/actions/multi-persona.ts")
  const TCO = await load("app/actions/transaction-compliance.ts")
  const SHOW = await load("app/actions/showings.ts")
  const AWO = await load("lib/auth/agent-work-oversight.ts")
  const RG = await load("lib/transactions/role-guard.ts")
  const CCC = await load("lib/transactions/closing-compliance-core.ts")
  const CAS = await load("lib/lead-assignment/contact-assignment.ts")
  const POOL = await load("lib/transactions/tc-pool.ts")
  check("[load] every door this guard drives loads from ROOT",
    typeof TXA.getTransactions === "function" && typeof TKA.getTasks === "function" && typeof TKA.getTaskById === "function" && typeof TKA.updateTask === "function"
    && typeof MP.getTeamDashboard === "function" && typeof TCO.updateComplianceCheck === "function" && typeof TCO.canProceedToClosingPrep === "function"
    && typeof SHOW.requestShowing === "function" && typeof AWO.resolveAgentWorkListScope === "function" && typeof RG.decideDealDesk === "function"
    && typeof CAS.resolveAgentForContact === "function" && typeof POOL.applyTcAssignmentPools === "function")

  /** The evidence door exists in this tree (it did not at base: a negative that only "wrote nothing" there proves nothing). */
  const DOOR = typeof TCO.submitComplianceEvidence === "function"
  const listDeals = (seat: string, filters?: Record<string, unknown>, world?: () => MemClient, prep?: (t: Record<string, Row[]>) => void) => drive(seat, () => TXA.getTransactions(filters), { world, prep })
  const listTasks = (seat: string, params?: Record<string, unknown>, prep?: (t: Record<string, Row[]>) => void) => drive(seat, () => TKA.getTasks(params), { prep })
  const loadBoard = fnOf(AWO, "loadAgentWorkBoard")
  const board = (seat: string, userType: string, prep?: (t: Record<string, Row[]>) => void) =>
    drive(seat, () => loadBoard(svc(), { userId: seat, brokerageId: BA, userType }, { limit: 20 }), { prep })
  const areaIds = (b: any, area: string): string[] => (b?.r?.ok && b.r.board?.areas?.[area]?.ok ? ids(b.r.board.areas[area].items) : [])
  const AREAS = ["deals", "listings", "shopping", "academy", "support", "tasks", "marketing"]
  const TEAM1 = { deals: DA1, listings: LS1, shopping: SR1, academy: LAS1, support: ST1, tasks: TK1, marketing: MK1 } as Record<string, string>
  const TEAM2 = { deals: DA2, listings: LS2, shopping: SR2, academy: LAS2, support: ST2, tasks: TK2, marketing: MK2 } as Record<string, string>
  const OTHER = { deals: DB1, listings: LSB, shopping: SRB, academy: LASB, support: STB, tasks: TKB, marketing: MKB } as Record<string, string>

  // ═══ QZ02 — TEAM LEAD REACH ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("QZ02 · a team lead reaches their team agents' work in all seven areas — never another team's, never the tenant")
  {
    const b1 = await board(U_LEADA1, "team_lead")
    const ok1 = b1.r?.ok === true
    check("QZ02 POSITIVE the team 1 lead's work board shows their team agent's item in EVERY area (deals, listings, buyer shopping, Academy, support, tasks, marketing)",
      ok1 && AREAS.every((a) => areaIds(b1, a).includes(TEAM1[a])), ok1 ? Object.fromEntries(AREAS.map((a) => [a, fmt(areaIds(b1, a))])) : b1.r)
    check("QZ02 NEGATIVE the team 1 lead's board shows NO team 2 item and no other tenant's item in any area",
      ok1 && AREAS.every((a) => lacks(areaIds(b1, a), TEAM2[a], OTHER[a])), ok1 ? Object.fromEntries(AREAS.map((a) => [a, fmt(areaIds(b1, a))])) : b1.r)
    const items = ok1 ? AREAS.flatMap((a) => (b1.r.board.areas[a].items ?? []) as Array<{ owner: string | null; status: string | null; title: string }>) : []
    check("QZ02 POSITIVE the board names whose work each item is (a person's name) and its status in words — never an id or a code",
      items.length >= 7 && items.every((x) => !x.owner || ENGLISH(x.owner)) && items.some((x) => x.owner === "Avery Stone") && items.every((x) => !x.status || ENGLISH(x.status)) && items.every((x) => !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(x.title)),
      items.map((x) => [x.title, x.owner, x.status]))
    const academyTitles = ok1 ? ((b1.r.board.areas.academy?.items ?? []) as Array<{ title: string }>).map((x) => x.title) : []
    check("QZ02 POSITIVE the Academy item is named by its module's title (the learning_modules embed on the tenant-pinned assignment read)",
      academyTitles.includes("Contract basics"), academyTitles)
    const b2 = await board(U_LEADA2, "team_lead")
    check("QZ02 POSITIVE/NEGATIVE the team 2 lead's board is the mirror image (team 2 items in every area, no team 1 item)",
      b2.r?.ok === true && AREAS.every((a) => areaIds(b2, a).includes(TEAM2[a]) && !areaIds(b2, a).includes(TEAM1[a])), b2.r?.ok ? Object.fromEntries(AREAS.map((a) => [a, fmt(areaIds(b2, a))])) : b2.r)
    const held = await drive(U_LEADA1, () => loadBoard(svc(), { userId: U_LEADA1, brokerageId: BA, userType: "team_lead" }, { limit: 20 }), { refuse: (t) => t === "support_tickets" })
    check("QZ02 NEGATIVE (fail closed) a refused read holds THAT area in words — never an empty list read as 'nothing to do' — and the other areas still show",
      held.r?.ok === true && held.r.board.areas.support?.ok === false && ENGLISH(String(held.r.board.areas.support.error ?? "")) && held.r.board.areas.deals?.ok === true && areaIds(held, "deals").includes(DA1), held.r?.board?.areas?.support ?? held.r)
    // W159QQ_DUMP=<file>: the boards THIS loader returned, for the render harness to draw. Refused inside the repository tree —
    // a guard never writes there.
    const dump = process.env.W159QQ_DUMP
    if (dump && ok1) {
      const at = resolve(dump)
      if ([resolve(ROOT), resolve(process.cwd())].some((r) => at === r || at.startsWith(r + sep))) console.log(`  (W159QQ_DUMP refused: ${at} is inside the repository tree)`)
      else writeFileSync(at, JSON.stringify({ board: b1.r.board, held: held.r?.ok ? held.r.board : null, areas: (AWO as any).AGENT_WORK_BOARD_AREAS ?? null }, null, 2))
    }
    const agentBoard = await board(U_AGA1, "agent")
    check("QZ02 NEGATIVE an agent's board is their own work only (no teammate's or team lead's item)",
      agentBoard.r?.ok === true && areaIds(agentBoard, "tasks").includes(TK1) && lacks(areaIds(agentBoard, "tasks"), TK_L1, TK2) && lacks(areaIds(agentBoard, "deals"), DA2, DA3), agentBoard.r?.ok ? fmt(areaIds(agentBoard, "tasks")) : agentBoard.r)
  }

  section("QZ02 · the deal list, task list, task detail, reassignment and team roll-up follow the same scope")
  {
    const lead = await listDeals(U_LEADA1)
    const got = ids(lead.r?.data)
    check("QZ02 POSITIVE the team 1 lead's deal list holds their team agent's deals (DA1, and DA_OV where the team agent is on one side)", lead.r?.success === true && has(got, DA1, DA_OV), fmt(got))
    check("QZ02 NEGATIVE the team 1 lead's deal list holds no team 2 deal, no deal of an agent on no team, no unassigned deal and no other tenant's deal",
      lead.r?.success === true && lacks(got, DA2, DA2B, DA3, DA_NONE, DB1), fmt(got))
    const narrowed = await listDeals(U_LEADA1, { agentId: AGA2 })
    check("QZ02 NEGATIVE naming a team 2 agent does not widen the team 1 lead's list — refused in words, no deal returned",
      narrowed.r?.success !== true && ids(narrowed.r?.data).length === 0 && ENGLISH(errOf(narrowed.r)), { r: errOf(narrowed.r), n: ids(narrowed.r?.data).length })
    const narrowOwn = await listDeals(U_LEADA1, { agentId: AGA1 })
    check("QZ02 POSITIVE naming their own team agent narrows the list to that agent's deals", narrowOwn.r?.success === true && has(ids(narrowOwn.r?.data), DA1) && lacks(ids(narrowOwn.r?.data), DA2), fmt(ids(narrowOwn.r?.data)))

    const tl = await listTasks(U_LEADA1)
    check("QZ02 POSITIVE the team 1 lead's task list holds their team agent's task and their own", tl.r?.success === true && has(ids(tl.r?.tasks), TK1, TK_L1), fmt(ids(tl.r?.tasks)))
    check("QZ02 NEGATIVE the team 1 lead's task list holds no team 2 task, no teamless agent's task, no other tenant's task", tl.r?.success === true && lacks(ids(tl.r?.tasks), TK2, TK2B, TK3, TKB), fmt(ids(tl.r?.tasks)))
    const td2 = await drive(U_LEADA1, () => TKA.getTaskById(TK2))
    const td1 = await drive(U_LEADA1, () => TKA.getTaskById(TK1))
    check("QZ02 NEGATIVE the team 1 lead opening a team 2 task by id gets 'not found' (the id is not confirmed)", td2.r?.success !== true && /not found/i.test(errOf(td2.r)), td2.r)
    check("QZ02 POSITIVE the team 1 lead opens their team agent's task", td1.r?.success === true && td1.r?.task?.id === TK1, td1.r)
    const steal = await drive(U_LEADA1, () => TKA.updateTask({ taskId: TK2, assignedTo: AGA1 }))
    check("QZ02 NEGATIVE the team 1 lead cannot take a team 2 agent's task (refused in words; the task keeps its assignee)",
      steal.r?.success !== true && T("tasks").find((t) => t.id === TK2)?.assigned_to_agent_id === AGA2 && ENGLISH(errOf(steal.r)), { r: steal.r, now: T("tasks").find((t) => t.id === TK2)?.assigned_to_agent_id })
    const away = await drive(U_LEADA1, () => TKA.updateTask({ taskId: TK1, assignedTo: AGA2 }))
    check("QZ02 NEGATIVE the team 1 lead cannot hand their team's task to another team's agent", away.r?.success !== true && T("tasks").find((t) => t.id === TK1)?.assigned_to_agent_id === AGA1, away.r)
    const step = await drive(U_LEADA1, () => TKA.updateTask({ taskId: TK1, assignedTo: AGA_L1 }))
    check("QZ02 POSITIVE the team 1 lead steps in on their team agent's task (reassigns it to themself)", step.r?.success === true && T("tasks").find((t) => t.id === TK1)?.assigned_to_agent_id === AGA_L1, step.r)

    const own = await drive(U_LEADA1, () => MP.getTeamDashboard(TA1))
    check("QZ02 POSITIVE the team 1 lead's roll-up of their own team counts the team's agents NOW (agents.team_id) and their open deals",
      !own.r?.__threw && own.r?.team?.id === TA1 && has(ids(own.r?.teamMembers), AGA1, AGA_L1) && lacks(ids(own.r?.teamMembers), AGA2) && has(ids(own.r?.teamTransactions), DA1, DA_OV) && lacks(ids(own.r?.teamTransactions), DA2, DB1),
      own.r?.__threw ?? { m: fmt(ids(own.r?.teamMembers)), t: fmt(ids(own.r?.teamTransactions)) })
    const other = await drive(U_LEADA1, () => MP.getTeamDashboard(TA2))
    check("QZ02 NEGATIVE the team 1 lead's roll-up of team 2 is refused in words (no members, no deals returned)",
      !!other.r?.__threw && !other.r?.team && /outside your oversight/.test(errOf(other.r)), other.r?.__threw ?? { team: other.r?.team?.id, m: fmt(ids(other.r?.teamMembers)) })
    const agentRoll = await drive(U_AGA1, () => MP.getTeamDashboard(TA1))
    check("QZ02 NEGATIVE an agent cannot open their team's roll-up (oversight, not membership)", !!agentRoll.r?.__threw && !agentRoll.r?.team, agentRoll.r?.__threw ?? agentRoll.r?.team?.id)
  }

  section("QZ02 · role change, sole-team branch, solo owner, wrong tenant")
  {
    const swap = (t: Record<string, Row[]>) => { const team = t.teams.find((x) => x.id === TA1); if (team) team.team_lead_id = U_LEADA2 }
    const oldLead = await listDeals(U_LEADA1, undefined, undefined, swap)
    const newLead = await listDeals(U_LEADA2, undefined, undefined, swap)
    check("QZ02 NEGATIVE after team 1's lead changes, the OLD lead no longer sees team 1's deals (only their own work)",
      oldLead.r?.success === true && lacks(ids(oldLead.r?.data), DA1, DA_OV, DA2), fmt(ids(oldLead.r?.data)))
    check("QZ02 POSITIVE after the change, the NEW lead sees team 1's deals beside their own team's", newLead.r?.success === true && has(ids(newLead.r?.data), DA1, DA2), fmt(ids(newLead.r?.data)))

    const principal = await listDeals(U_LEADS, undefined, () => soleWorld("team"))
    check("QZ02 POSITIVE sole-team branch: a TEAM-tier tenant's only team lead is its principal — every deal of the tenant, the teamless agent's included",
      principal.r?.success === true && has(ids(principal.r?.data), DS1, DS2), fmt(ids(principal.r?.data)))
    const notPrincipal = await listDeals(U_LEADS, undefined, () => soleWorld("brokerage"))
    check("QZ02 NEGATIVE sole-team branch: a BROKERAGE-tier tenant with a single live team is NOT a reason for tenant-wide reach — the lead sees their team only",
      notPrincipal.r?.success === true && has(ids(notPrincipal.r?.data), DS1) && lacks(ids(notPrincipal.r?.data), DS2), fmt(ids(notPrincipal.r?.data)))
    const oneLive = await listDeals(U_LEADA1, undefined, undefined, (t) => { const t2 = t.teams.find((x) => x.id === TA2); if (t2) t2.deleted_at = "2026-01-02T00:00:00.000Z" })
    check("QZ02 NEGATIVE sole-team branch in a multi-office tenant: team 2 retired leaves team 1 the only live team — its lead still sees team 1 only, never the tenant",
      oneLive.r?.success === true && has(ids(oneLive.r?.data), DA1) && lacks(ids(oneLive.r?.data), DA3, DA_NONE, DA_BRKOWN), fmt(ids(oneLive.r?.data)))

    const owner = await listDeals(U_OWNA)
    check("QZ02 POSITIVE the tenant owner (solo owner / admin) sees every deal of THEIR tenant", owner.r?.success === true && has(ids(owner.r?.data), DA1, DA2, DA3, DA_NONE, DA2B), fmt(ids(owner.r?.data)))
    check("QZ02 NEGATIVE … and no other tenant's deal (wrong tenant)", owner.r?.success === true && lacks(ids(owner.r?.data), DB1), fmt(ids(owner.r?.data)))
    const otherOwner = await listDeals(U_OWNB)
    check("QZ02 NEGATIVE the other tenant's owner sees none of tenant A's deals", otherOwner.r?.success === true && has(ids(otherOwner.r?.data), DB1) && lacks(ids(otherOwner.r?.data), DA1, DA2), fmt(ids(otherOwner.r?.data)))
  }

  section("QZ02 · the team page asks the list scope in every operating panel (source scan, comment-stripped)")
  {
    const pagePath = join(ROOT, "app/dashboard/team/page.tsx")
    const raw = existsSync(pagePath) ? readFileSync(pagePath, "utf8") : ""
    const code = blankStrings(stripComments(raw))
    const keepStrings = stripComments(raw)
    const panelScoped = (src: string, table: string) => {
      // every `.from("<table>")` of the operating panels sits inside a scoped( … ) call
      const re = new RegExp(`\\.from\\("${table}"\\)`, "g")
      const hits = [...src.matchAll(re)]
      return hits.length > 0 && hits.every((m) => { const before = src.slice(Math.max(0, (m.index ?? 0) - 160), m.index); return /scoped\(\s*supabase\s*$/.test(before.trimEnd()) || /scoped\(\s*supabase\s*\n?\s*$/.test(before) })
    }
    const scan = (src: string) => ({
      resolves: /resolveAgentWorkListScope\(/.test(src), board: /loadAgentWorkBoard\(/.test(src),
      panels: ["transactions", "tasks", "showings"].every((t) => panelScoped(src, t)),
    })
    const s = scan(keepStrings)
    check("QZ02 POSITIVE the team page resolves THE list scope, scopes its deal / task / showing panels through it and renders the work board",
      s.resolves && s.board && s.panels && /resolveAgentWorkListScope/.test(code), s)
    const broken = scan(keepStrings.replace(/scoped\(supabase/g, "(supabase"))
    check("QZ02 positive control: the scan fails a copy of the page with the panel scoping removed", !broken.panels, broken)
  }

  section("QZ02 · the team page's commission board follows the same scope — a lead's board is their teams', never the brokerage's")
  {
    // The page's own tier answers "brokerage" for a team lead (TENANT_ADMIN_USER_TYPES holds team_lead). commissionBoardReach is
    // driven here over the scopes resolveAgentWorkListScope returns in this world; the page's use of it is a source scan beside it.
    const reach = fnOf(AWO, "commissionBoardReach")
    const scopeOf = async (seat: string, userType: string) => (await drive(seat, () => AWO.resolveAgentWorkListScope(svc(), { userId: seat, brokerageId: BA, userType }))).r
    const lead = await scopeOf(U_LEADA1, "team_lead")
    const owner = await scopeOf(U_OWNA, "broker_owner")
    const r1: any = lead?.ok ? await reach({ tier: "brokerage", scope: lead.scope, platformStaff: false }) : null
    check("QZ02 POSITIVE the team 1 lead's commission board is their team's agents (team 1's agents.id), named as their team",
      r1?.tier === "team" && has(r1.agentIds ?? [], AGA_L1, AGA1) && (r1.teamIds ?? []).includes(TA1), r1)
    check("QZ02 NEGATIVE … and holds no team 2 agent and no agent on no team — never the brokerage board",
      r1?.tier === "team" && lacks(r1.agentIds ?? [], AGA_L2, AGA2, AGA3, AGAX, AGA_BRK1), r1)
    const r2: any = owner?.ok ? await reach({ tier: "brokerage", scope: owner.scope, platformStaff: false }) : null
    check("QZ02 POSITIVE the tenant owner keeps the brokerage board", r2?.tier === "brokerage" && r2.agentIds === null, r2)
    const r3: any = await reach({ tier: "brokerage", scope: null, platformStaff: false })
    check("QZ02 NEGATIVE (fail closed) a scope that could not be read HOLDS the board — never the brokerage's in its place", r3?.tier === "held", r3)
    const src = stripComments(existsSync(join(ROOT, "app/dashboard/team/page.tsx")) ? readFileSync(join(ROOT, "app/dashboard/team/page.tsx"), "utf8") : "")
    const fed = (s: string) => /commissionBoardReach\(/.test(s) && /\.in\(\s*"agent_id"\s*,\s*gciReach\.agentIds/.test(s)
    check("QZ02 POSITIVE the page asks commissionBoardReach and feeds its agents to the commission read (source scan, comment-stripped)", fed(src))
    check("QZ02 positive control: the scan fails a copy whose commission read takes the page's own team list instead",
      !fed(src.replace(/\.in\(\s*"agent_id"\s*,\s*gciReach\.agentIds[^)]*\)/, '.in("agent_id", viewerTeamAgentIds)')))
  }

  section("QZ02 · a SINGLE-office team lead's hierarchy is their team — never another team's contact or deal, never the tenant")
  {
    // The integrator's item: lib/kernel/resolve-user-office.ts resolveHierarchyScope made every roster seat tenant-wide on a
    // single-office tenant by user_type alone — team_lead included. The world: tenant A with its south office retired (one active
    // office) on the brokerage tier; team 1 (lead Lena) and team 2 (lead Marcus) both still live.
    const H = await load("lib/kernel/resolve-user-office.ts")
    const DWO = await load("lib/auth/deal-work-ownership.ts")
    const CA = await load("lib/auth/contact-access.ts")
    const QRG = await load("lib/marketing/qr-governance.ts")
    const oneOffice = (t: Record<string, Row[]>) => {
      for (const l of t.locations) if (l.id === LA2) l.status = "inactive"
      for (const b of t.brokerages) if (b.id === BA) b.plan_tier = "brokerage"
    }
    const hierOf = async (seat: string, world?: () => MemClient, prep?: (t: Record<string, Row[]>) => void) =>
      (await drive(seat, () => fnOf(H, "resolveViewerHierarchy")(svc(), { userId: seat, brokerageId: world ? BS : BA }), { world, prep })).r
    /** The record gates' own placement (resolveRecordOffice) judged by the rule's own test (recordInScope). */
    const holds = async (scope: any, rec: { locationId?: string | null; teamId?: string | null; agentId?: string | null }) => {
      const d = await drive(null, async () => {
        const placed = await fnOf(H, "resolveRecordOffice")(svc(), BA, rec)
        return placed?.ok ? fnOf(H, "recordInScope")(scope, { locationId: placed.locationId, teamId: placed.teamId, ownWork: false }) : { placed }
      }, { prep: oneOffice })
      return d.r === true
    }
    const lead = await hierOf(U_LEADA1, undefined, oneOffice)
    const s = lead?.ok ? lead.scope : null
    check("QZ02 POSITIVE the single-office team 1 lead's hierarchy is the team they lead — kind teams, exactly team 1",
      !!s && s.kind === "teams" && !s.aggregate && s.teamIds.length === 1 && s.teamIds[0] === TA1, s ?? lead)
    const ownContact = s ? await holds(s, { locationId: LA1, teamId: TA1, agentId: AGA1 }) : false
    const ownDeal = s ? await holds(s, { agentId: AGA1 }) : false
    check("QZ02 POSITIVE … and it holds their team agent's contact (Dana) and deal (01 Deal Lane), placed by the record gates' own placement",
      !!s && s.kind === "teams" && ownContact && ownDeal, { kind: s?.kind, ownContact, ownDeal })
    const otherContact = s ? await holds(s, { locationId: LA2, teamId: TA2, agentId: AGA2 }) : true
    const otherDeal = s ? await holds(s, { agentId: AGA2 }) : true
    const unteamed = s ? await holds(s, { locationId: LA1, teamId: null, agentId: AGA3 }) : true
    check("QZ02 NEGATIVE it does NOT hold team 2's contact (Eli) or team 2's deal (02 Deal Lane), nor the teamless agent's contact — never the tenant",
      !!s && !s.aggregate && !otherContact && !otherDeal && !unteamed, { aggregate: s?.aggregate, otherContact, otherDeal, unteamed })
    const qr = await drive(U_LEADA1, () => fnOf(QRG, "resolveQrAuthority")({ brokerageId: BA, userId: U_LEADA1, agentId: AGA_L1, userType: "team_lead" }, { client: svc() }), { prep: oneOffice })
    check("QZ02 NEGATIVE a reader of the rule (the QR authority): the single-office team lead manages their team's codes, not every code in the account",
      qr.r?.ok === true && qr.r.authority?.kind === "teams" && (qr.r.authority?.teamIds ?? []).join() === TA1, qr.r?.authority ?? qr.r)
    // Controls beside them: the roster rule still runs here, and the m526 principal keeps the tenant.
    const broker = await hierOf(U_BRKA1, undefined, oneOffice)
    check("QZ02 positive control: in the same one-office world the office broker IS the whole tenant (the roster rule still runs; the world is single-office)",
      broker?.ok === true && broker.scope.kind === "tenant" && broker.scope.aggregate === true, broker?.scope ?? broker)
    const principal = await hierOf(U_LEADS, () => soleWorld("team"))
    check("QZ02 POSITIVE the tenant principal (a TEAM subscription's only team, led by them) keeps the whole tenant in the hierarchy",
      principal?.ok === true && principal.scope.aggregate === true && principal.scope.basis.some((b: string) => /tenant principal/.test(b)), principal?.scope ?? principal)
    const notPrincipal = await hierOf(U_LEADS, () => soleWorld("brokerage"))
    check("QZ02 NEGATIVE a BROKERAGE-tier tenant with one live team is not a principal's tenant — its lead's hierarchy is that team",
      notPrincipal?.ok === true && notPrincipal.scope.kind === "teams" && notPrincipal.scope.teamIds.join() === TS, notPrincipal?.scope ?? notPrincipal)
    // The record gates (regression locks — they judged a team lead by their team before this change, and still do).
    const dealGate = (deal: string) => drive(U_LEADA1, () => fnOf(DWO, "loadDealWorkAccess")(svc(), { userId: U_LEADA1, brokerageId: BA, userType: "team_lead", transactionId: deal }), { prep: oneOffice })
    const dNo = await dealGate(DA2), dYes = await dealGate(DA1)
    check("QZ02 NEGATIVE (lock) the deal gate gives the single-office team 1 lead no read of team 2's deal",
      dNo.r?.ok === true && dNo.r.access?.capabilities?.read === false && !(dNo.r.access?.roles ?? []).includes("team_lead"), dNo.r?.access ?? dNo.r)
    check("QZ02 POSITIVE (lock) … and the team lead's role on their team agent's deal", dYes.r?.ok === true && (dYes.r.access?.roles ?? []).includes("team_lead") && dYes.r.access?.capabilities?.read === true, dYes.r?.access ?? dYes.r)
    const cNo = await drive(U_LEADA1, () => fnOf(CA, "assertCanActOnContact")(C2, { intent: "read" }), { prep: oneOffice })
    const cYes = await drive(U_LEADA1, () => fnOf(CA, "assertCanActOnContact")(C1, { intent: "read" }), { prep: oneOffice })
    check("QZ02 NEGATIVE (lock) the contact gate refuses the single-office team 1 lead team 2's contact, in words", cNo.r?.ok === false && ENGLISH(errOf(cNo.r)), errOf(cNo.r) || cNo.r)
    check("QZ02 POSITIVE (lock) … and admits their team agent's contact", cYes.r?.ok === true, cYes.r?.error ?? cYes.r?.ok)
  }

  section("QZ02 · the team announcement's audience is the sender's scope — offered on the list and enforced on the send")
  {
    // app/actions/communications.ts: listAnnouncementTeamsAction (the composer's choices) and notifyBrokerageAgentsAction (the
    // send) ask ONE rule. The team lead who may announce at all is a team-tier principal (lib/kernel/tenancy-principal.ts), so
    // the forged-audience negative runs in the sole-team world on the TEAM tier; office brokers and the owner in tenant A.
    const COMM = await load("app/actions/communications.ts")
    const listAud = (seat: string, world?: () => MemClient) => drive(seat, () => fnOf(COMM, "listAnnouncementTeamsAction")(), { world })
    const sendAs = (seat: string, input: Record<string, unknown>, world?: () => MemClient) =>
      drive(seat, () => fnOf(COMM, "notifyBrokerageAgentsAction")({ subject: "Friday meeting", body: "Moved to 9am.", priority: "medium", ...input }), {
        world, prep: (t) => { for (const k of ["notifications", "agent_action_ledger", "action_ledger", "lifecycle_events"]) t[k] = t[k] ?? [] },
      })
    const teamTier = () => soleWorld("team")
    const leadList = await listAud(U_LEADS, teamTier)
    check("QZ02 POSITIVE the team lead's composer offers exactly their team — never \"Whole brokerage\"",
      leadList.r?.ok === true && leadList.r.brokerage === false && ids(leadList.r.teams).join() === TS, leadList.r)
    const forged = await sendAs(U_LEADS, { scope: "brokerage", teamId: null }, teamTier)
    check("QZ02 NEGATIVE a forged \"whole brokerage\" audience from the team lead is REFUSED in words — not rewritten, and nothing is written",
      forged.r?.ok === false && /whole-brokerage/i.test(errOf(forged.r)) && wrote(forged, "notifications") === 0, { r: forged.r, notifications: wrote(forged, "notifications") })
    const own = await sendAs(U_LEADS, { scope: "team", teamId: TS }, teamTier)
    check("QZ02 POSITIVE (control) the same lead announcing to their own team is delivered — to the team, in-app",
      own.r?.ok === true && own.r.scope === "team" && wrote(own, "notifications") > 0, { r: own.r, notifications: wrote(own, "notifications") })
    const brokerList = await listAud(U_BRKA1)
    check("QZ02 POSITIVE/NEGATIVE the north office broker is offered their office's team only — no \"Whole brokerage\", no south team",
      brokerList.r?.ok === true && brokerList.r.brokerage === false && ids(brokerList.r.teams).join() === TA1, brokerList.r)
    const brokerForged = await sendAs(U_BRKA1, { scope: "brokerage", teamId: null })
    check("QZ02 NEGATIVE (lock) a forged \"whole brokerage\" from the office broker is refused and nothing is written",
      brokerForged.r?.ok === false && wrote(brokerForged, "notifications") === 0, brokerForged.r)
    const ownerList = await listAud(U_OWNA)
    check("QZ02 positive control: the tenant owner is offered the whole brokerage and both of its teams (never tenant B's)",
      ownerList.r?.ok === true && ownerList.r.brokerage === true && has(ids(ownerList.r.teams), TA1, TA2) && lacks(ids(ownerList.r.teams), TB1), ownerList.r)
    // The client list (source scan, comment-stripped): the composer offers only what the server listed — no hard-coded
    // "Whole brokerage" item, and the brokerage choice exists only when the server's answer says so.
    const composerPath = join(ROOT, "app/dashboard/admin/command-center/team-announcement-composer.tsx")
    const composer = existsSync(composerPath) ? stripComments(readFileSync(composerPath, "utf8")) : ""
    const serverListed = (src: string) => !/<SelectItem\s+value="brokerage"/.test(src) && /r\.brokerage\s*\?/.test(src) && /listAnnouncementTeamsAction\(\)/.test(src)
    check("QZ02 POSITIVE the composer's audience list is the server's answer — \"Whole brokerage\" only when the server offers it", serverListed(composer))
    check("QZ02 positive control: the scan fails a copy that hard-codes the \"Whole brokerage\" item again",
      !serverListed(composer.replace("<SelectContent>", '<SelectContent><SelectItem value="brokerage">Whole brokerage</SelectItem>')))
  }

  // ═══ EV-SCOPE-01 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("EV-SCOPE-01 · a team A lead is refused a team B deal at the deal desk, and its card is not shown")
  {
    const desk = (seat: string, role: string, transactionId: string) => drive(seat, () => RG.decideDealDesk({ userId: seat, role, brokerageId: BA, transactionId }))
    const no = await desk(U_LEADA1, "team_lead", DA2)
    const yes = await desk(U_LEADA1, "team_lead", DA1)
    check("EV-SCOPE-01 NEGATIVE the team 1 lead acting on a team 2 deal is refused at the deal desk", no.r?.allowed === false, no.r)
    check("EV-SCOPE-01 POSITIVE the team 1 lead acting on their team agent's deal is admitted (via their led team)", yes.r?.allowed === true && yes.r?.via === "led_team", yes.r)
    const list = await listDeals(U_LEADA1)
    const b = await board(U_LEADA1, "team_lead")
    check("EV-SCOPE-01 NEGATIVE the team 2 deal's card is on neither the team 1 lead's deal list nor their work board",
      list.r?.success === true && !ids(list.r?.data).includes(DA2) && b.r?.ok === true && !areaIds(b, "deals").includes(DA2), { list: fmt(ids(list.r?.data)), board: fmt(areaIds(b, "deals")) })
  }

  // ═══ EV-SCOPE-07 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("EV-SCOPE-07 · two responsibilities (agent in office 1 + coordinator for one team 2 deal) = the union of the two scoped sets")
  {
    const q = await listDeals(U_AGX)
    const got = ids(q.r?.data)
    check("EV-SCOPE-07 POSITIVE Quinn's deal list holds their own deal AND the team 2 deal their coordinator row is assigned", q.r?.success === true && has(got, DAXO, DA2B), fmt(got))
    check("EV-SCOPE-07 NEGATIVE … and nothing else: no other team 2 deal, no office 1 colleague's deal, not the tenant", q.r?.success === true && lacks(got, DA2, DA1, DA3, DA_OV, DA_NONE, DB1), fmt(got))
    const desk = (tx: string) => drive(U_AGX, () => RG.decideDealDesk({ userId: U_AGX, role: "agent", brokerageId: BA, transactionId: tx }))
    const assigned = await desk(DA2B), other = await desk(DA2), ownD = await desk(DAXO)
    check("EV-SCOPE-07 POSITIVE the deal desk admits Quinn on the assigned team 2 deal (via the assignment) and on their own deal",
      assigned.r?.allowed === true && assigned.r?.via === "assigned" && ownD.r?.allowed === true, { assigned: assigned.r, own: ownD.r })
    check("EV-SCOPE-07 NEGATIVE the deal desk refuses Quinn on team 2's other deal", other.r?.allowed === false, other.r)
    const ended = await drive(U_AGX, () => RG.decideDealDesk({ userId: U_AGX, role: "agent", brokerageId: BA, transactionId: DA2B }), { prep: (t) => { const c = t.transaction_coordinators.find((x) => x.id === TCX); if (c) c.is_active = false } })
    check("EV-SCOPE-07 NEGATIVE (revoked) once Quinn's coordinator row is inactive, the assigned deal is refused too", ended.r?.allowed === false, ended.r)
    const blind = await drive(U_AGX, () => RG.decideDealDesk({ userId: U_AGX, role: "agent", brokerageId: BA, transactionId: DA2B }), { refuse: (t) => t === "transaction_coordinators" })
    check("EV-SCOPE-07 NEGATIVE (fail closed) a refused coordinator read refuses the deal — never admits on a guess", blind.r?.allowed === false, blind.r)
    const tasks = await listTasks(U_AGX)
    check("EV-SCOPE-07 POSITIVE/NEGATIVE Quinn's task list: their own task and the assigned deal's task — not team 2's other task",
      tasks.r?.success === true && has(ids(tasks.r?.tasks), TK_X, TK2B) && lacks(ids(tasks.r?.tasks), TK2, TK1), fmt(ids(tasks.r?.tasks)))
  }

  // ═══ QZ05 — EVIDENCE, REVIEW, RULE ════════════════════════════════════════════════════════════════════════════════════════
  section("QZ05 · the deal's agent and its assigned coordinator submit evidence for any blocking item; a reviewer or the rule verifies it")
  {
    const submit = fnOf(TCO, "submitComplianceEvidence")
    const row = (cid: string) => T("transaction_compliance_log").find((r) => r.id === cid)
    const upd = (checkId: string, transactionId: string, status: string, extra: Record<string, unknown> = {}) => () => TCO.updateComplianceCheck({ checkId, transactionId, brokerageId: BA, status, ...extra })
    const NOTE = "Seller signed the property disclosure on page 4; copy uploaded to the deal file."

    const ag = await drive(U_AGA1, () => submit({ checkId: BL(DA1), transactionId: DA1, documentId: TD1, source: "deal_upload", note: NOTE }))
    const agRow = row(BL(DA1)), ledger = T("agent_action_ledger").filter((r) => r.action === "compliance.evidence.submit"), tl = T("transaction_timeline").filter((r) => r.activity_type === "compliance_evidence_submitted")
    check("QZ05 POSITIVE the deal's agent submits evidence for a BLOCKING item → it is in review (needs_review), the submitter recorded, nothing verified",
      ag.r?.success === true && agRow?.status === "needs_review" && agRow?.checked_by === U_AGA1 && agRow?.resolved_by == null && ENGLISH(String(ag.r?.message ?? "")), { r: ag.r, row: agRow })
    check("QZ05 POSITIVE EVIDENCE (law 5) the submission is on the action ledger (compliance.evidence.submit, executed, the document named) and on the deal timeline",
      ledger.length === 1 && ledger[0].status === "executed" && (ledger[0].detail as Row)?.document_id === TD1 && (ledger[0].detail as Row)?.verified_by_rule === false && tl.length === 1 && (tl[0].metadata as Row)?.check_id === BL(DA1),
      { ledger: ledger.map((r) => ({ s: r.status, d: r.detail })), tl: tl.length })
    const self = await drive(U_AGA1, upd(BL(DA1), DA1, "pass"), { keep: true })
    check("QZ05 NEGATIVE the agent who submitted it cannot then mark it verified (refused; still in review)", self.r?.success !== true && row(BL(DA1))?.status === "needs_review", self.r)
    const version = String(row(BL(DA1))?.updated_at ?? "")
    const co = await drive(U_COA, upd(BL(DA1), DA1, "pass", { expectedVersion: version, resolutionNotes: "Reviewed the signed disclosure in the file." }), { keep: true })
    check("QZ05 POSITIVE an independent reviewer (the compliance officer) verifies the submitted item — resolved_by names the reviewer, not the submitter",
      co.r?.success === true && row(BL(DA1))?.status === "pass" && row(BL(DA1))?.resolved_by === U_COA, { r: co.r, row: row(BL(DA1)) })

    const tc = await drive(U_TC1, () => submit({ checkId: BL(DA1), transactionId: DA1, note: NOTE }))
    check("QZ05 POSITIVE the deal's ASSIGNED coordinator submits evidence for a blocking item (a written note) → in review", tc.r?.success === true && row(BL(DA1))?.status === "needs_review" && row(BL(DA1))?.checked_by === U_TC1, { r: tc.r, row: row(BL(DA1)) })
    const tcOff = await drive(U_TC2, () => submit({ checkId: BL(DA1), transactionId: DA1, note: NOTE }))
    check("QZ05 NEGATIVE a coordinator NOT assigned to the deal cannot submit on it — the evidence door refuses at the deal desk (0 compliance writes)",
      DOOR && tcOff.r?.success !== true && wrote(tcOff, "transaction_compliance_log") === 0 && row(BL(DA1))?.status === "pending" && ENGLISH(errOf(tcOff.r)), { r: tcOff.r })
    const tcPass = await drive(U_TC1, upd(BL(DA1), DA1, "pass"))
    check("QZ05 NEGATIVE the assigned coordinator cannot mark a blocking item verified — refused in words, the row untouched",
      tcPass.r?.success !== true && /reviewer/.test(errOf(tcPass.r)) && wrote(tcPass, "transaction_compliance_log") === 0 && row(BL(DA1))?.status === "pending", tcPass.r)
    const leadPass = await drive(U_LEADA1, upd(BL(DA1), DA1, "pass"))
    check("QZ05 NEGATIVE the team lead cannot mark their team's blocking item verified (a reviewer's act)", leadPass.r?.success !== true && wrote(leadPass, "transaction_compliance_log") === 0 && row(BL(DA1))?.status === "pending", leadPass.r)
    const leadSubmit = await drive(U_LEADA1, () => submit({ checkId: BL(DA1), transactionId: DA1, note: NOTE }))
    check("QZ05 POSITIVE … the team lead CAN step in by submitting the evidence (→ in review)", leadSubmit.r?.success === true && row(BL(DA1))?.status === "needs_review", leadSubmit.r)
    const tcHoa = await drive(U_TC1, upd(CL(DA1), DA1, "pass"))
    check("QZ05 POSITIVE control: the coordinator still clears a NON-blocking item themself", tcHoa.r?.success === true && row(CL(DA1))?.status === "pass", tcHoa.r)

    // a broker who is not on the deal SUBMITS, then tries to verify their own submission
    const brkSub = await drive(U_BRKA1, () => submit({ checkId: BL(DA3), transactionId: DA3, note: NOTE }))
    const brkSelf = await drive(U_BRKA1, upd(BL(DA3), DA3, "pass"), { keep: true })
    check("QZ05 NEGATIVE the person who submitted the evidence never verifies it — not even a broker (refused, recorded as a closing-plane DENY)",
      brkSub.r?.success === true && brkSelf.r?.success !== true && /submitted the evidence/.test(errOf(brkSelf.r)) && row(BL(DA3))?.status === "needs_review"
      && T("agent_action_ledger").some((r) => r.action === "compliance.decision.do_nothing" && r.actor_user_id === U_BRKA1), { sub: brkSub.r, self: brkSelf.r })
    const prepSubmitted = (t: Record<string, Row[]>) => {
      const r = t.transaction_compliance_log.find((x) => x.id === BL(DA3)); if (r) { r.status = "needs_review"; r.checked_by = U_BRKA1; r.updated_at = "2026-03-05T00:00:00.000Z" }
      t.transaction_timeline.push({ id: id("4", 1), brokerage_id: BA, transaction_id: DA3, activity_type: "compliance_evidence_submitted", performed_by: U_BRKA1, metadata: { check_id: BL(DA3) }, description: "x", created_at: "2026-03-05T00:00:00.000Z" })
    }
    const brkSelf2 = await drive(U_BRKA1, upd(BL(DA3), DA3, "pass"), { prep: prepSubmitted })
    check("QZ05 NEGATIVE (seeded submission) a broker whose evidence is on the row cannot verify it (0 compliance writes)",
      brkSelf2.r?.success !== true && wrote(brkSelf2, "transaction_compliance_log") === 0 && row(BL(DA3))?.status === "needs_review", brkSelf2.r)
    const brkOther = await drive(U_OWNA, upd(BL(DA3), DA3, "pass", { resolutionNotes: "Reviewed." }), { prep: prepSubmitted })
    check("QZ05 POSITIVE control: another reviewer (the tenant owner, not on the deal) verifies that same submission", brkOther.r?.success === true && row(BL(DA3))?.status === "pass" && row(BL(DA3))?.resolved_by === U_OWNA, brkOther.r)
    const blindTl = await drive(U_OWNA, upd(BL(DA3), DA3, "pass"), { prep: prepSubmitted, refuse: (t) => t === "transaction_timeline" })
    check("QZ05 NEGATIVE (fail closed) when who-submitted cannot be read, a blocking pass changes nothing", blindTl.r?.success !== true && wrote(blindTl, "transaction_compliance_log") === 0, blindTl.r)
  }

  section("QZ05 · the deterministic rule verifies only a document that IS the item, read with high confidence, final and fully signed")
  {
    const submit = fnOf(TCO, "submitComplianceEvidence")
    const row = (cid: string) => T("transaction_compliance_log").find((r) => r.id === cid)
    const viaDoc = (documentId: string) => drive(U_AGA1, () => submit({ checkId: AD(DA1), transactionId: DA1, documentId, source: "deal_file" }))
    const ok = await viaDoc(DOC_OK)
    check("QZ05 POSITIVE a deal-file agency disclosure, high confidence, signed by every party → VERIFIED BY RULE (pass; no person recorded as the verifier)",
      ok.r?.success === true && ok.r?.verifiedByRule === true && row(AD(DA1))?.status === "pass" && row(AD(DA1))?.resolved_by == null && /Verified by rule/.test(String(row(AD(DA1))?.resolution_notes ?? "")), { r: ok.r, row: row(AD(DA1)) })
    for (const [label, docId] of [["read with medium confidence", DOC_LOW], ["missing a party's signature", DOC_UNSIGNED], ["a different document type", DOC_WRONG]] as const) {
      const d = await viaDoc(docId)
      check(`QZ05 NEGATIVE a document ${label} is never verified by rule — it goes to a reviewer (needs_review)`, d.r?.success === true && d.r?.verifiedByRule === false && row(AD(DA1))?.status === "needs_review", { r: d.r, row: row(AD(DA1))?.status })
    }
    const foreign = await viaDoc(DOC_FOREIGN)
    check("QZ05 NEGATIVE another deal's document is refused as evidence (0 compliance writes)", foreign.r?.success !== true && wrote(foreign, "transaction_compliance_log") === 0 && /not in this deal/.test(errOf(foreign.r)), foreign.r)
    const computed = await drive(U_AGA1, () => submit({ checkId: TR(DA1), transactionId: DA1, note: "The closing disclosure went out four days ago." }))
    check("QZ05 NEGATIVE a COMPUTED row takes no hand-submitted evidence at the evidence door (it re-checks from the documents) — 0 writes", DOOR && computed.r?.success !== true && wrote(computed, "transaction_compliance_log") === 0 && /re-checks/.test(errOf(computed.r)), computed.r)
    const thin = await drive(U_AGA1, () => submit({ checkId: BL(DA1), transactionId: DA1, note: "done" }))
    check("QZ05 NEGATIVE an empty claim ('done', no document) is not evidence at the evidence door — refused in words, 0 writes", DOOR && thin.r?.success !== true && wrote(thin, "transaction_compliance_log") === 0 && /at least 20 characters/.test(errOf(thin.r)), thin.r)
    const pure = typeof CCC.decideEvidenceAutoVerify === "function" ? CCC.decideEvidenceAutoVerify : null
    const fact = { classification: "agency_disclosure", classificationConfidence: "high", status: "signed", superseded: false, signatureBearing: true, signatureCompleteness: signedFully }
    check("QZ05 POSITIVE control (pure rule): the matching fact verifies; superseded, draft, review-state and unmapped items do not",
      !!pure && pure({ checkType: "agency_disclosure", document: fact }).verified === true && pure({ checkType: "agency_disclosure", document: { ...fact, superseded: true } }).verified === false
      && pure({ checkType: "agency_disclosure", document: { ...fact, status: "draft" } }).verified === false && pure({ checkType: "agency_disclosure", document: { ...fact, status: "review" } }).verified === false
      && pure({ checkType: "property_disclosure", document: { ...fact, classification: "disclosure" } }).verified === false)
  }

  section("QZ05 · compliance stays correct after the deal closes")
  {
    const submit = fnOf(TCO, "submitComplianceEvidence")
    const closed = (t: Record<string, Row[]>) => { const d = t.transactions.find((x) => x.id === DA1); if (d) { d.status = "closed"; d.stage = "CLOSED" } }
    const post = await drive(U_AGA1, () => submit({ checkId: BL(DA1), transactionId: DA1, note: "The signed disclosure was found in the seller's closing packet." }), { prep: closed })
    const r = T("transaction_compliance_log").find((x) => x.id === BL(DA1))
    check("QZ05 POSITIVE a CLOSED deal still takes evidence for an open blocking item (→ in review)", post.r?.success === true && r?.status === "needs_review", post.r)
    const inReview = T("transaction_compliance_log").find((x) => x.id === BL(DA1))?.status === "needs_review"
    const gate = await drive(U_AGA1, () => TCO.canProceedToClosingPrep(DA1, BA), { keep: true })
    check("QZ05 NEGATIVE the close gate still holds a blocking item that is only in review (no fabricated approval)",
      inReview && gate.r?.allowed === false && (gate.r?.blockers ?? []).some((b: string) => /Property Disclosure/.test(b)), { inReview, gate: gate.r })
    const v = String(T("transaction_compliance_log").find((x) => x.id === BL(DA1))?.updated_at ?? "")
    const co = await drive(U_COA, () => TCO.updateComplianceCheck({ checkId: BL(DA1), transactionId: DA1, brokerageId: BA, status: "pass", expectedVersion: v, resolutionNotes: "Post-close review of the signed disclosure." }), { keep: true })
    check("QZ05 POSITIVE the compliance officer verifies it after close (their grant reaches the closed deal)", co.r?.success === true && T("transaction_compliance_log").find((x) => x.id === BL(DA1))?.status === "pass", co.r)
  }

  // ═══ QZ32 — TWO AGENTS / TWO COORDINATORS / TWO OFFICE BROKERS ════════════════════════════════════════════════════════════
  section("QZ32 · two agents with distinct ZIP territories receive the right contacts; an overlap and an unclaimed ZIP")
  {
    const route = (zip: string) => drive(null, () => CAS.resolveAgentForContact({ brokerageId: BA, ownerAgentId: null, teamId: null, source: "website", propertyZipCode: zip, client: svc() }))
    const z1 = await route("78701"), z2 = await route("78702"), z3 = await route("78703"), z4 = await route("78704")
    check("QZ32 POSITIVE a contact in Avery's ZIP goes to Avery, and one in Riley's ZIP to Riley (method: territory)",
      z1.r?.agentId === AGA1 && z1.r?.method === "territory" && z2.r?.agentId === AGA2 && z2.r?.method === "territory", { z1: z1.r, z2: z2.r })
    check("QZ32 NEGATIVE (overlap) a ZIP both claim goes to ONE of the two claimants — never a third agent, never both",
      (z3.r?.agentId === AGA1 || z3.r?.agentId === AGA2) && z3.r?.method === "territory", z3.r)
    check("QZ32 NEGATIVE (unassigned resource) an unclaimed ZIP is not routed by territory — it falls to the brokerage's ordinary routing", z4.r?.method !== "territory" && z4.r?.agentId !== undefined, z4.r)
    // the contacts each agent then works: records, cards and tasks follow the owner the territory chose
    const routed = (t: Record<string, Row[]>) => {
      t.contacts.push({ id: id("e", 21), contact_id: id("e", 31), brokerage_id: BA, agent_id: z1.r?.agentId ?? null, team_id: null, location_id: null, first_name: "Zip", last_name: "North", email: "zn@example.test", status: "active", deleted_at: null })
      t.contacts.push({ id: id("e", 22), contact_id: id("e", 32), brokerage_id: BA, agent_id: z2.r?.agentId ?? null, team_id: null, location_id: null, first_name: "Zip", last_name: "South", email: "zs@example.test", status: "active", deleted_at: null })
      t.showing_requests.push({ id: id("5", 51), brokerage_id: BA, contact_id: id("e", 21), property_address: "1 North Way", property_city: "Austin", status: "pending", requested_date: "2026-06-20", created_at: "2026-03-09T00:00:00.000Z" })
      t.showing_requests.push({ id: id("5", 52), brokerage_id: BA, contact_id: id("e", 22), property_address: "2 South Way", property_city: "Austin", status: "pending", requested_date: "2026-06-20", created_at: "2026-03-09T00:00:00.000Z" })
      t.tasks.push(task(id("f", 21), BA, z1.r?.agentId ?? AGA1, null, id("e", 21)), task(id("f", 22), BA, z2.r?.agentId ?? AGA2, null, id("e", 22)))
    }
    const avery = await board(U_AGA1, "agent", routed), riley = await board(U_AGA2, "agent", routed)
    check("QZ32 POSITIVE/NEGATIVE each territory agent's board shows the routed buyer's shopping and task — and not the other agent's",
      avery.r?.ok === true && riley.r?.ok === true && areaIds(avery, "shopping").includes(id("5", 51)) && !areaIds(avery, "shopping").includes(id("5", 52)) && areaIds(avery, "tasks").includes(id("f", 21)) && !areaIds(avery, "tasks").includes(id("f", 22))
      && areaIds(riley, "shopping").includes(id("5", 52)) && !areaIds(riley, "shopping").includes(id("5", 51)), { a: fmt(areaIds(avery, "shopping")), r: fmt(areaIds(riley, "shopping")) })
  }

  section("QZ32 · two coordinators with different agent rosters — the pool assigns, and each sees only their assigned deals, tasks and cards")
  {
    const sweep = await drive(null, () => POOL.applyTcAssignmentPools(svc(), BA, { onDate: POOL_DAY, actor: { kind: "person", userId: U_OWNA } }), { world: () => qqWorld({ coordinated: false, pools: true }) })
    const coOf = (d: string) => T("transactions").find((x) => x.id === d)?.coordinator_id ?? null
    check("QZ32 POSITIVE the roster pool gives Taylor's agents' deals to Taylor and Riley's deal to Morgan (DA1, DA3, DA_OV → TC1; DA2 → TC2)",
      sweep.r?.ok === true && coOf(DA1) === TC1 && coOf(DA3) === TC1 && coOf(DA_OV) === TC1 && coOf(DA2) === TC2, { r: sweep.r && { ok: sweep.r.ok, a: sweep.r.assigned?.length, h: sweep.r.held?.length, f: sweep.r.failed }, co: [coOf(DA1), coOf(DA2), coOf(DA3), coOf(DA_OV)] })
    const heldIds = ((sweep.r?.held ?? []) as Array<{ transactionId: string }>).map((h) => h.transactionId)
    check("QZ32 NEGATIVE (unassigned resources) a deal whose agent is on no roster, and a deal with no agent, are HELD for a person — never guessed",
      has(heldIds, DA_BRKOWN, DA_NONE) && coOf(DA_BRKOWN) === null && coOf(DA_NONE) === null, { held: fmt(heldIds) })
    const parse = typeof POOL.parseTcPool === "function" ? POOL.parseTcPool({ method: "agent_roster", members: [{ coordinatorId: TC1, agentIds: [AGA1] }, { coordinatorId: TC2, agentIds: [AGA1, AGA2] }] }) : null
    check("QZ32 NEGATIVE (overlapping rosters) one agent on two coordinators' lists is refused in words — an agent's deals go to one coordinator", !!parse && parse.ok === false && ENGLISH(String(parse.error ?? "")), parse)

    const t1 = await listDeals(U_TC1), t2 = await listDeals(U_TC2)
    check("QZ32 POSITIVE Taylor (coordinator 1) lists exactly the deals assigned to them", t1.r?.success === true && has(ids(t1.r?.data), DA1, DA3, DA_OV), fmt(ids(t1.r?.data)))
    check("QZ32 NEGATIVE Taylor lists no deal assigned to Morgan, no unassigned deal, not the tenant", t1.r?.success === true && lacks(ids(t1.r?.data), DA2, DA2B, DA_NONE, DA_BRKOWN, DB1), fmt(ids(t1.r?.data)))
    check("QZ32 POSITIVE/NEGATIVE Morgan (coordinator 2) lists DA2 and none of Taylor's", t2.r?.success === true && has(ids(t2.r?.data), DA2) && lacks(ids(t2.r?.data), DA1, DA3, DA_OV, DA2B), fmt(ids(t2.r?.data)))
    const k1 = await listTasks(U_TC1), k2 = await listTasks(U_TC2)
    check("QZ32 POSITIVE/NEGATIVE each coordinator's task list holds the tasks of THEIR assigned deals only",
      k1.r?.success === true && has(ids(k1.r?.tasks), TK1, TK3) && lacks(ids(k1.r?.tasks), TK2, TK_L1) && k2.r?.success === true && has(ids(k2.r?.tasks), TK2) && lacks(ids(k2.r?.tasks), TK1, TK3),
      { tc1: fmt(ids(k1.r?.tasks)), tc2: fmt(ids(k2.r?.tasks)) })
    const c1 = await board(U_TC1, "tc")
    check("QZ32 POSITIVE/NEGATIVE coordinator 1's work board cards: their assigned deals, not coordinator 2's", c1.r?.ok === true && has(areaIds(c1, "deals"), DA1, DA3) && lacks(areaIds(c1, "deals"), DA2, DA2B), c1.r?.ok ? fmt(areaIds(c1, "deals")) : c1.r)
    const off = await drive(U_TC1, () => RG.decideDealDesk({ userId: U_TC1, role: "tc", brokerageId: BA, transactionId: DA2 }))
    check("QZ32 NEGATIVE coordinator 1 is refused coordinator 2's deal at the deal desk", off.r?.allowed === false, off.r)
  }

  section("QZ32 · two office brokers in different offices — each their office, both an overlapping deal, neither an unassigned one")
  {
    const n = await listDeals(U_BRKA1), s = await listDeals(U_BRKA2)
    const nIds = ids(n.r?.data), sIds = ids(s.r?.data)
    check("QZ32 POSITIVE the north office broker lists the north office's deals (DA1, DA3, Quinn's DAXO, their own DA_BRKOWN)", n.r?.success === true && has(nIds, DA1, DA3, DAXO, DA_BRKOWN), fmt(nIds))
    check("QZ32 NEGATIVE the north office broker lists no south office deal and no other tenant's deal", n.r?.success === true && lacks(nIds, DA2, DA2B, DB1), fmt(nIds))
    check("QZ32 POSITIVE/NEGATIVE the south office broker lists the south office's deals and none of the north's", s.r?.success === true && has(sIds, DA2, DA2B) && lacks(sIds, DA1, DA3, DAXO, DA_BRKOWN), fmt(sIds))
    check("QZ32 POSITIVE (overlapping resource) a deal with a north agent on one side and a south agent on the other is on BOTH office brokers' lists", has(nIds, DA_OV) && has(sIds, DA_OV), { n: fmt(nIds), s: fmt(sIds) })
    check("QZ32 NEGATIVE (unassigned resource) a deal with no agent is on neither office broker's list (the tenant owner's only)", lacks(nIds, DA_NONE) && lacks(sIds, DA_NONE), { n: fmt(nIds), s: fmt(sIds) })
    const nt = await listTasks(U_BRKA1), st = await listTasks(U_BRKA2)
    check("QZ32 POSITIVE/NEGATIVE the office brokers' task lists split the same way (north: TK1, TK3; south: TK2)",
      nt.r?.success === true && st.r?.success === true && has(ids(nt.r?.tasks), TK1, TK3) && lacks(ids(nt.r?.tasks), TK2, TK2B) && has(ids(st.r?.tasks), TK2) && lacks(ids(st.r?.tasks), TK1, TK3),
      { n: fmt(ids(nt.r?.tasks)), s: fmt(ids(st.r?.tasks)) })
    const nb = await board(U_BRKA1, "broker")
    check("QZ32 POSITIVE/NEGATIVE the north office broker's board cards: north agents' listings and tickets, no south agent's", nb.r?.ok === true && areaIds(nb, "listings").includes(LS1) && !areaIds(nb, "listings").includes(LS2) && areaIds(nb, "support").includes(ST1) && !areaIds(nb, "support").includes(ST2),
      nb.r?.ok ? { l: fmt(areaIds(nb, "listings")), s: fmt(areaIds(nb, "support")) } : nb.r)
    const roll = await drive(U_BRKA1, () => MP.getTeamDashboard(TA2))
    check("QZ32 NEGATIVE the north office broker cannot open the south team's roll-up", !!roll.r?.__threw && !roll.r?.team, roll.r?.__threw ?? roll.r?.team?.id)
    const rollOwn = await drive(U_BRKA1, () => MP.getTeamDashboard(TA1))
    check("QZ32 POSITIVE … and opens the team based in their own office", !rollOwn.r?.__threw && rollOwn.r?.team?.id === TA1, rollOwn.r?.__threw ?? rollOwn.r?.team?.id)
  }

  // ═══ SHOW — requestShowing's contact gate ═════════════════════════════════════════════════════════════════════════════════
  section("SHOW · requestShowing asks the one contact gate on its session lane before any read or write")
  {
    const ask = (contactId: string) => () => SHOW.requestShowing({ contactId, listingId: null, propertyAddress: "202 Elm St", source: "agent_input", preferredDates: [{ date: "2026-06-20", time: "10:00" }], clientNotes: "Saturday works" })
    const foreign = await drive(U_AGA1, ask(C2))
    check("SHOW NEGATIVE an agent asking a showing for ANOTHER agent's buyer is refused in words — no showing request, no activity, no notification",
      foreign.r?.success !== true && /only by the buyer, their agent/.test(errOf(foreign.r)) && wrote(foreign, "showing_requests") === 0 && wrote(foreign, "notifications") === 0 && wrote(foreign, "activities") === 0,
      { r: errOf(foreign.r), writes: foreign.writes })
    const otherTenant = await drive(U_AGA1, ask(CB))
    check("SHOW NEGATIVE … and for another tenant's buyer (0 showing requests)", otherTenant.r?.success !== true && wrote(otherTenant, "showing_requests") === 0, { r: errOf(otherTenant.r) })
    const own = await drive(U_AGA1, ask(C1))
    check("SHOW POSITIVE the buyer's own agent passes the contact gate and the request is written (the later gates were reached)",
      wrote(own, "showing_requests") === 1 && own.calls.bba >= 1, { r: own.r, writes: own.writes.filter((w) => w.matched > 0).map((w) => w.table), calls: own.calls })
    const lead = await drive(U_LEADA1, ask(C1))
    check("SHOW POSITIVE the buyer's agent's team lead (oversight) passes the gate too", wrote(lead, "showing_requests") === 1, { r: errOf(lead.r) })
    const otherLead = await drive(U_LEADA2, ask(C1))
    check("SHOW NEGATIVE the OTHER team's lead is refused the team 1 buyer's showing (the record gate's team rule) — nothing written",
      otherLead.r?.success !== true && wrote(otherLead, "showing_requests") === 0 && wrote(otherLead, "notifications") === 0, { r: errOf(otherLead.r) })
    // CROSS-LANE (QM2): the gate requestShowing asks must BE the one record gate. requireContactAccess is the wrapper that also
    // admits the buyer themself (a contact seat — assertCanActOnContact alone would refuse the buyer their own showing); its STAFF
    // branch must hand the decision to assertCanActOnContact. Source scan, comment-stripped and string-blanked, with a control.
    const wrapper = existsSync(join(ROOT, "lib/portal/require-contact-access.ts")) ? blankStrings(stripComments(readFileSync(join(ROOT, "lib/portal/require-contact-access.ts"), "utf8"))) : ""
    const showSrc = existsSync(join(ROOT, "app/actions/showings.ts")) ? stripComments(readFileSync(join(ROOT, "app/actions/showings.ts"), "utf8")) : ""
    const delegates = (w: string) => /\bassertCanActOnContact\s*\(/.test(w)
    check("SHOW POSITIVE requestShowing's gate (requireContactAccess) hands every staff seat to the ONE record gate, assertCanActOnContact",
      /requireContactAccess\s*\(/.test(showSrc) && delegates(wrapper))
    check("SHOW positive control: the scan fails a copy of the wrapper whose staff branch decides by itself", !delegates(wrapper.replace(/\bassertCanActOnContact\s*\(/g, "isSameTenantStaff(")))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QQ_PASS" : "WAVE159_QQ_FAIL")
  if (failed) console.log(`FAILED:\n  - ${fails.join("\n  - ")}`)
  console.log(`
BLIND SPOTS (stated, not hidden):
  · SIMULATED — in-memory client: no row security, no CHECK / FK, no trigger; embeds are not joined (a select's embedded children are absent).
  · The work board's "buyer shopping" reads showing requests of at most 500 contacts in scope; a deal card is placed by its agent columns only.
  · The team page's panels are proved by a comment-stripped SOURCE scan (with a positive control), not rendered here; the render is a separate look.
  · The decision rail / approval cards (lane QA) are not driven here — EV-SCOPE-01 is held at the deal desk, the list and the board.
  · Territory routing's date window is not exercised (claims carry no dates); the real clock is never judged.
  · requestShowing's buyer-broker and financial gates are stubbed as passed; only the contact gate is under test.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("\n0 passed, 1 failed\nWAVE159_QQ_FAIL"); process.exit(1) })
