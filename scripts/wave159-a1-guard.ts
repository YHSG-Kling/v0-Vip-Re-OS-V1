#!/usr/bin/env tsx
/**
 * scripts/wave159-a1-guard.ts — WAVE 159 · LANE 159A1: the brokerage's books, commissions and payouts held to ONE reach rule.
 *
 * Reach audit §7.1 item 6 (the brokerage-net disclosure) and §7.2 (money), report Q33 ("authorized finance leaders see tenant-wide
 * books with office drilldown; owners tenant wide, brokers per location"), CLAUDE.md §5 ("never the business's net to every agent";
 * an agent sees their own commission, a team lead their teams'). The doors were gated by "is this seat on the finance roster?" — a
 * list of user types, not a reach — or by nothing at all. They now ask lane 159A0's rule (lib/auth/agent-work-oversight.ts) through
 * lib/kernel/financial.ts assertBooksReach / resolveBooksListScope: no second resolver.
 *
 * DRIVES THE REAL MODULES over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159A1_ROOT (default: this tree)
 * so the same file run against the pre-wave tree shows which cases were red there. The world: 2 tenants × 2 offices × 2 teams; seats
 * owner (a recorded tenant leadership grant), office-1 broker, office-2 broker admin, two team leads, three agents, compliance officer,
 * isa, coordinator, vendor, contact — and the other tenant's owner. Every figure is distinct, so a leaked office's money is found by
 * its digits (scripts/figure-absence.ts). Every negative has a positive control beside it. No clock, no random id, no sleep.
 *
 * §8 drives the session doors of the expense ledger (app/actions/financials.ts logScopedExpense and the receipt review doors over
 * lib/documents/receipt-intake.ts) and of vendor money (app/actions/vendor-payments.ts submitVendorInvoice, markVendorChargePaid,
 * markInvoicePaid, getVendorEarningsSummary, createVendorInvoice) through the real act-as seam (lib/platform/acting-context.ts).
 *
 * §12 (the resume, gate G159-19 and owner canaries 3, 23, 24, 32, 33, 34, 35) drives the owner rulings: OC-2 an office broker opens
 * only their office's billing (app/actions/billing.ts); OC-13 a buyer's or seller's agreement names the LOCATION brokerage on the
 * draft, the record, the ledger, the listing form and the rendered signing card; OC-10 vendor earnings at the sponsoring office
 * (app/actions/vendor-payments.ts, the billing page, the invitation that records the sponsor); OC-11 the outside accountant's
 * statement only on a recorded, confirmed, revocable share (lib/kernel/financial.ts, the tenant policy store, the action ledger) —
 * and, preserved with one driven transition each, the payer-cancellation conversion offer, brokerage→team→agent vs direct payout,
 * commission and referral holds, the closing-gift setting and the manual reminder at the final walkthrough. The m1365 packet's
 * columns are run both ways: present (as after the owner applies it) and absent (today's live schema — a read naming one gets
 * 42703, and a write naming one is refused whole with PGRST204, as PostgREST answers each).
 *
 * §13–§15 drive three review findings: R2E-01 the vendor's paid tenant-wide contact door (app/actions/vendor-contact-access.ts,
 * lib/vendor/assignment-access.ts) opens only on the gated writer's action-ledger record, never on a vendors column the vendor can
 * write; R2E-06 who may set that level, and how far (lib/vendors/vendor-scope.ts assertVendorAccessLevelReach — the sponsoring-
 * office rule); R2A-02 the commission kernel's cap (lib/kernel/financial.ts createCommissionRecord) and the CDA's capped verdict
 * decided on the position derived from what finance posted (lib/commission/cap-resolver.ts deriveCapPosition), never on
 * agent_cap_tracking alone, which the agent and their team lead can write.
 *
 * Stubbed (counted, never a product edit): server-only; lib/supabase/service (the in-memory client, creations counted);
 * lib/supabase/server (the same client + the session user); lib/identity/get-agent-context (the session's seat); lib/kernel/emit and
 * lib/kernel/notification-engine (no fan-out); lib/teams/team-scope leadsAgentsTeam (answered from teams.team_lead_id +
 * agents.team_id, as test:wave159-a0 answers it); next/cache; lib/stripe, lib/providers/payment, lib/ai/models and
 * lib/providers/dispatch (refusing seats, each reach counted and asserted zero). fetch throws. SIMULATED: no live database, no row
 * security, no CHECK.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a1-guard.ts
 * Red at base:  W159A1_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a1-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { mentionsFigure, figureFinderControl } from "./figure-absence"
import { memSupabase, type MemClient, type MemOptions, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159A1_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 60)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const quiet = async <T,>(f: () => Promise<T>): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { success: false, __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__A1 = { mem: null as MemClient | null, refuse: null as string | null, svcCalls: 0, user: null as Row | null, session: null as Row | null, fetches: 0, providers: 0 }
G.__A1.db = () => {
  const m = G.__A1.mem as MemClient
  const table = G.__A1.refuse as string | null
  // §12: a read the fake cannot project (nested embeds) is answered with ONE fixed row per table (G.__A1.fixed).
  const fixed = (G.__A1.fixed ?? null) as Record<string, Row> | null
  // §12: TODAY'S LIVE WRITE ANSWER. PostgREST refuses a whole INSERT / UPDATE / UPSERT that names an absent column with PGRST204
  // (CLAUDE.md §3), where the fake answers 42703. With G.__A1.pgrst204 set ({ table: [columns] }) such a write is answered as
  // PostgREST answers it, and counted; reads still reach the fake (42703, as a read naming the column gets).
  const absentOnWrite = (G.__A1.pgrst204 ?? null) as Record<string, string[]> | null
  if (!table && !fixed && !absentOnWrite) return m
  const answer = (res: { data: unknown; error: unknown }): any => {
    const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (ok: (v: unknown) => unknown) => ok(res) : k === "maybeSingle" || k === "single" ? async () => res : () => chain), apply: () => chain })
    return chain
  }
  const refusal = answer({ data: null, error: { message: "permission denied (fixture)", code: "42501" } })
  const liveWrites = (tb: string, builder: any): any => {
    const cols = absentOnWrite?.[tb]
    if (!cols) return builder
    return new Proxy(builder, { get: (b, k) => {
      if (k !== "insert" && k !== "update" && k !== "upsert") { const v = b[k]; return typeof v === "function" ? v.bind(b) : v }
      return (payload: Row | Row[], ...rest: unknown[]) => {
        const hit = (Array.isArray(payload) ? payload : [payload]).flatMap((r) => Object.keys(r ?? {})).find((c) => cols.includes(c))
        if (!hit) return b[k](payload, ...rest)
        G.__A1.pgrst204Hits = (G.__A1.pgrst204Hits ?? 0) + 1
        return answer({ data: null, error: { message: `Could not find the '${hit}' column of '${tb}' in the schema cache`, code: "PGRST204" } })
      }
    } })
  }
  return new Proxy(m as any, { get: (t, k) => (k === "from" ? (tb: string) => (tb === table ? refusal : fixed && fixed[tb] ? answer({ data: fixed[tb], error: null }) : liveWrites(tb, t.from(tb))) : t[k]) })
}
const S = "globalThis.__A1"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}",
  "@/lib/supabase/service": `export function createServiceClient(){ ${S}.svcCalls++; return ${S}.db() }`,
  "@/lib/supabase/server": `export async function createClient(){ const s = ${S}.db(); return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ const s = ${S}.session; if (!s) throw new Error('no session'); return { ...s } }; export async function requireSessionAgentId(){ const s = ${S}.session; return s && s.agentId ? { ok: true, agentId: s.agentId, brokerageId: s.brokerageId, userId: ${S}.user?.id } : { ok: false, error: 'no agent' } }`,
  "@/lib/kernel/emit": "export function isKernelEventValue(){ return true }; export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  // §8's vendor and expense files import a payment rail, Stripe, a model router and the mail dispatcher: each is a counted seam
  // that REFUSES, so a door that reached one would show it (G.__A1.providers) rather than spend.
  "@/lib/stripe": `export const stripe = new Proxy({}, { get() { ${S}.providers++; throw new Error('stripe is a seam in the 159A1 guard') } })`,
  "@/lib/providers/payment": `const no = async () => { ${S}.providers++; return { success: false, error: 'payment seam' } }; export const createTransfer = no; export const createCheckoutSession = no; export const retrieveCheckoutSession = no; export const findTransferForPayout = async () => ({ ok: false })`,
  "@/lib/ai/models": `const no = async () => { ${S}.providers++; throw new Error('model seam') }; export const generateTextRouted = no; export const generateObjectRouted = no`,
  "@/lib/providers/dispatch": `export const dispatchEmail = async () => { ${S}.providers++; return { success: false, error: 'mail seam' } }`,
  // §11's buyer-agreement doors resolve an e-sign provider before a send: a counted seam that refuses.
  "@/lib/integrations/resolve-esign-provider": `export async function resolveESignProviderForActor(){ ${S}.providers++; throw new Error('e-sign seam') }`,
}
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "STRIPE_SECRET_KEY", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) delete process.env[k]
G.fetch = async () => { G.__A1.fetches++; throw new Error("no network in the 159A1 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors; fatal to nothing */ })
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  // tsconfig paths: "@/components/*" is "./app/components/*" (tried first), then "@/*" is "./*".
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    // A .tsx target is handed on as a file URL so the TypeScript loader resolves (and therefore compiles) it — Node's own
    // type stripping, which loads the aliased .ts files, does not take .tsx (§12 renders the buyer's signing card).
    if (a && a.endsWith(".tsx")) return next(pathToFileURL(a).href, ctx)
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }

// ── the world: 2 tenants × 2 offices × 2 teams (fixed uuid-shaped ids, distinct figures) ────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LB2 = id("2", 4)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6)
const U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_AGA3 = id("a", 9), U_COA = id("a", 10), U_ISAA = id("a", 11), U_TCA = id("a", 12), U_VENA = id("a", 13), U_CONA = id("a", 14)
const U_OWNB = id("b", 1), U_AGB1 = id("b", 4), U_COB = id("b", 5)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA3 = id("c", 5), AGA_BRK1 = id("c", 6), AGB1 = id("c", 7)
const DA1 = id("d", 1), DA2 = id("d", 2), DB1 = id("d", 7)
// commissions: pending / approved / paid / disputed per office, and tenant B's.
const CM1P = id("5", 1), CM2P = id("5", 2), CM1A = id("5", 3), CM2A = id("5", 4), CM1PAID = id("5", 5), CM2PAID = id("5", 6), CM1D = id("5", 7), CM2D = id("5", 8), CMB = id("5", 9)
// distribution lines: an agent line per office, a team's own line per team, a residual per office, tenant B's.
const DL1 = id("6", 1), DL2 = id("6", 2), DLT1 = id("6", 3), DLT2 = id("6", 4), RL1 = id("6", 5), RL2 = id("6", 6), DLB = id("6", 7)
const CAP1 = id("7", 1), CAP2 = id("7", 2), CAPB = id("7", 3)

// The figures: office 1 (agents 1 and 3), office 2 (agent 2), tenant B — every number distinct.
const EARN: Array<[string, string, number, number, number, number]> = [
  // agent, brokerage, mtd gross, mtd agent net, ytd gross, ytd agent net
  [AGA1, BA, 11111, 7777, 111111, 77777], [AGA3, BA, 3333, 2222, 33333, 22222], [AGA2, BA, 54321, 43210, 543210, 432101], [AGB1, BB, 98765, 12345, 987654, 123456],
]
const OFFICE1 = { mtdGross: 14444, mtdSplits: 9999, ytdGross: 144444, ytdSplits: 99999, ytdNet: 44445 }
const TENANT_A = { mtdGross: 68765, mtdSplits: 53209, ytdGross: 687654, ytdSplits: 532100, ytdNet: 155554 }
const OFFICE2_FIGURES = ["543210", "543,210", "432101", "432,101", "111109", "111,109", "54321", "54,321"]
const TENANT_B_FIGURES = ["987654", "987,654", "98765", "98,765", "123456", "123,456"]

function world(opts: MemOptions = {}): MemClient {
  const usr = (uid: string, b: string, t: string, email: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, email, deleted_at: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const deal = (did: string, b: string, agent_id: string | null): Row => ({ id: did, brokerage_id: b, agent_id, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status: "active", stage: "UNDER_CONTRACT", deleted_at: null })
  const cm = (cid: string, b: string, agent_id: string, transaction_id: string, status: string, extra: Row = {}): Row =>
    ({ id: cid, brokerage_id: b, agent_id, transaction_id, status, gross_commission: 10000, agent_split_percent: 70, agent_commission: 7000, close_date: "2026-03-01", ...extra })
  const paid = { paid_at: "2026-03-05T00:00:00.000Z", payment_initiated_at: "2026-03-04T00:00:00.000Z", payment_method: "check" }
  const line = (lid: string, b: string, agent_id: string | null, team_id: string | null, commission_id: string | null, distribution_type = "agent"): Row =>
    ({ id: lid, brokerage_id: b, transaction_id: b === BA ? (agent_id === AGA2 || team_id === TA2 ? DA2 : DA1) : DB1, commission_id, agent_id, team_id, distribution_type, status: "pending", entry_type: "entry", calculated_amount: 7000, paid_at: null, voided_at: null, cap_status: null, source_of_funds: null, rule_id: null })
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location" }, { id: BB, plan_tier: "multi_location" }],
    locations: [
      { id: LA1, brokerage_id: BA, name: "Harbor Office", status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, name: "Summit Office", status: "active", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, name: "Bayview Office", status: "active", managing_broker_user_id: null }, { id: LB2, brokerage_id: BB, name: "Ridge Office", status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null },
    ],
    users: [
      usr(U_OWNA, BA, "broker_owner", "owner@harbor.test"), usr(U_BRKA1, BA, "broker", "broker1@harbor.test", LA1), usr(U_BRKA2, BA, "broker_admin", "broker2@harbor.test", LA2),
      usr(U_LEADA1, BA, "team_lead", "lead1@harbor.test"), usr(U_LEADA2, BA, "team_lead", "lead2@harbor.test"),
      usr(U_AGA1, BA, "agent", "agent1@harbor.test", LA1, TA1), usr(U_AGA2, BA, "agent", "agent2@harbor.test", LA2, TA2), usr(U_AGA3, BA, "agent", "agent3@harbor.test", LA1),
      usr(U_COA, BA, "compliance_officer", "compliance@harbor.test"), usr(U_ISAA, BA, "isa", "isa@harbor.test"), usr(U_TCA, BA, "tc", "tc@harbor.test"),
      usr(U_VENA, BA, "vendor", "vendor@harbor.test"), usr(U_CONA, BA, "contact", "client@harbor.test"),
      usr(U_OWNB, BB, "broker_owner", "owner@bayview.test"), usr(U_AGB1, BB, "agent", "agent@bayview.test", LB1, TB1), usr(U_COB, BB, "compliance_officer", "compliance@bayview.test"),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2),
      ag(AGA3, U_AGA3, BA, null, LA1), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1),
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [],
    transactions: [deal(DA1, BA, AGA1), deal(DA2, BA, AGA2), deal(DB1, BB, AGB1)],
    agent_earnings: EARN.flatMap(([agent_id, brokerage_id, mg, mn, yg, yn], i) => [
      { id: id("8", i * 2 + 1), agent_id, brokerage_id, period_type: "mtd", gross_commission: mg, agent_net: mn },
      { id: id("8", i * 2 + 2), agent_id, brokerage_id, period_type: "ytd", gross_commission: yg, agent_net: yn },
    ]),
    agent_commissions: [
      cm(CM1P, BA, AGA1, DA1, "pending"), cm(CM2P, BA, AGA2, DA2, "pending"), cm(CM1A, BA, AGA1, DA1, "approved"), cm(CM2A, BA, AGA2, DA2, "approved"),
      cm(CM1PAID, BA, AGA1, DA1, "paid", paid), cm(CM2PAID, BA, AGA2, DA2, "paid", paid),
      cm(CM1D, BA, AGA1, DA1, "disputed", { dispute_reason: "split looks wrong", disputed_at: "2026-03-02T00:00:00.000Z" }), cm(CM2D, BA, AGA2, DA2, "disputed", { dispute_reason: "fee looks wrong", disputed_at: "2026-03-03T00:00:00.000Z" }),
      cm(CMB, BB, AGB1, DB1, "approved"),
    ],
    commission_distributions: [
      line(DL1, BA, AGA1, TA1, CM1A), line(DL2, BA, AGA2, TA2, CM2A), line(DLT1, BA, null, TA1, CM1A, "team_member"), line(DLT2, BA, null, TA2, CM2A, "team_member"),
      line(RL1, BA, AGA1, null, CM1A, "residual"), line(RL2, BA, AGA2, null, CM2A, "residual"), line(DLB, BB, AGB1, TB1, CMB),
    ],
    agent_cap_tracking: [
      { id: CAP1, brokerage_id: BA, agent_id: AGA1, cap_amount: 20000, cap_paid_to_date: 5000, is_capped: false, anniversary_start: "2026-01-01", anniversary_end: "2026-12-31" },
      { id: CAP2, brokerage_id: BA, agent_id: AGA2, cap_amount: 20000, cap_paid_to_date: 6000, is_capped: false, anniversary_start: "2026-01-01", anniversary_end: "2026-12-31" },
      { id: CAPB, brokerage_id: BB, agent_id: AGB1, cap_amount: 20000, cap_paid_to_date: 7000, is_capped: false, anniversary_start: "2026-01-01", anniversary_end: "2026-12-31" },
    ],
    email_queue: [], commission_splits: [], activities: [], agent_action_ledger: [],
  }, { uuidIds: true, ...opts })
}
const fresh = (opts: MemOptions = {}) => { G.__A1.pgrst204 = null; G.__A1.pgrst204Hits = 0; G.__A1.mem = world(opts); return G.__A1.mem as MemClient }
fresh()
const T = (t: string): Row[] => ((G.__A1.mem as MemClient).tables[t] ?? []) as Row[]
const withRefused = async <R,>(table: string, f: () => Promise<R>): Promise<R> => { G.__A1.refuse = table; try { return await f() } finally { G.__A1.refuse = null } }
/** Mutations since `from` that changed a row — every table except the action ledger (a refusal's evidence row is allowed). */
const moneyWrites = (from: number) => (G.__A1.mem as MemClient).writes.slice(from).filter((w) => w.table !== "agent_action_ledger" && w.matched > 0)
const mark = () => (G.__A1.mem as MemClient).writes.length

type Ctx = { userId: string; agentId: string | null; brokerageId: string; userType: string; isTenantPrincipal?: boolean }
const OWN: Ctx = { userId: U_OWNA, agentId: null, brokerageId: BA, userType: "broker_owner", isTenantPrincipal: false }
const BRK1: Ctx = { userId: U_BRKA1, agentId: AGA_BRK1, brokerageId: BA, userType: "broker", isTenantPrincipal: false }
const BRK2: Ctx = { userId: U_BRKA2, agentId: null, brokerageId: BA, userType: "broker_admin", isTenantPrincipal: false }
const LEAD1: Ctx = { userId: U_LEADA1, agentId: AGA_L1, brokerageId: BA, userType: "team_lead", isTenantPrincipal: false }
const AG1: Ctx = { userId: U_AGA1, agentId: AGA1, brokerageId: BA, userType: "agent", isTenantPrincipal: false }
const AG2: Ctx = { userId: U_AGA2, agentId: AGA2, brokerageId: BA, userType: "agent", isTenantPrincipal: false }
const CO: Ctx = { userId: U_COA, agentId: null, brokerageId: BA, userType: "compliance_officer", isTenantPrincipal: false }
const ISA: Ctx = { userId: U_ISAA, agentId: null, brokerageId: BA, userType: "isa", isTenantPrincipal: false }
const VEN: Ctx = { userId: U_VENA, agentId: null, brokerageId: BA, userType: "vendor", isTenantPrincipal: false }
const CON: Ctx = { userId: U_CONA, agentId: null, brokerageId: BA, userType: "contact", isTenantPrincipal: false }
const OWNB: Ctx = { userId: U_OWNB, agentId: null, brokerageId: BB, userType: "broker_owner", isTenantPrincipal: false }

const OFFICE_REFUSAL = /office outside your assignment/
const TEAM_REFUSAL = /team outside your reach|another team/
const TENANT_REFUSAL = /not found|not your brokerage|not in your brokerage/i
const ids = (rows: unknown) => (Array.isArray(rows) ? (rows as Row[]).map((r) => String(r.id)).sort() : [])
const sameSet = (a: string[], b: string[]) => a.length === b.length && b.every((x) => a.includes(x))
const blob = (x: unknown) => JSON.stringify(x ?? null)

async function main() {
  console.log(`\nwave159-a1-guard — the books' reach (modules from ${AT_BASE ? ROOT : "this tree"})`)
  check("POSITIVE CONTROL — the figure finder sees a figure in the data and not inside an id or a clock reading (scripts/figure-absence.ts)", figureFinderControl())
  const F = await load("lib/kernel/financial.ts")
  const A = await load("app/actions/financial-kernel.ts")
  check("the kernel and its action file load", !F.__err && !A.__err, { F: F.__err, A: A.__err })
  const call = async (name: string, input: Row): Promise<any> => (typeof F[name] === "function" ? quiet(() => F[name](input)) : { success: false, __absent: name })

  // ═══ §1 — THE BROKERAGE-NET DISCLOSURE (reach audit §7.1 item 6) ═══════════════════════════════════════════════════════════
  section("§1 · T01–T07 — loadBrokerageFinancialSummary: the books to the finance tier and the compliance officer, office-filtered for an office broker")
  {
    fresh()
    const refusedSeats: Array<[string, Ctx]> = [["agent", AG1], ["team lead", LEAD1], ["isa", ISA], ["vendor", VEN], ["contact", CON], ["coordinator", { ...AG1, userId: U_TCA, agentId: null, userType: "tc" }]]
    const out: Record<string, any> = {}
    let leaked = false, reachedDb = 0
    for (const [label, ctx] of refusedSeats) {
      const before = G.__A1.svcCalls
      out[label] = await call("loadBrokerageFinancialSummary", { ctx, brokerageId: BA })
      reachedDb += G.__A1.svcCalls - before
      if (out[label]?.success === true || mentionsFigure(blob(out[label]), "155554") || mentionsFigure(blob(out[label]), "687654")) leaked = true
    }
    check("T01 NEGATIVE (the finding; RED AT BASE) — an agent, a team lead, the isa, a vendor, a contact and a coordinator are REFUSED the brokerage's gross / splits / NET, in words, before the service client is created; no tenant figure is in what they receive",
      !leaked && Object.values(out).every((r: any) => r?.success === false && /finance admins and its compliance officer/.test(String(r.error))) && reachedDb === 0, { out, reachedDb })
    const own = await call("loadBrokerageFinancialSummary", { ctx: OWN, brokerageId: BA })
    const d = own?.data ?? {}
    check("T02 POSITIVE — the owner (recorded tenant leadership grant): the WHOLE tenant's figures (MTD/YTD gross, agent splits, NET = gross − splits), every agent and team, labelled 'The whole brokerage'",
      own?.success === true && d.ytdGrossIncome === TENANT_A.ytdGross && d.ytdAgentSplits === TENANT_A.ytdSplits && d.ytdBrokerageNet === TENANT_A.ytdNet && d.mtdGrossIncome === TENANT_A.mtdGross
      && d.mtdAgentSplits === TENANT_A.mtdSplits && d.agentCount === 6 && d.teamCount === 2 && d.scopeLabel === "The whole brokerage", d)
    const offices = (d.offices ?? []) as Row[]
    const harbor = offices.find((o) => o.officeName === "Harbor Office"), summit = offices.find((o) => o.officeName === "Summit Office")
    check("T02 POSITIVE — …tagged by office (Q33 'office drilldown'): Harbor Office's YTD gross / splits / net and Summit Office's, each its own agents' only, and the slices add up to the tenant",
      !!harbor && !!summit && harbor.ytdGrossIncome === OFFICE1.ytdGross && harbor.ytdBrokerageNet === OFFICE1.ytdNet && harbor.agentCount === 4 && summit.ytdGrossIncome === 543210 && summit.agentCount === 2
      && offices.reduce((s, o) => s + Number(o.ytdGrossIncome), 0) === TENANT_A.ytdGross && !mentionsFigure(blob(d), "987654"), offices)
    const brk = await call("loadBrokerageFinancialSummary", { ctx: BRK1, brokerageId: BA })
    const b = brk?.data ?? {}
    check("T03 POSITIVE — the office-1 broker: office 1's figures only (gross, splits, net, its 4 agents, its team), labelled 'Your office', one office slice",
      brk?.success === true && b.ytdGrossIncome === OFFICE1.ytdGross && b.ytdAgentSplits === OFFICE1.ytdSplits && b.ytdBrokerageNet === OFFICE1.ytdNet && b.mtdGrossIncome === OFFICE1.mtdGross
      && b.agentCount === 4 && b.teamCount === 1 && b.scopeLabel === "Your office" && (b.offices ?? []).length === 1 && b.offices[0].officeName === "Harbor Office", b)
    check("T03 NEGATIVE (RED AT BASE) — no office-2 figure and no tenant-wide total is anywhere in what the office-1 broker receives",
      brk?.success === true && !OFFICE2_FIGURES.some((f) => mentionsFigure(blob(b), f)) && !mentionsFigure(blob(b), String(TENANT_A.ytdGross)), b)
    const co = await call("loadBrokerageFinancialSummary", { ctx: CO, brokerageId: BA })
    check("T04 POSITIVE — the compliance officer READS the whole tenant's books (m467), labelled read only",
      co?.success === true && co.data.ytdGrossIncome === TENANT_A.ytdGross && co.data.scopeLabel === "The whole brokerage (read only)", co?.data ?? co)
    const forged = await call("loadBrokerageFinancialSummary", { ctx: OWNB, brokerageId: BA })
    const ownB = await call("loadBrokerageFinancialSummary", { ctx: OWNB, brokerageId: BB })
    check("T05 NEGATIVE (cross-tenant, RED AT BASE) — tenant B's owner naming tenant A's id is refused, never substituted; POSITIVE CONTROL: their own summary holds tenant B's figures and none of tenant A's",
      forged?.success === false && /not your brokerage's books/.test(String(forged.error)) && !mentionsFigure(blob(forged), "687654")
      && ownB?.success === true && ownB.data.ytdGrossIncome === 987654 && !mentionsFigure(blob(ownB.data), "543210") && !mentionsFigure(blob(ownB.data), "111111"), { forged, ownB: ownB?.data })
    const blind = { earnings: await withRefused("agent_earnings", () => call("loadBrokerageFinancialSummary", { ctx: OWN, brokerageId: BA })), roster: await withRefused("agents", () => call("loadBrokerageFinancialSummary", { ctx: OWN, brokerageId: BA })) }
    check("T06 NEGATIVE (fail closed, RED AT BASE) — a refused read of the earnings or the roster is an error in words, never a summary of zeros (POSITIVE CONTROL: T02 on a readable database)",
      Object.values(blind).every((r: any) => r?.success === false && typeof r.error === "string" && !("data" in r && r.data)), blind)
    // The export carries the same reach: the office broker's CSV holds office 1's rows only; the owner's holds both offices.
    const exOwn = await call("exportFinancialReport", { ctx: OWN, brokerageId: BA, format: "csv", reportType: "summary" })
    const exBrk = await call("exportFinancialReport", { ctx: BRK1, brokerageId: BA, format: "csv", reportType: "summary" })
    const exAg = await call("exportFinancialReport", { ctx: AG1, brokerageId: BA, format: "csv", reportType: "summary" })
    const csv = (r: any) => { const u = String(r?.data?.fileUrl ?? ""); const i = u.indexOf("base64,"); return i < 0 ? "" : Buffer.from(u.slice(i + 7), "base64").toString("utf8") }
    check("T07 POSITIVE — the owner's export is office-tagged (a 'Covers' row and both offices' YTD rows)",
      exOwn?.success === true && /Covers/.test(csv(exOwn)) && /Harbor Office/.test(csv(exOwn)) && /Summit Office/.test(csv(exOwn)), csv(exOwn).slice(0, 400))
    check("T07 NEGATIVE (RED AT BASE) — the office-1 broker's export is office-filtered: Harbor Office only, no Summit Office row and no office-2 figure; an agent's export is refused",
      exBrk?.success === true && /Harbor Office/.test(csv(exBrk)) && !/Summit Office/.test(csv(exBrk)) && !OFFICE2_FIGURES.some((f) => mentionsFigure(csv(exBrk), f)) && exAg?.success === false, { brk: csv(exBrk).slice(0, 400), ag: exAg })
  }

  // ═══ §2 — LISTS: the queue, the distributions, the dispute queue ════════════════════════════════════════════════════════════
  section("§2 · T08–T11 — the commission queue, the distributions and the dispute queue are the seat's reach of the books")
  {
    fresh()
    const q = async (ctx: Ctx, statusFilter?: string[]) => call("loadCommissionQueue", { ctx, brokerageId: ctx.brokerageId, statusFilter })
    const all = ["pending", "approved", "paid", "disputed"]
    const r = { ag1: await q(AG1, all), brk1: await q(BRK1, all), own: await q(OWN, all), co: await q(CO, all), lead1: await q(LEAD1, all), ven: await q(VEN, all), ownB: await q(OWNB, all), forged: await call("loadCommissionQueue", { ctx: OWNB, brokerageId: BA, statusFilter: all }) }
    const office1 = [CM1P, CM1A, CM1PAID, CM1D], tenantA = [CM1P, CM2P, CM1A, CM2A, CM1PAID, CM2PAID, CM1D, CM2D]
    check("T08 POSITIVE — the queue: an agent sees their OWN commissions; the team-1 lead their team's; the office-1 broker office 1's; the owner and the compliance officer the tenant's; tenant B's owner tenant B's",
      sameSet(ids(r.ag1.data), office1) && sameSet(ids(r.lead1.data), office1) && sameSet(ids(r.brk1.data), office1) && sameSet(ids(r.own.data), tenantA) && sameSet(ids(r.co.data), tenantA) && sameSet(ids(r.ownB.data), [CMB]),
      Object.fromEntries(Object.entries(r).map(([k, v]: [string, any]) => [k, v?.success === false ? v.error : ids(v?.data).length])))
    check("T08 NEGATIVE (RED AT BASE) — the queue: agent 1 never sees agent 2's commission (CLAUDE.md §5), the office-1 broker never office 2's; a vendor is refused in words; tenant B's owner naming tenant A is refused",
      !ids(r.ag1.data).includes(CM2P) && !ids(r.brk1.data).includes(CM2A) && r.ven?.success === false && /does not see commission records/.test(String(r.ven.error)) && r.forged?.success === false, { ag1: ids(r.ag1.data), brk1: ids(r.brk1.data), ven: r.ven, forged: r.forged })
    const dist = async (ctx: Ctx, agentId?: string) => call("loadCommissionDistributions", { ctx, brokerageId: ctx.brokerageId, agentId })
    const dd = { ag1: await dist(AG1), ag1Names2: await dist(AG1, AGA2), lead1: await dist(LEAD1), brk1: await dist(BRK1), brk1Names2: await dist(BRK1, AGA2), own: await dist(OWN), ownNames2: await dist(OWN, AGA2) }
    check("T09 POSITIVE — distributions: agent 1 their own lines; the team-1 lead team 1's lines INCLUDING the team's own line (judged by its team); the office-1 broker office 1's; the owner every line of the tenant, and agent 2's when naming them",
      sameSet(ids(dd.ag1.data), [DL1, RL1]) && sameSet(ids(dd.lead1.data), [DL1, RL1, DLT1]) && sameSet(ids(dd.brk1.data), [DL1, RL1, DLT1]) && sameSet(ids(dd.own.data), [DL1, DL2, DLT1, DLT2, RL1, RL2]) && sameSet(ids(dd.ownNames2.data), [DL2, RL2]),
      Object.fromEntries(Object.entries(dd).map(([k, v]: [string, any]) => [k, v?.success === false ? v.error : ids(v?.data)])))
    check("T09 NEGATIVE (RED AT BASE) — distributions: agent 1 naming agent 2 is refused (another agent's private payout); the office-1 broker naming an office-2 agent is refused; team 2's own line is in nobody's list but the tenant's",
      dd.ag1Names2?.success === false && dd.brk1Names2?.success === false && OFFICE_REFUSAL.test(String(dd.brk1Names2.error)) && !ids(dd.lead1.data).includes(DLT2) && !ids(dd.brk1.data).includes(DLT2), { ag1Names2: dd.ag1Names2, brk1Names2: dd.brk1Names2 })
    // The action wrapper's dispute queue (a "use server" export: the session seat from the stubbed session).
    const asSession = (ctx: Ctx) => { G.__A1.user = { id: ctx.userId }; G.__A1.session = { agentId: ctx.agentId, brokerageId: ctx.brokerageId, role: ctx.userType } }
    asSession(BRK1); const dq1 = typeof A.loadCommissionDisputesAction === "function" ? await quiet(() => A.loadCommissionDisputesAction()) : { success: false }
    asSession(OWN); const dqo = typeof A.loadCommissionDisputesAction === "function" ? await quiet(() => A.loadCommissionDisputesAction()) : { success: false }
    asSession(AG1); const dqa = typeof A.loadCommissionDisputesAction === "function" ? await quiet(() => A.loadCommissionDisputesAction()) : { success: false }
    check("T10 POSITIVE — loadCommissionDisputesAction: the owner's queue holds both offices' disputes", sameSet(ids(dqo?.disputes), [CM1D, CM2D]), dqo)
    check("T10 NEGATIVE (RED AT BASE) — loadCommissionDisputesAction: the office-1 broker's queue holds office 1's dispute only; an agent is refused",
      sameSet(ids(dq1?.disputes), [CM1D]) && dqa?.success === false, { dq1: ids(dq1?.disputes), dqa })
    // The payout review queue (PR #52 review, 2026-12-12): it listed every open commission exception in the tenant to an
    // office-scoped broker. Two closed deals with no commission recorded — one per office — each with its open exception task.
    {
      const t = (G.__A1.mem as MemClient).tables
      const DX1 = id("e", 91), DX2 = id("e", 92)
      const closedDeal = (did: string, agent_id: string, where: string): Row => ({ id: did, brokerage_id: BA, agent_id, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status: "closed", stage: "CLOSED", close_date: "2026-02-01", deleted_at: null, commission_percentage: null, commission_final_source: null, listing_id: null, buyer_contact_id: null, property_address: where })
      t.transactions.push(closedDeal(DX1, AGA1, "1 Harbor Lane"), closedDeal(DX2, AGA2, "2 Summit Road"))
      for (const tb of ["commission_calculations", "closing_disclosure_agreement", "referrals", "commission_adjustments", "transaction_documents"]) t[tb] ??= []
      t.transaction_tasks = [DX1, DX2].map((tx, i) => ({ id: id("e", 95 + i), brokerage_id: BA, transaction_id: tx, category: "commission_exception", status: "pending", due_date: "2026-02-08", created_at: `2026-02-0${2 + i}T00:00:00.000Z` }))
      const xq = async (ctx: Ctx) => { asSession(ctx); return typeof A.getCommissionExceptionAction === "function" ? await quiet(() => A.getCommissionExceptionAction()) : { success: false } }
      const xo = await xq(OWN), x1 = await xq(BRK1), xa = await xq(AG1)
      const deals = (r: any) => ((r?.exceptions ?? []) as Row[]).map((e) => e.transactionId)
      check("T10b POSITIVE — getCommissionExceptionAction (the payout review queue): the owner's queue holds both offices' open exceptions",
        xo?.success === true && sameSet(deals(xo), [DX1, DX2]), { xo: xo?.success === false ? xo.error : deals(xo) })
      check("T10b NEGATIVE (RED AT BASE) — the payout review queue: the office-1 broker's queue holds office 1's exception only, never office 2's deal or address; an agent is refused",
        x1?.success === true && sameSet(deals(x1), [DX1]) && !/Summit Road/.test(blob(x1)) && xa?.success === false, { x1: x1?.success === false ? x1.error : deals(x1), xa })
    }
    // authorizeAgentScope — the three agent-money read actions share it.
    asSession(BRK1); const s12 = await quiet(() => A.loadAgentFinancialSummaryAction({ agentId: AGA2 })); const s11 = await quiet(() => A.loadAgentFinancialSummaryAction({ agentId: AGA1 }))
    asSession(OWN); const so2 = await quiet(() => A.loadAgentFinancialSummaryAction({ agentId: AGA2 }))
    asSession(AG1); const sa2 = await quiet(() => A.loadAgentFinancialSummaryAction({ agentId: AGA2 })); const sa1 = await quiet(() => A.loadAgentFinancialSummaryAction({ agentId: AGA1 }))
    check("T11 POSITIVE — one agent's financials: the office-1 broker reads an office-1 agent's, the owner an office-2 agent's, an agent their own",
      s11?.success !== false || !OFFICE_REFUSAL.test(String(s11?.error)), { s11 })
    check("T11 POSITIVE — …(each passes the scope gate: none is refused by reach)", [s11, so2, sa1].every((x: any) => !/Forbidden|outside your|not in your brokerage/.test(String(x?.error ?? ""))), { s11, so2, sa1 })
    check("T11 NEGATIVE (RED AT BASE) — the office-1 broker naming an office-2 agent is refused by reach; CONTROL: an agent naming another agent is refused (as at base)",
      s12?.success === false && OFFICE_REFUSAL.test(String(s12.error)) && sa2?.success === false, { s12, sa2 })
  }

  // ═══ §3 — WRITES ON ONE MONEY RECORD ══════════════════════════════════════════════════════════════════════════════════════════
  section("§3 · T12–T24 — every write on one commission or line asks the record's reach, before any write")
  type Case = { t: string; door: string; input: (ctx: Ctx, rec: string) => Row; out2: string; in1: string; label: string; teamLine?: boolean }
  const cases: Case[] = [
    { t: "T12", door: "markCommissionApproved", label: "approve a pending commission", in1: CM1P, out2: CM2P, input: (ctx, rec) => ({ ctx, commissionId: rec, brokerageId: ctx.brokerageId, approvedBy: ctx.userId }) },
    { t: "T13", door: "markCommissionPaid", label: "mark an approved commission paid", in1: CM1A, out2: CM2A, input: (ctx, rec) => ({ ctx, commissionId: rec, brokerageId: ctx.brokerageId, method: "check", advanceReason: "paid ahead of the deposit (fixture)" }) },
    { t: "T14", door: "initiateCommissionPayout", label: "initiate a payout", in1: CM1PAID, out2: CM2PAID, input: (ctx, rec) => ({ ctx, commissionId: rec, brokerageId: ctx.brokerageId, method: "check" }) },
    { t: "T15", door: "attestCommissionReceived", label: "attest receipt on the agent's behalf", in1: CM1PAID, out2: CM2PAID, input: (ctx, rec) => ({ ctx, commissionId: rec, brokerageId: ctx.brokerageId, attestation: { amount: 7000, receivedAt: "2026-03-06", payer: "Harbor title", method: "check" } }) },
    { t: "T16", door: "reconcileCommissionPayment", label: "reconcile a payout", in1: CM1PAID, out2: CM2PAID, input: (ctx, rec) => ({ ctx, commissionId: rec, brokerageId: ctx.brokerageId, via: "manual", reference: "statement 12" }) },
    { t: "T17", door: "markCommissionDisputed", label: "dispute a commission on the agent's behalf", in1: CM1A, out2: CM2A, input: (ctx, rec) => ({ ctx, commissionId: rec, brokerageId: ctx.brokerageId, reason: "the split looks wrong" }) },
    { t: "T18", door: "resolveCommissionDispute", label: "resolve a dispute", in1: CM1D, out2: CM2D, input: (ctx, rec) => ({ ctx, commissionId: rec, brokerageId: ctx.brokerageId, resolution: "upheld", note: "checked the CDA" }) },
    { t: "T19", door: "voidCommissionDistribution", label: "void an unpaid line", in1: DL1, out2: DL2, input: (ctx, rec) => ({ ctx, distributionId: rec, reason: "entered twice" }) },
    { t: "T20", door: "correctCommissionDistribution", label: "correct a line", in1: DL1, out2: DL2, input: (ctx, rec) => ({ ctx, distributionId: rec, kind: "adjustment", correctedAmount: 6500, reason: "fee was wrong" }) },
    { t: "T21", door: "approveResidualEntry", label: "approve a residual", in1: RL1, out2: RL2, input: (ctx, rec) => ({ ctx, distributionId: rec, note: "ok" }) },
    { t: "T22", door: "voidCommissionDistribution", label: "void a TEAM's own line (no agent: judged by its team)", in1: DLT1, out2: DLT2, teamLine: true, input: (ctx, rec) => ({ ctx, distributionId: rec, reason: "entered twice" }) },
    { t: "T23", door: "correctCommissionDistribution", label: "record a returned payment on a line", in1: DL1, out2: DL2, input: (ctx, rec) => ({ ctx, distributionId: rec, kind: "reversal", reason: "the ACH came back", returnedPayment: { reference: `ret-${rec.slice(-2)}` } }) },
  ]
  for (const c of cases) {
    fresh(); let m = mark()
    const neg = await call(c.door, c.input(BRK1, c.out2)); const negWrites = moneyWrites(m)
    const refusal = c.teamLine ? /team outside your reach|office outside your assignment/ : OFFICE_REFUSAL
    check(`${c.t} NEGATIVE (RED AT BASE) — ${c.door}: the office-1 broker may not ${c.label} of office 2 — refused by reach in words, ZERO money writes`,
      neg?.success === false && refusal.test(String(neg.error)) && negWrites.length === 0, { neg, writes: negWrites.map((w) => `${w.op} ${w.table}`) })
    fresh(); m = mark()
    const pos1 = await call(c.door, c.input(BRK1, c.in1))
    fresh()
    const posOwn = await call(c.door, c.input(OWN, c.out2))
    check(`${c.t} POSITIVE — ${c.door}: the office-1 broker may ${c.label} of office 1, and the owner of office 2 (each passes the reach gate; any later refusal is the door's own rule)`,
      [pos1, posOwn].every((r: any) => r?.success === true || (!OFFICE_REFUSAL.test(String(r?.error)) && !TEAM_REFUSAL.test(String(r?.error)) && !TENANT_REFUSAL.test(String(r?.error)) && !r?.__absent && !r?.__threw)), { pos1, posOwn })
    fresh(); m = mark()
    const x = await call(c.door, { ...c.input(OWNB, c.in1), ...(c.door.includes("Distribution") || c.door === "approveResidualEntry" ? {} : { brokerageId: BA }) })
    check(`${c.t} NEGATIVE (cross-tenant) — ${c.door}: tenant B's owner naming tenant A's record is refused, ZERO money writes`,
      x?.success === false && moneyWrites(m).length === 0, { x, writes: moneyWrites(m).map((w) => `${w.op} ${w.table}`) })
  }
  {
    // Successes the positive controls above only bound: the approve and the void LAND for the seat in reach.
    fresh(); const a = await call("markCommissionApproved", { ctx: BRK1, commissionId: CM1P, brokerageId: BA, approvedBy: U_BRKA1 })
    fresh(); const v = await call("voidCommissionDistribution", { ctx: OWN, distributionId: DL2, reason: "entered twice" })
    check("T24 POSITIVE — markCommissionApproved by the office-1 broker on office 1's commission LANDS (status approved); voidCommissionDistribution by the owner on office 2's line LANDS",
      a?.success === true && v?.success === true, { a, v })
    fresh(); let m = mark()
    const agentOwn = await call("markCommissionDisputed", { ctx: AG2, commissionId: CM2A, brokerageId: BA, reason: "my split looks wrong" })
    check("T24 POSITIVE CONTROL — the owning agent still disputes their OWN commission (no reach question for one's own row)", agentOwn?.success === true, agentOwn)
    fresh(); m = mark()
    const agentOther = await call("markCommissionDisputed", { ctx: AG1, commissionId: CM2A, brokerageId: BA, reason: "their split looks wrong" })
    check("T24 NEGATIVE — another agent may not dispute agent 2's commission (as at base), ZERO writes", agentOther?.success === false && moneyWrites(m).length === 0, agentOther)
    // An ORPHANED commission (its agent id resolves in no agents row of this tenant — here, tenant B's agent): the row was read
    // pinned to the session tenant, so it is judged as money with NO agent — the tenant owner acts on it, an office broker does not.
    const orphan = () => { const w = fresh(); w.tables.agent_commissions.push({ id: id("5", 20), brokerage_id: BA, agent_id: AGB1, transaction_id: DA1, status: "pending", gross_commission: 1, agent_split_percent: 70 }); return w }
    orphan(); m = mark()
    const oBrk = await call("markCommissionApproved", { ctx: BRK1, commissionId: id("5", 20), brokerageId: BA, approvedBy: U_BRKA1 })
    check("T24 NEGATIVE — an orphaned commission (agent id outside the tenant): the office-1 broker is refused (no office to place it in), ZERO writes",
      oBrk?.success === false && /not assigned to any office/.test(String(oBrk.error)) && moneyWrites(m).length === 0, oBrk)
    orphan()
    const oOwn = await call("markCommissionApproved", { ctx: OWN, commissionId: id("5", 20), brokerageId: BA, approvedBy: U_OWNA })
    check("T24 POSITIVE — …the tenant owner approves it (a tenant-pinned record whose agent anomaly is not another tenant's money)", oOwn?.success === true, oOwn)
    // The m526 flag never re-labels a roster seat: an office broker carrying isTenantPrincipal is still judged as an office broker.
    fresh(); m = mark()
    const flagged = await call("markCommissionApproved", { ctx: { ...BRK1, isTenantPrincipal: true }, commissionId: CM2P, brokerageId: BA, approvedBy: U_BRKA1 })
    check("T24 NEGATIVE — an office broker carrying the principal flag is judged as the office broker (office 2's commission refused by OFFICE, not by team), ZERO writes",
      flagged?.success === false && OFFICE_REFUSAL.test(String(flagged.error)) && moneyWrites(m).length === 0, flagged)
  }

  // ═══ §4 — createCommissionRecord / recalculateCommissionState (no role check at base) ═══════════════════════════════════════
  section("§4 · T25–T27 — createCommissionRecord and recalculateCommissionState: the finance tier, the agent in reach, the deal in the tenant")
  {
    const create = (ctx: Ctx, agentId: string, transactionId: string) => call("createCommissionRecord", { ctx, agentId, transactionId, grossCommission: 12345, splitPercentage: 90, closeDate: "2026-04-01" })
    fresh(); let m = mark()
    const self = await create(AG1, AGA1, DA1); const selfW = moneyWrites(m)
    m = mark(); const lead = await create(LEAD1, AGA1, DA1); const leadW = moneyWrites(m)
    m = mark(); const cross = await create(BRK1, AGA2, DA2); const crossW = moneyWrites(m)
    m = mark(); const foreignDeal = await create(BRK1, AGA1, DB1); const fdW = moneyWrites(m)
    m = mark(); const foreignAgent = await create(OWN, AGB1, DA1); const faW = moneyWrites(m)
    check("T25 NEGATIVE (the finding; RED AT BASE) — an agent filing a commission for themselves (a gross and split of their choosing, which advanced their cap) and a team lead are refused in words, ZERO writes (no commission row, no cap move)",
      self?.success === false && /filed by the brokerage's finance admins/.test(String(self.error)) && selfW.length === 0 && lead?.success === false && leadW.length === 0, { self, lead, selfW: selfW.map((w) => w.table), leadW: leadW.map((w) => w.table) })
    check("T25 NEGATIVE (RED AT BASE) — the office-1 broker filing for an office-2 agent; for an office-1 agent on ANOTHER TENANT's deal; the owner filing for another tenant's agent — each refused, ZERO writes",
      cross?.success === false && OFFICE_REFUSAL.test(String(cross.error)) && crossW.length === 0 && foreignDeal?.success === false && /not in your brokerage/.test(String(foreignDeal.error)) && fdW.length === 0
      && foreignAgent?.success === false && faW.length === 0, { cross, foreignDeal, foreignAgent })
    fresh(); m = mark()
    const ok = await create(BRK1, AGA1, DA1)
    const landed = moneyWrites(m).filter((w) => w.table === "agent_commissions" && w.op === "insert")
    check("T25 POSITIVE — the office-1 broker files a commission for an office-1 agent on an office-1 deal: one agent_commissions row lands", ok?.success === true && landed.length === 1, { ok, writes: moneyWrites(m).map((w) => `${w.op} ${w.table}`) })

    const recalc = (ctx: Ctx) => call("recalculateCommissionState", { ctx, brokerageId: ctx.brokerageId })
    fresh(); m = mark()
    const ra = await recalc(AG1); const raW = moneyWrites(m)
    m = mark(); const rc = await recalc(CO); const rcW = moneyWrites(m)
    check("T26 NEGATIVE (RED AT BASE) — recalculateCommissionState: an agent and the compliance officer (reads, never keeps — m467) are refused, ZERO cap writes",
      ra?.success === false && raW.length === 0 && rc?.success === false && rcW.length === 0, { ra, rc, raW: raW.map((w) => w.table) })
    fresh(); m = mark()
    const rb = await recalc(BRK1)
    const capTouched = moneyWrites(m).filter((w) => w.table === "agent_cap_tracking")
    const touchedIds = new Set<string>()
    for (const w of capTouched) for (const r of T("agent_cap_tracking")) if (Object.entries(w.payload).every(([k, v]) => r[k] === v)) touchedIds.add(String(r.id))
    check("T26 POSITIVE — the office-1 broker recalculates office 1's cap rows (recalculated = 1)", rb?.success === true && rb.data?.recalculated === 1, rb)
    check("T27 NEGATIVE (RED AT BASE) — …and never office 2's or tenant B's: the owner recalculates the tenant's 2, tenant B's row is in nobody's count of tenant A",
      rb?.success === true && rb.data?.recalculated === 1 && (await (async () => { fresh(); const ro = await recalc(OWN); return ro?.success === true && ro.data?.recalculated === 2 })()), { rb, capTouched: capTouched.length })
  }

  // ═══ §5 — emailFinancialReport: client-supplied recipients ═══════════════════════════════════════════════════════════════════
  section("§5 · T28–T30 — emailFinancialReport: a recipient must be a person who may read these books")
  {
    const send = (ctx: Ctx, recipients: string[]) => call("emailFinancialReport", { ctx, brokerageId: ctx.brokerageId, recipients, reportType: "summary", subject: "Monthly books" })
    fresh(); let m = mark()
    const outside = await send(OWN, ["someone@elsewhere.test"]); const oW = moneyWrites(m)
    m = mark(); const mixed = await send(OWN, ["compliance@harbor.test", "agent1@harbor.test"]); const mW = moneyWrites(m)
    m = mark(); const otherTenant = await send(OWN, ["owner@bayview.test"]); const otW = moneyWrites(m)
    check("T28 NEGATIVE (RED AT BASE) — an address outside the tenant, an AGENT of the tenant (mixed with a permitted reader), and another tenant's owner are each refused BY NAME — the whole send, ZERO email_queue rows",
      outside?.success === false && /someone@elsewhere\.test/.test(String(outside.error)) && oW.length === 0 && mixed?.success === false && /agent1@harbor\.test/.test(String(mixed.error)) && mW.length === 0
      && otherTenant?.success === false && otW.length === 0, { outside, mixed, otherTenant })
    fresh(); m = mark()
    const ok = await send(OWN, ["Compliance@Harbor.test", "broker1@harbor.test", "compliance@harbor.test"])
    const queued = moneyWrites(m).filter((w) => w.table === "email_queue")
    check("T29 POSITIVE — the owner sends to the compliance officer and the office-1 broker (case-folded, de-duplicated): exactly two email_queue rows",
      ok?.success === true && T("email_queue").length === 2 && queued.length === 1 && sameSet((ok.data?.recipients ?? []) as string[], ["compliance@harbor.test", "broker1@harbor.test"]), { ok, rows: T("email_queue").map((r) => r.to_email) })
    fresh(); m = mark()
    const agentSend = await send(AG1, ["agent1@harbor.test"])
    check("T30 NEGATIVE — an agent cannot email the report at all (the finance gate, unchanged), ZERO rows", agentSend?.success === false && moneyWrites(m).length === 0, agentSend)
  }

  // ═══ §6 — the deposit action and the team page ════════════════════════════════════════════════════════════════════════════
  section("§6 · T31–T32 — recordCommissionDepositReceivedAction asks the deal's reach; the team page asks the books only for the books' readers")
  {
    const asSession = (ctx: Ctx) => { G.__A1.user = { id: ctx.userId }; G.__A1.session = { agentId: ctx.agentId, brokerageId: ctx.brokerageId, role: ctx.userType } }
    fresh(); let m = mark(); asSession(BRK1)
    const dep2 = await quiet(() => A.recordCommissionDepositReceivedAction({ transactionId: DA2 }))
    const dep2W = moneyWrites(m).filter((w) => w.table === "agent_commissions" || w.table === "transactions")
    check("T31 NEGATIVE (RED AT BASE) — the office-1 broker recording the deposit on an office-2 deal is refused by reach, ZERO ledger stamps",
      dep2?.success === false && OFFICE_REFUSAL.test(String(dep2.error)) && dep2W.length === 0, { dep2, writes: dep2W.map((w) => `${w.op} ${w.table}`) })
    fresh(); m = mark(); asSession(BRK1)
    const dep1 = await quiet(() => A.recordCommissionDepositReceivedAction({ transactionId: DA1 }))
    asSession(OWNB); const depX = await quiet(() => A.recordCommissionDepositReceivedAction({ transactionId: DA1 }))
    check("T31 POSITIVE — the office-1 broker records the deposit on an office-1 deal (passes the reach gate); CONTROL: tenant B's owner naming tenant A's deal is refused",
      (dep1?.success === true || !OFFICE_REFUSAL.test(String(dep1?.error))) && !dep1?.__threw && depX?.success === false, { dep1, depX })
    const page = stripComments(raw("app/dashboard/financials/team/page.tsx"))
    const gated = (src: string) => /mayReadBrokerageBooks\s*\?\s*await\s+loadBrokerageFinancialSummaryAction\s*\(/.test(src) && !/=\s*await\s+loadBrokerageFinancialSummaryAction\s*\(/.test(src)
    check("T32 — the team page asks for the brokerage's books only when the viewer may read them (stripped source); a team lead's page counts its own team's agents instead",
      gated(page) && /\.eq\(\s*["']team_id["']\s*,\s*teamId\s*\)/.test(page), page.match(/[^\n]*loadBrokerageFinancialSummaryAction[^\n]*/g))
    check("T32 POSITIVE CONTROL — the finder recognises an unconditional call (the base shape)", !gated(`const brokerageFinancialResult = await loadBrokerageFinancialSummaryAction({ brokerageId })`))
  }

  // ═══ §7 — the source rules ════════════════════════════════════════════════════════════════════════════════════════════════
  section("§7 · T33 — no restated role list; the reach is the 159A0 rule, not a second resolver (comment-stripped source)")
  {
    const fin = stripComments(raw("lib/kernel/financial.ts")), act = stripComments(raw("app/actions/financial-kernel.ts"))
    const restated = (src: string) => /\[\s*["'](?:admin|broker|broker_owner|broker_admin|team_lead|compliance_officer)["']\s*,\s*["'](?:admin|broker|broker_owner|broker_admin|team_lead|compliance_officer)["']/.test(src)
    check("T33 — neither file restates the finance roster (the recipient circle spreads BROKERAGE_FINANCE_ADMIN_USER_TYPES)", !restated(fin) && !restated(act) && /\.\.\.BROKERAGE_FINANCE_ADMIN_USER_TYPES/.test(fin))
    check("T33 POSITIVE CONTROL — the finder recognises a restated list", restated(`.in("user_type", ["broker", "broker_owner", "admin"])`))
    check("T33 — the books' reach asks lib/auth/agent-work-oversight.ts (assertOverseesAgentWork, resolveAgentWorkListScope) and no office resolver of its own",
      /from\s+["']@\/lib\/auth\/agent-work-oversight["']/.test(fin) && /assertOverseesAgentWork\(/.test(fin) && /resolveAgentWorkListScope\(/.test(fin) && !/function\s+\w*Office\w*Scope\s*\(/.test(fin))
  }

  // ═══ §8 — expenses, receipts and vendor money (the session doors: the seat comes from the stubbed session) ═══════════════
  const seat = (ctx: Ctx) => {
    G.__A1.user = { id: ctx.userId }
    G.__A1.session = { isAuthenticated: true, userId: ctx.userId, agentId: ctx.agentId, teamId: null, brokerageId: ctx.brokerageId, userType: ctx.userType, role: ctx.userType, isImpersonating: false }
  }
  const seed = (table: string, rows: Row[]) => { const t = (G.__A1.mem as MemClient).tables; (t[table] ??= []).push(...rows.map((r) => ({ ...r }))) }
  const X = await load("app/actions/financials.ts")
  check("the expense / receipt action file loads", !X.__err, X.__err)

  section("§8 · T34–T35 — logScopedExpense: a team's books only for a team inside the seat's reach; another agent's ledger only inside it")
  {
    const exp = (ctx: Ctx, input: Row) => { seat(ctx); return quiet(() => X.logScopedExpense({ category: "office_supplies", description: "Toner", amount: 42, expenseDate: "2026-03-10", ...input })) }
    const booked = (from: number) => moneyWrites(from).filter((w) => w.table === "business_expenses")
    fresh(); let m = mark()
    const l2 = await exp(LEAD1, { scope: "team", teamId: TA2 })
    const b2 = await exp(BRK1, { scope: "team", teamId: TA2 })
    const ba2 = await exp(BRK1, { scope: "agent", agentId: AGA2 })
    check("T34 NEGATIVE (the finding; RED AT BASE) — team 1's lead booking onto team 2's books, the office-1 broker onto an office-2 team's books and onto an office-2 agent's ledger: each refused in words, ZERO business_expenses rows",
      l2?.success === false && l2.error === "forbidden_team_scope" && !!l2.message && b2?.success === false && b2.error === "forbidden_team_scope"
        && ba2?.success === false && ba2.error === "forbidden_agent_scope" && OFFICE_REFUSAL.test(String(ba2.message)) && booked(m).length === 0,
      { l2, b2, ba2, rows: booked(m).map((w) => w.payload) })
    fresh(); m = mark()
    const l1 = await exp(LEAD1, { scope: "team", teamId: TA1 })
    const o2 = await exp(OWN, { scope: "team", teamId: TA2 })
    const ba1 = await exp(BRK1, { scope: "agent", agentId: AGA1 })
    const a1 = await exp(AG1, { scope: "team", teamId: TA1 })
    const rows = T("business_expenses")
    check("T34 POSITIVE — team 1's lead books onto team 1; the owner onto team 2; the office-1 broker onto an office-1 agent's ledger; an agent onto their own team: four rows, each on the books it named",
      [l1, o2, ba1, a1].every((r) => r?.success === true) && rows.length === 4 && rows.filter((r) => r.team_id === TA1).length === 2 && rows.some((r) => r.team_id === TA2) && rows.some((r) => r.agent_id === AGA1),
      { l1, o2, ba1, a1, rows })
    fresh(); m = mark()
    const a2 = await exp(AG1, { scope: "team", teamId: TA2 })
    check("T34 CONTROL — an agent booking onto another team is refused (as at base), ZERO rows", a2?.success === false && a2.error === "forbidden_team_scope" && booked(m).length === 0, a2)
    fresh(); m = mark()
    const rf = await withRefused("teams", () => exp(LEAD1, { scope: "team", teamId: TA1 }))
    check("T35 NEGATIVE (fail closed; RED AT BASE, where the refused read was reported as 'that team is not in your brokerage') — a refused team read refuses the expense in words, ZERO rows",
      rf?.success === false && rf.error === "books_authority_unavailable" && !!rf.message && booked(m).length === 0, rf)
  }

  section("§8 · T36–T37 — receipts: someone else's receipt is opened, rejected and queued only inside the seat's reach")
  {
    const RC1 = id("e", 1), RC2 = id("e", 2), RCB = id("e", 3)
    const rc = (did: string, b: string, uploader: string, at: string): Row => ({ id: did, brokerage_id: b, document_type: "expense_receipt", status: "review", created_at: at, summary: "Receipt", content: "", transaction_id: null,
      metadata: { uploaded_by: uploader, receipt_review: { state: "held" }, storage_bucket: "receipts", storage_object_path: "", mime: "image/png" } })
    const docs = () => seed("documents", [rc(RC1, BA, U_AGA1, "2026-03-01T00:00:00.000Z"), rc(RC2, BA, U_AGA2, "2026-03-02T00:00:00.000Z"), rc(RCB, BB, U_AGB1, "2026-03-03T00:00:00.000Z")])
    const queued = (q: any) => ((q?.rows ?? []) as Row[]).map((r) => String(r.documentId)).sort()
    const docWrites = (from: number) => moneyWrites(from).filter((w) => w.table === "documents")
    fresh(); docs(); let m = mark()
    seat(BRK1)
    const open2 = await quiet(() => X.getReceiptReview(RC2))
    const rej2 = await quiet(() => X.rejectReceiptExpense({ documentId: RC2, reason: "duplicate" }))
    const q1 = await quiet(() => X.listReceiptReviewQueue())
    check("T36 NEGATIVE (the finding; RED AT BASE) — the office-1 broker opening and rejecting an office-2 agent's receipt is refused by OFFICE, ZERO document writes; their review queue holds office 1's receipt only",
      open2?.ok === false && OFFICE_REFUSAL.test(String(open2.error)) && rej2?.ok === false && OFFICE_REFUSAL.test(blob(rej2.reasons)) && docWrites(m).length === 0 && sameSet(queued(q1), [RC1]),
      { open2, rej2: rej2?.reasons, q1: queued(q1), writes: docWrites(m).length })
    fresh(); docs(); seat(BRK1)
    const open1 = await quiet(() => X.getReceiptReview(RC1))
    seat(OWN)
    const own2 = await quiet(() => X.getReceiptReview(RC2))
    const qo = await quiet(() => X.listReceiptReviewQueue())
    const ownRej = await quiet(() => X.rejectReceiptExpense({ documentId: RC2, reason: "duplicate" }))
    const rc2 = T("documents").find((d) => d.id === RC2)
    seat(OWNB); const qb = await quiet(() => X.listReceiptReviewQueue())
    check("T36 POSITIVE — the office-1 broker opens office 1's receipt; the owner opens office 2's, queues both and rejects office 2's (archived); tenant B's owner queues tenant B's only",
      open1?.ok === true && own2?.ok === true && sameSet(queued(qo), [RC1, RC2]) && ownRej?.ok === true && rc2?.status === "archived" && sameSet(queued(qb), [RCB]),
      { open1: open1?.error, own2: own2?.error, qo: queued(qo), ownRej: ownRej?.reasons, status: rc2?.status, qb: queued(qb) })
    seat(AG2); const self2 = await quiet(() => X.getReceiptReview(RC2))
    seat(AG1); const other2 = await quiet(() => X.getReceiptReview(RC2))
    check("T37 CONTROL — the uploader opens their own receipt (no reach question); another agent is refused (as at base)", self2?.ok === true && other2?.ok === false, { self2: self2?.error, other2: other2?.error })
  }

  section("§8 · T38–T41 — vendor money: drafts issued, charges collected and bills paid only inside the seat's reach; earnings to the vendor and the commerce tier; drafts by staff or the vendor itself")
  {
    const V = await load("app/actions/vendor-payments.ts")
    check("the vendor-payments action file loads", !V.__err, V.__err)
    const VA1 = id("f", 1), VA2 = id("f", 2), VB = id("f", 3)
    const INV_D1 = id("f", 11), INV_D2 = id("f", 12), INV_C1 = id("f", 13), INV_C2 = id("f", 14), BL1 = id("f", 15), BL2 = id("f", 16)
    const work = { description: "Listing photos", quantity: 1, unitPrice: 350, amount: 350 }
    const raisedBy = (uid: string, team: string | null) => [work, { type: "charge_attribution", scope: "agent", user_id: uid, team_id: team, description: "Raised by agent", quantity: 0, unitPrice: 0, amount: 0 }]
    const inv = (iid: string, status: string, billed_to: string, line_items: unknown[], transaction_id: string | null = null): Row =>
      ({ id: iid, brokerage_id: BA, vendor_id: VA1, status, billed_to, line_items, transaction_id, total_amount: 350, subtotal: 350, invoice_number: `INV-${iid.slice(-2)}`, due_date: "2026-04-01", paid_at: null, notes: null, created_at: "2026-03-01T00:00:00.000Z" })
    const vend = () => {
      seed("vendors", [{ id: VA1, brokerage_id: BA, name: "Harbor Photo", email: null }, { id: VA2, brokerage_id: BA, name: "Summit Staging", email: null }, { id: VB, brokerage_id: BB, name: "Bayview Movers", email: null }])
      seed("user_role_assignments", [{ user_id: U_VENA, vendor_id: VA1, brokerage_id: BA, role: "vendor" }])
      seed("vendor_invoices", [inv(INV_D1, "draft", "vendor", raisedBy(U_AGA1, TA1)), inv(INV_D2, "draft", "vendor", raisedBy(U_AGA2, TA2)), inv(INV_C1, "submitted", "vendor", raisedBy(U_AGA1, TA1)),
        inv(INV_C2, "submitted", "vendor", raisedBy(U_AGA2, TA2)), inv(BL1, "submitted", "brokerage", [work], DA1), inv(BL2, "submitted", "brokerage", [work], DA2)])
      seed("vendor_earnings", [{ id: id("f", 21), vendor_id: VA1, brokerage_id: BA, gross_amount: 7654.32, net_amount: 6543.21, status: "available" }])
    }
    const vendorMoney = (from: number) => moneyWrites(from).filter((w) => w.table === "vendor_invoices" || w.table === "vendor_earnings")
    const st = (iid: string) => T("vendor_invoices").find((r) => r.id === iid)?.status
    const REACH = /outside your office or team|whole company's books/

    fresh(); vend(); let m = mark()
    seat(LEAD1); const sub2 = await quiet(() => V.submitVendorInvoice(INV_D2))
    seat(BRK1); const paid2 = await quiet(() => V.markVendorChargePaid({ invoiceId: INV_C2 })); const bill2 = await quiet(() => V.markInvoicePaid({ invoiceId: BL2 }))
    check("T38 NEGATIVE (the finding; RED AT BASE) — team 1's lead issuing team 2's draft charge; the office-1 broker marking an office-2 charge collected and an office-2 deal's vendor bill paid: each refused in words, ZERO invoice or earnings writes",
      sub2?.success === false && REACH.test(String(sub2.error)) && paid2?.success === false && REACH.test(String(paid2.error)) && bill2?.success === false && REACH.test(String(bill2.error)) && vendorMoney(m).length === 0
        && st(INV_D2) === "draft" && st(INV_C2) === "submitted" && st(BL2) === "submitted",
      { sub2, paid2, bill2, writes: vendorMoney(m).map((w) => `${w.op} ${w.table}`) })
    fresh(); vend(); m = mark()
    seat(LEAD1); const sub1 = await quiet(() => V.submitVendorInvoice(INV_D1))
    seat(BRK1); const paid1 = await quiet(() => V.markVendorChargePaid({ invoiceId: INV_C1 })); const bill1 = await quiet(() => V.markInvoicePaid({ invoiceId: BL1 }))
    seat(OWN); const paidO = await quiet(() => V.markVendorChargePaid({ invoiceId: INV_C2 }))
    check("T39 POSITIVE — team 1's lead issues team 1's draft (submitted); the office-1 broker marks office 1's charge collected (paid) and passes the reach gate on office 1's bill; the owner marks office 2's charge collected (paid)",
      sub1?.success === true && st(INV_D1) === "submitted" && paid1?.success === true && st(INV_C1) === "paid" && !REACH.test(String(bill1?.error ?? "")) && !bill1?.__threw && paidO?.success === true && st(INV_C2) === "paid",
      { sub1, paid1, bill1, paidO })
    const again = await quiet(() => V.markVendorChargePaid({ invoiceId: INV_C1 }))
    check("T39 CONTROL — marking an already-collected charge again is refused (the state rule, as at base)", again?.success === false, again)

    fresh(); vend()
    const seen = async (ctx: Ctx) => { seat(ctx); return quiet(() => V.getVendorEarningsSummary(VA1)) }
    const asAgent = await seen(AG1), asIsa = await seen(ISA), asCon = await seen(CON)
    const none = (s: any) => !!s && s.grossTotal === 0 && s.netTotal === 0 && (s.invoices ?? []).length === 0 && !mentionsFigure(blob(s), "7654.32") && !mentionsFigure(blob(s), "6543.21")
    check("T40 NEGATIVE (RED AT BASE) — an agent, the isa and a contact seat of the vendor's brokerage receive none of the vendor's earnings and none of its invoices",
      [asAgent, asIsa, asCon].every(none), { asAgent, asIsa, asCon })
    const asOwn = await seen(OWN), asVen = await seen(VEN), asOwnB = await seen(OWNB)
    check("T40 POSITIVE — the owner (the commerce tier) and the vendor's own seat read its earnings (gross 7654.32, net 6543.21) and its six invoices; CONTROL: tenant B's owner reads none",
      asOwn?.grossTotal === 7654.32 && asOwn?.netTotal === 6543.21 && asOwn?.invoices?.length === 6 && asVen?.grossTotal === 7654.32 && none(asOwnB),
      { asOwn: asOwn?.grossTotal, asVen: asVen?.grossTotal, asOwnB })

    fresh(); vend(); m = mark()
    const bill = (vendorId: string, billedTo: string) => ({ vendorId, billedTo, lineItems: [{ description: "Photos", quantity: 1, unitPrice: 100, amount: 100 }] })
    const drafted = (from: number) => moneyWrites(from).filter((w) => w.table === "vendor_invoices" && w.op === "insert")
    seat(CON); const cCon = await quiet(() => V.createVendorInvoice(bill(VA1, "brokerage")))
    seat(VEN); const cOther = await quiet(() => V.createVendorInvoice(bill(VA2, "brokerage")))
    seat(OWN); const cCharge = await quiet(() => V.createVendorInvoice(bill(VA1, "vendor")))
    check("T41 NEGATIVE (RED AT BASE) — a contact seat drafting an invoice, the vendor seat drafting under ANOTHER vendor, and a charge ON a vendor drafted outside Vendor Charges: each refused in words, ZERO invoice rows",
      cCon?.success === false && cOther?.success === false && cCharge?.success === false && /Vendor Charges/.test(String(cCharge.error)) && drafted(m).length === 0,
      { cCon, cOther, cCharge, rows: drafted(m).length })
    m = mark()
    seat(VEN); const cSelf = await quiet(() => V.createVendorInvoice(bill(VA1, "brokerage")))
    seat(OWN); const cOwn = await quiet(() => V.createVendorInvoice(bill(VA1, "brokerage")))
    check("T41 POSITIVE — the vendor drafts its own bill to the brokerage and the owner drafts one: two draft rows land", cSelf?.success === true && cOwn?.success === true && drafted(m).length === 2, { cSelf, cOwn })
    check("no door in §8 reached a payment rail, Stripe, a model or the mail dispatcher (counted seams)", G.__A1.providers === 0, G.__A1.providers)
  }

  // ═══ §9 — the tenant-wide money reports, their reels and their door; the billing page's identity ═══════════════════════════
  // A counted storage stub on the in-memory client (the board packet stores a PDF; the door signs a link). No live bucket.
  // The in-memory client has no case-sensitive `.like`; the door's LEGACY-URL lookup (lib/storage/signed-doc-url.ts
  // locateDocumentRows) is answered with its `.ilike` here. No fixture row carries a legacy URL, so it matches nothing either way.
  const storage = () => {
    const m = G.__A1.mem as any, from0 = m.from.bind(m)
    m.from = (t: string) => { const b = from0(t); if (typeof b.like !== "function") b.like = (c: string, p: string) => b.ilike(c, p); return b }
    m.storage = { from: (bucket: string) => ({
      list: async () => ({ data: [], error: null }),
      upload: async (p: string) => { G.__A1.uploads = (G.__A1.uploads ?? 0) + 1; return { data: { path: p }, error: null } },
      createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://signed.example.test/${bucket}/${p}?t=1` }, error: null }),
      getPublicUrl: (p: string) => ({ data: { publicUrl: `https://public.example.test/${bucket}/${p}` } }),
    }) }
  }
  const NOW = new Date("2026-03-08T02:00:00.000Z")
  const told = (type: string, b: string) => T("notifications").filter((n) => n.type === type && n.brokerage_id === b).map((n) => String(n.user_id)).sort()

  section("§9 · T42 — the partners' meeting (the tenant's booked GCI and weighted pipeline) goes only to people whose reach is the whole tenant")
  {
    const PM = await load("lib/intelligence/partners-meeting.ts")
    check("the partners' meeting module loads", !PM.__err, PM.__err)
    let producerCalls = 0
    const producer = async () => { producerCalls++; return null }
    const BC = id("1", 3), BS = id("1", 4), U_C1 = id("b", 11), U_C2 = id("b", 12), U_S1 = id("b", 13)
    const others = () => {
      seed("brokerages", [{ id: BC, plan_tier: "brokerage" }, { id: BS, plan_tier: "solo_agent" }])
      seed("users", [
        { id: U_C1, brokerage_id: BC, user_type: "agent", first_name: "Casey", location_id: null, team_id: null, deleted_at: null },
        { id: U_C2, brokerage_id: BC, user_type: "agent", first_name: "Rowan", location_id: null, team_id: null, deleted_at: null },
        { id: U_S1, brokerage_id: BS, user_type: "agent", first_name: "Sam", location_id: null, team_id: null, deleted_at: null },
      ])
      seed("agents", [
        { id: id("c", 11), user_id: U_C1, brokerage_id: BC, team_id: null, location_id: null, is_active: true },
        { id: id("c", 12), user_id: U_C2, brokerage_id: BC, team_id: null, location_id: null, is_active: true },
        { id: id("c", 13), user_id: U_S1, brokerage_id: BS, team_id: null, location_id: null, is_active: true },
      ])
    }
    const meet = (b: string) => quiet(() => PM.producePartnersMeeting(b, { now: NOW, producer }, G.__A1.db()))
    fresh(); others()
    const rA = await meet(BA), rC = await meet(BC)
    check("T42 NEGATIVE (the finding; RED AT BASE) — the office-1 broker and the office-2 broker admin of a multi-office tenant receive no meeting; a tenant with no leadership sends its GCI to none of its agents",
      !told("partners_meeting", BA).includes(U_BRKA1) && !told("partners_meeting", BA).includes(U_BRKA2) && told("partners_meeting", BC).length === 0,
      { A: told("partners_meeting", BA), C: told("partners_meeting", BC), rA, rC })
    const rS = await meet(BS), rB = await meet(BB)
    check("T42 POSITIVE — the owner (a recorded tenant leadership grant) receives tenant A's meeting; a solo-tier agent (their own shop) receives theirs; tenant B's owner receives tenant B's",
      sameSet(told("partners_meeting", BA), [U_OWNA]) && sameSet(told("partners_meeting", BS), [U_S1]) && sameSet(told("partners_meeting", BB), [U_OWNB]) && producerCalls === 3,
      { A: told("partners_meeting", BA), S: told("partners_meeting", BS), B: told("partners_meeting", BB), producerCalls, rS, rB })
    fresh()
    const rR = await withRefused("users", () => meet(BA))
    check("T42 NEGATIVE (fail closed; RED AT BASE, where the refused read was taken for an empty roster) — a leadership roster that cannot be read sends no meeting and says so",
      told("partners_meeting", BA).length === 0 && rR?.meetings === 0 && /could not be read/.test(String(rR?.reelReason)), rR)
  }

  section("§9 · T43 — the board packet and the money reels are announced only to people whose reach is the whole tenant")
  {
    const BP = await load("lib/kernel/board-packet.ts"), RB = await load("lib/video/reel-brand.ts")
    check("the board packet and the reel sweep load", !BP.__err && !RB.__err, { BP: BP.__err, RB: RB.__err })
    fresh(); storage()
    const run = await quiet(() => BP.runBoardPackets(G.__A1.db(), new Date("2026-03-02T09:00:00.000Z")))
    check("T43 NEGATIVE (the finding; RED AT BASE) — the board packet's notification reaches neither office's broker; POSITIVE: the owner's bell rings, and tenant B's owner's",
      sameSet(told("board_packet_ready", BA), [U_OWNA]) && sameSet(told("board_packet_ready", BB), [U_OWNB]) && run?.packets === 2,
      { A: told("board_packet_ready", BA), B: told("board_packet_ready", BB), run })
    fresh()
    seed("remotion_composition_renders", [{ id: id("9", 31), brokerage_id: BA, entity_type: "partners_meeting_reel", render_status: "succeeded", output_url: "https://media.example.test/week.mp4", created_at: "2026-03-07T00:00:00.000Z" }])
    const d = await quiet(() => RB.deliverCompletedReels(G.__A1.db(), { entityType: "partners_meeting_reel", sinceIso: "2026-03-01T00:00:00.000Z", notificationType: "partners_meeting", title: "This week's show is ready", bodyIntro: "The week.", toManager: "campaign_orchestrator", signalType: "partners_meeting_reel_delivered" }))
    check("T43 NEGATIVE (RED AT BASE) — the finished weekly show is announced to the owner only, never to an office broker",
      sameSet(told("partners_meeting", BA), [U_OWNA]) && d?.notified === 1, { A: told("partners_meeting", BA), d })
  }

  section("§9 · T44 — the document door: the board packet opens only for a whole-tenant reader; a receipt image only inside the reader's reach")
  {
    const route = await load("app/api/documents/open/route.ts"), sdu = await load("lib/storage/signed-doc-url.ts")
    check("the document door loads", !route.__err && !sdu.__err && typeof sdu.toDocumentRef === "function", { route: route.__err, sdu: sdu.__err })
    fresh(); storage()
    const PACKET = sdu.toDocumentRef("documents", `board-packets/${BA}/2026-02.pdf`)
    const R1 = sdu.toDocumentRef("receipts", `${BA}/${U_AGA1}/r1.png`), R2 = sdu.toDocumentRef("receipts", `${BA}/${U_AGA2}/r2.png`)
    seed("business_expenses", [
      { id: id("e", 11), brokerage_id: BA, agent_id: AGA1, team_id: null, location_id: null, receipt_url: R1, amount: 42 },
      { id: id("e", 12), brokerage_id: BA, agent_id: AGA2, team_id: null, location_id: null, receipt_url: R2, amount: 43 },
    ])
    const open = async (ctx: Ctx, ref: string) => {
      G.__A1.user = { id: ctx.userId }
      const res = await quiet(() => route.GET(new Request(`https://app.example.test/api/documents/open?ref=${encodeURIComponent(ref)}`)))
      // A 302 counts only when it goes to the signed link — the sign-in redirect is also a 302 (reported as -302).
      const s = Number(res?.status ?? 0), loc = String(res?.headers?.get?.("location") ?? "")
      return s === 302 && !loc.startsWith("https://signed.example.test/") ? -302 : s
    }
    const brkPacket = await open(BRK1, PACKET), leadPacket = await open(LEAD1, PACKET), brkR2 = await open(BRK1, R2)
    check("T44 NEGATIVE (the finding; RED AT BASE) — the office-1 broker and team 1's lead opening the tenant's board packet, and the office-1 broker opening an office-2 agent's receipt image: each the door's 404",
      brkPacket === 404 && leadPacket === 404 && brkR2 === 404, { brkPacket, leadPacket, brkR2 })
    const ownPacket = await open(OWN, PACKET), coPacket = await open(CO, PACKET), brkR1 = await open(BRK1, R1), ownR2 = await open(OWN, R2), ag2R2 = await open(AG2, R2), ag1R2 = await open(AG1, R2)
    check("T44 POSITIVE — the owner and the compliance officer open the packet; the office-1 broker opens office 1's receipt, the owner office 2's, agent 2 their own (302 to a signed link); CONTROL: agent 1 is refused agent 2's (as at base)",
      ownPacket === 302 && coPacket === 302 && brkR1 === 302 && ownR2 === 302 && ag2R2 === 302 && ag1R2 === 404, { ownPacket, coPacket, brkR1, ownR2, ag2R2, ag1R2 })
  }

  section("§9 · T45 — the billing page takes the person from the cookie session, never from the service client (comment-stripped source)")
  {
    const page = stripComments(raw("app/dashboard/admin/billing/page.tsx"))
    const identityFromService = (src: string) => /const\s+(\w+)\s*=\s*(?:await\s+)?createServiceClient\(\)[\s\S]*?\b\1\.auth\.getUser\(/.test(src)
    check("T45 (RED AT BASE) — the page asks auth.getUser() of the session client (lib/supabase/server createClient) and never of the service client; the raw brokerage id and its 'view other brokerages' hint render for platform staff only",
      !identityFromService(page) && /const\s+(\w+)\s*=\s*await\s+createClient\(\)[\s\S]{0,200}\b\1\.auth\.getUser\(/.test(page) && /\{isSuper && <div[^>]*>\s*<label[^>]*>Current Brokerage ID/.test(page),
      page.match(/[^\n]*(getUser|createServiceClient\(\)|createClient\(\))[^\n]*/g))
    check("T45 POSITIVE CONTROL — the finder recognises the base shape (identity asked of the service client)",
      identityFromService("const supabase = await createServiceClient()\n  const { data: { user } } = await supabase.auth.getUser()"))
  }

  // ═══ §10 — the agreements, concessions, client fees and term changes that set one agent's money (the lib writers, driven
  // with the SESSION actor shape their doors pass; the roster gate is unchanged and the reach is asked after it) ══════════════
  const reachRefused = (r: any) => r?.ok === false && /^forbidden: .*(office outside your assignment|another team|outside your reach|not in your brokerage)/.test(String(r?.error))
  const passedReach = (r: any) => r?.ok === true || (r?.ok === false && !/^forbidden/.test(String(r?.error)) && !r?.__threw)
  const actor = (c: Ctx) => ({ userId: c.userId, agentId: c.agentId, brokerageId: c.brokerageId, userType: c.userType, isTenantPrincipal: c.isTenantPrincipal })
  const touched = (from: number, table: string) => moneyWrites(from).filter((w) => w.table === table && String(w.op) !== "select").length

  section("§10 · T46 — the executed agent agreement: effective date, amendment, start date — only for an agent inside the seat's reach")
  {
    const AA = await load("lib/agreements/agent-agreements.ts")
    check("the agent agreement writers load", !AA.__err, AA.__err)
    const CS1 = id("e", 21), CS2 = id("e", 22)
    const agreements = () => seed("contract_signatures", [CS1, CS2].map((cid, i) => ({ id: cid, brokerage_id: BA, agent_id: i === 0 ? AGA1 : AGA2, contract_type: "independent_contractor", esign_status: "fully_signed", fully_signed_at: "2026-01-02T00:00:00.000Z", effective_date: null, amends_contract_signature_id: null, document_url: "https://docs.example.test/ica.pdf" })))
    fresh(); agreements(); const m = mark()
    const e2 = await quiet(() => AA.recordAgreementEffectiveDate(G.__A1.db(), actor(BRK1), { contractSignatureId: CS2, effectiveDate: "2026-01-05" }))
    const a2 = await quiet(() => AA.recordAgentAgreementAmendment(G.__A1.db(), actor(BRK1), { amendsContractSignatureId: CS2, executedOn: "2026-02-01", effectiveDate: "2026-02-15", documentUrl: "https://docs.example.test/amend.pdf" }))
    const s2 = await quiet(() => AA.setAgentStartDateFromAgreement(G.__A1.db(), actor(BRK1), { agentId: AGA2, contractSignatureId: CS2 }))
    check("T46 NEGATIVE (the finding; RED AT BASE) — the office-1 broker recording an office-2 agent's effective date, an amendment, and the start date: each refused in words, ZERO contract_signatures / agents writes",
      reachRefused(e2) && reachRefused(a2) && reachRefused(s2) && touched(m, "contract_signatures") === 0 && touched(m, "agents") === 0, { e2, a2, s2 })
    fresh(); agreements()
    const e1 = await quiet(() => AA.recordAgreementEffectiveDate(G.__A1.db(), actor(BRK1), { contractSignatureId: CS1, effectiveDate: "2026-01-05" }))
    const eO = await quiet(() => AA.recordAgreementEffectiveDate(G.__A1.db(), actor(OWN), { contractSignatureId: CS2, effectiveDate: "2026-01-06" }))
    check("T46 POSITIVE — the office-1 broker records office 1's agent's effective date; the owner records office 2's (each row now carries it)",
      e1?.ok === true && eO?.ok === true && T("contract_signatures").find((r) => r.id === CS1)?.effective_date === "2026-01-05" && T("contract_signatures").find((r) => r.id === CS2)?.effective_date === "2026-01-06", { e1, eO })
  }

  section("§10 · T47 — terms verification and the referral agreement: only for an agent inside the seat's reach")
  {
    const ON = await load("lib/commission/agreement-onboarding.ts"), RF = await load("lib/agreements/referral-agreements.ts")
    check("the terms and referral writers load", !ON.__err && !RF.__err, { ON: ON.__err, RF: RF.__err })
    const CS3 = id("e", 23), CS4 = id("e", 24), RF2 = id("e", 25), RF1 = id("e", 26), DOC = id("e", 27)
    const rows = () => {
      seed("contract_signatures", [CS3, CS4].map((cid, i) => ({ id: cid, brokerage_id: BA, agent_id: i === 0 ? AGA2 : AGA1, contract_type: "commission_agreement", esign_status: "fully_signed", fully_signed_at: "2026-01-02T00:00:00.000Z", effective_date: "2026-01-05", amends_contract_signature_id: null })))
      seed("referrals", [{ id: RF2, brokerage_id: BA, agent_id: AGA2, referring_agent_id: null, referral_agreement_document_id: null }, { id: RF1, brokerage_id: BA, agent_id: AGA1, referring_agent_id: null, referral_agreement_document_id: null }])
      seed("documents", [{ id: DOC, brokerage_id: BA }])
    }
    fresh(); rows(); const m = mark()
    const v2 = await quiet(() => ON.verifyAgreementTerms(G.__A1.db(), actor(BRK1), { contractSignatureId: CS3, terms: { split_percent: 70 } }))
    const r2 = await quiet(() => RF.recordReferralAgreement(G.__A1.db(), actor(BRK1), { referralId: RF2, documentId: DOC, executedOn: "2026-02-01" }))
    check("T47 NEGATIVE (RED AT BASE) — the office-1 broker verifying an office-2 agent's commission terms and recording an office-2 agent's referral agreement: refused in words, ZERO profile / referral writes",
      reachRefused(v2) && reachRefused(r2) && touched(m, "agent_commission_profiles") === 0 && touched(m, "referrals") === 0, { v2, r2 })
    fresh(); rows()
    const v1 = await quiet(() => ON.verifyAgreementTerms(G.__A1.db(), actor(BRK1), { contractSignatureId: CS4, terms: { split_percent: 70 } }))
    const r1 = await quiet(() => RF.recordReferralAgreement(G.__A1.db(), actor(BRK1), { referralId: RF1, documentId: DOC, executedOn: "2026-02-01" }))
    const rO = await quiet(() => RF.recordReferralAgreement(G.__A1.db(), actor(OWN), { referralId: RF2, documentId: DOC, executedOn: "2026-02-01" }))
    check("T47 POSITIVE — the office-1 broker verifies office 1's agent's terms and records office 1's referral; the owner records office 2's",
      passedReach(v1) && r1?.ok === true && rO?.ok === true, { v1, r1, rO })
  }

  section("§10 · T48 — a concession and a client-agreement fee: decided, verified or amended only inside the seat's reach")
  {
    const AC = await load("lib/commission/agent-concession.ts"), CF = await load("lib/commission/client-agreement-fees.ts")
    check("the concession and client-fee writers load", !AC.__err && !CF.__err, { AC: AC.__err, CF: CF.__err })
    const AD2 = id("e", 31), AD1 = id("e", 32), FE2 = id("e", 33)
    const rows = () => {
      seed("commission_adjustments", [AD2, AD1].map((aid, i) => ({ id: aid, brokerage_id: BA, transaction_id: i === 0 ? DA2 : DA1, adjustment_type: "discount", applies_to: "gross", direction: "credit", value_type: "flat", value: 500, approval_status: "requested", concession_agent_id: i === 0 ? AGA2 : AGA1, is_active: true, created_at: "2026-03-01T00:00:00.000Z" })))
      seed("client_agreement_fees", [{ id: FE2, brokerage_id: BA, agent_id: AGA2, status: "entered", fee_kind: "admin_fee", payer: "buyer", receiver: "brokerage", value: 395, value_type: "flat", listing_agreement_id: null, buyer_broker_agreement_id: id("e", 34) }])
    }
    fresh(); rows(); const m = mark()
    const d2 = await quiet(() => AC.decideAgentConcession(G.__A1.db(), actor(BRK1), { adjustmentId: AD2, decision: "approved" }))
    const f2 = await quiet(() => CF.amendClientAgreementFee(G.__A1.db(), actor(BRK1), { supersedesFeeId: FE2, amendmentDocumentId: id("e", 35), entry: { receiver: "brokerage", value: 400, valueType: "flat" } }))
    check("T48 NEGATIVE (RED AT BASE) — the office-1 broker approving an office-2 agent's concession and amending an office-2 agent's client fee: refused in words, ZERO adjustment / fee writes",
      reachRefused(d2) && reachRefused(f2) && touched(m, "commission_adjustments") === 0 && touched(m, "client_agreement_fees") === 0, { d2, f2 })
    fresh(); rows()
    const d1 = await quiet(() => AC.decideAgentConcession(G.__A1.db(), actor(BRK1), { adjustmentId: AD1, decision: "approved" }))
    const dO = await quiet(() => AC.decideAgentConcession(G.__A1.db(), actor(OWN), { adjustmentId: AD2, decision: "approved" }))
    const fO = await quiet(() => CF.amendClientAgreementFee(G.__A1.db(), actor(OWN), { supersedesFeeId: FE2, amendmentDocumentId: id("e", 35), entry: { receiver: "brokerage", value: 400, valueType: "flat" } }))
    check("T48 POSITIVE — the office-1 broker decides office 1's concession and the owner office 2's (both approved); the owner passes the reach on office 2's fee",
      d1?.ok === true && dO?.ok === true && passedReach(fO), { d1, dO, fO })
    // verify and enter (staff) on the same office-2 buyer agreement
    const BBA2 = id("e", 34)
    const bba = () => seed("buyer_broker_agreements", [{ id: BBA2, brokerage_id: BA, agent_id: AGA2, status: "active", signed_at: "2026-01-10T00:00:00.000Z" }])
    const entry = { buyerBrokerAgreementId: BBA2, listingAgreementId: null, kind: "admin_fee", receiver: "brokerage", value: 395, valueType: "flat", payableAtClosing: true, includedInCommission: false, effectiveDate: "2026-01-10" }
    fresh(); rows(); bba(); const m2 = mark()
    const v2 = await quiet(() => CF.verifyClientAgreementFee(G.__A1.db(), actor(BRK1), { feeId: FE2, brokeragePolicyPermits: true, brokeragePolicyRef: "Policy 4.2" }))
    const n2 = await quiet(() => CF.enterClientAgreementFee(G.__A1.db(), actor(BRK1), entry))
    check("T48b NEGATIVE (RED AT BASE) — the office-1 broker verifying, and entering, a fee on an office-2 agent's buyer agreement: refused in words, ZERO fee writes",
      reachRefused(v2) && reachRefused(n2) && touched(m2, "client_agreement_fees") === 0, { v2, n2 })
    fresh(); rows(); bba()
    const vO = await quiet(() => CF.verifyClientAgreementFee(G.__A1.db(), actor(OWN), { feeId: FE2, brokeragePolicyPermits: true, brokeragePolicyRef: "Policy 4.2" }))
    const nA = await quiet(() => CF.enterClientAgreementFee(G.__A1.db(), actor(AG2), entry))
    const nO = await quiet(() => CF.enterClientAgreementFee(G.__A1.db(), actor(OWN), entry))
    check("T48b POSITIVE — the owner passes the reach to verify and to enter; the agreement's own agent enters their own fee (no reach asked of them)",
      passedReach(vO) && passedReach(nA) && passedReach(nO), { vO, nA, nO })
  }

  section("§10 · T49 — a commission term change: decided, and queued, only for a deal inside the seat's reach")
  {
    const TC = await load("lib/commission/commission-term-change.ts")
    check("the term change module loads", !TC.__err, TC.__err)
    const TC2 = id("e", 41), TC1 = id("e", 42)
    const rows = () => seed("commission_adjustments", [TC2, TC1].map((tid, i) => ({ id: tid, brokerage_id: BA, transaction_id: i === 0 ? DA2 : DA1, adjustment_type: "rate_override", applies_to: "gross", direction: "credit", value_type: "percent", value: 2.5, prior_value: 3, approval_status: "requested", is_active: true, created_at: "2026-03-01T00:00:00.000Z" })))
    const note = "The seller declined the reduction in writing."
    fresh(); rows(); const m = mark()
    const x2 = await quiet(() => TC.decideCommissionTermChange(G.__A1.db(), actor(BRK1), { adjustmentId: TC2, decision: "denied", note }))
    const qB = await quiet(() => TC.listPendingCommissionTermChanges(G.__A1.db(), actor(BRK1)))
    check("T49 NEGATIVE (RED AT BASE) — the office-1 broker denying an office-2 deal's commission change is refused in words (ZERO adjustment writes), and office 2's change is not on the office-1 broker's queue",
      reachRefused(x2) && touched(m, "commission_adjustments") === 0 && qB?.ok === true && !(qB.records ?? []).some((r: any) => r.id === TC2), { x2, q: qB?.records?.map((r: any) => r.id) ?? qB })
    const qO = await quiet(() => TC.listPendingCommissionTermChanges(G.__A1.db(), actor(OWN)))
    const x1 = await quiet(() => TC.decideCommissionTermChange(G.__A1.db(), actor(BRK1), { adjustmentId: TC1, decision: "denied", note }))
    const xO = await quiet(() => TC.decideCommissionTermChange(G.__A1.db(), actor(OWN), { adjustmentId: TC2, decision: "denied", note }))
    check("T49 POSITIVE — the office-1 broker's queue holds office 1's change and the owner's holds both; the office-1 broker passes the reach on office 1's, the owner on office 2's",
      sameSet((qB?.records ?? []).map((r: any) => r.id), [TC1]) && sameSet((qO?.records ?? []).map((r: any) => r.id), [TC1, TC2]) && passedReach(x1) && passedReach(xO), { qO: qO?.records?.map((r: any) => r.id) ?? qO, x1, xO })
    // the change screen and the submission (a finance seat applies directly — so the reach is asked before either)
    const req = (tx: string) => ({ transactionId: tx, valueType: "percent", value: 2.5, reason: "The seller asked for a reduction in writing.", effectiveDate: "2026-03-01", idempotencyKey: `w159-a1-term-change-${tx.slice(-2)}` })
    fresh(); const m3 = mark()
    const l2 = await quiet(() => TC.loadCommissionTermsForChange(G.__A1.db(), actor(BRK1), { transactionId: DA2 }))
    const r2 = await quiet(() => TC.requestCommissionTermChange(G.__A1.db(), actor(BRK1), req(DA2)))
    check("T49b NEGATIVE (RED AT BASE) — the office-1 broker opening, and submitting, a commission change on an office-2 deal: refused in words, ZERO adjustment / deal writes",
      reachRefused(l2) && reachRefused(r2) && touched(m3, "commission_adjustments") === 0 && touched(m3, "transactions") === 0, { l2, r2 })
    fresh()
    const l1 = await quiet(() => TC.loadCommissionTermsForChange(G.__A1.db(), actor(BRK1), { transactionId: DA1 }))
    const lO = await quiet(() => TC.loadCommissionTermsForChange(G.__A1.db(), actor(OWN), { transactionId: DA2 }))
    const rO = await quiet(() => TC.requestCommissionTermChange(G.__A1.db(), actor(OWN), req(DA2)))
    check("T49b POSITIVE — the office-1 broker opens office 1's deal and the owner office 2's; the owner passes the reach on submitting office 2's change",
      passedReach(l1) && passedReach(lO) && passedReach(rO), { l1, lO, rO })
  }

  // ═══ §11 — the remaining doors of the money (follow-up round): buyer's agreements, the closing question, the agreement governance
  // view, the deal's client fees, the settlement books, the admin agreement desk, the concessions list, the terms history and the
  // listing-agreement amendment — DRIVEN through their action doors with the stubbed session (lib/supabase/server's user) ════════
  const LEAD2: Ctx = { userId: U_LEADA2, agentId: AGA_L2, brokerageId: BA, userType: "team_lead", isTenantPrincipal: false }
  const asSeat = <R,>(ctx: Ctx, f: () => Promise<R>): Promise<any> => { seat(ctx); return quiet(f) }
  const REACH_WORDS = /office outside your assignment|another team|Not your deal|outside your team or office|not in your brokerage|outside your reach/
  const refusedAs = (r: any, re: RegExp) => !!r && (r.ok === false || r.success === false) && re.test(String(r.error))
  /** Passed the reach: a result (not a throw) that is not a reach refusal — a later refusal of the same door may follow. */
  const gatePassed = (r: any) => !!r && !r.__threw && !((r.ok === false || r.success === false) && (REACH_WORDS.test(String(r.error)) || /^forbidden$/.test(String(r.error))))
  check("§11 POSITIVE CONTROL — the reach-refusal finder recognises the rule's office and team words and passes a non-reach refusal",
    refusedAs({ ok: false, error: "This deal belongs to an office outside your assignment." }, REACH_WORDS) && refusedAs({ success: false, error: "forbidden: This record belongs to an agent on another team." }, REACH_WORDS)
      && !gatePassed({ success: false, error: "forbidden" }) && gatePassed({ success: false, error: "Buyer contact has no email" }) && !gatePassed({ __threw: "x" }))

  section("§11 · T50 — a buyer's agreement: drafted, sent, recorded signed, cancelled, listed and read only for an agent inside the seat's reach")
  {
    const BBA = await load("app/actions/buyer-broker-agreements.ts")
    check("the buyer's agreement doors load", !BBA.__err, BBA.__err)
    const C1 = id("f", 1), C2 = id("f", 2), K1 = id("f", 11), K2 = id("f", 12), K2P = id("f", 13), K2A = id("f", 14)
    const rows = () => {
      seed("contacts", [
        { id: C1, contact_id: id("f", 3), brokerage_id: BA, agent_id: AGA1, first_name: "Avery", email: "avery@example.test" },
        { id: C2, contact_id: id("f", 4), brokerage_id: BA, agent_id: AGA2, first_name: "Blake", email: "blake@example.test" },
      ])
      const k = (kid: string, agent: string, buyer: string, status: string, pct: number): Row => ({ id: kid, brokerage_id: BA, agent_id: agent, buyer_contact_id: buyer, status, agreement_type: "exclusive", commission_percentage: pct, commission_flat_amount: null, commission_payer: "seller", effective_date: null, expiration_date: null, signed_at: null, cancelled_by: null, created_at: "2026-03-01T00:00:00.000Z" })
      seed("buyer_broker_agreements", [k(K1, AGA1, C1, "draft", 2.75), k(K2, AGA2, C2, "draft", 2.5), k(K2P, AGA2, C2, "pending_signature", 2.4), k(K2A, AGA2, C2, "active", 2.3)])
    }
    const draft = (agentId: string | null, buyer: string) => ({ buyerContactId: buyer, ...(agentId ? { agentId } : {}), agreementType: "exclusive", commissionPercentage: 2.5, commissionPayer: "seller" })
    const status = (kid: string) => T("buyer_broker_agreements").find((r) => r.id === kid)?.status
    fresh(); rows(); const m = mark(), p0 = G.__A1.providers
    const cr = await asSeat(BRK1, () => BBA.createBBADraftAction(draft(AGA2, C2)))
    const dp = await asSeat(BRK1, () => BBA.dispatchBBAToSigningProviderAction(K2))
    const rs = await asSeat(LEAD1, () => BBA.recordSignedBBAAction({ agreementId: K2P, signedMethod: "wet_signature" }))
    const cx = await asSeat(BRK1, () => BBA.cancelBBAAction({ agreementId: K2A, reason: "Buyer withdrew in writing" }))
    check("T50 NEGATIVE (the finding; RED AT BASE) — the office-1 broker drafting in an office-2 agent's name, sending office 2's agreement for signature and cancelling office 2's, and team 1's lead recording team 2's signed: each refused in words, ZERO buyer-agreement writes, no e-sign provider reached",
      refusedAs(cr, OFFICE_REFUSAL) && refusedAs(dp, OFFICE_REFUSAL) && refusedAs(rs, TEAM_REFUSAL) && refusedAs(cx, OFFICE_REFUSAL)
        && touched(m, "buyer_broker_agreements") === 0 && G.__A1.providers === p0 && status(K2P) === "pending_signature" && status(K2A) === "active",
      { cr, dp, rs, cx, writes: touched(m, "buyer_broker_agreements") })
    const lB2 = await asSeat(BRK2, () => BBA.listAgentBBAsAction())
    const g1 = await asSeat(BRK1, () => BBA.getBBAForBuyerAction(C2))
    check("T50 NEGATIVE (RED AT BASE) — the office-2 broker admin (no agent record) listing the tenant's agreements sees none of office 1's; the office-1 broker reading an office-2 buyer's agreements receives none of them (no commission terms)",
      lB2?.ok === true && !ids(lB2.rows).includes(K1) && g1?.ok === true && (g1.agreements ?? []).length === 0, { lB2: ids(lB2?.rows), lB2r: lB2, g1: ids(g1?.agreements) })
    const lR = await withRefused("locations", () => asSeat(BRK2, () => BBA.listAgentBBAsAction()))
    check("T50 NEGATIVE (fail closed; RED AT BASE) — when the office roster cannot be read, the office-2 broker admin's list is refused in words, never the whole tenant's",
      lR?.ok === false && /could not be read/.test(String(lR.error)), lR)
    fresh(); rows()
    const crO = await asSeat(BRK1, () => BBA.createBBADraftAction(draft(AGA1, C1)))
    const crA = await asSeat(AG1, () => BBA.createBBADraftAction(draft(null, C1)))
    const dpA = await asSeat(AG2, () => BBA.dispatchBBAToSigningProviderAction(K2))
    const rsL = await asSeat(LEAD2, () => BBA.recordSignedBBAAction({ agreementId: K2P, signedMethod: "wet_signature" }))
    const cxB = await asSeat(BRK2, () => BBA.cancelBBAAction({ agreementId: K2A, reason: "Buyer withdrew in writing" }))
    const lO = await asSeat(OWN, () => BBA.listAgentBBAsAction()), lB = await asSeat(BRK2, () => BBA.listAgentBBAsAction())
    const gB = await asSeat(BRK2, () => BBA.getBBAForBuyerAction(C2)), gA = await asSeat(AG2, () => BBA.getBBAForBuyerAction(C2))
    const created = T("buyer_broker_agreements").filter((r) => ![K1, K2, K2P, K2A].includes(String(r.id))).map((r) => r.agent_id)
    check("T50 POSITIVE — the office-1 broker drafts for office 1's agent and agent 1 their own (both rows carry agent 1); agent 2 passes the reach to send their own (the fixture's buyer carries no embedded e-mail, so the door stops there — SIMULATED); team 2's lead records team 2's signed (active, the update counted); the office-2 broker admin cancels office 2's; the owner lists every agreement and the office-2 broker admin office 2's; office 2's broker admin and agent 2 read the office-2 buyer's",
      crO?.ok === true && crA?.ok === true && sameSet(created, [AGA1, AGA1]) && dpA?.ok === false && /no email/.test(String(dpA.error)) && rsL?.ok === true && status(K2P) === "active" && cxB?.ok === true && status(K2A) === "cancelled"
        && sameSet(ids(lO?.rows).filter((x) => [K1, K2, K2P, K2A].includes(x)), [K1, K2, K2P, K2A]) && sameSet(ids(lB?.rows), [K2, K2P, K2A]) && sameSet(ids(gB?.agreements), [K2, K2P, K2A]) && sameSet(ids(gA?.agreements), [K2, K2P, K2A]),
      { crO, crA, created, dpA, rsL, cxB, lO: ids(lO?.rows), lB: ids(lB?.rows), gB: ids(gB?.agreements), gA: ids(gA?.agreements) })
  }

  section("§11 · T51 — the closing question: its five layers, its closing review and an off-platform filing only for a deal inside the seat's reach (the roster says who, the deal desk says which)")
  {
    const CVA = await load("app/actions/commission-policy/closing-verification.ts"), CV = await load("lib/commission/closing-verification.ts")
    const CR = await load("app/actions/compliance/closing-review.ts"), VD = await load("app/actions/vendor-document-corrections.ts")
    check("the closing-question doors load", !CVA.__err && !CV.__err && !CR.__err && !VD.__err, { CVA: CVA.__err, CV: CV.__err, CR: CR.__err, VD: VD.__err })
    const filing = (tx: string) => ({ transactionId: tx, original: { rail: "documents", id: id("f", 21) }, onBehalfOf: { kind: "title" }, proof: { channel: "email", sender: "closer@title.example.test", receivedAt: "2026-03-04T10:00:00.000Z" }, fileName: "corrected-cd.pdf", contentType: "application/pdf", fileData: "JVBERi0xLjQK" })
    fresh(); storage(); const m = mark(), u0 = G.__A1.uploads ?? 0
    const vL = await asSeat(LEAD1, () => CVA.getClosingVerificationAction({ transactionId: DA2 }))
    const vB = await asSeat(BRK1, () => CVA.getClosingVerificationAction({ transactionId: DA2 }))
    const aB = await quiet(() => CV.recordClosingAttestation(G.__A1.db(), actor(BRK1), { transactionId: DA2, answer: "no_unrecorded_change" }))
    const rL = await asSeat(LEAD1, () => CR.getClosingReadinessAction({ transactionId: DA2 }))
    const fB = await asSeat(BRK1, () => VD.recordOffPlatformIssuerDocumentAction(filing(DA2)))
    check("T51 NEGATIVE (the finding; RED AT BASE) — team 1's lead and the office-1 broker opening a team-2 / office-2 deal's five layers, the office-1 broker answering its closing question, team 1's lead opening its closing review and the office-1 broker filing a title company's corrected document on it: each refused in words, ZERO compliance-log writes, nothing stored",
      refusedAs(vL, /Not your deal|another team/) && refusedAs(vB, OFFICE_REFUSAL) && aB?.ok === false && /^forbidden: .*office outside your assignment/.test(String(aB.error)) && refusedAs(rL, /outside your team or office/) && refusedAs(fB, /outside your team or office/)
        && touched(m, "transaction_compliance_log") === 0 && (G.__A1.uploads ?? 0) === u0,
      { vL, vB, aB, rL, fB, log: touched(m, "transaction_compliance_log"), uploads: (G.__A1.uploads ?? 0) - u0 })
    fresh(); storage()
    const vO = await asSeat(OWN, () => CVA.getClosingVerificationAction({ transactionId: DA2 }))
    const vL1 = await asSeat(LEAD1, () => CVA.getClosingVerificationAction({ transactionId: DA1 }))
    const vC = await asSeat(CO, () => CVA.getClosingVerificationAction({ transactionId: DA2 }))
    const vA = await asSeat(AG2, () => CVA.getClosingVerificationAction({ transactionId: DA2 }))
    const rO = await asSeat(OWN, () => CR.getClosingReadinessAction({ transactionId: DA2 }))
    const aO = await quiet(() => CV.recordClosingAttestation(G.__A1.db(), actor(OWN), { transactionId: DA2, answer: "no_unrecorded_change" }))
    const aB1 = await quiet(() => CV.recordClosingAttestation(G.__A1.db(), actor(BRK1), { transactionId: DA1, answer: "no_unrecorded_change" }))
    const fO = await asSeat(OWN, () => VD.recordOffPlatformIssuerDocumentAction(filing(DA2)))
    check("T51 POSITIVE — the owner, team 1's lead on team 1's deal, the compliance officer and the deal's own agent pass the gate to the five layers; the owner passes to the closing review, to the filing, and to answering office 2's question, the office-1 broker to answering office 1's",
      gatePassed(vO) && gatePassed(vL1) && gatePassed(vC) && gatePassed(vA) && gatePassed(rO) && gatePassed(aO) && gatePassed(aB1) && gatePassed(fO), { vO, vL1, vC, vA, rO, aO, aB1, fO })
  }

  section("§11 · T52 — the agreement governance view, a terms proposal and one deal's referral agreements only for agents inside the seat's reach")
  {
    const AG = await load("app/actions/commission-policy/agreements.ts")
    check("the agreement governance doors load", !AG.__err, AG.__err)
    const CSG1 = id("f", 31), CSG2 = id("f", 32), SCAN = id("f", 33)
    const rows = () => {
      seed("contract_signatures", [CSG1, CSG2].map((cid, i) => ({ id: cid, brokerage_id: BA, agent_id: i === 0 ? AGA1 : AGA2, contract_type: "commission_agreement", esign_status: "fully_signed", fully_signed_at: "2026-01-02T00:00:00.000Z", effective_date: "2026-01-05", amends_contract_signature_id: null, field_values: null, document_url: null })))
      seed("documents", [{ id: SCAN, brokerage_id: BA, classification: "commission_agreement", scanned_at: "2026-01-03T00:00:00.000Z", summary: "Commission agreement scan", classification_confidence: "high", transaction_id: null, created_at: "2026-01-03T00:00:00.000Z" }])
    }
    const agentsOf = (r: any) => ((r?.agents ?? []) as Row[]).map((a) => String(a.agentId))
    fresh(); rows()
    const gB = await asSeat(BRK1, () => AG.listAgentAgreementGovernanceAction())
    const pB = await asSeat(BRK1, () => AG.proposeAgreementTermsAction({ contractSignatureId: CSG2 }))
    const rB = await asSeat(BRK1, () => AG.listDealReferralAgreementsAction({ transactionId: DA2 }))
    check("T52 NEGATIVE (the finding; RED AT BASE) — the office-1 broker's governance view holds no office-2 agent and none of the tenant's unowned scans; proposing terms from an office-2 agent's agreement and reading an office-2 deal's referral fees are refused in words",
      gB?.success === true && !agentsOf(gB).includes(AGA2) && (gB.scans ?? []).length === 0 && refusedAs(pB, OFFICE_REFUSAL) && refusedAs(rB, OFFICE_REFUSAL),
      { gB: agentsOf(gB), scans: gB?.scans?.length, gBr: gB?.success === false ? gB : undefined, pB, rB })
    const gO = await asSeat(OWN, () => AG.listAgentAgreementGovernanceAction())
    const pB1 = await asSeat(BRK1, () => AG.proposeAgreementTermsAction({ contractSignatureId: CSG1 })), pO = await asSeat(OWN, () => AG.proposeAgreementTermsAction({ contractSignatureId: CSG2 }))
    const rB1 = await asSeat(BRK1, () => AG.listDealReferralAgreementsAction({ transactionId: DA1 })), rO = await asSeat(OWN, () => AG.listDealReferralAgreementsAction({ transactionId: DA2 }))
    check("T52 POSITIVE — the owner's view holds agents 1 and 2 and the scan; the office-1 broker's holds agent 1; the office-1 broker proposes from office 1's agreement and reads office 1's deal, the owner office 2's",
      gO?.success === true && agentsOf(gO).includes(AGA1) && agentsOf(gO).includes(AGA2) && (gO.scans ?? []).length === 1 && agentsOf(gB).includes(AGA1)
        && pB1?.success === true && pO?.success === true && rB1?.success === true && rO?.success === true, { gO: agentsOf(gO), pB1, pO, rB1, rO })
  }

  section("§11 · T53 — one deal's client-agreement fees: staff read them only for a deal inside their reach")
  {
    const CFA = await load("app/actions/commission-policy/client-agreement-fees.ts")
    check("the client-fee doors load", !CFA.__err, CFA.__err)
    fresh()
    const fL = await asSeat(LEAD1, () => CFA.listClientAgreementFeesAction({ transactionId: DA2 }))
    const fB = await asSeat(BRK1, () => CFA.listClientAgreementFeesAction({ transactionId: DA2 }))
    check("T53 NEGATIVE (the finding; RED AT BASE) — team 1's lead and the office-1 broker opening a team-2 / office-2 deal's client fees: refused in the deal desk's words",
      refusedAs(fL, /Not your deal/) && refusedAs(fB, OFFICE_REFUSAL), { fL, fB })
    const fL1 = await asSeat(LEAD1, () => CFA.listClientAgreementFeesAction({ transactionId: DA1 })), fO = await asSeat(OWN, () => CFA.listClientAgreementFeesAction({ transactionId: DA2 }))
    const fC = await asSeat(CO, () => CFA.listClientAgreementFeesAction({ transactionId: DA2 })), fA = await asSeat(AG2, () => CFA.listClientAgreementFeesAction({ transactionId: DA2 }))
    const fA1 = await asSeat(AG1, () => CFA.listClientAgreementFeesAction({ transactionId: DA2 }))
    check("T53 POSITIVE — team 1's lead opens team 1's deal, the owner and the compliance officer office 2's, the deal's own agent theirs; CONTROL: an agent not on the deal is refused (as at base)",
      gatePassed(fL1) && gatePassed(fO) && gatePassed(fC) && gatePassed(fA) && refusedAs(fA1, /^forbidden$/), { fL1, fO, fC, fA, fA1 })
  }

  section("§11 · T54 — the settlement books: what is owed, what was paid and what was reversed only on deals inside the finance seat's reach")
  {
    const PT = await load("app/actions/commission-policy/payout-topology.ts")
    check("the settlement doors load", !PT.__err, PT.__err)
    const PAY2 = id("f", 41)
    const pay = () => seed("commission_settlement_payments", [{ id: PAY2, brokerage_id: BA, transaction_id: DA2, edge_key: `b>agent:${AGA2}`, leg: "brokerage_to_agent", entry_type: "payment", amount_cents: 700000, reverses_payment_id: null, method: "check", paid_on: "2026-03-05", reference: "CHK-2", verification_status: "attested", idempotency_key: "w159-a1-pay2", created_at: "2026-03-05T00:00:00.000Z" }])
    const txs = (r: any) => ((r?.rows ?? []) as Row[]).map((x) => String(x.transactionId))
    fresh(); pay(); const m = mark()
    const vB = await asSeat(BRK1, () => PT.getCommissionSettlementViewAction({ page: 0 }))
    const xB = await asSeat(BRK1, () => PT.reverseCommissionSettlementPaymentAction({ transactionId: DA2, paymentId: PAY2, reason: "The check came back unpaid." }))
    check("T54 NEGATIVE (the finding; RED AT BASE) — the office-1 broker's settlement view holds no office-2 deal, and reversing the brokerage's payment on an office-2 deal is refused in words (ZERO settlement-ledger writes)",
      vB?.success === true && !txs(vB).includes(DA2) && refusedAs(xB, /^forbidden: /) && touched(m, "commission_settlement_payments") === 0, { vB: txs(vB), vBr: vB?.success ? undefined : vB, xB })
    const vR = await withRefused("locations", () => asSeat(BRK1, () => PT.getCommissionSettlementViewAction({ page: 0 })))
    check("T54 NEGATIVE (fail closed; RED AT BASE) — when the office roster cannot be read, the office-1 broker's settlement view is refused in words, never the whole tenant's",
      vR?.success === false && /could not be read/.test(String(vR.error)), vR)
    fresh(); pay()
    const vO = await asSeat(OWN, () => PT.getCommissionSettlementViewAction({ page: 0 }))
    const xO = await asSeat(OWN, () => PT.reverseCommissionSettlementPaymentAction({ transactionId: DA2, paymentId: PAY2, reason: "The check came back unpaid." }))
    check("T54 POSITIVE — the owner's view holds both offices' deals and the office-1 broker's office 1's; the owner passes the reversal's finance rule on office 2's payment",
      vO?.success === true && txs(vO).includes(DA1) && txs(vO).includes(DA2) && txs(vB).includes(DA1) && !/^forbidden/.test(String(xO?.error ?? "")) && !xO?.__threw, { vO: txs(vO), xO })
  }

  section("§11 · T55 — the admin agreement desk: one agent's agreement status read, and an agreement sent, only for an agent inside the finance seat's reach")
  {
    const CA = await load("app/actions/admin/commission-agreement.ts")
    check("the admin agreement desk loads", !CA.__err, CA.__err)
    fresh(); const m = mark()
    const sB = await asSeat(BRK1, () => CA.getCommissionAgreementStatusAction(U_AGA2))
    const nB = await asSeat(BRK1, () => CA.sendCommissionAgreementAction({ targetUserId: U_AGA2, formId: id("f", 51), fieldValues: { split: "70" } }))
    check("T55 NEGATIVE (the finding; RED AT BASE) — the office-1 broker reading an office-2 agent's agreement status and sending them an agreement: refused in words, ZERO contract_signatures writes",
      refusedAs(sB, OFFICE_REFUSAL) && refusedAs(nB, OFFICE_REFUSAL) && touched(m, "contract_signatures") === 0, { sB, nB })
    const sB1 = await asSeat(BRK1, () => CA.getCommissionAgreementStatusAction(U_AGA1)), sO = await asSeat(OWN, () => CA.getCommissionAgreementStatusAction(U_AGA2))
    const sL = await asSeat(LEAD1, () => CA.getCommissionAgreementStatusAction(U_AGA1)), sL2 = await asSeat(LEAD1, () => CA.getCommissionAgreementStatusAction(U_AGA2))
    check("T55 POSITIVE — the office-1 broker reads office 1's agent's status, the owner office 2's; team 1's lead reads their member's (the lead lane, unchanged); CONTROL: team 1's lead is refused team 2's agent (as at base)",
      sB1?.ok === true && sO?.ok === true && sL?.ok === true && sL2?.ok === false, { sB1, sO, sL, sL2 })
  }

  section("§11 · T56 — one deal's concessions: a finance seat reads (and is offered to decide) them only for a deal inside its reach")
  {
    const CP = await load("app/actions/commission-policy/commission-policy.ts")
    check("the concession doors load", !CP.__err, CP.__err)
    const AD2 = id("f", 61), AD1 = id("f", 62)
    const rows = () => seed("commission_adjustments", [AD2, AD1].map((aid, i) => ({ id: aid, brokerage_id: BA, transaction_id: i === 0 ? DA2 : DA1, adjustment_type: "discount", applies_to: "gross", direction: "credit", value_type: "flat", value: 615, approval_status: "requested", concession_agent_id: i === 0 ? AGA2 : AGA1, is_active: true, created_at: "2026-03-01T00:00:00.000Z" })))
    const has = (r: any, x: string) => ((r?.concessions ?? []) as Row[]).some((c) => c.id === x)
    fresh(); rows()
    const lB = await asSeat(BRK1, () => CP.listAgentConcessionsAction(DA2))
    check("T56 NEGATIVE (the finding; RED AT BASE) — the office-1 broker opening an office-2 deal's concessions is refused, and is not offered the decision", refusedAs(lB, /^forbidden$/) && !has(lB, AD2), lB)
    const lB1 = await asSeat(BRK1, () => CP.listAgentConcessionsAction(DA1)), lO = await asSeat(OWN, () => CP.listAgentConcessionsAction(DA2)), lA = await asSeat(AG2, () => CP.listAgentConcessionsAction(DA2))
    check("T56 POSITIVE — the office-1 broker reads and may decide office 1's deal's concession, the owner office 2's; the deal's own agent reads theirs and is not offered the decision",
      lB1?.success === true && lB1.canDecide === true && has(lB1, AD1) && lO?.success === true && lO.canDecide === true && has(lO, AD2) && lA?.success === true && lA.canDecide === false && has(lA, AD2), { lB1, lO, lA })
  }

  section("§11 · T57 — the commission terms history: each agent's and team's agreed terms only inside the finance seat's reach")
  {
    const HI = await load("app/actions/commission-agreement-history.ts")
    check("the terms history door loads", !HI.__err, HI.__err)
    const rows = () => {
      seed("agent_commission_profile_versions", [AGA1, AGA2].map((a, i) => ({ id: id("f", 71 + i), brokerage_id: BA, agent_id: a, effective_from: "2026-01-01", terms: { agent_split_percent: 70 + i }, recorded_at: "2026-01-01T00:00:00.000Z" })))
      seed("team_commission_profiles", [TA1, TA2].map((t, i) => ({ id: id("f", 73 + i), brokerage_id: BA, team_id: t, effective_date: "2026-01-01", team_split_type: "percent", team_split_value: 10 + i, cap_amount: null, created_at: "2026-01-01T00:00:00.000Z" })))
    }
    const agentsOf = (r: any) => ((r?.agents ?? []) as Row[]).map((a) => String(a.agentId)), teamsOf = (r: any) => ((r?.teams ?? []) as Row[]).map((t) => String(t.teamId))
    fresh(); rows()
    const hB = await asSeat(BRK1, () => HI.listCommissionAgreementHistoryAction())
    check("T57 NEGATIVE (the finding; RED AT BASE) — the office-1 broker's terms history holds no office-2 agent and no office-2 team",
      hB?.ok === true && !agentsOf(hB).includes(AGA2) && !teamsOf(hB).includes(TA2), { a: agentsOf(hB), t: teamsOf(hB), hB: hB?.ok ? undefined : hB })
    const hO = await asSeat(OWN, () => HI.listCommissionAgreementHistoryAction())
    check("T57 POSITIVE — the owner's history holds both agents and both teams; the office-1 broker's holds office 1's agent and team",
      hO?.ok === true && sameSet(agentsOf(hO), [AGA1, AGA2]) && sameSet(teamsOf(hO), [TA1, TA2]) && sameSet(agentsOf(hB), [AGA1]) && sameSet(teamsOf(hB), [TA1]), { o: [agentsOf(hO), teamsOf(hO)], b: [agentsOf(hB), teamsOf(hB)] })
  }

  section("§11 · T58 — an executed amendment to a listing agreement is recorded only for a listing inside the seat's reach")
  {
    const LA = await load("app/actions/seller-listing/listing-agreement-amendment.ts")
    check("the listing-agreement amendment door loads", !LA.__err, LA.__err)
    const LS1 = id("f", 81), LS2 = id("f", 82)
    const rows = () => seed("listings", [{ id: LS1, brokerage_id: BA, agent_id: AGA1, status: "active" }, { id: LS2, brokerage_id: BA, agent_id: AGA2, status: "active" }])
    const amend = (ls: string) => ({ listingId: ls, documentId: id("f", 83), executedOn: "2026-02-01", sellerRequestedMlsLiveDate: "2026-04-01" })
    fresh(); rows(); const m = mark()
    const aL = await asSeat(LEAD1, () => LA.recordListingAgreementAmendmentAction(amend(LS2)))
    const aB = await asSeat(BRK1, () => LA.recordListingAgreementAmendmentAction(amend(LS2)))
    check("T58 NEGATIVE (the finding; RED AT BASE) — team 1's lead and the office-1 broker amending a team-2 / office-2 seller's listing agreement: refused in words, ZERO contract-term writes",
      refusedAs(aL, TEAM_REFUSAL) && refusedAs(aB, OFFICE_REFUSAL) && touched(m, "contract_term_versions") === 0, { aL, aB })
    const aL2 = await asSeat(LEAD2, () => LA.recordListingAgreementAmendmentAction(amend(LS2))), aA = await asSeat(AG2, () => LA.recordListingAgreementAmendmentAction(amend(LS2)))
    const aO = await asSeat(OWN, () => LA.recordListingAgreementAmendmentAction(amend(LS2))), aA1 = await asSeat(AG1, () => LA.recordListingAgreementAmendmentAction(amend(LS2)))
    check("T58 POSITIVE — team 2's lead, the listing's own agent and the owner pass the reach (the fixture holds no executed agreement, so the amendment's own rule refuses next — SIMULATED); CONTROL: another agent is refused (as at base)",
      gatePassed(aL2) && gatePassed(aA) && gatePassed(aO) && refusedAs(aA1, /Only the listing's agent/), { aL2, aA, aO, aA1 })
  }

  // ═══ §12 — THE RESUME: owner rulings OC-2, OC-10, OC-11, OC-13 (owner canaries 3, 23, 24, 32, 33, 34, 35; gate G159-19) ══════
  // m1365 (OWNER SQL PACKET — NOT APPLIED) adds vendors.sponsor_location_id and the agreements' location_id + responsible_brokerage.
  // Where the packet matters a canary runs on a database WITH those columns (as after the owner applies it) and on one WITHOUT them
  // (today's live schema: a read naming an absent column gets 42703, and a write naming one is refused WHOLE with PGRST204, as
  // PostgREST answers each — CLAUDE.md §3).
  const NOT_APPLIED: MemOptions = { missingColumns: { vendors: ["sponsor_location_id"], buyer_broker_agreements: ["location_id", "responsible_brokerage"], listing_agreements: ["location_id", "responsible_brokerage"] } }
  const notApplied = () => { const m = fresh(NOT_APPLIED); G.__A1.pgrst204 = NOT_APPLIED.missingColumns; return m }
  const AGA4 = id("c", 8), U_AGA4 = id("a", 15)
  const AG4: Ctx = { userId: U_AGA4, agentId: AGA4, brokerageId: BA, userType: "agent", isTenantPrincipal: false }
  /** Each office's OWN licensed identity (and the tenant's), plus an agent with no office — distinct names, so a wrong one is found. */
  const offices = () => {
    const t = (G.__A1.mem as MemClient).tables
    Object.assign(t.brokerages.find((b) => b.id === BA)!, { name: "Coastline Holdings", license_number: "T-0001", license_state: "FL", address: "9 Main St", city: "Pace", state: "FL", zip: "32571", phone: "555-0100" })
    Object.assign(t.locations.find((l) => l.id === LA1)!, { legal_name: "Harbor Realty LLC", license_number: "H-1111", license_state: "FL", address: "1 Harbor Way", city: "Destin", state: "FL", seat_cap: 12 })
    Object.assign(t.locations.find((l) => l.id === LA2)!, { legal_name: "Summit Realty LLC", license_number: "S-2222", license_state: "FL", address: "2 Summit Rd", city: "Navarre", state: "FL", seat_cap: 7 })
    const clear = { license_expiry: "2099-12-31", ce_hours_required: 0, ce_hours_completed: 0, ce_cycle_end_date: "2099-12-31", ethics_due_date: "2099-12-31" }
    for (const a of t.agents.filter((x) => x.brokerage_id === BA)) Object.assign(a, clear)
    seed("users", [{ id: U_AGA4, brokerage_id: BA, user_type: "agent", platform_role: null, location_id: null, team_id: null, email: "agent4@harbor.test", deleted_at: null }])
    seed("agents", [{ id: AGA4, user_id: U_AGA4, brokerage_id: BA, team_id: null, location_id: null, is_active: true, ...clear }])
  }
  /** Office 2 closes: tenant A has ONE active office. */
  const singleOffice = () => { Object.assign(T("locations").find((l) => l.id === LA2)!, { status: "inactive" }) }
  const ledgerOf = (action: string) => T("agent_action_ledger").filter((r) => r.action === action)
  const providersAt12 = G.__A1.providers

  section("§12 · T59 — owner canary 3: an office broker opens ONLY their office's billing; payment, refunds and the tenant account stay with the owner / finance")
  {
    const BL = await load("app/actions/billing.ts")
    check("the billing doors load", !BL.__err, BL.__err)
    const SUB = id("f", 91), INV = id("f", 92)
    const acct = () => {
      offices()
      seed("subscriptions", [{ id: SUB, brokerage_id: BA, status: "active", tier_id: null, stripe_customer_id: null, created_at: "2026-01-01T00:00:00.000Z" }])
      seed("billing_invoices", [{ id: INV, brokerage_id: BA, invoice_date: "2026-02-01", amount_due: 4321.09, status: "paid" }])
    }
    const PAY_WORDS = /Payment-method, refund and payment changes need the tenant owner's or finance's authority/
    const ACCOUNT_WORDS = /The workspace's own account is opened by the tenant owner or finance/
    const officesOf = (v: any) => ((v?.offices ?? []) as Row[]).map((o) => String(o.id))
    fresh(); acct()
    const m = mark(), p0 = G.__A1.providers
    const vB = await asSeat(BRK1, () => BL.getOfficeBillingViewAction())
    const subB = await asSeat(BRK1, () => BL.getCurrentSubscription())
    const invB = await asSeat(BRK1, () => BL.getInvoiceHistory())
    const portalB = await asSeat(BRK1, () => BL.createBrokerageBillingPortalAction())
    const saveB = await asSeat(BRK1, () => BL.acceptCancellationSaveOfferAction())
    const checkoutB = await asSeat(BRK1, () => BL.startSubscriptionCheckout(BA, id("f", 93), "monthly"))
    const cancelB = await asSeat(BRK1, () => BL.cancelSubscription(SUB))
    const seatsB = await asSeat(BRK1, () => BL.getSeatDoorAction())
    check("T59 NEGATIVE (the finding; RED AT BASE) — the office-1 broker's billing page holds Harbor Office only (no Summit Office, no tenant aggregate); the tenant's subscription and the platform's invoices are not theirs; the card portal, the save offer, a checkout, cancelling and the seat door are refused in the rule's words; ZERO writes, no payment rail reached",
      vB?.ok === true && vB.scope === "offices" && sameSet(officesOf(vB), [LA1]) && vB.tenantVendorAggregate === null && !/Summit/.test(blob(vB))
        && subB === null && Array.isArray(invB) && invB.length === 0 && !mentionsFigure(blob(invB), "4321.09")
        && refusedAs(portalB, PAY_WORDS) && refusedAs(saveB, PAY_WORDS) && PAY_WORDS.test(String(checkoutB?.__threw)) && PAY_WORDS.test(String(cancelB?.__threw)) && refusedAs(seatsB, ACCOUNT_WORDS)
        && moneyWrites(m).length === 0 && G.__A1.providers === p0,
      { vB, subB, invB, portalB, saveB, checkoutB, cancelB, seatsB, writes: moneyWrites(m).map((w) => `${w.op} ${w.table}`) })
    const v2 = await asSeat(BRK2, () => BL.getOfficeBillingViewAction()), vA = await asSeat(AG1, () => BL.getOfficeBillingViewAction())
    check("T59 NEGATIVE (RED AT BASE) — the office-2 broker admin's billing page holds Summit Office only; an agent is refused billing in words",
      v2?.ok === true && sameSet(officesOf(v2), [LA2]) && vA?.ok === false && /Billing is opened by the tenant owner, finance or an office's broker/.test(String(vA.error)), { v2, vA })
    const vO = await asSeat(OWN, () => BL.getOfficeBillingViewAction())
    const subO = await asSeat(OWN, () => BL.getCurrentSubscription())
    const invO = await asSeat(OWN, () => BL.getInvoiceHistory())
    const portalO = await asSeat(OWN, () => BL.createBrokerageBillingPortalAction())
    const seatsL = await asSeat(LEAD1, () => BL.getSeatDoorAction())
    check("T59 POSITIVE — the owner opens the tenant account: both offices (seat caps 12 and 7) and the vendor aggregate, the subscription and the invoice, and passes the reach to the card portal; a team lead keeps the commerce roster's seat door (no books reach is asked of them)",
      vO?.ok === true && vO.scope === "tenant" && sameSet(officesOf(vO), [LA1, LA2]) && (vO.offices as Row[]).find((o) => o.id === LA1)?.seatCap === 12 && !!vO.tenantVendorAggregate
        && subO?.id === SUB && ids(invO).includes(INV) && !refusedAs(portalO, PAY_WORDS) && !portalO?.__threw && !refusedAs(seatsL, ACCOUNT_WORDS) && !refusedAs(seatsL, PAY_WORDS) && !seatsL?.__threw,
      { vO, subO: subO?.id ?? subO, invO: ids(invO), portalO, seatsL })
    fresh(); acct(); singleOffice()
    const subS = await asSeat(BRK1, () => BL.getCurrentSubscription()), vS = await asSeat(BRK1, () => BL.getOfficeBillingViewAction())
    check("T59 POSITIVE — a tenant with ONE active office: its broker opens the tenant account exactly as before (the subscription, the tenant scope) — no single-office tenant loses a door",
      subS?.id === SUB && vS?.ok === true && vS.scope === "tenant", { subS: subS?.id ?? subS, vS })
    fresh(); acct()
    const vR = await withRefused("locations", () => asSeat(BRK1, () => BL.getOfficeBillingViewAction()))
    check("T59 NEGATIVE (fail closed; RED AT BASE) — when the office roster cannot be read, the office broker's billing page is refused in words, never the tenant's",
      vR?.ok === false && /could not be read/.test(String(vR.error)) && (vR.offices ?? []).length === 0, vR)
  }

  section("§12 · T60 — owner canary 23: a buyer's agreement names the LOCATION brokerage (the agent's office) on the draft, the record, the ledger and the card the buyer signs")
  {
    const BBA = await load("app/actions/buyer-broker-agreements.ts"), CI = await load("lib/brokerage/compliance-identity.ts")
    check("the buyer's agreement doors and the responsible-office resolver load", !BBA.__err && !CI.__err && typeof CI.resolveResponsibleOfficeBrokerage === "function", { BBA: BBA.__err, CI: CI.__err })
    const C1 = id("f", 1), C2 = id("f", 2), C4 = id("f", 5), K9 = id("f", 12)
    const buyers = () => seed("contacts", [
      { id: C1, contact_id: id("f", 3), brokerage_id: BA, agent_id: AGA1, first_name: "Avery", email: "avery@example.test" },
      { id: C2, contact_id: id("f", 4), brokerage_id: BA, agent_id: AGA2, first_name: "Blake", email: "blake@example.test" },
      { id: C4, contact_id: id("f", 6), brokerage_id: BA, agent_id: AGA4, first_name: "Casey", email: "casey@example.test" },
    ])
    const draft = (buyer: string) => ({ buyerContactId: buyer, agreementType: "exclusive", commissionPercentage: 2.5, commissionPayer: "seller" })
    const rowsOf = () => T("buyer_broker_agreements")
    const landed = (from: number) => moneyWrites(from).filter((w) => w.table === "buyer_broker_agreements" && w.op === "insert").length
    fresh(); offices(); buyers()
    const d1 = await asSeat(AG1, () => BBA.createBBADraftAction(draft(C1)))
    const d2 = await asSeat(AG2, () => BBA.createBBADraftAction(draft(C2)))
    const r1 = rowsOf().find((r) => r.id === d1?.agreementId), r2 = rowsOf().find((r) => r.id === d2?.agreementId)
    const led = ledgerOf("transaction.buyer_agreement.draft").map((l) => l.detail?.responsible_brokerage?.location_id)
    check("T60 POSITIVE (m1365 applied; RED AT BASE) — agent 1's draft names Harbor Realty LLC (Harbor Office) and the OFFICE's license, never the parent tenant; agent 2's names Summit Realty LLC; each row records its office (location_id) and what it named; the draft's ledger row carries the same office",
      d1?.ok === true && /Harbor Realty LLC \(Harbor Office\)/.test(String(d1.responsibleBrokerage)) && /H-1111/.test(String(d1.responsibleBrokerage)) && !/Coastline|T-0001/.test(String(d1.responsibleBrokerage))
        && d2?.ok === true && /Summit Realty LLC/.test(String(d2.responsibleBrokerage)) && /S-2222/.test(String(d2.responsibleBrokerage))
        && r1?.location_id === LA1 && r1?.responsible_brokerage?.legal_name === "Harbor Realty LLC" && r2?.location_id === LA2 && r2?.responsible_brokerage?.license_number === "S-2222"
        && led.includes(LA1) && led.includes(LA2),
      { d1, d2, r1: r1 && [r1.location_id, r1.responsible_brokerage], r2: r2 && r2.location_id, led })
    let m = mark()
    const d4 = await asSeat(AG4, () => BBA.createBBADraftAction(draft(C4)))
    check("T60 NEGATIVE (RED AT BASE) — an agent with NO office in a multi-office tenant is refused in words before anything is written (an agreement never guesses its supervising office), ZERO agreement rows",
      d4?.ok === false && /not assigned to an office/.test(String(d4.error)) && landed(m) === 0, d4)
    notApplied(); offices(); buyers(); m = mark()
    const n1 = await asSeat(AG1, () => BBA.createBBADraftAction(draft(C1)))
    const n1Refusals = G.__A1.pgrst204Hits
    check("T60 NEGATIVE (m1365 NOT applied — today's live schema; RED AT BASE) — a multi-office tenant's draft is refused in words: the record cannot yet name its office, so nothing is drafted (the insert naming the office was REACHED and refused PGRST204 exactly once, and wrote nothing: ZERO rows)",
      n1?.ok === false && /cannot yet name the office/.test(String(n1.error)) && n1Refusals === 1 && landed(m) === 0 && rowsOf().length === 0, { n1, n1Refusals })
    notApplied(); offices(); buyers(); singleOffice(); m = mark()
    const s1 = await asSeat(AG1, () => BBA.createBBADraftAction(draft(C1)))
    check("T60 POSITIVE (m1365 NOT applied) — a tenant with ONE active office keeps drafting as before: after the one PGRST204 refusal, one row, written without the absent columns, naming its one office",
      s1?.ok === true && G.__A1.pgrst204Hits === 1 && landed(m) === 1 && rowsOf().length === 1 && !("location_id" in (rowsOf()[0] ?? {})) && /Harbor Realty LLC/.test(String(s1.responsibleBrokerage)), { s1, hits: G.__A1.pgrst204Hits, rows: rowsOf() })
    // An existing agreement names the office RECORDED on it (applied), else the agent's office now (not applied); never another tenant's.
    const k9 = (rec: boolean) => seed("buyer_broker_agreements", [{ id: K9, brokerage_id: BA, agent_id: AGA1, status: "pending_signature", ...(rec ? { location_id: LA2 } : {}) }])
    const named = (b: string) => quiet(() => CI.agreementResponsibleOffice(G.__A1.db(), { table: "buyer_broker_agreements", id: K9, brokerageId: b, agentId: AGA1 }))
    fresh(); offices(); k9(true); const recd = await named(BA)
    notApplied(); offices(); k9(false); const now1 = await named(BA), cross = await named(BB)
    check("T60 POSITIVE — an agreement already drafted names the office recorded on it (Summit, though the agent now sits in Harbor); without the column it names the agent's office now; NEGATIVE: read against another tenant, it names no office of that tenant",
      recd?.ok === true && /Summit Realty LLC/.test(String(recd.line)) && now1?.ok === true && /Harbor Realty LLC/.test(String(now1.line)) && cross?.ok === false, { recd, now1, cross })
    // The card the buyer signs (rendered with react-dom/server).
    const React = await import("react")
    const { renderToStaticMarkup } = await import("react-dom/server")
    const SC = await load("app/components/portal/BuyerBrokerAgreementSignCard.tsx")
    check("the buyer's signing card loads (react-dom/server renders it)", !SC.__err && typeof SC.BuyerBrokerAgreementSignCard === "function", SC.__err ?? Object.keys(SC))
    const props = { agreementId: K9, agreementType: "exclusive", commissionLine: "2.5% paid by the seller.", expirationDate: null, agentName: "Avery Agent" }
    const html = (line: string | null) => { try { return typeof SC.BuyerBrokerAgreementSignCard === "function" ? renderToStaticMarkup(React.createElement(SC.BuyerBrokerAgreementSignCard, { ...props, brokerageLine: line })) : "" } catch (e) { return `THREW ${String(e)}` } }
    const withLine = html("Harbor Realty LLC (Harbor Office) · License H-1111 (FL)"), noLine = html(null)
    check("T60 POSITIVE (RED AT BASE) — the card the buyer signs says which licensed office the agreement is with (rendered)",
      /Your agreement is with Harbor Realty LLC \(Harbor Office\)/.test(withLine) && /supervises Avery Agent/.test(withLine), withLine.slice(0, 700))
    const card = stripComments(raw("app/components/portal/BuyerBrokerAgreementSignCard.tsx"))
    const gatedSign = (src: string) => /disabled=\{[^}]*!brokerageLine[^}]*\}/.test(src)
    check("T60 NEGATIVE (RED AT BASE) — when the office cannot be confirmed the card says so, and its Sign button is held until it is (stripped source); POSITIVE CONTROL: the finder recognises the held button and passes the base shape",
      /could not be confirmed yet/.test(noLine) && gatedSign(card) && gatedSign("<Button disabled={!consented || !brokerageLine}>") && !gatedSign("<Button disabled={!consented || isSigning}>"), noLine.slice(0, 700))
  }

  section("§12 · T61 — owner canary 24: a seller's (listing) agreement names the LOCATION brokerage on its form, and the send records it — or refuses before the envelope")
  {
    const LK = await load("lib/kernel/listings.ts"), LKA = await load("app/actions/listings-kernel.ts")
    check("the listing form and the listing agreement send load", !LK.__err && !LKA.__err, { LK: LK.__err, LKA: LKA.__err })
    const LS1 = id("f", 81), LS2 = id("f", 82), LS4 = id("f", 84)
    // The form's read embeds the seller, the agent and the agent's tenant (the fake has no embeds): it is answered with this row.
    const formRow = (ls: string, agentId: string): Row => ({
      id: ls, address: "5 Gulf Dr", city: "Destin", state: "FL", zip: "32541", list_price: 650000, bedrooms: 3, bathrooms: 2, sqft: 1800, property_type: "single_family",
      seller: { id: id("f", 85), first_name: "Sam", last_name: "Seller", email: "sam@example.test", phone: null },
      agent: { id: agentId, brokerage_id: BA, users: { first_name: "Avery", last_name: "Agent", email: "agent@harbor.test" }, license_number: "A-777", license_state: "FL",
        brokerage: { name: "Coastline Holdings", address: "9 Main St", address_line2: null, city: "Pace", state: "FL", zip: "32571", phone: "555-0100", license_number: "T-0001" } },
    })
    const prefill = async (ctx: Ctx, ls: string, agentId: string) => { G.__A1.fixed = { listings: formRow(ls, agentId) }; try { return await asSeat(ctx, () => LK.prefillListingFormFromRecord({ listingId: ls })) } finally { G.__A1.fixed = null } }
    fresh(); offices()
    const p1 = await prefill(AG1, LS1, AGA1), p2 = await prefill(AG2, LS2, AGA2), p4 = await prefill(AG4, LS4, AGA4)
    const f1 = p1?.prefillData ?? {}, f2 = p2?.prefillData ?? {}
    check("T61 POSITIVE (RED AT BASE) — the listing agreement form names agent 1's office (Harbor Realty LLC, its license H-1111, its address) and agent 2's (Summit Realty LLC, S-2222) — never the parent tenant's name or license",
      p1?.success === true && f1.brokerageName === "Harbor Realty LLC" && f1.brokerageLicense === "H-1111" && /1 Harbor Way/.test(String(f1.brokerageAddress))
        && p2?.success === true && f2.brokerageName === "Summit Realty LLC" && f2.brokerageLicense === "S-2222" && !/Coastline|T-0001/.test(blob([f1.brokerageName, f1.brokerageLicense, f2.brokerageName, f2.brokerageLicense])),
      { f1: p1?.success ? [f1.brokerageName, f1.brokerageLicense, f1.brokerageAddress] : p1, f2: p2?.success ? [f2.brokerageName, f2.brokerageLicense] : p2 })
    check("T61 NEGATIVE (RED AT BASE) — an agent with no office in a multi-office tenant gets no form: refused in words (a seller's agreement never guesses the office)",
      p4?.success === false && /not assigned to an office/.test(String(p4.error)), p4)
    const listings = () => seed("listings", [
      { id: LS1, brokerage_id: BA, agent_id: AGA1, address: "5 Gulf Dr", city: "Destin", state: "FL", seller_contact_id: null, status: "active" },
      { id: LS4, brokerage_id: BA, agent_id: AGA4, address: "8 Pine Ln", city: "Pace", state: "FL", seller_contact_id: null, status: "active" },
    ])
    const send = (ls: string) => ({ listingId: ls, signers: [{ name: "Sam Seller", email: "sam@example.test", role: "seller" }], documents: [] })
    const laWrites = (from: number) => moneyWrites(from).filter((w) => w.table === "listing_agreements").length
    notApplied(); offices(); listings()
    let m = mark(); const p0 = G.__A1.providers
    const nS = await asSeat(AG1, () => LKA.sendListingAgreementForSignatureAction(send(LS1)))
    check("T61 NEGATIVE (m1365 NOT applied — today's live schema; RED AT BASE) — a multi-office tenant's listing agreement is refused BEFORE the envelope (blocker 'responsible_office', in words): ZERO listing-agreement writes, no e-sign provider reached",
      nS?.success === false && nS.blockerType === "responsible_office" && /cannot yet name the office/.test(String(nS.error)) && laWrites(m) === 0 && G.__A1.providers === p0, nS)
    fresh(); offices(); listings(); m = mark()
    const aS = await asSeat(AG1, () => LKA.sendListingAgreementForSignatureAction(send(LS1)))
    const uS = await asSeat(AG4, () => LKA.sendListingAgreementForSignatureAction(send(LS4)))
    notApplied(); offices(); listings(); singleOffice()
    const sS = await asSeat(AG1, () => LKA.sendListingAgreementForSignatureAction(send(LS1)))
    check("T61 POSITIVE — with m1365 applied, and on a ONE-office tenant without it, the send passes the office rule and stops at the door's next rule (nothing selected to sign: 'no_documents' — SIMULATED, no envelope); CONTROL: an unplaced agent is refused by the office rule",
      aS?.blockerType === "no_documents" && sS?.blockerType === "no_documents" && uS?.blockerType === "responsible_office" && /not assigned to an office/.test(String(uS.error)) && G.__A1.providers === p0, { aS, sS, uS })
    // THE EXECUTED AGREEMENT (markAgreementSigned): the record names the office, or a multi-office tenant is refused before it is written.
    const EE = await load("app/actions/seller-listing/execution-engine.ts")
    check("the executed listing agreement door loads", !EE.__err && typeof EE.markAgreementSigned === "function", EE.__err)
    const execute = (ls: string) => ({ listingId: ls, uploadMode: "manual_upload" as const, documentUrl: "agreements/la-1.pdf" })
    const laRowsOf = (ls: string) => T("listing_agreements").filter((r) => r.listing_id === ls)
    notApplied(); offices(); listings(); m = mark()
    const nE = await asSeat(AG1, () => EE.markAgreementSigned(execute(LS1)))
    const nEHits = G.__A1.pgrst204Hits
    check("T61 NEGATIVE (m1365 NOT applied — the executed agreement; RED AT BASE) — a multi-office tenant's executed listing agreement is refused in words: the insert naming the office was REACHED and refused PGRST204 exactly once, and nothing was recorded (ZERO listing-agreement rows)",
      nE?.success === false && /cannot yet name the office/.test(String(nE.error)) && nEHits === 1 && laWrites(m) === 0 && laRowsOf(LS1).length === 0, { nE, nEHits })
    notApplied(); offices(); listings(); singleOffice()
    const sE = await asSeat(AG1, () => EE.markAgreementSigned(execute(LS1)))
    const sRows = laRowsOf(LS1), sHits = G.__A1.pgrst204Hits
    fresh(); offices(); listings()
    const aE = await asSeat(AG1, () => EE.markAgreementSigned(execute(LS1)))
    const aRows = laRowsOf(LS1)
    check("T61 POSITIVE (the executed agreement; RED AT BASE) — with m1365 applied the executed agreement records agent 1's office (Harbor: location_id and the Harbor Realty LLC / H-1111 it named); on a ONE-office tenant without it, after the one PGRST204 refusal, one agreement is recorded as before, without the absent columns",
      aRows.length === 1 && aRows[0].location_id === LA1 && aRows[0].responsible_brokerage?.legal_name === "Harbor Realty LLC" && aRows[0].responsible_brokerage?.license_number === "H-1111"
        && sHits === 1 && sRows.length === 1 && !("location_id" in sRows[0]),
      { aE, aRows: aRows.map((r) => [r.location_id, r.responsible_brokerage?.legal_name]), sE, sHits, sRows: sRows.length })
    // An executed listing agreement names the office RECORDED on it (applied), else the agent's office now (not applied); never another tenant's.
    const CI = await load("lib/brokerage/compliance-identity.ts")
    const LAK = id("f", 86)
    const la = (rec: boolean) => seed("listing_agreements", [{ id: LAK, brokerage_id: BA, listing_id: LS1, agent_user_id: U_AGA1, esign_status: "executed", ...(rec ? { location_id: LA2 } : {}) }])
    const namedLA = (b: string) => quiet(() => CI.agreementResponsibleOffice(G.__A1.db(), { table: "listing_agreements", id: LAK, brokerageId: b, agentId: AGA1 }))
    fresh(); offices(); la(true); const lRec = await namedLA(BA)
    notApplied(); offices(); la(false); const lNow = await namedLA(BA), lCross = await namedLA(BB)
    check("T61 POSITIVE (an executed listing agreement names its office; RED AT BASE) — the office recorded on it (Summit, though the agent now sits in Harbor); without the column (the read gets 42703) it names the agent's office now; NEGATIVE: read against another tenant, it names no office of that tenant",
      lRec?.ok === true && /Summit Realty LLC/.test(String(lRec.line)) && lNow?.ok === true && /Harbor Realty LLC/.test(String(lNow.line)) && lCross?.ok === false, { lRec, lNow, lCross })
  }

  section("§12 · T62 — owner canaries 32/33: vendor earnings at the SPONSORING office; owner / finance see the tenant aggregate; the vendor sees its own; an unrelated office sees nothing")
  {
    const V = await load("app/actions/vendor-payments.ts"), BL = await load("app/actions/billing.ts"), VI = await load("app/actions/vendor-invite.ts")
    check("the vendor earnings, billing and vendor invitation doors load", !V.__err && !BL.__err && !VI.__err, { V: V.__err, BL: BL.__err, VI: VI.__err })
    const VA1 = id("f", 1), VA2 = id("f", 2), VA3 = id("f", 3), VA4 = id("f", 4)
    const vend = (sponsored: boolean) => {
      const s = (loc: string | null): Row => (sponsored ? { sponsor_location_id: loc } : {})
      seed("vendors", [{ id: VA1, brokerage_id: BA, name: "Harbor Photo", email: null, ...s(LA1) }, { id: VA2, brokerage_id: BA, name: "Summit Staging", email: null, ...s(LA2) }, { id: VA3, brokerage_id: BA, name: "Gulf Movers", email: null, ...s(null) }])
      seed("user_role_assignments", [{ user_id: U_VENA, vendor_id: VA1, brokerage_id: BA, role: "vendor" }])
      seed("vendor_earnings", [
        { id: id("f", 31), vendor_id: VA1, brokerage_id: BA, gross_amount: 1357.91, net_amount: 1246.82, status: "available" },
        { id: id("f", 32), vendor_id: VA2, brokerage_id: BA, gross_amount: 8642.13, net_amount: 7531.24, status: "pending" },
        { id: id("f", 33), vendor_id: VA3, brokerage_id: BA, gross_amount: 2468.35, net_amount: 2357.46, status: "paid_out" },
      ])
    }
    const VA1_FIGS = ["1357.91", "1246.82"], VA2_FIGS = ["8642.13", "7531.24"], VA3_FIGS = ["2468.35", "2357.46"]
    const sees = (ctx: Ctx, v: string) => asSeat(ctx, () => V.getVendorEarningsSummary(v))
    const hides = (r: any, figs: string[]) => !!r && r.grossTotal === 0 && (r.invoices ?? []).length === 0 && !figs.some((f) => mentionsFigure(blob(r), f))
    const office = (v: any, loc: string) => ((v?.offices ?? []) as Row[]).find((o) => o.id === loc)?.vendorEarnings
    fresh(); offices(); vend(true)
    const b2 = await sees(BRK1, VA2), b3 = await sees(BRK1, VA3), a1 = await sees(AG1, VA1), l1 = await sees(LEAD1, VA1), ven2 = await sees(VEN, VA2)
    check("T62 NEGATIVE (canary 33; RED AT BASE) — the office-1 broker reads NONE of a vendor office 2 sponsors, and none of a vendor whose sponsor is not recorded (each refused in words, never a silent zero); an agent, a team lead, and the vendor's own seat asking for ANOTHER vendor see nothing",
      hides(b2, VA2_FIGS) && /sponsored by an office outside your assignment/.test(String(b2?.error)) && hides(b3, VA3_FIGS) && /sponsoring office is not recorded/.test(String(b3?.error))
        && hides(a1, VA1_FIGS) && !!a1?.error && hides(l1, VA1_FIGS) && !!l1?.error && hides(ven2, VA2_FIGS),
      { b2, b3, a1, l1, ven2 })
    const b1 = await sees(BRK1, VA1), k2 = await sees(BRK2, VA2), o2 = await sees(OWN, VA2), o3 = await sees(OWN, VA3), co2 = await sees(CO, VA2), v1 = await sees(VEN, VA1)
    check("T62 POSITIVE (canary 32; RED AT BASE) — the office-1 broker reads the vendor THEIR office sponsors (as the sponsoring office), the office-2 broker admin office 2's; the owner and the compliance officer read every vendor (as the tenant), the unsponsored one included; the vendor reads its own",
      b1?.grossTotal === 1357.91 && b1?.viewedAs === "sponsoring_office" && k2?.grossTotal === 8642.13 && k2?.viewedAs === "sponsoring_office"
        && o2?.grossTotal === 8642.13 && o2?.viewedAs === "tenant" && o3?.netTotal === 2357.46 && co2?.viewedAs === "tenant" && v1?.grossTotal === 1357.91 && v1?.viewedAs === "vendor",
      { b1, k2: [k2?.grossTotal, k2?.viewedAs, k2?.error], o2: [o2?.grossTotal, o2?.viewedAs], o3: o3?.netTotal, co2: [co2?.viewedAs, co2?.error], v1: [v1?.viewedAs, v1?.error] })
    const vb = await asSeat(BRK1, () => BL.getOfficeBillingViewAction()), vo = await asSeat(OWN, () => BL.getOfficeBillingViewAction())
    check("T62 POSITIVE (RED AT BASE) — the billing page: office 1's row carries the vendor it sponsors (gross 1357.91, available 1246.82) and nothing of office 2's or the unsponsored vendor's; the owner's carries office 2's and the TENANT AGGREGATE of all three (gross 12468.39, one unsponsored)",
      vb?.ok === true && office(vb, LA1)?.gross === 1357.91 && office(vb, LA1)?.available === 1246.82 && vb.tenantVendorAggregate === null && ![...VA2_FIGS, ...VA3_FIGS].some((f) => mentionsFigure(blob(vb), f))
        && vo?.ok === true && office(vo, LA2)?.gross === 8642.13 && Math.round(Number(vo.tenantVendorAggregate?.gross) * 100) === 1246839 && vo.tenantVendorAggregate?.unsponsoredVendors === 1 && vo.sponsorRecorded === true,
      { vb: vb?.offices ?? vb, vo: vo?.tenantVendorAggregate ?? vo })
    notApplied(); offices(); vend(false)
    const nb1 = await sees(BRK1, VA1), no1 = await sees(OWN, VA1)
    const nvb = await asSeat(BRK1, () => BL.getOfficeBillingViewAction()), nvo = await asSeat(OWN, () => BL.getOfficeBillingViewAction())
    check("T62 NEGATIVE (m1365 NOT applied — today's live schema; fail closed) — with no sponsor column the office-1 broker reads NONE of the vendor's earnings (the sponsor is unknown, said in words); POSITIVE: the owner still reads them; the billing page says sponsors are not recorded and no office row carries vendor money",
      hides(nb1, VA1_FIGS) && /sponsoring office is not recorded/.test(String(nb1?.error)) && no1?.grossTotal === 1357.91 && nvb?.ok === true && nvb.sponsorRecorded === false && office(nvb, LA1)?.gross === 0
        && nvo?.ok === true && nvo.sponsorRecorded === false && nvo.tenantVendorAggregate?.unsponsoredVendors === 3 && office(nvo, LA1)?.gross === 0,
      { nb1, no1: no1?.grossTotal, nvb, nvo: nvo?.tenantVendorAggregate ?? nvo })
    // THE WRITER: the invitation records the inviter's office as the vendor's sponsor (first sponsor wins).
    const invitee = (applied: boolean) => seed("vendors", [{ id: VA4, brokerage_id: BA, name: "Pace Painting", email: "painting@example.test", invited_by_user_id: null, invited_by_team_id: null, ...(applied ? { sponsor_location_id: null } : {}) }])
    const sponsorOf = () => T("vendors").find((v) => v.id === VA4)?.sponsor_location_id
    fresh(); offices(); invitee(true)
    const i1 = await asSeat(AG1, () => VI.inviteVendorToPlatformAction({ vendorId: VA4 })); const first = sponsorOf()
    const i2 = await asSeat(AG2, () => VI.inviteVendorToPlatformAction({ vendorId: VA4 })); const second = sponsorOf()
    notApplied(); offices(); invitee(false)
    const m = mark()
    const iN = await asSeat(AG1, () => VI.inviteVendorToPlatformAction({ vendorId: VA4 }))
    const iNHits = G.__A1.pgrst204Hits
    check("T62 POSITIVE (the writer; RED AT BASE) — agent 1's invitation records the vendor's sponsoring office (Harbor Office, their team's); a later invitation by an office-2 agent does not move it (first sponsor wins); with m1365 not applied the invitation still lands, the sponsor write is reached and refused PGRST204 once, and no sponsor is written (SIMULATED: no invitation e-mail leaves — the fake has no auth admin)",
      i1?.ok === true && first === LA1 && i2?.ok === true && second === LA1 && iN?.ok === true && iNHits === 1 && !moneyWrites(m).some((w) => w.table === "vendors" && "sponsor_location_id" in (w.payload ?? {})),
      { i1, first, i2, second, iN, iNHits })
    // The writer itself, beside its reader in lib/vendors/vendor-scope.ts: its answer is typed and in words, and its update is counted.
    const VS = await load("lib/vendors/vendor-scope.ts")
    const record = (userId: string, teamId: string | null) => quiet(() => VS.recordVendorSponsorOffice(G.__A1.db(), { vendorId: VA4, invitedByUserId: userId, invitedByTeamId: teamId }))
    notApplied(); offices(); invitee(false)
    const wN = await record(U_AGA1, TA1)
    const wNHits = G.__A1.pgrst204Hits
    fresh(); offices(); invitee(true)
    const w1 = await record(U_AGA1, TA1), w2 = await record(U_AGA2, TA2), w4 = await record(U_AGA4, null)
    check("T62 NEGATIVE (the writer before m1365; RED AT BASE) — recordVendorSponsorOffice reaches the update, PostgREST refuses it PGRST204 exactly once, and the answer is relayed in words ('not recorded yet … owner action pending'), never swallowed and never a sponsor; POSITIVE: with m1365 applied it records Harbor Office, a second inviter's call reports 'already_sponsored' (the update was selected and counted: 0 rows) and moves nothing, and an inviter with no office says so",
      wN?.ok === true && wN.outcome === "not_recorded_yet" && /not recorded yet/.test(String(wN.note)) && wNHits === 1
        && w1?.ok === true && w1.outcome === "recorded" && w1.locationId === LA1 && w2?.ok === true && w2.outcome === "already_sponsored" && sponsorOf() === LA1
        && w4?.ok === true && w4.outcome === "inviter_has_no_office",
      { wN, wNHits, w1, w2, w4 })
  }

  const A_CPA = "cpa@ledgerworks.test", B_CPA = "other@ledgerworks.test", RT = "brokerage_financial_summary"
  const sendReport = (ctx: Ctx, to: string[], reportType = RT) => call("emailFinancialReport", { ctx, brokerageId: ctx.brokerageId, recipients: to, reportType, subject: "Monthly statement" })
  const grantShare = (ctx: Ctx, over: Row = {}) => call("grantFinancialReportShare", { ctx, optIn: true, recipientEmail: "CPA@LedgerWorks.test", confirmRecipientEmail: A_CPA, reportTypes: [RT], ...over })
  const settingsWrites = (from: number) => moneyWrites(from).filter((w) => w.table === "brokerage_settings" || w.table === "tenant_policy_versions").length
  const policyVersions = () => T("tenant_policy_versions").filter((r) => r.policy_key === "financial_statement_shares")
  const store = () => { seed("brokerage_settings", []); seed("tenant_policy_versions", []) }

  section("§12 · T63 — owner canary 34: the outside accountant is e-mailed a statement ONLY after an explicit, confirmed, recorded opt-in by the tenant's authority")
  {
    fresh(); store()
    let m = mark(); const p0 = G.__A1.providers, f0 = G.__A1.fetches
    const none = await sendReport(OWN, [A_CPA])
    check("T63 NEGATIVE (G159-19 'ungranted accountant e-mail'; RED AT BASE in these words) — with NO recorded share, the owner e-mailing the statement to an outside accountant is refused BY NAME; ZERO email_queue rows, no send ledgered, the mail provider seam reached 0 times (SIMULATED and counted), no fetch",
      none?.success === false && /cpa@ledgerworks\.test has no active share for this statement/.test(String(none.error)) && T("email_queue").length === 0 && ledgerOf("finance.financial_report.email").length === 0 && G.__A1.providers === p0 && G.__A1.fetches === f0, none)
    const refused = {
      noOptIn: await grantShare(OWN, { optIn: false }), mismatch: await grantShare(OWN, { confirmRecipientEmail: "cpa@ledgerwork.test" }),
      insider: await grantShare(OWN, { recipientEmail: "agent1@harbor.test", confirmRecipientEmail: "agent1@harbor.test" }), wrongType: await grantShare(OWN, { reportTypes: ["commission_queue"] }),
      officeBroker: await grantShare(BRK1), compliance: await grantShare(CO), agent: await grantShare(AG1),
    }
    check("T63 NEGATIVE (RED AT BASE) — no share without the explicit opt-in, without the address typed the same twice, to a person INSIDE the brokerage, for a statement that may not leave the company, or by the office-1 broker, the compliance officer or an agent: each refused in words, ZERO settings writes, ZERO policy versions",
      refusedAs(refused.noOptIn, /explicit choice/) && refusedAs(refused.mismatch, /do not match/) && refusedAs(refused.insider, /belongs to someone in your brokerage/) && refusedAs(refused.wrongType, /cannot be shared outside/)
        && refusedAs(refused.officeBroker, /an office broker shares nothing outside/) && refusedAs(refused.compliance, /tenant owner's or finance's decision/) && refusedAs(refused.agent, /tenant owner's or finance's decision/)
        && settingsWrites(m) === 0 && T("tenant_policy_versions").length === 0, refused)
    m = mark()
    const g1 = await grantShare(OWN)
    const share = g1?.data?.grant, pv = policyVersions(), gl = ledgerOf("finance.statement_share.grant")
    check("T63 POSITIVE (RED AT BASE) — the owner's explicit opt-in records ONE share: the address (case-folded), the statement, scope version 1, who agreed and when; the policy store holds version 1 of financial_statement_shares, changed by the owner; the action ledger holds one executed grant row (outcome share_granted:…@v1)",
      g1?.success === true && share?.recipientEmail === A_CPA && share?.scopeVersion === 1 && share?.status === "active" && share?.grantedByUserId === U_OWNA && !!share?.optedInAt && sameSet(share?.reportTypes ?? [], [RT])
        && pv.length === 1 && pv[0].version === 1 && pv[0].changed_by === U_OWNA && (pv[0].value?.shares ?? []).length === 1
        && gl.length === 1 && gl[0].status === "executed" && gl[0].actor_user_id === U_OWNA && /share_granted:financial_statement_shares@v1/.test(String(gl[0].outcome)),
      { g1, pv: pv.map((r) => [r.version, r.changed_by]), gl: gl.map((l) => [l.status, l.outcome]) })
    const dup = await grantShare(OWN), lo = await call("listFinancialReportShares", { ctx: OWN }), lb = await call("listFinancialReportShares", { ctx: BRK1 })
    check("T63 NEGATIVE — a second share to the same address while one is active is refused (revoke first); the office-1 broker cannot list the shares; POSITIVE: the owner lists exactly the one",
      refusedAs(dup, /already has an active share \(version 1\)/) && lb?.success === false && lo?.success === true && (lo.data?.grants ?? []).length === 1, { dup, lo, lb })
  }

  section("§12 · T64 — owner canary 35: a share admits exactly its address and its statement, leaves evidence on every send, and a withdrawn share admits nothing")
  {
    fresh(); store()
    const g = await grantShare(OWN); const shareId = g?.data?.grant?.id
    let m = mark(); const p0 = G.__A1.providers
    const ok = await sendReport(OWN, [A_CPA, "compliance@harbor.test"])
    const rows = T("email_queue"), acc = rows.find((r) => r.to_email === A_CPA), inside = rows.find((r) => r.to_email === "compliance@harbor.test")
    const el = ledgerOf("finance.financial_report.email")
    check("T64 POSITIVE (RED AT BASE) — on the recorded share the statement is queued to the accountant and to the compliance officer: the accountant's row names the share, its scope, its version and who granted it; the send's ONE ledger row names the share that permitted it and the policy version (policy_ref financial_statement_shares@v1); the provider seam was not reached (the queue is SIMULATED — no sender runs here)",
      !!shareId && ok?.success === true && rows.length === 2 && acc?.metadata?.recipient_kind === "outside_accountant" && acc?.metadata?.share_id === shareId && acc?.metadata?.share_scope_version === 1 && acc?.metadata?.share_granted_by_user_id === U_OWNA
        && sameSet(acc?.metadata?.share_scope?.report_types ?? [], [RT]) && !inside?.metadata?.share_id && el.length === 1 && el[0].status === "executed" && el[0].detail?.outside_accountants?.[0]?.share_id === shareId
        && /^financial_statement_shares@v?1$/.test(String(el[0].policy_ref)) && G.__A1.providers === p0,
      { ok, rows: rows.map((r) => [r.to_email, r.metadata]), el: el.map((l) => [l.status, l.policy_ref, l.detail?.outside_accountants]) })
    m = mark()
    const toB = await sendReport(OWN, [B_CPA]), mixed = await sendReport(OWN, [A_CPA, B_CPA]), otherType = await sendReport(OWN, [A_CPA], "summary")
    const byBroker = await sendReport(BRK1, [A_CPA]), otherTenant = await sendReport(OWNB, [A_CPA])
    check("T64 NEGATIVE (RED AT BASE) — the share for accountant A never sends to address B (alone, or beside A: the WHOLE send is refused, no partial send), never sends a statement it does not cover, never sends for the office-1 broker, and is not another tenant's: each refused in words, ZERO new email_queue rows",
      refusedAs(toB, /other@ledgerworks\.test has no active share/) && refusedAs(mixed, /other@ledgerworks\.test has no active share/) && refusedAs(otherType, /cpa@ledgerworks\.test has no active share for this statement/)
        && refusedAs(byBroker, /outside your brokerage/) && refusedAs(otherTenant, /has no active share/) && T("email_queue").length === 2 && moneyWrites(m).filter((w) => w.table === "email_queue").length === 0,
      { toB, mixed, otherType, byBroker, otherTenant })
    m = mark()
    const rB = await call("revokeFinancialReportShare", { ctx: BRK1, grantId: shareId })
    const rO = await call("revokeFinancialReportShare", { ctx: OWN, grantId: shareId })
    const after = await sendReport(OWN, [A_CPA])
    const again = await call("revokeFinancialReportShare", { ctx: OWN, grantId: shareId })
    const rl = ledgerOf("finance.statement_share.revoke"), pv = policyVersions().map((r) => String(r.version))
    check("T64 NEGATIVE (a withdrawn agreement refuses; RED AT BASE) — the office-1 broker cannot revoke; the owner's revoke is recorded (policy version 2, one executed revoke ledger row naming who) and the NEXT send to that accountant is refused, ZERO new email_queue rows; revoking again changes nothing and says so",
      refusedAs(rB, /an office broker shares nothing outside/) && rO?.success === true && refusedAs(after, /cpa@ledgerworks\.test has no active share/) && refusedAs(again, /No active share by that id/)
        && rl.length === 1 && rl[0].status === "executed" && rl[0].actor_user_id === U_OWNA && sameSet(pv, ["1", "2"]) && T("email_queue").length === 2,
      { rB, rO, after, again, rl: rl.map((l) => [l.status, l.outcome]), pv })
    const g2 = await grantShare(OWN)
    check("T64 POSITIVE — sharing again after the revoke takes a NEW explicit opt-in and records scope version 2 under a new share id (the revoked one stays revoked)",
      g2?.success === true && g2.data?.grant?.scopeVersion === 2 && g2.data.grant.id !== shareId && (F.statementSharesOf?.(T("brokerage_settings")[0]?.settings) ?? []).filter((s: Row) => s.status === "revoked").length === 1, g2)
    const TP = await load("app/actions/admin/tenant-policy.ts")
    check("the tenant policy doors load", !TP.__err, TP.__err)
    m = mark()
    const rv = await asSeat(OWN, () => TP.revertPolicy("financial_statement_shares", 1))
    const rvOther = await asSeat(OWN, () => TP.revertPolicy("closing_gift_policy", 99))
    check("T64 NEGATIVE (RED AT BASE) — re-applying an older version of the shares from the policy history is refused in words (a share comes back only by a new explicit opt-in), ZERO settings writes; POSITIVE CONTROL: another key's revert passes that refusal and stops at its own missing version",
      refusedAs(rv, /never re-applied/) && settingsWrites(m) === 0 && rvOther?.ok === false && /Version 99 of closing_gift_policy does not exist/.test(String(rvOther.error)), { rv, rvOther })
    fresh(); store()
    seed("brokerage_settings", [{ id: id("f", 95), brokerage_id: BA, settings: { financial_statement_shares: { shares: [{ id: id("f", 96), recipient_email: A_CPA, report_types: [RT], scope_version: 1, status: "active", opted_in_at: "2026-03-01T00:00:00.000Z" }] } }, updated_at: "2026-03-01T00:00:00.000Z" }])
    const rogue = await sendReport(OWN, [A_CPA])
    const signed = (F.statementSharesOf?.({ financial_statement_shares: { shares: [{ id: "s1", recipient_email: A_CPA, report_types: [RT], status: "active", opted_in_at: "2026-03-01T00:00:00.000Z", granted_by_user_id: U_OWNA }] } }) ?? [])
    check("T64 NEGATIVE (fail closed; RED AT BASE) — a recorded share that does not say WHO agreed admits nothing (the send is refused, ZERO rows); POSITIVE CONTROL: the same entry naming the person who agreed is read as a share",
      refusedAs(rogue, /cpa@ledgerworks\.test has no active share/) && T("email_queue").length === 0 && signed.length === 1, { rogue, signed })
  }

  section("§12 · T65 — preserved, each with one driven transition: the payer-cancellation conversion offer, brokerage→team→agent vs direct payout, commission and referral holds, the closing-gift setting and the manual reminder at the final walkthrough")
  {
    const SCV = await load("lib/kernel/sponsor-conversion.ts"), PT = await load("lib/commission/payout-topology.ts"), RP = await load("lib/commission/referral-payout.ts")
    const GP = await load("lib/gifting/closing-gift-policy.ts"), GH = await load("lib/gifting/closing-gift-handoff.ts")
    check("the preserved modules load", ![SCV, PT, RP, GP, GH].some((x) => x.__err), [SCV, PT, RP, GP, GH].map((x) => x.__err).filter(Boolean))
    // (a) the payer cancels: the dependent's offer — accepted on the CURRENT terms by the person it names, then arbitrated.
    const OFFER = id("f", 101), AT = new Date("2026-03-08T00:00:00.000Z")
    const terms = { price: { configured: true, custom_priced: false, monthly_cents: 4900, annual_cents: 49000 }, seat_user_ids: [] }
    fresh()
    seed("sponsor_conversion_offers", [{ id: OFFER, brokerage_id: BA, payer_subscription_id: id("f", 102), subject_user_id: U_AGA1, subject_kind: "agent", team_id: null, cycle_key: "c1", trigger: "cancel_requested",
      paid_through_at: "2026-03-31T00:00:00.000Z", window_ends_at: "2026-04-30T00:00:00.000Z", status: "offered", offered_tier: "solo_agent", terms, terms_digest: "d1", consent: null, holds: null, decided_at: null,
      converted_brokerage_id: null, converted_subscription_id: null }])
    const deps = { now: () => AT, notifyAdmins: async () => 1 }
    const respond = (userId: string, digest: string) => quiet(() => SCV.respondToSponsorConversionOffer(G.__A1.db(), { offerId: OFFER, actor: { userId, brokerageId: BA }, decision: "accept", termsDigest: digest, billingCycle: "monthly" }, deps))
    const stale = await respond(U_AGA1, "older"), other = await respond(U_AGA2, "d1"), acc = await respond(U_AGA1, "d1")
    const offerStatus = T("sponsor_conversion_offers")[0]?.status
    const arb = (o: Row) => SCV.arbitrateSponsorConversion?.({ offerStatus: "accepted", sponsorLive: false, now: "2026-03-08T00:00:00.000Z", paidThroughAt: "2026-03-31T00:00:00.000Z", windowEndsAt: "2026-04-30T00:00:00.000Z", openDealRoles: 0, heldContacts: 0, openLeads: 0, queuedSends: 0, ...o })?.verdict
    check("T65 PRESERVED (the payer cancels → the dependent's conversion offer) — the person it names accepts on the CURRENT terms (offered → accepted, nothing charged); stale terms and another person are refused; the arbiter then waits before the paid-through date, activates after it, expires after the window and withdraws when the sponsor's plan is live again",
      stale?.ok === false && stale.code === "terms_changed" && other?.ok === false && other.code === "not_your_offer" && acc?.ok === true && acc.charges === 0 && offerStatus === "accepted"
        && arb({}) === "wait" && arb({ now: "2026-04-02T00:00:00.000Z" }) === "activate" && arb({ now: "2026-05-02T00:00:00.000Z" }) === "expire" && arb({ sponsorLive: true }) === "withdraw",
      { stale, other, acc, offerStatus })
    // (b) brokerage → team → agent vs direct: the same obligations, different payer edges; the agent is unpaid until the TEAM pays them.
    const lines = (residualStatus: string): Row[] => [
      { id: "L-agent", distribution_type: "agent", agent_id: AGA1, team_id: TA1, amountCents: 700000, status: "pending" },
      { id: "L-team", distribution_type: "team_member", agent_id: AGA_L1, team_id: TA1, amountCents: 100000, status: "pending", team_line_role: "team_share" },
      { id: "L-res", distribution_type: "residual", agent_id: AGA1, team_id: null, amountCents: 5000, status: residualStatus },
    ]
    const graph = (route: "direct" | "via_team", residualStatus = "pending") => PT.buildSettlementGraph?.({ transactionId: DA1, lines: lines(residualStatus), agentTeam: { [AGA1]: TA1 }, teamLeadAgent: { [TA1]: AGA_L1 },
      routeFor: (_a: string, t: string | null) => ({ route, teamId: t, source: route === "via_team" ? "executed_agreement" : "tenant_setting", findings: [] }) })
    const statusOf = (gr: any, pays: Row[]) => Object.fromEntries(((PT.foldSettlementState?.(gr, pays)?.obligations ?? []) as Row[]).map((o) => [o.distributionId, o.status]))
    const direct = graph("direct"), viaTeam = graph("via_team")
    const toTeam = (viaTeam?.edges ?? []).find((e: Row) => e.leg === "brokerage_to_team" && e.obligationKeys.includes("dist:L-agent")), toMember = (viaTeam?.edges ?? []).find((e: Row) => e.leg === "team_to_member")
    const pay = (e: Row | undefined, n: string): Row => ({ id: n, edge_key: e?.key, amount_cents: e?.amountCents, entry_type: "payment" })
    const s0 = statusOf(viaTeam, []), s1 = statusOf(viaTeam, [pay(toTeam, "p1")]), s2 = statusOf(viaTeam, [pay(toTeam, "p1"), pay(toMember, "p2")])
    const owed = (gr: any) => ((gr?.obligations ?? []) as Row[]).map((o) => `${o.payee.type}:${o.payee.id}:${o.amountCents}`).sort().join("|")
    const broken = viaTeam && { ...viaTeam, edges: viaTeam.edges.map((e: Row) => (e.leg === "brokerage_to_team" ? { ...e, amountCents: e.amountCents + 12300 } : e)) }
    check("T65 PRESERVED (brokerage → team → agent vs direct) — the same closing owes the same payees the same cents both ways; through the team, the brokerage paying the team leaves the agent 'with team, agent unpaid' until the team pays them (unpaid → with_team_agent_unpaid → paid); both graphs conserve; NEGATIVE (G159-19 'incorrect team share'): a team leg 123.00 over its obligations is caught",
      !!direct && !!viaTeam && owed(direct) === owed(viaTeam) && (direct.edges as Row[]).every((e) => e.leg !== "team_to_member") && !!toTeam && !!toMember
        && s0["L-agent"] === "unpaid" && s1["L-agent"] === "with_team_agent_unpaid" && s2["L-agent"] === "paid"
        && PT.graphConservationViolations(direct).length === 0 && PT.graphConservationViolations(viaTeam).length === 0 && PT.graphConservationViolations(broken).length > 0,
      { s0, s1, s2, direct: (direct?.edges ?? []).map((e: Row) => e.key), via: (viaTeam?.edges ?? []).map((e: Row) => e.key) })
    // (c) holds: a residual awaiting the finance review; a referral owed without its executed agreement.
    const held = statusOf(direct, [])["L-res"], released = statusOf(graph("direct", "approved"), [])["L-res"]
    const ref: Row = { id: id("f", 111), agent_id: AGA1, referring_agent_id: AGA3, referral_fee_pct: 25, status: "active", transaction_id: null, created_at: "2026-01-01T00:00:00.000Z" }
    // Owner ruling 2026-12-23: an inside fee pays only to a licensed referring agent — this fixture's referrer carries a license of record
    // so the hold it proves is the agreement's (the license hold is proved in scripts/agreement-governance-guard.ts §E).
    const licensed = new Map([[AGA3, { id: AGA3, license_number: "SL-0000003", license_status: null, license_expiry: null }]])
    const onHold = RP.pickReferralForDeal?.([ref], { transactionId: DA1, producingAgentId: AGA1, asOf: "2026-03-01", referringAgents: licensed })
    const paidOut = RP.pickReferralForDeal?.([{ ...ref, referral_agreement_document_id: id("f", 112), referral_agreement_executed_on: "2026-02-01" }], { transactionId: DA1, producingAgentId: AGA1, asOf: "2026-03-01", referringAgents: licensed })
    check("T65 PRESERVED (commission and referral holds) — a residual awaiting the finance review reads 'held for review' and is payable once reviewed (held_for_review → unpaid); a 25% referral owed WITHOUT an executed referral agreement HOLDS the final in words, and pays the referring agent once the agreement is recorded",
      held === "held_for_review" && released === "unpaid" && /no executed referral agreement/.test(String(onHold?.hold)) && onHold?.feePct === null && !paidOut?.hold && paidOut?.feePct === 25 && paidOut?.payee?.agentId === AGA3,
      { held, released, onHold, paidOut })
    // (d) the closing gift: the setting, the manual reminder at the final walkthrough, and a purchase that needs approval.
    const TXG = id("d", 31), CG = id("f", 121), GV = id("f", 122)
    const deal = () => {
      seed("contacts", [{ id: CG, brokerage_id: BA, first_name: "Riley", last_name: "Buyer", deleted_at: null, mailing_address: "7 Bay St", mailing_city: "Destin", mailing_state: "FL", mailing_zip: "32541", mailing_address_verified: true, direct_mail_opt_out: false }])
      seed("transactions", [{ id: TXG, brokerage_id: BA, agent_id: AGA1, status: "active", stage: "UNDER_CONTRACT", deleted_at: null, lost_at: null, close_date: "2099-06-30", contact_id: CG, deal_type: "buyer", property_address: "7 Bay St" }])
      seed("transaction_tasks", []); seed("client_gifts", []); seed("business_expenses", [])
    }
    const policy = (p: Row) => seed("brokerage_settings", [{ id: id("f", 123), brokerage_id: BA, settings: { closing_gift_policy: p }, updated_at: "2026-03-01T00:00:00.000Z" }])
    const walk = () => quiet(() => GH.onFinalWalkthroughScheduled(G.__A1.db(), { brokerageId: BA, transactionId: TXG, walkthroughDate: "2099-06-28", actorUserId: U_AGA1 }))
    const tasks = () => T("transaction_tasks").filter((t) => t.transaction_id === TXG)
    fresh(); deal()
    const unset = await walk()
    check("T65 PRESERVED (the closing-gift setting) — with no policy chosen, a scheduled final walkthrough creates nothing (policy_not_configured, ZERO tasks) and the setting reads not ready",
      unset?.outcome === "policy_not_configured" && tasks().length === 0 && GP.closingGiftPolicyReady?.(GP.parseClosingGiftPolicy?.(undefined))?.ready === false, unset)
    fresh(); deal(); policy({ mode: "manual" })
    const w1 = await walk(), w2 = await walk()
    check("T65 PRESERVED (the manual gift reminder before the final walkthrough) — a MANUAL policy turns the scheduled walkthrough into ONE task due the day before closing (2099-06-29), titled for the client; scheduling again updates that task (still one); nothing is ordered or booked",
      w1?.outcome === "manual_task" && w1.created === true && w2?.outcome === "manual_task" && w2.created === false && w2.updated === true && tasks().length === 1 && tasks()[0].due_date === "2099-06-29"
        && /Arrange closing gift for Riley/.test(String(tasks()[0].title)) && T("client_gifts").length === 0 && T("business_expenses").length === 0,
      { w1, w2, tasks: tasks().map((t) => [t.title, t.due_date]) })
    fresh(); deal()
    policy({ mode: "budgeted_provider", provider_vendor_id: GV, payment_source: "brokerage card on file with the vendor", per_gift_usd: 100, period: "month", period_cap_usd: 500, approval_mode: "review_each", approver_user_id: U_OWNA, eligible_occasions: ["closing"], payor: "brokerage", lead_time_days: 3 })
    const bought = await quiet(() => GH.recordAttestedGiftPurchase(G.__A1.db(), { brokerageId: BA, transactionId: TXG, attestedByUserId: U_AGA1, vendorName: "Gulf Gifts", actualCostUsd: 150, purchasedOn: "2026-03-05", receiptRef: "order GG-A" }))
    const giftId = bought?.giftId
    const byAgent = await quiet(() => GH.approveAttestedGiftPurchase(G.__A1.db(), { brokerageId: BA, giftId, approverUserId: U_AGA1 }))
    const waiting = T("client_gifts")[0]?.status, booked0 = T("business_expenses").length
    check("T65 NEGATIVE (G159-19 'gift purchased without approval') — a $150 purchase over the $100 per-gift amount is recorded as AWAITING the approver, never booked (ZERO expense lines); an approval by anyone but the named approver is refused and books nothing",
      bought?.outcome === "needs_approval" && waiting === "purchase_awaiting_approval" && byAgent?.outcome === "refused" && byAgent.code === "approver_not_authorized" && booked0 === 0, { bought, byAgent, waiting })
    const byOwner = await quiet(() => GH.approveAttestedGiftPurchase(G.__A1.db(), { brokerageId: BA, giftId, approverUserId: U_OWNA }))
    check("T65 PRESERVED — the named approver approves that exact amount: booked ONCE (purchase_awaiting_approval → purchased_attested, one $150 expense line)",
      byOwner?.outcome === "booked" && T("client_gifts")[0]?.status === "purchased_attested" && T("business_expenses").length === 1 && Number(T("business_expenses")[0]?.amount) === 150, { byOwner, expenses: T("business_expenses") })
  }
  // ═══ §13 — review finding R2E-01: the vendor's paid tenant-wide contact door opens only on the gated writer's record ═════════
  // LIVE FACT (catalog reads 2026-12-07T20:58Z and 21:06Z): any tenant seat may UPDATE its vendors row (vendors_tenant_update has
  // no role predicate) — so the vendor can PATCH its own access_level to the paid level. agent_action_ledger has RLS on and a SELECT
  // policy only: no seat can write it. Here the self-PATCH is simulated by writing the column directly in the fake.
  section("§13 · T66 — R2E-01: door 2 (every tenant contact's name, e-mail and phone) opens on the tenant admin's recorded grant, never on a column the vendor can write")
  {
    const VC = await load("app/actions/vendor-contact-access.ts"), AA = await load("lib/vendor/assignment-access.ts")
    check("the vendor contact-access doors and the access gate load", !VC.__err && !AA.__err, { VC: VC.__err, AA: AA.__err })
    const PAID = "brokerage_full_access", LEVEL_ACTION = "vendor.contact_access.set_level"
    const VP1 = id("e", 1), VP2 = id("e", 2), C1 = id("e", 11), C2 = id("e", 12), C3 = id("e", 13), CB1 = id("e", 14), ASG1 = id("e", 21)
    const bench = () => {
      seed("vendors", [
        { id: VP1, brokerage_id: BA, name: "Coastal Inspections", status: "active", access_level: "transaction_only", access_expires_at: null, updated_at: "2026-03-01T00:00:00.000Z" },
        { id: VP2, brokerage_id: BA, name: "Bay Surveys", status: "active", access_level: "transaction_only", access_expires_at: null, updated_at: "2026-03-01T00:00:00.000Z" },
      ])
      seed("user_role_assignments", [{ user_id: U_VENA, vendor_id: VP1, brokerage_id: BA, role: "vendor", agent_id: null }])
      seed("contacts", [
        { id: C1, brokerage_id: BA, first_name: "Avery", last_name: "Stone", email: "avery@example.test", phone: "555-0101", created_at: "2026-02-01T00:00:00.000Z" },
        { id: C2, brokerage_id: BA, first_name: "Blake", last_name: "Reed", email: "blake@example.test", phone: "555-0102", created_at: "2026-02-02T00:00:00.000Z" },
        { id: C3, brokerage_id: BA, first_name: "Casey", last_name: "Lane", email: "casey@example.test", phone: "555-0103", created_at: "2026-02-03T00:00:00.000Z" },
        { id: CB1, brokerage_id: BB, first_name: "Drew", last_name: "Park", email: "drew@example.test", phone: "555-0104", created_at: "2026-02-04T00:00:00.000Z" },
      ])
      seed("vendor_contact_assignments", [{ id: ASG1, brokerage_id: BA, vendor_id: VP1, contact_id: C1, scope: "pii_full", status: "active", expires_at: null, granted_at: "2026-03-02T00:00:00.000Z", transaction_id: null }])
    }
    const selfPatch = (level: string) => { Object.assign(T("vendors").find((v) => v.id === VP1)!, { access_level: level }) }
    const record = (over: Row) => seed("agent_action_ledger", [{
      id: id("e", 40 + T("agent_action_ledger").length), brokerage_id: BA, action: LEVEL_ACTION, subject_type: "vendor", subject_id: VP1, status: "executed",
      actor_type: "user", actor_user_id: U_OWNA, settled_at: "2026-03-03T00:00:00.000Z", created_at: "2026-03-03T00:00:00.000Z",
      ...over, detail: { vendor_id: VP1, brokerage_id: BA, access_level: PAID, ...((over.detail as Row) ?? {}) },
    }])
    // The door-1 query embeds the contact (the fake projects no embeds): it is answered with the ONE assignment's fixed row.
    const DOOR1 = [{ id: ASG1, scope: "pii_full", granted_at: "2026-03-02T00:00:00.000Z", transaction_id: null, contact: { id: C1, first_name: "Avery", last_name: "Stone", email: "avery@example.test", phone: "555-0101" }, transaction: null }]
    const list = async () => { G.__A1.fixed = { vendor_contact_assignments: DOOR1 }; try { return await asSeat(VEN, () => VC.listVendorAssignedContactsAction()) } finally { G.__A1.fixed = null } }
    const gate = (contactId: string) => quiet(() => AA.assertVendorAssignedToContact(G.__A1.db(), { vendorUserId: U_VENA, contactId }))
    const seen = (r: any) => ((r?.rows ?? []) as Row[]).map((x) => String(x.contact_id)).sort()
    const onlyAssigned = (r: any) => r?.ok === true && sameSet(seen(r), [C1]) && (r.rows as Row[]).every((x) => x.door === "assignment")
    const paidOpen = (r: any) => r?.ok === true && sameSet(seen(r), [C1, C2, C3]) && (r.rows as Row[]).filter((x) => x.door === "paid_brokerage_access").length === 2
    const setLevel = (ctx: Ctx, accessLevel: string) => asSeat(ctx, () => VC.setVendorAccessLevelAction({ vendorId: VP1, accessLevel, reason: "signed contact-access order" }))
    const levelRows = () => ledgerOf(LEVEL_ACTION)
    const vendorWrites = (from: number) => moneyWrites(from).filter((w) => w.table === "vendors").length

    // (1) THE FORGERY — the vendor wrote the paid level itself; no grant exists.
    fresh(); bench(); selfPatch(PAID)
    const f1 = await list(), g2 = await gate(C2), g1 = await gate(C1), gB = await gate(CB1)
    check("T66 NEGATIVE (RED AT BASE) — a vendor that PATCHed its own row to the paid level, with no recorded grant, lists ONLY its explicit assignment (Avery) and is told why in words; the per-contact gate refuses an unassigned tenant contact (no_door, said as 'no recorded grant') and another tenant's contact; POSITIVE CONTROL: its assigned contact still opens by assignment",
      onlyAssigned(f1) && /no recorded grant/.test(String(f1?.notice)) && g2?.ok === false && g2.reason === "no_door" && /no recorded grant/.test(String(g2.error))
        && gB?.ok === false && g1?.ok === true && g1.door === "assignment" && !blob(f1).includes("blake@example.test") && !blob(f1).includes("drew@example.test"),
      { f1: [f1?.ok, seen(f1), f1?.notice, f1?.error], g2, g1, gB })

    // (1b) THE OTHER TENANT'S SEAT (wave 159 round QZ, lane SQ-R2 integration) — a seat in tenant B linked to the SAME vendor
    // row. Tenant A's assignment is tenant A's grant to its own seat: B's seat reads nothing through it, and nothing through
    // the paid level either. POSITIVE CONTROL: A's seat on the same rows opens Avery by assignment.
    fresh(); bench()
    const U_VENB = id("b", 13)
    seed("users", [{ id: U_VENB, brokerage_id: BB, user_type: "vendor", platform_role: null, location_id: null, team_id: null, email: "vendor@bayview.test", deleted_at: null }])
    seed("user_role_assignments", [{ user_id: U_VENB, vendor_id: VP1, brokerage_id: BB, role: "vendor", agent_id: null }])
    const gateAs = (uid: string, contactId: string) => quiet(() => AA.assertVendorAssignedToContact(G.__A1.db(), { vendorUserId: uid, contactId }))
    const xB1 = await gateAs(U_VENB, C1), xA1 = await gateAs(U_VENA, C1)
    selfPatch(PAID); record({})
    const xB2 = await gateAs(U_VENB, C2), xA2 = await gateAs(U_VENA, C2)
    const listSrc = stripComments(raw("app/actions/vendor-contact-access.ts"))
    const door1 = listSrc.slice(listSrc.indexOf("export async function listVendorAssignedContactsAction"), listSrc.indexOf("DOOR 2: PAID"))
    check("T66 NEGATIVE (RED AT BASE) — a vendor seat in ANOTHER tenant, linked to the same vendor row, is refused tenant A's assigned contact (no_door) and, once A grants the paid level, A's other contact too; the contact list's door-1 read pins the seat's tenant (users.brokerage_id by the session's id) and door 2 opens only in it; POSITIVE CONTROL: A's own seat opens the assigned contact by assignment and the other contact through the paid door",
      xB1?.ok === false && xB1.reason === "no_door" && xB2?.ok === false && xB2.reason === "no_door"
        && xA1?.ok === true && xA1.door === "assignment" && xA2?.ok === true && xA2.door === "paid_brokerage_access"
        && /\.from\(\s*"users"\s*\)[\s\S]{0,120}\.eq\(\s*"id"\s*,\s*user\.id\s*\)/.test(door1)
        && /\.from\(\s*"vendor_contact_assignments"\s*\)[\s\S]{0,600}\.eq\(\s*"brokerage_id"\s*,\s*seatBrokerageId\s*\)/.test(door1)
        && /vendorRow\.brokerage_id\s*===\s*seatBrokerageId/.test(listSrc),
      { xB1, xA1, xB2, xA2 })

    // (2) THE GRANT — the tenant owner opens door 2 through the ONE gated writer, which records it.
    fresh(); bench()
    const o1 = await setLevel(OWN, PAID)
    const rows1 = levelRows(), r0 = rows1[0] ?? {}
    const p1 = await list(), pg2 = await gate(C2), pgB = await gate(CB1)
    check("T66 POSITIVE (the gated writer; RED AT BASE) — the owner's grant lands ONE executed ledger row naming who (the owner), why (HUMAN_REQUESTED, the reason typed), the rule (detail.policy), the cost (none charged, said) and exactly this vendor, tenant and level; the vendor then lists its assignment AND the tenant's other contacts through door 2 (never the other tenant's), and the gate opens an unassigned tenant contact as paid_brokerage_access",
      o1?.ok === true && o1.changed === true && rows1.length === 1 && r0.status === "executed" && r0.actor_user_id === U_OWNA && r0.brokerage_id === BA && r0.subject_type === "vendor" && r0.subject_id === VP1
        && r0.reason_code === "HUMAN_REQUESTED" && /signed contact-access order/.test(String(r0.reason_detail)) && (r0.detail as Row)?.access_level === PAID && (r0.detail as Row)?.vendor_id === VP1
        && /tenant owner of record or finance/.test(String((r0.detail as Row)?.policy)) && /none charged/.test(String((r0.detail as Row)?.cost)) && r0.outcome === "bench_wide_opened"
        && paidOpen(p1) && p1.notice === null && pg2?.ok === true && pg2.door === "paid_brokerage_access" && pgB?.ok === false,
      { o1, rows: rows1.map((r) => [r.status, r.actor_user_id, r.reason_code, r.outcome]), p1: [p1?.ok, seen(p1), p1?.notice, p1?.error], pg2, pgB })

    // (3) A RECORD THAT IS NOT THIS VENDOR'S, IN THIS TENANT, EXECUTED — opens nothing; the LATEST record decides.
    fresh(); bench(); selfPatch(PAID)
    record({ subject_id: VP2, detail: { vendor_id: VP2 } })
    record({ brokerage_id: BB, detail: { brokerage_id: BB } })
    record({ status: "proposed", settled_at: null })
    const x1 = await list(), xg2 = await gate(C2)
    record({ settled_at: "2026-03-04T00:00:00.000Z" })
    const x2 = await list()
    record({ settled_at: "2026-03-05T00:00:00.000Z", detail: { access_level: "transaction_only" } })
    const x3 = await list()
    check("T66 NEGATIVE — a paid-level record for ANOTHER vendor, one for this vendor in ANOTHER tenant, and an unsettled (proposed) one open nothing (assignment only, the gate refuses); POSITIVE CONTROL: this vendor's executed record in this tenant opens door 2; NEGATIVE: a LATER executed record closing it shuts it again although the column still says paid",
      onlyAssigned(x1) && /no recorded grant/.test(String(x1?.notice)) && xg2?.ok === false && xg2.reason === "no_door" && paidOpen(x2) && x2.notice === null && onlyAssigned(x3) && /no recorded grant/.test(String(x3?.notice)),
      { x1: [seen(x1), x1?.notice, x1?.error], xg2, x2: [seen(x2), x2?.notice, x2?.error], x3: [seen(x3), x3?.notice] })

    // (4) AN UNREADABLE EVIDENCE STORE — refuse; never the assignment list served as the whole answer.
    fresh(); bench(); selfPatch(PAID); record({})
    const u1 = await withRefused("agent_action_ledger", () => list()), ug1 = await withRefused("agent_action_ledger", () => gate(C1))
    fresh(); bench()
    const u2 = await withRefused("agent_action_ledger", () => list())
    check("T66 NEGATIVE — with the evidence store unreadable, a vendor whose row claims the paid level is REFUSED in words (no rows at all — never a short list read as complete) and the per-contact gate answers read_refused; POSITIVE CONTROL: a vendor claiming nothing is not asked for evidence and still lists its assignment",
      u1?.ok === false && /Could not verify your contact access/.test(String(u1?.error)) && !Array.isArray(u1?.rows) && ug1?.ok === false && ug1.reason === "read_refused" && onlyAssigned(u2) && u2.notice === null,
      { u1, ug1, u2: [seen(u2), u2?.notice, u2?.error] })

    // (5) THE WRITER FAILS CLOSED, and only a tenant admin may use it; a self-set paid level is RECORDED when the admin confirms it.
    fresh(); bench()
    const m5 = mark()
    const w1 = await withRefused("agent_action_ledger", () => setLevel(OWN, PAID))
    const levelAfterRefusal = T("vendors").find((v) => v.id === VP1)?.access_level, writesAfterRefusal = vendorWrites(m5)
    const wv = await setLevel(VEN, PAID)
    fresh(); bench(); selfPatch(PAID)
    const wc = await setLevel(OWN, PAID)
    const c1 = await list()
    check("T66 NEGATIVE (the writer; RED AT BASE) — a ledger that refuses the claim leaves the level UNCHANGED (zero vendors writes) and the owner is told it was NOT changed; the vendor's own seat cannot use the writer (Forbidden, no record); POSITIVE: an owner confirming a level the row already claims RECORDS the grant (one executed row) and the door opens",
      w1?.ok === false && /NOT changed/.test(String(w1?.error)) && levelAfterRefusal === "transaction_only" && writesAfterRefusal === 0 && wv?.ok === false && /Forbidden/.test(String(wv?.error))
        && wc?.ok === true && wc.changed === true && levelRows().length === 1 && levelRows()[0].status === "executed" && paidOpen(c1),
      { w1, levelAfterRefusal, writesAfterRefusal, wv, wc, rows: levelRows().map((r) => r.status), c1: [seen(c1), c1?.notice, c1?.error] })
    fresh(); bench()
    await setLevel(OWN, PAID); const closeIt = await setLevel(OWN, "transaction_only")
    const closed = await list(), closedRows = levelRows()
    check("T66 POSITIVE — closing door 2 is recorded too (a second executed row, outcome bench_wide_closed) and the vendor is back to its assignment, with no notice (its row no longer claims the paid level)",
      closeIt?.ok === true && closeIt.changed === true && closedRows.length === 2 && closedRows.some((r) => r.outcome === "bench_wide_closed" && (r.detail as Row)?.access_level === "transaction_only") && onlyAssigned(closed) && closed.notice === null,
      { closeIt, rows: closedRows.map((r) => [r.status, r.outcome]), closed: [seen(closed), closed?.notice, closed?.error] })
  }

  // ═══ §14 — review finding R2E-06: who may set a vendor's contact access level, and how far ═══════════════════════════════════
  // The gate was the tenant-admin roster with no reach. Tenant A has two active offices (Harbor = LA1, Summit = LA2): the office-1
  // broker's record scope is office 1, the owner's is the tenant (a leadership grant). VS1 is sponsored by office 1 and was brought
  // by team 1; VS2 by office 2 / team 2; VS3 has no recorded sponsor and no team.
  section("§14 · T67 — R2E-06: tenant-wide vendor contact access is the tenant owner's or finance's act; an office broker sets only a vendor its office sponsors (never tenant-wide), a team lead only its team's vendor, a compliance officer never")
  {
    const VC = await load("app/actions/vendor-contact-access.ts")
    check("the vendor contact-access doors load", !VC.__err, VC.__err)
    const PAID = "brokerage_full_access", CLOSED = "transaction_only", LEVEL_ACTION = "vendor.contact_access.set_level"
    const VS1 = id("e", 61), VS2 = id("e", 62), VS3 = id("e", 63)
    const bench = (sponsored: boolean, level: string = CLOSED) => {
      const v = (vid: string, name: string, team: string | null, loc: string | null): Row => ({
        id: vid, brokerage_id: BA, name, status: "active", access_level: level, access_expires_at: null, invited_by_user_id: null, invited_by_team_id: team, team_id: null,
        updated_at: "2026-03-01T00:00:00.000Z", ...(sponsored ? { sponsor_location_id: loc } : {}),
      })
      seed("vendors", [v(VS1, "Harbor Inspections", TA1, LA1), v(VS2, "Summit Surveys", TA2, LA2), v(VS3, "Gulf Title", null, null)])
    }
    const set = (ctx: Ctx, vendorId: string, accessLevel: string) => asSeat(ctx, () => VC.setVendorAccessLevelAction({ vendorId, accessLevel, reason: "R2E-06 reach check" }))
    const levelOf = (v: string) => T("vendors").find((x) => x.id === v)?.access_level
    const rowsFor = (v: string) => ledgerOf(LEVEL_ACTION).filter((r) => r.subject_id === v)
    /** Refused in words, the level as it was, no vendors write and no grant record. */
    const refusedClean = (r: any, v: string, from: number, was: string) => r?.ok === false && typeof r.error === "string" && levelOf(v) === was && rowsFor(v).length === 0
      && moneyWrites(from).filter((w) => w.table === "vendors").length === 0
    const landed = (r: any, v: string, lvl: string) => r?.ok === true && r.changed === true && levelOf(v) === lvl && rowsFor(v).some((x) => x.status === "executed" && (x.detail as Row)?.access_level === lvl)

    // (1) THE FINDING — tenant-wide opened by a seat that is not the tenant's owner or finance.
    fresh(); bench(true)
    let m = mark(); const lead = await set(LEAD1, VS1, PAID); const leadOk = refusedClean(lead, VS1, m, CLOSED)
    m = mark(); const brk = await set(BRK1, VS1, PAID); const brkOk = refusedClean(brk, VS1, m, CLOSED)
    m = mark(); const co = await set(CO, VS1, PAID); const coOk = refusedClean(co, VS1, m, CLOSED)
    check("T67 NEGATIVE (the finding; RED AT BASE) — the team lead (for its OWN team's vendor), the office-1 broker (for a vendor office 1 sponsors) and the compliance officer each try to open bench-wide access: each refused in words, the level unchanged, ZERO vendors writes, no grant record",
      leadOk && /never bench-wide/.test(String(lead.error)) && brkOk && /only the tenant owner or finance/.test(String(brk.error)) && coOk && /compliance officer does not set/.test(String(co.error)),
      { lead, brk, co, level: levelOf(VS1), rows: rowsFor(VS1).length })
    m = mark(); const own = await set(OWN, VS1, PAID)
    check("T67 POSITIVE — the tenant owner (a tenant leadership grant) opens it: the level lands and its grant is recorded with the reach it was set under (tenant)",
      landed(own, VS1, PAID) && (rowsFor(VS1)[0]?.detail as Row)?.reach === "tenant", { own, rows: rowsFor(VS1).map((r) => [r.status, (r.detail as Row)?.reach]) })

    // (2) ONE VENDOR'S ACCESS (closing door 2): the sponsoring office, the team, never the compliance officer.
    fresh(); bench(true, PAID)
    m = mark(); const b2 = await set(BRK1, VS2, CLOSED); const b2Ok = refusedClean(b2, VS2, m, PAID)
    m = mark(); const b3 = await set(BRK1, VS3, CLOSED); const b3Ok = refusedClean(b3, VS3, m, PAID)
    m = mark(); const l2 = await set(LEAD1, VS2, CLOSED); const l2Ok = refusedClean(l2, VS2, m, PAID)
    m = mark(); const c1 = await set(CO, VS1, CLOSED); const c1Ok = refusedClean(c1, VS1, m, PAID)
    check("T67 NEGATIVE (RED AT BASE) — the office-1 broker cannot set a vendor office 2 sponsors, nor one whose sponsor is not recorded; the team-1 lead cannot set team 2's vendor; the compliance officer cannot set any — each refused in words, nothing written",
      b2Ok && /office outside your assignment/.test(String(b2.error)) && b3Ok && /not recorded/.test(String(b3.error)) && l2Ok && /not your team's/.test(String(l2.error)) && c1Ok,
      { b2, b3, l2, c1 })
    const b1 = await set(BRK1, VS1, CLOSED), l1 = await set(LEAD2, VS2, CLOSED), o3 = await set(OWN, VS3, CLOSED)
    check("T67 POSITIVE — the office-1 broker sets the vendor ITS office sponsors (reach: sponsoring office), the team-2 lead its own team's vendor (reach: team), and the owner the unsponsored one (reach: tenant); each lands and is recorded",
      landed(b1, VS1, CLOSED) && (rowsFor(VS1)[0]?.detail as Row)?.reach === "sponsoring_office" && landed(l1, VS2, CLOSED) && (rowsFor(VS2)[0]?.detail as Row)?.reach === "team"
        && landed(o3, VS3, CLOSED) && (rowsFor(VS3)[0]?.detail as Row)?.reach === "tenant",
      { b1, l1, o3, reaches: [VS1, VS2, VS3].map((v) => (rowsFor(v)[0]?.detail as Row)?.reach) })

    // (3) TODAY'S LIVE SCHEMA (m1365 not applied: no sponsor column) — an office broker sets nothing; the owner still can.
    notApplied(); bench(false, PAID)
    m = mark(); const nb = await set(BRK1, VS1, CLOSED); const nbOk = refusedClean(nb, VS1, m, PAID)
    const no = await set(OWN, VS1, CLOSED)
    check("T67 NEGATIVE (m1365 NOT applied — fail closed) — with no sponsor column the office-1 broker cannot set even the vendor office 1 brought (its sponsor is unknown, said in words); POSITIVE CONTROL: the owner can",
      nbOk && /not recorded/.test(String(nb.error)) && landed(no, VS1, CLOSED), { nb, no })

    // (4) THE EXISTING RULE'S OTHER ARM — a tenant with fewer than two active offices has nothing to narrow, so its books seats are
    // tenant-wide (getVendorEarningsSummary already says so); a team lead and the compliance officer still are not.
    fresh(); bench(true); singleOffice()
    const sb = await set(BRK1, VS2, PAID)
    m = mark(); const sl = await set(LEAD1, VS1, PAID); const slOk = refusedClean(sl, VS1, m, CLOSED)
    m = mark(); const sc = await set(CO, VS3, PAID); const scOk = refusedClean(sc, VS3, m, CLOSED)
    check("T67 POSITIVE (one active office) — the broker of a one-office tenant opens bench-wide access (the existing sponsoring-office rule makes it tenant-wide); NEGATIVE: the team lead and the compliance officer still cannot",
      landed(sb, VS2, PAID) && (rowsFor(VS2)[0]?.detail as Row)?.reach === "tenant" && slOk && scOk, { sb, sl, sc })

    // (5) A refused read refuses — never "no reach found = allowed".
    fresh(); bench(true, PAID)
    m = mark(); const ur = await withRefused("locations", () => set(BRK1, VS1, CLOSED)); const urOk = refusedClean(ur, VS1, m, PAID)
    m = mark(); const ut = await withRefused("teams", () => set(LEAD1, VS1, CLOSED)); const utOk = refusedClean(ut, VS1, m, PAID)
    check("T67 NEGATIVE (fail closed) — with the offices unreadable the office broker's change is refused in words; with the teams unreadable the team lead's is refused; nothing written",
      urOk && utOk, { ur, ut })
  }

  // ═══ §15 — review finding R2A-02: the commission calculation trusted a cap counter the agent can write ═══════════════════════
  // LIVE FACT (catalog read 2026-12-07T21:06Z; m1378 owner-held): the agent's own seat and their team lead may UPDATE/INSERT the
  // agent's agent_cap_tracking row, cap_amount and cap_paid_to_date included. Here the forgery is simulated by writing the row
  // in the fake. The world: agent 1 (office 1) has four posted commissions in 2026 (gross 10,000 at a 70% split → 3,000 of
  // brokerage share each, 12,000 in all) and a cap cycle 2026-01-01 → 2026-12-31. Every record below is a 10,000 deal at 70%
  // (3,000 of brokerage share) closing 2026-06-15, filed by the office-1 broker.
  section("§15 · T68 — R2A-02: the cap is decided on what finance posted and the agent's recorded terms, never on a counter the agent or their team lead can write")
  {
    const CR = await load("lib/commission/cap-resolver.ts")
    check("the cap resolver loads", !CR.__err, CR.__err)
    const FLAG = "finance.cap_position.flagged"
    const file = (ctx: Ctx = BRK1) => call("createCommissionRecord", { ctx, agentId: AGA1, transactionId: DA1, grossCommission: 10000, splitPercentage: 70, closeDate: "2026-06-15" })
    const capRow = (over: Row) => Object.assign(T("agent_cap_tracking").find((r) => r.id === CAP1)!, over)
    const terms = (cap: number | null) => seed("agent_commission_profiles", cap === null ? [] : [{ id: id("e", 81), brokerage_id: BA, agent_id: AGA1, cap_amount: cap, is_active: true, effective_date: "2026-01-01", split_percent: 70 }])
    const noPostedRecords = () => { const t = (G.__A1.mem as MemClient).tables; t.agent_commissions = t.agent_commissions.filter((r) => r.agent_id !== AGA1) }
    const splitOf = (r: any) => T("commission_splits").find((s) => s.commission_id === r?.data?.id)
    const flags = () => ledgerOf(FLAG)
    const counter = () => T("agent_cap_tracking").find((r) => r.id === CAP1)?.cap_paid_to_date

    // (1) POSITIVE — the agent REALLY reached the cap: the posted records (12,000) reach the cap on their recorded terms (12,000).
    fresh(); terms(12000); capRow({ cap_amount: 12000, cap_paid_to_date: 12000 })
    const p1 = await file()
    check("T68 POSITIVE — an agent whose posted commissions (12,000 of brokerage share) reach the cap on their recorded terms (12,000) gets the capped split: the brokerage's 3,000 waived, the split row says so, no exception, nothing to explain, and the counter is not advanced past the cap",
      p1?.success === true && p1.data?.cappedAmount === 3000 && p1.data?.agentNet === 10000 && p1.data?.capNote === null && p1.data?.capPosition?.derivedPaidToDate === 12000
        && (splitOf(p1)?.metadata as Row)?.capped_amount === 3000 && flags().length === 0 && counter() === 12000,
      { p1: p1?.data ?? p1, flags: flags().length, counter: counter() })

    // (2) THE FINDING — the counter says capped; the posted records show nothing paid.
    fresh(); noPostedRecords(); terms(20000); capRow({ cap_amount: 20000, cap_paid_to_date: 20000 })
    let m = mark()
    const n1 = await file(); const f1 = flags()[0] ?? {}, d1 = (f1.detail ?? {}) as Row
    check("T68 NEGATIVE (the finding; RED AT BASE) — a counter forged to 20,000 of a 20,000 cap with NO posted commission behind it does NOT waive the brokerage's 3,000 (agent net 7,000); ONE high-severity exception lands for finance naming both numbers (stored 20,000, posted 0); the result says why in plain words",
      n1?.success === true && n1.data?.cappedAmount === 0 && n1.data?.agentNet === 7000 && flags().length === 1 && f1.status === "executed" && d1.severity === "high" && d1.owner === "finance_manager"
        && d1.stored_paid_to_date === 20000 && d1.derived_paid_to_date === 0 && /\$20,000\.00/.test(String(n1.data?.capNote)) && /support only \$0\.00/.test(String(n1.data?.capNote)) && /not applied on the counter alone/.test(String(n1.data?.capNote))
        && moneyWrites(m).filter((w) => w.table === "agent_commissions" && w.op === "insert").length === 1,
      { n1: n1?.data ?? n1, flag: [f1.status, d1.severity, d1.stored_paid_to_date, d1.derived_paid_to_date] })
    fresh(); noPostedRecords(); capRow({ cap_amount: 20000, cap_paid_to_date: 20000 })
    const n1u = await file()
    check("T68 NEGATIVE (RED AT BASE) — the same forged counter with no recorded terms at all (the cap amount lives only on the agent-writable row): not waived, one exception",
      n1u?.success === true && n1u.data?.cappedAmount === 0 && flags().length === 1, { n1u: n1u?.data ?? n1u })

    // (3) THE OTHER DIRECTION — the brokerage must not over-take, and a self-set cap amount is not the agent's terms.
    fresh(); terms(12000); capRow({ cap_amount: 50000, cap_paid_to_date: 12000 })
    const o1 = await file(); const od = (flags()[0]?.detail ?? {}) as Row
    fresh(); terms(12000); capRow({ cap_amount: 12000, cap_paid_to_date: 0 })
    const o2 = await file(); const od2 = (flags()[0]?.detail ?? {}) as Row
    check("T68 NEGATIVE (RED AT BASE) — a cap amount inflated on the row (50,000) against the recorded terms (12,000), and a counter forged DOWN to 0 against 12,000 posted: in both the posted records reach the recorded cap, so the brokerage does NOT take the 3,000 past it (capped split), and each raises one exception naming both numbers",
      o1?.success === true && o1.data?.cappedAmount === 3000 && od.stored_cap_amount === 50000 && od.applied_cap_amount === 12000 && /recorded commission terms say \$12,000\.00/.test(String(o1.data?.capNote))
        && o2?.success === true && o2.data?.cappedAmount === 3000 && od2.stored_paid_to_date === 0 && od2.derived_paid_to_date === 12000 && /counter is behind/.test(String(o2.data?.capNote)),
      { o1: o1?.data ?? o1, od, o2: o2?.data ?? o2, od2 })
    fresh(); capRow({ cap_amount: 1, cap_paid_to_date: 12000 })
    const o3 = await file(); const od3 = (flags()[0]?.detail ?? {}) as Row
    check("T68 NEGATIVE (RED AT BASE) — a cap amount the agent set to 1 with no recorded terms: the posted records 'reach' it, but an unrecorded cap never waives the brokerage's share — the 3,000 is taken and finance is told the amount is not on the agent's terms",
      o3?.success === true && o3.data?.cappedAmount === 0 && ((od3.discrepancies ?? []) as Row[]).some((d) => d.kind === "cap_amount_unverified") && /not on the agent's recorded commission terms/.test(String(o3.data?.capNote)),
      { o3: o3?.data ?? o3, od3 })

    // (4) AN UNREADABLE LEDGER REFUSES THE RECORD — nothing is written.
    const refusedOn = async (table: string) => { fresh(); terms(12000); capRow({ cap_amount: 12000, cap_paid_to_date: 12000 }); const mm = mark(); const r = await withRefused(table, () => file()); return { r, writes: moneyWrites(mm).length } }
    const uC = await refusedOn("agent_commissions"), uS = await refusedOn("commission_splits"), uT = await refusedOn("agent_cap_tracking"), uP = await refusedOn("agent_commission_profiles")
    fresh(); noPostedRecords(); terms(20000); capRow({ cap_amount: 20000, cap_paid_to_date: 20000 })
    m = mark(); const uL = await withRefused("agent_action_ledger", () => file()); const uLw = moneyWrites(m).length
    check("T68 NEGATIVE (fail closed) — with the posted commissions, the splits, the cap cycle or the recorded terms unreadable, the record is REFUSED in words with ZERO writes (never 'no rows = cap not started', never the counter alone); and a disagreement whose exception cannot be recorded refuses too",
      [uC, uS, uT, uP].every((u) => u.r?.success === false && /Nothing was recorded/.test(String(u.r?.error)) && u.writes === 0) && uL?.success === false && /exception could not be recorded/.test(String(uL?.error)) && uLw === 0,
      { uC, uS, uT, uP, uL, uLw })

    // (5) ANOTHER TENANT'S CAP ROW (and its commissions) is never read — even one keyed on this agent's id.
    fresh(); terms(12000); capRow({ cap_amount: 12000, cap_paid_to_date: 9000 })
    seed("agent_cap_tracking", [{ id: id("e", 91), brokerage_id: BB, agent_id: AGA1, cap_amount: 1, cap_paid_to_date: 999999, is_capped: true, anniversary_start: "2026-01-01", anniversary_end: "2026-12-31" }])
    seed("agent_commissions", [{ id: id("e", 92), brokerage_id: BB, agent_id: AGA1, transaction_id: DB1, status: "paid", gross_commission: 500000, agent_split_percent: 0, close_date: "2026-04-01" }])
    const x1 = await file(); const xd = (flags()[0]?.detail ?? {}) as Row
    check("T68 NEGATIVE — tenant B's cap row and commission carrying agent 1's id are never read: no overlap refusal, the position is tenant A's alone (posted 12,000 against a stored 9,000 → capped on the posted records, the exception names 9,000 and 12,000, never 999,999 or 500,000)",
      x1?.success === true && x1.data?.capPosition?.derivedPaidToDate === 12000 && x1.data?.cappedAmount === 3000 && xd.stored_paid_to_date === 9000 && !mentionsFigure(blob(x1.data), "999999") && !mentionsFigure(blob(x1.data), "500000"),
      { x1: x1?.data ?? x1 })

    // (6) THE CDA'S CAPPED VERDICT READS THE SAME DERIVED POSITION.
    const derive = () => quiet(() => CR.deriveCapPosition(G.__A1.db(), { brokerageId: BA, agentId: AGA1, asOf: "2026-06-15" }))
    fresh(); noPostedRecords(); terms(20000); capRow({ cap_amount: 20000, cap_paid_to_date: 20000 })
    const dz = await derive()
    fresh(); terms(12000); capRow({ cap_amount: 12000, cap_paid_to_date: 12000 })
    const dr = await derive()
    const dRef = await withRefused("commission_splits", () => derive())
    const cdaBody = (src: string) => { const s = stripComments(src); const at = s.indexOf("async function loadCdaContractVerdict("); if (at < 0) return ""; const end = s.indexOf("\n}\n", at); return s.slice(at, end < 0 ? undefined : end) }
    const readsCounter = (body: string) => /from\("agent_cap_tracking"\)/.test(body) || /cap_paid_to_date/.test(body)
    const body = cdaBody(raw("app/actions/cda-portal.ts"))
    const specimen = cdaBody(`async function loadCdaContractVerdict(s) {\n  // a comment naming deriveCapPosition( is not a call\n  const { data: cap } = await s.from("agent_cap_tracking").select("cap_amount, cap_paid_to_date")\n}\n`)
    check("T68 NEGATIVE (the CDA; RED AT BASE) — the derivation the CDA verdict now reads says NOT capped for the forged counter (posted 0 of 20,000) and capped for the real one; an unreadable ledger is an error (the verdict turns it into a blocker); the CDA verdict calls deriveCapPosition and no longer reads the counter (stripped source); POSITIVE CONTROL: the scanner finds the old counter read in a specimen whose comment names the new call",
      dz?.ok === true && dz.position.capReached === false && dz.position.storedPaidToDate === 20000 && dz.position.derivedPaidToDate === 0 && dr?.ok === true && dr.position.capReached === true && dRef?.ok === false
        && body.length > 0 && /deriveCapPosition\(/.test(body) && !readsCounter(body) && /cap_position_unverifiable/.test(body) && /severity: "blocker"/.test(body)
        && readsCounter(specimen) && !/deriveCapPosition\(/.test(specimen),
      { dz: dz?.position ?? dz, dr: dr?.position?.capReached, dRef, bodyLen: body.length })

    // (7) PRESERVED — the kernel's own counter increment stays.
    fresh(); terms(20000); capRow({ cap_amount: 20000, cap_paid_to_date: 12000 })
    const k1 = await file()
    check("T68 POSITIVE (preserved) — agreeing figures (posted 12,000 = stored 12,000, cap 20,000 on the terms): no exception, no note, the brokerage's 3,000 is taken and the kernel advances the counter to 15,000",
      k1?.success === true && k1.data?.cappedAmount === 0 && k1.data?.capNote === null && flags().length === 0 && counter() === 15000, { k1: k1?.data ?? k1, counter: counter() })
  }

  check("no door in §12 reached a payment rail, Stripe, a model, the mail dispatcher or the e-sign provider (counted seams)", G.__A1.providers === providersAt12, G.__A1.providers - providersAt12)

  {
    check("no fetch was attempted by any door (no provider, no network)", G.__A1.fetches === 0, G.__A1.fetches)
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log(`WAVE159_A1_FAIL — ${fails.slice(0, 12).join(" | ")}`)
  else console.log("WAVE159_A1_PASS")
  console.log(`BLIND SPOTS: in-memory database (no row security, CHECK, FK or generated column) — SIMULATED; the kernel-event emitter, the
  notification engine and lib/teams/team-scope are stubs; a positive control on a door with a long tail (payout release gate, posted-
  correction rules) proves the seat PASSES the reach gate, not that the whole door succeeds — T24 and T25 show two that land; the
  summary's office tag is the reach rule's (the person's office, then the agents row's) and earnings rows are placed by their agent's
  CURRENT office, not the office of record stamped on each split; mixed-office lines are judged by the line's agent (or, for a team's
  own line, its team); the email recipient circle is the tenant's finance tier and compliance officer by users.user_type, plus an
  outside accountant ONLY on a recorded share (§12 — the send stops at email_queue, SIMULATED: no sender runs); a finance seat's receipt queue is filtered from the newest 500 receipts in review (a tenant with more
  waiting shows an office broker only those of theirs among the 500); vendor invoices carry no office column, so a charge is judged
  by its recorded raiser (user, then team) and a bill by its deal's agent, and an invoice naming neither is the tenant owner's; the
  vendor earnings summary goes to the sponsoring office's broker and the tenant-wide books seats (§12, OC-10 — a refusal carries its
  words in its error field beside the zeros); the partners' meeting, the board packet and the money
  reels go to the finance tier whose reach is the WHOLE tenant — a multi-office tenant with no recorded tenant leadership grant now
  notifies nobody (fail closed; the owner's grant is the fix, not a wider list), and the roster read is capped at 50 seats; the board
  packet's PDF, its storage and the reel queue run on a storage stub; the document door's legacy-URL lookup is answered with the
  in-memory .ilike (the fake has no case-sensitive .like); the billing page is judged by its source, not rendered; §10 drives the
  agreement, concession, client-fee and term-change WRITERS with the session actor shape (their action doors' session resolution is
  not re-driven); the fee amendment and the term-change decision positives prove the reach PASSES, not that the whole door lands;
  a deal whose agents sit in two offices is reachable from either office; §11 drives the action doors through their real session
  resolvers, but the buyer's-agreement send positive stops at "no email on file" (the fake does not project the buyer embed —
  SIMULATED, no provider is reached either way), the settlement RECORD door shares the view's and the reversal's reach and is not
  driven itself, the listing-amendment and closing positives prove the reach PASSES (the fixture's next rule refuses), and the fake
  applies no !inner embed semantics; §12: the m1365 columns are simulated both ways (present; absent = 42703 on a read and PGRST204
  on a write, the second worded as PostgREST words it but produced by this harness, not by PostgREST — the code accepts either code
  only when the message names the m1365 column); markAgreementSigned is driven past the listing's document audit and packet scan on
  an EMPTY fixture (nothing required, nothing missing), so its gate's refusals are not exercised here; the listing form's nested-embed read is answered with ONE fixed
  row (the fake projects no embeds); the signing card is rendered in its first state (consent unticked, so its button is disabled
  either way — the office hold on the button is judged by stripped source, with a positive control); the billing portal, checkout and
  seat-door positives prove the reach PASSES (no Stripe is reached; the portal stops at the unset public address); a vendor's sponsor
  is recorded only by an invitation (a vendor added another way has none — tenant owner / finance only, fail closed); the invitation
  e-mail is not sent (the fake has no auth admin); T65 drives the conversion offer, the topology, the referral pick and the gift
  handoff as their kernels (their action doors are not re-driven here); the import budget is measured by test:proxy-graph-budget,
  not here; §13–§15 (review findings R2E-01, R2E-06, R2A-02): a vendor's or an agent's self-write is simulated by writing the row in
  the fake — the REST path itself (vendors_tenant_update, the agent_cap_tracking policies) is a live fact read from the catalog, not
  driven, and stays open until the owner packets (m1376, m1378) are applied; the door-1 contact list is answered with ONE fixed
  embed row; the vendor's DB function vendor_has_contact_access still trusts the column (owner-held); a vendor that self-sets its
  status, expiry, team or category is not driven; the CDA verdict is not driven (it reads the real clock) — the derivation it reads
  is, and its wiring is judged by stripped source with a positive control; the cap derivation counts agent_commissions and the
  commission_splits waiver only (commission_distributions and commission_calculations accept seat writes, so a counter advanced by
  the waterfall's close path reads as AHEAD of the posted record: the brokerage keeps its share and finance is sent an exception);
  a cap cycle window shifted inside one year is not detected; the recorded terms (agent_commission_profiles) also accept the team
  lead's writes (owner-held); no live readback.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
