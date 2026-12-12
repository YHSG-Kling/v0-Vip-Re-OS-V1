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
 * ROUND 2 (integrator's four items):
 * §G W157-41 — a budgeted policy with NO connected provider still gets the gift ARRANGED: one deal task naming client, vendor,
 *    approved amount and due date; the purchase recorded on the deal as an attested purchase made OUTSIDE the platform, booked
 *    once against the caps; over a cap → the approver; a seat off the deal / another tenant refused.
 * §H W157-42 — a RECORDED walkthrough (completeMilestone — the walkthrough door, the generic complete, a document upload) runs
 *    the same handoff, idempotent; no walkthrough milestone → nothing; a lost deal → nothing; closing passed → said honestly.
 * §D (extended) — every principal reaches the setting on a page they can open; a team lead edits only their own delegated team.
 * §Z every transaction_tasks.status this lane wrote is one of the live CHECK's four values.
 * ROUND 3: §R a gift decision that does not buy leaves ONE ledger decision row (needs_review / hold / refuse; replay none; another
 *    tenant none); an approval expires at the end of the spending period it was proposed in. §S the dormant transaction.closing_soon
 *    consumer and its listing-gift scheduler are retired onto this door after their one reader was migrated. §T a declined over-cap
 *    attested purchase says what is true and books nothing; a delegated team lead gets the onboarding item; the receipt FILE rides
 *    the one deal-document writer.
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
const U_TL = u("a", 9), U_TL2 = u("a", 10), TEAM1 = u("5", 1), TEAM2 = u("5", 2)
/** WAVE 159 RESUME (lane 159A0, owner ruling OC-5): the TC's transaction_coordinators row and its assignment to TX1 (and only TX1). */
const TCR = u("4", 1), TCA1 = u("4", 2)
const TASK_STATUSES_WRITTEN = new Set<string>()

// ── seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__N = { mem: null as MemClient | null, seat: null as any, provider: null as any, legacy: null as any, stored: [] as any[] }
// THE ONE DEAL-DOCUMENT WRITER, counted: it records what it was handed and writes the documents row uploadDocument would.
G.__N.storeDoc = async (i: any) => {
  G.__N.stored.push(i)
  const id = `d0c00000-0000-4000-8000-${String(G.__N.stored.length).padStart(12, "0")}`
  ;(G.__N.mem as MemClient).tables.documents.push({ id, brokerage_id: i.brokerageId, transaction_id: i.transactionId ?? null, document_type: i.documentType })
  return { ok: true, documentId: id }
}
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
  "@/lib/kernel/lifecycle": "export async function transitionLifecycle(){ return { ok: true } }",
  "@/lib/kernel/transactions": "export async function emitTransactionEvent(){ return { ok: true } }",
  "@/lib/documents/deal-document-store": "export async function storeDealDocument(_s, i){ return globalThis.__N.storeDoc(i) }",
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
const quiet = async (fn: () => Promise<any>): Promise<any> => {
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
      { id: U_TL, brokerage_id: B1, user_type: "team_lead", location_id: null },
      { id: U_TL2, brokerage_id: B1, user_type: "team_lead", location_id: null },
    ],
    agents: [
      { id: AG_A, user_id: U_AGENT, brokerage_id: B1, location_id: L1, team_id: TEAM1 },
      { id: AG_TC, user_id: U_TC, brokerage_id: B1, location_id: null, team_id: null },
      { id: AG_X, user_id: U_X, brokerage_id: B2, location_id: null, team_id: null },
    ],
    locations: [{ id: L1, brokerage_id: B1, name: "North" }, { id: L2, brokerage_id: B1, name: "South" }],
    teams: [{ id: TEAM1, brokerage_id: B1, name: "Rivera Group", team_lead_id: U_TL, deleted_at: null }, { id: TEAM2, brokerage_id: B1, name: "Okafor Team", team_lead_id: U_TL2, deleted_at: null }],
    user_role_assignments: [], transaction_milestones: [],
    contacts: [
      { id: C1, brokerage_id: B1, first_name: "Dana", last_name: "Rivera", mailing_address: "12 Elm St", mailing_city: "Austin", mailing_state: "TX", mailing_zip: "78701", mailing_address_verified: true, direct_mail_opt_out: false, opt_out_channels: [], tags: ["dog lover"], deleted_at: null },
      { id: C2, brokerage_id: B1, first_name: "Sam", last_name: "Okafor", mailing_address: "9 Oak Ave", mailing_city: "Raleigh", mailing_state: "NC", mailing_zip: "27601", mailing_address_verified: true, direct_mail_opt_out: false, opt_out_channels: [], tags: [], deleted_at: null },
      { id: C_X, brokerage_id: B2, first_name: "Xena", last_name: "Other", mailing_address: "1 Far Rd", mailing_address_verified: true, deleted_at: null },
    ],
    transactions: [
      { id: TX1, brokerage_id: B1, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, lost_at: null, close_date: ymd(10), contact_id: C1, buyer_contact_id: C1, deal_type: "buyer", agent_id: AG_A, coordinator_id: TCR, property_address: "500 Lake Dr", created_at: new Date().toISOString() },
      { id: TX2, brokerage_id: B1, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, lost_at: null, close_date: ymd(12), contact_id: C2, seller_contact_id: C2, deal_type: "seller", agent_id: AG_A, coordinator_id: null, property_address: "77 Pine Ct", created_at: new Date().toISOString() },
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
    documents: [], brokerage_settings: [], tenant_policy_versions: [], client_gifts: [], transaction_tasks: [], tasks: [], business_expenses: [],
    agent_action_ledger: [], vendor_usage_tracking: [], notifications: [], activities: [],
    // OWNER RULING OC-5 (wave 159 resume): a coordinator works only the deals ASSIGNED to it (lib/auth/agent-work-oversight.ts
    // assertAssignedWork, asked by decideDealDesk). "The deal's TC" below is assigned to TX1 by a transaction_assignments row
    // naming ITS transaction_coordinators row (the FK the live schema carries); TX2 is not assigned to it and names no coordinator.
    // TX1's own coordinator_id names the SAME row — transactions.coordinator_id FKs transaction_coordinators.id, never an agents.id
    // or a users.id (CLAUDE.md §3) — and §B/§G's "assigned to the deal's TC" is that row's user_id, crossed by the ONE coordinator
    // crossing (lib/auth/agent-work-oversight.ts resolveDealCoordinatorUserIds, asked by lib/kernel/deal-save-huddle.ts
    // resolveTransactionTeamUsers): tenant-pinned, active rows only. §B's wave-159 NEGATIVES change one of those facts at a time.
    transaction_coordinators: [{ id: TCR, brokerage_id: B1, user_id: U_TC, is_active: true }],
    transaction_assignments: [{ id: TCA1, brokerage_id: B1, transaction_id: TX1, coordinator_id: TCR }],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  return db
}
function fresh(o: { policy?: Record<string, unknown> | null; connected?: boolean; extra?: Record<string, Row[]> } = {}) {
  for (const t of ((G.__N.mem as MemClient | null)?.tables.transaction_tasks ?? [])) TASK_STATUSES_WRITTEN.add(String(t.status))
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
  // WAVE 159 (the coordinator crossing). "The deal's TC" is the PERSON of an ACTIVE transaction_coordinators row, in this tenant,
  // that the deal names. Each world below changes ONE of those facts; in each the reminder is still created — and goes to the
  // deal's agent, never to the TC. The last one is the positive control for the finder: the same probe DOES see the TC.
  const assigneeIn = async (extra: Record<string, Row[]>, mutate?: (m: MemClient) => void) => {
    fresh({ policy: MANUAL, connected: true, extra })
    mutate?.(G.__N.mem as MemClient)
    await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
    const t = giftTasks(TX1)
    return { tasks: t.length, assignee: (t[0]?.assigned_user_id ?? null) as string | null }
  }
  const setTx1Coordinator = (value: string | null, keepJunction: boolean) => (m: MemClient) => {
    for (const t of m.tables.transactions) if (t.id === TX1) t.coordinator_id = value
    if (!keepJunction) m.tables.transaction_assignments.length = 0
  }
  const toAgentOnly = (r: { tasks: number; assignee: string | null }) => r.tasks === 1 && r.assignee === U_AGENT
  const inactiveTc = await assigneeIn({ transaction_coordinators: [{ id: TCR, brokerage_id: B1, user_id: U_TC, is_active: false }] })
  check("B1 NEG (wave 159) · an INACTIVE coordinator row receives nothing — named by the deal's column AND by its assignment row, the reminder still goes to the deal's agent", toAgentOnly(inactiveTc), inactiveTc)
  const foreignTc = await assigneeIn({ transaction_coordinators: [{ id: TCR, brokerage_id: B2, user_id: U_TC, is_active: true }] })
  check("B1 NEG (wave 159) · a coordinator row in ANOTHER tenant names nobody here (the crossing is tenant-pinned)", toAgentOnly(foreignTc), foreignTc)
  const agentsIdInColumn = await assigneeIn({}, setTx1Coordinator(AG_TC, false))
  check("B1 NEG (wave 159) · coordinator_id holding the TC's agents.id (what this fixture used to seed) is NOT crossed through agents — it names no coordinator", toAgentOnly(agentsIdInColumn), agentsIdInColumn)
  const usersIdInColumn = await assigneeIn({}, setTx1Coordinator(U_TC, false))
  check("B1 NEG (wave 159) · coordinator_id holding the TC's users.id is NOT taken for a person — it names no coordinator", toAgentOnly(usersIdInColumn), usersIdInColumn)
  const junctionOnly = await assigneeIn({}, setTx1Coordinator(null, true))
  check("B1 POSITIVE CONTROL (wave 159) · assigned ONLY through Settings → Team → TC (the transaction_assignments row; the deal's column empty) IS the deal's TC — the same probe sees it", junctionOnly.tasks === 1 && junctionOnly.assignee === U_TC, junctionOnly)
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
  check("157X1 POSITIVE CONTROL · a plain DUPLICATE delivery is not an error (a replay is quiet)", e2.applied === false && !e2.error, e2)

  // 157X1 — a REFUSED ledger claim is never read as a replay / success. SIMULATED: the in-memory ledger refuses the named acts
  // (RLS-shaped, 42501) while every other table answers normally.
  const refuseLedger = (actions: string[] | null) => {
    const m = G.__N.mem as any
    const refusedDb = memSupabase({}, { refuse: { agent_action_ledger: "permission denied for table agent_action_ledger" } }) as any
    const realFrom = m.from.bind(m)
    m.from = (t: string) => {
      if (t !== "agent_action_ledger") return realFrom(t)
      if (!actions) return refusedDb.from(t)
      const b = realFrom(t); const ins = b.insert.bind(b)
      b.insert = (p: any) => (actions.includes(p?.action) ? refusedDb.from(t).insert(p) : ins(p))
      return b
    }
  }
  fresh({ policy: BUDGETED, connected: true })
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  refuseLedger(["reputation.closing_gift.provider_event"])
  const e4 = await quiet(() => h.recordGiftProviderEvent(G.__N.mem, { brokerageId: B1, orderRef: "ord_1", eventId: "evt_9", status: "delivered", at: new Date().toISOString() }))
  check("157X1 NEG · a provider event whose ledger claim is REFUSED applies nothing and SAYS so (the webhook can ask for redelivery) — never a silent duplicate",
    e4.applied === false && /action ledger refused it/.test(String(e4.error)) && T("client_gifts")[0]?.status === "ordered", e4)

  fresh({ policy: MANUAL, connected: true })
  refuseLedger(["transaction.closing_gift.task_open"])
  const t5 = await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  check("157X1 NEG · the manual task's ledger claim REFUSED → no task, and the outcome says the ledger refused it (was: error null, as if another run had opened it)",
    t5.outcome === "manual_task" && t5.taskId === null && /action ledger refused it/.test(String(t5.error)) && giftTasks(TX1).length === 0, t5)

  fresh({ policy: BUDGETED, connected: true })
  refuseLedger(["finance.closing_gift_expense.book"])
  const o6 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("157X1 NEG · the order is placed but the expense line's claim is REFUSED → 'ordered' WITH a recordError naming the missing line, ZERO expense lines, and the deal task says it",
    o6.outcome === "ordered" && /expense line was not booked/.test(String(o6.recordError)) && T("business_expenses").length === 0 && /NOT RECORDED/.test(String(giftTasks(TX1)[0]?.description ?? "")), { o6, task: giftTasks(TX1)[0]?.description })
  fresh({ policy: BUDGETED, connected: true })
  const o6ok = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("157X1 POSITIVE CONTROL · the same order with the ledger accepting → ordered, NO recordError, ONE expense line", o6ok.outcome === "ordered" && !o6ok.recordError && T("business_expenses").length === 1, o6ok)

  // A refused gift-record write (client_gifts refused after the order): 'ordered', and the words say the record is missing.
  fresh({ policy: BUDGETED, connected: true })
  {
    const m = G.__N.mem as any
    const realFrom = m.from.bind(m)
    const refusedDb = memSupabase({}, { refuse: { client_gifts: "permission denied for table client_gifts" } }) as any
    m.from = (t: string) => {
      if (t !== "client_gifts") return realFrom(t)
      const b = realFrom(t); const upd = b.update.bind(b)
      b.update = (p: any) => (p?.status === "ordered" || p?.status === "confirmed" ? refusedDb.from(t).update(p) : upd(p))
      return b
    }
  }
  const o7 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  check("157X1 NEG · the provider order lands but the gift record update is REFUSED → 'ordered' with a recordError (the next attempt reconciles), the record still 'ordering' — not reported as recorded",
    o7.outcome === "ordered" && /gift record could not be updated/.test(String(o7.recordError)) && T("client_gifts")[0]?.status === "ordering" && G.__N.provider.place === 1, { o7, st: T("client_gifts")[0]?.status })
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
  check("D1 · the onboarding checklist offers 'Choose your closing-gift policy' to the principal, PENDING while not configured", !!before && before.done === false && before.href === "/dashboard/settings/closing-gift", before)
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

  // ── ROUND 2 · item 1: every principal reaches the setting, scoped to their own team / office ──
  const tl = { userId: U_TL, brokerageId: B1, userType: "team_lead" }
  const dTlTenant = await save(tl, body)
  const dTlOwnEarly = await save(tl, { ...body, level: "team", teamId: TEAM1, perGiftUsd: 30 })
  check("D8 NEG · a team lead (not the account principal) cannot set the TENANT-WIDE policy, nor their team's before the principal delegates", !dTlTenant.ok && !dTlOwnEarly.ok && /delegat/i.test(dTlOwnEarly.error), { dTlTenant, dTlOwnEarly })
  await save({ userId: U_BROKER, brokerageId: B1, userType: "broker" }, { ...body, delegateToOffices: true, delegateToTeams: true })
  const dTlOwn = await save(tl, { ...body, level: "team", teamId: TEAM1, perGiftUsd: 30 })
  const dTlOther = await save(tl, { ...body, level: "team", teamId: TEAM2, perGiftUsd: 300 })
  const pol2 = T("brokerage_settings").find((r) => r.brokerage_id === B1)?.settings?.closing_gift_policy
  check("D8 POS · delegated → the team lead sets THEIR OWN team's policy ($30)", dTlOwn.ok && pol2?.teams?.[TEAM1]?.per_gift_usd === 30, { dTlOwn, teams: pol2?.teams })
  check("D8 NEG · the team lead cannot set ANOTHER team's policy", !dTlOther.ok && /another team/i.test(dTlOther.error) && !pol2?.teams?.[TEAM2], dTlOther)
  check("D8 · the principal's re-save kept the office entry it did not touch (North still $40)", pol2?.offices?.[L1]?.per_gift_usd === 40, pol2?.offices)
  G.__N.seat = tl
  const vTl = await quiet(() => act.getClosingGiftPolicyAction())
  check("D9 · the team lead's card offers exactly ONE scope — their own team — and shows no office's or other team's entry",
    vTl.ok && vTl.view.editTargets.length === 1 && vTl.view.editTargets[0].level === "team" && vTl.view.editTargets[0].id === TEAM1 && Object.keys(vTl.view.policy.offices).length === 0 && Object.keys(vTl.view.policy.teams).join() === TEAM1 && vTl.view.reviewItems.length === 0, vTl.ok ? vTl.view.editTargets : vTl)
  G.__N.seat = { userId: U_OFF2, brokerageId: B1, userType: "broker_admin" }
  const vOff2 = await quiet(() => act.getClosingGiftPolicyAction())
  check("D9 · an office manager's card offers only their own office and never shows another office's entry", vOff2.ok && vOff2.view.editTargets.length === 1 && vOff2.view.editTargets[0].id === L2 && !vOff2.view.policy.offices[L1], vOff2.ok ? vOff2.view.editTargets : vOff2)
  G.__N.seat = { userId: U_AGENT, brokerageId: B1, userType: "agent" }
  const vAg = await quiet(() => act.getClosingGiftPolicyAction())
  check("D9 NEG · a producing agent leading no team reads no caps (recommend only)", !vAg.ok && /recommend/i.test(vAg.error), vAg)
  const h2 = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  G.__N.provider = freshProvider(true)
  T("client_gifts").splice(0)
  const d11 = await quiet(() => h2.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX2, occasion: "closing", trigger: "t" }))
  check("D10 · a deal of a TEAM1 agent runs under the team's delegated entry ($30, team closest), not the office's ($40)", d11.outcome === "ordered" && G.__N.provider.lastReq?.maxAmountUsd <= 30, { d11, req: G.__N.provider.lastReq?.maxAmountUsd })
  const items = ["closing_gift_policy", "closing_gift_policy_solo", "closing_gift_policy_team"].map((k) => (sr.SETUP_ITEMS as any[]).find((i) => i.key === k))
  check("D11 · each onboarding item has ONE call to action and links to exactly where it is done — the page every principal can open",
    items.every((i) => i && i.href === "/dashboard/settings/closing-gift") && existsSync(join(ROOT, "app/dashboard/settings/closing-gift/page.tsx")), items.map((i) => i?.href))
  const pg = stripComments(raw("app/dashboard/settings/closing-gift/page.tsx")), main = stripComments(raw("app/dashboard/settings/page.tsx"))
  const gated = (src: string) => /isAdminOrBroker\(/.test(src)
  check("D11 · that page has no seat gate (authority is the action's), and the Settings control centre is NOT widened (still broker/admin)", pg.length > 0 && !gated(pg) && /ClosingGiftPolicyPanel/.test(pg) && gated(main))
  check("D11 POSITIVE CONTROL · the gate finder sees a seat gate", gated("if (!isAdminOrBroker({ user_type: t })) return null"))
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
  check(`F3 · the walkthrough handoff is called by the schedule door and the ONE completion path, completeMilestone (callers: ${callers.join(", ") || "none"})`, callers.slice().sort().join(",") === "app/actions/transaction-milestones.ts,lib/transactions/milestone-service.ts", callers)
  const ms2 = stripComments(raw("lib/transactions/milestone-service.ts"))
  const cm = ms2.slice(ms2.indexOf("export async function completeMilestone("), ms2.indexOf("export async function overrideMilestone("))
  check("F3 · completeMilestone hands off only for the walkthrough milestone, and only after reading it back as RECORDED completed (no fabricated walkthrough)", /milestoneName === "final_walkthrough_scheduled"/.test(cm) && /\.eq\("status", "completed"\)/.test(cm) && cm.indexOf('.eq("status", "completed")') < cm.indexOf("onFinalWalkthroughScheduled("))
  const co = stripComments(raw("lib/transactions/closing-orchestration.ts"))
  check("F4 · the existing closing readiness still escalates an UNSCHEDULED walkthrough (not replaced by a fabricated milestone)", /function detectWalkthroughUnscheduled\(/.test(co) && /walkthrough_unscheduled/.test(co) && /final_walkthrough_scheduled/.test(co))
  const sg = stripComments(raw("lib/workflow/adapters/send-gift.ts"))
  check("F5 · the workflow step no longer reaches the legacy order door (createGiftOrder) at all", sg.length > 0 && !/createGiftOrder\s*\(/.test(sg) && /requestPolicyGiftOrder\(/.test(sg))
  check("F5 POSITIVE CONTROL · the finder sees a planted call", /createGiftOrder\s*\(/.test("await (giftMod as any).createGiftOrder({})"))
  const door = stripComments(raw("lib/gifting/closing-gift-handoff.ts"))
  const placeAt = door.indexOf("adapter.placeOrder("), decideAt = door.indexOf("decidePolicyGiftOrder("), egressAt = door.indexOf("runPaidEgress<")
  check("F6 · the provider is reached only inside runPaidEgress, after decidePolicyGiftOrder", decideAt > 0 && egressAt > decideAt && placeAt > egressAt && (door.match(/adapter\.placeOrder\(/g) ?? []).length === 1)
}

// ═══ §G (round 2) ═════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionG() {
  section("§G · W157-41 — no connected provider: the gift is still ARRANGED, and the person's attested purchase is booked once")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  const act = await quiet(() => load("app/actions/closing-gift-policy.ts"))
  fresh({ policy: BUDGETED, connected: false })
  const g1 = await quiet(() => h.onFinalWalkthroughScheduled(G.__N.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  const t1 = giftTasks(TX1)
  check("G1 · held provider_not_connected — and ONE task on the deal naming the client, the account's vendor, the approved amount and the due date",
    g1.outcome === "provider" && g1.order.outcome === "held" && t1.length === 1 && /Dana Rivera/.test(t1[0].title) && /Hill Country Baskets/.test(t1[0].title) && /\$\d+\.\d\d/.test(t1[0].title) && t1[0].due_date === ymd(9) && t1[0].status === "pending" && t1[0].assigned_user_id === U_TC, t1[0])
  check("G1 · nothing charged, nothing 'delivered' — the gift waits for a PURCHASE", T("business_expenses").length === 0 && T("client_gifts")[0]?.status === "awaiting_purchase", T("client_gifts")[0])
  const rec = (seat: any, amt: number) => { G.__N.seat = seat; return quiet(() => act.recordClosingGiftPurchaseAction({ transactionId: TX1, vendorName: "Hill Country Baskets", actualCostUsd: amt, purchasedOn: ymd(0), receiptRef: "HCB-10442" })) }
  const tc = { userId: U_TC, brokerageId: B1, userType: "tc" }
  const gOff = await rec({ userId: U_APPROVER, brokerageId: B1, userType: "agent" }, 60)
  const gX = await rec({ userId: U_X, brokerageId: B2, userType: "broker" }, 60)
  check("G2 NEG · a seat with no authority on the deal, and another tenant's broker, cannot record it — nothing booked", !gOff.ok && !gX.ok && T("business_expenses").length === 0, { gOff, gX })
  const g2 = await rec(tc, 58.4)
  const gift = T("client_gifts")[0]
  check("G2 POS · the deal's TC records the purchase made OUTSIDE the platform → booked: one expense line at the actual cost, attested evidence on the gift",
    g2.ok && g2.outcome === "booked" && T("business_expenses").length === 1 && Number(T("business_expenses")[0].amount) === 58.4 && gift?.status === "purchased_attested" && /OUTSIDE the platform by .*HCB-10442/.test(gift?.delivery_notes ?? "") && Number(gift?.actual_cost) === 58.4, { g2, gift })
  check("G2 · 'done' only on the attestation: the task completes now (it was pending before), and the gift is NOT marked delivered", giftTasks(TX1)[0]?.status === "completed" && gift?.status !== "delivered" && !gift?.delivered_at, giftTasks(TX1)[0])
  // OC-5: the POS above is the TC ASSIGNED to TX1. The same TC on a deal of the same tenant NOT assigned to it is refused.
  G.__N.seat = tc
  const g2n = await quiet(() => act.recordClosingGiftPurchaseAction({ transactionId: TX2, vendorName: "Hill Country Baskets", actualCostUsd: 58.4, purchasedOn: ymd(0), receiptRef: "HCB-10443" }))
  check("G2 NEG (OC-5) · the same TC on a deal NOT assigned to it cannot record a purchase there — refused in words, nothing more booked", !g2n.ok && /not assigned to you/.test(String(g2n.error)) && T("business_expenses").length === 1, g2n)
  const g3 = await rec(tc, 58.4)
  check("G3 NEG · recorded twice → still ONE expense line", g3.ok && T("business_expenses").length === 1 && /already recorded/.test(g3.detail), g3)
  // over the per-gift cap → the approver
  fresh({ policy: BUDGETED, connected: false })
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  const g4 = await rec(tc, 90)
  check("G4 NEG · an attested $90 over the $75 per-gift amount is NOT booked — it waits for the gift approver", g4.ok && g4.outcome === "needs_approval" && T("business_expenses").length === 0 && T("client_gifts")[0]?.status === "purchase_awaiting_approval", g4)
  G.__N.seat = { userId: U_AGENT, brokerageId: B1, userType: "agent" }
  const g4b = await quiet(() => act.approveClosingGiftAction({ giftId: T("client_gifts")[0].id }))
  check("G4 NEG · someone who is not the approver / principal cannot approve the overage", !g4b.ok && T("business_expenses").length === 0, g4b)
  G.__N.seat = { userId: U_BROKER, brokerageId: B1, userType: "broker" }
  const g4c = await quiet(() => act.approveClosingGiftAction({ giftId: T("client_gifts")[0].id }))
  const g4d = await quiet(() => act.approveClosingGiftAction({ giftId: T("client_gifts")[0].id }))
  check("G4 POS · the principal approves the exact $90 → booked ONCE (a second approval books nothing)", g4c.ok && g4c.outcome === "booked" && !g4d.ok && T("business_expenses").length === 1 && Number(T("business_expenses")[0].amount) === 90 && T("client_gifts")[0]?.status === "purchased_attested", { g4c, g4d })
  // period cap: $450 already spent of $500 → a $60 attested purchase needs approval
  fresh({ policy: BUDGETED, connected: false, extra: { client_gifts: [{ id: u("6", 2), brokerage_id: B1, source: "closing_gift_policy", status: "purchased_attested", actual_cost: 450, transaction_id: TX2, contact_id: C2, created_at: new Date().toISOString() }] } })
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  const g5 = await rec(tc, 60)
  check("G5 NEG · attested purchases COUNT against the period cap: $450 attested + $60 > $500 → approver, nothing booked", g5.ok && g5.outcome === "needs_approval" && T("business_expenses").length === 0, g5)
  // review mode + no provider: review FIRST (the person must not buy before approval)
  fresh({ policy: { ...BUDGETED, approval_mode: "review_each", approver_user_id: U_APPROVER }, connected: false })
  const g6 = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  const g6b = await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "x", approval: { approverUserId: U_APPROVER, amountUsd: g6.amountUsd } }))
  check("G6 · review mode with no provider: the approver sees the review item FIRST; only after approval does it become a purchase to make", g6.outcome === "needs_review" && g6b.outcome === "held" && g6b.code === "provider_not_connected" && T("client_gifts")[0]?.status === "awaiting_purchase" && giftTasks(TX1).length === 1, { g6: g6.outcome, g6b })
  // a lost deal: an attested purchase is not auto-cancelled as "nothing charged"
  fresh({ policy: BUDGETED, connected: false })
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  await rec(tc, 50)
  T("transactions").find((t) => t.id === TX1)!.status = "lost"
  const g7 = await quiet(() => h.holdClosingGiftForCancelledDeal(G.__N.mem, { brokerageId: B1, transactionId: TX1, reason: "financing failed", actorUserId: U_TC }))
  const g7b = await rec(tc, 50)
  check("G7 · a lost deal leaves an ATTESTED purchase for a human (return it if possible), never relabelled 'nothing charged'; no new purchase is recorded", g7.needsHuman === 1 && T("client_gifts")[0]?.status === "purchased_attested" && T("business_expenses").length === 1 && (g7b.ok ? g7b.detail.includes("already") : true), { g7, g7b })
}

// ═══ §H (round 2) ═════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionH() {
  section("§H · W157-42 — a RECORDED walkthrough completion runs the same handoff (idempotent); nothing is fabricated")
  const ms = await quiet(() => load("lib/transactions/milestone-service.ts"))
  const wt = (tx: string, status = "pending") => ({ id: u("4", tx === TX1 ? 1 : 2), brokerage_id: B1, transaction_id: tx, milestone_name: "final_walkthrough_scheduled", status })
  fresh({ policy: MANUAL, connected: true, extra: { transaction_milestones: [wt(TX1)] } })
  await quiet(() => ms.completeMilestone({ transactionId: TX1, brokerageId: B1, milestoneName: "final_walkthrough_scheduled", completedBy: U_TC }))
  const t1 = giftTasks(TX1)
  check("H1 POS · a walkthrough recorded complete WITHOUT having been scheduled (completeMilestone — the doc upload / generic complete path) opens the one manual task",
    t1.length === 1 && /Arrange closing gift for Dana Rivera — manual/.test(t1[0].title) && /completed/.test(t1[0].description), t1[0])
  await quiet(() => ms.completeMilestone({ transactionId: TX1, brokerageId: B1, milestoneName: "final_walkthrough_scheduled", completedBy: U_TC }))
  check("H1 NEG · completing it again (or after the scheduled task exists) creates no second task", giftTasks(TX1).length === 1)
  fresh({ policy: MANUAL, connected: true })
  await quiet(() => ms.completeMilestone({ transactionId: TX1, brokerageId: B1, milestoneName: "final_walkthrough_scheduled", completedBy: U_TC }))
  check("H2 NEG · NO walkthrough milestone on the deal (the completion matched nothing) → no gift task (the readiness escalation owns it)", giftTasks(TX1).length === 0)
  await quiet(() => ms.completeMilestone({ transactionId: TX1, brokerageId: B1, milestoneName: "inspection_completed", completedBy: U_TC }))
  check("H2 NEG · another milestone's completion opens nothing", giftTasks(TX1).length === 0)
  fresh({ policy: MANUAL, connected: true, extra: { transaction_milestones: [wt(TX1)] } })
  T("transactions").find((t) => t.id === TX1)!.status = "lost"
  await quiet(() => ms.completeMilestone({ transactionId: TX1, brokerageId: B1, milestoneName: "final_walkthrough_scheduled", completedBy: U_TC }))
  check("H3 NEG · a deal already lost → no gift task", giftTasks(TX1).length === 0)
  fresh({ policy: MANUAL, connected: true, extra: { transaction_milestones: [wt(TX1)] } })
  T("transactions").find((t) => t.id === TX1)!.close_date = ymd(-3)
  await quiet(() => ms.completeMilestone({ transactionId: TX1, brokerageId: B1, milestoneName: "final_walkthrough_scheduled", completedBy: U_TC }))
  const t4 = giftTasks(TX1)[0]
  check("H4 · closing already passed → the task says so honestly and is due TODAY, never a date in the past", t4?.due_date === ymd(0) && /already passed/.test(t4?.description ?? ""), t4)
}

// ═══ §Z ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionZ() {
  section("§Z · every transaction_tasks.status written is one of the live CHECK's four values")
  for (const t of ((G.__N.mem as MemClient | null)?.tables.transaction_tasks ?? [])) TASK_STATUSES_WRITTEN.add(String(t.status))
  const allowed = new Set(["pending", "in_progress", "completed", "cancelled"])
  check(`Z1 · statuses written this run: ${[...TASK_STATUSES_WRITTEN].sort().join(", ")}`, TASK_STATUSES_WRITTEN.size >= 3 && [...TASK_STATUSES_WRITTEN].every((s) => allowed.has(s)))
  const src = stripComments(raw("lib/gifting/closing-gift-handoff.ts"))
  const literals = [...src.matchAll(/status:\s*"([a-z_]+)"/g)].map((m) => m[1])
  const taskTyped = /status: "pending" \| "in_progress" \| "completed" \| "cancelled"/.test(src)
  check("Z1 · the one task writer's status parameter is typed to exactly those four (the compiler holds every caller)", taskTyped, literals)
}

// ═══ §R (round 3) ═════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionR() {
  section("§R · a gift decision that does not buy leaves ONE decision row; an approval expires with its spending period")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  const rows = (b: string) => T("agent_action_ledger").filter((r) => r.brokerage_id === b && /^reputation\.decision\./.test(String(r.action)) && r.subject_id === TX1)
  const ask = (b = B1, extra: any = {}) => quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: b, transactionId: TX1, occasion: "closing", trigger: "t", ...extra }))
  fresh({ policy: { ...BUDGETED, approval_mode: "review_each" }, connected: true })
  await ask(); await ask()
  const r1 = rows(B1)
  check("R1 needs_review → EXACTLY ONE decision row (reputation.decision.wait, skipped, policy ref, next trigger human); asking again leaves no second",
    r1.length === 1 && r1[0].action === "reputation.decision.wait" && r1[0].status === "skipped" && /closing_gift_policy@/.test(String(r1[0].policy_ref ?? "")) && r1[0].reason_code === "TRANSACTION_MILESTONE" && G.__N.provider.place === 0, r1)
  fresh({ policy: BUDGETED, connected: true }); T("contacts").find((c) => c.id === C1)!.mailing_address_verified = false
  await ask(); await ask()
  const r2 = rows(B1)
  check("R2 hold (unverified address) → EXACTLY ONE decision row (wait); replay none", r2.length === 1 && r2[0].action === "reputation.decision.wait" && /address/i.test(String(r2[0].reason_detail ?? "")), r2)
  fresh({ policy: { ...BUDGETED, period_cap_usd: null }, connected: true })
  await ask(); await ask()
  const r3 = rows(B1)
  check("R3 refuse (policy incomplete) → EXACTLY ONE decision row (reputation.decision.do_nothing); replay none", r3.length === 1 && r3[0].action === "reputation.decision.do_nothing", r3)
  await ask(B2)
  check("R3 NEG · another tenant naming this deal leaves NO decision row (under either tenant)", rows(B2).length === 0 && rows(B1).length === 1, rows(B2))
  fresh({ policy: BUDGETED, connected: true })
  await ask()
  check("R4 POSITIVE CONTROL · the allow path writes NO decision row — its receipt is the paid-egress row (not duplicated)", rows(B1).length === 0 && T("agent_action_ledger").some((r) => r.action === "reputation.closing_gift.provider_order" && r.status === "executed"))
  // Expiry — an approval of an exact amount lapses at the end of the spending period it was proposed in.
  fresh({ policy: { ...BUDGETED, approval_mode: "review_each", approver_user_id: U_APPROVER }, connected: true })
  const rv = await ask()
  const stale = new Date(Date.now() - 70 * 86_400_000).toISOString()
  const old = await ask(B1, { approval: { approverUserId: U_APPROVER, amountUsd: rv.amountUsd, proposedAt: stale } })
  check("R5 NEG · an approval of a review item proposed in an EARLIER spending period orders nothing — re-proposed for a fresh approval", old.outcome === "needs_review" && /expired/.test(old.reason) && G.__N.provider.place === 0, old)
  const fresh2 = await ask(B1, { approval: { approverUserId: U_APPROVER, amountUsd: rv.amountUsd, proposedAt: new Date().toISOString() } })
  check("R5 POS · the same approver, same exact amount, within the period → ordered once", fresh2.outcome === "ordered" && G.__N.provider.place === 1, fresh2)
  const act = await quiet(() => load("app/actions/closing-gift-policy.ts"))
  fresh({ policy: { ...BUDGETED, approval_mode: "review_each", approver_user_id: U_APPROVER }, connected: true })
  await ask()
  T("client_gifts")[0].updated_at = stale; T("client_gifts")[0].created_at = stale
  G.__N.seat = { userId: U_APPROVER, brokerageId: B1, userType: "agent" }
  const viaDoor = await quiet(() => act.approveClosingGiftAction({ giftId: T("client_gifts")[0].id }))
  check("R5 NEG · through the Settings approve door too: a review item left from an earlier period is not ordered on an old approval", viaDoor.ok && viaDoor.outcome === "needs_review" && G.__N.provider.place === 0, viaDoor)
}

// ═══ §S (round 3) ═════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionS() {
  section("§S · transaction.closing_soon is retired onto this door (merge before retire)")
  const orch = stripComments(raw("lib/orchestrator/internal.ts")), let_ = stripComments(raw("lib/listing-lifecycle/lifecycle-event-tasks.ts"))
  check("S1 the dormant consumer is gone (no EVENT_HANDLERS key, no case label) and its listing-gift scheduler is gone", orch.length > 0 && !/"transaction\.closing_soon"\s*:/.test(orch) && !/case EVENT_TYPES\.TRANSACTION_CLOSING_SOON/.test(orch) && !/scheduleClosingGiftForListing/.test(let_ + orch))
  const tomb = raw("lib/orchestrator/internal.ts")
  check("S1 the tombstone names the survivor at file:line (onFinalWalkthroughScheduled / requestPolicyGiftOrder)", /TOMBSTONE \(wave 157, lane 157N[\s\S]{0,1400}closing-gift-handoff\.ts:\d+ onFinalWalkthroughScheduled[\s\S]{0,200}requestPolicyGiftOrder/.test(tomb))
  const writers: string[] = []
  const { readdirSync } = await import("node:fs")
  const walk = (d: string): string[] => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === "node_modules" ? [] : walk(`${d}/${e.name}`)) : /\.(ts|tsx)$/.test(e.name) ? [`${d}/${e.name}`] : [])
  for (const f of [...walk("app"), ...walk("lib")]) if (/\.from\("closing_gifts"\)\s*\.(insert|upsert|update)/.test(stripComments(raw(f)))) writers.push(f)
  check(`S2 nothing writes closing_gifts any more — no order path outside the one paid door (writers: ${writers.join(", ") || "none"})`, writers.length === 0, writers)
  check("S2 POSITIVE CONTROL · the writer finder sees a planted insert", /\.from\("closing_gifts"\)\s*\.(insert|upsert|update)/.test(`svc.from("closing_gifts").insert({})`))
  const card = stripComments(raw("app/transactions/[transactionId]/page.tsx"))
  check("S3 the old row's one reader (the deal's Closing Gift card) was migrated FIRST: it reads client_gifts for THIS deal from the policy door", /\.from\("client_gifts"\)[\s\S]{0,400}\.eq\("transaction_id", transactionId\)[\s\S]{0,80}\.eq\("source", "closing_gift_policy"\)/.test(card) && !/\.from\("closing_gifts"\)/.test(card))
}

// ═══ §T (round 3) ═════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionT() {
  section("§T · the decline says what is true; a delegated team lead is prompted; the receipt file rides the one writer")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  const act = await quiet(() => load("app/actions/closing-gift-policy.ts"))
  const tc = { userId: U_TC, brokerageId: B1, userType: "tc" }
  const rec = (amt: number, extra: any = {}) => { G.__N.seat = tc; return quiet(() => act.recordClosingGiftPurchaseAction({ transactionId: TX1, vendorName: "Hill Country Baskets", actualCostUsd: amt, purchasedOn: ymd(0), receiptRef: "HCB-1", ...extra })) }
  fresh({ policy: BUDGETED, connected: false })
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  await rec(90)
  G.__N.seat = { userId: U_BROKER, brokerageId: B1, userType: "broker" }
  const dec = await quiet(() => act.declineClosingGiftAction({ giftId: T("client_gifts")[0].id, reason: "over our gift budget" }))
  const g = T("client_gifts")[0], task = giftTasks(TX1)[0]
  check("T1 a declined over-cap ATTESTED purchase stays recorded as the person's purchase, NOTHING is booked, and the words are true",
    dec.ok && g.status === "purchase_declined" && T("business_expenses").length === 0 && /stays recorded as made by the person/.test(g.delivery_notes ?? "") && /declined to book it against the closing-gift budget/.test(task?.description ?? "") && /reimbursement/.test(task?.description ?? "") && !/nothing was ordered/i.test(`${g.delivery_notes} ${task?.description}`), { dec, g: g.status, task: task?.description })
  check("T1 · the decline is a decision row (do_nothing), and recording it again is refused (no expense)", T("agent_action_ledger").filter((r) => r.action === "reputation.decision.do_nothing" && r.idempotency_key === `closing-gift-purchase-declined:${B1}:${g.id}`).length === 1 && !(await rec(90)).ok && T("business_expenses").length === 0)
  // 3b — the delegated team lead's onboarding item
  const sr = await quiet(() => load("lib/onboarding/setup-readiness.ts"))
  const tlItem = async () => ((await quiet(() => sr.loadSetupReadiness({ userId: U_TL, role: "team_lead", brokerageId: B1, agentId: null, client: G.__N.mem }))).items ?? []).filter((i: any) => /closing_gift/.test(i.key))
  fresh({ policy: BUDGETED, connected: true })
  const before = await tlItem()
  check("T2 NEG · before the principal delegates to teams, a brokerage team lead gets NO closing-gift item (nothing they could do)", before.length === 0, before)
  T("brokerage_settings")[0].settings.closing_gift_policy = { ...BUDGETED, delegate_to_teams: true }
  const pending = await tlItem()
  check("T2 POS · once delegated, that team's lead gets ONE item, one call to action, linking to the page they can open — pending", pending.length === 1 && pending[0].key === "closing_gift_policy_my_team" && pending[0].done === false && pending[0].href === "/dashboard/settings/closing-gift", pending)
  T("brokerage_settings")[0].settings.closing_gift_policy = { ...BUDGETED, delegate_to_teams: true, teams: { [TEAM1]: { ...BUDGETED, per_gift_usd: 30 } } }
  const done = await tlItem()
  check("T2 · …and done once their team's own entry is chosen", done.length === 1 && done[0].done === true, done)
  // 3c — the receipt file
  fresh({ policy: BUDGETED, connected: false })
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  const file = { name: "receipt.pdf", type: "application/pdf", bytes: new Uint8Array([37, 80, 68, 70]) }
  // The writer is HANDED IN by the upload door (the handoff module no longer imports the document pipeline — see the WIRING
  // check below). The proof hands the same counted stand-in the stub module above would have supplied.
  const store = async (_s: unknown, i: any) => G.__N.storeDoc(i)
  const offDeal = await quiet(() => h.uploadClosingGiftReceipt(G.__N.mem, { userId: U_APPROVER, brokerageId: B1, userType: "agent" }, { transactionId: TX1, file }, store))
  check("T3 NEG · a seat that does not work this deal cannot upload a receipt — the writer is never reached", !offDeal.ok && G.__N.stored.length === 0, offDeal)
  const tcOffDeal = await quiet(() => h.uploadClosingGiftReceipt(G.__N.mem, { userId: U_TC, brokerageId: B1, userType: "tc" }, { transactionId: TX2, file }, store))
  check("T3 NEG (OC-5) · the TC on a deal NOT assigned to it cannot upload a receipt there — refused in words, the writer is never reached", !tcOffDeal.ok && /not assigned to you/.test(String(tcOffDeal.error)) && G.__N.stored.length === 0, tcOffDeal)
  const up = await quiet(() => h.uploadClosingGiftReceipt(G.__N.mem, { userId: U_TC, brokerageId: B1, userType: "tc" }, { transactionId: TX1, file }, store))
  const handed = G.__N.stored[0] ?? {}
  check("T3 POS · the deal's TC uploads the receipt through THE ONE deal-document writer (storeDealDocument): type closing_gift_receipt, this deal, no bucket/path from the caller",
    up.ok && G.__N.stored.length === 1 && handed.documentType === "closing_gift_receipt" && handed.transactionId === TX1 && handed.brokerageId === B1 && !("bucket" in handed) && !("path" in handed), { up, handed: { ...handed, file: undefined } })
  const withFile = await rec(58, { receiptRef: "", receiptDocumentId: up.ok ? up.documentId : null })
  check("T3 POS · the attested purchase carries the receipt FILE (document id) as its evidence; booked once", withFile.ok && withFile.outcome === "booked" && new RegExp(up.ok ? up.documentId : "x").test(T("client_gifts")[0]?.delivery_notes ?? "") && T("business_expenses").length === 1, withFile)
  fresh({ policy: BUDGETED, connected: false, extra: { documents: [{ id: u("3", 9), brokerage_id: B1, transaction_id: TX2, document_type: "closing_gift_receipt" }] } })
  await quiet(() => h.requestPolicyGiftOrder(G.__N.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t" }))
  const wrongDoc = await rec(58, { receiptRef: "", receiptDocumentId: u("3", 9) })
  check("T3 NEG · a receipt file from ANOTHER deal is refused — nothing booked; the text reference remains the fallback", !wrongDoc.ok && T("business_expenses").length === 0 && (await rec(58, { receiptRef: "HCB-77" })).ok && T("business_expenses").length === 1, wrongDoc)
  const route = stripComments(raw("app/api/transactions/[transactionId]/upload-document/route.ts")), lib = stripComments(raw("lib/gifting/closing-gift-handoff.ts"))
  check("T3 · the receipt rides the deal page's EXISTING upload route (after its size gate), and this lane holds no second uploader (no .storage call)",
    /checkUpload\([\s\S]*closing_gift_receipt[\s\S]*uploadClosingGiftReceipt\(/.test(route) && !/\.storage\b/.test(lib) && /storeDealDocument\(/.test(lib))
  check("T3 WIRING · the route hands uploadClosingGiftReceipt THE ONE writer it imported from lib/documents/deal-document-store, and the handoff module imports no document pipeline of its own (it is reached from every milestone)",
    /import\("@\/lib\/documents\/deal-document-store"\)[\s\S]{0,400}uploadClosingGiftReceipt\([\s\S]{0,500},\s*storeDealDocument\)/.test(route)
      && !/(?:from\s+|import\()\s*["']@\/lib\/documents\/(?:deal-document-store|upload-document|scan-uploaded-document)["']/.test(blankTypeImports(lib)))
}

/** A type-position `typeof import("…")` and an `import type` statement load nothing at run time and are not import edges; blank them before scanning for imports. */
function blankTypeImports(code: string): string { return code.replace(/typeof\s+import\(\s*["'][^"']+["']\s*\)/g, "typeof _").replace(/^import\s+type\s[^\n]*$/gm, "") }

async function main() {
  console.log(`wave157-n-guard — ROOT=${ROOT}`)
  for (const [name, fn] of [["§A", sectionA], ["§B", sectionB], ["§C", sectionC], ["§D", sectionD], ["§E", sectionE], ["§F", sectionF], ["§G", sectionG], ["§H", sectionH], ["§R", sectionR], ["§S", sectionS], ["§T", sectionT], ["§Z", sectionZ]] as Array<[string, () => Promise<void>]>) {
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
