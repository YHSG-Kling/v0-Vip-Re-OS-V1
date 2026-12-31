/**
 * WAVE 160 F2 — MONEY. Drives the real fixed functions in memory (counted stubs, no network, no database):
 *   a. a tenant with a live Stripe subscription never gets a second subscription-mode Checkout;
 *   b. a refused write in the Stripe billing webhook answers non-2xx, is not marked applied, and the redelivery applies it once;
 *   c. the dunning sweep never sends a step on a refused read;
 *   d. usage meters are never rewritten from a partial read;
 *   e. a QuickBooks write retried after a timeout posts once (requestid);
 *   f. tiered / sliding commission plans are refused, not stored and paid flat;
 *   g. a plan change keeps the billing interval;
 *   h. two checkout tabs cannot become two subscriptions;
 *   i. a basil-shaped invoice reaches its tenant, and a failed tenant lookup is retried.
 * Negative controls: each defect is re-introduced by a source mutation (restored in `finally`) and the item's section must go red.
 */
import { registerHooks } from "node:module"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import { stripComments } from "./strip-comments"

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..")
const ONLY = process.env.W160_F2_ONLY ?? ""
type Row = Record<string, any>

let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; process.stdout.write(`  ✓ ${name}\n`) }
  else { failed++; process.stdout.write(`  ✗ ${name}${detail !== undefined ? `\n      ${String(JSON.stringify(detail)).slice(0, 600)}` : ""}\n`) }
}

// ── in-memory database with injectable refusals ─────────────────────────────
function fakeDb(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = seed
  const refusals: Array<{ table: string; op: string; message: string }> = []
  const writes: Array<{ table: string; op: string }> = []
  let seq = 0
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = []
    let op = "select", payload: any = null, one = false, wantRows = false, conflict: string | null = null, max = 0, range: [number, number] | null = null
    const t = () => (tables[table] ??= [])
    const exec = () => {
      const refusal = refusals.find((x) => x.table === table && x.op === op)
      if (refusal) return { data: null, error: { code: "57014", message: refusal.message } }
      if (op !== "select") writes.push({ table, op })
      const shape = (rows: Row[]) => ({ data: one ? (rows[0] ? { ...rows[0] } : null) : rows.map((r) => ({ ...r })), error: null })
      const matched = () => t().filter((r) => filters.every((f) => f(r)))
      if (op === "select") { // PostgREST max-rows: never more than 1,000 a request, and it does not say it cut
        const rows = matched().slice(range?.[0] ?? 0, range ? range[1] + 1 : undefined); return shape(rows.slice(0, Math.min(max || 1000, 1000))) }
      if (op === "insert" || op === "upsert") {
        const out: Row[] = []
        for (const p of Array.isArray(payload) ? payload : [payload]) {
          if (table === "agent_action_ledger" && p.idempotency_key && t().some((r) => r.idempotency_key === p.idempotency_key)) return { data: null, error: { code: "23505", message: "duplicate key" } }
          const existing = op === "upsert" && conflict ? t().find((r) => r[conflict!] === p[conflict!]) : null
          if (existing) { Object.assign(existing, p); out.push(existing); continue }
          const row = { id: `${table}_${++seq}`, created_at: new Date().toISOString(), ...(table === "agent_action_ledger" ? { attempts: 1 } : {}), ...p }
          t().push(row); out.push(row)
        }
        return wantRows ? shape(out) : { data: null, error: null }
      }
      const rows = matched()
      if (op === "update") for (const r of rows) Object.assign(r, payload)
      else tables[table] = t().filter((r) => !rows.includes(r))
      return wantRows ? shape(rows) : { data: null, error: null }
    }
    const b: any = new Proxy({
      select() { if (op !== "select") wantRows = true; return b },
      insert(p: any) { op = "insert"; payload = p; return b },
      update(p: any) { op = "update"; payload = p; return b },
      upsert(p: any, o?: any) { op = "upsert"; payload = p; conflict = o?.onConflict ?? null; return b },
      delete() { op = "delete"; return b },
      eq(c: string, v: any) { filters.push((r) => r[c] === v); return b },
      neq(c: string, v: any) { filters.push((r) => r[c] !== v); return b },
      in(c: string, v: any[]) { filters.push((r) => v.includes(r[c])); return b },
      is(c: string, v: any) { filters.push((r) => (v === null ? r[c] == null : r[c] === v)); return b },
      not(c: string, o: string, v: any) { filters.push((r) => (o === "is" && v === null ? r[c] != null : r[c] !== v)); return b },
      gte(c: string, v: any) { filters.push((r) => r[c] != null && r[c] >= v); return b },
      lte(c: string, v: any) { filters.push((r) => r[c] != null && r[c] <= v); return b },
      limit(n: number) { max = n; return b },
      range(f: number, t: number) { range = [f, t]; return b },
      or(x: string) { if (x.startsWith("platform_role.")) filters.push((r) => !!r.platform_role); return b },
      single() { one = true; return b },
      maybeSingle() { one = true; return b },
      then(res: any, rej: any) { return Promise.resolve().then(exec).then(res, rej) },
    } as any, { get: (o, k) => (k in o ? o[k as string] : () => b) })
    return b
  }
  return { from, tables, refusals, writes, rpc: async () => ({ data: null, error: null }) }
}

// ── seams (installed before any app module loads) ───────────────────────────
const G = globalThis as any
G.__F2 = { db: fakeDb({}), stripe: null, event: null, qbo: null as any, user: null }
const S: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__F2.db }; export const createAdminClient = createServiceClient",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__F2.db }",
  "@/lib/stripe": "export const stripe = new Proxy({}, { get: (_t, k) => globalThis.__F2.stripe[k] }); export async function getPlatformStripe(){ return globalThis.__F2.stripe }; export function isStripeConfigured(){ return true }",
  "@/lib/billing/stripe-webhook-secrets": "export async function verifyStripeWebhook(){ return { status: 'verified', ownerType: 'platform', ownerId: 'platform', event: globalThis.__F2.event } }",
  "@/lib/identity/get-agent-context": "export async function getAgentContext(){ return globalThis.__F2.user }",
  "@/lib/auth/agent-work-oversight": "export async function assertOfficeBillingReach(){ return { ok: true } }; export async function assertOverseesAgentWork(){ return { ok: true } }",
  "@/lib/platform/acting-context": "export async function resolveWriteContext(){ return { ok: true, brokerageId: 'brk1', userType: 'broker', actorUserId: 'u1' } }",
  "@/lib/connections/resolve-scoped": "export async function resolveScopedConnection(){ return { accessToken: 'a', refreshToken: '', accountId: 'realm1', config: {}, source: 'integration_credentials', credentialId: 'c1' } }",
  "@/lib/agentic-os/connector-gateway": "export async function callConnector(r){ return globalThis.__F2.qbo(r) }",
  "@/lib/kernel/emit": "export async function emitKernelEvent(){ return { error: null } }",
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (S[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(S[spec])}`, shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
process.env.QUICKBOOKS_CLIENT_ID = "x"; process.env.QUICKBOOKS_CLIENT_SECRET = "y"
delete process.env.SENDGRID_API_KEY
globalThis.fetch = (async () => { throw new Error("network refused by the proof") }) as typeof fetch
const load = (p: string): Promise<any> => import(pathToFileURL(join(ROOT, p)).href)
const quiet = async <T,>(f: () => Promise<T>): Promise<T> => { const s = [console.warn, console.error, console.log]; console.warn = console.error = console.log = () => {}; try { return await f() } finally { [console.warn, console.error, console.log] = s } }
const src = (p: string) => stripComments(readFileSync(join(ROOT, p), "utf8"))
const thrown = async (f: () => Promise<unknown>): Promise<string> => { try { await f(); return "" } catch (e) { return (e as Error).message || "threw" } }

// ── a ───────────────────────────────────────────────────────────────────────
async function a() {
  console.log("\n[a] one Stripe subscription per tenant")
  const { startSubscriptionCheckout } = await load("app/actions/billing.ts")
  const run = async (sub: Row | null, refuse = false) => {
    const calls = { sessions: 0, customers: 0 }
    const db = fakeDb({
      users: [{ id: "u1", user_type: "broker" }],
      subscription_tiers: [{ id: "t1", tier_name: "team", display_name: "Team", monthly_price_cents: 9900, annual_price_cents: 99000, setup_fee_cents: 0 }],
      brokerages: [{ id: "brk1", name: "Fixture Realty", email: "b@example.test", billing_metadata: {} }],
      subscriptions: sub ? [{ id: "s1", brokerage_id: "brk1", ...sub }] : [], platform_settings: [{ collect_tax: false }], agent_action_ledger: [],
    })
    if (refuse) db.refusals.push({ table: "subscriptions", op: "select", message: "permission denied" })
    G.__F2.db = db
    G.__F2.user = { isAuthenticated: true, brokerageId: "brk1", userId: "u1", userType: "broker", agentId: null }
    G.__F2.stripe = { customers: { create: async () => { calls.customers++; return { id: "cus_new" } } }, checkout: { sessions: { list: async () => ({ data: [], has_more: false }), expire: async () => ({}), create: async () => { calls.sessions++; return { client_secret: "cs_fixture" } } } } }
    const error = await quiet(() => thrown(() => startSubscriptionCheckout("ignored", "t1", "monthly")))
    return { ...calls, error }
  }
  for (const status of ["active", "trialing", "past_due", "paused"]) {
    const r = await run({ status, stripe_subscription_id: "sub_1", stripe_customer_id: "cus_1" })
    check(`${status} Stripe-linked subscription → refused, no checkout session, no customer`, r.sessions === 0 && r.customers === 0 && /Change plan/.test(r.error), r)
  }
  const refused = await run(null, true)
  check("adverse: the subscription read is refused → no checkout (fail closed)", refused.sessions === 0 && refused.error !== "", refused)
  const trial = await run({ status: "trialing", stripe_subscription_id: null, stripe_customer_id: null })
  check("positive: a signup trial with no Stripe subscription can add billing", trial.sessions === 1 && trial.error === "", trial)
  const back = await run({ status: "cancelled", stripe_subscription_id: "sub_old", stripe_customer_id: "cus_1" })
  check("positive: a cancelled tenant can subscribe again on the same customer", back.sessions === 1 && back.customers === 0, back)
  const modal = src("app/settings/billing/upgrade-modal.tsx"), card = src("app/settings/billing/current-plan-card.tsx")
  check("screen: Change plan on a live subscription goes to changePlanTierAction", /changesLiveSubscription\)\s*\{[\s\S]{0,120}setChangeTierId\(tierId\)\s*\n\s*return/.test(modal) && /changePlanTierAction\(target\.tier_name\)/.test(modal) && /changesLiveSubscription=\{isStripeBillingLive\(subscription\)\}/.test(card))
}

// ── b ───────────────────────────────────────────────────────────────────────
async function b() {
  console.log("\n[b] a refused webhook write is retried, not acknowledged")
  const { POST } = await load("app/api/billing/webhook/route.ts")
  const world = () => fakeDb({
    subscriptions: [{ id: "s1", brokerage_id: "brk1", status: "active", stripe_subscription_id: "sub_1", created_at: "2026-01-01" }],
    brokerages: [{ id: "brk1", plan_tier: "team" }], billing_invoices: [], notifications: [], agent_action_ledger: [], subscription_tiers: [], platform_prospects: [], platform_credentials: [],
  })
  const invoice = { id: "in_1", amount_paid: 9900, amount_due: 9900, created: 1_790_000_000, metadata: { brokerage_id: "brk1" } }
  const sub = { id: "sub_1", metadata: { brokerage_id: "brk1" }, status: "active", items: { data: [] } }
  G.__F2.stripe = { subscriptions: { retrieve: async () => ({ ...sub, status: "canceled" }) } }
  const deliver = async () => { const res: any = await quiet(() => POST(new Request("http://x/api/billing/webhook", { method: "POST", body: "{}", headers: { "stripe-signature": "t" } }) as any)); return res.status as number }
  const ledger = (db: any) => db.tables.agent_action_ledger.filter((r: Row) => r.action === "billing.stripe_event.apply").map((r: Row) => r.status).join()

  const cases: Array<[string, string, object, string, string, (db: any) => boolean]> = [
    ["cancellation refused", "customer.subscription.deleted", sub, "subscriptions", "update", (db) => db.tables.subscriptions[0].status === "cancelled" && db.tables.notifications.length === 1],
    ["invoice.paid refused (a 'statement timeout')", "invoice.paid", invoice, "billing_invoices", "upsert", (db) => db.tables.billing_invoices.length === 1],
    ["invoice.payment_failed refused", "invoice.payment_failed", invoice, "billing_invoices", "upsert", (db) => db.tables.billing_invoices.length === 1 && db.tables.notifications.length === 1],
    ["plan_tier write refused", "customer.subscription.updated", sub, "brokerages", "update", (db) => db.tables.brokerages[0].plan_tier === "solo_agent"],
    ["subscription read refused (no downgrade written)", "customer.subscription.updated", sub, "subscriptions", "select", (db) => db.tables.subscriptions.length === 1],
  ]
  let n = 0
  for (const [label, type, object, table, op, landed] of cases) {
    const db = world(); G.__F2.db = db
    G.__F2.event = { id: `evt_${++n}`, type, data: { object } }
    db.refusals.push({ table, op, message: "canceling statement due to statement timeout" })
    const first = await deliver(), after1 = ledger(db)
    const tierHeld = table !== "subscriptions" || op !== "select" || db.tables.brokerages[0].plan_tier === "team"
    check(`${label} → non-2xx, event not marked applied`, first >= 500 && after1 === "failed" && tierHeld, { first, after1 })
    db.refusals.length = 0
    const second = await deliver(), third = await deliver()
    check(`${label} → redelivery applies it once; a third delivery is a replay`, second === 200 && third === 200 && ledger(db) === "executed" && landed(db), { second, third, ledger: ledger(db), tables: db.tables.notifications.length })
  }
  // out of order: a stale 'active' snapshot arriving after cancellation follows Stripe's CURRENT status
  const db = world(); G.__F2.db = db; G.__F2.event = { id: "evt_stale", type: "customer.subscription.updated", data: { object: sub } }
  await deliver()
  check("a redelivered stale 'active' event cannot re-open a subscription Stripe says is cancelled", db.tables.subscriptions[0].status === "cancelled", db.tables.subscriptions[0])
  const paid = world(); G.__F2.db = paid; paid.tables.billing_invoices.push({ stripe_invoice_id: "in_1", status: "paid", brokerage_id: "brk1" })
  G.__F2.event = { id: "evt_late", type: "invoice.payment_failed", data: { object: invoice } }
  await deliver()
  check("a late payment_failed redelivery does not re-open a paid invoice", paid.tables.billing_invoices[0].status === "paid" && paid.tables.notifications.length === 0)
}

// ── c ───────────────────────────────────────────────────────────────────────
async function c() {
  console.log("\n[c] dunning skips on a refused read")
  const { runDunningSweep } = await load("lib/billing/dunning.ts")
  const world = () => fakeDb({
    subscriptions: [{ id: "s1", brokerage_id: "brk1", status: "past_due", updated_at: "2026-11-01T00:00:00Z" }],
    billing_invoices: [{ brokerage_id: "brk1", status: "open", invoice_date: "2026-11-01", due_date: "2026-11-01", amount_cents: 9900 }],
    brokerages: [{ id: "brk1", name: "Fixture", email: "b@example.test" }],
    users: [{ id: "u1", brokerage_id: "brk1", user_type: "broker", email: "b@example.test" }], notifications: [], platform_dunning_events: [],
  })
  const now = new Date("2026-12-01T00:00:00Z")
  const ok = world()
  const sent: any = await quiet(() => runDunningSweep(ok, now))
  check("positive: a readable past-due subscription gets its step", sent.stepsSent === 1 && ok.tables.notifications.length === 1, sent)
  for (const table of ["platform_dunning_events", "billing_invoices", "brokerages", "users", "subscriptions"]) {
    const db = world(); db.refusals.push({ table, op: "select", message: "permission denied" })
    const r: any = await quiet(() => runDunningSweep(db, now))
    check(`adverse: ${table} read refused → nothing sent, counted as an error`, r.stepsSent === 0 && db.tables.notifications.length === 0 && r.errors === 1, r)
  }
}

// ── d ───────────────────────────────────────────────────────────────────────
async function d() {
  console.log("\n[d] meters are never rewritten from a partial read")
  const { runUsageMeteringRollup } = await load("lib/finance/usage-metering.ts")
  const now = new Date("2026-12-15T12:00:00Z")
  const world = () => fakeDb({
    brokerages: [{ id: "brk1" }], brokerage_settings: [],
    usage_events: [{ brokerage_id: "brk1", metric: "video", quantity: 3, cost_cents: 30, created_at: "2026-12-10T00:00:00.000Z" }],
    usage_logs: [], ai_tool_usage: [{ brokerage_id: "brk1", tokens_used: 100, cost_cents: 5, created_at: "2026-12-10T00:00:00.000Z" }],
    meter_readings: [{ id: "good", brokerage_id: "brk1", meter_type: "ai_tokens", total_units: 999, period_start: "2026-12-12" }], cost_allocation: [],
  })
  const ok = world()
  const r: any = await quiet(() => runUsageMeteringRollup(ok, now))
  check("positive: three good reads rewrite the meters", r.meterRows === 2 && ok.tables.meter_readings.some((m: Row) => m.meter_type === "ai_tokens" && m.total_units === 100), r)
  for (const table of ["ai_tool_usage", "usage_events", "usage_logs"]) {
    const db = world(); db.refusals.push({ table, op: "select", message: "timeout" })
    const x: any = await quiet(() => runUsageMeteringRollup(db, now))
    check(`adverse: ${table} refused → the existing meter is untouched, no delete`, x.skipped === 1 && db.tables.meter_readings[0]?.total_units === 999 && !db.writes.some((w) => w.table === "meter_readings"), x)
  }
  await dLarge()
}

// ── d2 (in d's section so one control covers it) ────────────────────────────
async function dLarge() {
  const { runUsageMeteringRollup } = await load("lib/finance/usage-metering.ts")
  const many = Array.from({ length: 1001 }, () => ({ brokerage_id: "brk1", tokens_used: 1, cost_cents: 0, created_at: "2026-12-10T00:00:00.000Z" }))
  const db = fakeDb({ brokerages: [{ id: "brk1" }], usage_events: [], usage_logs: [], ai_tool_usage: many, meter_readings: [], cost_allocation: [] })
  await quiet(() => runUsageMeteringRollup(db, new Date("2026-12-15T12:00:00Z")))
  check("positive: a 1,001-row stream is metered in full", db.tables.meter_readings[0]?.total_units === 1001, db.tables.meter_readings)
}

// ── i ───────────────────────────────────────────────────────────────────────
async function i() {
  console.log("\n[i] a basil-shaped invoice reaches its tenant; an unreachable Stripe is retried")
  const { POST } = await load("app/api/billing/webhook/route.ts")
  const invoice = { id: "in_b", amount_paid: 500, amount_due: 500, created: 1_790_000_000, parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } } }
  const send = async (retrieve: () => Promise<any>) => {
    const db = fakeDb({ billing_invoices: [], agent_action_ledger: [] }); G.__F2.db = db
    G.__F2.stripe = { subscriptions: { retrieve } }
    G.__F2.event = { id: "evt_b", type: "invoice.paid", data: { object: invoice } }
    const r: any = await quiet(() => POST(new Request("http://x", { method: "POST", body: "{}", headers: { "stripe-signature": "t" } }) as any))
    return { status: r.status as number, rows: db.tables.billing_invoices }
  }
  const ok = await send(async () => ({ metadata: { brokerage_id: "brk1" } }))
  check("positive: parent.subscription_details.subscription → the invoice is recorded for its tenant", ok.status === 200 && ok.rows[0]?.brokerage_id === "brk1", ok)
  const down = await send(async () => { throw new Error("connection error") })
  check("adverse: Stripe unreachable → 5xx, nothing acknowledged", down.status >= 500 && down.rows.length === 0, down)
  const gone = await send(async () => { throw Object.assign(new Error("No such subscription"), { code: "resource_missing" }) })
  check("positive: no such subscription → genuinely not ours, 200", gone.status === 200 && gone.rows.length === 0, gone)
}

// ── e ───────────────────────────────────────────────────────────────────────
async function e() {
  console.log("\n[e] a QuickBooks write retried after a timeout posts once")
  const egress = await load("lib/finance/accounting-egress.ts")
  // A stand-in for Intuit's documented rule: a requestid already used for this company answers with the first response.
  const books: string[] = [], seen = new Map<string, string>(); let timeoutNext = false; const ids: string[] = []
  G.__F2.qbo = async (req: any) => {
    const rid = new URL(req.path, "http://q/").searchParams.get("requestid") ?? ""
    ids.push(rid)
    let id = rid ? seen.get(rid) : undefined
    if (!id) { id = `qb_${books.length + 1}`; books.push(id); if (rid) seen.set(rid, id) }
    if (timeoutNext) { timeoutNext = false; return { ok: false, status: null, data: null, error: "The operation timed out" } }
    return { ok: true, status: 200, data: { Purchase: { Id: id }, Invoice: { Id: id }, JournalEntry: { Id: id } } }
  }
  const db = fakeDb({ tax_categories: ["supplies", "payment_account"].map((n) => ({ brokerage_id: "brk1", is_active: true, category_name: n, provider_account_id: "7" })), accounting_sync_log: [], sync_errors: [], agent_action_ledger: [], locations: [] })
  G.__F2.db = db
  const retry = async (label: string, push: () => Promise<any>) => {
    const before = books.length; timeoutNext = true
    const first: any = await quiet(push), second: any = await quiet(push)
    check(`${label}: timeout then retry → ONE entry in the books, retry succeeds`, first.success === false && second.success === true && books.length === before + 1, { first, second, posted: books.length - before })
  }
  const expense = { brokerageId: "brk1", amount: 10, category: "supplies", expenseId: "11111111-1111-4111-8111-111111111111" }
  await retry("expense", () => egress.pushExpenseToAccounting(db, expense))
  await retry("commission", () => egress.pushCommissionToAccounting(db, { brokerageId: "brk1", grossCommission: 500, qbCustomerRef: "9", commissionId: "22222222-2222-4222-8222-222222222222" }))
  const manual = (amount: number, submissionId: string) => async () => { const r = await egress.pushManualAccountingEntry(db, "brk1", { kind: "invoice", customerRef: "9", amount, submissionId }); return { success: !!r.result?.success, ...r } }
  await retry("manual entry", manual(25, "form-1"))
  const n = books.length
  await quiet(() => egress.pushExpenseToAccounting(db, { ...expense, expenseId: "33333333-3333-4333-8333-333333333333" }))
  await quiet(manual(25, "form-2")); await quiet(manual(26, "form-1"))
  check("positive: a different expense, a new form and a corrected amount each post", books.length === n + 3, books.length - n)
  check("every requestid is present and within Intuit's 50 characters", ids.every((i) => i.length > 0 && i.length <= 50), ids.map((i) => i.length))
  check("the manual form sends one submissionId per entry kind and renews it after success", (src("app/settings/accounting/manual-entry-card.tsx").match(/^\s+submissionId,$/gm) ?? []).length === 3 && /setSubmissionId\(crypto\.randomUUID\(\)\)/.test(src("app/settings/accounting/manual-entry-card.tsx")))
}

// ── f ───────────────────────────────────────────────────────────────────────
async function f() {
  console.log("\n[f] tiered / sliding plans are refused, never paid flat")
  const ON = await load("lib/commission/agreement-onboarding.ts")
  const actor = { brokerageId: "brk1", userType: "broker", userId: "u1", agentId: null, isTenantPrincipal: true }
  const agreement = (field_values: Row) => fakeDb({ contract_signatures: [{ id: "cs1", brokerage_id: "brk1", contract_type: "commission_agreement", esign_status: "fully_signed", effective_date: "2026-01-01", agent_id: "ag1", field_values }], agent_commission_profiles: [], agent_action_ledger: [] })
  for (const word of ["tiered", "sliding_scale"]) {
    const db = agreement({})
    const r: any = await quiet(() => ON.verifyAgreementTerms(db, actor, { contractSignatureId: "cs1", terms: { structure_type: word, split_percent: 70 } }))
    check(`${word} terms → refused by name, nothing written`, !r.ok && /tiered/i.test(r.error) && db.writes.length === 0, r)
  }
  const form = agreement({ structure_type: "tiered", split_percent: 70 })
  const r2: any = await quiet(() => ON.verifyAgreementTerms(form, actor, { contractSignatureId: "cs1", terms: { split_percent: 70 } }))
  check("adverse: the signed form says tiered and only the split is submitted → refused", !r2.ok && /tiered/i.test(r2.error) && form.writes.length === 0, r2)
  const p = ON.proposeTermsFromAgreement({ id: "cs1", effective_date: "2026-01-01", esign_status: "fully_signed", field_values: { structure_type: "tiered" } })
  check("the proposal does not propose 'tiered' and says why", !p.terms.structure_type && p.findings.some((x: string) => /not calculated yet/.test(x)), p)
  const good: any = await quiet(() => ON.verifyAgreementTerms(agreement({ structure_type: "split" }), actor, { contractSignatureId: "cs1", terms: { structure_type: "split", split_percent: 70 } }))
  check("positive: a flat split still verifies", good.ok === true, good)
  const { createCommissionStructure } = await load("app/actions/settings/create-commission-structure.ts")
  const db = fakeDb({ commission_structures: [], agent_action_ledger: [] }); G.__F2.db = db
  const t: any = await quiet(() => createCommissionStructure({ name: "x", commission_type: "tiered", base_percentage: 0 }))
  check("a tiered brokerage commission structure is refused, nothing inserted", /not calculated yet/.test(t.error ?? "") && db.tables.commission_structures.length === 0, t)
  const flat: any = await quiet(() => createCommissionStructure({ name: "y", commission_type: "percentage", base_percentage: 3 }))
  check("positive: a percentage structure is stored", !flat.error && db.tables.commission_structures.length === 1, flat)
}

// ── g ───────────────────────────────────────────────────────────────────────
async function g() {
  console.log("\n[g] a plan change keeps the billing interval")
  const { stripeSwapPrice } = await load("lib/billing/stripe-subscription-ops.ts")
  process.env.STRIPE_SECRET_KEY = "sk_test_fixture" // the ops module's own configured gate; the client is the stub
  const swap = async (interval: "month" | "year", annual: boolean) => {
    const updates: any[] = []
    G.__F2.db = fakeDb({ subscription_tiers: [{ id: "t_new", tier_name: "brokerage", stripe_price_id: "price_m" }] })
    const month = { id: "price_m", recurring: { interval: "month", interval_count: 1 }, metadata: { tier_name: "brokerage" }, product: "prod_b" }
    const year = { id: "price_y", recurring: { interval: "year", interval_count: 1 }, metadata: { tier_name: "brokerage" }, product: "prod_y" }
    const seat = { id: "price_seat", recurring: { interval: "year", interval_count: 1 }, metadata: { tier_name: "brokerage", kind: "seat_package" }, product: "prod_b" }
    G.__F2.stripe = {
      subscriptions: { retrieve: async () => ({ items: { data: [{ id: "si_1", price: { recurring: { interval, interval_count: 1, usage_type: "licensed" } } }] } }), update: async (_i: string, p: any) => { updates.push(p) } },
      prices: { retrieve: async () => month, list: async () => ({ data: annual ? [year, seat] : [seat], has_more: false }) },
    }
    const r: any = await quiet(() => stripeSwapPrice("sub_1", "price_m"))
    return { r, updates }
  }
  const m = await swap("month", true)
  check("positive: monthly stays monthly", m.r.applied && m.updates[0]?.items[0].price === "price_m", m)
  const y = await swap("year", true)
  check("positive: annual moves to the tier's annual price, with the new tier on the metadata", y.r.applied && y.r.priceId === "price_y" && y.updates[0]?.items[0].price === "price_y" && y.updates[0]?.metadata?.tier_id === "t_new", y)
  const none = await swap("year", false)
  check("adverse: no annual price published → refused by name, nothing updated", !none.r.applied && !none.r.skipped && /no annual price/.test(none.r.error ?? "") && none.updates.length === 0, none)
}

// ── h ───────────────────────────────────────────────────────────────────────
async function h() {
  console.log("\n[h] two tabs cannot become two subscriptions")
  const { startSubscriptionCheckout } = await load("app/actions/billing.ts")
  const tab = async (failExpire = false) => {
    const calls = { expired: [] as string[], created: 0, keys: [] as string[] }
    G.__F2.db = fakeDb({
      users: [{ id: "u1", user_type: "broker" }], subscriptions: [{ id: "s1", brokerage_id: "brk1", status: "cancelled", stripe_subscription_id: "sub_old", stripe_customer_id: "cus_1" }],
      subscription_tiers: [{ id: "t1", tier_name: "team", display_name: "Team", monthly_price_cents: 9900, annual_price_cents: 99000, setup_fee_cents: 0 }],
      brokerages: [{ id: "brk1", name: "Fixture", email: "b@example.test", billing_metadata: {} }], platform_settings: [], agent_action_ledger: [],
    })
    G.__F2.user = { isAuthenticated: true, brokerageId: "brk1", userId: "u1", userType: "broker", agentId: null }
    G.__F2.stripe = { checkout: { sessions: {
      list: async (q: any) => ({ data: q.customer === "cus_1" && q.status === "open" ? [{ id: "cs_tab1", mode: "subscription" }, { id: "cs_pay", mode: "payment" }] : [], has_more: false }),
      expire: async (id: string) => { if (failExpire) throw new Error("expire refused"); calls.expired.push(id) },
      create: async () => { calls.created++; return { client_secret: "cs_new" } } } } }
    const error = await quiet(() => thrown(() => startSubscriptionCheckout("x", "t1", "monthly")))
    return { ...calls, error }
  }
  const second = await tab()
  check("positive: the first tab's open subscription session is expired (only it), then one opens", second.expired.join() === "cs_tab1" && second.created === 1, second)
  const stuck = await tab(true)
  check("adverse: a session that cannot be expired → no new checkout", stuck.created === 0 && stuck.error !== "", stuck)
  check("a first-time tenant's two tabs share one Stripe customer (idempotency key by brokerage)", /idempotencyKey: `vip-customer-\$\{brokerageId\}`/.test(src("app/actions/billing.ts")))

  const { POST } = await load("app/api/billing/webhook/route.ts")
  const world = (first: string) => fakeDb({
    subscriptions: [{ id: "s1", brokerage_id: "brk1", status: first, stripe_subscription_id: "sub_1", stripe_customer_id: "cus_1", created_at: "2026-01-01" }],
    users: [{ id: "u1", brokerage_id: "brk1", user_type: "broker" }, { id: "staff1", brokerage_id: "brk0", platform_role: "superadmin" }], brokerages: [{ id: "brk1", plan_tier: "team" }],
    notifications: [], agent_action_ledger: [], subscription_tiers: [], platform_prospects: [], self_heal_events: [],
  })
  let stripeWrites = 0
  const two = { id: "sub_2", status: "active", metadata: { brokerage_id: "brk1" }, items: { data: [] } }
  G.__F2.stripe = { subscriptions: { retrieve: async () => two, cancel: async () => { stripeWrites++ }, update: async () => { stripeWrites++ } }, refunds: { create: async () => { stripeWrites++ } } }
  const send = async (id: string, type: string, object: object) => { G.__F2.event = { id, type, data: { object } }; const r: any = await quiet(() => POST(new Request("http://x", { method: "POST", body: "{}", headers: { "stripe-signature": "t" } }) as any)); return r.status as number }
  const session = { subscription: "sub_2", metadata: { brokerage_id: "brk1" } }
  const db = world("active"); G.__F2.db = db
  const s1 = await send("evt_c", "checkout.session.completed", session), s2 = await send("evt_s", "customer.subscription.created", two)
  check("a second subscription is not activated: the first stays, platform staff and the finance admin are told, no money moved",
    s1 === 200 && s2 === 200 && db.tables.subscriptions.length === 1 && db.tables.subscriptions[0].stripe_subscription_id === "sub_1" && db.tables.notifications.map((n: Row) => n.user_id).sort().join() === "staff1,u1" && /sub_2.*cus_1/.test(db.tables.notifications[0].body) && stripeWrites === 0, { s1, s2, n: db.tables.notifications, subs: db.tables.subscriptions })
  await send("evt_d", "customer.subscription.deleted", two)
  check("cancelling the held second one does not tell the tenant their access ended", db.tables.subscriptions[0].status === "active" && db.tables.notifications.length === 2)
  const row = db.tables.self_heal_events
  check("one durable exception row, escalated, however many events arrive", row.length === 1 && row[0].outcome === "escalated" && row[0].detail.recipient === "platform_staff" && /sub_2/.test(row[0].subject), row)
  const nobody = world("active"); G.__F2.db = nobody; nobody.tables.users = []
  const r4 = await send("evt_n", "checkout.session.completed", session)
  check("no platform staff to tell → 200, and the row says 'no recipient'", r4 === 200 && nobody.tables.self_heal_events[0]?.detail.recipient === "no recipient", { r4, row: nobody.tables.self_heal_events })
  const mute = world("active"); G.__F2.db = mute; mute.refusals.push({ table: "notifications", op: "insert", message: "refused" })
  const r5 = await send("evt_m", "checkout.session.completed", session)
  check("a refused notice does not fail the event: the row is on file → 200", r5 === 200 && mute.tables.self_heal_events?.length === 1, r5)
  const lost = world("trialing"); G.__F2.db = lost; lost.refusals.push({ table: "self_heal_events", op: "insert", message: "refused" })
  const r3 = await send("evt_l", "checkout.session.completed", session)
  check("adverse: the exception row is refused → non-2xx so it is redelivered", r3 >= 500 && lost.tables.subscriptions[0].stripe_subscription_id === "sub_1", r3)
  const due = world("past_due"); G.__F2.db = due
  await send("evt_due", "customer.subscription.created", two)
  check("a past_due first subscription also blocks a second", due.tables.subscriptions[0].stripe_subscription_id === "sub_1" && due.tables.notifications.length === 2, due.tables.subscriptions)
  const gone = world("cancelled"); G.__F2.db = gone
  await send("evt_p", "customer.subscription.created", two)
  check("positive: after the first is cancelled, a new subscription activates", gone.tables.subscriptions[0].stripe_subscription_id === "sub_2" && gone.tables.notifications.length === 0, gone.tables.subscriptions)
}

// ── negative controls ───────────────────────────────────────────────────────
const MUTATIONS: Array<[string, string, string, string]> = [
  ["a", "app/actions/billing.ts", "if (ownRows.some(isStripeBillingLive)) {", "if (false) {"],
  ["b", "app/api/billing/webhook/route.ts", "if (refused.length > 0) throw new Error(", "if (false) throw new Error("],
  ["b", "lib/billing/stripe-subscription-ops.ts", "if (boxed.kind === \"threw\") throw boxed.cause", "if (boxed.kind === \"threw\") return { kind: \"applied\", result: \"applied\" as T, ledgered: true }"],
  ["c", "lib/billing/dunning.ts", "if (priorError) throw", "if (false) throw"],
  ["d", "lib/finance/usage-metering.ts", "if (!events.ok || !logs.ok || !ai.ok) {", "if (false) {"],
  // the old single read restated: one request, cut at max-rows (FIXTURE MOVED, wave 160 F7: the AI ledger's one read is readAITokenLedger)
  ["d", "lib/usage/period.ts", /* FIXTURE MOVED (integration): the one read moved to this leaf */ "const { readRosterPages } = await import(\"@/lib/kernel/resolve-user-team\")", "const readRosterPages = async <T,>(page: any) => { const r = await page(0, 19999); return r.error ? { ok: false as const, error: String(r.error.message) } : { ok: true as const, rows: r.data as T[] } }"],
  ["h", "lib/billing/subscription-activation.ts", "return (rows.find(isStripeBillingLive)", "return (rows.find((r) => r.status === \"active\" || r.status === \"trialing\")"],
  ["h", "app/api/billing/webhook/route.ts", "if (rowErr) return", "if (false) return"],
  // the notice deciding the status, restated
  ["h", "app/api/billing/webhook/route.ts", "const recipient = notified > 0 ?", "if (notified === 0) return \"no recipient\"\n  const recipient = notified > 0 ?"],
  // the old invoice reader restated
  ["i", "lib/billing/stripe-status.ts", "obj?.parent?.subscription_details?.subscription ?? obj?.subscription", "obj?.subscription"],
  ["i", "lib/billing/stripe-subscription-ops.ts", "throw err\n  }", "return null\n  }"],
  ["e", "lib/providers/accounting/quickbooks.ts", "(id ? `&requestid=", "(!id ? `&requestid="],
  ["g", "lib/billing/stripe-subscription-ops.ts", "if (same(linked)) return linkedPriceId", "return linkedPriceId"],
  ["h", "app/actions/billing.ts", "await stripe.checkout.sessions.expire(other.id)", "void other"],
  ["h", "app/api/billing/webhook/route.ts", "const inForce = await otherLiveSubscription(supabase, brokerageId, sub.id)", "const inForce = null as { id: string; stripe_subscription_id: string } | null"],
  ["f", "lib/commission/agreement-onboarding.ts", "const UNSUPPORTED_STRUCTURE = /tier|sliding/i", "const UNSUPPORTED_STRUCTURE = /(?!)/"],
]

async function main() {
  const sections: Record<string, () => Promise<void>> = { a, b, c, d, e, f, g, h, i }
  console.log(`WAVE 160 F2 — money${ONLY ? ` (negative control, section ${ONLY})` : ""}`)
  for (const [k, run] of Object.entries(sections)) {
    if (ONLY && k !== ONLY) continue
    try { await run() } catch (err) { check(`section ${k} ran`, false, (err as Error).message) }
  }
  if (!ONLY && !process.env.W160_F2_NO_CONTROLS) {
    console.log("\n[negative controls] each defect re-introduced must turn its section red")
    for (const [key, file, find, replace] of MUTATIONS) {
      const path = join(ROOT, file), original = readFileSync(path, "utf8")
      if (!original.includes(find)) { check(`control ${key} (${file}): the mutation point exists`, false, find); continue }
      try {
        writeFileSync(path, original.replace(find, replace))
        const child = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], { env: { ...process.env, W160_F2_ONLY: key }, encoding: "utf8", timeout: 300_000 })
        const red = child.status === 1 && /✗ /.test(child.stdout) && !/✗ section \w ran/.test(child.stdout)
        check(`control ${key}: ${file} mutated → section ${key} goes red`, red, { status: child.status, tail: (child.stdout + child.stderr).slice(-400) })
      } finally { writeFileSync(path, original) }
    }
  }
  console.log(`\nWAVE160_F2: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
void main()
