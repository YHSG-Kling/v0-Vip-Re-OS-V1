#!/usr/bin/env tsx
/**
 * scripts/wave157-f-guard.ts — wave 157, lane 157F. WHO ACTUALLY SENDS THE COMMISSION MONEY (owner ruling D15), DRIVEN.
 *
 * The REAL calculator (lib/commission/engine.ts calculateCommission, final mode) prices a $10,000 closing on the in-memory client;
 * everything after it is the product's own doors, driven with a signed-in session per actor:
 *   §A  W157-14/W157-15 canary — the same $10,000 breakdown under DIRECT and TEAM-INTERMEDIARY payment: identical obligations
 *       (payee + amount), different payer edges; both graphs conserve (positive control: a mutated graph is caught).
 *   §B  W157-15 — brokerage → team → agent traces two legs: the team receives $X and the agent is STILL UNPAID; the brokerage cannot
 *       mark the team-paid agent paid (kernel markCommissionPaid, initiateCommissionPayout, the disbursement reconcile, a direct
 *       brokerage → agent record); a team cannot pay money it never received; the agent reads paid only when the team pays them.
 *   §C  W157-14 — direct payouts reconcile by payee; the team cannot pay an agent the brokerage pays directly (mixed arrangement).
 *   §D  W157-16 — attested external payments: the row carries payer, payee, method, amount, date, reference, proof, verification;
 *       a replayed attestation is ONE row; a provider transfer is refused (0 provider calls); a reversal restores the obligation
 *       once and never double-credits; the payee confirms receipt, nobody else can.
 *   §E  executed agreements override the setting; no executed team agreement → direct (D15); routing freezes at the first payment;
 *       a setting cannot be back-dated past its agreement.
 *   §F  CDA / no-CDA respected (the existing payout release gate); a closing attorney is a settlement party.
 *   §G  W157-34 — a payer's subscription cancellation never erases earned commission (the commission side; seam named).
 *   §H  finance screens: brokerage / team lead / agent scopes; another tenant reads and writes nothing; a forged payee line is refused.
 *
 * RED AT BASE: W157F_ROOT=<base tree> runs the same checks against the pre-wave tree (modules that did not exist are reported
 * ABSENT AT BASE; the kernel payout checks run there and go red).
 * BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157F_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── dates come from the run (never a calendar fixture judged against the clock) ─────────────────────────────────────────────
const DAY = 86_400_000
const NOW = Date.now()
const ymd = (offsetDays: number) => new Date(NOW + offsetDays * DAY).toISOString().slice(0, 10)
const TODAY = ymd(0)
const AGREEMENT_DATE = ymd(-120)
const CLOSE_DATE = ymd(-10)

// ── ids ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = () => randomUUID()
const B1 = id(), B2 = id()
const U_BROKER = id(), U_LEAD = id(), U_AG = id(), U_AG2 = id(), U_LEAD2 = id(), U_X = id()
const A_LEAD = id(), A_AG = id(), A_AG2 = id(), A_LEAD2 = id(), A_X = id()
const T1 = id(), T2 = id()
const SIG_AG = id(), SIG_AG2 = id()
const D1 = id(), D2 = id(), D3 = id()

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__F = { mem: null as MemClient | null, seat: null as string | null, providerCalls: 0 }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__F.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__F.mem }; export async function createServerClient(){ return globalThis.__F.mem }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => ({ inserted: true }); export const asWriteResult = () => ({ error: null })",
  "@/lib/kernel/lifecycle": "export const transitionLifecycle = async () => ({ success: true })",
  // COUNTED provider seam: any attempt to move money through a payment provider is a release blocker for this lane.
  "@/lib/providers/payment": "const n = () => { globalThis.__F.providerCalls++; return { success: false, error: 'provider seam: never called in this proof' } }; export const createTransfer = async () => n(); export const findTransferForPayout = async () => n(); export const createCheckoutSession = async () => n(); export const retrieveCheckoutSession = async () => n(); export const createConnectedAccount = async () => n(); export const createAccountLink = async () => n()",
  "@/lib/stripe": "export const stripe = new Proxy({}, { get() { globalThis.__F.providerCalls++; throw new Error('stripe is a counted seam in this proof — never called') } })",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const has = (p: string) => existsSync(join(ROOT, p))
const load = async (p: string): Promise<any> => { if (!has(p)) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <X,>(fn: () => Promise<X>): Promise<X> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive<X>(fn: () => Promise<X>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const as = (userId: string | null) => { G.__F.seat = userId }

// ── the tenant ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function seed(): MemClient {
  const deal = (tid: string, agentId: string) => ({ id: tid, brokerage_id: B1, agent_id: agentId, purchase_price: 400_000, commission_percentage: 2.5, close_date: CLOSE_DATE, status: "closed", stage: "CLOSED", property_address: `${tid.slice(0, 4)} Main St` })
  const profile = (agentId: string) => ({ id: id(), agent_id: agentId, brokerage_id: B1, is_active: true, split_percent: 80, effective_date: AGREEMENT_DATE })
  const mem = memSupabase({
    brokerages: [{ id: B1, offers_cda: false, commission_payout_timing: null, revenue_share_enabled: false, subscription_status: "active" }, { id: B2, offers_cda: false }],
    brokerage_settings: [],
    users: [
      { id: U_BROKER, brokerage_id: B1, user_type: "broker", email: "broker@example.test", platform_role: null },
      { id: U_LEAD, brokerage_id: B1, user_type: "agent", email: "lead@example.test", platform_role: null },
      { id: U_AG, brokerage_id: B1, user_type: "agent", email: "ag@example.test", platform_role: null },
      { id: U_AG2, brokerage_id: B1, user_type: "agent", email: "ag2@example.test", platform_role: null },
      { id: U_LEAD2, brokerage_id: B1, user_type: "agent", email: "lead2@example.test", platform_role: null },
      { id: U_X, brokerage_id: B2, user_type: "broker", email: "x@example.test", platform_role: null },
    ],
    agents: [
      { id: A_LEAD, user_id: U_LEAD, brokerage_id: B1, team_id: T1 },
      { id: A_AG, user_id: U_AG, brokerage_id: B1, team_id: T1 },
      { id: A_AG2, user_id: U_AG2, brokerage_id: B1, team_id: T1 },
      { id: A_LEAD2, user_id: U_LEAD2, brokerage_id: B1, team_id: T2 },
      { id: A_X, user_id: U_X, brokerage_id: B2, team_id: null },
    ],
    teams: [
      { id: T1, brokerage_id: B1, name: "Harbor Team", team_lead_id: U_LEAD, team_split_type: "percent", team_split_value: 20, team_split_percent: 20, terms_effective_date: AGREEMENT_DATE, cap_amount: null, deleted_at: null },
      { id: T2, brokerage_id: B1, name: "Ridge Team", team_lead_id: U_LEAD2, team_split_type: "percent", team_split_value: 10, team_split_percent: 10, terms_effective_date: AGREEMENT_DATE, cap_amount: null, deleted_at: null },
    ],
    team_members: [],
    commission_structures: [{ id: id(), brokerage_id: B1, is_default: true, is_active: true, base_percentage: 2.5 }],
    transactions: [deal(D1, A_AG), deal(D2, A_AG2), deal(D3, A_AG)],
    agent_commission_profiles: [profile(A_AG), profile(A_AG2)],
    contract_signatures: [
      // The executed team agreements in force on the deals' date (silent on who pays: the SETTING decides, within their authority).
      { id: SIG_AG, brokerage_id: B1, team_id: T1, agent_id: A_AG, contract_type: "team_agreement", esign_status: "fully_signed", fully_signed_at: `${AGREEMENT_DATE}T12:00:00Z`, effective_date: AGREEMENT_DATE, field_values: {} },
      { id: SIG_AG2, brokerage_id: B1, team_id: T1, agent_id: A_AG2, contract_type: "team_agreement", esign_status: "fully_signed", fully_signed_at: `${AGREEMENT_DATE}T12:00:00Z`, effective_date: AGREEMENT_DATE, field_values: {} },
    ],
    transaction_title_escrow: [{ id: id(), brokerage_id: B1, transaction_id: D1, settlement_agent_kind: "attorney" }],
    commission_settlement_payments: [],
    commission_distributions: [],
    agent_commissions: [],
  }, {
    stampCreatedAt: true, uuidIds: true,
    unique: { commission_settlement_payments: [["brokerage_id", "idempotency_key"], ["reverses_payment_id"]], agent_action_ledger: [["idempotency_key"]] },
  })
  const m = mem as any
  m.auth = { getUser: async () => (G.__F.seat ? { data: { user: { id: G.__F.seat, email: null, user_metadata: {}, app_metadata: {} } }, error: null } : { data: { user: null }, error: { message: "no session" } }) }
  m.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } })
  return mem
}
const T = (t: string) => ((G.__F.mem as MemClient).tables[t] ?? []) as Row[]
const ctxFor = (userId: string, userType: string) => ({ userId, agentId: null, brokerageId: B1, userType, platformRole: null, isTenantPrincipal: false })

async function main() {
  console.log(`wave157-f-guard — ROOT=${ROOT}${process.env.W157F_ROOT ? "  (RED-AT-BASE RUN)" : ""}`)
  G.__F.mem = seed()
  const LANE = has("lib/commission/settlement-ledger.ts") && has("lib/commission/payout-topology.ts")
  const actions = has("app/actions/commission-policy/payout-topology.ts") ? await load("app/actions/commission-policy/payout-topology.ts") : null
  const ledger = LANE ? await load("lib/commission/settlement-ledger.ts") : null
  const topo = LANE ? await load("lib/commission/payout-topology.ts") : null
  const { calculateCommission } = await load("lib/commission/engine.ts")
  const { finalizeCommissionAtClose, recordCommissionDepositReceived, reconcileCommissionDisbursement } = await load("lib/commission/reconcile-tracking.ts")
  const kernel = await load("lib/kernel/financial.ts")
  const mem = () => G.__F.mem as MemClient

  // ── price the deals through the ONE calculator, then close them the product's way ──────────────────────────────────────
  section("SETUP — the real waterfall prices three $10,000 closings (final mode, persisted)")
  for (const d of [D1, D2, D3]) {
    const r = await drive(() => calculateCommission({ transactionId: d, brokerageId: B1, calculationMode: "final", triggeredBy: null }))
    check(`calculateCommission(${d.slice(0, 4)}) succeeded and persisted its lines`, r.r?.success === true && T("commission_distributions").some((x) => x.transaction_id === d), r.r ?? r.threw)
    await drive(() => finalizeCommissionAtClose(mem(), { transactionId: d, brokerageId: B1, actorUserId: U_BROKER }))
    await drive(() => recordCommissionDepositReceived(mem(), { transactionId: d, brokerageId: B1, actorUserId: U_BROKER }))
  }
  const lines = (d: string) => T("commission_distributions").filter((x) => x.transaction_id === d)
  const cents = (v: unknown) => Math.round(Number(v) * 100)
  const gross1 = lines(D1).reduce((s, x) => s + cents(x.calculated_amount), 0)
  check("the waterfall conserved the $10,000 gross across its persisted lines (agent, team share, brokerage)", gross1 === 1_000_000, lines(D1).map((x) => [x.distribution_type, x.calculated_amount]))
  const acRow = (d: string) => T("agent_commissions").find((x) => x.transaction_id === d)
  check("the earnings record of each deal is APPROVED and its deposit received (non-CDA auto-approve at close)", [D1, D2, D3].every((d) => acRow(d)?.status === "approved" && !!acRow(d)?.deposit_received_at), [D1, D2, D3].map((d) => acRow(d)?.status))

  // ══ §A — the canary ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A  W157-14/15 CANARY — same $10,000, two topologies: same obligations, different payer edges")
  let directGraph: any = null, viaGraph: any = null
  if (!LANE || !actions) {
    check("W157-14/15 [ABSENT AT BASE] the settlement-responsibility graph exists", false, "lib/commission/settlement-ledger.ts / payout-topology.ts absent")
  } else {
    const g1 = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    directGraph = g1.r
    as(U_BROKER)
    const set = await drive(() => actions.setCommissionPaymentTopologyAction({ topology: "brokerage_to_team__team_to_member_agents", teamId: T1, teamPaidAgentIds: [A_AG], agreementSignatureId: SIG_AG, effectiveFrom: AGREEMENT_DATE, reason: "team agreement: the team pays its own agents" }))
    check("a finance admin sets Harbor Team as intermediary for the named agent, effective from the executed agreement's date", set.r?.success === true, set.r ?? set.threw)
    const g2 = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    viaGraph = g2.r
    const ob = (g: any) => (g?.graph?.obligations ?? []).map((o: any) => `${o.payee.type}:${o.payee.id}=${o.amountCents}`).sort()
    const ed = (g: any) => (g?.graph?.edges ?? []).filter((e: any) => e.leg !== "settlement_to_brokerage").map((e: any) => `${e.payer.type}:${e.payer.id ?? "-"}>${e.payee.type}:${e.payee.id}=${e.amountCents}`).sort()
    check("W157-14/15 POSITIVE: the obligations are IDENTICAL under both topologies (payee + amount, from the waterfall's lines)", JSON.stringify(ob(directGraph)) === JSON.stringify(ob(viaGraph)) && ob(directGraph).length === 2, { direct: ob(directGraph), via: ob(viaGraph) })
    check("W157-14/15 the obligations sum to what the waterfall paid out (agent $6,400 + team share $1,600; the brokerage's $2,000 is retained, not a payout)",
      (directGraph?.graph?.obligations ?? []).reduce((s: number, o: any) => s + o.amountCents, 0) === 800_000 && (directGraph?.graph?.retained ?? []).reduce((s: number, r: any) => s + r.amountCents, 0) === 200_000)
    check("W157-14/15 NEGATIVE: the payer edges DIFFER — direct pays the agent from the brokerage; intermediary routes the agent's share through the team",
      ed(directGraph).includes(`brokerage:->agent:${A_AG}=640000`) && ed(directGraph).includes(`brokerage:->team:${T1}=160000`)
      && ed(viaGraph).includes(`brokerage:->team:${T1}=800000`) && ed(viaGraph).includes(`team:${T1}>agent:${A_AG}=640000`) && !ed(viaGraph).some((e: string) => e.startsWith("brokerage:->agent:")),
      { direct: ed(directGraph), via: ed(viaGraph) })
    check("both graphs conserve: every obligation is discharged by exactly ONE final leg", topo.graphConservationViolations(directGraph.graph).length === 0 && topo.graphConservationViolations(viaGraph.graph).length === 0)
    const broken = { ...viaGraph.graph, edges: viaGraph.graph.edges.map((e: any) => (e.leg === "team_to_member" ? { ...e, leg: "brokerage_to_payee" } : e)) }
    broken.edges.push({ ...viaGraph.graph.edges.find((e: any) => e.leg === "brokerage_to_team"), key: "dupe", leg: "brokerage_to_payee" })
    check("POSITIVE CONTROL: the conservation check catches an obligation discharged twice", topo.graphConservationViolations(broken).length > 0)
    check("the screen shows plain language, never the enum (both labels are sentences, neither contains '_')", Object.values(topo.COMMISSION_PAYMENT_TOPOLOGY_LABEL).every((l: any) => / /.test(l) && !/_/.test(l)))
  }

  // ══ §B — brokerage → team → agent ══════════════════════════════════════════════════════════════════════════════════════
  section("§B  W157-15 — brokerage → team → agent: two legs; team receipt is not the agent's payout")
  const ac1 = acRow(D1)
  // B1 — the brokerage's EXISTING payout door, on a team-paid agent (red at base: it marks the agent paid).
  if (LANE) {
    // The intermediary route must already be configured for the kernel to know (§A set it). At base nothing reads any route.
  } else {
    // At base, describe the same arrangement the only way the base tree could ever learn it — the executed agreement.
    const sig = T("contract_signatures").find((x) => x.id === SIG_AG); if (sig) sig.field_values = { commission_paid_by: "team" }
  }
  const init = await drive(() => kernel.initiateCommissionPayout({ ctx: ctxFor(U_BROKER, "broker"), commissionId: ac1?.id, brokerageId: B1, method: "check", reference: "CHK-1" }))
  check("W157-15 NEGATIVE: initiateCommissionPayout refuses to start a brokerage payout to a team-paid agent", init.r?.success === false && /team_paid_agent/.test(String(init.r?.error)), init.r ?? init.threw)
  const kpay = await drive(() => kernel.markCommissionPaid({ ctx: ctxFor(U_BROKER, "broker"), commissionId: ac1?.id, brokerageId: B1, method: "check" }))
  check("W157-15 NEGATIVE: the brokerage CANNOT mark the team-paid agent paid itself (kernel markCommissionPaid refused, earnings still approved)", kpay.r?.success === false && /team_paid_agent/.test(String(kpay.r?.error)) && acRow(D1)?.status === "approved", { r: kpay.r, status: acRow(D1)?.status })
  const rec = await drive(() => reconcileCommissionDisbursement(mem(), { transactionId: D1, brokerageId: B1, actorUserId: U_BROKER }))
  const agentLine1 = () => lines(D1).find((x) => x.distribution_type === "agent")
  check("W157-15 NEGATIVE: the disbursement reconcile (the reaper's heal path) does not post the team-paid agent's line or earnings", acRow(D1)?.status === "approved" && agentLine1()?.status !== "paid", { rec: rec.r ?? rec.threw, line: agentLine1()?.status, ac: acRow(D1)?.status })

  if (LANE && actions) {
    const edgeBT = `b>team:${T1}`, edgeTA = `team:${T1}>agent:${A_AG}`
    as(U_LEAD)
    const early = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: edgeTA, amountCents: 640_000, method: "ach", paidOn: TODAY, reference: "TEAM-ACH-0" }))
    check("W157-15 NEGATIVE: a team cannot distribute money it never received (team → agent before brokerage → team is refused)", early.r?.success === false && /team_has_not_received/.test(String(early.r?.error)), early.r ?? early.threw)
    as(U_BROKER)
    const direct = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: `b>agent:${A_AG}`, amountCents: 640_000, method: "check", paidOn: TODAY, reference: "CHK-2" }))
    check("W157-15 NEGATIVE: the brokerage cannot record paying the team-paid agent directly (no such line on this deal)", direct.r?.success === false && /team_paid_agent/.test(String(direct.r?.error)), direct.r ?? direct.threw)
    const bt = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: edgeBT, amountCents: 800_000, method: "ach", paidOn: TODAY, reference: "BRK-ACH-1", proofUrl: "https://bank.example.test/remit/1" }))
    check("W157-15 POSITIVE: the brokerage records paying Harbor Team its allocated gross share ($8,000)", bt.r?.success === true, bt.r ?? bt.threw)
    const st = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    const agentOb = (st.r?.obligations ?? []).find((o: any) => o.payee.id === A_AG)
    check("W157-15 the team received $X and the AGENT IS STILL UNPAID ('with team, agent unpaid'); the earnings record still reads approved",
      agentOb?.status === "with_team_agent_unpaid" && acRow(D1)?.status === "approved" && agentLine1()?.status !== "paid", { status: agentOb?.status, ac: acRow(D1)?.status })
    const teamOb = (st.r?.obligations ?? []).find((o: any) => o.payee.type === "team")
    check("W157-15 the team's own share is discharged by the brokerage → team leg (paid)", teamOb?.status === "paid")
    const brokerTA = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: edgeTA, amountCents: 640_000, method: "ach", paidOn: TODAY, reference: "BRK-PRETEND" }))
    check("W157-15 NEGATIVE: the brokerage cannot record the TEAM's payment to its agent", brokerTA.r?.success === false && /team_pays_this_agent/.test(String(brokerTA.r?.error)), brokerTA.r ?? brokerTA.threw)
    as(U_LEAD2)
    const otherLead = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: edgeTA, amountCents: 640_000, method: "ach", paidOn: TODAY, reference: "R2" }))
    check("NEGATIVE: another team's lead cannot record Harbor Team's payment", otherLead.r?.success === false && /forbidden/.test(String(otherLead.r?.error)), otherLead.r ?? otherLead.threw)
    as(U_LEAD)
    const ta = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: edgeTA, amountCents: 640_000, method: "payroll", paidOn: TODAY, reference: "PAYROLL-77", proofUrl: "https://payroll.example.test/stub/77" }))
    check("W157-15 POSITIVE: the team lead records the team → agent payroll payment ($6,400)", ta.r?.success === true, ta.r ?? ta.threw)
    check("W157-15 POSITIVE: only NOW the agent's waterfall line is posted paid and the earnings record reads paid", agentLine1()?.status === "paid" && acRow(D1)?.status === "paid", { line: agentLine1()?.status, ac: acRow(D1)?.status })
    const legs = T("commission_settlement_payments").filter((p) => p.transaction_id === D1 && p.entry_type === "payment")
    check("W157-15 the graph traces TWO obligations over TWO recorded legs (brokerage → team $8,000, team → agent $6,400)", legs.length === 2 && legs.some((p) => p.leg === "brokerage_to_team" && p.amount_cents === 800_000) && legs.some((p) => p.leg === "team_to_member" && p.amount_cents === 640_000))
  }

  // ══ §C — direct payouts reconcile by payee ═══════════════════════════════════════════════════════════════════════════════
  section("§C  W157-14 — direct: the brokerage settles the team and each agent; the team does not pay agents already settled")
  const ac2 = acRow(D2)
  if (LANE && actions) {
    as(U_LEAD)
    const teamPaysDirect = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D2, edgeKey: `team:${T1}>agent:${A_AG2}`, amountCents: 640_000, method: "ach", paidOn: TODAY, reference: "T-2" }))
    check("W157-14 NEGATIVE: under the mixed arrangement the team cannot pay an agent the brokerage pays directly (no team → agent line)", teamPaysDirect.r?.success === false && /no_such_payment_line/.test(String(teamPaysDirect.r?.error)), teamPaysDirect.r ?? teamPaysDirect.threw)
  }
  const kpay2 = await drive(() => kernel.markCommissionPaid({ ctx: ctxFor(U_BROKER, "broker"), commissionId: ac2?.id, brokerageId: B1, method: "check" }))
  check("W157-14 POSITIVE CONTROL: the brokerage's existing payout door still pays a DIRECTLY-paid agent (kernel markCommissionPaid)", kpay2.r?.success === true && acRow(D2)?.status === "paid", kpay2.r ?? kpay2.threw)
  check("W157-14 the direct disbursement posts the agent's line and the team's share line by payee", lines(D2).filter((x) => x.distribution_type !== "brokerage").every((x) => x.status === "paid"), lines(D2).map((x) => [x.distribution_type, x.status]))
  if (LANE) {
    const s2 = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D2, today: TODAY }))
    check("W157-14 the settlement view reads the direct payout as paid, payee by payee, with the brokerage as payer", (s2.r?.obligations ?? []).length === 2 && (s2.r?.obligations ?? []).every((o: any) => o.status === "paid" && o.payer.type === "brokerage"), s2.r?.obligations?.map((o: any) => [o.payee.type, o.status]))
    const again = await drive(() => kernel.markCommissionPaid({ ctx: ctxFor(U_BROKER, "broker"), commissionId: ac2?.id, brokerageId: B1, method: "check" }))
    check("W157-14 NEGATIVE: a second payout of the same commission is refused (never paid twice)", again.r?.success === false)
    const k1again = await drive(() => kernel.markCommissionPaid({ ctx: ctxFor(U_BROKER, "broker"), commissionId: ac1?.id, brokerageId: B1, method: "check" }))
    check("W157-14 NEGATIVE: the team-paid agent, already paid by the team, cannot be marked paid a second time by the brokerage", k1again.r?.success === false)
  }

  // ══ §D — attested external payments, replays, reversals ══════════════════════════════════════════════════════════════════
  section("§D  W157-16 — attested external payments preserve money truth; reversal restores, replay is one payment")
  if (!LANE || !actions) {
    check("W157-16 [ABSENT AT BASE] the attested settlement payment ledger exists", false, "absent at base")
  } else {
    const row = T("commission_settlement_payments").find((p) => p.transaction_id === D1 && p.leg === "team_to_member")
    check("W157-16 the payment row carries payer, payee, method, amount, date, reference, proof and verification status — origin external_attested",
      !!row && row.payer_type === "team" && row.payer_id === T1 && row.payee_type === "agent" && row.payee_id === A_AG && row.method === "payroll" && row.amount_cents === 640_000
      && row.paid_on === TODAY && row.reference === "PAYROLL-77" && !!row.proof_url && row.verification_status === "attested" && row.origin === "external_attested", row)
    const before = T("commission_settlement_payments").length
    as(U_LEAD)
    const replay = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: `team:${T1}>agent:${A_AG}`, amountCents: 640_000, method: "payroll", paidOn: TODAY, reference: "PAYROLL-77", proofUrl: "https://payroll.example.test/stub/77" }))
    check("W157-16 NEGATIVE: one external payment re-submitted (the answer was lost) is ONE payment — the replay returns the original row", replay.r?.success === true && replay.r?.replayed === true && replay.r?.paymentId === row?.id && T("commission_settlement_payments").length === before, replay.r ?? replay.threw)
    const over = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: `team:${T1}>agent:${A_AG}`, amountCents: 100, method: "ach", paidOn: TODAY, reference: "EXTRA-1" }))
    check("W157-16 NEGATIVE: a further payment on a fully paid line is refused (no double credit)", over.r?.success === false && /exceeds_outstanding/.test(String(over.r?.error)), over.r ?? over.threw)
    as(U_BROKER)
    const prov = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D3, edgeKey: `b>team:${T1}`, amountCents: 800_000, method: "provider_transfer", paidOn: TODAY, reference: "X" }))
    check("W157-16 NEGATIVE: a 'provider transfer' is refused — the platform records only payments it did NOT make", prov.r?.success === false && /no_platform_transfer/.test(String(prov.r?.error)), prov.r ?? prov.threw)
    // Reversal: the brokerage → team leg cannot be reversed while the team already paid the money on.
    const btRow = T("commission_settlement_payments").find((p) => p.transaction_id === D1 && p.leg === "brokerage_to_team")
    const revBT = await drive(() => actions.reverseCommissionSettlementPaymentAction({ transactionId: D1, paymentId: btRow?.id, reason: "returned ACH R01" }))
    check("W157-16 NEGATIVE: the brokerage → team payment cannot be reversed while the team has already paid it on", revBT.r?.success === false && /team_already_paid_out/.test(String(revBT.r?.error)), revBT.r ?? revBT.threw)
    as(U_LEAD)
    const rev = await drive(() => actions.reverseCommissionSettlementPaymentAction({ transactionId: D1, paymentId: row?.id, reason: "payroll run voided" }))
    const afterRev = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    const ag = (afterRev.r?.obligations ?? []).find((o: any) => o.payee.id === A_AG)
    check("W157-16 POSITIVE: a reversal is a NEW row and restores the agent's obligation (owed again, with the team)", rev.r?.success === true && ag?.status === "with_team_agent_unpaid" && T("commission_settlement_payments").some((p) => p.reverses_payment_id === row?.id && p.amount_cents === -640_000), { rev: rev.r ?? rev.threw, status: ag?.status })
    const rev2 = await drive(() => actions.reverseCommissionSettlementPaymentAction({ transactionId: D1, paymentId: row?.id, reason: "payroll run voided again" }))
    check("W157-16 NEGATIVE: the same payment cannot be reversed twice (the obligation is restored once)", rev2.r?.success === false && /already_reversed/.test(String(rev2.r?.error)), rev2.r ?? rev2.threw)
    const repay = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: `team:${T1}>agent:${A_AG}`, amountCents: 640_000, method: "check", paidOn: TODAY, reference: "TEAM-CHK-101" }))
    const repay2 = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: `team:${T1}>agent:${A_AG}`, amountCents: 640_000, method: "check", paidOn: TODAY, reference: "TEAM-CHK-102" }))
    const final = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    const net = T("commission_settlement_payments").filter((p) => p.edge_key === `team:${T1}>agent:${A_AG}`).reduce((s, p) => s + Number(p.amount_cents), 0)
    check("W157-16 re-payment after the reversal settles once; a second re-payment is refused; the line nets exactly $6,400", repay.r?.success === true && repay2.r?.success === false && net === 640_000 && (final.r?.obligations ?? []).find((o: any) => o.payee.id === A_AG)?.status === "paid", { repay: repay.r, repay2: repay2.r, net })
    const newRow = T("commission_settlement_payments").find((p) => p.reference === "TEAM-CHK-101")
    as(U_AG2)
    const notPayee = await drive(() => actions.confirmCommissionSettlementPaymentAction({ transactionId: D1, paymentId: newRow?.id }))
    as(U_AG)
    const payee = await drive(() => actions.confirmCommissionSettlementPaymentAction({ transactionId: D1, paymentId: newRow?.id }))
    check("W157-16 the payee confirms receipt (attested → payee_confirmed); another agent cannot", notPayee.r?.success === false && payee.r?.success === true && T("commission_settlement_payments").find((p) => p.id === newRow?.id)?.verification_status === "payee_confirmed", { notPayee: notPayee.r, payee: payee.r })
  }
  check("W157-16 ZERO payment-provider calls in the whole run (counted seam)", G.__F.providerCalls === 0, G.__F.providerCalls)

  // ══ §E — executed agreements, D15 default, frozen routing, no back-dating ═════════════════════════════════════════════════
  section("§E  executed agreements override the setting; no authority → direct; money already moved is not re-routed")
  if (LANE && actions) {
    const S = (over: any) => ({ schedule: [], team_overrides: [], ...over })
    const viaAll = S({ schedule: [{ topology: "brokerage_to_team__team_to_member_agents", effective_from: AGREEMENT_DATE }] })
    const r1 = topo.resolvePayeeRoute({ setting: viaAll, asOf: CLOSE_DATE, teamId: T1, agentId: A_AG, executedTeamAgreement: { id: SIG_AG, commissionPaidBy: "brokerage" } })
    const r2 = topo.resolvePayeeRoute({ setting: S({}), asOf: CLOSE_DATE, teamId: T1, agentId: A_AG, executedTeamAgreement: { id: SIG_AG, commissionPaidBy: "team" } })
    check("executed agreements OVERRIDE the setting, both ways (agreement says brokerage → direct; says team → via team)", r1.route === "direct" && r1.source === "executed_agreement" && r2.route === "via_team" && r2.source === "executed_agreement")
    const r3 = topo.resolvePayeeRoute({ setting: viaAll, asOf: CLOSE_DATE, teamId: T1, agentId: A_AG, executedTeamAgreement: null })
    const r4 = topo.resolvePayeeRoute({ setting: viaAll, asOf: CLOSE_DATE, teamId: T1, agentId: A_AG, executedTeamAgreement: { id: SIG_AG, commissionPaidBy: null } })
    check("D15: a team route with NO executed team agreement in force pays the agent DIRECTLY (positive control: with one, via team)", r3.route === "direct" && /D15/.test(r3.findings.join(" ")) && r4.route === "via_team")
    const r5 = topo.resolvePayeeRoute({ setting: S({ schedule: [{ topology: "brokerage_to_team__team_to_member_agents", effective_from: TODAY }] }), asOf: CLOSE_DATE, teamId: T1, agentId: A_AG, executedTeamAgreement: { id: SIG_AG, commissionPaidBy: null } })
    check("a setting effective AFTER the deal's date does not reach that deal (effective by agreement date)", r5.route === "direct" && r5.source === "platform_default")
    // Frozen routing: switch Harbor Team back to direct for every deal dated from the agreement on; D1 already moved money.
    as(U_BROKER)
    await drive(() => actions.setCommissionPaymentTopologyAction({ topology: "brokerage_direct_to_team_and_agents", teamId: T1, agreementSignatureId: SIG_AG, effectiveFrom: AGREEMENT_DATE, reason: "back to direct" }))
    const f1 = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    const f3 = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D3, today: TODAY }))
    check("money already moved is NOT re-routed by a later setting change (D1 stays brokerage → team → agent); an unpaid deal follows the new setting (D3 direct)",
      (f1.r?.graph?.obligations ?? []).find((o: any) => o.payee.id === A_AG)?.routeSource === "frozen_at_first_payment" && (f1.r?.graph?.obligations ?? []).find((o: any) => o.payee.id === A_AG)?.route === "via_team"
      && (f3.r?.graph?.obligations ?? []).find((o: any) => o.payee.id === A_AG)?.route === "direct", { d1: f1.r?.graph?.obligations?.map((o: any) => [o.route, o.routeSource]), d3: f3.r?.graph?.obligations?.map((o: any) => o.route) })
    const back = await drive(() => actions.setCommissionPaymentTopologyAction({ topology: "brokerage_to_team__team_to_member_agents", effectiveFrom: AGREEMENT_DATE }))
    const before = await drive(() => actions.setCommissionPaymentTopologyAction({ topology: "brokerage_to_team__team_to_member_agents", teamId: T1, agreementSignatureId: SIG_AG, effectiveFrom: ymd(-200) }))
    check("a tenant-wide setting cannot be back-dated; a team arrangement cannot start before its executed agreement", back.r?.success === false && /effective_date_in_past/.test(String(back.r?.error)) && before.r?.success === false && /before_agreement/.test(String(before.r?.error)), { back: back.r, before: before.r })
    const st = T("brokerage_settings").find((x) => x.brokerage_id === B1)?.settings?.commission_payment_topology
    check("the setting lives under the tenant settings JSON key commission_payment_topology, history appended (never rewritten)", (st?.team_overrides ?? []).length === 2, st)
  }

  // ══ §F — CDA / no-CDA, closing attorney ══════════════════════════════════════════════════════════════════════════════════
  section("§F  CDA / no-CDA is respected; a closing attorney is a settlement party")
  if (LANE && actions) {
    const brk = T("brokerages").find((x) => x.id === B1)!
    brk.offers_cda = true; brk.commission_payout_timing = "at_closing_per_cda"
    as(U_BROKER)
    const cdaHeld = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D3, edgeKey: `b>team:${T1}`, amountCents: 160_000, method: "ach", paidOn: TODAY, reference: "CDA-1" }))
    check("CDA brokerage, CDA not broker-signed → the brokerage's payment is refused by the existing release gate (no payout without the CDA)", cdaHeld.r?.success === false && /cda_not_authorized|payout_not_released/.test(String(cdaHeld.r?.error)), cdaHeld.r ?? cdaHeld.threw)
    T("closing_disclosure_agreement").push({ id: id(), brokerage_id: B1, transaction_id: D3, status: "approved", broker_approved_at: new Date(NOW).toISOString(), sent_to_title_at: new Date(NOW).toISOString() })
    const cdaOk = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D3, edgeKey: `b>team:${T1}`, amountCents: 160_000, method: "ach", paidOn: TODAY, reference: "CDA-2" }))
    check("POSITIVE: once the CDA is broker-signed and delivered at a verified closing, the same payment is admitted", cdaOk.r?.success === true, cdaOk.r ?? cdaOk.threw)
    brk.offers_cda = false; brk.commission_payout_timing = null
    const noCda = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D3, edgeKey: `b>agent:${A_AG}`, amountCents: 640_000, method: "check", paidOn: TODAY, reference: "NOCDA-1" }))
    check("no CDA configured: the payment follows the funds-received gate and closes compliantly (deposit recorded → admitted)", noCda.r?.success === true && acRow(D3)?.status === "paid", noCda.r ?? noCda.threw)
    const g = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    const s = (g.r?.graph?.edges ?? []).find((e: any) => e.leg === "settlement_to_brokerage")
    check("the closing attorney is the settlement party paying the gross to the brokerage (display edge, $10,000)", s?.payer?.kind === "attorney" && s?.amountCents === 1_000_000, s)
  }

  // ══ §G — W157-34 ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G  W157-34 — earned commission survives the payer's subscription cancellation (commission side)")
  if (LANE) {
    const before = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    const brk = T("brokerages").find((x) => x.id === B1)!
    brk.subscription_status = "canceled"; brk.plan_tier = null
    T("subscriptions").push({ id: id(), brokerage_id: B1, status: "canceled", canceled_at: new Date(NOW).toISOString() })
    const after = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    const sig = (g: any) => JSON.stringify({ o: (g?.obligations ?? []).map((o: any) => [o.key, o.payee, o.amountCents, o.status]), e: (g?.edges ?? []).map((e: any) => [e.key, e.payer, e.payee, e.amountCents, e.paidCents]) })
    check("W157-34 POSITIVE: after the payer's subscription is cancelled the obligations, payees, payers and paid amounts are byte-identical", sig(before.r) === sig(after.r) && (after.r?.obligations ?? []).length === 2, { before: sig(before.r).slice(0, 200), after: sig(after.r).slice(0, 200) })
    brk.subscription_status = "active"
  }
  // The seam 157E owns: subscription / sponsorship cancellation. Commission rows are WRITTEN by no billing file (stripped source).
  const COMMISSION_TABLES = ["commission_distributions", "agent_commissions", "commission_settlement_payments", "commission_splits", "transaction_commissions"]
  const writesCommission = (src: string) => COMMISSION_TABLES.some((t) => new RegExp(`from\\(\\s*["'\`]${t}["'\`]\\s*\\)[\\s\\S]{0,240}?\\.(update|delete|insert|upsert)\\(`).test(src))
  const walk = (dir: string): string[] => { const p = join(ROOT, dir); if (!existsSync(p)) return []; return readdirSync(p).flatMap((f) => { const q = join(dir, f); return statSync(join(ROOT, q)).isDirectory() ? walk(q) : /\.(ts|tsx)$/.test(f) ? [q] : [] }) }
  const billing = [...walk("lib/billing"), ...walk("app/api/billing"), ...walk("app/actions/billing"), ...walk("lib/sponsorship")].filter((f) => /billing|sponsor/i.test(f))
  const offenders = billing.filter((f) => writesCommission(stripComments(raw(f))))
  check(`W157-34 NEGATIVE: no subscription / sponsorship cancellation file writes a commission table (${billing.length} files scanned: lib/billing, app/api/billing, app/actions/billing, lib/sponsorship)`, billing.length > 0 && offenders.length === 0, offenders)
  check("POSITIVE CONTROL: the same scan DOES see the commission writes in lib/commission/payment-tracker.ts", writesCommission(stripComments(raw("lib/commission/payment-tracker.ts"))))
  if (LANE) check("W157-34 the settlement reader consults no subscription / plan tier (stripped source)", !/subscription|plan_tier/.test(stripComments(raw("lib/commission/settlement-ledger.ts")) + stripComments(raw("lib/commission/payout-topology.ts"))))

  // ══ §H — finance screens & tenancy ═══════════════════════════════════════════════════════════════════════════════════════
  section("§H  finance screens: brokerage / team lead / agent scopes; another tenant sees nothing")
  if (LANE && actions) {
    as(U_BROKER)
    const vb = await drive(() => actions.getCommissionSettlementViewAction())
    as(U_LEAD)
    const vl = await drive(() => actions.getCommissionSettlementViewAction())
    as(U_AG2)
    const va = await drive(() => actions.getCommissionSettlementViewAction())
    as(U_X)
    const vx = await drive(() => actions.getCommissionSettlementViewAction())
    as(null)
    const vn = await drive(() => actions.getCommissionSettlementViewAction())
    const dealsOf = (v: any) => (v?.rows ?? []).map((r: any) => r.transactionId).sort()
    check("the brokerage sees its own accounting: every deal, every payee line", vb.r?.success === true && vb.r.role === "brokerage" && dealsOf(vb.r).length === 3, vb.r ?? vb.threw)
    check("the team lead sees the team's obligations and payments (Harbor Team deals)", vl.r?.success === true && vl.r.role === "team_lead" && dealsOf(vl.r).length === 3 && (vl.r.rows ?? []).every((r: any) => r.obligations.length > 0), vl.r ?? vl.threw)
    const agRows = va.r?.rows ?? []
    check("an agent sees ONLY their own lines — never another agent's private payout", va.r?.success === true && va.r.role === "agent" && agRows.length === 1 && agRows.every((r: any) => r.obligations.every((o: any) => o.payeeIsViewer)) && !JSON.stringify(agRows).includes(A_AG), agRows)
    check("another tenant reads NOTHING of this brokerage's commissions", vx.r?.success === true && (vx.r.rows ?? []).length === 0, vx.r)
    check("no session → refused", vn.r?.success === false, vn.r)
    as(U_X)
    const xw = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D2, edgeKey: `b>team:${T1}`, amountCents: 100, method: "ach", paidOn: TODAY, reference: "X-1" }))
    const xs = await drive(() => actions.setCommissionPaymentTopologyAction({ topology: "brokerage_to_team__team_to_member_agents", teamId: T1, effectiveFrom: TODAY }))
    check("another tenant cannot record a payment on this brokerage's deal, nor configure its team (zero rows written)", xw.r?.success === false && xs.r?.success === false && !T("commission_settlement_payments").some((p) => p.brokerage_id === B2), { xw: xw.r, xs: xs.r })
    as(U_AG)
    const agentSet = await drive(() => actions.setCommissionPaymentTopologyAction({ topology: "brokerage_to_team__team_to_member_agents", effectiveFrom: TODAY }))
    check("an agent cannot change who pays commissions", agentSet.r?.success === false && /forbidden/.test(String(agentSet.r?.error)), agentSet.r)
    as(U_BROKER)
    const forged = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D2, edgeKey: `b>agent:${A_X}`, amountCents: 100, method: "ach", paidOn: TODAY, reference: "F-1" }))
    check("a forged payee line (another tenant's agent) is refused — payee and amount come from the waterfall, never the request", forged.r?.success === false && /no_such_payment_line/.test(String(forged.r?.error)), forged.r)
  }

  // ══ one calculator ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("ONE CALCULATOR — the settlement modules read the waterfall's output and price nothing")
  if (LANE) {
    const src = stripComments(raw("lib/commission/settlement-ledger.ts")) + stripComments(raw("lib/commission/payout-topology.ts"))
    const pricing = /waterfall\/\d\d|calculateCommission|split_percent|commission_percentage|purchase_price/
    check("the settlement modules import no waterfall stage and read no price / rate / split", !pricing.test(src))
    check("POSITIVE CONTROL: the same pattern finds pricing in lib/commission/engine.ts", pricing.test(stripComments(raw("lib/commission/engine.ts"))))
  }

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE157_F_PASS" : "WAVE157_F_FAIL")
  console.log(`BLIND SPOTS:
  · in-memory client — row security (m1120's policies), the append-only trigger and the CHECKs are NOT executed; the tenant predicates
    and the gates in TypeScript are what is driven. m1120 is written, not applied: live, every writer refuses by name until it is.
  · Executed agreements are read from contract_signatures 'team_agreement' rows; "who pays" is read from field_values.commission_paid_by —
    an executed paper that states it elsewhere is read as SILENT (the setting then decides within the agreement's authority).
  · The team-lead override line is recognised as the TEAM's share by its payee being the team's lead (persisted rows carry no note).
  · Attested payments are attestations: nothing reconciles them against a bank feed (QuickBooks matching is the existing, separate rail).
  · A reversal of a payment whose waterfall line was already POSTED cannot un-post the line (m689 append-only): the settlement view shows
    the amount owed again and returns a finding naming the correction path; the earnings record stays 'paid' (terminal) — said, not fixed.
  · W157-34 is asserted on the COMMISSION side only (graph identity across a cancelled subscription + a stripped-source scan of the
    billing / sponsorship files for commission writes); the cancellation door itself is lane 157E's.
  · SIMULATED: no live database, no provider; the payment-provider and Stripe modules are counted seams (0 calls).`)
  if (failed > 0) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
