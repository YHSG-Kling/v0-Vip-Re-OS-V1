#!/usr/bin/env tsx
/**
 * scripts/wave159-za2-guard.ts — WAVE 159 · ROUND Z · LANE ZA2. Five authority / consent / money doors, each DRIVEN over the
 * in-memory client (scripts/in-memory-supabase.ts) through the real product module, each NEGATIVE beside its positive control:
 *
 *   P3   closing-compliance self-pass — the deal's own agent (an agent, or a broker who is an agent on the deal) never clears a
 *        BLOCKING compliance row (app/actions/transaction-compliance.ts updateComplianceCheck → decideComplianceCheckChange); the
 *        refusal changes nothing and leaves ONE closing-plane DENY row; the compliance officer, and a broker NOT on the deal, pass it.
 *   RA02 the closing plane's real door — app/actions/cda-portal.ts approveCdaAction, approved by the compliance officer (receipt
 *        read back: plane closing, ALLOW) and refused for the deal's agent, an unsigned CDA and another tenant (no CDA write).
 *   P4   the consent reader — a later Box-A-only submission no longer shadows an earlier Box B (answerConsentQuestion and the one
 *        promotional decision); a withdrawal still withdraws; a phone-only submission leaves contacts.tcpa_consent false.
 *   P6 / Z20 / RA12  missing commission — a close with no commission is listed in finance's payout review on the SAME request
 *        (no reaper tick), even when its task write was refused or a person closed the task unresolved; books reach per role; the
 *        close says so in words; no amount anywhere.
 *   P19  plane vocabulary — a carried-decision refusal at the generic door is recorded on plane action_sink; a by-plane reader
 *        counts each plane correctly.
 *   TEAM team transfer — after an agent moves teams, the OLD team's lead loses reach to the agent's contacts and the NEW lead has it
 *        (lib/auth/contact-access.ts assertCanActOnContact, team-lead branch).
 *
 * Loaded from W159ZA2_ROOT (default: this tree) so the same file run against the base tree shows each NEGATIVE red there.
 * SIMULATED: no live database, no row security, no CHECK / FK, no provider, no model, no send. Every id is fixed; no check judges
 * a date against the real clock (the close stamps today's date; only its presence is read). Console output of product code is
 * silenced. Nothing is written inside the repository.
 *
 * Stubbed with registerHooks (counted, never a product edit): server-only, next/cache, next/headers, next/navigation; the
 * supabase clients (the in-memory client; auth.getUser answers the seat; rpc refused, never faked); the model router; every
 * dispatcher (email, SMS, direct mail, video); the kernel event emitter and lifecycle transition; the client welcome and portal
 * invite; the payment provider; the final closing-file check (passed — scripts/closing-readiness-guard.ts holds it); and, ONLY
 * for the close path's own imports (stage-progression, the kernel close), the outer closing gates y3 stubs the same way.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-za2-guard.ts
 * Red at base:  W159ZA2_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-za2-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

const ROOT = process.env.W159ZA2_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
const DEBUG = process.env.W159ZA2_DEBUG === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}${DEBUG && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 900)}` : ""}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 900)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZA2 = { mem: null as MemClient | null, seat: null as string | null, refuse: null as null | ((table: string, method: string, args: unknown[]) => boolean),
  calls: { model: 0, provider: 0, sends: 0, welcome: 0, invite: 0, emit: 0, lifecycle: 0, closeGate: 0 } }
const REFUSAL = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
/** The in-memory client for the signed-in seat. A refusal rule turns ONE query (by table + method + arguments) into a resolved
 *  refusal, exactly as supabase-js resolves one — the rest of the database answers normally. */
G.__ZA2.base = () => {
  const m = G.__ZA2.mem as MemClient
  const client: any = m as any
  client.auth = { getUser: async () => ({ data: { user: G.__ZA2.seat ? { id: G.__ZA2.seat, email: "seat@example.test", user_metadata: {}, app_metadata: {} } : null }, error: G.__ZA2.seat ? null : { message: "no session" } }) }
  if (typeof client.rpc !== "function") client.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } })
  const rule = G.__ZA2.refuse as null | ((t: string, k: string, a: unknown[]) => boolean)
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
const C = "globalThis.__ZA2.calls"
const OVERRIDE: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__ZA2.base() }; export async function createServerClient(){ return globalThis.__ZA2.base() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__ZA2.base() }",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${C}.model++; return { text: 'stub', usage: {} } }; export async function generateObjectRouted(){ ${C}.model++; return { object: {}, usage: {} } }`,
  "lib/providers/dispatch.ts": `const s = () => { ${C}.sends++; return { success: true, providerKey: 'simulated', messageId: 'sim-' + ${C}.sends } }; export async function dispatchEmail(){ return s() }; export async function dispatchPlatformEmail(){ return s() }; export async function dispatchSms(){ return s() }; export async function dispatchDirectMail(){ return s() }; export async function dispatchVideo(){ return s() }`,
  "lib/kernel/emit.ts": `export async function emitKernelEvent(){ ${C}.emit++; return { inserted: true, lifecycleEventId: 'ev-' + ${C}.emit, fanOutOk: true, error: null } }`,
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ ${C}.lifecycle++; return { success: true } }`,
  "lib/kernel/client-welcome.ts": `export async function ensureClientWelcome(){ ${C}.welcome++; return { state: 'sent' } }`,
  "lib/portal/portal-invite-core.ts": `export async function createSystemPortalInvite(){ ${C}.invite++; return { ok: true } }; export async function issuePortalInvite(){ ${C}.invite++; return { ok: true } }`,
  "lib/providers/payment.ts": `export async function createTransfer(){ ${C}.provider++; throw new Error('provider seam: never called in this proof') }; export async function findTransferForPayout(){ ${C}.provider++; throw new Error('provider seam: never called in this proof') }`,
  // The closing-file re-check (lane 153D) is SIMULATED as passed — not the rule under test (scripts/closing-readiness-guard.ts holds it).
  "lib/transactions/final-compliance-check.ts": "export async function runFinalComplianceCheck(){ return { passed: true, blockers: [] } }",
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
}
/** The close path's OUTER gates (y3 stubs them the same way; their own guards prove them) — only for the close path's own imports. */
const CLOSE_PARENTS = ["lib/transactions/stage-progression.ts", "lib/kernel/transactions.ts"]
const BY_PARENT: Record<string, string> = {
  "@/app/actions/transaction-compliance": `export async function canProceedToClosingPrep(){ ${C}.closeGate++; return { allowed: true, blockers: [] } }; export async function seedTransactionComplianceChecks(){ return { success: true } }`,
  "./closing-compliance": "export async function closingReviewGate(){ return { blockers: [] } }",
  "@/lib/offers/closing-cost-accuracy": "export async function recordClosingCostAccuracy(){ return { recorded: false } }; export async function closingSettlementGate(){ return { blockers: [], reconciliation: null, cdaMode: 'no_cda' } }",
  "@/lib/net-sheet/net-sheet-guard-runner": "export async function runNetSheetSurpriseGuard(){ return { ran: false } }",
  "@/lib/analytics/ai-prediction-outcomes": "export async function gradeTransactionPredictionOutcomes(){ return 0 }; export async function markLeadConversionOutcomes(){ return 0 }",
  "@/lib/audiences/audience-sync": "export async function onContactBecameLifetimeForAudience(){ return { ok: true } }",
  "@/lib/content/newsletter-enrollment": "export async function enrollContactInNewsletter(){ return { ok: true } }",
  "@/lib/managers/accuracy-gate": "export function __clearAccuracyGateCache(){}",
  "@/lib/kernel/ai-isa": "export async function recordPropertySoldForClosedAddress(){ return { errors: [] } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/navigation": "export function redirect(u){ throw new Error('REDIRECT:' + u) }; export function notFound(){ throw new Error('NOT_FOUND') }; export function useRouter(){ return {} }; export function usePathname(){ return '' }; export function useSearchParams(){ return new URLSearchParams() }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
/** A "use client" module is a boundary a server module only REFERENCES: replaced by inert components of the same export names. */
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
    if (BY_PARENT[spec] !== undefined && CLOSE_PARENTS.some((p) => parent === realUrl(p))) return { url: dataUrl(BY_PARENT[spec]), shortCircuit: true }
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
/** Loads a product module from ROOT. A module that fails to load is a FAILED check (never a silent skip), with the reason. */
const load = async (p: string): Promise<any> => {
  try { const m: any = await import(pathToFileURL(join(ROOT, p)).href); return m?.default && typeof m.default === "object" && !Array.isArray(m.default) && m.default.default ? { ...m.default, ...m } : m }
  catch (e) { const err = String((e as Error)?.message ?? e).slice(0, 400); check(`module loads: ${p}`, false, err); return { __err: err } }
}

// ── ids (fixed, uuid-shaped) ────────────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6), U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_AGA3 = id("a", 9)
const U_COA = id("a", 10), U_TCA = id("a", 12), U_BRKA2 = id("a", 4), U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA3 = id("c", 5), AGA_BRK1 = id("c", 6), AGB1 = id("c", 7), AGA_BRK2 = id("c", 8)
const DA1 = id("d", 1), DA2 = id("d", 2), DA_BRKOWN = id("d", 5), DB1 = id("d", 7), D_MISS = id("d", 9)
const C_A1 = id("e", 1), C_UN = id("e", 2), C_NOTEAM = id("e", 3), C_B1 = id("e", 4)
const CDA_A1 = id("4", 11), CDA_B1 = id("4", 14)
const TC1 = id("9", 31)
const CL = (d: string) => `${d.slice(0, 9)}2222-4000-8000-${d.slice(-12)}`   // the non-blocking HOA row
const BL = (d: string) => `${d.slice(0, 9)}6666-4000-8000-${d.slice(-12)}`   // the BLOCKING property-disclosure row
const V0 = "2026-01-01T00:00:00.000Z"

const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row => ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, team_role: null, email: `${uid.slice(0, 4)}@example.test` })
const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })

/** The deal-desk world (lane 159A0's fixture, trimmed): 2 tenants × 2 offices × 2 teams, the seats this lane's doors judge. */
function deskWorld(): MemClient {
  const deal = (did: string, b: string, agent_id: string | null, buyer: string | null = null, seller: string | null = null): Row =>
    ({ id: did, brokerage_id: b, agent_id, buyer_agent_id: buyer, seller_agent_id: seller, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", deleted_at: null, property_address: `Deal ${did.slice(-2)}`, created_at: "2026-01-01T00:00:00.000Z" })
  const deals = [DA1, DA2, DA_BRKOWN, DB1]
  const cda = (cid: string, did: string, b: string, agent: string): Row => ({ id: cid, transaction_id: did, brokerage_id: b, agent_id: agent, status: "submitted", agent_signed_off_at: "2026-01-03T00:00:00.000Z",
    revision_number: 1, signature_check_passed: null, manual_override_by: null, gross_commission: 12000, agent_net: 8400, brokerage_net: 3600, field_values: {}, compliance_approved_at: null, compliance_approved_by: null, updated_at: "2026-01-03T00:00:00.000Z" })
  return memSupabase({
    brokerages: [{ id: BA, name: "Tenant A", plan_tier: "multi_location", offers_cda: true }, { id: BB, name: "Tenant B", plan_tier: "multi_location", offers_cda: true }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active" }, { id: LA2, brokerage_id: BA, status: "active" }, { id: LB1, brokerage_id: BB, status: "active" }],
    teams: [{ id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null }, { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null }],
    users: [usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_LEADA1, BA, "team_lead"), usr(U_LEADA2, BA, "team_lead"), usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2),
      usr(U_AGA3, BA, "agent", LA1), usr(U_COA, BA, "compliance_officer"), usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1)],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 3), brokerage_id: BA, user_id: U_COA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2), ag(AGA3, U_AGA3, BA, null, LA1), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1)],
    team_members: [], user_role_assignments: [], transaction_assignments: [], impersonation_sessions: [], agent_action_ledger: [], action_ledger: [], transaction_coordinators: [],
    transactions: [{ ...deal(DA1, BA, AGA1), contact_id: C_A1 }, deal(DA2, BA, AGA2), deal(DA_BRKOWN, BA, AGA2, null, AGA_BRK1), deal(DB1, BB, AGB1)],
    transaction_compliance_log: deals.flatMap((d) => [
      { id: CL(d), brokerage_id: d === DB1 ? BB : BA, transaction_id: d, check_type: "hoa_documents", check_label: "HOA Documents Delivered", status: "pending", is_blocking: false, created_at: V0 },
      { id: BL(d), brokerage_id: d === DB1 ? BB : BA, transaction_id: d, check_type: "property_disclosure", check_label: "Property Disclosure Signed", status: "pending", is_blocking: true, created_at: V0 },
    ]),
    transaction_timeline: [],
    contacts: [
      { id: C_A1, contact_id: id("e", 11), brokerage_id: BA, agent_id: AGA1, team_id: TA1, location_id: LA1, first_name: "Avery", last_name: "One", email: "a1@example.test", deleted_at: null },
      { id: C_UN, contact_id: id("e", 12), brokerage_id: BA, agent_id: null, team_id: TA1, location_id: LA1, first_name: "Una", last_name: "Assigned", email: "un@example.test", deleted_at: null },
      { id: C_NOTEAM, contact_id: id("e", 13), brokerage_id: BA, agent_id: AGA3, team_id: TA1, location_id: LA1, first_name: "Noah", last_name: "Teamless", email: "nt@example.test", deleted_at: null },
      { id: C_B1, contact_id: id("e", 14), brokerage_id: BB, agent_id: AGB1, team_id: TB1, location_id: LB1, first_name: "Casey", last_name: "Bee", email: "b1@example.test", deleted_at: null },
    ],
    closing_disclosure_agreement: [cda(CDA_A1, DA1, BA, AGA1), cda(CDA_B1, DB1, BB, AGB1)],
    closing_disclosure_agreement_revisions: [], tenant_policy_versions: [], agent_commission_profiles: [], agent_fee_charges: [], notifications: [], activities: [],
  }, { uuidIds: true })
}

type Drive = { r: any; writes: Array<{ table: string; op: string; matched: number }>; calls: Record<string, number> }
/** A fresh world, the seat signed in, the call made quietly; what it wrote and called is returned beside its result. */
async function drive(seat: string | null, f: () => Promise<any>, opts: { world?: () => MemClient; prep?: (t: Record<string, Row[]>) => void; refuse?: (table: string, method: string, args: unknown[]) => boolean; keep?: boolean } = {}): Promise<Drive> {
  if (!opts.keep) G.__ZA2.mem = (opts.world ?? deskWorld)()
  G.__ZA2.seat = seat; G.__ZA2.refuse = opts.refuse ?? null
  for (const k of Object.keys(G.__ZA2.calls)) G.__ZA2.calls[k] = 0
  if (opts.prep) opts.prep((G.__ZA2.mem as MemClient).tables)
  const before = ((G.__ZA2.mem as MemClient).writes ?? []).length
  const e = console.error, w = console.warn, l = console.log, i = console.info
  if (!DEBUG) { console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {} }
  let r: any
  try { r = await f() } catch (x) { r = { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i; G.__ZA2.refuse = null }
  const writes = ((G.__ZA2.mem as MemClient).writes ?? []).slice(before).map((x: any) => ({ table: x.table, op: x.op, matched: x.matched }))
  return { r, writes, calls: { ...G.__ZA2.calls } }
}
const T = (t: string): Row[] => ((G.__ZA2.mem as MemClient).tables[t] ?? []) as Row[]
const wrote = (d: Drive, table: string) => d.writes.filter((w) => w.table === table && w.matched > 0).length
const errOf = (r: any): string => String(r?.error ?? r?.message ?? r?.__threw ?? "")
const ENGLISH = (s: string) => s.length > 0 && !/\b[a-z]+_[a-z_]+\b/.test(s) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)
const quietSends = (d: Drive) => d.calls.model === 0 && d.calls.provider === 0 && d.calls.sends === 0
/** THE BY-PLANE READER: governance decisions on the action ledger tallied by plane and verb (P19 / RA02). */
function byPlane(rows: Row[]): Record<string, Record<string, number>> {
  const t: Record<string, Record<string, number>> = {}
  for (const r of rows) {
    const g = (r.detail as Row | null)?.governance as Row | undefined
    if (!g || typeof g.plane !== "string") continue
    const verb = String(g.decision ?? "null")
    t[g.plane] = t[g.plane] ?? {}
    t[g.plane][verb] = (t[g.plane][verb] ?? 0) + 1
  }
  return t
}

async function main() {
  console.log(`wave159-za2-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  const TCO = await load("app/actions/transaction-compliance.ts")
  const CDA = await load("app/actions/cda-portal.ts")
  const CACC = await load("lib/auth/contact-access.ts")
  const TXA = await load("app/actions/transactions.ts")
  const FIN = await load("app/actions/financial-kernel.ts")
  const CAP = await load("lib/contact-pipeline/contact-capture.ts")
  const CC = await load("lib/kernel/compliance/consent-component.ts")
  const RCC = await load("lib/kernel/compliance/require-contact-consent.ts")
  const L = await load("lib/kernel/action-ledger.ts")
  check("[load] every door this guard drives loads from ROOT",
    typeof TCO.updateComplianceCheck === "function" && typeof CDA.approveCdaAction === "function" && typeof CACC.assertCanActOnContact === "function" && typeof TXA.closeTransaction === "function"
    && typeof FIN.getCommissionExceptionAction === "function" && typeof CAP.captureConsentedContact === "function" && typeof CAP.consentGrantsFromComponent === "function"
    && typeof CC.consentSubmissionFor === "function" && typeof RCC.answerConsentQuestion === "function" && typeof L.withActionLedger === "function")

  // ═══ P3 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P3 · closing-compliance self-pass — the deal's own agent never clears its BLOCKING compliance row")
  {
    const upd = (checkId: string, transactionId: string, status: string, extra: Record<string, unknown> = {}) => () => TCO.updateComplianceCheck({ checkId, transactionId, brokerageId: BA, status, ...extra })
    const row = (cid: string) => T("transaction_compliance_log").find((r) => r.id === cid)
    const refusals = () => T("agent_action_ledger").filter((r) => r.action === "compliance.decision.do_nothing")
    const SELF = /you are an agent on this deal/

    const self = await drive(U_AGA1, upd(BL(DA1), DA1, "pass"))
    const selfRow = row(BL(DA1)), rec = refusals(), g = (rec[0]?.detail as Row | undefined)?.governance as Row | undefined
    check("P3 NEGATIVE the deal's own agent asking to PASS their deal's blocking compliance check is refused in English — the check is untouched (still pending, 0 compliance writes, nothing sent)",
      self.r?.success !== true && SELF.test(errOf(self.r)) && ENGLISH(errOf(self.r).replace(/^Nothing was changed: /, "")) && wrote(self, "transaction_compliance_log") === 0 && selfRow?.status === "pending" && quietSends(self),
      { r: self.r, status: selfRow?.status, writes: self.writes })
    check("P3 NEGATIVE EVIDENCE (law 5) the refused attempt leaves ONE ledger row (compliance.decision.do_nothing, skipped) naming who tried, which check, from → to, and the rule — recorded on plane closing as DENY",
      rec.length === 1 && rec[0].status === "skipped" && rec[0].actor_user_id === U_AGA1 && (rec[0].detail as Row)?.check_label === "Property Disclosure Signed" && (rec[0].detail as Row)?.from === "pending" && (rec[0].detail as Row)?.to === "pass"
      && g?.plane === "closing" && g?.decision === "DENY", rec.map((r) => ({ a: r.action, s: r.status, actor: r.actor_user_id, d: r.detail })))
    check("P3 NEGATIVE the by-plane reader counts that refusal under closing (DENY 1) and nowhere else", JSON.stringify(byPlane(rec)) === JSON.stringify({ closing: { DENY: 1 } }), byPlane(rec))

    const waive = await drive(U_AGA1, upd(BL(DA1), DA1, "waived", { resolutionNotes: "Seller signed it at the table, I saw it myself." }))
    check("P3 NEGATIVE the deal's agent cannot WAIVE it either (0 compliance writes; the refusal names the self-clear rule)",
      waive.r?.success !== true && SELF.test(errOf(waive.r)) && wrote(waive, "transaction_compliance_log") === 0, { r: waive.r })

    const brkPass = await drive(U_BRKA1, upd(BL(DA_BRKOWN), DA_BRKOWN, "pass"))
    const brkWaive = await drive(U_BRKA1, upd(BL(DA_BRKOWN), DA_BRKOWN, "waived", { resolutionNotes: "Waived — the disclosure is on file with the listing office." }))
    check("P3 NEGATIVE a BROKER who is also an agent on the deal (its seller's agent) can neither pass nor waive its blocking check — even holding the override authority (0 compliance writes, each refusal on the ledger)",
      brkPass.r?.success !== true && SELF.test(errOf(brkPass.r)) && wrote(brkPass, "transaction_compliance_log") === 0
      && brkWaive.r?.success !== true && SELF.test(errOf(brkWaive.r)) && wrote(brkWaive, "transaction_compliance_log") === 0 && refusals().length === 1,
      { pass: brkPass.r, waive: brkWaive.r })

    const co = await drive(U_COA, upd(BL(DA1), DA1, "pass", { expectedVersion: V0, resolutionNotes: "Signed disclosure verified against the executed contract." }))
    check("P3 POSITIVE the compliance officer passes the same blocking check (one compliance write, status pass, no refusal row)",
      co.r?.success === true && wrote(co, "transaction_compliance_log") === 1 && row(BL(DA1))?.status === "pass" && refusals().length === 0, { r: co.r, writes: co.writes })
    const brkOther = await drive(U_BRKA1, upd(BL(DA1), DA1, "pass"))
    check("P3 POSITIVE a broker who is NOT on the deal (the office's broker) passes it — the rule is about being on the deal, not the role",
      brkOther.r?.success === true && wrote(brkOther, "transaction_compliance_log") === 1 && row(BL(DA1))?.status === "pass", { r: brkOther.r })
    const failIt = await drive(U_AGA1, upd(BL(DA1), DA1, "fail", { failureReason: "The seller has not signed page 3." }))
    const nonBlocking = await drive(U_AGA1, upd(CL(DA1), DA1, "pass"))
    check("P3 POSITIVE CONTROL the deal's agent may still mark the blocking check FAILED (that only holds the closing) and pass a NON-blocking check of their deal",
      failIt.r?.success === true && wrote(failIt, "transaction_compliance_log") === 1 && nonBlocking.r?.success === true && wrote(nonBlocking, "transaction_compliance_log") === 1,
      { fail: failIt.r, nonBlocking: nonBlocking.r })
  }

  // ═══ RA02 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("RA02 · the closing plane's real door — approveCdaAction driven: approved, and refused (SIMULATED)")
  {
    const approve = (cdaId: string) => () => CDA.approveCdaAction({ cdaId })
    const cdaRow = (cid: string) => T("closing_disclosure_agreement").find((r) => r.id === cid)
    const approveRows = () => T("agent_action_ledger").filter((r) => r.action === "closing.cda.approve")
    const ok = await drive(U_COA, approve(CDA_A1))
    const okRow = cdaRow(CDA_A1), okLed = approveRows(), okG = (okLed[0]?.detail as Row | undefined)?.governance as Row | undefined
    check("RA02 POSITIVE the compliance officer approves a submitted, agent-signed CDA: ONE CDA write (approved, by the officer), the agent told (one in-app notification), nothing sent outside",
      ok.r?.success === true && wrote(ok, "closing_disclosure_agreement") === 1 && okRow?.status === "approved" && okRow?.compliance_approved_by === U_COA
      && T("notifications").filter((n) => n.type === "cda_approved" && n.user_id === U_AGA1).length === 1 && quietSends(ok), { r: ok.r, row: okRow, writes: ok.writes })
    check("RA02 POSITIVE RECEIPT (law 5) ONE executed closing.cda.approve row naming the officer, the terms approved (revision, money in cents) and its governance on plane closing reading ALLOW",
      okLed.length === 1 && okLed[0].status === "executed" && okLed[0].actor_user_id === U_COA && (okLed[0].detail as Row)?.approved_terms?.revision_number === 1
      && okG?.plane === "closing" && okG?.decision === "ALLOW" && JSON.stringify(byPlane(okLed)) === JSON.stringify({ closing: { ALLOW: 1 } }), okLed.map((r) => ({ s: r.status, actor: r.actor_user_id, d: r.detail })))

    const agent = await drive(U_AGA1, approve(CDA_A1))
    const agentLed = approveRows()
    check("RA02 NEGATIVE the deal's own agent (on the deal desk) cannot approve their CDA — refused at the approval roster, the CDA untouched (still submitted, no approver), nothing sent",
      agent.r?.success !== true && wrote(agent, "closing_disclosure_agreement") === 0 && cdaRow(CDA_A1)?.status === "submitted" && !cdaRow(CDA_A1)?.compliance_approved_by && quietSends(agent), { r: agent.r, writes: agent.writes })
    check("RA02 NEGATIVE …and its ledger row is NOT a release: settled failed (never executed), so a reader of executed approvals counts none",
      agentLed.length === 1 && agentLed[0].status !== "executed" && agentLed.filter((r) => r.status === "executed").length === 0, agentLed.map((r) => ({ s: r.status, o: r.outcome })))
    const unsigned = await drive(U_COA, approve(CDA_A1), { prep: (t) => { const c = t.closing_disclosure_agreement.find((x) => x.id === CDA_A1); if (c) c.agent_signed_off_at = null } })
    check("RA02 NEGATIVE a CDA the agent has not e-signed is refused even for the compliance officer (0 CDA writes)",
      unsigned.r?.success !== true && wrote(unsigned, "closing_disclosure_agreement") === 0 && cdaRow(CDA_A1)?.status === "submitted", { r: unsigned.r })
    const foreign = await drive(U_OWNB, approve(CDA_A1))
    check("RA02 NEGATIVE another tenant's owner reaches nothing — refused at the deal desk before any ledger row or CDA write",
      foreign.r?.success !== true && wrote(foreign, "closing_disclosure_agreement") === 0 && wrote(foreign, "agent_action_ledger") === 0 && approveRows().length === 0, { r: foreign.r, writes: foreign.writes })
    console.log(`  · observed (FINDING, not judged here): approveCdaAction's refusals reach people as codes — the agent saw "${errOf(agent.r)}", the unsigned CDA "${errOf(unsigned.r)}", tenant B "${errOf(foreign.r).slice(0, 40)}…" (both review screens toast res.error)`)
  }

  // ═══ P4 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P4 · the consent reader — a later Box-A-only submission does not shadow an earlier Box B; a phone alone stamps no TCPA flag")
  {
    const BRAND = "Harbor Realty"
    const AG = id("c", 21), U_AG = id("a", 21), PHONE = "+13055550123"
    const consentWorld = () => memSupabase({
      brokerages: [{ id: BA, name: BRAND }], agents: [{ id: AG, brokerage_id: BA, user_id: U_AG, is_active: true, status: "active", created_at: V0 }],
      users: [{ id: U_AG, brokerage_id: BA, user_type: "agent", platform_role: null, first_name: "Riley", last_name: "Agent" }], contacts: [], leads: [], contact_consent_events: [], lead_enrichment_queue: [],
      manager_signals: [], agent_action_ledger: [], lifecycle_events: [], manager_completions: [], person_identities: [], person_identity_evidence: [], lead_score_history: [], assignment_rules: [],
      transactions: [], activities: [], notifications: [], protected_research_attributes: [], privacy_acceptances: [],
    }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], contact_consent_events: [["brokerage_id", "idempotency_key"]] } })
    const value = (m: { a?: boolean; b?: boolean; email?: boolean }) => ({ serviceDelivery: true, serviceUpdates: m.a === true, marketing: { email: m.email === true, sms: m.b === true, voice: m.b === true, direct_mail: false } })
    const capture = (m: { a?: boolean; b?: boolean; email?: boolean }, at: string, email: string | null = "pat.visitor@example.test") => () => {
      const sub = CC.consentSubmissionFor(value(m), { door: "agent_profile", brandName: BRAND })
      const c15 = CAP.consentGrantsFromComponent(sub, { door: "agent_profile", brandName: BRAND, provided: { email: !!email, phone: true } })
      return CAP.captureConsentedContact({ brokerageId: BA, ownerAgentId: AG, creatorUserId: U_AG, source: "agent_public_profile", first_name: "Pat", last_name: "Visitor", email, phone: PHONE,
        consents: c15.grants, intake: { capturedAt: at, channel: "agent_profile", sourceUrl: null, evidence: { ...c15.evidence }, formOwner: { table: "agents", id: AG } } }, { client: G.__ZA2.base() })
    }
    const ask = async (cid: string, channel: string, purpose: string) => RCC.answerConsentQuestion(await RCC.consentScopeFor(G.__ZA2.base(), { brokerageId: BA, contactId: cid }), { channel, purpose })
    const decide = (cid: string, channel: string) => RCC.readPromotionalContactDecision(G.__ZA2.base(), { brokerageId: BA, contactId: cid, channel, promotional: true, phone: PHONE })

    // ① Box B first, ② Box A alone later — the same person, merged onto the same contact.
    const first = await drive(null, capture({ b: true }, "2026-12-01T10:00:00.000Z"), { world: consentWorld })
    const cid: string = first.r?.contactId ?? ""
    const second = await drive(null, capture({ a: true }, "2026-12-05T10:00:00.000Z"), { keep: true })
    const boxes = T("contact_consent_events").filter((e) => e.contact_id === cid).map((e) => `${(e.evidence as Row)?.consent_box ?? "-"}:${e.consented}`)
    check("P4 SETUP two real captures (the profile door's grants → captureConsentedContact): Box B (texts + calls) on 1 Dec, Box A alone on 5 Dec, merged onto ONE contact; Box A's rows are the NEWER ones",
      first.r?.ok === true && second.r?.ok === true && second.r?.contactId === cid && T("contacts").length === 1 && boxes.includes("marketing_sms:true") && boxes.includes("service_updates:true"), { first: first.r?.ok, second: second.r, boxes })
    const sms = await drive(null, () => ask(cid, "sms", "market_updates"), { keep: true })
    const voice = await drive(null, () => ask(cid, "voice", "market_updates"), { keep: true })
    const boxBIds = T("contact_consent_events").filter((e) => /^marketing_(sms|voice)$/.test(String((e.evidence as Row)?.consent_box))).map((e) => e.id)
    check("P4 NEGATIVE the later Box-A-only submission does NOT shadow the earlier Box B: a market-update text and call are still answered YES, citing the Box B rows (an unticked box is not a withdrawal)",
      sms.r?.allowed === true && sms.r?.basis === "consent_record" && boxBIds.includes(sms.r?.consentEventId) && voice.r?.allowed === true && boxBIds.includes(voice.r?.consentEventId), { sms: sms.r, voice: voice.r })
    const dSms = await drive(null, () => decide(cid, "sms"), { keep: true })
    check("P4 NEGATIVE …and the ONE promotional decision every automated text asks allows the marketing text on this record",
      dSms.r?.allowed === true, dSms.r)
    const svc = await drive(null, () => ask(cid, "sms", "requested_information"), { keep: true })
    check("P4 POSITIVE CONTROL a text about the request is still answered yes on the same record", svc.r?.allowed === true, svc.r)
    // ③ an explicit "no" to marketing texts — the STOP opt-out (a withdrawal row) — still withdraws, whatever an older box granted.
    const stop = await drive(null, () => RCC.persistContactConsent({ brokerageId: BA, contactId: cid, channel: "phone", consentText: "Opted out by reply STOP", consentSource: "sms_stop", consented: false, client: G.__ZA2.base() }), { keep: true })
    const afterStop = await drive(null, () => ask(cid, "sms", "market_updates"), { keep: true })
    check("P4 POSITIVE CONTROL an explicit withdrawal (reply STOP) still ends the search: the market-update text is now refused — withdrawn, citing the opt-out row",
      !!stop.r?.consentEventId && afterStop.r?.allowed === false && afterStop.r?.basis === "withdrawn" && afterStop.r?.consentEventId === stop.r?.consentEventId, { stop: stop.r, after: afterStop.r })
    // The two rules kept beside the new one (PURE): a door's ONE consent — newest decides (147A); the same box answered again — newest decides.
    const row = (rid: string, at: string, purposes: string[], box: string | null): Row => ({ id: rid, consent_type: "tcpa", consented: true, channels: ["sms"], purposes, created_at: at, evidence: box ? { consent_box: box } : {} })
    const doorNarrow = RCC.answerConsentQuestion({ rows: [row("n", "2026-12-05", ["home_valuation"], null), row("o", "2026-12-01", ["real_estate_services"], null)], optedOut: [], scopeReadable: true }, { channel: "sms", purpose: "market_updates" })
    const sameBox = RCC.answerConsentQuestion({ rows: [row("n", "2026-12-05", ["home_valuation"], "marketing_sms"), row("o", "2026-12-01", ["real_estate_services"], "marketing_sms")], optedOut: [], scopeReadable: true }, { channel: "sms", purpose: "market_updates" })
    const otherBox = RCC.answerConsentQuestion({ rows: [row("n", "2026-12-05", ["requested_information"], "service_updates"), row("o", "2026-12-01", ["real_estate_services"], "marketing_sms")], optedOut: [], scopeReadable: true }, { channel: "sms", purpose: "market_updates" })
    check("P4 POSITIVE CONTROL (pure) a door's one consent still narrows (newest decides — 147A), and a box answered AGAIN still decides over its older answer",
      doorNarrow.basis === "purpose_not_covered" && doorNarrow.consentEventId === "n" && sameBox.basis === "purpose_not_covered" && sameBox.consentEventId === "n",
      { doorNarrow, sameBox })
    check("P4 NEGATIVE (pure) only a DIFFERENT box is read past: a newer Box A row does not answer the marketing question an older Box B row answered",
      otherBox.allowed === true && otherBox.consentEventId === "o", otherBox)

    // ④ the legacy flag: a phone with no box ticked stamps nothing.
    const phoneOnly = await drive(null, capture({}, "2026-12-01T10:00:00.000Z", null), { world: consentWorld })
    const phC = T("contacts").find((c) => c.id === phoneOnly.r?.contactId)
    const noticeRow = T("contact_consent_events").find((e) => e.contact_id === phoneOnly.r?.contactId && (e.evidence as Row)?.consent_box === "service_delivery")
    check("P4 NEGATIVE a phone-only submission (no box ticked) leaves the legacy contacts.tcpa_consent FALSE — the reply notice is still recorded as what it is",
      phoneOnly.r?.ok === true && !!phC && phC.tcpa_consent !== true && !!noticeRow, { ok: phoneOnly.r?.ok, flag: phC?.tcpa_consent, notice: !!noticeRow })
    const aOnly = await drive(null, capture({ a: true }, "2026-12-01T10:00:00.000Z", null), { world: consentWorld })
    const aFlag = T("contacts").find((c) => c.id === aOnly.r?.contactId)?.tcpa_consent
    const bOnly = await drive(null, capture({ b: true }, "2026-12-01T10:00:00.000Z", null), { world: consentWorld })
    const bFlag = T("contacts").find((c) => c.id === bOnly.r?.contactId)?.tcpa_consent
    const qr = await drive(null, () => CAP.captureConsentedContact({ brokerageId: BA, ownerAgentId: AG, source: "qr_scan", first_name: "Quinn", last_name: "Scan", email: null, phone: PHONE,
      consents: [{ family: "phone", given: true, text: "By submitting this form, I consent to receive calls and texts from this agent about real estate services. Reply STOP to opt out.", textVersion: "qr_landing:v1", purposes: ["requested_information"] }],
      intake: { capturedAt: "2026-12-01T10:00:00.000Z", channel: "qr", sourceUrl: "/qr/x", evidence: {}, formOwner: { table: "agents", id: AG } } }, { client: G.__ZA2.base() }), { world: consentWorld })
    const qrFlag = T("contacts").find((c) => c.id === qr.r?.contactId)?.tcpa_consent
    check("P4 POSITIVE CONTROL a ticked phone box still stamps the flag: Box A, Box B, and a door's own (slot-less) consent box each leave contacts.tcpa_consent TRUE",
      aFlag === true && bFlag === true && qrFlag === true, { aFlag, bFlag, qrFlag, qr: qr.r?.ok ?? qr.r })
  }

  // ═══ P6 / Z20 / RA12 ════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P6 / Z20 / RA12 · a close with no commission is in finance's payout review on the SAME request — no reaper tick, no amount")
  {
    const L1 = id("2", 11), L2 = id("2", 12)
    const U_FIN = id("a", 31), U_BRK2 = id("a", 32), U_AG2 = id("a", 33), U_COMP = id("a", 34), U_TC = id("a", 35)
    const A_AG2 = id("c", 33), A_BRK2 = id("c", 32)
    const LABEL = "CLOSED — PAYOUT REVIEW"
    const FIGURES = ["9,500", "9500", "11,400", "11400"] // what a presumed 2.5 % / 3 % of $380,000 would have been
    const closeWorld = () => memSupabase({
      brokerages: [{ id: BA, name: "Harbor Realty", offers_cda: false, non_cda_payout_default: "direct_deposit", commission_payout_timing: null, plan_tier: "brokerage", subscription_status: "active" }],
      locations: [{ id: L1, brokerage_id: BA, status: "active" }, { id: L2, brokerage_id: BA, status: "active" }],
      users: [usr(U_FIN, BA, "broker_owner"), usr(U_BRK2, BA, "broker", L2), usr(U_AG2, BA, "agent", L1), usr(U_COMP, BA, "compliance_officer"), usr(U_TC, BA, "tc")],
      organization_members: [{ id: id("9", 41), brokerage_id: BA, user_id: U_FIN, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null }],
      agents: [ag(A_AG2, U_AG2, BA, null, L1), ag(A_BRK2, U_BRK2, BA, null, L2)],
      transaction_coordinators: [{ id: TC1, brokerage_id: BA, user_id: U_TC, is_active: true, display_name: "Tess Coordinator" }],
      commission_structures: [{ id: id("9", 42), brokerage_id: BA, is_default: true, is_active: true, base_percentage: 2.5 }],
      agent_commission_profiles: [],
      transactions: [{ id: D_MISS, brokerage_id: BA, agent_id: A_AG2, stage: "CLOSING_PREP", status: "clear_to_close", contract_date: "2026-01-02", compliance_passed_at: "2026-01-05T00:00:00.000Z",
        contact_id: null, offer_id: null, financing_type: "cash", coordinator_id: TC1, property_address: "12 Harbor Way", purchase_price: 380_000, commission_percentage: null, created_at: V0 }],
      agent_commissions: [], closing_disclosure_agreement: [], transaction_documents: [], teams: [], agent_action_ledger: [], notifications: [], manager_signals: [], transaction_tasks: [],
      commission_distributions: [], commission_calculations: [], team_members: [], user_role_assignments: [], transaction_assignments: [], impersonation_sessions: [],
    }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
    const close = () => TXA.closeTransaction({ transactionId: D_MISS, brokerageId: BA, agentId: U_AG2, reason: "funded" })
    const queue = () => FIN.getCommissionExceptionAction()
    const listed = (q: any) => ((q?.exceptions ?? []) as Row[]).find((x) => x.transactionId === D_MISS)
    const raises = () => T("agent_action_ledger").filter((r) => r.action === "finance.commission_exception.raise" && r.subject_id === D_MISS)
    const tasks = () => T("transaction_tasks").filter((r) => r.transaction_id === D_MISS && r.category === "commission_exception")

    // ── the ordinary close
    const c1 = await drive(U_AG2, close, { world: closeWorld })
    const com = c1.r?.data?.commission
    check("P6 SETUP the deal's agent closes D_MISS through the session close door (the closing gate was asked; the deal is closed)",
      c1.r?.success === true && c1.calls.closeGate >= 1 && T("transactions").find((t) => t.id === D_MISS)?.status === "closed", { r: c1.r, gate: c1.calls.closeGate })
    check("P6 POSITIVE the close result SAYS it in words: CLOSED — PAYOUT REVIEW, frozen, listed in finance's payout review NOW, no commission amount filled in",
      com?.label === LABEL && com?.frozen === true && com?.listedForFinanceReview === true && /listed in finance's payout review now/.test(String(com?.message)) && /No commission amount was filled in/.test(String(com?.message)) && ENGLISH(String(com?.message ?? "")),
      com)
    const q1 = await drive(U_FIN, queue, { keep: true })
    check("P6 POSITIVE the brokerage's finance admin's payout review lists D_MISS on the SAME request (no reaper tick) with its task and its deadline",
      q1.r?.success === true && !!listed(q1.r) && typeof listed(q1.r)?.taskId === "string" && typeof listed(q1.r)?.deadline === "string" && listed(q1.r)?.label === LABEL, q1.r)
    const qAgent = await drive(U_AG2, queue, { keep: true })
    const qOffice2 = await drive(U_BRK2, queue, { keep: true })
    check("RA12 books reach per role: the deal's agent is refused the queue (finance only); the OTHER office's broker is not shown this office's deal; the tenant owner is",
      qAgent.r?.success !== true && /finance admin/.test(errOf(qAgent.r)) && qOffice2.r?.success === true && !listed(qOffice2.r) && !!listed(q1.r), { agent: qAgent.r, office2: qOffice2.r })
    const blob = JSON.stringify([com, q1.r, raises().map((r) => r.detail), tasks()])
    check("Z20 NO AMOUNT: no payable was written for D_MISS, and no presumed figure or dollar amount appears in the close result, the queue, the raise or the task",
      T("agent_commissions").filter((r) => r.transaction_id === D_MISS).length === 0 && FIGURES.every((f) => !mentionsFigure(blob, f)) && !mentionsFigure(blob, /\$\s?\d/), FIGURES.filter((f) => mentionsFigure(blob, f)))
    check("Z20 POSITIVE CONTROL the figure finder sees a figure in prose and beside an id, and ignores digits inside ids",
      figureFinderControl() && mentionsFigure("The commission is $9,500.", /\$\s?\d/) && mentionsFigure(`{"id":"${D_MISS}","amount":9500}`, "9500"))

    // ── a person closed the task without resolving the exception
    const q2 = await drive(U_FIN, queue, { keep: true, prep: (t) => { for (const k of t.transaction_tasks.filter((r) => r.transaction_id === D_MISS)) k.status = "completed" } })
    check("P6 NEGATIVE a person marks the payout-review task done WITHOUT resolving the exception: the deal is STILL listed on the same request (the exception's own record, no task), before any reaper sweep",
      q2.r?.success === true && !!listed(q2.r) && listed(q2.r)?.taskId === null && listed(q2.r)?.deadline === (raises()[0]?.detail as Row)?.deadline, q2.r)

    // ── the task write itself is refused at the close
    const c3 = await drive(U_AG2, close, { world: closeWorld, refuse: (table, method) => table === "transaction_tasks" && method === "insert" })
    const com3 = c3.r?.data?.commission
    const r3 = raises()
    check("P6 NEGATIVE the close's task write is REFUSED: the exception is still raised (outcome: raised, task missing) and the close still says it is listed in finance's payout review",
      c3.r?.success === true && tasks().length === 0 && r3.length === 1 && r3[0].status === "executed" && r3[0].outcome === "exception_raised_task_missing" && com3?.listedForFinanceReview === true && /listed in finance's payout review now/.test(String(com3?.message)),
      { com3, raises: r3.map((r) => ({ s: r.status, o: r.outcome })) })
    const q3 = await drive(U_FIN, queue, { keep: true })
    check("P6 NEGATIVE …and finance's payout review lists it on the SAME request with no task and the exception's deadline (the reaper never ran)",
      q3.r?.success === true && !!listed(q3.r) && listed(q3.r)?.taskId === null && typeof listed(q3.r)?.deadline === "string", q3.r)
    const q3x = await drive(U_FIN, queue, { keep: true, refuse: (table, method, args) => table === "agent_action_ledger" && method === "in" && args[0] === "action" })
    check("P6 FAIL CLOSED the exception record cannot be read → the whole queue refuses in words (a list missing deals is never shown as the list)",
      q3x.r?.success !== true && /could not be read/.test(errOf(q3x.r)), q3x.r)
  }

  // ═══ P19 ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P19 · plane vocabulary — a carried-decision refusal is recorded on action_sink; a by-plane reader counts each plane")
  {
    const B = "b9b9b9b9-0000-4000-8000-000000000159", B2 = "b8b8b8b8-0000-4000-8000-000000000159", CT = "c9c9c9c9-0000-4000-8000-000000000159"
    const w = memSupabase({ agent_action_ledger: [], users: [], brokerage_settings: [] }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }) as MemClient
    const ctx = (over: Record<string, unknown>) => ({ brokerageId: B, action: "ai.tool.za2_probe_send", channel: "ai_tool", actor: { type: "manager", managerKey: "ai_isa" }, subject: { type: "contact", id: CT }, riskClass: "COMMUNICATION", systemSource: "za2_guard", ...over })
    let runs = 0
    const quiet = async <X,>(f: () => Promise<X>): Promise<X> => { const e = console.error, wn = console.warn, l = console.log; if (!DEBUG) { console.error = () => {}; console.warn = () => {}; console.log = () => {} } try { return await f() } finally { console.error = e; console.warn = wn; console.log = l } }
    const held = await quiet(() => L.ledgerToolCall(ctx({ cycle: "za2-hold-1", trustClass: "public_web_text" }), async () => { runs++; return { success: true } }, { client: w }))
    const foreign = await quiet(() => L.withActionLedger(ctx({ cycle: "za2-foreign-1", action: "finance.residual.release", riskClass: "FINANCIAL", actor: { type: "manager", managerKey: "finance_manager" }, subject: { type: "residual", id: CT }, sink: { decision: { id: "d-za2", brokerageId: B2, decider: "finance_manager" } } }),
      async () => { runs++; return { ok: true } }, { settle: () => ({ status: "executed", outcome: "done" }), replay: (c: Row) => ({ ok: false, refused: c.kind }) }, { client: w }))
    const rows = (w.tables.agent_action_ledger ?? []) as Row[]
    const decisionRows = rows.filter((r) => /\.decision\./.test(String(r.action)))
    const tally = byPlane(decisionRows)
    const fRow = decisionRows.find((r) => /^finance\.decision\./.test(String(r.action)))
    check("P19 NEGATIVE the generic door (withActionLedger) refusing another tenant's carried decision records its DENY on plane action_sink — not tool_boundary — and nothing ran",
      runs === 0 && foreign?.ok === false && (fRow?.detail as Row)?.governance?.plane === "action_sink" && (fRow?.detail as Row)?.governance?.decision === "DENY", { foreign, row: fRow?.detail })
    check("P19 POSITIVE CONTROL the model door's HOLD (public web text at ledgerToolCall) stays on plane tool_boundary",
      held?.governance?.decision === "HOLD" && decisionRows.some((r) => /^ai\.decision\./.test(String(r.action)) && (r.detail as Row)?.governance?.plane === "tool_boundary"), held?.governance)
    const sum = Object.values(tally).reduce((n, v) => n + Object.values(v).reduce((a, b) => a + b, 0), 0)
    check("P19 the by-plane reader counts each refusal on its own plane — tool_boundary HOLD 1, action_sink DENY 1 — and the planes sum to the refusal rows (2)",
      JSON.stringify(tally) === JSON.stringify({ tool_boundary: { HOLD: 1 }, action_sink: { DENY: 1 } }) && sum === decisionRows.length && decisionRows.length === 2, tally)
    const planted = byPlane([{ detail: { governance: { plane: "closing", decision: "DENY" } } }, { detail: { governance: { plane: "closing", decision: "ALLOW" } } }, { detail: {} }, { detail: { governance: { plane: "action_sink", decision: "DENY" } } }])
    check("P19 POSITIVE CONTROL the reader sees planted planes (closing DENY 1 + ALLOW 1, action_sink DENY 1) and skips a row with no governance",
      JSON.stringify(planted) === JSON.stringify({ closing: { DENY: 1, ALLOW: 1 }, action_sink: { DENY: 1 } }), planted)
  }

  // ═══ TEAM TRANSFER ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("TEAM · after an agent moves teams the OLD team's lead loses reach to the agent's contacts; the NEW lead has it")
  {
    const read = (cid: string) => () => CACC.assertCanActOnContact(cid, { intent: "read" })
    const moved = (t: Record<string, Row[]>) => { const a = t.agents.find((x) => x.id === AGA1); if (a) a.team_id = TA2; const u = t.users.find((x) => x.id === U_AGA1); if (u) { u.team_id = TA2; u.location_id = LA2 } }
    const before = await drive(U_LEADA1, read(C_A1))
    check("TEAM POSITIVE CONTROL before the move, team 1's lead reaches the contact of their team's agent (basis team)", before.r?.ok === true && before.r?.basis === "team", before.r)
    const oldLead = await drive(U_LEADA1, read(C_A1), { prep: moved })
    check("TEAM NEGATIVE after the agent moves to team 2, team 1's lead is REFUSED that agent's contact — the team stamped on the contact at conversion is history, not reach",
      oldLead.r?.ok !== true && /another team/.test(errOf(oldLead.r)), oldLead.r)
    const newLead = await drive(U_LEADA2, read(C_A1), { prep: moved })
    check("TEAM POSITIVE the new team's lead reaches it (basis team)", newLead.r?.ok === true && newLead.r?.basis === "team", newLead.r)
    const un = await drive(U_LEADA1, read(C_UN), { prep: moved })
    const unOther = await drive(U_LEADA2, read(C_UN), { prep: moved })
    const teamless = await drive(U_LEADA1, read(C_NOTEAM), { prep: moved })
    check("TEAM POSITIVE CONTROL the stamp still decides an UNASSIGNED contact (team 1's lead yes, team 2's lead no) and an assigned one whose agent is on NO team",
      un.r?.ok === true && unOther.r?.ok !== true && teamless.r?.ok === true, { un: un.r, unOther: unOther.r, teamless: teamless.r })
    const held = await drive(U_LEADA1, read(C_A1), { prep: moved, refuse: (table, method, args) => table === "team_members" && method === "eq" && args[0] === "agent_id" })
    check("TEAM FAIL CLOSED the agent's current team cannot be read → the old lead is refused in words (never handed back to the stale stamp)",
      held.r?.ok !== true && /could not be read/.test(errOf(held.r)), held.r)
    const foreign = await drive(U_LEADA1, read(C_B1), { prep: moved })
    check("TEAM NEGATIVE CONTROL another tenant's contact is refused to any lead", foreign.r?.ok !== true, foreign.r)
  }

  // ═══ census (stripped source) ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("CENSUS · the rule lives in the survivors (comments stripped before every scan)")
  {
    const src = (p: string) => { const f = join(ROOT, p); return existsSync(f) ? stripComments(readFileSync(f, "utf8")) : "" }
    const core = src("lib/transactions/closing-compliance-core.ts"), door = src("app/actions/transaction-compliance.ts")
    const FINDER = /actorIsDealAgent\s*===\s*true/
    check("P3 the self-clear rule is in decideComplianceCheckChange (the one pure rule), and the door hands it the session's answer", FINDER.test(core) && /actorIsDealAgent/.test(door))
    check("P3 POSITIVE CONTROL the finder sees the rule in a specimen and not in a tombstone comment", FINDER.test("if (input.actorIsDealAgent === true) {}") && !FINDER.test(stripComments("// if (input.actorIsDealAgent === true)\nconst x = 1")))
    const contactAccess = src("lib/auth/contact-access.ts")
    const STAMP_FIRST = /scope\.kind === "team" && \(\(!!c\.team_id && scope\.teamIds\.includes\(c\.team_id\)\)/
    check("TEAM the team-lead branch no longer admits on the stamp first (the base shape is absent) and asks the agent's current team", !STAMP_FIRST.test(contactAccess) && /readAgentCurrentTeams\(/.test(contactAccess))
    check("TEAM POSITIVE CONTROL the stamp-first finder recognises the base shape", STAMP_FIRST.test(`if (scope.kind === "team" && ((!!c.team_id && scope.teamIds.includes(c.team_id)) || x)) {}`))
  }

  console.log(`\nBLIND SPOTS: SIMULATED throughout (in-memory client; no row security, CHECK or FK; no live database, provider, model or send).`)
  console.log(`  · P3: a refused agents read inside the self-clear check is proven fail-closed by reading, not driven; the closing gate's other`)
  console.log(`    clearers (the computed-check comparison, the batch path) are judged by their own guards (test:transaction-addenda).`)
  console.log(`  · RA02: the CDA contract / cap verdict is grandfathered here (no contract on file); its gates are scripts/cda-signing-flow-simulator.ts's.`)
  console.log(`  · P4: driven through the consent grants the profile door builds, not the profile door's HTTP layer (test:wave159-y9 drives it).`)
  console.log(`  · P6: the close's outer gates are stubbed for the close path only (as test:wave159-y3); the queue's books-reach filter is`)
  console.log(`    judged here for a tenant leader and an office broker, not for a team lead (test:wave159-y3 holds team scope).`)
  console.log(`  · TEAM: the GATE (assertCanActOnContact) is judged; the list/search surface for team leads still reads the contact's stamped`)
  console.log(`    team (lib/auth/lead-visibility.ts teamContactOrFilter) — CROSS-LANE, not changed here. A stale ACTIVE team_members row`)
  console.log(`    for the old team keeps the old lead's reach (that row is membership, so the gate honours it).`)
  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  if (failed) { console.log("FAILED:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(failed === 0 ? "WAVE159_ZA2_PASS" : "WAVE159_ZA2_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_ZA2_FAIL"); process.exit(1) })
