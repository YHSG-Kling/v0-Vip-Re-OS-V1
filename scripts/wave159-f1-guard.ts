#!/usr/bin/env tsx
/**
 * scripts/wave159-f1-guard.ts — WAVE 159 · LANE 159F1: money policy, vendor money, commission lines, the books exports, referrals,
 * the seller's decision trail and the vendor invoice door, each held to ONE reach rule.
 *
 * Findings driven (report 159F1.md, ledger 159F1-ledger.tsv):
 *   R2A-03  an office broker set the WHOLE brokerage's money policy (fee types, payout timing, payment topology, 1099 issuer).
 *   R2A-04  a commerce seat started a payout for ANY vendor of the tenant (the earnings view already asked the sponsoring office).
 *   R2A-08  addCommission spread the caller's object into transaction_commissions (mass assignment) on any session seat.
 *   R2A-09  the commission / expense CSVs, the per-agent and tenant P&L and the AI forecast asked the roster, not the reach; the
 *           forecast narrated the caller's own figures.
 *   R2A-10  the referral link / gift writers had no reach (any seat with a brokerage wrote any referral on the service client).
 *   R2A-12  the five seller-decision log writers and the history read asked "signed in", never "whose listing".
 *   R3-01   submitVendorInvoice: any same-tenant seat inserted a 'submitted' brokerage-billed invoice and rewrote the booking cost.
 *
 * DRIVES THE REAL EXPORTED DOORS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159F1_ROOT (default:
 * this tree), so the same file run against the pre-fix tree shows which cases were red there. The world (lane 159A0's): 2 tenants ×
 * 2 offices × 2 teams; seats owner (a recorded tenant leadership grant), office-1 broker, office-2 broker admin, two team leads,
 * three agents, compliance officer, isa, coordinator, two vendors' seats, a contact — and the other tenant's owner. Every refusal
 * is asserted with its write count (every table but the action ledger), its provider / model / mailer count and — where a figure
 * is in play — the figure's absence; each absence sits beside a positive that shows the counter or the finder moving.
 *
 * Stubbed (counted, never a product edit): server-only; next/cache; lib/supabase/service and lib/supabase/server (the in-memory
 * client, plus the session user on the second); lib/identity/get-agent-context (the session's seat); lib/kernel/emit and
 * lib/kernel/notification-engine (no fan-out); lib/teams/team-scope leadsAgentsTeam (teams.team_lead_id + agents.team_id);
 * lib/stripe, lib/providers/payment and lib/providers/dispatch (refusing, counted); lib/ai/models (counted, the prompt kept so the
 * forecast's figures are read back). fetch throws. SIMULATED: no live database, no row security, no CHECK, no PostgREST embeds.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-f1-guard.ts
 * Red at base:  W159F1_ROOT=<pre-fix tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-f1-guard.ts
 */
import { registerHooks } from "node:module"
import { existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { mentionsFigure, figureFinderControl } from "./figure-absence"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159F1_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T>): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { success: false, ok: false, __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__F1 = { mem: null as MemClient | null, refuse: null as string | null, user: null as Row | null, session: null as Row | null, fetches: 0, providers: 0, model: 0, mailer: 0, prompts: [] as string[] }
G.__F1.db = () => {
  const m = G.__F1.mem as MemClient
  const table = G.__F1.refuse as string | null
  if (!table) return m
  const res = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
  const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (ok: (v: unknown) => unknown) => ok(res) : k === "maybeSingle" || k === "single" ? async () => res : () => chain), apply: () => chain })
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => (tb === table ? chain : t.from(tb)) : t[k]) })
}
const S = "globalThis.__F1"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  "@/lib/supabase/server": `export async function createClient(){ const s = ${S}.db(); return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ const s = ${S}.session; if (!s) throw new Error('no session'); return { ...s } }; export async function requireSessionAgentId(){ const s = ${S}.session; return s && s.agentId ? { ok: true, agentId: s.agentId, brokerageId: s.brokerageId, userId: ${S}.user?.id } : { ok: false, error: 'no agent' } }`,
  "@/lib/kernel/emit": "export function isKernelEventValue(){ return true }; export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  "@/lib/stripe": `export const stripe = new Proxy({}, { get() { ${S}.providers++; throw new Error('stripe is a seam in the 159F1 guard') } })`,
  "@/lib/providers/payment": `const no = async () => { ${S}.providers++; return { success: false, error: 'payment seam' } }; export const createTransfer = no; export const createCheckoutSession = no; export const retrieveCheckoutSession = no; export const findTransferForPayout = async () => ({ ok: false })`,
  "@/lib/ai/models": `const call = async (a) => { ${S}.model++; ${S}.prompts.push(JSON.stringify(a ?? null)); return { text: 'A steady year (stub narration).', object: {}, usage: {} } }; export const generateTextRouted = call; export const generateObjectRouted = call; export const generateAIResponse = call; export const streamTextRouted = call; export const generateSimpleText = call; export const generatePublicContent = call; export const generateOutboundMessage = call; export const AI_TASK_ROUTING = {}; export function selectModelForTask(){ return { model: 'stub', fallback: 'stub' } }; export function modelIdentityFor(){ return null }; export class AIFairUseError extends Error {}`,
  "@/lib/providers/dispatch": `export const dispatchEmail = async () => { ${S}.mailer++; return { success: false, error: 'mail seam' } }`,
}
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "STRIPE_SECRET_KEY", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) delete process.env[k]
G.fetch = async () => { G.__F1.fetches++; throw new Error("no network in the 159F1 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors; fatal to nothing */ })
const dataUrl = (code: string): string => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (a && a.endsWith(".tsx")) return next(pathToFileURL(a).href, ctx)
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e).slice(0, 400) } } }

// ── the world (fixed uuid-shaped ids, distinct figures) ─────────────────────────────────────────────────────────────────────
const id = (p: string, n: number): string => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LB2 = id("2", 4)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6)
const U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_AGA3 = id("a", 9), U_COA = id("a", 10), U_ISAA = id("a", 11), U_TCA = id("a", 12), U_VENA = id("a", 13), U_CONA = id("a", 14), U_VEN2 = id("a", 15)
const U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA3 = id("c", 5), AGA_BRK1 = id("c", 6), AGB1 = id("c", 7)
const DA1 = id("d", 1), DA2 = id("d", 2), DB1 = id("d", 7)
const FEE_ALL = id("4", 1), FEE_T1 = id("4", 2), FEE_SPEC2 = id("4", 3)
const VEN1 = id("5", 1), VEN2 = id("5", 2), BK1 = id("5", 3)
const REF1 = id("6", 1), REF2 = id("6", 2), REFB = id("6", 3)
const C_A1 = id("e", 1), C_B1 = id("e", 4)
const L_A1 = id("7", 1), L_A2 = id("7", 2), L_B1 = id("7", 3)
/** Agent 1's year-to-date gross — the figure the forecast must narrate; the forged one must never appear. */
const YTD_A1 = 111111, FORGED = 987654321

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, email: `${uid.slice(0, 4)}@example.test`, deleted_at: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const deal = (did: string, b: string, agent_id: string, est: number): Row => ({ id: did, brokerage_id: b, agent_id, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", estimated_commission: est, sale_price: 400000, deleted_at: null })
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", offers_cda: true, settings: {} }, { id: BB, plan_tier: "multi_location", offers_cda: true, settings: {} }],
    locations: [
      { id: LA1, brokerage_id: BA, name: "Harbor Office", status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, name: "Summit Office", status: "active", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, name: "Bayview Office", status: "active", managing_broker_user_id: null }, { id: LB2, brokerage_id: BB, name: "Ridge Office", status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null },
    ],
    users: [
      usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_BRKA2, BA, "broker_admin", LA2), usr(U_LEADA1, BA, "team_lead"), usr(U_LEADA2, BA, "team_lead"),
      usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2), usr(U_AGA3, BA, "agent", LA1), usr(U_COA, BA, "compliance_officer"), usr(U_ISAA, BA, "isa"), usr(U_TCA, BA, "tc"),
      usr(U_VENA, BA, "vendor"), usr(U_VEN2, BA, "vendor"), usr(U_CONA, BA, "contact"), usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2),
      ag(AGA3, U_AGA3, BA, null, LA1), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1),
    ],
    team_members: [], transaction_coordinators: [], transaction_assignments: [], agent_action_ledger: [], activities: [], email_queue: [],
    user_role_assignments: [
      { id: id("8", 1), user_id: U_VENA, vendor_id: VEN1, brokerage_id: BA, role: "vendor" },
      { id: id("8", 2), user_id: U_VEN2, vendor_id: VEN2, brokerage_id: BA, role: "vendor" },
    ],
    // R2A-03: a fee for every agent, one for team 1, one for agent 2 by name.
    brokerage_fee_types: [
      { id: FEE_ALL, brokerage_id: BA, name: "Tech fee", amount: 75, cadence: "monthly", applies_to: "all_agents", applies_to_team: null, is_active: true },
      { id: FEE_T1, brokerage_id: BA, name: "Team 1 desk", amount: 40, cadence: "monthly", applies_to: "team", applies_to_team: TA1, is_active: true },
      { id: FEE_SPEC2, brokerage_id: BA, name: "Agent 2 desk", amount: 30, cadence: "monthly", applies_to: "specific_agents", applies_to_team: null, is_active: true },
    ],
    agent_fee_assignments: [{ id: id("4", 9), fee_type_id: FEE_SPEC2, agent_id: AGA2, brokerage_id: BA, is_active: true }],
    // R2A-04 / R3-01: vendor 1 is sponsored by office 1, vendor 2 by office 2; booking 1 is with vendor 1.
    vendors: [
      { id: VEN1, brokerage_id: BA, name: "Harbor Inspections", sponsor_location_id: LA1, stripe_account_id: null, w9_status: null },
      { id: VEN2, brokerage_id: BA, name: "Summit Staging", sponsor_location_id: LA2, stripe_account_id: null, w9_status: null },
    ],
    vendor_bookings: [{ id: BK1, brokerage_id: BA, vendor_id: VEN1, listing_id: L_A1, cost: 150 }],
    vendor_invoices: [], vendor_earnings: [], vendor_payouts: [],
    // R2A-08 / R2A-09
    transactions: [deal(DA1, BA, AGA1, 22222), deal(DA2, BA, AGA2, 33333), deal(DB1, BB, AGB1, 44444)],
    transaction_commissions: [], commission_distributions: [], agent_commissions: [], agent_expenses: [], agent_cap_tracking: [],
    agent_earnings: [
      { id: id("0", 1), agent_id: AGA1, brokerage_id: BA, period_type: "ytd", gross_commission: YTD_A1, agent_net: 77777, transaction_count: 7, computed_at: "2026-11-30T00:00:00.000Z" },
      { id: id("0", 2), agent_id: AGA2, brokerage_id: BA, period_type: "ytd", gross_commission: 543210, agent_net: 432101, transaction_count: 9, computed_at: "2026-11-30T00:00:00.000Z" },
    ],
    // R2A-10
    referrals: [
      { id: REF1, brokerage_id: BA, agent_id: AGA1, referring_agent_id: null, referrer_contact_id: null, gift_sent: false },
      { id: REF2, brokerage_id: BA, agent_id: AGA2, referring_agent_id: null, referrer_contact_id: null, gift_sent: false },
      { id: REFB, brokerage_id: BB, agent_id: AGB1, referring_agent_id: null, referrer_contact_id: null, gift_sent: false },
    ],
    contacts: [
      { id: C_A1, contact_id: id("e", 11), brokerage_id: BA, agent_id: AGA1, assigned_agent_id: AGA1, first_name: "Rhea", last_name: "Lane", deleted_at: null },
      { id: C_B1, contact_id: id("e", 14), brokerage_id: BB, agent_id: AGB1, assigned_agent_id: AGB1, first_name: "Otto", last_name: "Bay", deleted_at: null },
    ],
    // R2A-12
    listings: [
      { id: L_A1, brokerage_id: BA, agent_id: AGA1, status: "active", deleted_at: null }, { id: L_A2, brokerage_id: BA, agent_id: AGA2, status: "active", deleted_at: null },
      { id: L_B1, brokerage_id: BB, agent_id: AGB1, status: "active", deleted_at: null },
    ],
  }, { uuidIds: true })
}
const fresh = (): MemClient => { G.__F1.mem = world(); G.__F1.providers = 0; G.__F1.model = 0; G.__F1.mailer = 0; G.__F1.prompts = []; return G.__F1.mem as MemClient }
fresh()
const T = (t: string): Row[] => ((G.__F1.mem as MemClient).tables[t] ?? []) as Row[]
const mark = (): number => (G.__F1.mem as MemClient).writes.length
/** Mutations since `from` that changed a row — every table except the action ledger (a refusal's evidence row is allowed). */
const writesSince = (from: number, table?: string) => (G.__F1.mem as MemClient).writes.slice(from).filter((w) => w.table !== "agent_action_ledger" && w.matched > 0 && (!table || w.table === table))
const outside = (): number => G.__F1.providers + G.__F1.model + G.__F1.mailer + G.__F1.fetches
const withRefused = async <R,>(table: string, f: () => Promise<R>): Promise<R> => { G.__F1.refuse = table; try { return await f() } finally { G.__F1.refuse = null } }

type Seat = { userId: string; agentId: string | null; brokerageId: string; userType: string }
const OWN: Seat = { userId: U_OWNA, agentId: null, brokerageId: BA, userType: "broker_owner" }
const BRK1: Seat = { userId: U_BRKA1, agentId: AGA_BRK1, brokerageId: BA, userType: "broker" }
const BRK2: Seat = { userId: U_BRKA2, agentId: null, brokerageId: BA, userType: "broker_admin" }
const LEAD1: Seat = { userId: U_LEADA1, agentId: AGA_L1, brokerageId: BA, userType: "team_lead" }
const AG1: Seat = { userId: U_AGA1, agentId: AGA1, brokerageId: BA, userType: "agent" }
const AG2: Seat = { userId: U_AGA2, agentId: AGA2, brokerageId: BA, userType: "agent" }
const CO: Seat = { userId: U_COA, agentId: null, brokerageId: BA, userType: "compliance_officer" }
const ISA: Seat = { userId: U_ISAA, agentId: null, brokerageId: BA, userType: "isa" }
const TC: Seat = { userId: U_TCA, agentId: null, brokerageId: BA, userType: "tc" }
const VEN: Seat = { userId: U_VENA, agentId: null, brokerageId: BA, userType: "vendor" }
const VENO: Seat = { userId: U_VEN2, agentId: null, brokerageId: BA, userType: "vendor" }
const CON: Seat = { userId: U_CONA, agentId: null, brokerageId: BA, userType: "contact" }
const OWNB: Seat = { userId: U_OWNB, agentId: null, brokerageId: BB, userType: "broker_owner" }
function seat(s: Seat): void {
  G.__F1.user = { id: s.userId, email: `${s.userId.slice(0, 4)}@example.test` }
  G.__F1.session = { isAuthenticated: true, userId: s.userId, agentId: s.agentId, brokerageId: s.brokerageId, userType: s.userType, role: s.userType, platformRole: null }
}
const refused = (r: any): boolean => r?.success === false || r?.ok === false
const err = (r: any): string => String(r?.error ?? r?.__threw ?? "")
const fn = (M: any, name: string) => async (...args: unknown[]): Promise<any> => (typeof M?.[name] === "function" ? quiet(() => M[name](...args)) : { __absent: name }) // an absent door is neither a refusal nor a pass
/** Run one door as one seat; return the result, the writes it made and the outside calls (provider + model + mailer + fetch). */
async function asSeat(s: Seat, door: () => Promise<any>, table?: string): Promise<{ r: any; writes: number; out: number }> {
  seat(s)
  const m = mark(), o = outside()
  const r = await door()
  return { r, writes: writesSince(m, table).length, out: outside() - o }
}

async function main(): Promise<void> {
  console.log(`\nwave159-f1-guard — money policy, vendor money, commission lines, the books, referrals, the decision trail (modules from ${AT_BASE ? ROOT : "this tree"})`)
  check("POSITIVE CONTROL — the figure finder sees a figure in text and not inside an id (scripts/figure-absence.ts)", figureFinderControl())
  const FEES = await load("app/actions/brokerage-fees.ts")
  const POL = await load("app/actions/commission-policy/commission-policy.ts")
  const TOPO = await load("app/actions/commission-policy/payout-topology.ts")
  const VP = await load("app/actions/vendor-payments.ts")
  const TX = await load("lib/application/transactions.ts")
  const FIN = await load("app/actions/financials.ts")
  const REF = await load("app/actions/referrals/referral-appreciation.ts")
  const SDG = await load("app/actions/seller-decision-governance.ts")
  const MP = await load("app/actions/multi-persona.ts")
  const loaded = { FEES, POL, TOPO, VP, TX, FIN, REF, SDG, MP }
  check("every door's module loads", Object.values(loaded).every((m) => !m.__err), Object.fromEntries(Object.entries(loaded).filter(([, m]) => m.__err).map(([k, m]) => [k, m.__err])))

  // ═══ R2A-03 — MONEY POLICY ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("R2A-03 · F01–F09 — fee types, payout policy, payment topology, 1099 issuer: the whole brokerage's policy is the owner's / finance's; an office broker sets only their office's")
  {
    fresh()
    const create = fn(FEES, "createFeeType")
    const fee = (appliesTo: string, extra: Row = {}) => ({ name: "Desk fee", amount: 55, cadence: "monthly", appliesTo, ...extra })
    const neg = {
      brk1All: await asSeat(BRK1, () => create(fee("all_agents")), "brokerage_fee_types"),
      brk1Team2: await asSeat(BRK1, () => create(fee("team", { appliesToTeam: TA2 })), "brokerage_fee_types"),
      brk1Agent2: await asSeat(BRK1, () => create(fee("specific_agents", { agentIds: [AGA2] })), "brokerage_fee_types"),
      ownBTeam1: await asSeat(OWNB, () => create(fee("team", { appliesToTeam: TA1 }))),
      co: await asSeat(CO, () => create(fee("all_agents"))),
      ag1: await asSeat(AG1, () => create(fee("all_agents"))),
    }
    check("F01 NEGATIVE (the finding; RED AT BASE) — the office-1 broker creating an all-agents fee, a team-2 fee or a fee for agent 2 (office 2) is REFUSED in words, with 0 writes to any table",
      refused(neg.brk1All.r) && /whole brokerage is set by the tenant owner or finance/.test(err(neg.brk1All.r)) && refused(neg.brk1Team2.r) && refused(neg.brk1Agent2.r)
      && neg.brk1All.writes + neg.brk1Team2.writes + neg.brk1Agent2.writes === 0, { all: neg.brk1All, t2: neg.brk1Team2, a2: neg.brk1Agent2 })
    check("F01 NEGATIVE — tenant B's owner naming tenant A's team, the compliance officer and an agent are refused with 0 writes",
      [neg.ownBTeam1, neg.co, neg.ag1].every((x) => refused(x.r) && x.writes === 0), { ownB: neg.ownBTeam1, co: neg.co, ag1: neg.ag1 })
    const pos = {
      brk1Team1: await asSeat(BRK1, () => create(fee("team", { appliesToTeam: TA1 })), "brokerage_fee_types"),
      brk1Agent1: await asSeat(BRK1, () => create(fee("specific_agents", { agentIds: [AGA1] }))),
      ownAll: await asSeat(OWN, () => create(fee("all_agents")), "brokerage_fee_types"),
    }
    check("F02 POSITIVE (and the write counter's control) — the office-1 broker creates a fee for team 1 and for agent 1; the owner creates an all-agents fee; each lands one fee row in tenant A",
      pos.brk1Team1.r?.success === true && pos.brk1Team1.writes === 1 && pos.brk1Agent1.r?.success === true && pos.ownAll.r?.success === true && pos.ownAll.writes === 1
      && T("brokerage_fee_types").filter((f) => f.id === pos.ownAll.r.feeTypeId && f.brokerage_id === BA && f.applies_to === "all_agents").length === 1, pos)

    const toggle = fn(FEES, "toggleFeeType")
    const t = {
      brk1All: await asSeat(BRK1, () => toggle({ feeTypeId: FEE_ALL, isActive: false })),
      brk2T1: await asSeat(BRK2, () => toggle({ feeTypeId: FEE_T1, isActive: false })),
      brk1Spec2: await asSeat(BRK1, () => toggle({ feeTypeId: FEE_SPEC2, isActive: false })),
    }
    check("F03 NEGATIVE (RED AT BASE) — toggling: the office-1 broker on the all-agents fee or agent 2's fee, the office-2 broker on team 1's fee — refused, 0 writes, the fees still active",
      Object.values(t).every((x) => refused(x.r) && x.writes === 0) && T("brokerage_fee_types").every((f) => f.is_active === true), t)
    const tp = { brk1T1: await asSeat(BRK1, () => toggle({ feeTypeId: FEE_T1, isActive: false })), ownAll: await asSeat(OWN, () => toggle({ feeTypeId: FEE_ALL, isActive: false })) }
    check("F04 POSITIVE — the office-1 broker switches team 1's fee off and the owner the all-agents fee: one row each, now inactive",
      tp.brk1T1.r?.success === true && tp.brk1T1.writes === 1 && tp.ownAll.r?.success === true && T("brokerage_fee_types").filter((f) => (f.id === FEE_T1 || f.id === FEE_ALL) && f.is_active === false).length === 2, tp)
    const ghost = await asSeat(OWN, () => toggle({ feeTypeId: id("4", 77), isActive: true }))
    check("F04 NEGATIVE — a fee id not in the tenant is refused in words, never 'success' over a zero-row update",
      refused(ghost.r) && ghost.writes === 0, ghost)

    fresh()
    const setPolicy = fn(POL, "setCommissionPayoutPolicyAction")
    const policyIn = { payoutTiming: "after_brokerage_receipt", agentConcessionApproval: "broker_approval_required", reason: "guard" }
    const p = { brk1: await asSeat(BRK1, () => setPolicy(policyIn), "brokerages"), co: await asSeat(CO, () => setPolicy(policyIn), "brokerages"), own: await asSeat(OWN, () => setPolicy(policyIn), "brokerages") }
    check("F05 NEGATIVE (RED AT BASE) — the office-1 broker setting the brokerage's payout timing / concession approval is refused in words, 0 writes; the compliance officer too",
      refused(p.brk1.r) && /whole brokerage is set by the tenant owner or finance/.test(err(p.brk1.r)) && p.brk1.writes === 0 && refused(p.co.r) && p.co.writes === 0, { brk1: p.brk1, co: p.co })
    check("F05 POSITIVE — the owner sets it: the brokerage row is written once",
      p.own.writes === 1 && T("brokerages").find((b) => b.id === BA)?.commission_payout_timing === "after_brokerage_receipt", p.own)

    fresh()
    const topo = fn(TOPO, "setCommissionPaymentTopologyAction"), tax = fn(TOPO, "setCommissionTaxResponsibilityAction")
    const REACH_WORDS = /money policy|outside your assignment|tenant owner or finance/i
    const tn = {
      brk1Tenant: await asSeat(BRK1, () => topo({ topology: "brokerage_direct_to_team_and_agents" })),
      brk1Team2: await asSeat(BRK1, () => topo({ topology: "brokerage_direct_to_team_and_agents", teamId: TA2 })),
      brk1Tax2: await asSeat(BRK1, () => tax({ teamId: TA2, value: "team" })),
      ownBTax: await asSeat(OWNB, () => tax({ teamId: TA1, value: "team" })),
    }
    check("F06 NEGATIVE (RED AT BASE) — the office-1 broker setting the tenant's payment topology, team 2's topology or team 2's 1099 issuer is refused in the money-policy words, 0 writes, nothing reached outside",
      Object.entries(tn).filter(([k]) => k !== "ownBTax").every(([, x]) => refused(x.r) && REACH_WORDS.test(err(x.r)) && x.writes === 0 && x.out === 0), tn)
    check("F06 NEGATIVE — tenant B's owner naming tenant A's team for the 1099 issuer is refused with 0 writes", refused(tn.ownBTax.r) && tn.ownBTax.writes === 0, tn.ownBTax)
    const tpos = {
      brk1Team1: await asSeat(BRK1, () => topo({ topology: "brokerage_direct_to_team_and_agents", teamId: TA1 })),
      brk1Tax1: await asSeat(BRK1, () => tax({ teamId: TA1, value: "team" })),
      ownTenant: await asSeat(OWN, () => topo({ topology: "brokerage_direct_to_team_and_agents" })),
    }
    check("F07 POSITIVE — the office-1 broker for team 1 and the owner for the whole brokerage PASS the money-policy reach (no reach refusal; the kernel behind it is lane 157F's)",
      Object.values(tpos).every((x) => !REACH_WORDS.test(err(x.r))), tpos)
    const ledgerRows = T("agent_action_ledger").filter((l) => l.action === "finance.payment_topology.set" || l.action === "finance.tax_responsibility.set")
    check("F08 EVIDENCE (LAW 5; RED AT BASE) — each admitted topology / 1099 write leaves an action-ledger row naming the act; no row for a refused one",
      ledgerRows.length >= 3 && ledgerRows.every((l) => l.brokerage_id === BA), ledgerRows.map((l) => [l.action, l.status]))
    const canEdit = { brk1: await asSeat(BRK1, () => fn(POL, "getCommissionPayoutPolicyAction")()), own: await asSeat(OWN, () => fn(POL, "getCommissionPayoutPolicyAction")()) }
    check("F09 (RED AT BASE) — the payout-policy page offers the edit to the owner and not to the office-1 broker (the same rule the setter asks)",
      canEdit.own.r?.canEdit === true && canEdit.brk1.r?.canEdit === false, { brk1: canEdit.brk1.r?.canEdit ?? canEdit.brk1.r, own: canEdit.own.r?.canEdit ?? canEdit.own.r })
  }

  // ═══ R2A-04 — VENDOR PAYOUTS ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("R2A-04 · F10–F13 — a vendor payout is started by the vendor's sponsoring office broker, the tenant owner / finance, or the vendor's own seat")
  {
    fresh()
    const payout = fn(VP, "initiateVendorPayout")
    const SPONSOR_WORDS = /sponsored by an office outside your assignment/
    const n = {
      brk2: await asSeat(BRK2, () => payout({ vendorId: VEN1, amount: 1234.56, method: "check" })),
      lead1: await asSeat(LEAD1, () => payout({ vendorId: VEN1, amount: 1234.56, method: "check" })),
      venOther: await asSeat(VENO, () => payout({ vendorId: VEN1, amount: 1234.56, method: "check" })),
    }
    check("F10 NEGATIVE (the finding; RED AT BASE) — the office-2 broker admin starting a payout for office 1's vendor is refused in the sponsoring-office words, 0 writes, 0 provider calls, and no figure in the refusal",
      refused(n.brk2.r) && SPONSOR_WORDS.test(err(n.brk2.r)) && n.brk2.writes === 0 && n.brk2.out === 0 && !mentionsFigure(err(n.brk2.r), "1234.56") && !mentionsFigure(err(n.brk2.r), "1,234.56"), n.brk2)
    check("F10 NEGATIVE (RED AT BASE) — a team lead (commerce roster, not a books seat) and another vendor's seat are refused with 0 writes and 0 provider calls",
      refused(n.lead1.r) && n.lead1.writes === 0 && n.lead1.out === 0 && refused(n.venOther.r) && n.venOther.writes === 0, { lead1: n.lead1, venOther: n.venOther })
    const p = {
      brk1: await asSeat(BRK1, () => payout({ vendorId: VEN1, amount: 1234.56, method: "check" })),
      own: await asSeat(OWN, () => payout({ vendorId: VEN1, amount: 1234.56, method: "check" })),
      ven: await asSeat(VEN, () => payout({ vendorId: VEN1, amount: 1234.56, method: "check" })),
    }
    const GATE_WORDS = /sponsored by an office outside|Only this vendor's own account|sponsoring office is not recorded/
    check("F11 POSITIVE — the sponsoring office's broker, the owner and the vendor's own seat PASS the requester gate (each then meets the earnings rule: there are none to pay in this world)",
      Object.values(p).every((x) => !GATE_WORDS.test(err(x.r))) && Object.values(p).some((x) => /available earnings|no available|nothing to pay/i.test(err(x.r)) || x.r?.success === true), p)
    const earn = fn(VP, "getVendorEarningsSummary")
    const e = { brk2: await asSeat(BRK2, () => earn(VEN1)), brk1: await asSeat(BRK1, () => earn(VEN1)) }
    check("F12 — the earnings view asks the SAME rule (lifted, wording kept): office 2's broker sees nothing with the sponsoring-office sentence; office 1's broker sees it as the sponsoring office",
      /earnings are shown to that office's broker/.test(JSON.stringify(e.brk2.r ?? "")) && e.brk1.r?.viewedAs === "sponsoring_office", { brk2: e.brk2.r, brk1: e.brk1.r?.viewedAs ?? e.brk1.r })
    const blind = await withRefused("vendors", () => asSeat(BRK1, () => payout({ vendorId: VEN1, amount: 10, method: "check" })))
    check("F13 NEGATIVE (fail closed) — an unreadable vendor row refuses the payout with 0 writes and 0 provider calls (POSITIVE CONTROL: F11 on a readable world)",
      refused(blind.r) && blind.writes === 0 && blind.out === 0, blind)
  }

  // ═══ R2A-08 — COMMISSION LINES ════════════════════════════════════════════════════════════════════════════════════════════════
  section("R2A-08 · F14–F18 — a commission line is added by the deal's desk on the books tier, from an ALLOWLISTED row whose amount the server computes")
  {
    fresh()
    const add = fn(TX, "addCommission")
    const forged = { transaction_id: DA1, recipient_type: "agent", recipient_name: "Agent One", recipient_id: AGA1, commission_type: "split", flat_amount: 1000, split_percentage: 50,
      calculated_amount: 999999, status: "paid", brokerage_id: BB, paid_date: "2026-01-01", approved_by: U_OWNB }
    const n = {
      ag1: await asSeat(AG1, () => add(forged), "transaction_commissions"),
      brk2: await asSeat(BRK2, () => add(forged), "transaction_commissions"),
      lead1: await asSeat(LEAD1, () => add(forged), "transaction_commissions"),
      ownB: await asSeat(OWNB, () => add(forged), "transaction_commissions"),
      co: await asSeat(CO, () => add(forged), "transaction_commissions"),
    }
    check("F14 NEGATIVE (the finding; RED AT BASE) — the deal's own agent adding a line to their deal is refused in words (the books tier adds lines), 0 writes",
      refused(n.ag1.r) && /broker or admin can add a commission line/.test(err(n.ag1.r)) && n.ag1.writes === 0, n.ag1)
    check("F14 NEGATIVE (RED AT BASE) — the office-2 broker admin (office 1's deal), a team lead, the compliance officer and tenant B's owner are refused, 0 writes to transaction_commissions",
      [n.brk2, n.lead1, n.co, n.ownB].every((x) => refused(x.r) && x.writes === 0), { brk2: n.brk2, lead1: n.lead1, co: n.co, ownB: n.ownB })
    const pos = await asSeat(BRK1, () => add(forged), "transaction_commissions")
    const row = T("transaction_commissions").at(-1) ?? {}
    check("F15 POSITIVE (and the counter's control) — the office-1 broker adds the line: ONE row on the deal, in tenant A",
      pos.r?.success === true && pos.writes === 1 && row.transaction_id === DA1 && row.brokerage_id === BA, { r: pos.r, row })
    check("F16 NEGATIVE (mass assignment; RED AT BASE) — the stored row carries the SERVER's status ('pending'), tenant, and amount (1000 × 50% = 500): the forged 999999, 'paid', tenant B, paid_date and approver are not in it",
      row.status === "pending" && row.brokerage_id === BA && Number(row.calculated_amount) === 500 && row.paid_date === undefined && row.approved_by === undefined && !mentionsFigure(JSON.stringify(row), "999999"), row)
    const badRcpt = await asSeat(BRK1, () => add({ ...forged, recipient_id: AGB1 }), "transaction_commissions")
    const badRate = await asSeat(BRK1, () => add({ ...forged, flat_amount: undefined, rate_percentage: 250 }), "transaction_commissions")
    check("F17 NEGATIVE (RED AT BASE) — a recipient id from tenant B, or a 250% rate, is refused before any write", refused(badRcpt.r) && badRcpt.writes === 0 && refused(badRate.r) && badRate.writes === 0, { badRcpt, badRate })
    const calc = fn(TX, "calculateCommissions")
    const c = { ag1: await asSeat(AG1, () => calc(DA1)), brk2: await asSeat(BRK2, () => calc(DA1)), brk1: await asSeat(BRK1, () => calc(DA1)) }
    check("F18 NEGATIVE (RED AT BASE) — recalculating: the deal's agent and the office-2 broker admin are refused with 0 writes; POSITIVE CONTROL: the office-1 broker passes both gates (any later answer is the calculator's, not the gate's)",
      refused(c.ag1.r) && /broker or admin can recalculate/.test(err(c.ag1.r)) && c.ag1.writes === 0 && refused(c.brk2.r) && c.brk2.writes === 0
      && !/broker or admin can recalculate|outside your|not in your brokerage|cannot work on/i.test(err(c.brk1.r)), c)
  }

  // ═══ R2A-09 — THE BOOKS EXPORTS, THE P&L AND THE FORECAST ═════════════════════════════════════════════════════════════════════
  section("R2A-09 · F19–F24 — another agent's books are opened inside the seat's reach; the tenant P&L by a tenant-wide books seat; the forecast narrates the SERVER's figures")
  {
    fresh()
    const csvC = fn(FIN, "exportCommissionsCSV"), csvE = fn(FIN, "exportExpensesCSV"), pl = fn(FIN, "generatePLReport"), fc = fn(FIN, "generateAIForecast")
    const n = { comm: await asSeat(BRK1, () => csvC(AGA2)), exp: await asSeat(BRK1, () => csvE(AGA2)), plAgent: await asSeat(BRK1, () => pl({ agentId: AGA2 })), plTenant: await asSeat(BRK1, () => pl({ isBrokerage: true })) }
    check("F19 NEGATIVE (the finding; RED AT BASE) — the office-1 broker exporting agent 2's (office 2) commissions or expenses, or opening agent 2's P&L, is refused 'Forbidden'; no office-2 figure in the answer",
      [n.comm, n.exp, n.plAgent].every((x) => refused(x.r) && err(x.r) === "Forbidden" && !mentionsFigure(JSON.stringify(x.r), "543210") && !mentionsFigure(JSON.stringify(x.r), "543,210")), { comm: n.comm.r, exp: n.exp.r, pl: n.plAgent.r })
    check("F20 NEGATIVE (RED AT BASE) — the office-1 broker opening the WHOLE brokerage's P&L is refused in words",
      refused(n.plTenant.r) && /P&L is opened by the tenant owner or finance/.test(err(n.plTenant.r)), n.plTenant.r)
    const p = { comm1: await asSeat(BRK1, () => csvC(AGA1)), own2: await asSeat(OWN, () => csvC(AGA2)), exp1: await asSeat(BRK1, () => csvE(AGA1)), plOwn: await asSeat(OWN, () => pl({ isBrokerage: true })) }
    check("F21 POSITIVE — the office-1 broker exports agent 1's (own office) commissions and expenses; the owner exports agent 2's and opens the tenant P&L (none is refused by the gate)",
      err(p.comm1.r) !== "Forbidden" && err(p.own2.r) !== "Forbidden" && err(p.exp1.r) !== "Forbidden" && !/admin only|P&L is opened by/.test(err(p.plOwn.r)), { comm1: err(p.comm1.r) || p.comm1.r?.success, own2: err(p.own2.r) || p.own2.r?.success, exp1: err(p.exp1.r) || p.exp1.r?.success, plOwn: err(p.plOwn.r) || p.plOwn.r?.success })
    const fneg = await asSeat(BRK1, () => fc({ agentId: AGA2, ytdGCI: FORGED, ytdTransactionCount: 99, pipelineValue: FORGED, monthsElapsed: 1 }))
    check("F22 NEGATIVE (RED AT BASE) — the office-1 broker's forecast for agent 2 is refused with 0 model calls and 0 writes",
      refused(fneg.r) && fneg.out === 0 && fneg.writes === 0, fneg)
    G.__F1.prompts = []
    const fpos = await asSeat(OWN, () => fc({ agentId: AGA1, ytdGCI: FORGED, ytdTransactionCount: 99, pipelineValue: FORGED, monthsElapsed: 1 }))
    const prompt = G.__F1.prompts.join("\n")
    check("F23 POSITIVE (the model counter's control) — the owner's forecast for agent 1 reaches the model once",
      fpos.out >= 1 && G.__F1.prompts.length >= 1, { r: fpos.r, prompts: G.__F1.prompts.length })
    check("F23 NEGATIVE (forged figures; RED AT BASE) — the prompt narrates agent 1's stored year-to-date gross (111,111) and NOT the caller's 987,654,321 (POSITIVE CONTROL: the finder sees 111,111 in the same text)",
      mentionsFigure(prompt, "111,111") && !mentionsFigure(prompt, "987,654,321") && !mentionsFigure(prompt, String(FORGED)), prompt.slice(0, 500))
    G.__F1.prompts = []
    const fblind = await withRefused("agent_earnings", () => asSeat(OWN, () => fc({ agentId: AGA1, ytdGCI: FORGED, ytdTransactionCount: 1, pipelineValue: 1, monthsElapsed: 1 })))
    check("F24 NEGATIVE (fail closed; RED AT BASE) — a refused year-to-date read refuses the forecast in words with 0 model calls (POSITIVE CONTROL: F23 reached the model on a readable world)",
      refused(fblind.r) && /year-to-date figures could not be read/.test(err(fblind.r)) && G.__F1.prompts.length === 0, fblind)
  }

  // ═══ R2A-10 — REFERRALS ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("R2A-10 · F25–F27 — a referral is written by its agent, their team lead, their office's broker or the owner")
  {
    fresh()
    const gift = fn(REF, "recordReferralGiftSentAction"), link = fn(REF, "linkReferrerContactAction")
    const n = { ag2: await asSeat(AG2, () => gift(REF1)), ven: await asSeat(VEN, () => gift(REF1)), con: await asSeat(CON, () => gift(REF1)), brk2: await asSeat(BRK2, () => gift(REF1)), ownB: await asSeat(OWNB, () => gift(REF1)), ag2Link: await asSeat(AG2, () => link({ referralId: REF1, referrerContactId: C_A1 })) }
    check("F25 NEGATIVE (the finding; RED AT BASE) — agent 2, a vendor seat, a contact seat and the office-2 broker admin marking agent 1's referral gift sent, or agent 2 linking its referrer, are refused with 0 writes; the referral is untouched",
      [n.ag2, n.ven, n.con, n.brk2, n.ag2Link].every((x) => refused(x.r) && x.writes === 0) && T("referrals").find((r) => r.id === REF1)?.gift_sent === false && !T("referrals").find((r) => r.id === REF1)?.referrer_contact_id, n)
    check("F25 NEGATIVE — tenant B's owner naming tenant A's referral is refused with 0 writes", refused(n.ownB.r) && n.ownB.writes === 0, n.ownB)
    const p = { ag1: await asSeat(AG1, () => gift(REF1), "referrals"), lead1: await asSeat(LEAD1, () => gift(REF1), "referrals"), brk2Own: await asSeat(BRK2, () => gift(REF2), "referrals") }
    check("F26 POSITIVE (the counter's control) — agent 1, team 1's lead (agent 1's team) and the office-2 broker admin on agent 2's referral each record the gift: one row each",
      Object.values(p).every((x) => x.r?.ok === true && x.writes === 1), p)
    const l = { foreign: await asSeat(AG1, () => link({ referralId: REF1, referrerContactId: C_B1 }), "referrals"), mine: await asSeat(AG1, () => link({ referralId: REF1, referrerContactId: C_A1 }), "referrals") }
    check("F27 — linking: tenant B's contact as the referrer is refused with 0 writes; POSITIVE: agent 1 links their own contact (one row, the referrer recorded)",
      refused(l.foreign.r) && l.foreign.writes === 0 && l.mine.r?.ok === true && l.mine.writes === 1 && T("referrals").find((r) => r.id === REF1)?.referrer_contact_id === C_A1, l)
  }

  // ═══ R2A-12 — THE SELLER'S DECISION TRAIL ═════════════════════════════════════════════════════════════════════════════════════
  section("R2A-12 · F28–F31 — the decision log and its history are the listing's: its agent, their overseers, a coordinator only when assigned")
  {
    fresh()
    const cma = fn(SDG, "logCMAQuality"), hist = fn(SDG, "getSellerDecisionHistory"), pres = fn(SDG, "logPresentationActivity")
    const cmaIn = (listing_id: string) => ({ listing_id, comparable_count: 5, oldest_comparable_months: 4, max_radius_miles: 1, quality_score: 88, approved_by_role: "agent" })
    const n = { ag2: await asSeat(AG2, () => cma(cmaIn(L_A1))), brk2: await asSeat(BRK2, () => cma(cmaIn(L_A1))), ven: await asSeat(VEN, () => cma(cmaIn(L_A1))), con: await asSeat(CON, () => pres({ listing_id: L_A1, event_type: "assembled" })), tc: await asSeat(TC, () => cma(cmaIn(L_A1))), ownB: await asSeat(OWNB, () => cma(cmaIn(L_A1))) }
    check("F28 NEGATIVE (the finding; RED AT BASE) — agent 2, the office-2 broker admin, a vendor seat, a contact seat, an unassigned coordinator and tenant B's owner writing agent 1's listing's decision trail are refused with 0 writes",
      Object.values(n).every((x) => refused(x.r) && x.writes === 0) && T("activities").length === 0, n)
    const p = { ag1: await asSeat(AG1, () => cma(cmaIn(L_A1)), "activities"), brk1: await asSeat(BRK1, () => pres({ listing_id: L_A1, event_type: "assembled" }), "activities"), own: await asSeat(OWN, () => cma(cmaIn(L_A2)), "activities") }
    check("F29 POSITIVE (the counter's control) — agent 1, the office-1 broker and the owner (agent 2's listing) each write one activity row on the listing",
      Object.values(p).every((x) => x.r?.success === true && x.writes === 1) && T("activities").every((a) => a.brokerage_id === BA), p)
    const h = { ag2: await asSeat(AG2, () => hist(L_A1, 20)), ownB: await asSeat(OWNB, () => hist(L_A1, 20)), ag1: await asSeat(AG1, () => hist(L_A1, 20)) }
    check("F30 NEGATIVE (RED AT BASE) — agent 2 and tenant B's owner reading agent 1's listing's history are refused (no rows handed back); POSITIVE: agent 1 reads it",
      refused(h.ag2.r) && !Array.isArray(h.ag2.r?.data) && refused(h.ownB.r) && h.ag1.r?.success === true && Array.isArray(h.ag1.r?.data), { ag2: h.ag2.r, ownB: h.ownB.r, ag1: h.ag1.r?.success })
    const blind = await withRefused("activities", () => asSeat(AG1, () => hist(L_A1, 20)))
    check("F31 NEGATIVE (fail closed; RED AT BASE) — a refused history read is a refusal in words, never an empty trail (POSITIVE CONTROL: F30 agent 1 on a readable world)",
      refused(blind.r) && /could not be read/.test(err(blind.r)), blind.r)
  }

  // ═══ R3-01 — THE VENDOR INVOICE DOOR ══════════════════════════════════════════════════════════════════════════════════════════
  section("R3-01 · F32–F38 — submitVendorInvoice: the booking's own vendor, or a commerce seat with the sponsoring office's reach (marked staff-entered); no one else")
  {
    fresh()
    const submit = fn(MP, "submitVendorInvoice")
    const inv = (amount: number) => ({ bookingId: BK1, amount, invoiceDate: "2026-12-01", dueDate: "2026-12-31", invoiceNumber: "INV-1", notes: "inspection" })
    const n = {
      agent: await asSeat(AG1, () => submit(inv(88888))),
      otherVendor: await asSeat(VENO, () => submit(inv(88888))),
      contact: await asSeat(CON, () => submit(inv(88888))),
      brk2: await asSeat(BRK2, () => submit(inv(88888))),
      isa: await asSeat(ISA, () => submit(inv(88888))),
      co: await asSeat(CO, () => submit(inv(88888))),
      ownB: await asSeat(OWNB, () => submit(inv(88888))),
    }
    check("F32 NEGATIVE (the finding; RED AT BASE) — a same-tenant agent is refused: 0 invoices, 0 booking-cost writes", refused(n.agent.r) && n.agent.writes === 0, n.agent)
    check("F33 NEGATIVE (RED AT BASE) — ANOTHER vendor's seat (same tenant) is refused, 0 writes", refused(n.otherVendor.r) && n.otherVendor.writes === 0, n.otherVendor)
    check("F34 NEGATIVE (RED AT BASE) — a contact seat is refused, 0 writes", refused(n.contact.r) && n.contact.writes === 0, n.contact)
    check("F35 NEGATIVE (RED AT BASE) — the office-2 broker admin (another office than the vendor's sponsor) is refused in the sponsoring-office words, 0 writes",
      refused(n.brk2.r) && /sponsored by an office outside your assignment/.test(err(n.brk2.r)) && n.brk2.writes === 0, n.brk2)
    check("F35 NEGATIVE (RED AT BASE) — the isa and the compliance officer are refused with 0 writes; tenant B's owner too",
      [n.isa, n.co, n.ownB].every((x) => refused(x.r) && x.writes === 0), { isa: n.isa, co: n.co, ownB: n.ownB })
    check("F35 — nothing reached outside on any refusal, the booking's cost is unchanged (150) and no invoice row exists",
      Object.values(n).every((x) => x.out === 0) && T("vendor_bookings")[0]?.cost === 150 && T("vendor_invoices").length === 0, { cost: T("vendor_bookings")[0]?.cost, invoices: T("vendor_invoices").length })
    const ven = await asSeat(VEN, () => submit(inv(320)))
    const vRow = T("vendor_invoices").find((r) => r.id === ven.r?.invoiceId) ?? {}
    check("F36 POSITIVE (the counter's control) — the booking's own vendor submits: ONE invoice, status 'submitted', billed to the booking's tenant, and the booking cost mirrored (one counted row)",
      ven.r?.success === true && T("vendor_invoices").length === 1 && vRow.status === "submitted" && vRow.brokerage_id === BA && vRow.vendor_id === VEN1 && T("vendor_bookings")[0]?.cost === 320 && ven.writes === 2, { r: ven.r, vRow, writes: ven.writes })
    const staff = await asSeat(BRK1, () => submit(inv(410)))
    const sRow = T("vendor_invoices").find((r) => r.id === staff.r?.invoiceId) ?? {}
    check("F37 POSITIVE — the office-1 broker (commerce tier, the vendor's sponsoring office) enters the vendor's bill: ONE invoice, stored as 'draft' and MARKED staff-entered (who and when), never as the vendor's own submission",
      staff.r?.success === true && T("vendor_invoices").length === 2 && sRow.status === "draft" && /Entered by brokerage staff on the vendor's behalf/.test(String(sRow.notes ?? "")) && String(sRow.notes ?? "").includes(U_BRKA1)
      && JSON.stringify(sRow.line_items ?? []).includes("entered_by_staff"), { r: staff.r, sRow })
    const led = T("agent_action_ledger").filter((l) => l.action === "vendor.invoice.submit" || l.action === "vendor.invoice.enter_for_vendor")
    check("F38 EVIDENCE (LAW 5; RED AT BASE) — each landed invoice has its action-ledger row (the vendor's 'vendor.invoice.submit', the staff entry 'vendor.invoice.enter_for_vendor')",
      led.some((l) => l.action === "vendor.invoice.submit") && led.some((l) => l.action === "vendor.invoice.enter_for_vendor"), led.map((l) => [l.action, l.status]))
  }

  console.log(`\n  BLIND SPOTS — SIMULATED (in-memory database: no row security, no CHECK, no trigger, no PostgREST embed); the fee cron, the
  settlement kernels behind the topology / 1099 setters (lane 157F) and the vendor payout's W-9 / Stripe / earnings steps are judged
  only as far as "the reach passed" (F07, F11); a percentage commission line's amount is calculateCommissions' (F18 proves the gates
  only); the CSV / P&L positives prove the gate passes, not the file; the contact gate in the referral link runs for real; the
  seller-decision doors were driven for logCMAQuality, logPresentationActivity and the history read (the other three writers stand
  on the same requireListingCaller); the payout-policy page's canEdit is read from the action, not rendered; no live readback.`)
  console.log(`\n${failed === 0 ? "✓" : "✗"} wave159-f1-guard: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
