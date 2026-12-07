#!/usr/bin/env tsx
/**
 * scripts/wave158-m-guard.ts — wave 158, lane 158M: "finish all blindspots and open wave issues" (W157 §9, appendix C, appendix F).
 * Prints WAVE158_M_PASS. RED AT BASE: W158M_ROOT=<pre-wave tree> loads that tree's modules and documents.
 *
 * DRIVEN on scripts/in-memory-supabase.ts (SIMULATED — no database, no provider, no charge, no send) against the REAL modules:
 *   lib/gifting/closing-gift-handoff.ts, app/actions/closing-gift-policy.ts, lib/buyer-broker/gate.ts, lib/idxbroker-client.ts,
 *   lib/kernel/action-ledger.ts, lib/errors/error-classifier.ts, lib/gifting/gift-provider.ts (the REAL transport, in §T50).
 * COUNTED STUBS: the gift provider transport (except §T50's real one), the session seam, the e-mail sender (handed in as a dep),
 *   the IDX HTTP request (the client's own private `request`, overridden on the instance).
 *
 *   §T47/T48 initials — no real e-sign adapter reports initial-field counts; the completion reads them only from the provider; a
 *            positive control proves the finder sees a count. The driven decision path is lane 157O.1's §L (test:wave157-o1).
 *   §T49     the manual closing reminder lands ONCE when the walkthrough is scheduled; unset policy → nothing.
 *   §T50     a paid gift needs settings + budget + provider + receipt; the REAL transport (no connected provider) → held, nothing charged.
 *   §T51/#13 no duplicate charge or refund: one refund key per gift (deal-cancel + webhook cancel = ONE refund line); a refused first
 *            booking is re-booked once under the same key; held for review when the outcome is unknown, the loop stopped, or a
 *            hand-booked line may already be it; another tenant writes nothing; the cron runs the sweep.
 *   §#9      the buyer's cancel request is acknowledged to the buyer (sent / not sent, receipt recorded), the agreement unchanged.
 *   §#7      IDX: every unrecognised payload shape is `unavailable` (never "no activity"), the documented shape is read.
 *   §C8/C9   one receipt per gift decline; the stale closing_soon approval path is gone from code (tombstone stays, stripped scan).
 *   §#22     the status-code rules: digits count only standing alone (old-pattern controls).
 *   §#18     the resumable chain runner's own guard (scripts/guard-chain-resume-guard.ts).
 *   §T59     docs/operations/WAVE158-EXCEPTION-LEDGER.md: all 22 items, a valid disposition each, items 2 and 11 NOT RUN.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { blankStrings, stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W158M_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${String(JSON.stringify(detail)).slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000158`
const B1 = u("b", 1), B2 = u("b", 2)
const U_BROKER = u("a", 1), U_AGENT = u("a", 2), U_TC = u("a", 3), U_X = u("a", 7), U_APPROVER = u("a", 8)
const AG_A = u("e", 1), AG_TC = u("e", 2), AG_X = u("e", 3)
/** The TC's transaction_coordinators row — what transactions.coordinator_id names (it FKs that table; never an agents.id or a users.id). */
const TCR = u("4", 1)
const C1 = u("c", 1), C2 = u("c", 2), C_X = u("c", 3)
const TX1 = u("d", 1), TX_X = u("d", 3)
const V1 = u("f", 1)
const L1 = u("1", 1), TEAM1 = u("5", 1)
const BBA1 = u("6", 1), BBA_X = u("6", 2)

// ── seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__M = { mem: null as MemClient | null, seat: null as any, provider: null as any, realProvider: false, realProviderUrl: pathToFileURL(join(ROOT, "lib/gifting/gift-provider.ts")).href }
const freshProvider = (connected: boolean) => ({ connected, placed: [] as Row[], place: 0, find: 0, cancel: 0 })
G.__M.giftProviderFor = async (_v: any) => {
  const P = G.__M.provider
  if (!P?.connected) return null
  return {
    name: "stub",
    placeOrder: async (req: any) => { P.place++; const o = { key: req.idempotencyKey, ref: `ord_${P.placed.length + 1}`, cost: Math.min(req.maxAmountUsd, 61.5) }; P.placed.push(o); return { status: "ordered", orderRef: o.ref, actualCostUsd: o.cost, estimatedDelivery: req.deliverBy } },
    findOrder: async (a: any) => { P.find++; const hit = P.placed.find((o: Row) => o.key === a.idempotencyKey); return hit ? { found: true, orderRef: hit.ref, actualCostUsd: hit.cost, status: "ordered" } : { found: false } },
    cancelOrder: async (a: any) => { P.cancel++; return { cancelled: true, refundedUsd: P.placed.find((o: Row) => o.ref === a.orderRef)?.cost ?? 0 } },
  }
}
G.__M.acting = () => {
  const s = G.__M.seat
  if (!s) return { ok: false, error: "Not authenticated" }
  return { ok: true, userId: s.userId, agentId: null, brokerageId: s.brokerageId, userType: s.userType, isImpersonating: false, impersonatorUserId: null, actorUserId: s.userId, readOnly: false, db: G.__M.mem }
}
const PROVIDER_STUB = "export const giftProviderFor = async (v) => globalThis.__M.realProvider ? (await import(globalThis.__M.realProviderUrl)).giftProviderFor(v) : globalThis.__M.giftProviderFor(v)"
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__M.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__M.mem }",
  "@/lib/gifting/gift-provider": PROVIDER_STUB,
  "@/app/actions/ai-client-gifting": "export const aiRecommendGift = async () => ({ success: true, recommendations: [] }); export const createGiftOrder = async () => { throw new Error('legacy door must not be reached') }; export const aiGenerateThankYouNote = async () => ({ note: '' })",
  "@/lib/platform/acting-context": "export const resolveActingContext = async () => globalThis.__M.acting(); export const resolveWriteContext = async () => globalThis.__M.acting()",
  "@/lib/kernel/manager-signals": "export async function publishManagerSignal(){ return { ok: true } }",
  "@/lib/kernel/lifecycle": "export async function transitionLifecycle(){ return { ok: true } }",
  "@/lib/kernel/transactions": "export async function emitTransactionEvent(){ return { ok: true } }",
  "@/lib/documents/deal-document-store": "export async function storeDealDocument(){ return { ok: false, error: 'not in this guard' } }",
  "@/lib/connections/resolve-scoped": "export async function resolveScopedConnection(){ return null }",
  "@/lib/agentic-os/connector-gateway": "export async function callConnector(){ throw new Error('no connector call in this guard') }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (/\/gift-provider(\.ts)?$/.test(spec) && String(ctx?.parentURL ?? "").includes("/lib/gifting/")) return { url: dataUrl(PROVIDER_STUB), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async (fn: () => Promise<any>): Promise<any> => { const w = console.warn, e = console.error, l = console.log; console.warn = () => {}; console.error = () => {}; console.log = () => {}; try { return await fn() } finally { console.warn = w; console.error = e; console.log = l } }

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────
const ymd = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10)
const nowIso = () => new Date().toISOString()
function world(extra: Record<string, Row[]> = {}): MemClient {
  return memSupabase({
    brokerages: [{ id: B1, plan_tier: "brokerage" }, { id: B2, plan_tier: "brokerage" }],
    users: [
      { id: U_BROKER, brokerage_id: B1, user_type: "broker", location_id: null }, { id: U_AGENT, brokerage_id: B1, user_type: "agent", location_id: null },
      { id: U_TC, brokerage_id: B1, user_type: "tc", location_id: null }, { id: U_APPROVER, brokerage_id: B1, user_type: "agent", location_id: null },
      { id: U_X, brokerage_id: B2, user_type: "broker", location_id: null },
    ],
    agents: [{ id: AG_A, user_id: U_AGENT, brokerage_id: B1, location_id: L1, team_id: TEAM1 }, { id: AG_TC, user_id: U_TC, brokerage_id: B1, location_id: null, team_id: null }, { id: AG_X, user_id: U_X, brokerage_id: B2, location_id: null, team_id: null }],
    locations: [{ id: L1, brokerage_id: B1, name: "North" }], teams: [{ id: TEAM1, brokerage_id: B1, name: "Rivera Group", team_lead_id: null, deleted_at: null }],
    user_role_assignments: [], transaction_milestones: [],
    contacts: [
      { id: C1, brokerage_id: B1, first_name: "Dana", last_name: "Rivera", email: "dana@example.test", mailing_address: "12 Elm St", mailing_city: "Austin", mailing_state: "TX", mailing_zip: "78701", mailing_address_verified: true, direct_mail_opt_out: false, opt_out_channels: [], tags: [], deleted_at: null },
      { id: C2, brokerage_id: B1, first_name: "Sam", last_name: "Okafor", email: null, deleted_at: null },
      { id: C_X, brokerage_id: B2, first_name: "Xena", last_name: "Other", email: "xena@example.test", deleted_at: null },
    ],
    transactions: [
      { id: TX1, brokerage_id: B1, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, lost_at: null, close_date: ymd(10), contact_id: C1, buyer_contact_id: C1, deal_type: "buyer", agent_id: AG_A, coordinator_id: TCR, property_address: "500 Lake Dr", created_at: nowIso() },
      { id: TX_X, brokerage_id: B2, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null, close_date: ymd(9), contact_id: C_X, deal_type: "buyer", agent_id: AG_X, created_at: nowIso() },
    ],
    transaction_title_escrow: [],
    // "The deal's TC" is the user_id of the ACTIVE transaction_coordinators row TX1 names, crossed by the ONE coordinator crossing
    // (lib/auth/agent-work-oversight.ts resolveDealCoordinatorUserIds, asked by lib/kernel/deal-save-huddle.ts
    // resolveTransactionTeamUsers). This world used to seed the TC's agents.id in the column.
    transaction_coordinators: [{ id: TCR, brokerage_id: B1, user_id: U_TC, is_active: true }], transaction_assignments: [],
    gift_vendors: [{ id: V1, brokerage_id: B1, agent_id: AG_A, name: "Hill Country Baskets", category: "baskets", is_active: true }],
    buyer_broker_agreements: [
      { id: BBA1, brokerage_id: B1, buyer_contact_id: C1, agent_id: AG_A, status: "active" },
      { id: BBA_X, brokerage_id: B2, buyer_contact_id: C_X, agent_id: AG_X, status: "active" },
    ],
    documents: [], brokerage_settings: [], tenant_policy_versions: [], client_gifts: [], transaction_tasks: [], tasks: [], business_expenses: [],
    agent_action_ledger: [], vendor_usage_tracking: [], notifications: [], activities: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
}
const BUDGETED = { mode: "budgeted_provider", provider_vendor_id: V1, payment_source: "brokerage card on file with the vendor", per_gift_usd: 75, period: "month", period_cap_usd: 500, approval_mode: "standing_within_budget", approver_user_id: U_APPROVER, payor: "brokerage", lead_time_days: 3, eligible_occasions: ["closing"] }
const MANUAL = { mode: "manual" }
function fresh(o: { policy?: Record<string, unknown> | null; connected?: boolean; extra?: Record<string, Row[]> } = {}) {
  G.__M.mem = world(o.extra ?? {})
  if (o.policy) (G.__M.mem as MemClient).tables.brokerage_settings.push({ id: u("9", 1), brokerage_id: B1, settings: { closing_gift_policy: o.policy }, updated_at: nowIso() })
  G.__M.provider = freshProvider(o.connected !== false)
  G.__M.realProvider = false
  G.__M.seat = null
}
const T = (t: string): Row[] => (G.__M.mem as MemClient).tables[t] ?? []
/** Make the NEXT n business_expenses inserts refuse (an RLS-shaped refusal that RESOLVES, as supabase-js does). */
function refuseExpenseInserts(n: number) {
  const db = G.__M.mem as any
  const orig = db.from.bind(db)
  let left = n
  db.from = (t: string) => {
    const q = orig(t)
    if (t !== "business_expenses") return q
    const ins = q.insert.bind(q)
    q.insert = (...args: any[]) => {
      if (left <= 0) return ins(...args)
      left--
      const res = { data: null, error: { message: "new row violates row-level security policy (simulated)", code: "42501" } }
      const thenable: any = { select: () => thenable, single: () => thenable, maybeSingle: () => thenable, then: (r: any, j: any) => Promise.resolve(res).then(r, j) }
      return thenable
    }
    return q
  }
}
const giftId0 = () => String(T("client_gifts")[0]?.id ?? "")
const refunds = () => T("business_expenses").filter((e) => Number(e.amount) < 0)
const charges = () => T("business_expenses").filter((e) => Number(e.amount) > 0)

async function guarded(name: string, fn: () => Promise<void>) {
  try { await fn() } catch (e) { check(`${name} — the section ran (it threw: ${(e as Error)?.message?.slice(0, 200) ?? e})`, false) }
}

// ═══ §T47/T48 ═════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionInitials() {
  section("§T47/T48 · initials are proven by the e-sign provider or the packet holds (W157 §9 #6)")
  const ADAPTERS = ["authentisign", "brokermint", "docusign", "dotloop", "formsimplicity", "skyslope"].map((n) => `lib/integrations/providers/${n}-provider.ts`)
  const finder = (src: string) => /\binitials(Required|Completed)\s*[:=]/.test(blankStrings(stripComments(src)))
  check("T47/T48 POSITIVE CONTROL · the finder recognises an adapter that DOES report counts (`initialsRequired: 2`)", finder("const s = { email, initialsRequired: 2, initialsCompleted: 2 }") && !finder("// initialsRequired: 2 (a comment)"))
  const present = ADAPTERS.filter((f) => raw(f).length > 0)
  check("T48 · all 6 real e-sign / transaction adapters exist", present.length === 6, present)
  const reporting = present.filter((f) => finder(raw(f)))
  check("T48 · NONE of the 6 real adapters reports initial-field counts → every real completion is `signatures_only` and HOLDS (no initials invented)", reporting.length === 0, reporting)
  const iface = code("lib/integrations/providers/transaction-provider.interface.ts")
  check("T47 · the provider contract carries the counts as OPTIONAL (absence is unattested, never zero)", /initialsRequired\?\s*:\s*number/.test(iface) && /initialsCompleted\?\s*:\s*number/.test(iface))
  const comp = code("lib/esign/addendum-signature-request.ts")
  check("T47 · the completion reads initials ONLY from the provider's own count (typeof number) and records `signatures_only` otherwise",
    /typeof s\.initialsRequired === "number"/.test(comp) && /initials_attestation:\s*"signatures_only"/.test(comp))
  check("T47/T48 · the driven decision path (allow on attested counts, hold on signatures only) is lane 157O.1's §L in test:wave157-o1 (still present)",
    /§L AN APPROVED, FULLY E-SIGNED ADDENDUM CAN PASS/.test(raw("scripts/wave157-o1-guard.ts")) && /the e-sign provider confirmed signatures but not initials — a reviewer confirms the initials/.test(raw("scripts/wave157-o1-guard.ts")))
}

// ═══ §T49 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionT49() {
  section("§T49 · the manual closing reminder lands when the walkthrough is scheduled")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  fresh({ policy: MANUAL })
  const r1 = await quiet(() => h.onFinalWalkthroughScheduled(G.__M.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  const tasks = () => T("transaction_tasks").filter((t) => t.transaction_id === TX1 && t.category === "closing_gift")
  check("T49 POSITIVE · manual policy + walkthrough scheduled → ONE named task on the deal, assigned to the deal's TC, due the day before closing",
    r1?.outcome === "manual_task" && tasks().length === 1 && /Arrange closing gift for Dana Rivera/.test(tasks()[0]?.title ?? "") && tasks()[0]?.assigned_user_id === U_TC && tasks()[0]?.due_date === ymd(9), { r1, t: tasks() })
  await quiet(() => h.onFinalWalkthroughScheduled(G.__M.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(9), actorUserId: U_AGENT }))
  check("T49 NEGATIVE · a rescheduled walkthrough updates the SAME task (still one), nothing ordered or charged", tasks().length === 1 && G.__M.provider.place === 0 && T("business_expenses").length === 0, tasks().length)
  fresh({ policy: MANUAL, extra: { transaction_coordinators: [{ id: TCR, brokerage_id: B1, user_id: U_TC, is_active: false }] } })
  await quiet(() => h.onFinalWalkthroughScheduled(G.__M.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  check("T49 NEGATIVE (wave 159) · an INACTIVE coordinator row receives nothing — the reminder is still created and goes to the deal's agent",
    tasks().length === 1 && tasks()[0]?.assigned_user_id === U_AGENT, tasks())
  fresh({ policy: MANUAL })
  for (const t of T("transactions")) if (t.id === TX1) t.coordinator_id = AG_TC
  await quiet(() => h.onFinalWalkthroughScheduled(G.__M.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  check("T49 NEGATIVE (wave 159) · the TC's agents.id in coordinator_id (what this world used to seed) names no coordinator — never crossed through agents",
    tasks().length === 1 && tasks()[0]?.assigned_user_id === U_AGENT, tasks())
  fresh({})
  const r3 = await quiet(() => h.onFinalWalkthroughScheduled(G.__M.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  check("T49 NEGATIVE · no policy configured → no task, no gift, no provider call", r3?.outcome === "policy_not_configured" && T("transaction_tasks").length === 0 && T("client_gifts").length === 0, r3)
  fresh({ policy: MANUAL })
  const r4 = await quiet(() => h.onFinalWalkthroughScheduled(G.__M.mem, { brokerageId: B2, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_X }))
  check("T49 NEGATIVE (tenant) · another tenant naming this deal → no task written on it", T("transaction_tasks").length === 0, r4)
}

// ═══ §T50 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionT50() {
  section("§T50 · a paid gift requires settings, a budget, a connected provider and a receipt")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  fresh({})
  const a = await quiet(() => h.requestPolicyGiftOrder(G.__M.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t50" }))
  check("T50 NEGATIVE (no settings) · no policy → refused, ZERO provider calls, ZERO charges", a?.outcome === "refused" && G.__M.provider.place === 0 && charges().length === 0, a)
  fresh({ policy: { ...BUDGETED, period_cap_usd: null } })
  const b = await quiet(() => h.requestPolicyGiftOrder(G.__M.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t50" }))
  check("T50 NEGATIVE (no budget) · no period cap → refused policy_incomplete, ZERO provider calls", b?.outcome === "refused" && b?.code === "policy_incomplete" && G.__M.provider.place === 0 && charges().length === 0, b)
  fresh({ policy: BUDGETED })
  G.__M.realProvider = true
  const c = await quiet(() => h.requestPolicyGiftOrder(G.__M.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t50" }))
  check("T50 NEGATIVE (no provider) · the REAL gift transport (lib/gifting/gift-provider.ts — no provider contracted) → held provider_not_connected, nothing charged, a person buys it",
    c?.outcome === "held" && c?.code === "provider_not_connected" && charges().length === 0 && G.__M.provider.place === 0, c)
  fresh({ policy: BUDGETED })
  const d = await quiet(() => h.requestPolicyGiftOrder(G.__M.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t50" }))
  const rec = T("agent_action_ledger").find((r) => r.action === "reputation.closing_gift.provider_order")
  check("T50 POSITIVE · settings + budget + connected provider → ONE order at the provider's price, ONE expense line, a receipt with provider_ref",
    d?.outcome === "ordered" && G.__M.provider.place === 1 && charges().length === 1 && Number(charges()[0].amount) === 61.5 && rec?.status === "executed" && rec?.provider_ref === "ord_1", { d, rec })
}

// ═══ §T51 / #13 ═══════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionT51() {
  section("§T51 / W157 §9 #13 · no duplicate charge, no duplicate refund; a refused booking is re-booked once, never by hand")
  const h = await quiet(() => load("lib/gifting/closing-gift-handoff.ts"))
  // (a) deal cancelled after the order, then the provider's own cancel webhook(s): ONE refund line.
  fresh({ policy: BUDGETED })
  await quiet(() => h.requestPolicyGiftOrder(G.__M.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t51" }))
  T("transactions").find((t) => t.id === TX1)!.status = "lost"
  await quiet(() => h.holdClosingGiftForCancelledDeal(G.__M.mem, { brokerageId: B1, transactionId: TX1, reason: "deal terminated", actorUserId: U_AGENT }))
  check("T51 · the deal-cancel path cancels with the provider once and books ONE refund line", G.__M.provider.cancel === 1 && refunds().length === 1 && Number(refunds()[0]?.amount) === -61.5, refunds())
  await quiet(() => h.recordGiftProviderEvent(G.__M.mem, { brokerageId: B1, orderRef: "ord_1", eventId: "evt_cancel_1", status: "cancelled", refundedUsd: 61.5 }))
  await quiet(() => h.recordGiftProviderEvent(G.__M.mem, { brokerageId: B1, orderRef: "ord_1", eventId: "evt_cancel_2", status: "cancelled", refundedUsd: 61.5 }))
  check("T51 NEGATIVE · the provider's cancel webhook (two distinct deliveries) after the deal-cancel refund books NO second refund — ONE refund line per gift", refunds().length === 1, refunds().map((r) => r.description))
  check("T51 · net expense for the cancelled gift is zero (one charge, one refund)", charges().length === 1 && Math.abs(charges().reduce((s, r) => s + Number(r.amount), 0) + refunds().reduce((s, r) => s + Number(r.amount), 0)) < 0.001)

  // (b) decline paths never charge.
  fresh({ policy: { ...BUDGETED, approval_mode: "review_each" } })
  await quiet(() => h.onFinalWalkthroughScheduled(G.__M.mem, { brokerageId: B1, transactionId: TX1, walkthroughDate: ymd(8), actorUserId: U_AGENT }))
  const pol = await quiet(() => load("app/actions/closing-gift-policy.ts"))
  G.__M.seat = { userId: U_BROKER, brokerageId: B1, userType: "broker" }
  const dec1 = await quiet(() => pol.declineClosingGiftAction({ giftId: giftId0(), reason: "client asked for no gifts" }))
  const dec2 = await quiet(() => pol.declineClosingGiftAction({ giftId: giftId0(), reason: "client asked for no gifts" }))
  const declineRows = T("agent_action_ledger").filter((r) => r.action === "reputation.closing_gift.decline")
  check("T51 / C8 · a declined review item: cancelled, ZERO provider calls, ZERO charges — and ONE decline receipt even when declined twice",
    dec1?.ok === true && T("client_gifts")[0]?.status === "cancelled" && G.__M.provider.place === 0 && charges().length === 0 && declineRows.length === 1, { dec1, dec2, n: declineRows.length })
  check("C8 NEGATIVE · the review-item decline writes no attested-purchase decision row (no second receipt for one decline)", !T("agent_action_ledger").some((r) => String(r.idempotency_key ?? "").startsWith("closing-gift-purchase-declined:")))
  fresh({ policy: BUDGETED, extra: { client_gifts: [{ id: u("g", 9), brokerage_id: B1, transaction_id: TX1, contact_id: C1, agent_id: AG_A, source: "closing_gift_policy", occasion: "closing", status: "purchase_awaiting_approval", actual_cost: 140, vendor_name: "Local shop", delivery_notes: "attested", sent_at: ymd(0), updated_at: nowIso() }] } })
  G.__M.seat = { userId: U_BROKER, brokerageId: B1, userType: "broker" }
  const dec3 = await quiet(() => pol.declineClosingGiftAction({ giftId: u("g", 9), reason: "over budget" }))
  const keys = T("agent_action_ledger").map((r) => String(r.idempotency_key ?? ""))
  check("C8 · a declined over-cap ATTESTED purchase: ONE decision row (closing-gift-purchase-declined), NO review-decline row, nothing booked",
    dec3?.ok === true && keys.filter((k) => k.startsWith("closing-gift-purchase-declined:")).length === 1 && !keys.some((k) => k.startsWith("closing-gift-decline:")) && T("business_expenses").length === 0, { dec3, keys })

  // (c) a REFUSED first booking → said on the task, re-booked once by the sweep under the same key.
  fresh({ policy: BUDGETED })
  refuseExpenseInserts(1)
  const o = await quiet(() => h.requestPolicyGiftOrder(G.__M.mem, { brokerageId: B1, transactionId: TX1, occasion: "closing", trigger: "t51-refused" }))
  const gid = giftId0()
  const key = `closing-gift-expense:${gid}`
  const led = () => T("agent_action_ledger").find((r) => r.idempotency_key === key)
  const task = T("transaction_tasks").find((t) => t.transaction_id === TX1 && t.category === "closing_gift")
  check("#13 · the refused first booking: ordered (one provider call), NO expense line, the ledger key FAILED, and the task says NOT YET BOOKED — re-booked automatically, never by hand",
    o?.outcome === "ordered" && G.__M.provider.place === 1 && charges().length === 0 && led()?.status === "failed" && /NOT YET BOOKED/.test(task?.description ?? "") && /do not book it by hand/.test(task?.description ?? ""), { o, led: led(), d: task?.description })
  if (typeof h.reconcileClosingGiftExpense !== "function" || typeof h.sweepUnbookedClosingGiftExpenses !== "function") {
    check("#13 · reconcileClosingGiftExpense and sweepUnbookedClosingGiftExpenses exist", false, "absent")
    return
  }
  // agent_action_ledger.attempts is `integer NOT NULL DEFAULT 1` on the live table; the in-memory client stamps no defaults.
  for (const row of T("agent_action_ledger")) if (row.attempts == null) row.attempts = 1
  const s1 = await quiet(() => h.sweepUnbookedClosingGiftExpenses(G.__M.mem, {}))
  check("#13 POSITIVE · the sweep re-books it ONCE under the SAME key: one expense line naming the gift, the ledger key executed", s1?.results?.[0]?.outcome === "rebooked" && charges().length === 1 && String(charges()[0].description).includes(`gift ${gid}`) && led()?.status === "executed", { s1, led: led() })
  const s2 = await quiet(() => h.sweepUnbookedClosingGiftExpenses(G.__M.mem, {}))
  const r2 = await quiet(() => h.reconcileClosingGiftExpense(G.__M.mem, { brokerageId: B1, giftId: gid }))
  check("#13 NEGATIVE · sweeping / reconciling again books nothing more (idempotent: still ONE line)", charges().length === 1 && (s2?.results ?? []).length === 0 && r2?.outcome === "already_booked", { s2, r2 })
  const rx = await quiet(() => h.reconcileClosingGiftExpense(G.__M.mem, { brokerageId: B2, giftId: gid }))
  check("#13 NEGATIVE (tenant) · another tenant reconciling this gift → not bookable, nothing written", rx?.outcome === "not_bookable" && charges().length === 1, rx)

  // (d) the held-for-review cases: unknown outcome, a stopped loop, a hand-booked line — nothing booked, ONE review task.
  const seedGift = (status: string, ledger: Row | null, expenses: Row[] = []) => {
    const id = u("g", 1)
    fresh({ policy: BUDGETED, extra: {
      client_gifts: [{ id, brokerage_id: B1, transaction_id: TX1, contact_id: C1, agent_id: AG_A, source: "closing_gift_policy", occasion: "closing", status, actual_cost: 61.5, tracking_number: "ord_9", sent_at: nowIso(), created_at: nowIso(), updated_at: nowIso() }],
      agent_action_ledger: ledger ? [{ id: u("9", 7), brokerage_id: B1, idempotency_key: `closing-gift-expense:${id}`, action: "finance.closing_gift_expense.book", created_at: nowIso(), ...ledger }] : [],
      business_expenses: expenses,
    } })
    return id
  }
  const reviewTasks = () => T("transaction_tasks").filter((t) => t.category === "closing_gift_expense_review")
  let g = seedGift("ordered", { status: "unknown", attempts: 1 })
  let r = await quiet(() => h.reconcileClosingGiftExpense(G.__M.mem, { brokerageId: B1, giftId: g }))
  await quiet(() => h.reconcileClosingGiftExpense(G.__M.mem, { brokerageId: B1, giftId: g }))
  check("#13 NEGATIVE (unknown outcome) · an earlier attempt with NO known outcome → held for review: nothing booked, ONE review task even when run twice", r?.outcome === "held_for_review" && charges().length === 0 && reviewTasks().length === 1, { r, n: reviewTasks().length })
  g = seedGift("ordered", { status: "failed", attempts: 3 })
  r = await quiet(() => h.reconcileClosingGiftExpense(G.__M.mem, { brokerageId: B1, giftId: g }))
  check("#13 NEGATIVE (loop stopped) · a key that failed 3 times → held for a person (lane 158L's loop cap), nothing booked", r?.outcome === "held_for_review" && charges().length === 0 && reviewTasks().length === 1, r)
  g = seedGift("ordered", { status: "failed", attempts: 1 }, [{ id: u("9", 8), brokerage_id: B1, category: "client_gifts", amount: 61.5, description: "Closing gift basket — paid on the office card", expense_date: ymd(0) }])
  r = await quiet(() => h.reconcileClosingGiftExpense(G.__M.mem, { brokerageId: B1, giftId: g }))
  check("#13 NEGATIVE (hand-booked) · a same-amount client-gift line naming no gift (the old 'book it by hand' instruction) → held for review, NOT booked a second time", r?.outcome === "held_for_review" && charges().length === 1 && reviewTasks().length === 1, r)
  g = seedGift("ordered", { status: "failed", attempts: 1 }, [{ id: u("9", 8), brokerage_id: B1, category: "client_gifts", amount: 61.5, description: `Closing gift — vendor order ord_2 (gift ${u("g", 2)}, deal ${TX1})`, expense_date: ymd(0) }])
  r = await quiet(() => h.reconcileClosingGiftExpense(G.__M.mem, { brokerageId: B1, giftId: g }))
  check("#13 POSITIVE CONTROL · a same-amount line that names ANOTHER gift is not mistaken for this one → this gift is re-booked (two lines, two gifts)", r?.outcome === "rebooked" && charges().length === 2 && reviewTasks().length === 0, r)
  g = seedGift("awaiting_approval", null)
  r = await quiet(() => h.reconcileClosingGiftExpense(G.__M.mem, { brokerageId: B1, giftId: g }))
  check("#13 NEGATIVE · a gift that committed no money (awaiting approval) is not bookable — nothing written", r?.outcome === "not_bookable" && T("business_expenses").length === 0, r)

  // (e) THE SWEEP REACHES EVERY GIFT IN THE WINDOW (PR #52 review). Before: one unordered page of `limit` rows, booked gifts set
  // aside only afterwards — a page full of booked gifts hid every unbooked gift outside it, on every run.
  const giftRow = (id: string) => ({ id, brokerage_id: B1, transaction_id: TX1, contact_id: C1, agent_id: AG_A, source: "closing_gift_policy", occasion: "closing", status: "ordered", actual_cost: 61.5, tracking_number: "ord_9", sent_at: nowIso(), created_at: nowIso(), updated_at: nowIso() })
  const keyRow = (n: number, id: string, status: string) => ({ id: u("9", 20 + n), brokerage_id: B1, idempotency_key: `closing-gift-expense:${id}`, action: "finance.closing_gift_expense.book", status, attempts: 1, created_at: nowIso() })
  const BOOKED = [u("a", 1), u("a", 2), u("a", 3)], LATE = u("c", 1)
  const crowded = () => fresh({ policy: BUDGETED, extra: { client_gifts: [...BOOKED, LATE].map(giftRow), agent_action_ledger: [...BOOKED.map((id, i) => keyRow(i, id, "executed")), keyRow(9, LATE, "failed")] } })
  crowded()
  const w1 = await quiet(() => h.sweepUnbookedClosingGiftExpenses(G.__M.mem, { limit: 2 }))
  check("#13 POSITIVE (every page) · three booked gifts fill the first pages of 2; the unbooked gift after them IS reached and re-booked, and the scan says it finished",
    w1?.scanned === 4 && (w1?.results ?? []).length === 1 && w1.results[0]?.outcome === "rebooked" && w1.results[0]?.giftId === LATE && w1.truncated === null && w1.readRefused === null && charges().length === 1, w1)
  crowded()
  const w2 = await quiet(() => h.sweepUnbookedClosingGiftExpenses(G.__M.mem, { limit: 2, maxPages: 1 }))
  check("#13 NEGATIVE CONTROL (one page — the old shape) · the same gifts read as ONE page never reach it: nothing is booked, and the scan SAYS it did not finish (never a clean, empty run)",
    (w2?.results ?? []).length === 0 && charges().length === 0 && typeof w2?.truncated === "string" && /not looked at/.test(w2.truncated), w2)
  const THREE = [u("c", 1), u("c", 2), u("c", 3)]
  fresh({ policy: BUDGETED, extra: { client_gifts: THREE.map(giftRow), agent_action_ledger: THREE.map((id, i) => keyRow(i, id, "failed")) } })
  const w3 = await quiet(() => h.sweepUnbookedClosingGiftExpenses(G.__M.mem, { maxAttempts: 2 }))
  const w4 = await quiet(() => h.sweepUnbookedClosingGiftExpenses(G.__M.mem, { maxAttempts: 2 }))
  check("#13 NEGATIVE (the attempt bound) · three unbooked gifts with a bound of two: two are re-booked and the run says one is waiting; the next run books it and finishes (three lines, three gifts)",
    (w3?.results ?? []).length === 2 && typeof w3?.truncated === "string" && /waiting/.test(w3.truncated) && (w4?.results ?? []).length === 1 && w4.results[0]?.giftId === THREE[2] && w4.truncated === null && charges().length === 3, { w3, w4 })
  const emptyRun = await quiet(async () => { fresh({ policy: BUDGETED }); return h.sweepUnbookedClosingGiftExpenses(G.__M.mem, {}) })
  check("#13 · a window with no gift is a finished scan with nothing to do (scanned 0, not truncated, not refused)", emptyRun?.scanned === 0 && (emptyRun?.results ?? []).length === 0 && emptyRun.truncated === null && emptyRun.readRefused === null, emptyRun)

  const cron = code("app/api/cron/closing-orchestration/route.ts")
  check("#13 WIRING · the closing-orchestration cron runs the sweep and a refused scan is NOT a clean run (stripped source)", /sweepUnbookedClosingGiftExpenses\(/.test(cron) && /giftRefused/.test(cron) && /recordCronFailureAction/.test(cron))
  check("#13 WIRING · a scan a bound ended early is NOT a clean run either: the cron reads `truncated` and records the run as incomplete (stripped source)", /const giftTruncated\s*=\s*giftExpenses\.truncated !== null/.test(cron) && /giftRefused \|\| giftTruncated/.test(cron) && /did not finish/.test(cron))
  const hc = code("lib/gifting/closing-gift-handoff.ts")
  check("#13 · the old 'book it on the account's expenses by hand' instruction is gone (stripped source; control: the new wording is found)", !/book it on the account's expenses by hand/.test(hc) && /do not book it by hand/.test(hc))
  check("T51 · both refund paths share ONE key per gift (closing-gift-refund:${g.id}) and none carries an event / path suffix", (hc.match(/closing-gift-refund:\$\{g\.id\}`/g) ?? []).length === 2 && !/closing-gift-refund:\$\{g\.id\}:/.test(hc))
}

// ═══ §#9 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionBuyerCancel() {
  section("§#9 · the buyer's own cancel request is acknowledged to the buyer; the agreement is never cancelled by it")
  const gate = await quiet(() => load("lib/buyer-broker/gate.ts"))
  fresh({})
  const sent: any[] = []
  const sendOk = async (m: any) => { sent.push(m); return { success: true, messageId: "msg_1" } }
  const r1 = await quiet(() => gate.recordBuyerAgreementCancelRequest(G.__M.mem, { brokerageId: B1, contactId: C1, requesterUserId: U_AGENT, agreementId: BBA1, reason: "We are moving out of state" }, { sendEmail: sendOk }))
  const act = T("activities").find((a) => a.id === r1?.requestId)
  check("#9 POSITIVE · the buyer gets ONE transactional e-mail through the governed sender (their own address, ledger cycle per request)",
    r1?.ok === true && r1?.consumerNotice?.status === "sent" && sent.length === 1 && sent[0].to === "dana@example.test" && sent[0].channelPurpose === "transactional" && sent[0].ledger?.cycle === `bba_cancel_request_ack:${r1.requestId}`, { r1, sent })
  check("#9 · the notice receipt is recorded on the request's own activity row", r1?.consumerNotice?.receiptRecorded === true && act?.metadata?.consumer_notice?.status === "sent", act?.metadata)
  check("#9 NEGATIVE · the agreement status is UNCHANGED (a request is not a cancellation)", T("buyer_broker_agreements").find((b) => b.id === BBA1)?.status === "active")
  check("#9 · the agent and oversight are still told in-app (the broker side unchanged)", (r1?.notified ?? 0) >= 1 && T("notifications").length >= 1)
  const again = await quiet(() => gate.recordBuyerAgreementCancelRequest(G.__M.mem, { brokerageId: B1, contactId: C1, requesterUserId: U_AGENT, agreementId: BBA1, reason: "We are moving out of state" }, { sendEmail: sendOk }))
  check("#9 NEGATIVE · asking again while the request is open sends nothing more", again?.existing === true && sent.length === 1, again)
  const refused = await quiet(() => gate.recordBuyerAgreementCancelRequest(G.__M.mem, { brokerageId: B1, contactId: C_X, requesterUserId: U_X, agreementId: BBA_X, reason: "cross-tenant attempt" }, { sendEmail: sendOk }))
  check("#9 NEGATIVE (tenant) · another tenant's agreement named under this tenant → refused, nothing sent", refused?.ok === false && sent.length === 1, refused)
  fresh({ extra: { buyer_broker_agreements: [{ id: BBA1, brokerage_id: B1, buyer_contact_id: C2, agent_id: AG_A, status: "active" }] } })
  const noMail = await quiet(() => gate.recordBuyerAgreementCancelRequest(G.__M.mem, { brokerageId: B1, contactId: C2, requesterUserId: U_AGENT, agreementId: BBA1, reason: "Changing plans entirely" }, { sendEmail: sendOk }))
  check("#9 NEGATIVE · no e-mail on file → not_sent WITH the reason, still recorded on the row (never claimed sent)", noMail?.consumerNotice?.status === "not_sent" && /no e-mail address/.test(noMail?.consumerNotice?.reason ?? "") && noMail?.consumerNotice?.receiptRecorded === true && sent.length === 1, noMail?.consumerNotice)
  fresh({})
  const held = await quiet(() => gate.recordBuyerAgreementCancelRequest(G.__M.mem, { brokerageId: B1, contactId: C1, requesterUserId: U_AGENT, agreementId: BBA1, reason: "Changing plans entirely" }, { sendEmail: async () => ({ success: false, error: "suppressed: the address bounced" }) }))
  check("#9 NEGATIVE · the governed sender refuses (suppression / consent) → not_sent with ITS reason, the request still stands", held?.ok === true && held?.consumerNotice?.status === "not_sent" && /suppressed/.test(held?.consumerNotice?.reason ?? ""), held?.consumerNotice)
}

// ═══ §#7 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionIdx() {
  section("§#7 · IDX saved-property payloads: an unrecognised shape is `unavailable`, never \"no activity\" (contract test, no live call)")
  const m = await quiet(() => load("lib/idxbroker-client.ts"))
  const run = async (lead: any, saved: any) => {
    const c = new m.IDXBrokerClient("test-key") as any
    c.request = async (path: string) => path.startsWith("/leads/lead") ? lead : saved
    return quiet(() => c.fetchLeadActivity("dana@example.test"))
  }
  const ok = (data: any, status = 200) => ({ ok: true, data, status, error: null })
  const good = await run(ok([{ id: "L1" }]), ok([{ id: "S1", propertyName: "Fav", property: { idxID: "a001", listingID: "MLS1" }, created: "2026-11-01 10:00:00" }]))
  check("#7 POSITIVE CONTROL · the documented shape is read: one saved listing, its MLS id, timed by its own `created`", good?.status === "ok" && good.items.length === 1 && good.items[0].mlsID === "MLS1" && good.items[0].timestamp === "2026-11-01 10:00:00", good)
  const shapes: Array<[string, any, any]> = [
    ["a string lead body", ok("<html>maintenance</html>"), ok([])],
    ["a lead array of non-objects", ok([1, 2]), ok([])],
    ["a lead with no id", ok([{ email: "dana@example.test" }]), ok([])],
    ["a saved row with neither id nor property", ok([{ id: "L1" }]), ok([{ propertyName: "x" }])],
    ["a saved body that is a number", ok([{ id: "L1" }]), ok(42)],
  ]
  for (const [label, lead, saved] of shapes) {
    const r = await run(lead, saved)
    check(`#7 NEGATIVE · ${label} → unavailable WITH a reason (held for a retry), never ok/empty`, r?.status === "unavailable" && typeof r.error === "string" && r.error.length > 0, r)
  }
  const shared = await run(ok([{ id: "L1" }, { id: "L2" }]), ok([]))
  check("#7 NEGATIVE · two leads share the email → refused (a shared address names no one person)", shared?.status === "refused", shared)
}

// ═══ §C9 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC9() {
  section("§C9 · the stale closing_soon approval path is gone from code — the tombstone stays (stripped scan, positive control)")
  const f = "lib/kernel/approval-tiers.ts"
  const r = raw(f), c = code(f)
  const needle = /orchestrator_event:transaction\.closing_soon/
  check("C9 POSITIVE CONTROL · the raw file still names the path (the tombstone the doctrine requires)", needle.test(r))
  check("C9 · stripped of comments, no code in approval-tiers.ts names `orchestrator_event:transaction.closing_soon` (no stale OWNER_HELD / approval row)", !needle.test(c))
  const orch = code("lib/orchestrator/internal.ts")
  check("C9 · the orchestrator registers no `transaction.closing_soon` gift consumer in code (stripped)", !/["']transaction\.closing_soon["']\s*:/.test(orch))
}

// ═══ §#22 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function section22() {
  section("§#22 · status codes count only standing alone (the W157 classifier fixes are on this tree)")
  const led = await quiet(() => load("lib/kernel/action-ledger.ts"))
  const OLD_TIMEOUT = /timed?[\s-]?out|ETIMEDOUT|ESOCKETTIMEDOUT|ECONNRESET|AbortError|aborted|socket hang up|504|gateway timeout/i
  const idMsg = "No suggestion 3f504a12-9c1e-4b7a-8d2e-000000000001 is visible to you"
  check("#22 OLD-PATTERN CONTROL · the old ledger rule misread an id containing 504 as a timeout", OLD_TIMEOUT.test(idMsg))
  check("#22 · isTimeoutLike: 'HTTP 504' and '(504)' are timeouts; an id containing 504, 'job 1504' and '5040' are NOT",
    led.isTimeoutLike("HTTP 504 Gateway") && led.isTimeoutLike("upstream (504)") && !led.isTimeoutLike(idMsg) && !led.isTimeoutLike("job 1504 of 5040"))
  const ec = await quiet(() => load("lib/errors/error-classifier.ts"))
  const auth = ec.classifyError("HTTP 403 forbidden", "sync")
  const quoted = ec.classifyError("could not save contact 3f403a12-9c1e-4b7a-8d2e-000000000001", "sync")
  check("#22 · classifyError: a real 403 is never retried; a message that merely QUOTES an id containing 403 is not an auth failure (retryable)", auth?.isRetryable === false && quoted?.isRetryable === true, { auth, quoted })
  check("#22 OLD-PATTERN CONTROL · the old includes('403') rule would have matched that id", "could not save contact 3f403a12".includes("403"))
  const pp = code("lib/lead-pipeline/pooled-pull.ts")
  check("#22 · pooled-pull's quota rule bounds 402/429 by letters AND digits (stripped source)", /\(\?<!\[0-9a-z\]\)\(\?:402\|429\)\(\?!\[0-9a-z\]\)/.test(pp) && !/\(\?:\^\|\[\^\\d\]\)\(\?:402\|429\)/.test(pp))
  const census = raw("lib/remotion/render-failure-census.ts")
  check("#22 · the render-failure census SQL uses PostgreSQL word boundaries for 504 / 429 (no bare digits)", /\\\\y504\\\\y/.test(census) && /\\\\y429\\\\y/.test(census) && !/\|504\|/.test(census))
  check("#22 · the shared figure-absence finder exists (run-random absence guards)", existsSync(join(ROOT, "scripts/figure-absence.ts")))
}

// ═══ §#18 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function section18() {
  section("§#18 · the full chain is restartable at a named step with every exit recorded (scripts/guard-chain-resume.ts)")
  const f = join(ROOT, "scripts/guard-chain-resume-guard.ts")
  if (!existsSync(f)) { check("#18 · scripts/guard-chain-resume-guard.ts exists", false, "absent"); return }
  const g = await import(pathToFileURL(f).href)
  const r = await g.runGuardChainResumeChecks(ROOT)
  for (const l of r.lines) check(l.replace(/^(PASS|FAIL) /, ""), l.startsWith("PASS"))
}

// ═══ §T59 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionT59() {
  section("§T59 · the W157 gap ledger has an exact disposition and a negative proof for every item")
  const doc = raw("docs/operations/WAVE158-EXCEPTION-LEDGER.md")
  check("T59 · docs/operations/WAVE158-EXCEPTION-LEDGER.md exists", doc.length > 0)
  if (!doc) return
  const DISPOSITIONS = /\b(closed|owner-held|intentional no-action|NOT RUN|partly closed — follow-up in progress)\b/
  const rows = new Map<number, string>()
  for (const line of doc.split("\n")) { const m = /^\|\s*#(\d{1,2})\s*\|/.exec(line); if (m) rows.set(Number(m[1]), line) }
  const missing = Array.from({ length: 22 }, (_, i) => i + 1).filter((n) => !rows.has(n))
  check("T59 · all 22 W157 items have a summary row", missing.length === 0, missing)
  const bad = [...rows].filter(([, l]) => !DISPOSITIONS.test(l) || !/\bP[012]\b/.test(l)).map(([n]) => n)
  check("T59 · every row carries a priority (P0/P1/P2) and one of the allowed dispositions", bad.length === 0, bad)
  check("T59 NEGATIVE · items 2 and 11 say NOT RUN (never 'passed')", /NOT RUN/.test(rows.get(2) ?? "") && /NOT RUN/.test(rows.get(11) ?? "") && !/\bpassed\b/i.test(`${rows.get(2)}${rows.get(11)}`))
  const closedNoSha = [...rows].filter(([, l]) => /\|\s*closed\b/.test(l) && !/\b[0-9a-f]{9}\b/.test(l)).map(([n]) => n)
  check("T59 · every `closed` row names an exact code SHA", closedNoSha.length === 0, closedNoSha)
  check("T59 · items 3 / 15 carry the owner-held provider-deletion sentence verbatim", doc.includes("provider-side deletion of a revoked voice is NOT implemented (no endpoint verified); revocation writes a task for a person"))
  // The RULE, not a waypoint (CLAUDE.md §2): which word rows 4 and 16 may carry is DERIVED from the tree. While any of the three
  // net-sheet surfaces is off the one calculator the rows must say "partly closed"; once all three call it they must say "closed".
  // (This check first pinned the literal "partly closed — follow-up in progress", so it could only pass while the follow-up was unfinished.)
  const NET_SURFACES = ["app/dashboard/listings/[id]/cma/tabs/net-sheet-tab.tsx", "app/actions/seller-cma.ts", "app/components/portal/NetSheetCalculator.tsx"]
  const callsProducer = (src: string) => /\bbuildSellerNetOptions\s*\(/.test(blankStrings(stripComments(src)))
  check("T59 POSITIVE CONTROL · the surface finder sees a call to the one calculator and not a comment or a string naming it",
    callsProducer("const s = buildSellerNetOptions({ prices })") && !callsProducer("// buildSellerNetOptions({})\nconst t = \"buildSellerNetOptions(\"") )
  const offCalculator = NET_SURFACES.filter((f) => !callsProducer(raw(f)))
  const word = (n: number) => (/\|\s*closed\b/.test(rows.get(n) ?? "") ? "closed" : /partly closed — follow-up in progress/.test(rows.get(n) ?? "") ? "partly" : "other")
  const want = offCalculator.length === 0 ? "closed" : "partly"
  check(`T59 · items 4 / 16 say "${want === "closed" ? "closed" : "partly closed — follow-up in progress"}" because ${offCalculator.length === 0 ? "all three net-sheet surfaces call the one calculator" : `${offCalculator.length} net-sheet surface(s) are still off the one calculator`}, and the three surfaces are named`,
    word(4) === want && word(16) === want && /seller-cma\.ts/.test(doc) && /net-sheet/i.test(doc) && /portal calculator/i.test(doc), { offCalculator, row4: word(4), row16: word(16) })
  const blocks = [...doc.matchAll(/^### #(\d{1,2})\b[\s\S]*?(?=^### #|$(?![\s\S]))/gm)].map((m) => [Number(m[1]), m[0]] as [number, string])
  const noDecision = blocks.filter(([, b]) => !/Owner decision needed:/i.test(b) || !/Root cause:/i.test(b) || !/User consequence:/i.test(b)).map(([n]) => n)
  check("T59 · every item block states root cause, user consequence and the owner decision needed", blocks.length >= 22 && noDecision.length === 0, { blocks: blocks.length, noDecision })
  const closedBlocks = blocks.filter(([n]) => /\|\s*closed\b/.test(rows.get(n) ?? ""))
  const thin = closedBlocks.filter(([, b]) => !/Positive proof:/i.test(b) || !/Adversarial proof:/i.test(b) || !/Tenant \/ role:/i.test(b) || !/Receipt:/i.test(b) || !/External dependency:/i.test(b) || !/[\w./-]+\.\w+:\d+/.test(b)).map(([n]) => n)
  check("T59 · every closed item block has file:line, positive + adversarial proof, tenant/role, receipt and the remaining external dependency", thin.length === 0, thin)
}

async function main() {
  console.log(`wave158-m guard — root ${ROOT}`)
  await guarded("§T47/T48", sectionInitials)
  await guarded("§T49", sectionT49)
  await guarded("§T50", sectionT50)
  await guarded("§T51/#13", sectionT51)
  await guarded("§#9", sectionBuyerCancel)
  await guarded("§#7", sectionIdx)
  await guarded("§C9", sectionC9)
  await guarded("§#22", section22)
  await guarded("§#18", section18)
  await guarded("§T59", sectionT59)
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) { console.log(`FAILED:\n  - ${fails.join("\n  - ")}`); process.exit(1) }
  console.log("WAVE158_M_PASS")
}
main().catch((e) => { console.error(e); process.exit(1) })
