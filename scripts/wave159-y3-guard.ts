#!/usr/bin/env tsx
/**
 * scripts/wave159-y3-guard.ts — wave 159, round Y, lane Y3. A CLOSED DEAL WITHOUT AN ACCOUNTED-FOR COMMISSION IS AN EXCEPTION.
 *
 * Owner addendum 2026-12-09 §2A, gates G159-N08 and G159-N09. DRIVES THE REAL DOORS over the in-memory database
 * (scripts/in-memory-supabase.ts): the kernel close button (lib/kernel/transactions.ts closeTransactionCommand) with the REAL
 * commission engine (lib/commission/engine.ts, final mode) and the REAL at-close hook (lib/commission/reconcile-tracking.ts
 * finalizeCommissionAtClose); the reconciler and its reaper (lib/finance/commission-leak-reaper.ts); the payout doors
 * (lib/kernel/financial.ts markCommissionPaid / initiateCommissionPayout / commissionPayoutStanding); and the finance session doors
 * (app/actions/financial-kernel.ts attestZeroFeeCloseAction / getCommissionExceptionAction) with a signed-in seat per actor.
 *
 *   N08 POSITIVE  a close whose commission reconciles (contract rate, engine-priced payable, auto-approved where no CDA governs; or a
 *                 broker-approved CDA that agrees with the ledger) records ONE reconciliation receipt carrying every payable's state,
 *                 a later title receipt records a new receipt (once), and the payout passes the freeze.
 *   N08 NEGATIVE  a close with no commission (or a zero one, or a CDA that disagrees with the ledger) is CLOSED — PAYOUT REVIEW:
 *                 a durable exception (ledger), a critical task with a deadline, one alert each to finance, compliance, the deal
 *                 coordinator and the agent, the finance → coordinator / compliance signals, nothing auto-approved, every payout door
 *                 refused, no amount written anywhere; re-runs duplicate nothing; a closed task re-opens; an overdue one escalates once.
 *   N09 POSITIVE  the brokerage's finance admin who is NOT on the deal attests a zero-commission close against an executed document
 *                 on the deal: the exception resolves (appended, never edited), its task completes with NO human named, compliance is told.
 *   N09 NEGATIVE  the deal's agent, the compliance officer, a broker who is also the deal's agent (self-approval), another tenant's
 *                 broker, a document that is not on the deal or not approved, and a statement too short to mean anything — all refused,
 *                 each beside a positive control.
 *
 * RED AT BASE: W159Y3_ROOT=<base tree> runs the same checks against the pre-lane tree.
 * BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

const ROOT = process.env.W159Y3_ROOT || process.cwd()
const DEBUG = process.env.W159Y3_DEBUG === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── dates come from the run ──────────────────────────────────────────────────────────────────────────────────────────────────
const DAY = 86_400_000
const NOW = Date.now()
const ymd = (offsetDays: number, from = NOW) => new Date(from + offsetDays * DAY).toISOString().slice(0, 10)
const AGREEMENT_DATE = ymd(-200)
const CONTRACT_DATE = ymd(-45)
const LABEL = "CLOSED — PAYOUT REVIEW"

// ── ids ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = () => randomUUID()
const B1 = id(), B2 = id()
const U_FIN = id(), U_FIN2 = id(), U_AG = id(), U_AG2 = id(), U_COMP = id(), U_TC = id(), U_BRAG = id(), U_X = id()
const A_AG = id(), A_AG2 = id(), A_BRAG = id(), A_X = id()
const TC1 = id()
// D_OK / D_MISS close through the kernel door; the rest are already closed (seeded the way the close leaves them).
const D_OK = id(), D_MISS = id(), D_CDA_OK = id(), D_CDA_CONF = id(), D_ZG = id(), D_LATE = id(), D_ZERO = id(), D_SELF = id()
const AC_CDA_OK = id(), AC_CDA_CONF = id(), AC_ZG = id(), AC_LATE = id()
const DOC_Z_OK = id(), DOC_Z_PEND = id(), DOC_SELF_OK = id(), DOC_OTHER = id()
/** C14 — approved documents that are NOT an agreement, waiver or commission record, and an undeclared upload named as a waiver. */
const DOC_Z_INSP = id(), DOC_Z_PHOTO = id(), DOC_SELF_UPLOAD = id()
const FIGURES = ["9,500", "9500", "11,400", "11400"] // what a presumed 2.5 % / 3 % of D_MISS's $380,000 would have been

// ── seams (installed BEFORE any product module loads) ──────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__F = { mem: null as MemClient | null, seat: null as string | null, seats: {} as Record<string, { agentId: string | null; brokerageId: string; role: string }>, closeGateCalls: 0 }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__F.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__F.mem }; export async function createServerClient(){ return globalThis.__F.mem }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => ({ inserted: true }); export const asWriteResult = () => ({ error: null })",
  "@/lib/kernel/lifecycle": "export const transitionLifecycle = async () => ({ success: true })",
  // The SESSION seam: the signed-in seat's agent row, tenant and role (the real resolver reads the same three facts from users/agents).
  "@/lib/identity/get-agent-context": "export async function getAgentContext(){ const F = globalThis.__F; const s = F.seats[F.seat]; if (!s) throw new Error('no session'); return { userId: F.seat, agentId: s.agentId, brokerageId: s.brokerageId, role: s.role } }; export async function requireSessionAgentId(){ const F = globalThis.__F; const s = F.seats[F.seat]; return s && s.agentId ? { ok: true, agentId: s.agentId, brokerageId: s.brokerageId, userId: F.seat } : { ok: false, error: 'no agent' } }",
  // The closing GATE's outer checks are proven by their own guards (test:journey-promotion-gates, the verified-closing canary); this
  // lane proves what the close does with the COMMISSION once the gate admits it. Recorders, asserted HIT.
  "@/app/actions/transaction-compliance": "export async function canProceedToClosingPrep(){ globalThis.__F.closeGateCalls++; return { allowed: true, blockers: [] } }; export async function seedTransactionComplianceChecks(){ return { success: true } }",
  "@/lib/offers/closing-cost-accuracy": "export async function recordClosingCostAccuracy(){ return { recorded: false } }; export async function closingSettlementGate(){ return { blockers: [], reconciliation: null, cdaMode: 'no_cda' } }",
  "@/lib/net-sheet/net-sheet-guard-runner": "export async function runNetSheetSurpriseGuard(){ return { ran: false } }",
  "@/lib/analytics/ai-prediction-outcomes": "export async function gradeTransactionPredictionOutcomes(){ return 0 }; export async function markLeadConversionOutcomes(){ return 0 }",
  "@/lib/audiences/audience-sync": "export async function onContactBecameLifetimeForAudience(){ return { ok: true } }",
  "@/lib/content/newsletter-enrollment": "export async function enrollContactInNewsletter(){ return { ok: true } }",
  "@/lib/managers/accuracy-gate": "export function __clearAccuracyGateCache(){}",
  "@/lib/kernel/ai-isa": "export async function recordPropertySoldForClosedAddress(){ return { errors: [] } }",
  "@/lib/providers/payment": "const n = () => { throw new Error('provider seam: never called in this proof') }; export const createTransfer = async () => n(); export const findTransferForPayout = async () => n()",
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
    // The closing REVIEW gate (lib/transactions/closing-compliance.ts closingReviewGate) is lane Y6's and proven by its own guards.
    if (spec === "./closing-compliance" && String(ctx?.parentURL ?? "").includes("stage-progression")) {
      return { url: dataUrl("export async function closingReviewGate(){ return { blockers: [] } }"), shortCircuit: true }
    }
    // tsconfig paths: "@/components/*" → ./app/components/* (before the general "@/*" → ./*).
    const aliased = spec.startsWith("@/components/") ? (aliasPath(`app/${spec.slice(2)}`) ?? aliasPath(spec.slice(2)))
      : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    // A .tsx target goes on through the chain so the TypeScript loader resolves (and later compiles) it.
    if (aliased && aliased.endsWith(".tsx")) return next(pathToFileURL(aliased).href, ctx)
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const has = (p: string) => existsSync(join(ROOT, p))
const load = async (p: string): Promise<any> => { if (!has(p)) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  if (DEBUG) return fn()
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const as = (userId: string | null) => { G.__F.seat = userId }

// ── the tenant ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function seedTables(): Record<string, Row[]> {
  const closedAt = (d: number) => new Date(NOW + d * DAY).toISOString()
  const openDeal = (tid: string, agentId: string, extra: Row = {}) => ({
    id: tid, brokerage_id: B1, agent_id: agentId, stage: "CLOSING_PREP", status: "clear_to_close", contract_date: CONTRACT_DATE,
    compliance_passed_at: closedAt(-2), contact_id: null, offer_id: null, financing_type: "cash", coordinator_id: TC1,
    property_address: `${tid.slice(0, 4)} Harbor Way`, ...extra,
  })
  const closedDeal = (tid: string, agentId: string, closeOffsetDays: number, extra: Row = {}) => ({
    id: tid, brokerage_id: B1, agent_id: agentId, stage: "CLOSED", status: "closed", close_date: ymd(closeOffsetDays), contract_date: CONTRACT_DATE,
    purchase_price: 400_000, commission_percentage: 2.5, coordinator_id: TC1, property_address: `${tid.slice(0, 4)} Ridge Rd`, ...extra,
  })
  const payable = (acId: string, tid: string, agentId: string, gross: number | null, extra: Row = {}) => ({
    id: acId, brokerage_id: B1, transaction_id: tid, agent_id: agentId, status: "approved", gross_commission: gross,
    approved_at: closedAt(-4), approved_by: U_FIN, deposit_received_at: closedAt(-3), paid_at: null, payment_initiated_at: null,
    payment_received_at: null, reconciled_at: null, ...extra,
  })
  return {
    brokerages: [
      { id: B1, name: "Harbor Realty", offers_cda: false, non_cda_payout_default: "direct_deposit", commission_payout_timing: null, plan_tier: "brokerage", subscription_status: "active" },
      { id: B2, name: "Elsewhere Realty", offers_cda: false, plan_tier: "brokerage" },
    ],
    users: [
      { id: U_FIN, brokerage_id: B1, user_type: "broker", email: "fin@example.test", platform_role: null, location_id: null },
      { id: U_FIN2, brokerage_id: B1, user_type: "broker_owner", email: "owner@example.test", platform_role: null, location_id: null },
      { id: U_AG, brokerage_id: B1, user_type: "agent", email: "ag@example.test", platform_role: null, location_id: null },
      { id: U_AG2, brokerage_id: B1, user_type: "agent", email: "ag2@example.test", platform_role: null, location_id: null },
      { id: U_COMP, brokerage_id: B1, user_type: "compliance_officer", email: "comp@example.test", platform_role: null, location_id: null },
      { id: U_TC, brokerage_id: B1, user_type: "tc", email: "tc@example.test", platform_role: null, location_id: null },
      { id: U_BRAG, brokerage_id: B1, user_type: "broker", email: "brag@example.test", platform_role: null, location_id: null },
      { id: U_X, brokerage_id: B2, user_type: "broker", email: "x@example.test", platform_role: null, location_id: null },
    ],
    agents: [
      { id: A_AG, user_id: U_AG, brokerage_id: B1, team_id: null, is_active: true },
      { id: A_AG2, user_id: U_AG2, brokerage_id: B1, team_id: null, is_active: true },
      { id: A_BRAG, user_id: U_BRAG, brokerage_id: B1, team_id: null, is_active: true },
      { id: A_X, user_id: U_X, brokerage_id: B2, team_id: null, is_active: true },
    ],
    transaction_coordinators: [{ id: TC1, brokerage_id: B1, user_id: U_TC, is_active: true, display_name: "Tess Coordinator" }],
    commission_structures: [{ id: id(), brokerage_id: B1, is_default: true, is_active: true, base_percentage: 2.5 }],
    // A_AG has terms in force; A_AG2 has NONE (the engine refuses a FINAL by name rather than post a $0 split).
    agent_commission_profiles: [
      { id: id(), agent_id: A_AG, brokerage_id: B1, is_active: true, split_percent: 80, effective_date: AGREEMENT_DATE },
      { id: id(), agent_id: A_BRAG, brokerage_id: B1, is_active: true, split_percent: 80, effective_date: AGREEMENT_DATE },
    ],
    transactions: [
      openDeal(D_OK, A_AG, { purchase_price: 400_000, commission_percentage: 2.5 }),
      openDeal(D_MISS, A_AG2, { purchase_price: 380_000, commission_percentage: null }),
      closedDeal(D_CDA_OK, A_AG, -3),
      closedDeal(D_CDA_CONF, A_AG, -3),
      closedDeal(D_ZG, A_AG, -1),
      closedDeal(D_LATE, A_AG, -15),
      closedDeal(D_ZERO, A_AG, -5, { purchase_price: 250_000, commission_percentage: null }),
      closedDeal(D_SELF, A_BRAG, -5, { purchase_price: 260_000, commission_percentage: null }),
    ],
    agent_commissions: [
      payable(AC_CDA_OK, D_CDA_OK, A_AG, 10_000),
      payable(AC_CDA_CONF, D_CDA_CONF, A_AG, 10_000),
      payable(AC_ZG, D_ZG, A_AG, 0, { status: "pending", approved_at: null, approved_by: null, deposit_received_at: null }),
      payable(AC_LATE, D_LATE, A_AG, 10_000, { deposit_received_at: null }),
    ],
    closing_disclosure_agreement: [
      { id: id(), brokerage_id: B1, transaction_id: D_CDA_OK, agent_id: A_AG, status: "approved", gross_commission: 10_000, broker_approved_at: closedAt(-4), changes_requested_at: null, updated_at: closedAt(-4) },
      { id: id(), brokerage_id: B1, transaction_id: D_CDA_CONF, agent_id: A_AG, status: "approved", gross_commission: 9_000, broker_approved_at: closedAt(-4), changes_requested_at: null, updated_at: closedAt(-4) },
    ],
    transaction_documents: [
      { id: DOC_Z_OK, brokerage_id: B1, transaction_id: D_ZERO, status: "approved", doc_type: "commission_waiver", doc_label: "Signed commission waiver" },
      { id: DOC_Z_PEND, brokerage_id: B1, transaction_id: D_ZERO, status: "under_review", doc_type: "commission_waiver", doc_label: "Waiver (unreviewed)" },
      { id: DOC_SELF_OK, brokerage_id: B1, transaction_id: D_SELF, status: "approved", doc_type: "commission_waiver", doc_label: "Signed commission waiver" },
      { id: DOC_OTHER, brokerage_id: B1, transaction_id: D_CDA_OK, status: "approved", doc_type: "commission_waiver", doc_label: "A different deal's waiver" },
      { id: DOC_Z_INSP, brokerage_id: B1, transaction_id: D_ZERO, status: "approved", doc_type: "inspection_report", doc_label: "Commission waiver (really the home inspection)" },
      { id: DOC_Z_PHOTO, brokerage_id: B1, transaction_id: D_ZERO, status: "approved", doc_type: "upload", doc_label: "IMG_2034.jpg" },
      { id: DOC_SELF_UPLOAD, brokerage_id: B1, transaction_id: D_SELF, status: "approved", doc_type: "upload", doc_label: "Signed Commission Waiver.pdf" },
    ],
    teams: [],
    agent_action_ledger: [],
    notifications: [],
    manager_signals: [],
    transaction_tasks: [],
    commission_distributions: [],
    commission_calculations: [],
  }
}
function seed(tables: Record<string, Row[]>, extra: { refuse?: Record<string, string> } = {}): MemClient {
  const mem = memSupabase(tables, { stampCreatedAt: true, uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...extra })
  const m = mem as any
  m.auth = { getUser: async () => (G.__F.seat ? { data: { user: { id: G.__F.seat, email: null, user_metadata: {}, app_metadata: {} } }, error: null } : { data: { user: null }, error: { message: "no session" } }) }
  m.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } })
  return mem
}
const T = (t: string) => ((G.__F.mem as MemClient).tables[t] ?? []) as Row[]
const ledger = (action: string, subject: string) => T("agent_action_ledger").filter((r) => r.action === action && r.subject_id === subject)
const RAISE = "finance.commission_exception.raise", RESOLVE = "finance.commission_exception.resolve", ESCALATE = "finance.commission_exception.escalate"
const RECEIPT = "finance.commission_reconciliation.record", ATTEST = "finance.commission_zero_fee.attest"
const tasks = (d: string) => T("transaction_tasks").filter((r) => r.transaction_id === d && r.category === "commission_exception")
const alerts = (d: string, userId?: string) => T("notifications").filter((r) => r.entity_id === d && r.type === "commission_unrecorded" && (!userId || r.user_id === userId))
const signals = (d: string) => T("manager_signals").filter((r) => r.entity_id === d && r.signal_type === "commission_exception_escalated")
const ctxFor = (userId: string, userType: string, agentId: string | null = null) => ({ userId, agentId, brokerageId: B1, userType, platformRole: null, isTenantPrincipal: false })
const STATEMENT = "The seller and the brokerage agreed in writing that this sale carries no commission (family transfer)."

async function main() {
  console.log(`wave159-y3-guard — ROOT=${ROOT}${process.env.W159Y3_ROOT ? "  (RED-AT-BASE RUN)" : ""}`)
  G.__F.mem = seed(seedTables())
  G.__F.seats = {
    [U_FIN]: { agentId: null, brokerageId: B1, role: "broker" }, [U_FIN2]: { agentId: null, brokerageId: B1, role: "broker_owner" },
    [U_AG]: { agentId: A_AG, brokerageId: B1, role: "agent" }, [U_AG2]: { agentId: A_AG2, brokerageId: B1, role: "agent" },
    [U_COMP]: { agentId: null, brokerageId: B1, role: "compliance_officer" }, [U_TC]: { agentId: null, brokerageId: B1, role: "tc" },
    [U_BRAG]: { agentId: A_BRAG, brokerageId: B1, role: "broker" }, [U_X]: { agentId: A_X, brokerageId: B2, role: "broker" },
  }
  const mem = () => G.__F.mem as MemClient
  const kernelTx = await load("lib/kernel/transactions.ts")
  const kernel = await load("lib/kernel/financial.ts")
  const rt = await load("lib/commission/reconcile-tracking.ts")
  const R = await load("lib/finance/commission-leak-reaper.ts")
  const actions = await load("app/actions/financial-kernel.ts")
  const LANE = typeof R.reconcileClosedDealCommission === "function"
  if (!LANE) console.log("  (the closed-deal reconciler is ABSENT in this tree — every check that needs it reports red)")
  const reap = (atMs = NOW) => drive(() => R.reapCommissionLeaks(B1, mem(), { now: new Date(atMs) }))

  // ══ CLOSE TWO DEALS THROUGH THE KERNEL CLOSE BUTTON ═════════════════════════════════════════════════════════════════════════
  section("SETUP — two deals close through the kernel close button (the real engine prices them; the real at-close hook runs)")
  as(U_AG)
  const closeOk = await drive(() => kernelTx.closeTransactionCommand({ transactionId: D_OK, brokerageId: B1, agentId: U_AG, reason: "funded" }))
  as(U_AG2)
  const closeMiss = await drive(() => kernelTx.closeTransactionCommand({ transactionId: D_MISS, brokerageId: B1, agentId: U_AG2, reason: "funded" }))
  const dealRow = (d: string) => T("transactions").find((r) => r.id === d)
  check("SETUP the closing gate was asked for both closes (recorder hit) and both deals really closed (status closed, stage CLOSED)",
    G.__F.closeGateCalls >= 2 && closeOk.r?.success === true && closeMiss.r?.success === true && dealRow(D_OK)?.status === "closed" && dealRow(D_MISS)?.stage === "CLOSED",
    { ok: closeOk.r ?? closeOk.threw, miss: closeMiss.r ?? closeMiss.threw, gate: G.__F.closeGateCalls })
  const acOk = () => T("agent_commissions").find((r) => r.transaction_id === D_OK)

  // ══ N08 POSITIVE ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("N08 POSITIVE — a reconciled close records the payable states and its receipts")
  check("N08 POSITIVE the engine priced D_OK from the contract's 2.5 % of $400,000 — one payable, gross $10,000, auto-approved at close (no CDA governs)",
    T("agent_commissions").filter((r) => r.transaction_id === D_OK).length === 1 && Number(acOk()?.gross_commission) === 10_000 && acOk()?.status === "approved", acOk())
  check("N08 POSITIVE the close reports its commission in words: reconciled, not frozen (closeTransactionCommand → data.commission)",
    closeOk.r?.data?.commission?.state === "RECONCILED" && closeOk.r?.data?.commission?.frozen === false && !/PAYOUT REVIEW/.test(String(closeOk.r?.data?.commission?.label)), closeOk.r?.data ?? closeOk.r)
  const rc1 = ledger(RECEIPT, D_OK)
  check("N08 POSITIVE ONE reconciliation receipt on the action ledger, carrying each payable's state (approved — final) and the receipts count",
    rc1.length === 1 && rc1[0].status === "executed" && rc1[0].detail?.verdict === "reconciled" && rc1[0].detail?.payable_states?.[0]?.state === "approved_final" && rc1[0].detail?.receipts?.payables === 1,
    rc1.map((r) => ({ status: r.status, detail: r.detail })))
  check("N08 POSITIVE the receipt is the reconciler's, never a person's: actor finance_manager, no human user named",
    rc1.length === 1 && rc1[0].actor_type === "manager" && rc1[0].actor_manager_key === "finance_manager" && !rc1[0].actor_user_id, rc1[0])
  check("N08 POSITIVE CONTROL: a reconciled close raises nothing — no exception, no task, no alert, no signal",
    ledger(RAISE, D_OK).length === 0 && tasks(D_OK).length === 0 && alerts(D_OK).length === 0 && signals(D_OK).length === 0)
  // A DELAYED TITLE RECEIPT: the deposit arrives after the close — a new position, recorded once.
  await drive(() => rt.recordCommissionDepositReceived(mem(), { transactionId: D_OK, brokerageId: B1, actorUserId: U_FIN }))
  await reap(); await reap()
  const rc2 = ledger(RECEIPT, D_OK)
  check("N08 POSITIVE a delayed title receipt (deposit recorded days after the close) records a NEW receipt with the deposit counted — and a re-run records no third",
    rc2.length === 2 && rc2.some((r) => r.detail?.receipts?.depositReceived === 1) && !!acOk()?.deposit_received_at, rc2.map((r) => r.detail?.receipts))
  // CD / CDA: an approved CDA that AGREES with the ledger reconciles; the payout passes the freeze.
  await reap()
  const rcCda = ledger(RECEIPT, D_CDA_OK)
  check("N08 POSITIVE a broker-approved CDA that agrees with the ledger ($10,000 = $10,000) reconciles: one receipt, no exception",
    rcCda.length === 1 && rcCda[0].detail?.verdict === "reconciled" && ledger(RAISE, D_CDA_OK).length === 0, { receipts: rcCda.map((r) => r.detail), raises: ledger(RAISE, D_CDA_OK).length })
  const standOk = await drive(() => kernel.commissionPayoutStanding(mem(), B1, AC_CDA_OK))
  const paidOk = await drive(() => kernel.markCommissionPaid({ ctx: ctxFor(U_FIN, "broker"), commissionId: AC_CDA_OK, brokerageId: B1, method: "check" }))
  check("N08 POSITIVE (freeze control) a reconciled deal's payout is releasable and markCommissionPaid PAYS it — the freeze holds only exceptions",
    standOk.r?.ok === true && standOk.r?.releasable === true && paidOk.r?.success === true && T("agent_commissions").find((r) => r.id === AC_CDA_OK)?.status === "paid",
    { standing: standOk.r ?? standOk.threw, paid: paidOk.r ?? paidOk.threw })

  // ══ N08 NEGATIVE ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("N08 NEGATIVE — a close with no accounted-for commission is CLOSED — PAYOUT REVIEW, never a silent success")
  check("N08 NEGATIVE the kernel close of D_MISS (agent with no terms in force; no rate on the deal) reports CLOSED — PAYOUT REVIEW in words, frozen",
    closeMiss.r?.success === true && closeMiss.r?.data?.commission?.label === LABEL && closeMiss.r?.data?.commission?.frozen === true
      && (closeMiss.r?.data?.commission?.findings ?? []).some((f: string) => /no commission recorded/.test(f)),
    closeMiss.r?.data ?? closeMiss.r)
  check("N08 NEGATIVE NO FABRICATED AMOUNT: no payable, no waterfall line and no calculation figure was written for D_MISS (the engine refused by name; nothing presumed a rate)",
    T("agent_commissions").filter((r) => r.transaction_id === D_MISS).length === 0 && T("commission_distributions").filter((r) => r.transaction_id === D_MISS).length === 0,
    { ac: T("agent_commissions").filter((r) => r.transaction_id === D_MISS), lines: T("commission_distributions").filter((r) => r.transaction_id === D_MISS).length })
  const raiseMiss = ledger(RAISE, D_MISS)
  check("N08 NEGATIVE a DURABLE exception: ONE raise on the action ledger — state COMMISSION_EXCEPTION, label CLOSED — PAYOUT REVIEW, kinds [commission_missing], amounts_written false",
    raiseMiss.length === 1 && raiseMiss[0].status === "executed" && raiseMiss[0].detail?.state === "COMMISSION_EXCEPTION" && raiseMiss[0].detail?.label === LABEL
      && JSON.stringify(raiseMiss[0].detail?.kinds) === JSON.stringify(["commission_missing"]) && raiseMiss[0].detail?.amounts_written === false && raiseMiss[0].reason_code === "STAFF_ALERT",
    raiseMiss.map((r) => ({ status: r.status, reason: r.reason_code, detail: r.detail })))
  check("N08 NEGATIVE the raise is the reconciler's (finance_manager), never recorded as a human approver",
    raiseMiss.length === 1 && raiseMiss[0].actor_type === "manager" && raiseMiss[0].actor_manager_key === "finance_manager" && !raiseMiss[0].actor_user_id)
  const tMiss = tasks(D_MISS)
  check("N08 NEGATIVE a DURABLE resolution task: ONE critical, pending task with a deadline (close + 2 days), assigned to a finance seat, not AI-generated",
    tMiss.length === 1 && tMiss[0].status === "pending" && tMiss[0].priority === "critical" && tMiss[0].due_date === ymd(2) && [U_FIN, U_FIN2, U_BRAG].includes(tMiss[0].assigned_user_id) && tMiss[0].ai_generated === false,
    tMiss)
  const who = (u: string) => alerts(D_MISS, u).length
  check("N08 NEGATIVE ONE alert each to finance, compliance, the deal coordinator and the responsible agent",
    who(U_FIN) === 1 && who(U_COMP) === 1 && who(U_TC) === 1 && who(U_AG2) === 1, { fin: who(U_FIN), comp: who(U_COMP), tc: who(U_TC), agent: who(U_AG2) })
  check("N08 NEGATIVE CONTROL: no alert to an agent who is not on the deal, nor to another tenant's broker", who(U_AG) === 0 && who(U_X) === 0)
  const sMiss = signals(D_MISS)
  check("N08 NEGATIVE the finance manager signals the deal coordinator AND the compliance gate (commission_exception_escalated, one each)",
    sMiss.length === 2 && sMiss.every((s) => s.from_manager === "finance_manager") && new Set(sMiss.map((s) => s.to_manager)).size === 2
      && sMiss.some((s) => s.to_manager === "deal_coordinator") && sMiss.some((s) => s.to_manager === "compliance_officer"), sMiss.map((s) => [s.from_manager, s.to_manager]))
  {
    const blob = JSON.stringify([alerts(D_MISS), tMiss, raiseMiss.map((r) => r.detail), sMiss])
    check("N08 NEGATIVE NO AMOUNT in any alert, task, ledger detail or signal of the exception (scripts/figure-absence.ts: no presumed 2.5 % / 3 % figure, no dollar figure)",
      FIGURES.every((f) => !mentionsFigure(blob, f)) && !mentionsFigure(blob, /\$\s?\d/), FIGURES.filter((f) => mentionsFigure(blob, f)))
    check("N08 NEGATIVE POSITIVE CONTROL: the finder SEES a figure in the data ('$9,500' in prose, '9500' beside an id) and ignores digits inside ids and timestamps",
      figureFinderControl() && mentionsFigure("The commission is $9,500.", /\$\s?\d/) && mentionsFigure(`{"id":"${id()}","amount":9500}`, "9500"))
  }
  // DEDUPE: the reaper's runs (above, three of them) and two more here change nothing on D_MISS.
  await reap(); await reap()
  check("N08 NEGATIVE NO DUPLICATES: five reaper runs later — still one raise, one task, one alert per person, two signals",
    ledger(RAISE, D_MISS).length === 1 && tasks(D_MISS).length === 1 && alerts(D_MISS).length === alerts(D_MISS).filter((a, i, all) => all.findIndex((b) => b.user_id === a.user_id) === i).length && signals(D_MISS).length === 2,
    { raises: ledger(RAISE, D_MISS).length, tasks: tasks(D_MISS).length, alerts: alerts(D_MISS).map((a) => a.user_id.slice(0, 4)), signals: signals(D_MISS).length })
  // THE GATED DOOR (stage-progression advanceStage → CLOSED) reaches the same hook — the at-close function itself, driven on a zero payable.
  const finZg = await drive(() => rt.finalizeCommissionAtClose(mem(), { transactionId: D_ZG, brokerageId: B1, actorUserId: U_AG }))
  const acZg = T("agent_commissions").find((r) => r.id === AC_ZG)
  check("N08 NEGATIVE a ZERO payable at close (finalizeCommissionAtClose, the hook both close doors call) auto-approves NOTHING — the row stays pending, frozen",
    finZg.r?.autoApproved === 0 && finZg.r?.frozen === true && acZg?.status === "pending" && !acZg?.approved_by, { fin: finZg.r ?? finZg.threw, ac: acZg?.status })
  check("N08 NEGATIVE the zero payable is raised as commission_zero_unexplained (CLOSED — PAYOUT REVIEW), alerted once",
    ledger(RAISE, D_ZG).length === 1 && (ledger(RAISE, D_ZG)[0]?.detail?.kinds ?? []).includes("commission_zero_unexplained") && alerts(D_ZG, U_FIN).length === 1, ledger(RAISE, D_ZG).map((r) => r.detail?.kinds))
  check("N08 POSITIVE CONTROL (the same hook): D_OK's priced payable WAS auto-approved at close — the freeze, not the hook, held D_ZG", acOk()?.status === "approved" || acOk()?.status === "paid")
  {
    const sp = stripComments(raw("lib/transactions/stage-progression.ts"))
    const closedBranch = sp.slice(sp.indexOf('params.targetStage === "CLOSED"'))
    check("N08 the gated close door (lib/transactions/stage-progression.ts advanceStage → CLOSED) calls finalizeCommissionAtClose in live code (stripped source)",
      /finalizeCommissionAtClose\(/.test(closedBranch))
  }
  // CD / CDA disagreement: the payout doors refuse.
  const raiseConf = ledger(RAISE, D_CDA_CONF)
  check("N08 NEGATIVE an approved CDA that DISAGREES with the ledger ($9,000 vs $10,000) is an exception (amount_conflict) — nothing picks a side",
    raiseConf.length === 1 && (raiseConf[0].detail?.kinds ?? []).includes("amount_conflict") && Number(T("agent_commissions").find((r) => r.id === AC_CDA_CONF)?.gross_commission) === 10_000, raiseConf.map((r) => r.detail?.kinds))
  const payConf = await drive(() => kernel.markCommissionPaid({ ctx: ctxFor(U_FIN, "broker"), commissionId: AC_CDA_CONF, brokerageId: B1, method: "check" }))
  const initConf = await drive(() => kernel.initiateCommissionPayout({ ctx: ctxFor(U_FIN, "broker"), commissionId: AC_CDA_CONF, brokerageId: B1, method: "check", reference: "CHK-9" }))
  const standConf = await drive(() => kernel.commissionPayoutStanding(mem(), B1, AC_CDA_CONF))
  const acConf = T("agent_commissions").find((r) => r.id === AC_CDA_CONF)
  check("N08 NEGATIVE PAYOUT FROZEN: markCommissionPaid, initiateCommissionPayout and the settlement ledger's release check all refuse with commission_exception; nothing was paid or initiated",
    payConf.r?.success === false && /commission_exception/.test(String(payConf.r?.error)) && initConf.r?.success === false && /commission_exception/.test(String(initConf.r?.error))
      && standConf.r?.releasable === false && /commission_exception/.test(String(standConf.r?.hold)) && acConf?.status === "approved" && !acConf?.paid_at && !acConf?.payment_initiated_at,
    { pay: payConf.r ?? payConf.threw, init: initConf.r ?? initConf.threw, standing: standConf.r ?? standConf.threw })
  {
    const tl = stripComments(raw("lib/commission/settlement-ledger.ts"))
    const fn = tl.slice(tl.indexOf("export async function recordSettlementPayment"))
    const body = fn.slice(0, fn.indexOf("\nexport ", 10) > 0 ? fn.indexOf("\nexport ", 10) : undefined)
    const teamLeg = /edge\.payer\.type === "team"\)\s*\{[\s\S]{0,600}commissionExceptionHold\(/
    check("N08 NEGATIVE team remittance: recordSettlementPayment's TEAM leg asks the same freeze in live code (stripped source)", teamLeg.test(body))
    check("N08 POSITIVE CONTROL: that scan does not see a hold named only in a comment", !teamLeg.test(stripComments('if (edge.payer.type === "team") {\n  // commissionExceptionHold(svc)\n}')))
  }
  // FAIL CLOSED: a fact that cannot be read holds the payout.
  {
    const clone = JSON.parse(JSON.stringify(mem().tables)) as Record<string, Row[]>
    const refusing = seed(clone, { refuse: { closing_disclosure_agreement: "permission denied for table closing_disclosure_agreement" } })
    const held = LANE ? await drive(() => R.commissionExceptionHold(refusing, B1, D_CDA_OK)) : { r: undefined, threw: "ABSENT AT BASE" }
    const fine = LANE ? await drive(() => R.commissionExceptionHold(mem(), B1, D_CDA_OK)) : { r: undefined, threw: "ABSENT AT BASE" }
    check("N08 NEGATIVE FAIL CLOSED: when the CDA cannot be read, the payout HOLDS and says which record could not be read",
      held.r?.held === true && /could not be read/.test(String(held.r?.reason)) && /CDA/.test(String(held.r?.reason)), held.r ?? held.threw)
    check("N08 POSITIVE CONTROL: the same deal, every record readable, is NOT held", fine.r?.held === false, fine.r ?? fine.threw)
    // The zero-commission attestation lives on the action ledger. An attestation can only EXCUSE, so an unread one is ABSENT:
    // a zero deal still holds (and says the attestation could not be read); a reconciled deal is not held by an excuse it never needed.
    const clone2 = JSON.parse(JSON.stringify(mem().tables)) as Record<string, Row[]>
    const noLedger = seed(clone2, { refuse: { agent_action_ledger: "permission denied for table agent_action_ledger" } })
    const zeroHeld = LANE ? await drive(() => R.commissionExceptionHold(noLedger, B1, D_ZERO)) : { r: undefined, threw: "ABSENT AT BASE" }
    const okNotHeld = LANE ? await drive(() => R.commissionExceptionHold(noLedger, B1, D_CDA_OK)) : { r: undefined, threw: "ABSENT AT BASE" }
    check("N08 NEGATIVE FAIL CLOSED: with the action ledger unreadable, a ZERO commission still HOLDS — an unread attestation is never an excuse — and names the attestation",
      zeroHeld.r?.held === true && /zero-commission attestation/.test(String(zeroHeld.r?.reason)), zeroHeld.r ?? zeroHeld.threw)
    check("N08 POSITIVE CONTROL: the same unreadable ledger does NOT hold a reconciled deal the attestation could not have excused",
      okNotHeld.r?.held === false, okNotHeld.r ?? okNotHeld.threw)
  }
  // ZERO means zero: an earnings record whose gross is blank but which records the payee a positive share is not a zero commission;
  // one that records nothing anywhere is. (Pure judge — the figures are only READ, never used to derive a gross.)
  {
    const POL = await load("lib/finance/commission-leak-policy.ts")
    const judge = typeof POL.judgeClosedDealCommission === "function" ? POL.judgeClosedDealCommission : null
    const facts = (payeeAmounts: unknown[]) => ({ now: new Date(NOW), unreadable: [], deal: { status: "closed", stage: "CLOSED", closeDate: ymd(-1), dealRate: 3, finalSource: null },
      payables: [{ id: "p1", agentId: A_AG, side: "buyer", status: "approved", gross: null, payeeAmounts, depositReceivedAt: new Date(NOW).toISOString() }],
      rateResolvedFrom: null, cda: null, referralObligations: [], referralLinesLive: 0, approvedAdjustments: [], zeroFee: null })
    const withShare = judge ? judge(facts([null, 8_400])) : null
    const withNothing = judge ? judge(facts([0, null])) : null
    check("N08 NEGATIVE a record with a blank gross AND no positive share anywhere is a zero commission (commission_zero_unexplained, frozen)",
      withNothing?.verdict === "exception" && withNothing.freeze === true && withNothing.findings.some((x: any) => x.kind === "commission_zero_unexplained"), withNothing)
    check("N08 POSITIVE CONTROL a blank gross with the payee's positive recorded share is NOT a zero commission (reconciled; no figure derived)",
      withShare?.verdict === "reconciled" && JSON.stringify(withShare).indexOf("8400") === -1, withShare)
  }
  // RETRY + DEADLINE: someone closes the task while the exception stands → re-opened (history kept); past the deadline → escalated once.
  {
    const t0 = tasks(D_MISS)[0]
    if (t0) { t0.status = "completed"; t0.completed_at = new Date(NOW).toISOString(); t0.completed_by = U_FIN }
    await reap(NOW + 3 * DAY)
    const after = tasks(D_MISS)
    check("N08 NEGATIVE RETRY: a task closed while the exception still stands is RE-OPENED as a new task (the closed one is kept, unedited) — with the EXCEPTION's original deadline, not a fresh one",
      after.length === 2 && after.some((t) => t.status === "completed" && t.completed_by === U_FIN) && after.some((t) => t.status === "pending" && /re-opened/.test(String(t.title)) && t.due_date === ymd(2)),
      after.map((t) => [t.status, t.due_date, t.title]))
    const esc = ledger(ESCALATE, D_MISS)
    check("N08 NEGATIVE DEADLINE: past the task's due date the exception ESCALATES once — one escalation on the ledger, an overdue alert to finance and compliance",
      esc.length === 1 && T("notifications").some((n) => n.entity_id === D_MISS && n.user_id === U_FIN && /^Overdue/.test(String(n.title))) && T("notifications").some((n) => n.entity_id === D_MISS && n.user_id === U_COMP && /^Overdue/.test(String(n.title))),
      { esc: esc.length })
    await reap(NOW + 4 * DAY)
    check("N08 NEGATIVE CONTROL: a later run does not escalate the same exception twice, nor open a third task", ledger(ESCALATE, D_MISS).length === 1 && tasks(D_MISS).length === 2 && ledger(RAISE, D_MISS).length === 1)
  }
  // DELAYED RECEIPT EXCEPTION → RESOLVED BY THE FACTS: the reconciler completes the task and is never named as its completer.
  {
    const rLate = ledger(RAISE, D_LATE)
    check("N08 NEGATIVE a payable with no receipt 15 days after the close is an exception (receipt_overdue) that does NOT freeze (the funds gate already holds the payout)",
      rLate.length === 1 && JSON.stringify(rLate[0].detail?.kinds) === JSON.stringify(["receipt_overdue"]) && rLate[0].detail?.freeze === false, rLate.map((r) => r.detail))
    await drive(() => rt.recordCommissionDepositReceived(mem(), { transactionId: D_LATE, brokerageId: B1, actorUserId: U_FIN }))
    await reap()
    const res = ledger(RESOLVE, D_LATE), tl = tasks(D_LATE)
    check("N08 POSITIVE the title receipt arrives → the exception is RESOLVED by an appended entry (the raise is kept), its task completed with NO human named as completer",
      res.length === 1 && !res[0].actor_user_id && res[0].detail?.human_approver === null && rLate.length === 1 && ledger(RAISE, D_LATE)[0]?.status === "executed"
        && tl.length === 1 && tl[0].status === "completed" && tl[0].completed_by === null && ledger(RECEIPT, D_LATE).length >= 1,
      { resolve: res.map((r) => r.detail), task: tl.map((t) => [t.status, t.completed_by]) })
  }

  // ══ N09 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("N09 — a zero-commission close is accepted only on an authorized attestation against executed evidence")
  const attest = (seat: string, d: string, evidence: Array<{ kind: string; id: string }>, statement = STATEMENT) => {
    as(seat)
    return typeof actions.attestZeroFeeCloseAction === "function"
      ? drive(() => actions.attestZeroFeeCloseAction({ transactionId: d, evidence, statement }))
      : Promise.resolve({ r: undefined, threw: "attestZeroFeeCloseAction ABSENT AT BASE" })
  }
  check("N09 SETUP D_ZERO (closed, no commission) and D_SELF (a broker's own deal, no commission) are exceptions (commission_missing)",
    ledger(RAISE, D_ZERO).length === 1 && ledger(RAISE, D_SELF).length === 1, { zero: ledger(RAISE, D_ZERO).length, self: ledger(RAISE, D_SELF).length })
  // THE PERSON'S DOOR (integrator follow-up): the payouts page — the finance admins' survivor surface — carries ONE panel that lists
  // the open exceptions through getCommissionExceptionAction and offers the attestation through attestZeroFeeCloseAction.
  {
    as(U_FIN)
    const q = typeof actions.getCommissionExceptionAction === "function" ? await drive(() => actions.getCommissionExceptionAction()) : { r: undefined, threw: "ABSENT AT BASE" }
    const items: any[] = Array.isArray(q.r?.exceptions) ? q.r.exceptions : []
    const zero = items.find((x) => x.transactionId === D_ZERO), conf = items.find((x) => x.transactionId === D_CDA_CONF)
    const zTask = tasks(D_ZERO).find((t) => t.status === "pending")
    check("N09 POSITIVE the payout review QUEUE (getCommissionExceptionAction, no deal named) lists the finance admin's open exceptions in words: D_ZERO offers the attestation with ONLY the deal's approved document, its deadline and task; no amount anywhere",
      q.r?.success === true && !!zero && zero.attestable === true && zero.documents.length === 1 && zero.documents[0].id === DOC_Z_OK && zero.label === LABEL
        && zero.findings.length > 0 && !!zTask && zero.taskId === zTask.id && zero.deadline === zTask.due_date && !mentionsFigure(JSON.stringify(items), /\$\s?\d/),
      q.r ?? q.threw)
    check("N09 NEGATIVE a deal whose problem is NOT a zero (the CDA / ledger conflict) is listed but offers NO attestation and no documents — a conflict is fixed on the facts, not attested away",
      !!conf && conf.attestable === false && conf.documents.length === 0 && conf.payoutsFrozen === true, conf ?? items.map((x) => x.where))
    as(U_AG)
    const qa = typeof actions.getCommissionExceptionAction === "function" ? await drive(() => actions.getCommissionExceptionAction()) : { r: undefined, threw: "ABSENT AT BASE" }
    as(U_COMP)
    const qc = typeof actions.getCommissionExceptionAction === "function" ? await drive(() => actions.getCommissionExceptionAction()) : { r: undefined, threw: "ABSENT AT BASE" }
    check("N09 NEGATIVE the queue is the finance tier's alone: an agent seat and the compliance officer are refused by the server (no list returned)",
      qa.r?.success === false && !("exceptions" in (qa.r ?? {})) && qc.r?.success === false && /finance admin/.test(String(qa.r?.error)), { agent: qa.r ?? qa.threw, compliance: qc.r ?? qc.threw })

    const PANEL = "app/dashboard/financials/payouts/commission-exception-queue.tsx", PAGE = "app/dashboard/financials/payouts/page.tsx"
    let asAgent: string | null = null, asFinance: string | null = null, renderErr: string | null = null
    try {
      const panel = await load(PANEL)
      const { createElement } = await import("react")
      const { renderToStaticMarkup } = await import("react-dom/server")
      asAgent = renderToStaticMarkup(createElement(panel.CommissionExceptionQueue, { financeAdmin: false }))
      asFinance = renderToStaticMarkup(createElement(panel.CommissionExceptionQueue, { financeAdmin: true }))
    } catch (e) { renderErr = (e as Error)?.message ?? String(e) }
    check("N09 NEGATIVE the panel RENDERS NOTHING for a seat outside the finance tier (an agent): empty markup", asAgent === "", renderErr ?? asAgent)
    check("N09 POSITIVE CONTROL the same panel renders its card for the finance tier", typeof asFinance === "string" && /Closed deals in payout review/.test(asFinance), renderErr ?? asFinance)
    const page = stripComments(raw(PAGE)), panelSrc = stripComments(raw(PANEL))
    const mounted = /import \{ CommissionExceptionQueue \} from '\.\/commission-exception-queue'/.test(page) && /<CommissionExceptionQueue financeAdmin=\{isBrokerageFinanceAdmin\(/.test(page)
    const gatedFirst = page.indexOf("redirect('/dashboard/financials/agent')") > -1 && page.indexOf("redirect('/dashboard/financials/agent')") < page.indexOf("<CommissionExceptionQueue")
    const CALLS = /\bgetCommissionExceptionAction\(\)[\s\S]*\battestZeroFeeCloseAction\(\{/
    check("N09 POSITIVE the payouts page mounts the panel with the SESSION's finance tier (after its finance-roster redirect), and the panel reaches BOTH actions in live code (stripped source)",
      mounted && gatedFirst && CALLS.test(panelSrc), { mounted, gatedFirst, calls: CALLS.test(panelSrc) })
    check("N09 POSITIVE CONTROL that scan does not see the two calls when they are named only in a comment",
      !CALLS.test(stripComments("// getCommissionExceptionAction() then attestZeroFeeCloseAction({ … })\nexport const x = 1")))
  }
  const okDoc = [{ kind: "transaction_document", id: DOC_Z_OK }]
  const byAgent = await attest(U_AG, D_ZERO, okDoc)
  check("N09 NEGATIVE the deal's own AGENT cannot approve its zero commission (refused: only the brokerage's finance admin)",
    byAgent.r?.success === false && /finance admin/.test(String(byAgent.r?.error)) && ledger(ATTEST, D_ZERO).length === 0, byAgent.r ?? byAgent.threw)
  check("N09 NEGATIVE the refused attempt is still EVIDENCE: a session receipt names the agent who tried (finance.commission_zero_fee.submit)",
    T("agent_action_ledger").some((r) => r.action === "finance.commission_zero_fee.submit" && r.actor_user_id === U_AG && r.subject_id === D_ZERO))
  const byComp = await attest(U_COMP, D_ZERO, okDoc)
  check("N09 NEGATIVE the COMPLIANCE OFFICER reviews but cannot approve it (a waiver is a finance decision)",
    byComp.r?.success === false && /compliance officer reviews/.test(String(byComp.r?.error)) && ledger(ATTEST, D_ZERO).length === 0, byComp.r ?? byComp.threw)
  const bySelf = await attest(U_BRAG, D_SELF, [{ kind: "transaction_document", id: DOC_SELF_OK }])
  check("N09 NEGATIVE SELF-APPROVAL: a broker (finance seat) who is the AGENT on the deal cannot attest its zero commission",
    bySelf.r?.success === false && /You are an agent on this deal/.test(String(bySelf.r?.error)) && ledger(ATTEST, D_SELF).length === 0, bySelf.r ?? bySelf.threw)
  const byOther = await attest(U_X, D_ZERO, okDoc)
  check("N09 NEGATIVE another tenant's broker cannot reach the deal (the tenant is the session's)",
    byOther.r?.success === false && ledger(ATTEST, D_ZERO).length === 0, byOther.r ?? byOther.threw)
  const pend = await attest(U_FIN, D_ZERO, [{ kind: "transaction_document", id: DOC_Z_PEND }])
  const other = await attest(U_FIN, D_ZERO, [{ kind: "transaction_document", id: DOC_OTHER }])
  const short = await attest(U_FIN, D_ZERO, okDoc, "no fee")
  check("N09 NEGATIVE bad evidence is refused: an unreviewed document, another deal's document, and a statement too short to explain anything",
    pend.r?.success === false && /not been reviewed and approved/.test(String(pend.r?.error)) && other.r?.success === false && /not on this deal/.test(String(other.r?.error))
      && short.r?.success === false && /at least 20 characters/.test(String(short.r?.error)) && ledger(ATTEST, D_ZERO).length === 0,
    { pend: pend.r ?? pend.threw, other: other.r ?? other.threw, short: short.r ?? short.threw })
  {
    // C14: approval is not relevance. An approved inspection report — even one whose NAME claims to be a waiver — and an untyped photo
    // upload explain nothing about a zero commission, and the attestation form must not offer them.
    const insp = await attest(U_FIN, D_ZERO, [{ kind: "transaction_document", id: DOC_Z_INSP }])
    const photo = await attest(U_FIN, D_ZERO, [{ kind: "transaction_document", id: DOC_Z_PHOTO }])
    const mixed = await attest(U_FIN, D_ZERO, [{ kind: "transaction_document", id: DOC_Z_OK }, { kind: "transaction_document", id: DOC_Z_PHOTO }])
    const NOT_AGREEMENT = /not an agreement, waiver or commission record/
    check("C14 NEGATIVE an approved INSPECTION REPORT is refused as zero-fee evidence even though its name says 'commission waiver' (the declared type decides)",
      insp.r?.success === false && NOT_AGREEMENT.test(String(insp.r?.error)) && ledger(ATTEST, D_ZERO).length === 0, insp.r ?? insp.threw)
    check("C14 NEGATIVE an approved untyped PHOTO upload (IMG_2034.jpg) is refused, alone and beside a genuine waiver (every piece must explain the zero)",
      photo.r?.success === false && NOT_AGREEMENT.test(String(photo.r?.error)) && mixed.r?.success === false && NOT_AGREEMENT.test(String(mixed.r?.error))
        && ledger(ATTEST, D_ZERO).length === 0, { photo: photo.r ?? photo.threw, mixed: mixed.r ?? mixed.threw })
    as(U_FIN)
    const q = typeof actions.getCommissionExceptionAction === "function" ? await drive(() => actions.getCommissionExceptionAction()) : { r: undefined, threw: "ABSENT AT BASE" }
    const z = ((q.r as { exceptions?: Array<{ transactionId: string; documents: Array<{ id: string }> }> } | undefined)?.exceptions ?? []).find((x) => x.transactionId === D_ZERO)
    check("C14 NEGATIVE the attestation form offers neither the inspection report nor the photo — only the signed waiver (the offer list and the re-check are one rule)",
      !!z && z.documents.map((d) => d.id).join(",") === DOC_Z_OK, z?.documents ?? q.r ?? q.threw)
  }
  check("N09 NEGATIVE after every refusal the exception still stands (no resolve) and the payout view still reads CLOSED — PAYOUT REVIEW",
    ledger(RESOLVE, D_ZERO).length === 0 && tasks(D_ZERO).some((t) => t.status === "pending"))
  // POSITIVE
  const good = await attest(U_FIN, D_ZERO, okDoc)
  const att = ledger(ATTEST, D_ZERO)
  check("N09 POSITIVE the finance admin who is NOT on the deal attests against the signed waiver on the deal — accepted",
    good.r?.success === true && att.length === 1 && att[0].actor_type === "user" && att[0].actor_user_id === U_FIN && att[0].reason_code === "HUMAN_REQUESTED"
      && typeof att[0].detail?.statement_sha256 === "string" && att[0].detail?.evidence?.[0]?.id === DOC_Z_OK, { r: good.r ?? good.threw, att: att.map((r) => r.detail) })
  const resZ = ledger(RESOLVE, D_ZERO), tZ = tasks(D_ZERO)
  check("N09 POSITIVE the exception RESOLVES by an appended entry (raise kept), its task completes with completed_by NULL — the reconciler is never the approver",
    resZ.length === 1 && !resZ[0].actor_user_id && resZ[0].detail?.attestation_id === att[0]?.id && ledger(RAISE, D_ZERO).length === 1 && tZ.length === 1 && tZ[0].status === "completed" && tZ[0].completed_by === null,
    { resolve: resZ.map((r) => r.detail), tasks: tZ.map((t) => [t.status, t.completed_by]) })
  check("N09 POSITIVE the deal now reads 'Closed — zero commission, attested' with a receipt citing the attestation, and compliance is told",
    good.r?.label === "Closed — zero commission, attested" && ledger(RECEIPT, D_ZERO).some((r) => r.detail?.attestation_id === att[0]?.id)
      && T("notifications").some((n) => n.entity_id === D_ZERO && n.user_id === U_COMP && /attested/i.test(String(n.title))), good.r)
  const selfCtl = await attest(U_FIN2, D_SELF, [{ kind: "transaction_document", id: DOC_SELF_OK }, { kind: "transaction_document", id: DOC_SELF_UPLOAD }])
  check("N09 POSITIVE CONTROL (self-approval): ANOTHER finance admin attests the broker's own deal — accepted", selfCtl.r?.success === true && ledger(ATTEST, D_SELF).length === 1, selfCtl.r ?? selfCtl.threw)
  check("C14 POSITIVE an UNTYPED deal-page upload approved under the name 'Signed Commission Waiver.pdf' still counts (the reviewer approved it as one) — the ordinary upload path is not cut off",
    selfCtl.r?.success === true && (ledger(ATTEST, D_SELF)[0]?.detail?.evidence ?? []).some((e: { id?: string }) => e?.id === DOC_SELF_UPLOAD), ledger(ATTEST, D_SELF).map((r) => r.detail?.evidence))
  // The attestation is re-verified on every read: evidence withdrawn → it explains nothing → the exception is raised again.
  as(U_FIN)
  const viewBefore = typeof actions.getCommissionExceptionAction === "function" ? await drive(() => actions.getCommissionExceptionAction(D_ZERO)) : { r: undefined, threw: "ABSENT AT BASE" }
  const doc = T("transaction_documents").find((r) => r.id === DOC_Z_OK); if (doc) doc.status = "rejected"
  await reap()
  const reRaise = ledger(RAISE, D_ZERO)
  check("N09 NEGATIVE an attestation whose evidence is later REJECTED no longer stands: the exception is raised again (a new cycle), nothing edited",
    reRaise.length === 2 && reRaise.every((r) => r.status === "executed") && ledger(ATTEST, D_ZERO).length === 1 && tasks(D_ZERO).some((t) => t.status === "pending"), reRaise.map((r) => r.idempotency_key))
  check("N09 POSITIVE CONTROL: before the evidence was withdrawn, the finance view read the deal as attested (no payout review, nothing frozen)",
    viewBefore.r?.success === true && viewBefore.r?.verdict === "zero_fee_attested" && viewBefore.r?.payoutsFrozen === false, viewBefore.r ?? viewBefore.threw)
  as(U_AG)
  const agentView = typeof actions.getCommissionExceptionAction === "function" ? await drive(() => actions.getCommissionExceptionAction(D_MISS)) : { r: undefined, threw: "ABSENT AT BASE" }
  as(U_AG2)
  const ownView = typeof actions.getCommissionExceptionAction === "function" ? await drive(() => actions.getCommissionExceptionAction(D_MISS)) : { r: undefined, threw: "ABSENT AT BASE" }
  check("N08 the exception view: the deal's own agent reads CLOSED — PAYOUT REVIEW with its findings in words and no amount; an agent NOT on the deal is refused",
    ownView.r?.success === true && ownView.r?.label === LABEL && ownView.r?.payoutsFrozen === true && !mentionsFigure(JSON.stringify(ownView.r), /\$\s?\d/) && agentView.r?.success === false,
    { own: ownView.r ?? ownView.threw, other: agentView.r ?? agentView.threw })

  // ══ INVARIANTS ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("INVARIANTS — the autonomous reconciler never approves, attests or pays, and never names a person it is not")
  const recon = T("agent_action_ledger").filter((r) => [RAISE, RESOLVE, ESCALATE, RECEIPT].includes(r.action))
  check("INVARIANT every raise / resolve / escalate / receipt row is the reconciler's (manager finance_manager) and names no human user",
    recon.length > 0 && recon.every((r) => r.actor_type === "manager" && r.actor_manager_key === "finance_manager" && !r.actor_user_id), recon.filter((r) => r.actor_user_id).map((r) => r.action))
  check("INVARIANT every attestation on the ledger is a PERSON's (actor_type user, a finance seat), never the reconciler's",
    T("agent_action_ledger").filter((r) => r.action === ATTEST).every((r) => r.actor_type === "user" && [U_FIN, U_FIN2].includes(r.actor_user_id)))
  check("INVARIANT every exception task the reconciler completed names no completer (completed_by null); only the one a person closed names them",
    T("transaction_tasks").filter((t) => t.category === "commission_exception" && t.status === "completed").every((t) => t.completed_by === null || t.completed_by === U_FIN))
  {
    // Table names ARE string literals, so this scan reads comment-stripped source with strings kept (a tombstone naming a table is
    // a comment and is gone; a write is code).
    const WRITE = /\.from\("([a-z_]+)"\)\s*\.(insert|update|upsert|delete)\(/g
    const reaper = stripComments(raw("lib/finance/commission-leak-reaper.ts"))
    const written = [...reaper.matchAll(WRITE)].map((m) => m[1])
    check("INVARIANT the reconciler module writes ONLY alerts and its own tasks — never agent_commissions, a distribution, a CDA or a payout (stripped source)",
      written.length > 0 && written.every((t) => t === "notifications" || t === "transaction_tasks"), written)
    const specimen = stripComments('// svc.from("agent_commissions").update({}) — a tombstone\nsvc.from("agent_commissions").update({ status: "paid" })')
    check("INVARIANT POSITIVE CONTROL: the write scan SEES a live agent_commissions write in a specimen, and only the live one (not the comment)",
      [...specimen.matchAll(WRITE)].map((m) => m[1]).join(",") === "agent_commissions")
  }

  // ══ VERDICT ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_Y3_PASS" : "WAVE159_Y3_FAIL")
  if (failed > 0) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log(`
BLIND SPOTS
  · The closing gate's outer checks (closing compliance, the settlement record, the closing review) are recorders here — proven by
    test:journey-promotion-gates and the verified-closing canary. This guard proves what the close does with the commission once the
    gate admits it.
  · The gated stage-machine door (advanceStage → CLOSED) is proven by stripped source + by driving the hook it calls
    (finalizeCommissionAtClose); the kernel close button is driven end to end.
  · The settlement ledger's TEAM leg freeze is proven by stripped source (its brokerage legs are driven through
    commissionPayoutStanding); driving a team topology here would duplicate test:wave157-f.
  · The in-memory database enforces no RLS and no CHECK beyond the vocabularies the code was checked against
    (scripts/check-vocabularies.ts); live RLS on agent_commissions is OI-SEC-10 / 22.
  · Nothing here ran against the live database (no credentials by design); m1394–m1395 are unused — no schema change.
  · A solo tenant whose only finance seat is the producing agent cannot obtain an independent attestation: the zero stays an
    exception until another finance seat exists (owner question, report §7).
  · rate_presumed freezes a deal priced on the brokerage default rate with no rate on the deal, no executed agreement and no
    signed CDA — whether that should freeze or only alert is an owner question (report §7).
  · The payouts page's panel is rendered server-side in its first state (react-dom/server: the card, or nothing outside the
    finance tier); its list and its attestation are driven through the two actions, not by clicking in a browser. The page
    itself is proven by stripped source (the mount, the session tier, the redirect before it), not rendered.`)
  if (failed > 0) process.exitCode = 1
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_Y3_FAIL"); process.exit(1) })
