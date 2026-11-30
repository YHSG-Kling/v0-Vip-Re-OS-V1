#!/usr/bin/env tsx
/**
 * scripts/wave157-n-guard.ts — wave 157, lane 157N. THE CLOSING-GIFT TENANT POLICY AND THE FINAL-WALKTHROUGH HANDOFF (D30).
 *
 * DRIVEN on scripts/in-memory-supabase.ts (SIMULATED — no database, no provider, no charge), against the REAL product modules:
 *   lib/workflow/adapters/send-gift.ts sendGiftAdapter       the workflow step (the paid-egress gap the directive names)
 *   lib/gifting/closing-gift-handoff.ts                       onFinalWalkthroughScheduled / requestPolicyGiftOrder /
 *                                                             recordGiftProviderEvent / holdClosingGiftForCancelledDeal
 *   app/actions/closing-gift-policy.ts                        saveClosingGiftPolicyAction (session seam stubbed)
 *   lib/onboarding/setup-readiness.ts loadSetupReadiness      the onboarding item
 * COUNTED STUBS: the gift provider transport (lib/gifting/gift-provider.ts — placeOrder / findOrder / cancelOrder counted, modes
 * scripted) and the legacy order door the base step called (app/actions/ai-client-gifting.ts — createGiftOrder counted).
 *
 * §A W157-41 + the PAID-EGRESS GAP — at base the step creates a gift order before gift_auto_pay is read and with no tenant
 *    budget (RED AT BASE: createGiftOrder counted ≥ 1 with no policy and autoPay false). After: zero orders without a complete
 *    budgeted policy; missing cap / vendor → zero charged + a visible setup task; complete + standing approval → exactly ONE
 *    provider call at the provider's actual price, one expense line, a receipt with provider_ref and policy_ref; review mode →
 *    a review item with the exact amount, the wrong approver refused, the named approver → one charge; unknown outcome →
 *    reconciled, never a second placeOrder; vendor of another tenant / opted-out recipient / cap exceeded → zero.
 * §B W157-42 / W157-43 — manual policy: the walkthrough schedule opens ONE task (named, assigned to the TC, due before closing,
 *    on the deal's transaction_tasks — the deal page's list); a reschedule updates the SAME task; an unset policy writes nothing;
 *    a cancelled deal cancels the queued gift (provider cancel + refund line) and the task with evidence, and orders nothing after.
 * §C duplicate provider webhook → applied once.
 * §D setup + tenancy — the principal saves (a version row); an agent / compliance officer / office-pinned admin / another office
 *    is refused; a delegated office edits only its own; another tenant's vendor is refused; the onboarding item flips pending → done;
 *    a step / model can only narrow the amount.
 * §E W157-54 — attorney-closing and title-closing deals alike: the recipient is the client, never the settlement agent.
 * §F wiring (stripped source, positive controls): the schedule door and the lost door call the handoff; the handoff is called
 *    from ONE schedule door (no fabricated milestone); the closing readiness that escalates an unscheduled walkthrough survives.
 *
 * RED AT BASE: W157N_ROOT=<base tree> runs the same checks against the pre-wave commit.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157N_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2)
const U_BROKER = u("a", 1), U_AGENT = u("a", 2), U_TC = u("a", 3), U_CO = u("a", 4), U_OFF1 = u("a", 5), U_OFF2 = u("a", 6), U_X = u("a", 7), U_APPROVER = u("a", 8)
const AG_A = u("e", 1), AG_TC = u("e", 2), AG_X = u("e", 3)
const C1 = u("c", 1), C2 = u("c", 2), C_X = u("c", 3)
const TX1 = u("d", 1), TX2 = u("d", 2), TX_X = u("d", 3)
const V1 = u("f", 1), V_X = u("f", 2), V_OFF = u("f", 3)
const L1 = u("1", 1), L2 = u("1", 2)

// ── seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__N = { mem: null as MemClient | null, seat: null as any, provider: null as any, legacy: null as any }
const freshProvider = (connected: boolean) => ({ connected, modes: [] as string[], placed: [] as Row[], place: 0, find: 0, cancel: 0, findMode: "found" as "found" | "none" | "unknown", lastReq: null as any })
G.__N.giftProviderFor = async (v: any) => {
  const P = G.__N.provider
  if (!P?.connected) return null
  return {
    name: "stub",
    placeOrder: async (req: any) => {
      P.place++; P.lastReq = req
      const mode = P.modes.shift() ?? "ok"
      if (mode === "timeout") { P.placed.push({ key: req.idempotencyKey, ref: `ord_${P.placed.length + 1}`, cost: Math.min(req.maxAmountUsd, 61.5) }); throw new Error("The operation was aborted due to timeout") }
      if (mode === "refuse") return { status: "refused", orderRef: null, actualCostUsd: null, estimatedDelivery: null, error: "out of stock" }
      const o = { key: req.idempotencyKey, ref: `ord_${P.placed.length + 1}`, cost: Math.min(req.maxAmountUsd, 61.5) }
      P.placed.push(o)
      return { status: "ordered", orderRef: o.ref, actualCostUsd: o.cost, estimatedDelivery: req.deliverBy }
    },
    findOrder: async (a: any) => {
      P.find++
      if (P.findMode === "unknown") return { unknown: true, error: "provider lookup 503" }
      const hit = P.placed.find((o: Row) => o.key === a.idempotencyKey)
      return hit && P.findMode === "found" ? { found: true, orderRef: hit.ref, actualCostUsd: hit.cost, status: "ordered" } : { found: false }
    },
    cancelOrder: async (a: any) => { P.cancel++; return { cancelled: true, refundedUsd: P.placed.find((o: Row) => o.ref === a.orderRef)?.cost ?? 0 } },
  }
}
const freshLegacy = () => ({ createGiftOrder: 0, recommend: 0 })
G.__N.legacyRecommend = async () => { G.__N.legacy.recommend++; return { success: true, recommendations: [{ name: "Wine basket", description: "A basket", estimatedCost: 140, vendor: "AI Vendor Co" }] } }
G.__N.legacyCreateGiftOrder = async () => { G.__N.legacy.createGiftOrder++; return { success: true, orderId: "legacy-order-1" } }
G.__N.acting = (write: boolean) => {
  const s = G.__N.seat
  if (!s) return { ok: false, error: "Not authenticated" }
  return { ok: true, userId: s.userId, agentId: null, brokerageId: s.brokerageId, userType: s.userType, isImpersonating: false, impersonatorUserId: null, actorUserId: s.userId, readOnly: false, db: G.__N.mem }
}

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__N.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__N.mem }",
  "@/lib/gifting/gift-provider": "export const giftProviderFor = (v) => globalThis.__N.giftProviderFor(v)",
  "@/app/actions/ai-client-gifting": "export const aiRecommendGift = (a) => globalThis.__N.legacyRecommend(a); export const createGiftOrder = (a) => globalThis.__N.legacyCreateGiftOrder(a); export const aiGenerateThankYouNote = async () => ({ note: 'Thank you' })",
  "@/lib/platform/acting-context": "export const resolveActingContext = async () => globalThis.__N.acting(false); export const resolveWriteContext = async () => globalThis.__N.acting(true)",
  "@/lib/kernel/manager-signals": "export async function publishManagerSignal(){ return { ok: true } }",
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
    // A relative import of the provider transport from inside lib/gifting is the same seam.
    if (/\/gift-provider(\.ts)?$/.test(spec) && String(ctx?.parentURL ?? "").includes("/lib/gifting/")) return { url: dataUrl(BY_SPEC["@/lib/gifting/gift-provider"]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT} (absent at base)`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <X,>(fn: () => Promise<X>): Promise<X> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────
const ymd = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10)
function world(extra: Record<string, Row[]> = {}): MemClient {
  const db = memSupabase({
    brokerages: [{ id: B1, plan_tier: "multi_location" }, { id: B2, plan_tier: "brokerage" }],
    users: [
      { id: U_BROKER, brokerage_id: B1, user_type: "broker", location_id: null },
      { id: U_AGENT, brokerage_id: B1, user_type: "agent", location_id: null },
      { id: U_TC, brokerage_id: B1, user_type: "tc", location_id: null },
      { id: U_CO, brokerage_id: B1, user_type: "compliance_officer", location_id: null },
      { id: U_OFF1, brokerage_id: B1, user_type: "broker_admin", location_id: L1 },
      { id: U_OFF2, brokerage_id: B1, user_type: "broker_admin", location_id: L2 },
      { id: U_APPROVER, brokerage_id: B1, user_type: "agent", location_id: null },
      { id: U_X, brokerage_id: B2, user_type: "broker", location_id: null },
    ],
    agents: [
      { id: AG_A, user_id: U_AGENT, brokerage_id: B1, location_id: L1, team_id: null },
      { id: AG_TC, user_id: U_TC, brokerage_id: B1, location_id: null, team_id: null },
      { id: AG_X, user_id: U_X, brokerage_id: B2, location_id: null, team_id: null },
    ],
    locations: [{ id: L1, brokerage_id: B1, name: "North" }, { id: L2, brokerage_id: B1, name: "South" }],
    teams: [], user_role_assignments: [],
    contacts: [
      { id: C1, brokerage_id: B1, first_name: "Dana", last_name: "Rivera", mailing_address: "12 Elm St", mailing_city: "Austin", mailing_state: "TX", mailing_zip: "78701", mailing_address_verified: true, direct_mail_opt_out: false, opt_out_channels: [], tags: ["dog lover"], deleted_at: null },
      { id: C2, brokerage_id: B1, first_name: "Sam", last_name: "Okafor", mailing_address: "9 Oak Ave", mailing_city: "Raleigh", mailing_state: "NC", mailing_zip: "27601", mailing_address_verified: true, direct_mail_opt_out: false, opt_out_channels: [], tags: [], deleted_at: null },
      { id: C_X, brokerage_id: B2, first_name: "Xena", last_name: "Other", mailing_address: "1 Far Rd", mailing_address_verified: true, deleted_at: null },
    ],
    transactions: [
      { id: TX1, brokerage_id: B1, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, lost_at: null, close_date: ymd(10), contact_id: C1, buyer_contact_id: C1, deal_type: "buyer", agent_id: AG_A, coordinator_id: AG_TC, property_address: "500 Lake Dr", created_at: new Date().toISOString() },
      { id: TX2, brokerage_id: B1, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, lost_at: null, close_date: ymd(12), contact_id: C2, seller_contact_id: C2, deal_type: "seller", agent_id: AG_A, coordinator_id: AG_TC, property_address: "77 Pine Ct", created_at: new Date().toISOString() },
      { id: TX_X, brokerage_id: B2, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, close_date: ymd(9), contact_id: C_X, deal_type: "buyer", agent_id: AG_X, created_at: new Date().toISOString() },
    ],
    transaction_title_escrow: [
      { id: u("7", 1), brokerage_id: B1, transaction_id: TX1, settlement_agent_kind: "attorney", settlement_agent_name: "Law Office of A. Counsel" },
      { id: u("7", 2), brokerage_id: B1, transaction_id: TX2, settlement_agent_kind: "title_company", settlement_agent_name: "First Title Co" },
    ],
    gift_vendors: [
      { id: V1, brokerage_id: B1, agent_id: AG_A, name: "Hill Country Baskets", category: "baskets", is_active: true },
      { id: V_OFF, brokerage_id: B1, agent_id: AG_A, name: "North Florist", category: "flowers", is_active: true },
      { id: V_X, brokerage_id: B2, agent_id: AG_X, name: "Other Tenant Gifts", category: "baskets", is_active: true },
    ],
    brokerage_settings: [], tenant_policy_versions: [], client_gifts: [], transaction_tasks: [], tasks: [], business_expenses: [],
    agent_action_ledger: [], vendor_usage_tracking: [], notifications: [], activities: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  return db
}
function fresh(o: { policy?: Record<string, unknown> | null; connected?: boolean; extra?: Record<string, Row[]> } = {}) {
  G.__N.mem = world(o.extra ?? {})
  if (o.policy) (G.__N.mem as MemClient).tables.brokerage_settings.push({ id: u("9", 1), brokerage_id: B1, settings: { closing_gift_policy: o.policy }, updated_at: new Date().toISOString() })
  G.__N.provider = freshProvider(o.connected !== false)
  G.__N.legacy = freshLegacy()
  G.__N.seat = null
}
const T = (t: string): Row[] => (G.__N.mem as MemClient).tables[t] ?? []
const giftTasks = (tx: string) => T("transaction_tasks").filter((r) => r.transaction_id === tx && r.category === "closing_gift")
const BUDGETED = { mode: "budgeted_provider", provider_vendor_id: V1, payment_source: "brokerage card on file with the vendor", per_gift_usd: 75, period: "month", period_cap_usd: 500, approval_mode: "standing_within_budget", approver_user_id: null, payor: "brokerage", lead_time_days: 3, eligible_occasions: ["closing"] }
const MANUAL = { mode: "manual" }

function stepCtx(over: Record<string, unknown> = {}) {
  return {
    enrollmentId: u("8", 1), step: { id: u("8", 2), channel: "send_gift", gift_occasion: "closing", gift_auto_pay: false, ...over } as any,
    contact: { id: C1, first_name: "Dana", last_name: "Rivera" } as any, brokerageId: B1, agentUserId: U_AGENT, agentId: AG_A,
    resolvedVars: {}, previousOutputs: {}, supabase: G.__N.mem,
  }
}

// ═══ §A ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA() {
  section("§A · W157-41 + the paid-egress gap — no provider order before the policy, the budget and the approval all pass")
  const step = await quiet(() => load("lib/workflow/adapters/send-gift.ts"))
  // A1 — the GAP: no policy at all, autoPay false.
  fresh({ connected: true })
  const a1 = await quiet(() => step.sendGiftAdapter.execute(stepCtx()))
  check("A1 W157-41 NEG (the gap) · no policy + gift_auto_pay false → ZERO gift orders created (legacy createGiftOrder counted) and ZERO provider calls",
    G.__N.legacy.createGiftOrder === 0 && G.__N.provider.place === 0 && T("client_gifts").length === 0, { legacy: G.__N.legacy, place: G.__N.provider.place, gifts: T("client_gifts").length, status: a1?.status })
  check("A1 POSITIVE · the step still leaves the agent a gift task (Gift Studio picks; nothing ordered)", T("tasks").length === 1 && /nothing was ordered|nothing ordered/i.test(String(T("tasks")[0]?.description ?? "")), T("tasks")[0])

  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  // A2 — budgeted but INCOMPLETE (no cap, no vendor).
  fresh({ policy: { ...BUDGETED, period_cap_usd: null, provider_vendor_id: null }, connected: true })
  const a2 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "test" }))
  check("A2 W157-41 NEG · no vendor / no cap → refused, ZERO provider calls, ZERO charges", a2.outcome === "refused" && a2.code === "policy_incomplete" && G.__N.provider.place === 0 && T("business_expenses").length === 0, a2)
  check("A2 · …and a VISIBLE setup task on the deal naming what is missing", giftTasks(TX1).length === 1 && /finish the gift policy setup/i.test(giftTasks(TX1)[0].title) && /cap/i.test(giftTasks(TX1)[0].description), giftTasks(TX1))

  // A3 — complete + standing approval → exactly one charge at the provider's actual price.
  fresh({ policy: BUDGETED, connected: true })
  const a3 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "test" }))
  const g3 = T("client_gifts")[0]
  check("A3 W157-41 POS · complete budgeted policy + standing approval → EXACTLY ONE provider call", a3.outcome === "ordered" && G.__N.provider.place === 1, { a3, place: G.__N.provider.place })
  check("A3 · the gift row carries provider evidence: status ordered, actual cost = the provider's price, order ref, deal, recipient",
    g3?.status === "ordered" && Number(g3?.actual_cost) === 61.5 && g3?.tracking_number === "ord_1" && g3?.transaction_id === TX1 && g3?.contact_id === C1, g3)
  check("A3 · amount ≤ per-gift ($75) and the request went to the client's verified mailing address", G.__N.provider.lastReq?.maxAmountUsd <= 75 && /12 Elm St/.test(G.__N.provider.lastReq?.recipient?.address ?? ""), G.__N.provider.lastReq)
  const exp3 = T("business_expenses")
  check("A3 · ONE expense line at the actual cost, category client_gifts, brokerage-paid (no agent attribution)", exp3.length === 1 && Number(exp3[0].amount) === 61.5 && exp3[0].category === "client_gifts" && exp3[0].agent_id === null, exp3)
  const rec3 = T("agent_action_ledger").find((r) => r.action === "reputation.closing_gift.provider_order")
  check("A3 · the paid-egress receipt: executed, provider_ref, the policy_ref, an idempotency key per deal", rec3?.status === "executed" && rec3?.provider_ref === "ord_1" && /closing_gift_policy@/.test(String(rec3?.detail?.policy_ref ?? "")) && String(rec3?.idempotency_key ?? "").startsWith(`closing-gift:${B1}:${TX1}:`), rec3)
  const a3b = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "again" }))
  check("A3 NEG · asking again for the same deal → refused already_gifted, still ONE provider call, ONE expense", a3b.outcome === "refused" && a3b.code === "already_gifted" && G.__N.provider.place === 1 && T("business_expenses").length === 1, a3b)

  // A4 — review mode → review item; wrong approver refused; named approver → one charge.
  fresh({ policy: { ...BUDGETED, approval_mode: "review_each", approver_user_id: U_APPROVER }, connected: true })
  const a4 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "test" }))
  const g4 = T("client_gifts")[0]
  check("A4 · review mode → a review item with the proposed item and the EXACT amount; zero provider calls", a4.outcome === "needs_review" && g4?.status === "awaiting_approval" && Number(g4?.estimated_cost) === a4.amountUsd && G.__N.provider.place === 0 && /\$\d+\.\d\d/.test(giftTasks(TX1)[0]?.title ?? ""), { a4, g4, t: giftTasks(TX1)[0]?.title })
  const a4w = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "x", approval: { approverUserId: U_AGENT, amountUsd: a4.amountUsd } }))
  check("A4 NEG · an approval from someone who is not the named approver → refused, zero calls", a4w.outcome === "refused" && a4w.code === "approver_not_authorized" && G.__N.provider.place === 0, a4w)
  const a4a = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "x", approval: { approverUserId: U_APPROVER, amountUsd: a4.amountUsd } }))
  check("A4 POS · the named approver's approval of that exact amount → ONE provider call, ordered", a4a.outcome === "ordered" && G.__N.provider.place === 1 && T("client_gifts").length === 1, a4a)

  // A5 — the step can only NARROW: autoPay false forces review; a lower cents cap lowers the amount; a higher one cannot raise it.
  fresh({ policy: BUDGETED, connected: true })
  const a5 = await quiet(() => step.sendGiftAdapter.execute(stepCtx({ gift_auto_pay: false })))
  check("A5 · step gift_auto_pay=false under a standing approval → review item (authority_blocked), zero provider calls", a5.status === "authority_blocked" && G.__N.provider.place === 0 && G.__N.legacy.createGiftOrder === 0, a5)
  fresh({ policy: BUDGETED, connected: true })
  const a5b = await quiet(() => step.sendGiftAdapter.execute(stepCtx({ gift_auto_pay: true, gift_amount_cents: 999_999 })))
  check("A5 NEG · a step / model asking for $9,999.99 cannot raise the amount above the policy's $75", a5b.status === "sent" && G.__N.provider.lastReq?.maxAmountUsd <= 75 && G.__N.provider.place === 1, { a5b, req: G.__N.provider.lastReq?.maxAmountUsd })
  fresh({ policy: BUDGETED, connected: true })
  await quiet(() => step.sendGiftAdapter.execute(stepCtx({ gift_auto_pay: true, gift_amount_cents: 2500 })))
  check("A5 POS · a lower step cap ($25) narrows the order", G.__N.provider.lastReq?.maxAmountUsd === 25, G.__N.provider.lastReq?.maxAmountUsd)

  // A6 — unknown provider outcome → reconcile, never a second placeOrder.
  fresh({ policy: BUDGETED, connected: true }); G.__N.provider.modes = ["timeout"]
  const a6 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("A6 · the provider timed out → outcome_unknown, recorded on the gift", a6.outcome === "outcome_unknown" && T("client_gifts")[0]?.status === "outcome_unknown" && G.__N.provider.place === 1, a6)
  const a6b = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "retry" }))
  check("A6 · the retry RECONCILES first (findOrder) and records the order it finds — placeOrder still called ONCE, ONE expense", a6b.outcome === "ordered" && G.__N.provider.find === 1 && G.__N.provider.place === 1 && T("business_expenses").length === 1 && T("client_gifts")[0]?.tracking_number === "ord_1", { a6b, P: { place: G.__N.provider.place, find: G.__N.provider.find } })
  fresh({ policy: BUDGETED, connected: true }); G.__N.provider.modes = ["timeout"]; G.__N.provider.findMode = "none"
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  const a6c = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "retry" }))
  check("A6 NEG · reconciled 'no order' → HELD for a human, never re-sent automatically (placeOrder still 1)", a6c.outcome === "held" && a6c.code === "reconciled_no_order" && G.__N.provider.place === 1, a6c)

  // A7 — vendor right, recipient, cap.
  fresh({ policy: { ...BUDGETED, provider_vendor_id: V_X }, connected: true })
  const a7 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("A7 NEG · another tenant's vendor → refused vendor_not_authorized, zero calls", a7.outcome === "refused" && a7.code === "vendor_not_authorized" && G.__N.provider.place === 0, a7)
  fresh({ policy: BUDGETED, connected: true }); T("contacts").find((c) => c.id === C1)!.direct_mail_opt_out = true
  const a7b = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("A7 NEG · the client opted out of mailed items → refused, zero calls (a CRM field alone never sends)", a7b.outcome === "refused" && a7b.code === "recipient_opted_out" && G.__N.provider.place === 0, a7b)
  fresh({ policy: BUDGETED, connected: true }); T("contacts").find((c) => c.id === C1)!.mailing_address_verified = false
  const a7c = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("A7 NEG · an unverified address → held address_unverified, zero calls", a7c.outcome === "held" && a7c.code === "address_unverified" && G.__N.provider.place === 0, a7c)
  fresh({ policy: { ...BUDGETED, period_cap_usd: 100 }, connected: true, extra: { client_gifts: [{ id: u("6", 1), brokerage_id: B1, source: "closing_gift_policy", status: "delivered", actual_cost: 60, transaction_id: TX2, contact_id: C2, created_at: new Date().toISOString() }] } })
  const a7d = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("A7 NEG · $60 already spent of a $100 monthly cap → refused period_cap_exceeded, zero calls", a7d.outcome === "refused" && a7d.code === "period_cap_exceeded" && G.__N.provider.place === 0, a7d)
  fresh({ policy: BUDGETED, connected: false })
  const a7e = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("A7 · the vendor has no connected ordering integration (today's honest state) → held, nothing charged, a task to order directly", a7e.outcome === "held" && a7e.code === "provider_not_connected" && T("business_expenses").length === 0 && giftTasks(TX1).length === 1, a7e)
  fresh({ policy: BUDGETED, connected: true })
  const a7f = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B2, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("A7 NEG · another tenant naming this deal → nothing (the deal is not in that tenant), zero calls", a7f.outcome !== "ordered" && G.__N.provider.place === 0, a7f)
}

// ═══ §B ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionB() {
  section("§B · W157-42 / W157-43 — the manual reminder at the walkthrough; reschedule; a cancelled deal")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  fresh({ policy: MANUAL, connected: true })
  const b1 = await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  const t1 = giftTasks(TX1)
  check("B1 W157-42 POS · manual policy + walkthrough scheduled → EXACTLY ONE task on the deal", b1.outcome === "manual_task" && t1.length === 1, { b1, t1 })
  check("B1 · named 'Arrange closing gift for Dana Rivera — manual', assigned to the deal's TC, due the day before closing", t1[0]?.title === "Arrange closing gift for Dana Rivera — manual" && t1[0]?.assigned_user_id === U_TC && t1[0]?.due_date === ymd(9), t1[0])
  check("B1 · Gift Studio ideas ride the task; ZERO provider calls, ZERO gift orders, ZERO expenses", /Gift Studio ideas/.test(t1[0]?.description ?? "") && G.__N.provider.place === 0 && T("client_gifts").length === 0 && T("business_expenses").length === 0, t1[0]?.description)
  const b2 = await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(9), actorUserId: U_AGENT }))
  const t2 = giftTasks(TX1)
  check("B2 W157-42 NEG · a RESCHEDULED / repeated walkthrough updates the SAME task — still one", t2.length === 1 && t2[0].id === t1[0].id && b2.outcome === "manual_task" && b2.updated === true && new RegExp(ymd(9)).test(t2[0].description), { n: t2.length, b2 })
  fresh({ connected: true })
  const b3 = await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  check("B3 · UNSET policy → nothing: no task, no gift, no provider call (the setup stays pending)", b3.outcome === "policy_not_configured" && T("transaction_tasks").length === 0 && T("client_gifts").length === 0 && G.__N.provider.place === 0, b3)

  // B4 — a cancelled deal: queued (review) gift + ordered gift + task.
  fresh({ policy: { ...BUDGETED, approval_mode: "review_each" }, connected: true })
  await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  check("B4 · budgeted + review → the walkthrough opens a review item (awaiting approval), zero calls", T("client_gifts")[0]?.status === "awaiting_approval" && G.__N.provider.place === 0)
  T("transactions").find((t) => t.id === TX1)!.status = "lost"
  const b4 = await quiet(() => h.holdClosingGiftForCancelledDeal(G.__N.mem, { brokerageId: B1, transactionId: TX1, reason: "buyer financing fell through", actorUserId: U_AGENT }))
  check("B4 W157-43 NEG · the deal is cancelled → the queued gift is cancelled (never ordered), the task cancelled WITH evidence", b4.cancelled === 1 && T("client_gifts")[0]?.status === "cancelled" && giftTasks(TX1)[0]?.status === "cancelled" && /buyer financing fell through/.test(giftTasks(TX1)[0]?.description ?? "") && G.__N.provider.place === 0, { b4, t: giftTasks(TX1)[0] })
  const b4b = await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  const b4c = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "late", approval: { approverUserId: U_BROKER, amountUsd: 75 } }))
  check("B4 W157-43 NEG · after cancellation nothing orders — not the walkthrough trigger, not an approval", b4b.outcome === "deal_cancelled" && b4c.outcome === "refused" && G.__N.provider.place === 0, { b4b, b4c })
  fresh({ policy: BUDGETED, connected: true })
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  const b5 = await quiet(() => h.holdClosingGiftForCancelledDeal(G.__N.mem, { brokerageId: B1, transactionId: TX1, reason: "deal terminated", actorUserId: U_AGENT }))
  const refund = T("business_expenses").filter((e) => Number(e.amount) < 0)
  check("B5 W157-43 · an ORDERED gift on a cancelled deal is cancelled with the provider (once) and the refund booked as a negative line", b5.cancelled === 1 && G.__N.provider.cancel === 1 && T("client_gifts")[0]?.status === "cancelled" && refund.length === 1 && Number(refund[0].amount) === -61.5, { b5, refund })
}

// ═══ §C ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC() {
  section("§C · a duplicate provider webhook is applied once")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  fresh({ policy: BUDGETED, connected: true })
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  const e1 = await quiet(() => h.recordGiftProviderEvent(G.__N.mem, { brokerageId: B1, orderRef: "ord_1", eventId: "evt_1", status: "delivered", at: new Date().toISOString() }))
  const deliveredAt = T("client_gifts")[0]?.delivered_at
  const writesBefore = (G.__N.mem as MemClient).writes.filter((w) => w.table === "client_gifts").length
  const e2 = await quiet(() => h.recordGiftProviderEvent(G.__N.mem, { brokerageId: B1, orderRef: "ord_1", eventId: "evt_1", status: "delivered", at: new Date(Date.now() + 60_000).toISOString() }))
  const writesAfter = (G.__N.mem as MemClient).writes.filter((w) => w.table === "client_gifts").length
  check("C1 POS · the delivery receipt lands: gift delivered, delivered_at set, the deal task COMPLETED", e1.applied === true && T("client_gifts")[0]?.status === "delivered" && !!deliveredAt && giftTasks(TX1)[0]?.status === "completed", { e1, t: giftTasks(TX1)[0]?.status })
  check("C1 NEG · the SAME event delivered again changes nothing (one application, no second write)", e2.applied === false && writesAfter === writesBefore && T("client_gifts")[0]?.delivered_at === deliveredAt, { e2, writesBefore, writesAfter })
  const e3 = await quiet(() => h.recordGiftProviderEvent(G.__N.mem, { brokerageId: B2, orderRef: "ord_1", eventId: "evt_2", status: "returned" }))
  check("C1 NEG · another tenant cannot move this gift with its order ref", e3.applied === false && T("client_gifts")[0]?.status === "delivered", e3)
}

// ═══ §D ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD() {
  section("§D · W157-41 setup — onboarding + Settings, versioned; another office / a recommender cannot choose the payor, provider or cap")
  const act = await quiet(() => load("app/actions/closing-gift-policy.ts"))
  const sr = await quiet(() => load("lib/onboarding/setup-readiness.ts"))
  fresh({ connected: true })
  const item = async () => {
    const r = await quiet(() => sr.loadSetupReadiness({ userId: U_BROKER, role: "broker", brokerageId: B1, agentId: null, client: G.__N.mem }))
    const all = [...(r.required ?? []), ...(r.optional ?? []), ...(r.items ?? [])]
    return all.find((i: any) => i.key === "closing_gift_policy")
  }
  const before = await item()
  check("D1 · the onboarding checklist offers 'Choose your closing-gift policy' to the principal, PENDING while not configured", !!before && before.done === false && /settings#closing-gift-policy/.test(before.href), before)
  const save = (seat: any, input: any) => { G.__N.seat = seat; return quiet(() => act.saveClosingGiftPolicyAction(input)) }
  const body = { level: "principal", mode: "budgeted_provider", providerVendorId: V1, paymentSource: "brokerage card", perGiftUsd: 75, period: "month", periodCapUsd: 500, approvalMode: "standing_within_budget", payor: "brokerage", leadTimeDays: 3 }
  const dAgent = await save({ userId: U_AGENT, brokerageId: B1, userType: "agent" }, body)
  const dCo = await save({ userId: U_CO, brokerageId: B1, userType: "compliance_officer" }, body)
  check("D2 NEG · a producing agent and a compliance officer may RECOMMEND but not choose payor / provider / cap", !dAgent.ok && !dCo.ok && /recommend/i.test(dAgent.error) && T("tenant_policy_versions").length === 0, { dAgent, dCo })
  const dOff = await save({ userId: U_OFF1, brokerageId: B1, userType: "broker_admin" }, body)
  check("D2 NEG · an office-pinned admin cannot change the PRINCIPAL's configuration", !dOff.ok && /principal/i.test(dOff.error), dOff)
  const dVx = await save({ userId: U_BROKER, brokerageId: B1, userType: "broker" }, { ...body, providerVendorId: V_X })
  check("D2 NEG · another tenant's vendor cannot be authorized", !dVx.ok && T("tenant_policy_versions").length === 0, dVx)
  const dOk = await save({ userId: U_BROKER, brokerageId: B1, userType: "broker" }, body)
  const vrows = T("tenant_policy_versions").filter((r) => r.policy_key === "closing_gift_policy")
  check("D3 POS · the principal saves the budgeted policy → stored on the tenant settings key, VERSION 1 attributed to them", dOk.ok && dOk.version === 1 && vrows.length === 1 && vrows[0].changed_by === U_BROKER && T("brokerage_settings")[0]?.settings?.closing_gift_policy?.per_gift_usd === 75, { dOk, vrows })
  const after = await item()
  check("D3 · the onboarding item is DONE once a complete policy is chosen", after?.done === true, after)
  const dOffOwn = await save({ userId: U_OFF1, brokerageId: B1, userType: "broker_admin" }, { ...body, level: "office", officeId: L1, providerVendorId: V_OFF })
  check("D4 NEG · an office manager cannot set its own office's policy until the principal delegates", !dOffOwn.ok && /delegat/i.test(dOffOwn.error), dOffOwn)
  await save({ userId: U_BROKER, brokerageId: B1, userType: "broker" }, { ...body, delegateToOffices: true })
  const dOffOk = await save({ userId: U_OFF1, brokerageId: B1, userType: "broker_admin" }, { ...body, level: "office", officeId: L1, providerVendorId: V_OFF, perGiftUsd: 40 })
  const dOther = await save({ userId: U_OFF2, brokerageId: B1, userType: "broker_admin" }, { ...body, level: "office", officeId: L1, perGiftUsd: 400 })
  const pol = T("brokerage_settings")[0]?.settings?.closing_gift_policy
  check("D4 POS · delegated → the office manager sets ITS OWN office (per-gift $40)", dOffOk.ok && pol?.offices?.[L1]?.per_gift_usd === 40 && pol?.per_gift_usd === 75, { dOffOk, pol })
  check("D4 NEG · ANOTHER office's manager cannot change it", !dOther.ok && /another office/i.test(dOther.error) && pol?.offices?.[L1]?.per_gift_usd === 40, dOther)
  check("D5 · every change is a new version (principal ×2, office ×1 = 3 rows, numbered 1..3)", T("tenant_policy_versions").filter((r) => r.policy_key === "closing_gift_policy").map((r) => r.version).join(",") === "1,2,3")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  const d6 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("D6 · a deal of an agent in office North runs under North's delegated policy (its vendor, its $40)", d6.outcome === "ordered" && G.__N.provider.lastReq?.vendorId === V_OFF && G.__N.provider.lastReq?.maxAmountUsd <= 40, { d6, req: G.__N.provider.lastReq })
  G.__N.seat = { userId: U_X, brokerageId: B2, userType: "broker" }
  const dX = await quiet(() => act.saveClosingGiftPolicyAction({ ...body, providerVendorId: V_X }))
  check("D7 · another TENANT's principal writes only its own tenant's key (B1's policy untouched)", dX.ok && T("brokerage_settings").find((r) => r.brokerage_id === B1)?.settings?.closing_gift_policy?.provider_vendor_id === V1, dX)
}

// ═══ §E ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionE() {
  section("§E · W157-54 — attorney-closing and title-closing deals alike; the gift goes to the client")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  fresh({ policy: MANUAL, connected: true })
  const e1 = await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  const e2 = await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX2, walkthroughDate: ymd(10), actorUserId: U_AGENT }))
  check("E1 W157-54 POS · attorney-closing (buyer) and title-closing (seller) deals each get their one manual task", e1.outcome === "manual_task" && e2.outcome === "manual_task" && giftTasks(TX1).length === 1 && giftTasks(TX2).length === 1)
  check("E1 W157-54 NEG · the task names the CLIENT, never the attorney or the title company", /Dana Rivera/.test(giftTasks(TX1)[0].title) && /Sam Okafor/.test(giftTasks(TX2)[0].title) && ![...giftTasks(TX1), ...giftTasks(TX2)].some((t) => /Counsel|First Title/.test(`${t.title} ${t.description}`)))
  fresh({ policy: BUDGETED, connected: true, extra: { transaction_title_escrow: [] } })
  const e3 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX2, occasion: "closing", trigger: "t" }))
  check("E2 W157-54 · a deal with NO title / settlement record at all still orders (no hard-coded title company); the seller-side client receives it",
    e3.outcome === "ordered" && G.__N.provider.lastReq?.recipient?.name === "Sam Okafor" && /9 Oak Ave/.test(G.__N.provider.lastReq?.recipient?.address ?? ""), { e3, r: G.__N.provider.lastReq?.recipient })
  const src = stripComments(raw("lib/gifting/closing-gift-handoff.ts")) + stripComments(raw("lib/gifting/closing-gift-policy.ts"))
  const reads = (s: string) => /transaction_title_escrow|settlement_agent|title_company|escrow_compan/i.test(s)
  check("E3 · the handoff never reads the settlement agent (stripped source)", src.length > 0 && !reads(src))
  check("E3 POSITIVE CONTROL · the finder sees a planted settlement read", reads(`svc.from("transaction_title_escrow").select("settlement_agent_kind")`))
}

// ═══ §F ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionF() {
  section("§F · wiring — the schedule door and the lost door call the handoff; nothing fabricates a walkthrough")
  const ms = stripComments(raw("app/actions/transaction-milestones.ts"))
  const fnBody = (s: string, name: string) => { const at = s.indexOf(`export async function ${name}(`); if (at < 0) return ""; const nx = s.indexOf("\nexport async function ", at + 10); return s.slice(at, nx < 0 ? undefined : nx) }
  const sched = fnBody(ms, "scheduleFinalWalkthroughAction")
  const order = (b: string) => { const a = b.indexOf("setMilestoneDate("), c = b.indexOf("onFinalWalkthroughScheduled("); return a >= 0 && c > a }
  check("F1 · scheduleFinalWalkthroughAction calls onFinalWalkthroughScheduled AFTER setMilestoneDate landed", order(sched), sched.slice(0, 200))
  check("F1 POSITIVE CONTROL · the order rule refuses a handoff placed before the date write", !order("onFinalWalkthroughScheduled(x)\nsetMilestoneDate(y)") && order("setMilestoneDate(y)\nonFinalWalkthroughScheduled(x)"))
  const lost = fnBody(stripComments(raw("app/actions/transaction-stage-machine.ts")), "markTransactionLost")
  check("F2 · markTransactionLost holds the deal's closing gift", /holdClosingGiftForCancelledDeal\(/.test(lost))
  const { readdirSync } = await import("node:fs")
  const walk = (d: string, out: string[] = []): string[] => { for (const e of readdirSync(join(ROOT, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) { if (e.name !== "node_modules") walk(p, out) } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p) } return out }
  const callers = [...walk("app"), ...walk("lib")].filter((f) => /onFinalWalkthroughScheduled\(/.test(stripComments(raw(f))) && !f.endsWith("closing-gift-handoff.ts"))
  check(`F3 · the walkthrough handoff has ONE caller — the schedule door (callers: ${callers.join(", ") || "none"})`, callers.length === 1 && callers[0] === "app/actions/transaction-milestones.ts", callers)
  const co = stripComments(raw("lib/transactions/closing-orchestration.ts"))
  check("F4 · the existing closing readiness still escalates an UNSCHEDULED walkthrough (not replaced by a fabricated milestone)", /function detectWalkthroughUnscheduled\(/.test(co) && /walkthrough_unscheduled/.test(co) && /final_walkthrough_scheduled/.test(co))
  const sg = stripComments(raw("lib/workflow/adapters/send-gift.ts"))
  check("F5 · the workflow step no longer reaches the legacy order door (createGiftOrder) at all", sg.length > 0 && !/createGiftOrder\s*\(/.test(sg) && /requestPolicyGiftOrder\(/.test(sg))
  check("F5 POSITIVE CONTROL · the finder sees a planted call", /createGiftOrder\s*\(/.test("await (giftMod as any).createGiftOrder({})"))
  const door = stripComments(raw("lib/gifting/closing-gift-handoff.ts"))
  const placeAt = door.indexOf("adapter.placeOrder("), decideAt = door.indexOf("decidePolicyGiftOrder("), egressAt = door.indexOf("runPaidEgress<")
  check("F6 · the provider is reached only inside runPaidEgress, after decidePolicyGiftOrder", decideAt > 0 && egressAt > decideAt && placeAt > egressAt && (door.match(/adapter\.placeOrder\(/g) ?? []).length === 1)
}

async function main() {
  console.log(`wave157-n-guard — ROOT=${ROOT}`)
  for (const [name, fn] of [["§A", sectionA], ["§B", sectionB], ["§C", sectionC], ["§D", sectionD], ["§E", sectionE], ["§F", sectionF]] as Array<[string, () => Promise<void>]>) {
    try { await fn() } catch (e) { check(`${name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, 4).join(" | ")) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE157_N_FAIL" : "WAVE157_N_PASS")
  if (failed) console.log(`FAILED:\n  - ${fails.join("\n  - ")}`)
  console.log(`BLIND SPOTS: SIMULATED — in-memory client (no trigger, no RLS, no CHECK beyond the guard's own), a COUNTED provider stub (no real
  gift provider exists; lib/gifting/gift-provider.ts answers "not connected" in production), the session seam stubbed for the settings door.
  The schedule door (scheduleFinalWalkthroughAction) and the lost door (markTransactionLost) are proven wired by stripped source, not driven.
  No browser preview of the Settings card or the deal page. The paid-egress vendor-budget pre-flight is the plan-tier ceiling (an owner question).`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
