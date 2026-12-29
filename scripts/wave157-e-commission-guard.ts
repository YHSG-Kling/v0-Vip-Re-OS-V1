#!/usr/bin/env tsx
/**
 * scripts/wave157-e-commission-guard.ts — wave 157, lane 157E × lane 157F. W157-34, DRIVEN ACROSS BOTH LANES:
 * "Earned pre-cancellation commission remains payable to rightful party" / negative "Payment custody rewritten by a subscription
 * tier change".
 *
 * The REAL calculator (lib/commission/engine.ts calculateCommission, final mode) prices the departing agent's closed deal; lane 157F's
 * REAL settlement graph (lib/commission/settlement-ledger.ts), its session doors (app/actions/commission-policy/payout-topology.ts)
 * and the kernel payout tail (lib/kernel/financial.ts recordCommissionPaidTail) settle it; lane 157E's REAL conversion
 * (lib/kernel/sponsor-conversion.ts, with the REAL createTenantCore behind it) moves the person to their own tenant in between.
 *   (a) after the person converts, the former brokerage's graph and view still carry what is owed to that person — byte-identical
 *       obligations and payer edges, the team route unchanged (POSITIVE CONTROL: moving the agent row out of the brokerage, the
 *       pre-fix behaviour, DOES rewrite the route — the hazard is real);
 *   (b) the brokerage → team → agent attested payments post the earnings record paid ONCE through recordCommissionPaidTail;
 *   (c) the open deal closes later under the former brokerage and its commission to the departed agent is computed and payable;
 *   (d) the person's NEW tenant reads and writes none of it;
 *   (e) the former brokerage still names the agent of record (the departure snapshot).
 * SIMULATED: Stripe checkout / email are counted stubs; createTenantCore's env-bound executors are counted stubs.
 * RED AT BASE: W157E_ROOT=<base tree> — the conversion door is absent there.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157E_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

const DAY = 86_400_000
const NOW = Date.now()
const ymd = (o: number) => new Date(NOW + o * DAY).toISOString().slice(0, 10)
const TODAY = ymd(0), AGREEMENT_DATE = ymd(-120), CLOSE_DATE = ymd(-10)
const P = new Date(NOW - 2 * DAY).toISOString()     // the brokerage paid for the seat through two days ago (removal effective)
const AFTER_P = () => new Date(NOW)

const id = () => randomUUID()
const B1 = id(), S1 = id()
const U_BROKER = id(), U_LEAD = id(), U_AG = id()
const A_LEAD = id(), A_AG = id()
const T1 = id(), SIG_AG = id(), D1 = id(), D_OPEN = id()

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
  "@/lib/providers/payment": "const n = () => { globalThis.__F.providerCalls++; return { success: false } }; export const createTransfer = async () => n(); export const findTransferForPayout = async () => n(); export const createCheckoutSession = async () => n(); export const retrieveCheckoutSession = async () => n(); export const createConnectedAccount = async () => n(); export const createAccountLink = async () => n()",
  "@/lib/stripe": "export const stripe = new Proxy({}, { get() { globalThis.__F.providerCalls++; throw new Error('stripe seam') } }); export const getPlatformStripe = async () => { globalThis.__F.providerCalls++; throw new Error('stripe seam') }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({ resolve(spec: string, ctx: any, next: any) {
  if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
  const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
  return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
} })
const has = (p: string) => existsSync(join(ROOT, p))
const load = async (p: string): Promise<any> => { if (!has(p)) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async (fn: () => Promise<any>): Promise<any> => { const w = console.warn, e = console.error, l = console.log; console.warn = () => {}; console.error = () => {}; console.log = () => {}; try { return await fn() } finally { console.warn = w; console.error = e; console.log = l } }
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  for (const r of ((G.__F.mem as MemClient | null)?.tables.agent_action_ledger ?? [])) r.attempts ??= 1
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const as = (userId: string | null) => { G.__F.seat = userId }

function seed(): MemClient {
  const deal = (tid: string, status: string, stage: string) => ({ id: tid, brokerage_id: B1, agent_id: A_AG, buyer_agent_id: null, seller_agent_id: null, purchase_price: 400_000, commission_percentage: 2.5, close_date: CLOSE_DATE, status, stage, property_address: `${tid.slice(0, 4)} Main St`, deleted_at: null })
  const mem = memSupabase({
    brokerages: [{ id: B1, name: "Harbor Realty", plan_tier: "brokerage", status: "active", offers_cda: false, commission_payout_timing: null, revenue_share_enabled: false, billing_metadata: {} }],
    brokerage_settings: [{ id: id(), brokerage_id: B1, settings: {}, updated_at: new Date(NOW - DAY).toISOString() }],
    subscriptions: [{ id: S1, brokerage_id: B1, status: "active", cancel_at: null, cancelled_at: null, current_period_start: new Date(Date.parse(P) - 30 * DAY).toISOString(), current_period_end: P, trial_end: null, created_at: new Date(NOW - 90 * DAY).toISOString() }],
    subscription_tiers: [
      { id: id(), tier_name: "solo_agent", display_name: "Solo Agent", max_agents: 2, monthly_price_cents: 4900, annual_price_cents: 49000, setup_fee_cents: 0, is_active: true },
      { id: id(), tier_name: "team", display_name: "Team", max_agents: 10, monthly_price_cents: 19900, annual_price_cents: 199000, setup_fee_cents: 0, is_active: true },
      { id: id(), tier_name: "brokerage", display_name: "Brokerage", max_agents: 30, monthly_price_cents: 49900, annual_price_cents: 499000, setup_fee_cents: 0, is_active: true },
    ],
    users: [
      { id: U_BROKER, brokerage_id: B1, user_type: "broker", email: "broker@example.test", first_name: "Bea", last_name: "Broker", platform_role: null, status: "active", deleted_at: null },
      { id: U_LEAD, brokerage_id: B1, user_type: "agent", email: "lead@example.test", first_name: "Lee", last_name: "Lead", platform_role: null, status: "active", deleted_at: null },
      { id: U_AG, brokerage_id: B1, user_type: "agent", email: "ag@example.test", first_name: "Ada", last_name: "Agent", platform_role: null, status: "active", deleted_at: null },
    ],
    agents: [
// TR2c: tasks.assigned_to_agent_id is NOT NULL — the brokerage's broker holds an agents row, as live
      { id: "a9000000-0000-4000-8000-00000000b0b0", user_id: U_BROKER, brokerage_id: B1, team_id: null, is_active: true },
      { id: A_LEAD, user_id: U_LEAD, brokerage_id: B1, team_id: T1, is_active: true, license_number: "L-LEAD" },
      { id: A_AG, user_id: U_AG, brokerage_id: B1, team_id: T1, is_active: true, license_number: "L-ADA", license_state: "TX" },
    ],
    teams: [{ id: T1, brokerage_id: B1, name: "Harbor Team", team_lead_id: U_LEAD, team_split_type: "percent", team_split_value: 20, team_split_percent: 20, terms_effective_date: AGREEMENT_DATE, cap_amount: null, deleted_at: null }],
    team_members: [],
    commission_structures: [{ id: id(), brokerage_id: B1, is_default: true, is_active: true, base_percentage: 2.5 }],
    transactions: [deal(D1, "closed", "CLOSED"), deal(D_OPEN, "under_contract", "UNDER_CONTRACT")],
    agent_commission_profiles: [{ id: id(), agent_id: A_AG, brokerage_id: B1, is_active: true, split_percent: 80, effective_date: AGREEMENT_DATE }],
    contract_signatures: [{ id: SIG_AG, brokerage_id: B1, team_id: T1, agent_id: A_AG, contract_type: "team_agreement", esign_status: "fully_signed", fully_signed_at: `${AGREEMENT_DATE}T12:00:00Z`, effective_date: AGREEMENT_DATE, field_values: {} }],
    commission_settlement_payments: [], commission_distributions: [], agent_commissions: [], transaction_commissions: [],
    sponsor_conversion_offers: [], notifications: [], agent_action_ledger: [], tasks: [], organization_members: [], sequence_enrollments: [], social_posts: [], contacts: [], leads: [],
  }, { stampCreatedAt: true, uuidIds: true, unique: { commission_settlement_payments: [["brokerage_id", "idempotency_key"], ["reverses_payment_id"]], agent_action_ledger: [["idempotency_key"]], sponsor_conversion_offers: [["brokerage_id", "subject_user_id", "subject_kind", "cycle_key"]] } })
  const m = mem as any
  m.auth = { getUser: async () => (G.__F.seat ? { data: { user: { id: G.__F.seat, email: null, user_metadata: {}, app_metadata: {} } }, error: null } : { data: { user: null }, error: { message: "no session" } }) }
  m.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled`, code: "42883" } })
  return mem
}
const T = (t: string) => ((G.__F.mem as MemClient).tables[t] ?? []) as Row[]

async function main() {
  G.__F.mem = seed()
  const mem = () => G.__F.mem as MemClient
  const sc = has("lib/kernel/sponsor-conversion.ts") ? await quiet(() => load("lib/kernel/sponsor-conversion.ts")) : null
  const tc = await load("lib/kernel/tenant-creation.ts")
  const ledger = has("lib/commission/settlement-ledger.ts") ? await load("lib/commission/settlement-ledger.ts") : null
  const actions = has("app/actions/commission-policy/payout-topology.ts") ? await load("app/actions/commission-policy/payout-topology.ts") : null
  const { calculateCommission } = await load("lib/commission/engine.ts")
  const { finalizeCommissionAtClose, recordCommissionDepositReceived } = await load("lib/commission/reconcile-tracking.ts")
  const counts = { checkouts: 0, tail: 0 }

  section("SETUP — the real waterfall prices the departing agent's CLOSED deal; the brokerage routes that agent's pay through the team")
  const priced = await drive(() => calculateCommission({ transactionId: D1, brokerageId: B1, calculationMode: "final", triggeredBy: null }))
  await drive(() => finalizeCommissionAtClose(mem(), { transactionId: D1, brokerageId: B1, actorUserId: U_BROKER }))
  await drive(() => recordCommissionDepositReceived(mem(), { transactionId: D1, brokerageId: B1, actorUserId: U_BROKER }))
  const ac = (d: string) => T("agent_commissions").find((x) => x.transaction_id === d)
  check("SETUP: the closed deal's commission is priced and EARNED (approved, deposit received), unpaid", priced.r?.success === true && ac(D1)?.status === "approved", priced.r ?? priced.threw)
  as(U_BROKER)
  const set = actions ? await drive(() => actions.setCommissionPaymentTopologyAction({ topology: "brokerage_to_team__team_to_member_agents", teamId: T1, teamPaidAgentIds: [A_AG], agreementSignatureId: SIG_AG, effectiveFrom: AGREEMENT_DATE, reason: "team agreement: the team pays its own agents" })) : { r: null, threw: null as string | null }
  check("SETUP: the brokerage's finance admin routes this agent's pay brokerage → team → agent (lane 157F's real door)", set.r?.success === true, set.r ?? set.threw)
  const shape = (g: any) => ({
    ob: (g?.obligations ?? []).map((o: any) => `${o.payee.type}:${o.payee.id}=${o.amountCents}:${o.route}:${o.status}`).sort(),
    ed: (g?.edges ?? []).filter((e: any) => e.leg !== "settlement_to_brokerage").map((e: any) => `${e.payer.type}:${e.payer.id ?? "-"}>${e.payee.type}:${e.payee.id}=${e.amountCents}`).sort(),
  })
  const before = ledger ? await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY })) : { r: null, threw: null as string | null }
  check("SETUP: before the person leaves, the graph owes the agent through the team (via_team)", shape(before.r).ob.some((x: string) => x.startsWith(`agent:${A_AG}=`) && x.includes(":via_team:")), shape(before.r))

  section("THE CONVERSION — the brokerage stops sponsoring the agent; the agent starts their own tenant (lane 157E, REAL)")
  const deps = {
    now: AFTER_P, notifyAdmins: async () => 1, sendEmail: async () => ({ success: true }), siteUrl: () => "https://app.example.test",
    createTenant: (s: any, i: any) => tc.createTenantCore(s, i, {
      domainRecords: async (p: any) => {
        const { data: ex } = await mem().from("agents").select("id").eq("user_id", p.userId).limit(1)
        if ((ex ?? []).length) await mem().from("agents").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId).select("id")
        else await mem().from("agents").insert({ user_id: p.userId, brokerage_id: p.brokerageId, team_id: null, is_active: true })
        return { success: true, agentId: null, coordinatorId: null, domainRecordsCreated: ["agents"] }
      },
      isaActor: async () => ({ userId: null, created: false }), starterAssistant: async () => ({ seeded: false, withPhoto: false }), emitEvent: async () => ({ inserted: true }),
      curriculum: async () => ({ authored: 0, topics: 0 }), accountRepair: async () => ({ success: true, repaired: [] }), reportOutcome: async () => ({}),
      checkout: async (_s: any, i: any) => { counts.checkouts++; return { ok: true, url: `https://checkout.stripe.test/${i.brokerageId}`, sessionId: "cs_sim", setupFeeCents: 0, setupFeeWaived: false, recurringCents: 0, discount: null } },
      operatingBaseline: async (_s: any, bid: string) => ({ ok: true, websitePath: `/site/${bid}`, snapshotVersion: null, items: [], refused: [], preserved: [] }),
      readiness: async () => ({ ready: true, blockers: [], checkedAt: new Date(NOW).toISOString() }),
      structure: { invite: async () => ({ success: true }), report: async () => ({}) },
    }),
    membershipRecheck: async () => ({ decision: "gone" }),
  }
  let newTenant: string | null = null
  if (!sc) check("THE CONVERSION [ABSENT AT BASE] lib/kernel/sponsor-conversion.ts", false, "absent")
  else {
    const iss = await drive(() => sc.issueSponsorConversionOffers(mem(), { payerBrokerageId: B1, trigger: "sponsorship_removed", scope: { kind: "agent", userId: U_AG }, actorUserId: U_BROKER }, { ...deps, now: () => new Date(Date.parse(P) - 5 * DAY) }))
    const offer = T("sponsor_conversion_offers").find((o) => o.subject_user_id === U_AG)
    const acc = await drive(() => sc.respondToSponsorConversionOffer(mem(), { offerId: offer?.id, actor: { userId: U_AG, brokerageId: B1 }, decision: "accept", termsDigest: offer?.terms_digest, billingCycle: "monthly" }, { ...deps, now: () => new Date(Date.parse(P) - 5 * DAY) }))
    const act = await drive(() => sc.activateSponsorConversion(mem(), { offerId: offer?.id, actor: { userId: U_AG, brokerageId: B1 } }, deps))
    newTenant = act.r?.brokerageId ?? null
    check("the agent with an EARNED unpaid commission and an OPEN deal converts to their own tenant (1 billing relationship; open deal → controller work)",
      iss.r?.issued === 1 && acc.r?.status === "accepted" && act.r?.ok === true && act.r.billingRelationships === 1 && !!newTenant && newTenant !== B1 && act.r.controllerWork?.dealTasks === 1, { iss: iss.r, acc: acc.r, act: act.r ?? act.threw })
  }

  section("W157-34 (a) — the former brokerage still owes the person what they earned, on the SAME route")
  const after = ledger ? await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY })) : { r: null, threw: null as string | null }
  check("W157-34 POS · (a) the settlement graph's obligations and payer edges are BYTE-IDENTICAL before and after the person converts (payee = the agent; route via_team unchanged)",
    !!newTenant && JSON.stringify(shape(after.r)) === JSON.stringify(shape(before.r)) && shape(after.r).ob.length > 0, { before: shape(before.r), after: shape(after.r) })
  as(U_BROKER)
  const view = actions ? await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D1 })) : { r: null, threw: null as string | null }
  // Lane 157F round 3: the view NAMES payees (a departed one "… (no longer with this brokerage)"); id-prefix labels are gone.
  const ob = (view.r?.rows?.[0]?.obligations ?? []).find((o: any) => /^Agent |\(no longer with this brokerage\)$/.test(o.payee))
  check("(a) the former brokerage's settlement VIEW (157F's real door) still shows the amount owed to that agent, unpaid — never a blank or 'unknown' payee",
    view.r?.success === true && !!ob && ob.amountCents > 0 && ob.status !== "paid" && !/unknown/i.test(ob.payee) && ob.payee.trim().length > 0, view.r ?? view.threw)
  if (sc && newTenant) {
    // POSITIVE CONTROL — the hazard is real: had the agent row moved out of the brokerage (the pre-fix behaviour), the route rewrites.
    // WAVE 159 (Dec 23, lane MN): an 'agent' line is now routed by the deal's TEAM OF RECORD (lib/commission/agreement-terms.ts
    // resolveTeamOfRecord — the first calculation's team_of_record the real calculator's stage 11 stores, the commission record's
    // stamp, the dated roster), so a moved row ALONE no longer re-routes a priced deal. The control reproduces the pre-fix world —
    // the row moved AND no team of record on file (the deal's calculations and stamps set aside, then restored).
    const row = T("agents").find((a) => a.id === A_AG)!
    const saved = { brokerage_id: row.brokerage_id }
    row.brokerage_id = newTenant
    const movedWithRecord = await drive(() => ledger!.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    const setAside: Array<[string, Row[]]> = ["commission_calculations", "commission_splits"].map((t) => [t, T(t).slice()])
    for (const [t] of setAside) { const rows = T(t); const keep = rows.filter((r) => r.transaction_id !== D1); rows.splice(0, rows.length, ...keep) }
    const moved = await drive(() => ledger!.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D1, today: TODAY }))
    for (const [t, rows] of setAside) { const cur = T(t); cur.splice(0, cur.length, ...rows) }
    row.brokerage_id = saved.brokerage_id
    check("W157-34 POS · (a) even with the agent row MOVED to the new tenant, the deal's team of record on file keeps the agent's pay on the SAME route (wave 159 MN: the route reads the record, not the agents row)",
      JSON.stringify(shape(movedWithRecord.r)) === JSON.stringify(shape(before.r)), { moved: shape(movedWithRecord.r), before: shape(before.r) })
    check("W157-34 NEG · (a) POSITIVE CONTROL: with the agent row MOVED to the new tenant (round-2 behaviour) and no team of record on file, the same graph re-routes the agent's pay — payment custody would be rewritten by a plan change",
      JSON.stringify(shape(moved.r)) !== JSON.stringify(shape(before.r)), { moved: shape(moved.r), before: shape(before.r) })
  }

  section("W157-34 (b) — the brokerage pays it: brokerage → team → agent, posted ONCE through recordCommissionPaidTail")
  if (actions) {
    as(U_BROKER)
    const bt = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: `b>team:${T1}`, amountCents: shape(after.r).ed.find((e: string) => e.startsWith("brokerage:->team:"))?.split("=")[1] ? Number(shape(after.r).ed.find((e: string) => e.startsWith("brokerage:->team:"))!.split("=")[1]) : 0, method: "ach", paidOn: TODAY, reference: "BRK-1" }))
    as(U_LEAD)
    const agentAmt = Number(shape(after.r).ed.find((e: string) => e.startsWith(`team:${T1}>agent:${A_AG}`))?.split("=")[1] ?? 0)
    const ta = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: `team:${T1}>agent:${A_AG}`, amountCents: agentAmt, method: "payroll", paidOn: TODAY, reference: "PAY-1" }))
    const paidWrites = () => (mem().writes ?? []).filter((w) => w.table === "agent_commissions" && w.payload?.status === "paid").length
    const w1 = paidWrites()
    const again = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D1, edgeKey: `team:${T1}>agent:${A_AG}`, amountCents: agentAmt, method: "payroll", paidOn: TODAY, reference: "PAY-1" }))
    check("(b) the brokerage records paying the team and the team lead records paying the DEPARTED agent; the agent's earnings record posts paid by ONE payment (the replay writes nothing more)",
      bt.r?.success === true && ta.r?.success === true && ac(D1)?.status === "paid" && w1 >= 1 && again.r?.replayed === true && paidWrites() === w1 &&
      T("commission_settlement_payments").filter((p) => p.leg === "team_to_member" && p.entry_type === "payment").length === 1, { bt: bt.r ?? bt.threw, ta: ta.r ?? ta.threw, ac: ac(D1)?.status, w1, again: again.r })
    check("(b) the payment row names the departed agent's agent id as payee — the same party the waterfall owed", T("commission_settlement_payments").some((p) => p.leg === "team_to_member" && p.payee_id === A_AG && p.entry_type === "payment"))
  } else check("(b) [ABSENT AT BASE] lane 157F's attested payment door", false)

  section("W157-34 (c) — the open deal closes LATER under the former brokerage; the departed agent's commission is computed and payable")
  const tx = T("transactions").find((t) => t.id === D_OPEN)!
  tx.status = "closed"; tx.stage = "CLOSED"
  const priced2 = await drive(() => calculateCommission({ transactionId: D_OPEN, brokerageId: B1, calculationMode: "final", triggeredBy: null }))
  await drive(() => finalizeCommissionAtClose(mem(), { transactionId: D_OPEN, brokerageId: B1, actorUserId: U_BROKER }))
  await drive(() => recordCommissionDepositReceived(mem(), { transactionId: D_OPEN, brokerageId: B1, actorUserId: U_BROKER }))
  const g2 = ledger ? await drive(() => ledger.loadSettlementGraph(mem(), { brokerageId: B1, transactionId: D_OPEN, today: TODAY })) : { r: null, threw: null as string | null }
  check("(c) the real calculator prices the later closing with the departed agent's line (in the former brokerage), the earnings record is approved and the graph owes the agent",
    priced2.r?.success === true && T("commission_distributions").some((x) => x.transaction_id === D_OPEN && x.agent_id === A_AG && x.brokerage_id === B1) && ac(D_OPEN)?.status === "approved" &&
    (g2.r?.obligations ?? []).some((o: any) => o.payee.type === "agent" && o.payee.id === A_AG && o.amountCents > 0), { priced2: priced2.r ?? priced2.threw, ac: ac(D_OPEN)?.status, ob: shape(g2.r).ob })

  section("W157-34 (d) — the person's NEW tenant reads and writes none of it")
  if (newTenant && actions && ledger) {
    check("(d) no commission, settlement, earnings or deal row was copied into the new tenant", ["commission_distributions", "commission_settlement_payments", "agent_commissions", "transactions"].every((t) => !T(t).some((r) => r.brokerage_id === newTenant)))
    as(U_AG)
    const v = await drive(() => actions.getCommissionSettlementViewAction({}))
    const v1 = await drive(() => actions.getCommissionSettlementViewAction({ transactionId: D1 }))
    const w = await drive(() => actions.recordCommissionSettlementPaymentAction({ transactionId: D_OPEN, edgeKey: `b>team:${T1}`, amountCents: 100, method: "check", paidOn: TODAY, reference: "X" }))
    check("(d) the departed agent's session (now in their new tenant) sees no settlement row of the former brokerage and cannot record a payment on its deal",
      v.r?.success === true && (v.r.rows ?? []).length === 0 && (v1.r?.success !== true || (v1.r.rows ?? []).length === 0) && w.r?.success === false, { v: v.r, v1: v1.r, w: w.r })
  } else check("(d) [ABSENT AT BASE]", false)

  section("W157-34 (e) — the former brokerage still names the agent of record")
  const aor = sc ? await drive(() => sc.agentOfRecordIdentity(mem(), B1, A_AG)) : { r: null, threw: null as string | null }
  check("(e) the former brokerage's deal names the departed agent from the departure snapshot (\"Ada Agent\"), not 'unassigned'", aor.r?.departed === true && aor.r.name === "Ada Agent", aor.r)
  check("no provider call was made anywhere (attested payments only; Stripe checkout is the counted conversion stub)", G.__F.providerCalls === 0 && counts.checkouts === (newTenant ? 1 : 0))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE157_E_COMMISSION_PASS" : "WAVE157_E_COMMISSION_FAIL")
  if (failed) console.log(`FAILED: ${fails.join(" | ")}`)
  console.log("BLIND SPOTS: the settlement view labels every agent payee by an id prefix ('Agent 1a2b3c4d') — lane 157F's view names nobody; the NAME is (e)'s agentOfRecordIdentity, not the view. createTenantCore's executors, Stripe and email are counted stubs. Row security is not modelled.")
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
