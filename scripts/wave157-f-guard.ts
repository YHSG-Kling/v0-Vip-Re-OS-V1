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
// Round 2: D4 paid by the payout button, D5 by the attested door (parity), D6 the pre-fix narrow path (negative control), D7 a team
// lead who also sells (the team's share vs the lead's own split), EXTRA — 20 more closings so a brokerage has more than one page.
const D4 = id(), D5 = id(), D6 = id(), D7 = id()
const C4 = id(), C5 = id(), C6 = id()
const EXTRA = Array.from({ length: 20 }, () => id())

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
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const as = (userId: string | null) => { G.__F.seat = userId }

// ── the tenant ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function seed(extra: { missingColumns?: Record<string, string[]> } = {}): MemClient {
  const deal = (tid: string, agentId: string) => ({ id: tid, brokerage_id: B1, agent_id: agentId, purchase_price: 400_000, commission_percentage: 2.5, close_date: CLOSE_DATE, status: "closed", stage: "CLOSED", property_address: `${tid.slice(0, 4)} Main St` })
  const profile = (agentId: string) => ({ id: id(), agent_id: agentId, brokerage_id: B1, is_active: true, split_percent: 80, effective_date: AGREEMENT_DATE })
  const mem = memSupabase({
    brokerages: [{ id: B1, offers_cda: false, commission_payout_timing: null, revenue_share_enabled: false, subscription_status: "active" }, { id: B2, offers_cda: false }],
    // Lifetime conversion held until payout — so the payout tail's lifetime release is OBSERVABLE in the parity proof.
    brokerage_settings: [{ id: id(), brokerage_id: B1, settings: { lifetime_conversion: { require_payout_verified: true } }, updated_at: new Date(NOW - DAY).toISOString() }],
    users: [
      { id: U_BROKER, brokerage_id: B1, user_type: "broker", email: "broker@example.test", platform_role: null },
      { id: U_LEAD, brokerage_id: B1, user_type: "agent", email: "lead@example.test", platform_role: null, first_name: "Lena", last_name: "Lead" },
      { id: U_AG, brokerage_id: B1, user_type: "agent", email: "ag@example.test", platform_role: null, first_name: "Ann", last_name: "Agent" },
      { id: U_AG2, brokerage_id: B1, user_type: "agent", email: "ag2@example.test", platform_role: null, first_name: "Bo", last_name: "Seller" },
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
    // The team lead also sells and has their OWN split on the team (the normal case — round 2, item 3).
    team_members: [{ id: id(), agent_id: A_LEAD, team_id: T1, brokerage_id: B1, split_percent: 10, source_of_funds: "agent", role: "lead", is_active: true, effective_from: AGREEMENT_DATE, effective_to: null }],
    commission_structures: [{ id: id(), brokerage_id: B1, is_default: true, is_active: true, base_percentage: 2.5 }],
    transactions: [deal(D1, A_AG), deal(D2, A_AG2), deal(D3, A_AG), { ...deal(D4, A_AG2), buyer_contact_id: C4 }, { ...deal(D5, A_AG2), buyer_contact_id: C5 }, { ...deal(D6, A_AG2), buyer_contact_id: C6 }, deal(D7, A_LEAD), ...EXTRA.map((x) => deal(x, A_AG2))],
    agent_commission_profiles: [profile(A_AG), profile(A_AG2), profile(A_LEAD)],
    contacts: [C4, C5, C6].map((c) => ({ id: c, contact_id: id(), brokerage_id: B1, contact_type: "client", status: "active", agent_id: A_AG2, first_name: "Pat", last_name: "Buyer" })),
    activities: [[D4, C4], [D5, C5], [D6, C6]].map(([d]) => ({ id: id(), brokerage_id: B1, transaction_id: d, activity_type: "lifetime_conversion_pending_payout", status: "pending", title: "CLOSED / PAYOUT PENDING" })),
    transaction_commissions: [D4, D5, D6].map((d) => ({ id: id(), brokerage_id: B1, transaction_id: d, recipient_type: "agent", recipient_id: A_AG2, status: "approved", calculated_amount: 6400, paid_date: null })),
    contract_signatures: [
      // The executed team agreements in force on the deals' date (silent on who pays: the SETTING decides, within their authority).
      { id: SIG_AG, brokerage_id: B1, team_id: T1, agent_id: A_AG, contract_type: "team_agreement", esign_status: "fully_signed", fully_signed_at: `${AGREEMENT_DATE}T12:00:00Z`, effective_date: AGREEMENT_DATE, field_values: {} },
      { id: SIG_AG2, brokerage_id: B1, team_id: T1, agent_id: A_AG2, contract_type: "team_agreement", esign_status: "fully_signed", fully_signed_at: `${AGREEMENT_DATE}T12:00:00Z`, effective_date: AGREEMENT_DATE, field_values: {} },
    ],
    transaction_title_escrow: [{ id: id(), brokerage_id: B1, transaction_id: D1, settlement_agent_kind: "attorney" }],
    commission_settlement_payments: [],
    sponsor_conversion_offers: [],
    commission_distributions: [],
    agent_commissions: [],
  }, {
    stampCreatedAt: true, uuidIds: true, ...extra,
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
  for (const d of [D1, D2, D3, D4, D5, D6, D7, ...EXTRA]) {
    const r = await drive(() => calculateCommission({ transactionId: d, brokerageId: B1, calculationMode: "final", triggeredBy: null }))
    if (r.r?.success !== true || !T("commission_distributions").some((x) => x.transaction_id === d)) check(`calculateCommission(${d.slice(0, 4)}) succeeded and persisted its lines`, false, r.r ?? r.threw)
    await drive(() => finalizeCommissionAtClose(mem(), { transactionId: d, brokerageId: B1, actorUserId: U_BROKER }))
    await drive(() => recordCommissionDepositReceived(mem(), { transactionId: d, brokerageId: B1, actorUserId: U_BROKER }))
  }
  check(`calculateCommission priced and persisted all ${7 + EXTRA.length} closings`, [D1, D2, D3, D4, D5, D6, D7, ...EXTRA].every((d) => T("commission_distributions").some((x) => x.transaction_id === d)))
  const lines = (d: string) => T("commission_distributions").filter((x) => x.transaction_id === d)
  const cents = (v: unknown) => Math.round(Number(v) * 100)
  const gross1 = lines(D1).reduce((s, x) => s + cents(x.calculated_amount), 0)
  check("the waterfall conserved the $10,000 gross across its persisted lines (agent, team share, brokerage)", gross1 === 1_000_000, lines(D1).map((x) => [x.distribution_type, x.calculated_amount]))
  const acRow = (d: string) => T("agent_commissions").find((x) => x.transaction_id === d)
  check("the earnings record of each deal is APPROVED and its deposit received (non-CDA auto-approve at close)", [D1, D2, D3, D4, D5, D6, D7].every((d) => acRow(d)?.status === "approved" && !!acRow(d)?.deposit_received_at), [D1, D2, D3].map((d) => acRow(d)?.status))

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
    // Owner, 2026-11-11 (lib/errors' payer rule; lane 157X2): WHO pays is the tenant's own payer in the ONE presenter's words.
    const E: any = await load("lib/errors/index.ts")
    const lbl = (kind: string) => typeof topo.commissionPaymentTopologyLabel === "function" ? topo.COMMISSION_PAYMENT_TOPOLOGIES.map((t: string) => topo.commissionPaymentTopologyLabel(t, E.tenantPayerWords({ kind }))).join(" | ") : "<<no commissionPaymentTopologyLabel>>"
    check("PAYER WORDS POSITIVE: a BROKERAGE tenant reads its brokerage as the payer on both arrangements ('Your brokerage pays each team …')", lbl("brokerage").split(" | ").length === 2 && lbl("brokerage").split(" | ").every((l: string) => /^Your brokerage pays each team/.test(l)), lbl("brokerage"))
    check("PAYER WORDS NEGATIVE: a solo / team / unread tenant never reads a brokerage payer (the presenter's payer rule refuses none of them)", typeof topo.commissionPaymentTopologyLabel === "function" && ["solo", "team", "unknown"].every((k) => !/brokerage/i.test(lbl(k)) && E.tenantCopyVerdict(lbl(k), { payer: { kind: k } }).ok) && !/brokerage/i.test(Object.values(topo.COMMISSION_PAYMENT_TOPOLOGY_LABEL).join(" ")), { solo: lbl("solo"), team: lbl("team"), unknown: lbl("unknown") })
    check("PAYER WORDS POSITIVE CONTROL: the presenter's payer rule DOES refuse 'The brokerage pays each team its share' for a solo tenant", !E.tenantCopyVerdict("The brokerage pays each team its share and pays every agent directly", { payer: { kind: "solo" } }).ok)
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
  // Round 2: + lib/kernel/sponsor-conversion.ts — lane 157E's sponsorship-cancellation door (the W157-34 seam, named).
  const billing = [...walk("lib/billing"), ...walk("app/api/billing"), ...walk("app/actions/billing"), ...walk("lib/sponsorship"), ...(existsSync(join(ROOT, "lib/kernel/sponsor-conversion.ts")) ? ["lib/kernel/sponsor-conversion.ts"] : [])].filter((f) => /billing|sponsor/i.test(f))
  if (has("lib/kernel/sponsor-conversion.ts")) check("W157-34 the scan includes lane 157E's cancellation door lib/kernel/sponsor-conversion.ts", billing.includes("lib/kernel/sponsor-conversion.ts"))
  const offenders = billing.filter((f) => writesCommission(stripComments(raw(f))))
  check(`W157-34 NEGATIVE: no subscription / sponsorship cancellation file writes a commission table (${billing.length} files scanned: lib/billing, app/api/billing, app/actions/billing, lib/sponsorship)`, billing.length > 0 && offenders.length === 0, offenders)
  check("POSITIVE CONTROL: the same scan DOES see the commission writes in lib/commission/payment-tracker.ts", writesCommission(stripComments(raw("lib/commission/payment-tracker.ts"))))
  if (LANE) check("W157-34 the settlement reader consults no subscription / plan tier (stripped source)", !/subscription|plan_tier/.test(stripComments(raw("lib/commission/settlement-ledger.ts")) + stripComments(raw("lib/commission/payout-topology.ts"))))


  // ══ §I — ONE PAYOUT PATH ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("§I  ONE PAYOUT PATH — the button and the attested door leave byte-identical downstream state")
  const DROP_KEY = (k: string) => k === "id" || /_id$/.test(k) || (/_at$/.test(k) && k !== "paid_at" && k !== "payment_initiated_at") || /^(approved_by|deposit_received_by|title|notes|description|created_by)$/.test(k)
  const norm = (rows: Row[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !DROP_KEY(k)).sort(([a], [b]) => a.localeCompare(b))))
  const snap = (d: string, contact: string | null) => {
    const ac = T("agent_commissions").filter((x) => x.transaction_id === d)
    const order = (a: Row, b: Row) => `${a.distribution_type}|${a.entry_type ?? ""}|${a.calculated_amount}`.localeCompare(`${b.distribution_type}|${b.entry_type ?? ""}|${b.calculated_amount}`)
    return {
      earnings: JSON.stringify(norm(ac)),
      lines: JSON.stringify(norm(lines(d).slice().sort(order))),
      splits: JSON.stringify(norm(T("commission_splits").filter((x) => ac.some((a) => a.id === x.commission_id)))),
      stamp: JSON.stringify(norm(T("transaction_commissions").filter((x) => x.transaction_id === d))),
      lifetime: JSON.stringify([...norm(T("contacts").filter((x) => x.id === contact)), ...norm(T("activities").filter((x) => x.transaction_id === d && x.activity_type === "lifetime_conversion_pending_payout"))]),
    }
  }
  const PAID_AT = `${TODAY}T12:00:00.000Z`
  const ytd = () => Number(T("agents").find((a) => a.id === A_AG2)?.ytd_transactions ?? 0)
  const y0 = ytd()
  const button = await drive(() => kernel.markCommissionPaid({ ctx: ctxFor(U_BROKER, "broker"), commissionId: acRow(D4)?.id, brokerageId: B1, method: "ach", paidAt: PAID_AT }))
  const y1 = ytd()
  check("parity setup: the payout button paid D4", button.r?.success === true && acRow(D4)?.status === "paid", button.r ?? button.threw)
  if (LANE && actions) {
    as(U_BROKER)
    const p1 = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D5, edgeKey: `b>team:${T1}`, amountCents: 160_000, method: "ach", paidOn: TODAY, reference: "D5-TEAM" }))
    const p2 = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D5, edgeKey: `b>agent:${A_AG2}`, amountCents: 640_000, method: "ach", paidOn: TODAY, reference: "D5-AGENT" }))
    const y2 = ytd()
    check("parity setup: the attested door paid D5 (team share, then the agent)", p1.r?.success === true && p2.r?.success === true, { p1: p1.r ?? p1.threw, p2: p2.r ?? p2.threw })
    const a = snap(D4, C4), b = snap(D5, C5)
    for (const k of Object.keys(a) as Array<keyof typeof a>) check(`PARITY (${k}): the same commission paid through either door leaves identical ${k}`, a[k] === b[k], { button: a[k].slice(0, 300), attested: b[k].slice(0, 300) })
    check("PARITY (YTD): each door counts the closing once in the agent's YTD", y1 === y0 + 1 && y2 === y1 + 1, { y0, y1, y2 })
    check("PARITY (lifetime release): the payout released the held lifetime conversion through both doors", T("activities").filter((x) => (x.transaction_id === D4 || x.transaction_id === D5) && x.activity_type === "lifetime_conversion_pending_payout").every((x) => x.status === "completed"))
  } else check("ONE PAYOUT PATH [ABSENT AT BASE] the attested door exists", false)
  // NEGATIVE CONTROL — the pre-round-2 attested door: a narrow update of the earnings record + the lines, without the payout tail.
  const acD6 = acRow(D6)!
  const savedD6 = { ac: { ...acD6 }, lines: lines(D6).map((l) => [l, { ...l }] as const) }
  acD6.status = "paid"; acD6.paid_at = PAID_AT; acD6.payment_method = "ach"; acD6.payment_initiated_at = PAID_AT
  for (const l of lines(D6)) { l.status = "paid"; l.paid_at = PAID_AT }
  const c4 = snap(D4, C4), c6 = snap(D6, C6)
  check("NEGATIVE CONTROL: a payout that skips the tail (narrow update — no stamp sync, no lifetime release) is CAUGHT by the parity comparison",
    c4.stamp !== c6.stamp && c4.lifetime !== c6.lifetime, { stamp: c4.stamp === c6.stamp, lifetime: c4.lifetime === c6.lifetime })
  Object.assign(acD6, savedD6.ac); for (const [l, v] of savedD6.lines) Object.assign(l, v)

  // ══ §J — a reversal restores the obligation in the CANONICAL state ══════════════════════════════════════════════════════
  section("§J  ruling 5 — a returned payment re-opens the line in the canonical state; re-payment is paid once; replay changes nothing")
  if (LANE && actions) {
    const agentLine = () => lines(D5).filter((x) => x.distribution_type === "agent")
    const pay = T("commission_settlement_payments").find((p) => p.transaction_id === D5 && p.reference === "D5-AGENT")
    const yBefore = ytd()
    as(U_BROKER)
    const rv = await drive(() => actions.reverseCommissionSettlementPaymentAction({ transactionId: D5, paymentId: pay?.id, reason: "ACH returned R01 — insufficient funds" }))
    const openRows = agentLine().filter((x) => x.status === "pending")
    check("the reversal is recorded and re-opens the line through correctCommissionDistribution (a posted reversal + an OPEN adjustment of the same amount)",
      rv.r?.success === true && agentLine().some((x) => x.entry_type === "reversal" && x.status === "paid" && cents(x.calculated_amount) === -640_000) && openRows.length === 1 && cents(openRows[0].calculated_amount) === 640_000, rv.r ?? rv.threw)
    check("CANONICAL: the earnings record reads OWED again (paid → approved), the stamp follows, YTD drops by the one closing", acRow(D5)?.status === "approved" && !acRow(D5)?.paid_at && T("transaction_commissions").find((x) => x.transaction_id === D5)?.status === "approved" && ytd() === yBefore - 1, { ac: acRow(D5)?.status, ytd: ytd(), yBefore })
    check("CANONICAL: the amount owed is unchanged (entries sum to $6,400) — a returned payment is not a change of what was earned", agentLine().reduce((t, x) => t + cents(x.calculated_amount), 0) === 640_000)
    const q = await drive(() => kernel.loadCommissionQueue({ ctx: ctxFor(U_BROKER, "broker"), brokerageId: B1 }))
    check("CANONICAL: the brokerage's payout queue lists the commission again (approved, awaiting payout)", ((q.r?.data ?? []) as any[]).some((c) => c.transactionId === D5 && c.status === "approved"), q.r?.success)
    as(U_AG2)
    const av = await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D5 }))
    check("the agent's own view reads the line as not paid", (av.r?.rows?.[0]?.obligations ?? []).some((o: any) => o.payeeIsViewer && o.status !== "paid"), av.r)
    const rowsBefore = lines(D5).length, payBefore = T("commission_settlement_payments").length
    as(U_BROKER)
    const rv2 = await drive(() => actions.reverseCommissionSettlementPaymentAction({ transactionId: D5, paymentId: pay?.id, reason: "ACH returned R01 — again" }))
    const direct = await drive(() => kernel.correctCommissionDistribution({ ctx: { ...ctxFor(U_BROKER, "broker"), brokerageId: B1 }, distributionId: agentLine().find((x) => (x.entry_type ?? "entry") === "entry")?.id, kind: "reversal", reason: "replayed returned payment", returnedPayment: { reference: pay?.id } }))
    check("REPLAY: a replayed reversal (door or correction path) changes NOTHING — no new ledger rows, no new payment rows", rv2.r?.success === false && direct.r?.success === true && lines(D5).length === rowsBefore && T("commission_settlement_payments").length === payBefore, { rv2: rv2.r, direct: direct.r, rows: [rowsBefore, lines(D5).length] })
    const again = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D5, edgeKey: `b>agent:${A_AG2}`, amountCents: 640_000, method: "check", paidOn: TODAY, reference: "D5-AGENT-2" }))
    const paidCents = agentLine().filter((x) => x.status === "paid").reduce((t, x) => t + cents(x.calculated_amount), 0)
    check("RE-PAYMENT: paid ONCE — the open row is posted, the paid entries net exactly $6,400, nothing is left open, the earnings record reads paid, YTD counts it once",
      again.r?.success === true && paidCents === 640_000 && agentLine().every((x) => x.status === "paid") && acRow(D5)?.status === "paid" && ytd() === yBefore, { again: again.r ?? again.threw, paidCents, ytd: ytd(), yBefore })
    const over = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D5, edgeKey: `b>agent:${A_AG2}`, amountCents: 640_000, method: "check", paidOn: TODAY, reference: "D5-AGENT-3" }))
    check("NEGATIVE: a third payment is refused — no double credit after a reversal", over.r?.success === false && /exceeds_outstanding/.test(String(over.r?.error)), over.r)
  } else check("ruling 5 [ABSENT AT BASE] the reversal door exists", false)

  // ══ §K — the team's share vs the lead's own split ═══════════════════════════════════════════════════════════════════════
  section("§K  W157-15 — a team lead who also sells: the team's share and the lead's own split are two obligations")
  // The calculator never puts both on ONE deal: resolveTeamLeadOverride takes no cut of the lead's own deal (team-lead-split.ts), and a
  // team_members split is keyed to the CLOSING agent (08-team-split.ts). So the collision is: on the lead's OWN deal (D7) the lead's
  // personal split line names the lead — exactly what "paid to the team's lead" read as the TEAM's share; on a member's deal (D1) the
  // team's share also names the lead. The label tells them apart.
  const d7 = lines(D7), d1tm = lines(D1).filter((x) => x.distribution_type === "team_member")
  check("the calculator labels what it persists: the lead's own split is 'member_split' (D7), the team's share on a member's deal is 'team_share' (D1)",
    d7.filter((x) => x.distribution_type === "team_member").map((x) => `${x.team_line_role}:${x.agent_id === A_LEAD}`).join() === "member_split:true" && d1tm.map((x) => `${x.team_line_role}:${x.agent_id === A_LEAD}`).join() === "team_share:true",
    { d7: d7.map((x) => [x.distribution_type, x.agent_id === A_LEAD, x.team_line_role]), d1: d1tm.map((x) => x.team_line_role) })
  if (LANE) {
    const g7 = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D7, today: TODAY }))
    const g1 = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    const own = ((g7.r?.obligations ?? []) as any[]).find((o) => o.distributionType === "team_member")
    const share = ((g1.r?.obligations ?? []) as any[]).find((o) => o.distributionType === "team_member")
    check("POSITIVE: the lead's own split is owed to the LEAD personally (payer: brokerage); the team's share is owed to the TEAM — two obligations, two payees, each with its payer",
      own?.payee?.type === "agent" && own?.payee?.id === A_LEAD && own?.payer?.type === "brokerage" && share?.payee?.type === "team" && share?.payee?.id === T1 && share?.payer?.type === "brokerage", { own: own && [own.payee, own.payer], share: share && [share.payee, share.payer] })
    // NEGATIVE CONTROL: the same D7 rows without the label (a row written before m1120) — the old payee heuristic reads the lead's
    // PERSONAL payout as the TEAM's share (the defect, W157-15 negative) — and the graph names it as a finding.
    const saved = d7.map((x) => [x, x.team_line_role] as const)
    for (const x of d7) delete x.team_line_role
    const g7b = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D7, today: TODAY }))
    for (const [x, r] of saved) x.team_line_role = r
    const misread = ((g7b.r?.obligations ?? []) as any[]).find((o) => o.distributionType === "team_member")
    check("NEGATIVE CONTROL: unlabeled, the lead's personal split is misread as the team's share — and the finding says so", misread?.payee?.type === "team" && (g7b.r?.findings ?? []).some((f: string) => /predates the team-share label/.test(f)), misread?.payee)
  }

  // On a database m1120 has not reached the label column does not exist. The calculation must never be refused for it, and the graph still reads.
  {
    const live = G.__F.mem
    G.__F.mem = seed({ missingColumns: { commission_distributions: ["team_line_role"] } })
    const r = await drive(() => calculateCommission({ transactionId: D1, brokerageId: B1, calculationMode: "final", triggeredBy: null }))
    const persisted = T("commission_distributions").filter((x) => x.transaction_id === D1)
    check("PRE-m1120: the calculation is NOT refused for the label (stage 11 retries without team_line_role) — every line persisted",
      r.r?.success === true && persisted.length >= 3 && persisted.every((x) => !("team_line_role" in x)), r.r ?? r.threw)
    if (LANE) {
      const g = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
      check("PRE-m1120: the settlement graph still reads (the read retries without the column) and names the fallback", g.r?.ok === true && (g.r?.findings ?? []).some((f: string) => /predates the team-share label/.test(f)), g.r?.error ?? g.threw)
    }
    G.__F.mem = live
  }

  // ══ §L — tax / 1099 responsibility is recorded, never inferred ═══════════════════════════════════════════════════════════
  section("§L  tax / 1099 responsibility — RECORDED per team, effective-dated, never derived from who pays")
  if (LANE && actions) {
    as(U_BROKER)
    const before = await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D3 }))
    const routesBefore = JSON.stringify((before.r?.rows?.[0]?.obligations ?? []).map((o: any) => [o.key, o.route, o.payer]))
    check("default: not recorded — even for a team that routes money (nothing is inferred from who pays)", (before.r?.rows?.[0]?.obligations ?? []).every((o: any) => o.taxRecord === "Not recorded"), before.r?.rows?.[0]?.obligations)
    const set = await drive(() => actions.setCommissionTaxResponsibilityAction({ teamId: T1, value: "team", effectiveFrom: AGREEMENT_DATE }))
    const after = await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D3 }))
    const ob = after.r?.rows?.[0]?.obligations ?? []
    check("a finance admin records 'the team issues the 1099' for Harbor Team: shown next to the payer, in plain words, with the not-tax-advice notice",
      set.r?.success === true && ob.some((o: any) => /team issues the 1099/.test(o.taxRecord)) && (after.r?.rows?.[0]?.findings ?? []).some((f: string) => /accountant/.test(f)), { set: set.r, ob })
    check("recording tax responsibility changes NO payment route", JSON.stringify(ob.map((o: any) => [o.key, o.route, o.payer])) === routesBefore)
    const st = T("brokerage_settings").find((x) => x.brokerage_id === B1)?.settings?.commission_payment_topology?.tax_responsibility ?? []
    check("stored effective-dated under the same tenant policy key (no new table)", st.length === 1 && st[0].value === "team" && st[0].effective_from === AGREEMENT_DATE, st)
    const later = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D3, today: TODAY }))
    check("effective-dated: a record effective after a deal's date does not reach it (positive control above reached it)", topo.taxResponsibilityFor({ schedule: [], team_overrides: [], tax_responsibility: [{ team_id: T1, value: "team", effective_from: ymd(5) }] }, T1, CLOSE_DATE) === "not_recorded" && later.r?.taxByTeam?.[T1] === "team")
    as(U_AG)
    const ag = await drive(() => actions.setCommissionTaxResponsibilityAction({ teamId: T1, value: "brokerage" }))
    check("an agent cannot record who issues the 1099", ag.r?.success === false && /forbidden/.test(String(ag.r?.error)), ag.r)
  }

  // ══ m1120 hygiene ══════════════════════════════════════════════════════════════════════════════════════════════════════
  const m1120 = raw("supabase/migrations/m1120-commission-settlement-payments-attested-payer-to-payee-ledger.sql").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n")
  if (LANE) {
    const restrict = (t: string) => new RegExp(`${t}\\s+uuid NOT NULL REFERENCES public\\.\\w+\\(id\\) ON DELETE RESTRICT`).test(m1120)
    check("m1120: brokerage_id and transaction_id are ON DELETE RESTRICT (no irreversible deletion of a closing record under the ledger)", restrict("brokerage_id") && restrict("transaction_id") && !/ON DELETE CASCADE/.test(m1120))
    check("POSITIVE CONTROL: the same rule reads a CASCADE text as a violation", /ON DELETE CASCADE/.test(m1120.replace("transaction_id      uuid NOT NULL REFERENCES public.transactions(id) ON DELETE RESTRICT", "transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE")))
    check("m1120: the append-only trigger function pins SET search_path = public", /commission_settlement_payments_append_only\(\) RETURNS trigger\s+LANGUAGE plpgsql SET search_path = public/.test(m1120))
    check("m1120: commission_distributions.team_line_role is additive (nullable, CHECKed to team_member lines)", /ADD COLUMN IF NOT EXISTS team_line_role text;/.test(m1120) && /team_line_role IN \('team_share', 'member_split'\)/.test(m1120))
  }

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
    const ALL = 7 + EXTRA.length
    check(`the brokerage sees its own accounting: the TRUE total (${ALL} closings), one page of 25`, vb.r?.success === true && vb.r.role === "brokerage" && vb.r.total === ALL && dealsOf(vb.r).length === 25, { total: vb.r?.total, rows: dealsOf(vb.r).length })
    as(U_BROKER)
    const vb2 = await drive(() => actions.getCommissionSettlementViewAction({ page: 1 }))
    const union = new Set([...dealsOf(vb.r), ...dealsOf(vb2.r)])
    check(`NO SILENT CAP: page 2 holds the remaining ${ALL - 25}; the two pages together are every closing, none twice`, vb2.r?.total === ALL && dealsOf(vb2.r).length === ALL - 25 && union.size === ALL, { p2: dealsOf(vb2.r).length, union: union.size })
    check("the team lead sees the team's obligations and payments (Harbor Team deals, true total)", vl.r?.success === true && vl.r.role === "team_lead" && vl.r.total === ALL && (vl.r.rows ?? []).every((r: any) => r.obligations.length > 0), { total: vl.r?.total })
    const agRows = va.r?.rows ?? []
    const agentDeals = T("transactions").filter((t) => t.agent_id === A_AG2).length
    check("an agent sees ONLY their own lines — never another agent's private payout (their own closings, true total)", va.r?.success === true && va.r.role === "agent" && va.r.total === agentDeals && agRows.every((r: any) => r.obligations.every((o: any) => o.payeeIsViewer)) && !JSON.stringify(agRows).includes(A_AG + "\""), { total: va.r?.total, agentDeals })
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


  // ══ §M — ONE PAYOUT WRITES THE PAID STATE ONCE (round 3, item 1) ═════════════════════════════════════════════════════════
  section("§M  one payout writes agent_commissions 'paid' ONCE, and the recorded method survives")
  const paidWritesOf = () => ((mem() as any).writes ?? []).filter((w: any) => w.table === "agent_commissions" && w.op === "update" && w.payload?.status === "paid" && w.matched > 0).length
  if (LANE && actions) {
    const X = EXTRA[0]
    as(U_BROKER)
    await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: X, edgeKey: `b>team:${T1}`, amountCents: 160_000, method: "wire", paidOn: TODAY, reference: "X0-TEAM" }))
    const w0 = paidWritesOf()
    const pay = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: X, edgeKey: `b>agent:${A_AG2}`, amountCents: 640_000, method: "check", paidOn: TODAY, reference: "X0-AGENT" }))
    const w1 = paidWritesOf()
    check("COUNTED SEAM: the completed payout writes the earnings record 'paid' EXACTLY ONCE (the tail), and the method it recorded is preserved",
      pay.r?.success === true && w1 - w0 === 1 && acRow(X)?.status === "paid" && acRow(X)?.payment_method === "check", { writes: w1 - w0, method: acRow(X)?.payment_method, pay: pay.r ?? pay.threw })
    const w2 = paidWritesOf()
    const k = await drive(() => kernel.markCommissionPaid({ ctx: ctxFor(U_BROKER, "broker"), commissionId: acRow(EXTRA[1])?.id, brokerageId: B1, method: "ach", paidAt: PAID_AT }))
    check("COUNTED SEAM: the payout button also writes it once (the same tail; the disbursement lock no longer re-writes a paid row)", k.r?.success === true && paidWritesOf() - w2 === 1 && acRow(EXTRA[1])?.payment_method === "ach", { writes: paidWritesOf() - w2 })
    // CONTROL: the double write the seam exists to catch — a second 'paid' update of the same row is counted as two.
    const w3 = paidWritesOf()
    await (mem() as any).from("agent_commissions").update({ status: "paid", paid_at: PAID_AT }).eq("id", acRow(EXTRA[1])?.id).select("id")
    check("CONTROL: the counting seam catches a second write of the same paid row", paidWritesOf() - w3 === 1 && paidWritesOf() - w2 === 2)
  } else check("ONE PAID WRITE [ABSENT AT BASE] the attested door exists", false)

  // ══ §N — the settlement view names who is owed (round 3, item 2) ════════════════════════════════════════════════════════
  section("§N  ruling 6 — the view names people (inside the tenant), never another agent beside an amount for an agent")
  if (LANE && actions) {
    as(U_BROKER)
    const vb = await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D1 }))
    const txt = JSON.stringify(vb.r?.rows ?? [])
    check("the brokerage sees the agent by NAME and the team by NAME (no id prefixes)", /Ann Agent/.test(txt) && /Harbor Team/.test(txt) && !/Agent [0-9a-f]{8}/.test(txt) && !/Team [0-9a-f]{8}/.test(txt), (vb.r?.rows?.[0]?.obligations ?? []).map((o: any) => o.payee))
    as(U_LEAD)
    const vl = await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D1 }))
    check("the team lead sees their team's member by name", /Ann Agent/.test(JSON.stringify(vl.r?.rows ?? [])))
    as(U_AG2)
    const va = await drive(() => actions.getCommissionSettlementViewAction())
    const vaTxt = JSON.stringify(va.r?.rows ?? [])
    check("NEGATIVE: an agent never receives a teammate's name beside an amount (their own lines say 'You'; Ann / Lena absent)", va.r?.success === true && /"You"/.test(vaTxt) && !/Ann Agent|Lena Lead/.test(vaTxt), vaTxt.slice(0, 300))
    as(U_AG2)
    const vaTeammate = await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D1 }))
    check("NEGATIVE: an agent asking for a teammate's deal by id reads no line and no name", (vaTeammate.r?.rows ?? []).length === 0 && !/Ann Agent/.test(JSON.stringify(vaTeammate.r ?? {})), vaTeammate.r)
    as(U_X)
    const vx = await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D1 }))
    check("NEGATIVE: another tenant reads no line and no name", (vx.r?.rows ?? []).length === 0 && !/Ann Agent|Harbor Team/.test(JSON.stringify(vx.r ?? {})), vx.r)
    // A payee who CONVERTED AWAY (lane 157E's door leaves the agents row here unlinked + a departure snapshot on the offer).
    const ag = T("agents").find((a) => a.id === A_AG)!
    ag.user_id = null; ag.is_active = false
    T("sponsor_conversion_offers").push({ id: id(), brokerage_id: B1, status: "converted", holds: { departure: { agent_id: A_AG, display_name: "Ann Agent", departed_at: new Date(NOW).toISOString() } } })
    as(U_BROKER)
    const vd = await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D1 }))
    check("a departed payee is still NAMED (lane 157E's agentOfRecordIdentity) and marked 'no longer with this brokerage'", /Ann Agent \(no longer with this brokerage\)/.test(JSON.stringify(vd.r?.rows ?? [])), (vd.r?.rows?.[0]?.obligations ?? []).map((o: any) => o.payee))
    ag.user_id = U_AG; ag.is_active = true
  }

  // ══ §O — the graph holds when a person is moved to another tenant (round 3, item 3) ═════════════════════════════════════
  section("§O  W157-34 — a person moved to another tenant: their commission in the FORMER tenant keeps payee and payer edges")
  if (LANE && actions) {
    as(U_BROKER)
    // An UNPAID team-routed commission in B1: Harbor Team pays every member, from the executed agreements' date.
    await drive(() => actions.setCommissionPaymentTopologyAction({ topology: "brokerage_to_team__team_to_member_agents", teamId: T1, agreementSignatureId: SIG_AG2, effectiveFrom: AGREEMENT_DATE, reason: "team pays its agents" }))
    const X = EXTRA[2], P = EXTRA[3]
    const shapeOf = async (d: string) => {
      const g = await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: d, today: TODAY }))
      return JSON.stringify({ o: (g.r?.obligations ?? []).map((o: any) => [o.key, o.payee, o.amountCents, o.route, o.routeTeamId, o.status]), e: (g.r?.edges ?? []).map((e: any) => [e.key, e.payer, e.payee, e.amountCents, e.paidCents]) })
    }
    const unpaid0 = await shapeOf(X), paid0 = await shapeOf(P)
    check("setup: the unpaid commission routes brokerage → team → agent; the paid one (P) is paid", /via_team/.test(unpaid0), unpaid0.slice(0, 200))
    // (1) lib/kernel/users.ts createOrRepairUserDomainRecords — the person is provisioned into ANOTHER tenant (B2).
    const users = await load("lib/kernel/users.ts")
    const u = T("users").find((x) => x.id === U_AG2)!
    const oldRow = T("agents").find((a) => a.id === A_AG2)!
    u.brokerage_id = B2
    const dr = await drive(() => users.createOrRepairUserDomainRecords({ userId: U_AG2, email: "ag2@example.test", firstName: "Bo", lastName: "Seller", userType: "agent", brokerageId: B2, teamId: null, tier: "brokerage", callerUserId: U_X }))
    const newRow = T("agents").find((a) => a.user_id === U_AG2)
    check("createOrRepairUserDomainRecords KEEPS the former tenant's agents row in place (unlinked, inactive) and creates a NEW row in the new tenant",
      oldRow.brokerage_id === B1 && oldRow.user_id === null && !!newRow && newRow.id !== A_AG2 && newRow.brokerage_id === B2, { dr: dr.r ?? dr.threw, old: [oldRow.brokerage_id, oldRow.user_id], next: newRow && [newRow.brokerage_id] })
    check("W157-34 HOLDS under createOrRepairUserDomainRecords: in the former tenant the same payee, the same payer edges, the same status (unpaid AND paid)", (await shapeOf(X)) === unpaid0 && (await shapeOf(P)) === paid0, { before: unpaid0.slice(0, 160), after: (await shapeOf(X)).slice(0, 160) })
    // CONTROL: had the row MOVED (the pre-fix behaviour), the former tenant's route is rewritten.
    // WAVE 159 (Dec 23, lane MN): an 'agent' line is now routed by the deal's TEAM OF RECORD (lib/commission/agreement-terms.ts
    // resolveTeamOfRecord — the commission record's stamp, the dated roster, the first calculation's team_of_record that stage 11
    // stores), so a moved row ALONE no longer rewrites a priced deal's route. The control therefore reproduces the pre-fix world —
    // the row moved AND no team of record on file (the deal's calculations and commission-record stamps set aside, then restored) —
    // so the comparison is still shown to see a rewrite.
    oldRow.brokerage_id = B2
    const movedWithRecord = await shapeOf(X)
    const setAside: Array<[string, Row[]]> = ["commission_calculations", "commission_splits"].map((t) => [t, T(t).slice()])
    for (const [t] of setAside) { const rows = T(t); const keep = rows.filter((r) => r.transaction_id !== X); rows.splice(0, rows.length, ...keep) }
    const moved = await shapeOf(X)
    for (const [t, rows] of setAside) { const cur = T(t); cur.splice(0, cur.length, ...rows) }
    oldRow.brokerage_id = B1
    check("W157-34 HOLDS for a MOVED agents row too while the deal's team of record is on file (wave 159 MN: the route reads the record, not the agents row)", movedWithRecord === unpaid0, { before: unpaid0.slice(0, 160), moved: movedWithRecord.slice(0, 160) })
    check("CONTROL: a MOVED agents row on a deal with no team of record on file rewrites the former tenant's payer edges (the hazard is real, and the comparison sees it)", moved !== unpaid0, moved.slice(0, 160))
    // restore the person into B1 for the transfer measurement below
    T("agents").splice(T("agents").indexOf(newRow!), 1); oldRow.user_id = U_AG2; oldRow.is_active = true; u.brokerage_id = B1
    // (2) lib/kernel/brokerage-transfer.ts — its member step moves the person through lib/kernel/users.ts assignUserToBrokerage.
    const tr = await drive(() => users.assignUserToBrokerage({ userId: U_AG2, brokerageId: B2, callerUserId: U_X }))
    const afterTransfer = await shapeOf(X)
    const holds = tr.r?.success === true && afterTransfer === unpaid0
    console.log(`  · FINDING (measured, routed — not a pass/fail): the brokerage-transfer member move (lib/kernel/users.ts assignUserToBrokerage, called from lib/kernel/brokerage-transfer.ts) ${holds ? "HOLDS" : "BREAKS the rule: the agents row moves to the target, and the former tenant's unpaid team-routed commission is re-routed"} (row now in ${T("agents").find((a) => a.id === A_AG2)?.brokerage_id === B2 ? "the target" : "the source"})`)
    oldRow.brokerage_id = B1; u.brokerage_id = B1
  }

  // ══ §P — a residual awaiting the finance review is not payable, alone OR on a shared line ═══════════════════════════════════════
  section("§P  a residual awaiting the finance review is owed but not payable — on its own line and on a line it shares")
  if (LANE) {
    // Found by the PR's automated review (2026-12-01): an agent's own split and their residual on the same deal are ONE payment
    // line (brokerage → that agent). The rule asked whether EVERY obligation on the line was held, so beside a payable split the
    // residual could be recorded paid before the review decided it. Pure rule, driven on the real graph builder.
    const AG = "agent-held-probe"
    const FIN = { financeAdmin: true, ledTeamIds: [] as string[] }
    const graphOf = (residualStatus: string | null, withSplit = true) => topo.buildSettlementGraph({
      transactionId: "tx-held-probe",
      lines: [
        ...(withSplit ? [{ id: "d-split", distribution_type: "agent", agent_id: AG, team_id: null, amountCents: 600_000, status: "approved", paid_at: null }] : []),
        ...(residualStatus ? [{ id: "d-res", distribution_type: "residual", agent_id: AG, team_id: null, amountCents: 50_000, status: residualStatus, paid_at: null }] : []),
      ],
      agentTeam: {}, teamLeadAgent: {},
      routeFor: () => ({ route: "direct", teamId: null, source: "not_on_a_team", findings: [] }),
    })
    const EDGE = `b>agent:${AG}`
    const pay = (g: any, payments: any[], cents: number) => topo.admitSettlementPayment({ graph: g, payments, edgeKey: EDGE, amountCents: cents, method: "ach", reference: null, actor: FIN })
    const paid = (cents: number, id = "p1") => [{ id, edge_key: EDGE, amount_cents: cents, entry_type: "payment" as const }]
    const mixed = graphOf("pending")
    const approved0 = () => graphOf("approved")
    const st = topo.foldSettlementState(mixed, [])
    const line = st.edges.find((e: any) => e.key === EDGE)
    check("the split ($6,000) and the pending residual ($500) of one agent on one deal are ONE payment line of $6,500 — $500 of it held, $6,000 payable",
      mixed.edges.filter((e: any) => e.leg !== "settlement_to_brokerage").length === 1 && line?.amountCents === 650_000 && line?.heldCents === 50_000 && line?.payableCents === 600_000 && line?.outstandingCents === 650_000, line)
    const whole = pay(mixed, [], 650_000)
    check("NEGATIVE: recording the WHOLE line ($6,500) is refused held_for_review — the residual cannot be paid before the finance review, even beside a payable split; the refusal names what is payable now",
      whole.ok === false && /^held_for_review:/.test(whole.error) && whole.error.includes("600000¢ is payable now"), whole)
    const oneOver = pay(mixed, [], 600_001)
    check("NEGATIVE: one cent into the residual ($6,000.01) is refused the same way", oneOver.ok === false && /^held_for_review:/.test(oneOver.error), oneOver)
    const split = pay(mixed, [], 600_000)
    check("POSITIVE: the payable split ($6,000) is admitted on the shared line", split.ok === true, split)
    const afterSplit = pay(mixed, paid(600_000), 50_000)
    const stAfter = topo.foldSettlementState(mixed, paid(600_000))
    const obl = (st2: any, k: string) => st2.obligations.find((o: any) => o.key === k)
    check("NEGATIVE: once the split is paid, what is left on the line is ONLY the held residual — a further payment is refused held_for_review, and the residual reads held with NOTHING paid",
      afterSplit.ok === false && /^held_for_review:/.test(afterSplit.error) && stAfter.edges.find((e: any) => e.key === EDGE)?.payableCents === 0
      && obl(stAfter, "dist:d-res")?.status === "held_for_review" && obl(stAfter, "dist:d-res")?.paidCents === 0, { afterSplit, res: obl(stAfter, "dist:d-res") })
    const stHalf = topo.foldSettlementState(mixed, paid(300_000))
    check("POSITIVE: the money recorded on a shared line discharges what is PAYABLE first — the split reads PAID ($6,000 of $6,000) once its own money is paid, not 'partially paid' until the residual is reviewed; half of it reads partially paid ($3,000) with the residual still at $0",
      obl(stAfter, "dist:d-split")?.status === "paid" && obl(stAfter, "dist:d-split")?.paidCents === 600_000
      && obl(stHalf, "dist:d-split")?.status === "partially_paid" && obl(stHalf, "dist:d-split")?.paidCents === 300_000 && obl(stHalf, "dist:d-res")?.paidCents === 0,
      { paid: obl(stAfter, "dist:d-split"), half: obl(stHalf, "dist:d-split") })
    const stClean = topo.foldSettlementState(approved0(), paid(325_000))
    check("CONTROL: with nothing held the fold is unchanged — half of a $6,500 line is shared pro rata ($3,000 + $250) and the whole line pays both",
      obl(stClean, "dist:d-split")?.paidCents === 300_000 && obl(stClean, "dist:d-res")?.paidCents === 25_000
      && topo.foldSettlementState(approved0(), paid(650_000)).obligations.every((o: any) => o.status === "paid"), stClean.obligations.map((o: any) => [o.key, o.paidCents, o.status]))
    const approved = graphOf("approved")
    const afterReview = pay(approved, paid(600_000), 50_000)
    check("POSITIVE: after the finance review approves the residual, the same $500 is admitted (the hold is the review's, not the line's)", afterReview.ok === true && topo.foldSettlementState(approved, []).edges.find((e: any) => e.key === EDGE)?.heldCents === 0, afterReview)
    const alone = pay(graphOf("pending", false), [], 50_000)
    check("the residual on a line of its OWN is still refused held_for_review (the rule as it stood)", alone.ok === false && /^held_for_review:/.test(alone.error), alone)
    const over = pay(approved, [], 650_001)
    check("CONTROL: with nothing held, more than the line is still refused as exceeds_outstanding (the two refusals stay distinct) and the whole line is admitted",
      over.ok === false && /^exceeds_outstanding:/.test(over.error) && pay(approved, [], 650_000).ok === true, over)
    // POSITIVE CONTROL — the rule as it was written ("every obligation on the line is held") admits the whole mixed line.
    const everyHeld = (g: any) => (g.edges.find((e: any) => e.key === EDGE)?.obligationKeys ?? []).every((k: string) => g.obligations.find((o: any) => o.key === k)?.held)
    check("POSITIVE CONTROL: the old question ('is EVERY obligation on this line held?') answers NO for the shared line and YES only for the residual alone — which is why it admitted the residual beside a split",
      everyHeld(mixed) === false && everyHeld(graphOf("pending", false)) === true)
    const view = stripComments(raw("lib/commission/settlement-ledger.ts"))
    check("the finance screen offers 'Record payment' only while something on the line is payable, and prefills the payable amount (never the held residual)",
      /viewerMayRecord:[^\n]*e\.payableCents > 0/.test(view) && /amount: \(e\.payableCents \/ 100\)/.test(stripComments(raw("app/dashboard/financials/components/settlement-responsibility-card.tsx"))))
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
    and the gates in TypeScript are what is driven. m1120 was applied to the live project on 2026-11-30 and read back by the integrator; nothing here executes against it.
  · Executed agreements are read from contract_signatures 'team_agreement' rows; "who pays" is read from field_values.commission_paid_by —
    an executed paper that states it elsewhere is read as SILENT (the setting then decides within the agreement's authority).
  · Rows written before m1120 carry no team_line_role: those fall back to "paid to the team's lead ⇒ the team's share", named as a finding.
  · Attested payments are attestations: nothing reconciles them against a bank feed (QuickBooks matching is the existing, separate rail).
  · Parity (§I) is proven on the tables the tail writes and the guard can see (earnings record, lines, splits, transaction stamp, lifetime
    contacts/hold activity, YTD); the lifecycle echo (lib/kernel/emit) and transitionLifecycle are stubs here.
  · W157-34 is asserted on the COMMISSION side only (graph identity across a cancelled subscription + a stripped-source scan of the
    billing / sponsorship files for commission writes); the cancellation door itself is lane 157E's.
  · SIMULATED: no live database, no provider; the payment-provider and Stripe modules are counted seams (0 calls).`)
  if (failed > 0) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
