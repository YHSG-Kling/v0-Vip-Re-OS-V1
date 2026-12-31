// test:wave160-lp2 — billing notices, the Functional cookie switch, receipts, visit linking, the deletion request door, the
// appraiser block, the counsel documents and the two loops. SIMULATED: in-memory database, stubbed Stripe / mail / staff bell,
// no network. Run under node's module hooks; W160LP2_ROOT points it at another tree (the red-at-base run).
import { existsSync, readFileSync, statSync, writeFileSync, unlinkSync, readdirSync } from "node:fs"
import { dirname, join, resolve as resolvePath } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = resolvePath(process.env.W160LP2_ROOT ?? process.cwd())
process.env.NEXT_PUBLIC_APP_URL = "https://app.vipagents.test"
delete process.env.STRIPE_SECRET_KEY
let passed = 0, failed = 0
const check = (label: string, ok: unknown, detail?: unknown) => {
  if (ok) { passed++; console.log(`  ✓ ${label}`) }
  else { failed++; console.log(`  ✗ ${label}${detail === undefined ? "" : ` — ${String(JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const J9 = (x: unknown) => JSON.stringify(x)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string): string => stripComments(raw(f))

// ═══ seams ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000160`
const B1 = u("b", 1), B2 = u("b", 2), U_SEAT = u("a", 1), U_PORTAL = u("a", 2), U_AGENT = u("a", 3), C_ANN = u("c", 1), S1 = u("e", 1), S2 = u("e", 2)
const G = globalThis as any
G.__LP2 = { mem: null as MemClient | null, seat: null as null | { id: string; email: string }, ctx: null as any, ledger: null as any, periodEnd: 0 }
G.__LP2.svc = () => {
  const m = G.__LP2.mem as MemClient
  return new Proxy(m, { get(t: any, k) {
    if (k === "auth") return { getUser: async () => ({ data: { user: G.__LP2.seat }, error: null }) }
    return typeof t[k] === "function" ? t[k].bind(t) : t[k]
  } })
}
globalThis.fetch = (async (...a: unknown[]) => { throw new Error(`network refused in proof: ${String(a[0]).slice(0, 80)}`) }) as typeof fetch

const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const OVERRIDE: Record<string, string> = {
  "lib/security/secret-crypto.ts": "export function encryptSecret(p){ return 'sealed:' + Buffer.from(String(p)).toString('base64') }; export function decryptSecret(s){ return typeof s === 'string' && s.startsWith('sealed:') ? Buffer.from(s.slice(7), 'base64').toString() : null }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__LP2.svc() }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__LP2.svc() }; export async function createServerClient(){ return globalThis.__LP2.svc() }",
}
const REPLACE: Record<string, string> = {
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return { ok: true } }",
  "lib/kernel/action-ledger.ts": `import * as real from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/kernel/action-ledger.ts")).href)}; export * from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/kernel/action-ledger.ts")).href)}; export async function withActionLedger(m, fn, o, c){ if (globalThis.__LP2.realLedger) return real.withActionLedger(m, fn, o, c); const L = globalThis.__LP2.ledger; if (!L) return await fn(); const key = m.idempotencyKey ?? m.action + ':' + m.subject.id + ':' + m.cycle; if (L.some((x) => x.key === key && x.status === 'executed')) return o.replay({ kind: 'replayed' }); const r = await fn(); L.push({ key, action: m.action, status: o?.settle?.(r)?.status ?? 'executed' }); return r }; export async function ledgerSessionAction(m, fn){ return globalThis.__LP2.ledger ? withActionLedger({ ...m, idempotencyKey: m.idempotencyKey ?? m.action + ':' + m.subject.id + ':' + globalThis.__LP2.ledger.length }, fn, { replay: () => ({ success: true }), settle: (r) => ({ status: r && r.ok === false ? 'failed' : 'executed' }) }) : await fn() }; export function resultFamily(r){ return r }`,
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }",
  "lib/providers/dispatch.ts": "export async function dispatchEmail(p){ (globalThis.__LP2.mail ||= []).push(p); return globalThis.__LP2.mailRefuses ? { success: false, providerKey: 'x', error: 'provider refused' } : { success: true, providerKey: 'x' } }",
  "lib/identity/get-agent-context.ts": "export async function getAgentContext(){ return globalThis.__LP2.ctx }",
  // FIXTURE MOVED (legal r4): a case may lend the platform client its own fake Stripe (__LP2.stripeClient); unset, it is unchanged.
  "lib/stripe.ts": "const own = { subscriptions: { update: async (id, p) => { (globalThis.__LP2.stripeUpdates ||= []).push([id, p]); return { cancel_at: globalThis.__LP2.periodEnd } } } }; export const stripe = new Proxy(own, { get(t, k){ const c = globalThis.__LP2.stripeClient; return c && k in c ? c[k] : t[k] } }); export async function getPlatformStripe(){ return stripe }",
  "lib/kernel/emit.ts": "export async function emitKernelEvent(e){ const L = globalThis.__LP2.mem?.tables?.lifecycle_events; if (!L || !e?.auditOnly) return {}; L.push({ id: 'ev' + L.length, event_type: e.event, entity_type: e.entityType, entity_id: e.entityId, metadata: e.metadata, created_at: new Date().toISOString() }); return { inserted: true, lifecycleEventId: 'ev' } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] } } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
// Only for what app/api/cron/billing-dunning/route.ts itself imports: everything but the lifecycle sweep is stood in.
const DUNNING_ROUTE_STUBS: Record<string, string> = {
  "@/lib/billing/dunning": "export async function runDunningSweep(){ return { stepsSent: 0 } }",
  "@/lib/billing/seat-sync": "export async function reconcileSubscriptionsFromStripe(){ return {} }",
  "@/lib/kernel/sponsor-conversion": "export async function runSponsorConversionSweep(){ return { reconciled: 0, expired: 0, issued: 0, escalated: 0, errors: [] } }",
  "@/app/actions/cron-kernel": "export async function createCronRunContextAction(){ return { success: true, data: { context_id: 'x' } } }; export async function recordCronStartAction(){}; export async function recordCronSuccessAction(){ globalThis.__LP2.cron.push('success') }; export async function recordCronFailureAction(i){ globalThis.__LP2.cron.push('failure:' + i.error) }",
  "@/lib/cron-auth": "export function verifyCronAuth(){ return null }",
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (DUNNING_ROUTE_STUBS[spec] !== undefined && /billing-dunning\/(\.lp2-mutant[^/]*|route\.ts)/.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(DUNNING_ROUTE_STUBS[spec]), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
} as any)

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __loadError: (e as Error).message } } }
let mutantN = 0
async function mutant(file: string, from: string | RegExp, to: string): Promise<any> {
  const src = raw(file)
  const out = src.replace(from, to)
  if (!src || out === src) return { __noMutation: true }
  const p = join(ROOT, dirname(file), `.lp2-mutant-${process.pid}-${++mutantN}.ts`)
  writeFileSync(p, out)
  try { return await import(pathToFileURL(p).href) } catch (e) { return { __loadError: (e as Error).message } } finally { unlinkSync(p) }
}
const quiet = async <T>(fn: () => Promise<T>): Promise<T | { __threw: string }> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } catch (err) { return { __threw: (err as Error).message } } finally { console.warn = w; console.error = e; console.log = l }
}
function world(extra: Record<string, Row[]> = {}, opts: { missingColumns?: Record<string, string[]> } = {}): MemClient {
  G.__LP2.seat = null; G.__LP2.ctx = null
  return (G.__LP2.mem = memSupabase({
    brokerages: [{ id: B1, name: "Alpha Realty", slug: "alpha", plan_tier: "brokerage" }, { id: B2, name: "Beta Realty", slug: "beta", plan_tier: "brokerage" }], global_settings: [], locations: [], teams: [],
    users: [{ id: U_SEAT, brokerage_id: B1, user_type: "broker_owner", email: "seat@example.test" }],
    contacts: [{ id: C_ANN, brokerage_id: B1, email: "ann@example.test", phone: "5551230000", contact_user_id: U_PORTAL, opt_out_channels: [] }],
    leads: [], lifecycle_events: [], self_heal_events: [], agent_action_ledger: [], support_tickets: [], billing_invoices: [], subscriptions: [], data_subject_requests: [], user_role_assignments: [], notifications: [],
    ...extra,
  }, { uuidIds: true, ...opts, unique: { support_tickets: [["id"]], agent_action_ledger: [["idempotency_key"]] } }))
}

// ═══ Stripe fixtures ═════════════════════════════════════════════════════════════════════════════════════════════════
const NOW = Date.now()
const END = Math.floor(NOW / 1000) + 5 * 86_400
const item = (over: any = {}, price: any = {}) => ({ current_period_end: END, price: { recurring: { interval: "month", interval_count: 1, usage_type: "licensed" }, product: { name: "Team plan" }, ...price }, ...over })
const stripeSub = (over: any = {}) => ({ id: "sub_lp2", status: "active", created: Math.floor(NOW / 1000), cancel_at_period_end: false, cancel_at: null, items: { data: [item()], has_more: false }, ...over })
const preview = (over: any = {}) => ({ currency: "usd", amount_due: 24900, automatic_tax: { enabled: false }, total_discount_amounts: [], lines: { has_more: false, data: [{ parent: { type: "subscription_item_details", subscription_item_details: { proration: false } } }] }, ...over })
const fakeStripe = (sub: any, pre: any) => ({ subscriptions: { retrieve: async () => sub }, invoices: { createPreview: async () => { if (pre instanceof Error) throw pre; return pre } } })
const YEARLY = stripeSub({ items: { data: [item({}, { recurring: { interval: "year", interval_count: 1 }, product: { name: "Brokerage plan" } })], has_more: false } })
// RULE MOVED BY THE OWNER (2026-12-29): a metered item used to HOLD the notice. It now sends the amount.
const mItem = (id: string, usage: string, name = "Team plan") => ({ ...item({}, { recurring: { interval: "month", interval_count: 1, usage_type: usage }, product: { name } }), id })
const mLine = (id: string, amount: number) => ({ amount, parent: { type: "subscription_item_details", subscription_item_details: { proration: false, subscription_item: id } } })
const meteredSub = (...items: any[]) => stripeSub({ items: { data: items, has_more: false } })
const meteredPreview = (total: number, ...lines: any[]) => preview({ amount_due: total, lines: { has_more: false, data: lines } })

async function main() {
  const OPS = "lib/billing/stripe-subscription-ops.ts"
  const ops = await load(OPS)
  const sent: any[] = [], alerts: any[] = []
  const send = async (p: any) => { sent.push(p); return { success: true } }
  const notifyStaff = async (_s: any, n: any) => { alerts.push(n); return 1 }
  const subRow = { id: S1, brokerage_id: B1, stripe_subscription_id: "sub_lp2" }
  const confirm = async (stripe: any, row = subRow, m = ops) => { sent.length = 0; alerts.length = 0; return quiet(() => m.sendSubscriptionConfirmation?.(G.__LP2.svc(), row, { send, stripe, notifyStaff })) as Promise<any> }
  const remind = async (stripe: any, kind = "renewal") => { sent.length = 0; alerts.length = 0; return quiet(() => ops.sendSubscriptionReminder?.(G.__LP2.svc(), subRow, { kind, cycle: `${kind}:2027-01`, aboutIso: new Date(END * 1000).toISOString() }, { send, stripe, notifyStaff, emit: async () => {} })) as Promise<any> }
  section("1 — subscription confirmation email (money MUST-PASS)")
  world()
  let r = await confirm(fakeStripe(stripeSub(), preview()))
  const c = sent[0]
  const states = (t: string, amount: string, freq: string) => t.includes(`${amount} USD`) && t.includes(`Billing frequency: ${freq}`) && /Next renewal date: [A-Z][a-z]+ \d{1,2}, \d{4}/.test(t) && t.includes("https://app.vipagents.test/settings/billing") && t.includes("\"Cancel subscription\"")
  check("1a confirmation states plan, $249.00 USD, monthly, the next renewal date and the online cancel link", !!c && states(c.text, "$249.00", "monthly") && c.text.includes("Plan: Team plan"), c ?? r)
  check("1b it goes from the billing lifecycle rail with a ledger cycle per subscription and recipient", c?.systemSource === "billing_lifecycle" && c?.ledger?.cycle === `confirmation:sub_lp2:${U_SEAT}` && c?.ledger?.subject?.id === S1, c?.ledger)
  const firstCycle = c?.ledger?.cycle
  r = await confirm(fakeStripe(stripeSub(), preview()))
  const again = sent[0]?.ledger?.cycle
  r = await confirm(fakeStripe({ ...stripeSub(), id: "sub_other" }, preview()), { id: S2, brokerage_id: B1, stripe_subscription_id: "sub_other" })
  check("1c asking again hands the ledger the SAME cycle (sent once); another subscription gets another (control)", !!firstCycle && again === firstCycle && !!sent[0]?.ledger?.cycle && sent[0].ledger.cycle !== firstCycle)
  world(); await confirm(fakeStripe(YEARLY, preview({ amount_due: 199000 })))
  check("1d CONTRAST a yearly plan states $1,990.00 USD and annually", !!sent[0] && states(sent[0].text, "$1,990.00", "annually") && !sent[0].text.includes("$249.00"), sent[0]?.text)
  const holds: Array<[string, any]> = [
    ["the preview fails", fakeStripe(stripeSub(), new Error("stripe down"))],
    ["a proration line", fakeStripe(stripeSub(), preview({ lines: { has_more: false, data: [{ parent: { type: "subscription_item_details", subscription_item_details: { proration: true } } }] } }))],
    ["no amount", fakeStripe(stripeSub(), preview({ amount_due: undefined }))],
  ]
  for (const [why, stripe] of holds) {
    world(); r = await confirm(stripe)
    check(`1e HELD when ${why}: no email, no number, one operator alert`, !!r?.held && sent.length === 0 && alerts.length === 1 && !/\$\d/.test(alerts[0].body) && (G.__LP2.mem.tables.self_heal_events ?? []).length === 1, { r, sent: sent.length, alerts: alerts.length })
  }
  world(); r = await confirm(fakeStripe(stripeSub({ cancel_at_period_end: true }), preview()))
  check("1f a subscription set to cancel gets no email and no alert", !!r && !r.__threw && !r.held && sent.length === 0 && alerts.length === 0, r)
  // ── metered subscriptions get the amount (RULE MOVED BY THE OWNER) ──
  const on = "Amount based on usage through [A-Z][a-z]+ \\d{1,2}, \\d{4} at \\d{1,2}:\\d\\d [AP]M [A-Z]{2,5}: "
  const said = (amount: string) => new RegExp(on + amount.replace("$", "\\$") + " USD")
  const both = fakeStripe(meteredSub(mItem("si_fix", "licensed"), mItem("si_use", "metered")), meteredPreview(31240, mLine("si_fix", 24900), mLine("si_use", 6340)))
  world(); await confirm(both)
  const t1 = sent[0]?.text ?? ""
  check("1r fixed plus metered: the total from Stripe, the date, both parts, and that it can change", said("$312.40").test(t1) && t1.includes("Fixed recurring portion: $249.00 USD") && t1.includes("Usage recorded so far: $63.40 USD") && /Usage until the billing period ends can change the final total/.test(t1) && alerts.length === 0 && !t1.includes("Plan: Team plan + Team plan"), t1 || r)
  world(); await confirm(fakeStripe(meteredSub(mItem("si_use", "metered")), meteredPreview(1250, mLine("si_use", 1250))))
  check("1s metered only: the usage to date is stated with a $0.00 fixed portion", said("$12.50").test(sent[0]?.text ?? "") && sent[0].text.includes("Fixed recurring portion: $0.00 USD") && sent[0].text.includes("Usage recorded so far: $12.50 USD"), sent[0]?.text)
  world(); await confirm(fakeStripe(meteredSub(mItem("si_fix", "licensed"), mItem("si_use", "metered")), meteredPreview(24900, mLine("si_fix", 24900), mLine("si_use", 0))))
  check("1t zero usage so far states $0.00 usage to date and the fixed amount", sent[0]?.text?.includes("Usage recorded so far: $0.00 USD") && sent[0].text.includes("Fixed recurring portion: $249.00 USD") && said("$249.00").test(sent[0].text), sent[0]?.text)
  world(); await confirm(fakeStripe(meteredSub(mItem("si_use", "metered")), meteredPreview(0)))
  check("1t a metered-only preview with no line and $0 is still sent", said("$0.00").test(sent[0]?.text ?? ""), sent[0]?.text ?? alerts[0])
  world(); await confirm(fakeStripe(meteredSub(mItem("si_use", "metered")), meteredPreview(500, mLine("si_unknown", 500))))
  check("1u CONTRAST lines that cannot be attributed: the total is stated with no invented split", said("$5.00").test(sent[0]?.text ?? "") && !/Fixed recurring portion|Usage recorded so far/.test(sent[0].text), sent[0]?.text)
  world(); await confirm(fakeStripe(meteredSub(mItem("si_use", "metered")), preview({ currency: "eur" })))
  check("1u CONTROL a metered subscription is still held on an unknown currency", sent.length === 0 && alerts.length === 1)

  check("1v the billing webhook sends the confirmation once the row is linked", (code("app/api/billing/webhook/route.ts").match(/await confirmByEmail\(/g) ?? []).length === 2 && /sendSubscriptionConfirmation\(svc, row\)/.test(code("app/api/billing/webhook/route.ts")))

  section("1b — cancelling: one reach, ledgered, Stripe's own end date")
  const oversight = await load("lib/auth/agent-work-oversight.ts")
  const mayCancel = async (userId: string, userType: string) => !!((await quiet(() => oversight.assertSubscriptionCancelReach?.(G.__LP2.svc(), { userId, brokerageId: B1, userType }))) as any)?.ok
  world({ brokerages: [{ id: B1, plan_tier: "solo_agent", billing_metadata: { provisioning: { owner_user_id: U_AGENT } } }], users: [{ id: U_AGENT, brokerage_id: B1, user_type: "agent" }, { id: U_SEAT, brokerage_id: B1, user_type: "agent" }] })
  check("1w the solo owner of record may cancel; another agent may not (control)", await mayCancel(U_AGENT, "agent") && !(await mayCancel(U_SEAT, "agent")))
  const billing = await load("app/actions/billing.ts")
  const periodEnd = END + 100
  const cancelWorld = () => { const m = world({ brokerages: [{ id: B1, plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U_SEAT } } }], subscriptions: [{ id: S1, brokerage_id: B1, status: "active", stripe_subscription_id: "sub_lp2", current_period_end: new Date(END * 1000).toISOString(), cancel_at: null }] }); G.__LP2.ctx = { isAuthenticated: true, userId: U_SEAT, brokerageId: B1, userType: "broker_owner" }; G.__LP2.periodEnd = periodEnd; G.__LP2.ledger = []; G.__LP2.stripeUpdates = []; return m }
  let cm: any = cancelWorld()
  const cancelled: any = await quiet(() => billing.cancelSubscription?.(S1))
  check("1x cancel sets Stripe to end at period end, stores Stripe's end date (not now), and is ledgered", J9(G.__LP2.stripeUpdates) === J9([["sub_lp2", { cancel_at_period_end: true }]]) && cm.tables.subscriptions[0].cancel_at === new Date(periodEnd * 1000).toISOString() && G.__LP2.ledger.some((l: any) => l.action === "billing.subscription.cancel_at_period_end"), { cancelled, row: cm.tables.subscriptions[0] })
  cm = cancelWorld(); G.__LP2.ctx = { ...G.__LP2.ctx, brokerageId: B2 }
  await quiet(() => billing.cancelSubscription?.(S1))
  check("1y another tenant's seat cannot cancel it", G.__LP2.stripeUpdates.length === 0 && cm.tables.subscriptions[0].cancel_at === null)
  G.__LP2.ledger = null

  // ── r8, the recovered checklist ──
  section("1c — the recovered checklist: Stripe's own amounts, the brokerage's zone, who may cancel, Stripe calls")
  for (const [label, over] of [["$199.20 with a 20% coupon", { amount_due: 19920, total_discount_amounts: [{ amount: 4980 }] }], ["$344.00 for 5 seats", { amount_due: 34400 }], ["$268.92 with tax", { amount_due: 26892, automatic_tax: { enabled: true, status: "complete" } }]] as const) {
    world(); await confirm(fakeStripe(stripeSub(), preview(over)))
    check(`1g the email states Stripe's own ${label}, that it renews automatically and how to cancel`, !!sent[0]?.text?.includes(label.split(" ")[0] + " USD") && /renews automatically/.test(sent[0].text) && sent[0].text.includes("/settings/billing"), sent[0]?.text ?? alerts[0])
  }
  world(); const quarterly = stripeSub(); quarterly.items.data[0].price.recurring = { interval: "month", interval_count: 3 }
  await confirm(fakeStripe(quarterly, preview()))
  check("1h a three-month term reads 'every 3 months'", !!sent[0]?.text?.includes("Billing frequency: every 3 months"), sent[0]?.text ?? alerts[0])
  world(); await confirm(fakeStripe(stripeSub(), preview({ automatic_tax: { enabled: true, status: "requires_location_inputs" } })))
  check("1i HELD while tax is unfinished: no email, an operator alert", sent.length === 0 && alerts.length === 1 && /tax/.test(alerts[0].body), alerts)
  world({ users: [] }); await confirm(fakeStripe(stripeSub(), preview()))
  check("1j HELD with no recipient: no email, an operator alert", sent.length === 0 && alerts.length === 1, { sent: sent.length, alerts })
  const zm: any = world({ global_settings: [{ brokerage_id: B1, timezone: "Pacific/Honolulu" }] }); await confirm(fakeStripe(stripeSub(), preview()))
  const inZone = new Date(END * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "Pacific/Honolulu" })
  check("1k the date and the cancel-by time are in the brokerage's zone", !!zm && !!sent[0]?.text?.includes(inZone) && /[AP]M HST/.test(sent[0].text), sent[0]?.text)
  world({ brokerages: [{ id: B1, plan_tier: "team", billing_metadata: { provisioning: { owner_user_id: U_AGENT } } }], users: [{ id: U_AGENT, brokerage_id: B1, user_type: "team_lead" }, { id: U_SEAT, brokerage_id: B1, user_type: "agent" }] })
  const tl = await load("lib/auth/agent-work-oversight.ts")
  const tlCan = async (id: string, userType: string) => !!((await quiet(() => tl.assertSubscriptionCancelReach?.(G.__LP2.svc(), { userId: id, brokerageId: B1, userType }))) as any)?.ok
  check("1l a team-lead owner of record may cancel online; an agent on the team may not", await tlCan(U_AGENT, "team_lead") && !(await tlCan(U_SEAT, "agent")))
  const old = { id: S1, brokerage_id: B1, stripe_subscription_id: "sub_lp2", created_at: new Date(Date.now() - 90 * 86_400_000).toISOString() }
  world(); let calls = 0
  const counted: any = fakeStripe(stripeSub(), preview()); const realGet = counted.subscriptions.retrieve.bind(counted.subscriptions)
  counted.subscriptions.retrieve = async (...a: any[]) => { calls++; return realGet(...a) }
  await confirm(counted, old)
  const quietOld = calls
  await confirm(counted)
  check("1m the daily retry calls no Stripe for a subscription past the window (CONTROL: a new one is read)", quietOld === 0 && calls > 0, { quietOld, calls })

  section("2 — the renewal and trial reminders state the charge")
  world(); r = await remind(fakeStripe(stripeSub(), preview()))
  check("2a the renewal reminder states $249.00 USD and the cancel link", !!sent[0]?.text?.includes("$249.00 USD") && sent[0].text.includes("/settings/billing"), sent[0]?.text ?? r)
  world(); await remind(fakeStripe(stripeSub({ status: "trialing" }), preview()), "trial_end")
  check("2b the trial-end reminder states the first charge", !!sent[0]?.text?.includes("$249.00 USD"), sent[0]?.text ?? alerts[0])
  world(); await remind(fakeStripe(stripeSub(), new Error("stripe down")))
  check("2c CONTROL with no preview there is no invented number", sent.every((s) => !/\$\d/.test(s.text)), sent[0]?.text)

  section("3 — Functional cookies have a switch")
  const cc = await load("lib/kernel/compliance/consent-component.ts")
  const off = cc.serializeSiteChoices?.({ ackVersion: cc.siteAcknowledgmentVersion(), analytics: true, marketing: true, functional: false, gpcSeen: false, chosenAtMs: NOW })
  check("3a turning Functional off is stored and read back", cc.siteTrackingChoices?.({ cookieValue: off, gpc: false })?.functional === false, off)
  check("3b CONTRAST a choice stored before the switch reads as on; an opt-in region with no choice reads off", cc.siteTrackingChoices?.({ cookieValue: encodeURIComponent(`v1|${cc.siteAcknowledgmentVersion()}|a1|m1|g0|1800000000`), gpc: false })?.functional === true && cc.siteTrackingChoices?.({ cookieValue: null, gpc: false, optInRegion: true })?.functional === false)
  const necessaryOnly = cc.siteTrackingChoices?.({ cookieValue: encodeURIComponent(`v1|${cc.siteAcknowledgmentVersion()}|a0|m0|g0|1800000000`), gpc: false })
  check("3h a necessary-only choice stored before the switch carries forward as OFF", necessaryOnly?.functional === false && necessaryOnly?.basis === "chosen", necessaryOnly)
  check("3c the banner shows a Functional switch", (cc.SITE_NOTICE_CATEGORIES ?? []).some((c: any) => c.wording === "cookie_category_functional" && c.switchId === "functional"))
  const ref = await load("app/api/ref/route.ts")
  const { NextRequest } = await import("next/server")
  // FIXTURE MOVED (r8 E): an unknown region now counts as opt-in, so the default-on control names a notice-and-choice country.
  const hit = async (cookie: string | null, country: string | null = "US") => { const res: any = await quiet(() => ref.GET?.(new NextRequest("https://app.vipagents.test/api/ref?code=PARTNER1", { headers: { ...(cookie ? { cookie } : {}), ...(country ? { "x-vercel-ip-country": country } : {}) } }))); return !!res?.cookies?.get?.("vip_aff_ref") }
  check("3d the partner-link cookie is set by default (control) and not set when Functional is off", await hit(null) === true && await hit(`vip_privacy_choices=${off}`) === false)
  const chose = encodeURIComponent(["v1", "website-acknowledgment-2026-12-04.draft", "a0", "m0", "g0", "1798000000", "f1"].join("|"))
  check("3e a European visitor who has made no choice gets no partner-link cookie; nor does an unknown region", await hit(null, "DE") === false && await hit(null, "GB") === false && await hit(null, null) === false)
  check("3f CONTRAST the same European visitor who turned Functional on gets it", await hit(`vip_privacy_choices=${chose}`, "DE") === true)
  const signupSrc = code("app/actions/auth/signup-brokerage.ts")
  check("3g the signup door passes the same opt-in-region signal", /optInRegion: isOptInRegionCountry\(\(await headers\(\)\)\.get\("x-vercel-ip-country"\)\)/.test(signupSrc))
  check("3e both chat widgets and sign-up ask the choice before keeping or using an identifier", /browserAllowsFunctional\(\)/.test(code("app/widget/chat/widget-chat-client.tsx")) && /browserAllowsFunctional\(\)/.test(code("app/widget/[brokerageSlug]/widget-chat-client.tsx")) && /functional \? jar\.get\(AFFILIATE_REF_COOKIE\)/.test(code("app/actions/auth/signup-brokerage.ts")))

  section("4 — a receipt names the signed-in person, from the session (driven)")
  const TOS = "app/actions/public/tos-acceptance.ts"
  const tosMod = await load(TOS)
  const tw = (opts: Parameters<typeof world>[1] = {}) => world({ users: [{ id: U_SEAT, brokerage_id: B1, user_type: "broker_owner", email: "seat@example.test" }], platform_settings: [{ tos_version: "2026-07-01", product_brand: "VIPAgents.ai" }], platform_tos_acceptances: [], superadmin_audit_log: [] }, opts)
  const accept = async (email: string, signedIn: boolean, m: any = tosMod, opts: Parameters<typeof world>[1] = {}) => {
    const db: any = tw(opts); G.__LP2.seat = signedIn ? { id: U_SEAT, email: "seat@example.test" } : null
    const res: any = await quiet(() => m.recordTosAcceptanceAction?.({ email, version: "2026-07-01" }))
    return { res, rows: db.tables.platform_tos_acceptances as any[] }
  }
  const signed = await accept("seat@example.test", true), anon = await accept("new@example.test", false)
  check("4a a signed-in signer's receipt carries their users.id; an anonymous sign-up's carries none", signed.res?.ok && signed.rows.length === 1 && signed.rows[0].actor_user_id === U_SEAT && anon.res?.ok && anon.rows.length === 1 && !anon.rows[0].actor_user_id, { signed, anon })
  const mutated = await mutant(TOS, "const signed = actor ? { actor_user_id: actor.userId } : {}", "const signed = {}")
  const lost = await accept("seat@example.test", true, mutated)
  check("4b CONTROL without the write the receipt names nobody", !mutated.__noMutation && !mutated.__loadError && lost.rows.length === 1 && !lost.rows[0].actor_user_id, { e: mutated.__loadError, rows: lost.rows })
  const before = await accept("seat@example.test", true, tosMod, { missingColumns: { platform_tos_acceptances: ["actor_user_id"] } })
  check("4c before packet m1605 the receipt is still written, without the column", before.res?.ok && before.rows.length === 1 && !("actor_user_id" in before.rows[0]) && !!before.rows[0].content_sha256, before)
  const m1605 = raw("supabase/migrations/m1605-an-acceptance-receipt-names-the-signed-in-person.sql").split("\n").filter((l) => !l.startsWith("--")).join("\n")
  const onlyAdds = (sql: string) => /ADD COLUMN actor_user_id uuid REFERENCES public\.users\(id\);/.test(sql) && !/TRIGGER|UPDATE|DELETE|DROP|DEFAULT|NOT NULL;|INSERT/i.test(sql.replace("WHERE actor_user_id IS NOT NULL", ""))
  check("4d m1605 only adds an empty column (and its index): no trigger, no backfill (CONTROL: a backfill is caught)", onlyAdds(m1605) && !onlyAdds(m1605 + "\nUPDATE public.platform_tos_acceptances SET actor_user_id = NULL"), m1605)
  section("5 — visit linking never crosses brokerages")
  const RES = "lib/lead-intelligence/visitor-identity-resolver.ts"
  const resolver = await load(RES)
  const ask = async (m: any, brokerageId: string, credential: any) => { const out: any = await quiet(() => m.resolveFirstPartyIdentity?.(G.__LP2.svc(), { brokerageId, credential })); return out?.ok ? out.subject.id : null }
  world()
  check("5a the signed-in portal seat links inside its own brokerage (control) and nowhere else", await ask(resolver, B1, { kind: "portal_session", authUserId: U_PORTAL }) === C_ANN && await ask(resolver, B2, { kind: "portal_session", authUserId: U_PORTAL }) === null)
  // The tenant is pinned twice (the match, then the opt-out read): the mutation removes both.
  const crossing = await mutant(RES, /\.eq\("brokerage_id", brokerageId\)/g, "")
  check("5b MUTATION without the tenant predicate the other brokerage links", !crossing.__noMutation && !crossing.__loadError && await ask(crossing, B2, { kind: "portal_session", authUserId: U_PORTAL }) === C_ANN, crossing.__noMutation ?? crossing.__loadError)

  section("6 — account deletion: the procedure and the request door")
  const proc = raw("docs/operations/POST-TERMINATION-DATA-DELETION-PROCEDURE.md")
  const keep = proc
  const support = await load("app/actions/support.ts")
  const T_DEL = "d0000009-0000-4000-8000-000000000160"
  const as = (id: string, userType: string, email: string) => { G.__LP2.seat = { id, email }; G.__LP2.ctx = { isAuthenticated: true, userId: id, brokerageId: B1, userType, agentId: null } }
  const dw = (extra: Record<string, Row[]> = {}) => { G.__LP2.ledger = null; return world({ users: [{ id: U_SEAT, brokerage_id: B1, user_type: "broker_owner" }, { id: U_AGENT, brokerage_id: B1, user_type: "agent" }], brokerages: [{ id: B1, plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U_SEAT } } }], ...extra }) }
  const req = async (scope: string, email: string, m = support) => quiet(() => m.requestAccountDeletion?.({ scope, confirmEmail: email })) as Promise<any>
  let dr: any = dw(); as(U_AGENT, "agent", "agent@example.test")
  const a1 = await req("seat", "agent@example.test"), a2 = await req("seat", "agent@example.test")
  check("6a one person asks: one platform-lane deletion ticket; asking again is the same one", a1?.ok && a2?.already === true && a2.id === a1.id && dr.tables.support_tickets.length === 1 && dr.tables.support_tickets[0].category === "account_deletion" && dr.tables.support_tickets[0].lane === "tenant_to_platform" && /records are not theirs/.test(dr.tables.support_tickets[0].description), { a1, a2 })
  dr = dw(); as(U_AGENT, "agent", "agent@example.test")
  const t1x = await req("tenant", "agent@example.test"), w1 = await req("seat", "someone@example.test")
  check("6b an agent cannot ask for the brokerage account; a wrong email records nothing", /brokerage owner/.test(t1x?.error ?? "") && /exactly/.test(w1?.error ?? "") && dr.tables.support_tickets.length === 0, { t1x, w1 })
  dr = dw({ billing_invoices: [{ id: "i1", brokerage_id: B1, status: "open" }] }); as(U_SEAT, "broker_owner", "seat@example.test")
  const owes = await req("seat", "seat@example.test")
  check("6c the owner of record who owes money is refused, whichever button", /outstanding/.test(owes?.error ?? "") && dr.tables.support_tickets.length === 0, owes)
  dr = dw({ data_subject_requests: [{ id: "d1", brokerage_id: B1, status: "received", subject_user_id: U_AGENT }] }); as(U_AGENT, "agent", "agent@example.test")
  const open = await req("seat", "agent@example.test")
  check("6d an open data request refuses", /data request/.test(open?.error ?? "") && dr.tables.support_tickets.length === 0, open)
  dr = dw(); as(U_AGENT, "agent", "agent@example.test")
  const first = await req("seat", "agent@example.test")
  dr.tables.support_tickets[0] = { ...dr.tables.support_tickets[0], brokerage_id: B2, lane: "user_to_brokerage" }
  // One quiet() around both: two concurrent ones would leave the console muted.
  const call = () => support.requestAccountDeletion?.({ scope: "seat", confirmEmail: "agent@example.test" })
  const pair: any = await quiet(() => Promise.all([call(), call()]))
  const [s1x, s2x] = Array.isArray(pair) ? pair : [null, null]
  check("6e a squatted key: the request is still recorded, and two concurrent calls make one ticket", first?.ok && s1x?.ok && s2x?.ok && s1x.id === s2x.id && s1x.id !== first.id && dr.tables.support_tickets.length === 2, { s1x, s2x, n: dr.tables.support_tickets.length })
  dr = dw({ support_tickets: [] }); as(U_SEAT, "broker_owner", "seat@example.test")
  const whole = await req("tenant", "seat@example.test")
  check("6f the owner may ask for the brokerage account, and nothing is deleted", whole?.ok && dr.tables.support_tickets[0]?.subject.includes("brokerage account") && !dr.writes.some((w: any) => w.op === "delete"), whole)
  // ── r8 C: the request records its own triage; no model ever answers a deletion request; the tenant's AI gate binds both lanes ──
  const triage = await load("lib/support/ticket-triage.ts"), slaC = await load("lib/support/support-sla.ts")
  dr = dw(); as(U_AGENT, "agent", "agent@example.test")
  const asked = await req("seat", "agent@example.test")
  const told = dr.tables.notifications.filter((n: any) => n.user_id === U_AGENT)
  const evidence = dr.tables.lifecycle_events.filter((e: any) => e.event_type === "support.ticket_triaged" && e.entity_id === asked?.id)
  const retriaged: any[] = []
  await quiet(() => slaC.runSupportLoopSweep?.(G.__LP2.svc(), { now: new Date(Date.now() + 40 * 60_000), triage: async (_s: any, i: any) => { retriaged.push(i); return { evented: true } } }))
  check("6y the request records its own triage, so the hourly sweep never re-triages it", asked?.ok && evidence.length === 1 && retriaged.length === 0, { evidence: evidence.length, retriaged: retriaged.length })
  check("6y-2 the requester is answered only with the fixed wording: what goes and what the law keeps, then a person", told.length === 1 && told[0].type === "account_deletion_received" && told[0].body === slaC.DELETION_ACKNOWLEDGEMENT && /What goes:/.test(told[0].body) && /the law or proof requires us to keep:/.test(told[0].body) && /A person handles it/.test(told[0].body) && told[0].body.length <= 900, told)
  const drive = async (mod: any, over: Row, allowed: boolean) => {
    const m: any = dw(); const calls = { gate: 0, model: 0 }
    m.tables.support_tickets.push({ id: T_DEL, brokerage_id: B1, submitted_by_user_id: U_SEAT, lane: "tenant_to_platform", subject: "Account deletion request: the brokerage account", category: "account_deletion", priority: "high", status: "open" })
    await quiet(() => mod.triageSupportTicket?.(G.__LP2.svc(), { ticketId: T_DEL, brokerageId: B1, lane: "tenant_to_platform", subject: "Account deletion request: the brokerage account", description: "x", category: "account_deletion", priority: "high", submitterUserId: U_SEAT, ...over }, {
      afford: async () => { calls.gate++; return { allowed, reason: allowed ? "ok" : "AI is off for this tenant" } },
      model: async () => { calls.model++; return { category: "general", priority: "high", operation: null, summary: "s", answer: "Deleting removes your data.", groundedIn: [], needsHuman: true, confidence: 0.9 } },
    }))
    return { ...calls, sent: m.tables.notifications.filter((n: any) => n.user_id === U_SEAT).map((n: any) => n.type) }
  }
  const d1 = await drive(triage, {}, false), d2 = await drive(triage, {}, true)
  check("6z a deletion ticket: no model with the AI gate refusing or allowing, only the fixed wording", d1.model === 0 && d2.model === 0 && J9(d1.sent) === J9(["account_deletion_received"]) && J9(d2.sent) === J9(["account_deletion_received"]), { d1, d2 })
  const p1 = await drive(triage, { category: "general", subject: "Invoices look wrong" }, false), p2 = await drive(triage, { category: "general", subject: "Invoices look wrong" }, true)
  check("6z-2 a platform-lane ticket consults the tenant's AI gate: refused = no model (CONTRAST allowed = one call)", p1.gate === 1 && p1.model === 0 && p2.gate === 1 && p2.model === 1, { p1, p2 })
  const unguarded = await mutant("lib/support/ticket-triage.ts", "const deletion = input.category === DELETION_CATEGORY", "const deletion = false")
  const d3 = await drive(unguarded, {}, true)
  check("6z-3 CONTROL without the deletion rule a model reads the request", !unguarded.__noMutation && !unguarded.__loadError && d3.model === 1, { e: unguarded.__loadError, d3 })
  check("6t acceptance receipts and invoices are kept", /\| Acceptance receipts \| KEEP/.test(keep) && /\| Invoices, subscription history, payment records \|/.test(keep))
  check("6u who runs it, how it is evidenced, and that no job exists", /## 2\. Who runs it/.test(proc) && /## 5\. How it is evidenced/.test(proc) && /No deletion job\s+exists/.test(proc))
  check("6v CONTROL a copy without the receipts row is caught", !/\| Acceptance receipts \| KEEP/.test(keep.replace(/\| Acceptance receipts[^\n]*/, "")))
  check("6v-2 the procedure keeps contacts (their consent rows cascade) and leaves the day count to the owner", /Never delete a `contacts` row/.test(proc) && /owner's decision and is not made/.test(proc) && /REFERENCES public\.contacts\(id\) ON DELETE CASCADE/.test(raw("supabase/migrations/063-rpcs-and-rls-fixes.sql")))
  check("6w inactivity is labelled an exception with its likely source; provider deletes run before rows; no automatic retry; keep no clock", /EXCEPTION to "deletion runs only when the account holder asks"/.test(proc) && /740 ILCS\s+14\/15\(a\) \(not re-read; counsel to\s+confirm\)/.test(proc) && proc.indexOf("Voice and avatar FIRST") > 0 && proc.indexOf("Voice and avatar FIRST") < proc.indexOf("Only then remove") && /no automatic retry/.test(proc) && /Keep no clock/.test(proc))
  // WORDING MOVED (2026-12-30, owner ruling "clear the counsel wording"): WAS /Counsel to confirm; not reviewed/. The note keeps its
  // honesty in plain words: the citations are marked not re-read, are examples only, and the longest window governs. CONTROL: the
  // same test refuses the retired counsel sentence, and refuses a note that drops the not-re-read marker.
  const exportNote = (src: string) => /Examples to check before removing any copy \(section numbers not re-read\)/.test(src) && /These are examples, not every rule: the longest window that applies to a record governs\./.test(src) && !/counsel/i.test(stripComments(src))
  check("6x the export note marks its citations not re-read and says the longest window governs, with no counsel wording; CONTROL the retired counsel sentence and a note without the marker are refused",
    exportNote(raw("lib/platform/tenant-export.ts")) && !exportNote("`Examples to check before removing any copy: 22 TAC 535.2(h). Counsel to confirm; not reviewed.`") && !exportNote("`Examples to check before removing any copy: x. These are examples, not every rule: the longest window that applies to a record governs.`"))
  check("6n the card is on My Profile", /<AccountDeletionCard /.test(code("app/dashboard/profile/page.tsx")) && /requestAccountDeletion\(\{ scope, confirmEmail/.test(code("app/dashboard/profile/account-deletion-card.tsx")))


  section("9 — the two loops (SIMULATED journeys)")
  const SLA = "lib/support/support-sla.ts"
  const sla = await load(SLA)
  const STAFF = u("a", 8), T1 = u("d", 1)
  const ms = (iso: string) => new Date(iso)
  // Created on a Friday: two BUSINESS days later is Tuesday 2026-01-06.
  const dWorld = (over: Row = {}) => { G.__LP2.ledger = []; return world({
    users: [{ id: STAFF, brokerage_id: B2, user_type: "admin", platform_role: "support" }, { id: U_SEAT, brokerage_id: B1, user_type: "broker_owner", platform_role: null }],
    support_tickets: [{ id: T1, brokerage_id: B1, submitted_by_user_id: U_SEAT, lane: "tenant_to_platform", subject: "Account deletion request: the brokerage account", category: "account_deletion", priority: "high", status: "open", created_at: "2026-01-02T10:00:00Z", first_response_at: null, resolved_at: null, ...over }],
    notifications: [],
  }) }
  const bells = (m: MemClient) => ((m as any).tables.notifications as any[]).filter((n) => n.user_id === STAFF).map((n) => n.type)
  const tick = async (m: any, at: string, mod = sla) => quiet(() => mod.runSupportSlaSweep?.(m, ms(at))) as Promise<any>
  let dm = dWorld()
  await tick(dm, "2026-01-04T12:00:00Z")
  check("9a weekend: a Friday request is not reminded or breached on Sunday", bells(dm).length === 0, bells(dm))
  await tick(dm, "2026-01-05T11:00:00Z"); await tick(dm, "2026-01-05T11:00:00Z")
  check("9b before the acknowledgement target: one reminder across two ticks", J9(bells(dm)) === J9(["support_deletion_first_response_due_soon"]), bells(dm))
  await tick(dm, "2026-01-06T11:00:00Z"); await tick(dm, "2026-01-06T12:00:00Z")
  check("9c at the acknowledgement target: one escalation", bells(dm).filter((t) => t === "support_sla_breach_first_response").length === 1 && bells(dm).length === 2, bells(dm))
  ;(dm as any).tables.support_tickets[0].first_response_at = "2026-01-06T13:00:00Z"
  await tick(dm, "2026-01-27T11:00:00Z"); await tick(dm, "2026-02-01T11:00:00Z"); await tick(dm, "2026-02-01T12:00:00Z")
  check("9d day 23 and day 30: one reminder before and one at the completion target, each a ledger row", J9(bells(dm).slice(2)) === J9(["support_deletion_resolution_due_soon", "support_sla_breach_resolution"]) && G.__LP2.ledger.filter((l: any) => l.action === "account.deletion.sla_reminder" && l.status === "executed").length === 4 && (dm as any).tables.support_tickets.length === 1, { b: bells(dm), l: G.__LP2.ledger })
  const noStage = await mutant(SLA, "await remindDeletion(svc, t, now, result)", "")
  dm = dWorld(); await tick(dm, "2026-02-01T11:00:00Z", noStage)
  check("9e CONTROL without the stage nobody is reminded", !noStage.__noMutation && !noStage.__loadError && bells(dm).length === 0, noStage.__loadError)
  const calendar = await mutant(SLA, "if (d !== 0 && d !== 6) left -= 1", "left -= 1")
  dm = dWorld(); await tick(dm, "2026-01-04T12:00:00Z", calendar)
  check("9f CONTROL counting weekends escalates on Sunday", bells(dm).includes("support_sla_breach_first_response"), bells(dm))
  // completed while the escalation is in flight: the dedupe read is the moment staff resolve it.
  dm = dWorld()
  const closing = new Proxy(dm as any, { get(t: any, k) { if (k !== "from") return t[k]; return (table: string) => { if (table === "notifications") t.tables.support_tickets[0].status = "resolved"; return t.from(table) } } })
  await tick(closing, "2026-02-01T11:00:00Z")
  check("9g completed mid-escalation: nobody is told and the next tick finds nothing", bells(dm).length === 0 && (await tick(dm, "2026-02-02T11:00:00Z"))?.open === 0, bells(dm))
  dm = dWorld()
  const unreadable = new Proxy(dm as any, { get(t: any, k) { if (k !== "from") return t[k]; return (table: string) => table === "support_tickets" ? { select: () => ({ in: () => ({ limit: async () => ({ data: null, error: { message: "refused" } }) }) }) } : t.from(table) } })
  check("9h an unreadable queue is a failed run, never a clean zero", /could not read/.test((await tick(unreadable, "2026-02-01T11:00:00Z"))?.__threw ?? ""))
  dm = dWorld({ category: "general" }); await tick(dm, "2026-01-02T15:00:00Z")
  check("9i CONTRAST an ordinary high ticket keeps the 4-hour clock", bells(dm).includes("support_sla_breach_first_response"), bells(dm))
  check("9j the request door files the deletion category and only platform staff close it", /category: DELETION_CATEGORY/.test(code("app/actions/support.ts")) && /category === "account_deletion"\) return \{ ok: false/.test(code("app/actions/support.ts")) && /account\.deletion\.closed/.test(code("app/actions/superadmin/support-console.ts")) && /account_deletion_outcome/.test(code("app/actions/superadmin/support-console.ts")))
  // 9k (r8): DRIVEN. The loop must ACT (so the check separates this change from the code before it), with no model call and no delete.
  const am9 = dWorld(); let deletes = 0
  const watch = new Proxy(am9 as any, { get(t: any, k) { if (k !== "from") return t[k]; return (table: string) => { const q = t.from(table); return new Proxy(q, { get(o: any, m) { if (m === "delete") deletes++; return typeof o[m] === "function" ? o[m].bind(o) : o[m] } }) } } })
  await tick(watch, "2026-01-05T11:00:00Z")
  check("9k the deletion reminder is raised with no delete, and its source calls no model", J9(bells(am9)) === J9(["support_deletion_first_response_due_soon"]) && deletes === 0 && !/\.delete\(|@\/lib\/ai\/|generateText/.test(code(SLA)) && !/@\/lib\/ai\/|generateText/.test(code(OPS)), { b: bells(am9), deletes })

  // ── the annual renewal ──
  const DAY = 86_400_000, T0 = Date.now()
  const U_STAFF9 = "a0000009-0000-4000-8000-000000000160"
  // The billing loop runs on the REAL action ledger (its unique idempotency key is the once-only guarantee under test).
  G.__LP2.realLedger = true
  const rWorld = (o: { daysLeft: number; term?: number; start?: boolean; over?: Row } ) => { G.__LP2.ledger = []
    const end = T0 + o.daysLeft * DAY
    return world({
      users: [{ id: U_SEAT, brokerage_id: B1, user_type: "broker_owner", email: "seat@example.test" }],
      brokerages: [{ id: B1, name: "Alpha Realty", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U_SEAT } } }],
      subscriptions: [{ id: S1, brokerage_id: B1, status: "active", stripe_subscription_id: "sub_lp2", stripe_customer_id: null, tier_id: null, trial_end: null, cancel_at: null, created_at: "2024-01-01T00:00:00Z", current_period_start: o.start === false ? null : new Date(end - (o.term ?? 365) * DAY).toISOString(), current_period_end: new Date(end).toISOString(), ...o.over }],
      notifications: [],
    }) }
  const stripeFor = (daysLeft: number, interval = "year", o: { dead?: boolean; ignoresPause?: boolean; ignoresResume?: boolean; last?: number; lastOff?: number } = {}) => {
    const st: any = { paused: false, behavior: "keep_as_draft", calls: 0, resumes: 0, cancel: false, draft: null, draftUpdates: 0 }
    const end = Math.floor((T0 + daysLeft * DAY) / 1000)
    const price = { recurring: { interval, interval_count: 1, usage_type: "licensed" }, product: { name: "Brokerage plan" } }
    const sub = () => stripeSub({ pause_collection: st.paused ? { behavior: st.behavior } : null, cancel_at_period_end: st.cancel, items: { data: [{ current_period_end: end, price }], has_more: false } })
    const billed = (amount: number, off = 0) => preview({ amount_due: 199000, lines: { has_more: false, data: [{ amount, discount_amounts: off ? [{ amount: off }] : [], parent: { type: "subscription_item_details", subscription_item_details: { proration: false, subscription_item: "si_1" } } }] } })
    // The fake Stripe keeps the renewal's invoice as a draft once the renewal date passes while paused.
    const drafts = () => { if (!st.draft && st.paused && (G.__LP2.clock ?? T0) >= end * 1000) st.draft = { ...preview({ amount_due: 199000 }), id: "in_held", created: end, auto_advance: false }; return st.draft ? [st.draft] : [] }
    st.client = { subscriptions: { retrieve: async () => { if (o.dead) throw new Error("stripe down"); return sub() } }, invoices: { createPreview: async () => billed(199000), list: async (q: any) => ({ data: q?.status === "paid" ? [billed(o.last ?? 199000, o.lastOff)] : drafts(), has_more: false }), update: async (_id: string, p: any) => { st.draftUpdates++; drafts(); Object.assign(st.draft, p); return st.draft } } }
    st.pause = async () => { st.calls++; if (o.dead) return { applied: false, skipped: false, error: "down" }; if (!o.ignoresPause) st.paused = true; return { applied: true, skipped: false } }
    st.resume = async () => { st.resumes++; drafts(); if (!o.ignoresResume) st.paused = false; return { applied: true, skipped: false } }
    return st
  }
  const mail: any[] = [], staff: any[] = []
  const sweep = async (m: any, st: any, o: { sends?: boolean; at?: number; mod?: any } = {}) => { G.__LP2.clock = o.at ?? T0; return quiet(() => (o.mod ?? ops).runSubscriptionLifecycleSweep?.(m, new Date(o.at ?? T0), {
    stripe: st.client, pauseRenewal: st.pause, resumeRenewal: st.resume, notifyStaff: async (_s: any, n: any) => { staff.push(n); return 1 },
    send: async (p: any) => { if (o.sends === false || !p.ledger.cycle.startsWith("renewal")) return { success: false }; mail.push(p); m.tables.agent_action_ledger.push({ brokerage_id: B1, subject_type: "subscription", subject_id: S1, idempotency_key: `k:${p.ledger.cycle}`, status: "executed", settled_at: new Date(o.at ?? T0).toISOString() }); return { success: true } },
  })) as Promise<any> }
  const reset = () => { mail.length = 0; staff.length = 0 }
  const said9 = (re: RegExp) => staff.filter((n) => re.test(n.body)).length
  const ledgered = (m: any, action: string) => m.tables.agent_action_ledger.filter((l: any) => l.action === action && l.status === "executed").length
  const resumed = () => ledgered(rm, "billing.subscription.resume_renewal")
  // FIXTURE MOVED: the send window now opens before the lead, so "30 days ahead" is driven at 31 days (29 is late and holds, 9t).
  let rm: any = rWorld({ daysLeft: 31 }); let st = stripeFor(31); reset()
  await sweep(rm, st); await sweep(rm, st)
  check("9l an annual renewal is announced 30 days ahead, once", mail.length === 1 && st.calls === 0 && /renews/.test(mail[0].subject), { mail: mail.length })
  rm = rWorld({ daysLeft: 20, term: 30 }); st = stripeFor(20, "month"); reset(); await sweep(rm, st)
  check("9m CONTRAST a monthly renewal keeps 7 days", mail.length === 0 && st.calls === 0)
  const short = await mutant(OPS, "const ANNUAL_REMINDER_DAYS = 30", "const ANNUAL_REMINDER_DAYS = 7")
  rm = rWorld({ daysLeft: 29 }); st = stripeFor(29); reset(); await sweep(rm, st, { mod: short })
  check("9n CONTROL a 7-day lead sends no annual notice at 29 days", !short.__noMutation && !short.__loadError && mail.length === 0, short.__loadError)
  rm = rWorld({ daysLeft: 29, start: false }); st = stripeFor(29); reset(); await sweep(rm, st)
  check("9o a row with no period start: Stripe says it is annual and the notice goes", mail.length === 1, { mail: mail.length })
  rm = rWorld({ daysLeft: 3 }); st = stripeFor(3); reset(); await sweep(rm, st, { sends: false }); await sweep(rm, st, { sends: false })
  // RULE MOVED BY THE OWNER (OI-W160-14, owner-delegated ruling, 2026-12-30): an annual notice that can only arrive late pauses collection at the first attempt, not 2 days out.
  // CONTROL 9x / 9y.
  check("9p undelivered at 3 days: held at the first late attempt, billing told once", said9(/ANNUAL renewal/) === 1 && st.calls === 1 && st.paused, staff.map((n) => n.body))
  rm = rWorld({ daysLeft: 2 }); st = stripeFor(2); reset()
  const h1 = await sweep(rm, st, { sends: false }); const h2 = await sweep(rm, st, { sends: false })
  check("9q undelivered at 2 days: paused once, read back, billing told, second tick acts no more", st.calls === 1 && h1?.renewalsHeld === 1 && h2?.renewalsHeld === 0 && said9(/renewal is HELD/) === 1 && ledgered(rm, "billing.subscription.hold_renewal") === 1, { calls: st.calls, h1, h2 })
  const heldRow: any = rm.tables.self_heal_events.find((e: any) => /:hold:/.test(e.subject)) ?? {}; heldRow.created_at = new Date(T0 - 8 * DAY).toISOString()
  reset(); await sweep(rm, st, { sends: false }); await sweep(rm, st, { sends: false })
  check("9r a hold nobody lifts is raised once more", said9(/still paused/) === 1, staff.map((n) => n.body))
  st.paused = false; reset(); await sweep(rm, st, { sends: false })
  check("9s after a person resumes, the sweep does not pause it again", st.calls === 1, st.calls)
  // A late notice moves the charge; the subscriber has the whole lead from first delivery.
  rm = rWorld({ daysLeft: 1.5 }); st = stripeFor(1.5); reset(); const l1 = await sweep(rm, st)
  check("9t a notice delivered late, before the charge: the charge is held (never 1.5 days of notice)", mail.length === 1 && st.calls === 1 && st.paused && l1?.renewalsHeld === 1 && said9(/renewal is HELD/) === 1, { calls: st.calls, l1 })
  await sweep(rm, st, { at: T0 + 29.9 * DAY })
  check("9t-1 the day before the 30 days end, nothing resumes and no draft is collected", st.resumes === 0 && st.paused && st.draft?.auto_advance !== true && resumed() === 0, { r: st.resumes, d: st.draft?.auto_advance })
  const l2 = await sweep(rm, st, { at: T0 + 30.1 * DAY }); await sweep(rm, st, { at: T0 + 31 * DAY })
  check("9t-2 after 30 days collection resumes exactly once: pause off, the held draft on, read back, ledgered", st.resumes === 1 && st.paused === false && st.draft?.auto_advance === true && st.draftUpdates === 1 && l2?.renewalsResumed === 1 && resumed() === 1, { r: st.resumes, u: st.draftUpdates, l2 })

  rm = rWorld({ daysLeft: 2 }); st = stripeFor(2); reset(); await sweep(rm, st, { sends: false })
  await sweep(rm, st, { at: T0 + 0.5 * DAY })
  const movedTo = new Date(T0 + 30.5 * DAY).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
  check("9t-3 held undelivered: the notice still goes while paused, states the exact amount and the moved date", mail.length === 1 && st.paused && /renewal charge is moved/.test(mail[0].subject) && mail[0].text.includes(`Charge date: on or after ${movedTo}`) && /\$1,990\.00 USD/.test(mail[0].text) && /This renewal is then not charged/.test(mail[0].text), { n: mail.length, t: mail[0]?.text })
  await sweep(rm, st, { at: T0 + 30.4 * DAY }); const early = st.resumes; await sweep(rm, st, { at: T0 + 30.6 * DAY })
  check("9t-4 …and it resumes 30 days after THAT delivery, not after the hold", early === 0 && st.resumes === 1 && st.draft?.auto_advance === true, { early, r: st.resumes })

  // FIXTURE MOVED (OI-W160-14): only a monthly renewal that CHANGES price is held, so this one does.
  rm = rWorld({ daysLeft: 6, term: 30 }); st = stripeFor(6, "month", { last: 150000 }); reset(); await sweep(rm, st)
  await sweep(rm, st, { at: T0 + 6.9 * DAY }); const m7 = st.resumes; await sweep(rm, st, { at: T0 + 7.1 * DAY })
  check("9t-5 monthly delivered 6 days out: held, then collected 7 days after delivery", st.calls === 1 && m7 === 0 && st.resumes === 1 && st.draft?.auto_advance === true, { calls: st.calls, m7, r: st.resumes })
  rm = rWorld({ daysLeft: 31 }); st = stripeFor(31); reset(); await sweep(rm, st)
  check("9t-6 CONTRAST a notice delivered with the whole lead ahead holds nothing", mail.length === 1 && st.calls === 0, { n: mail.length, calls: st.calls })

  // LEGAL lane (clearance memo B-02 / B-03, 02 §3–§5): the SECOND annual notice, the 30-day lead of a monthly price change, and the
  // cancellation confirmation — driven on this harness, the one the first notice is driven on (no second sender, no second harness).
  // FIXTURE MOVED (legal r3, repository working rules §1): planSecondAnnualNotice was a duplicate planner and is merged onto
  // planLifecycleReminder(…, "second"), which reads the term from the row's own period like the first notice. The same cases,
  // the same window, the same refusals; "monthly" is now a row whose period is a month long.
  const plan2 = (sub: Row, annual: boolean, now: Date) => ops.planLifecycleReminder?.({ trial_end: null, ...sub, current_period_start: new Date(Date.parse(String(sub.current_period_end)) - (annual ? 365 : 30) * DAY).toISOString() }, now, null, "second")
  const at0 = new Date(T0)
  const subIn = (days: number, o: Record<string, unknown> = {}) => ({ status: "active", stripe_subscription_id: "sub_lp2", cancel_at: null, current_period_end: new Date(T0 + days * DAY).toISOString(), ...o })
  check("9t-6a the second annual notice is due only while the renewal is 22 to 15 days away — never for a monthly plan, one set to cancel or one not active",
    typeof ops.planLifecycleReminder === "function" && !plan2(subIn(22.1), true, at0) && !!plan2(subIn(22), true, at0) && !!plan2(subIn(15.1), true, at0) && !plan2(subIn(15), true, at0)
    && !plan2(subIn(20), false, at0) && !plan2(subIn(20, { cancel_at: at0.toISOString() }), true, at0) && !plan2(subIn(20, { status: "past_due" }), true, at0)
    && /^renewal_second:\d{4}-\d{2}-\d{2}$/.test(plan2(subIn(20), true, at0)?.cycle ?? "")
    && ops.planLifecycleReminder({ trial_end: null, ...subIn(20) , current_period_start: new Date(T0 - 345 * DAY).toISOString() }, at0)?.cycle?.startsWith("renewal:"))
  check("9t-6a TOMBSTONE the duplicate planner is gone and its tombstone names the survivor at its real line (derived, not pinned)", (() => {
    const src = raw(OPS); const m = /SURVIVOR: planLifecycleReminder\(…, "second"\)\s*\n?\/\/\s*at lib\/billing\/stripe-subscription-ops\.ts:(\d+)|SURVIVOR: planLifecycleReminder\(…, "second"\)[\s\S]{0,40}?stripe-subscription-ops\.ts:(\d+)/.exec(src)
    const line = Number(m?.[1] ?? m?.[2]); return typeof ops.planSecondAnnualNotice === "undefined" && /export function planLifecycleReminder\(/.test(src.split("\n")[line - 1] ?? "")
  })())
  const seconds = () => mail.filter((p) => String(p.ledger?.cycle ?? "").startsWith("renewal_second:"))
  rm = rWorld({ daysLeft: 31 }); st = stripeFor(31); reset()
  await sweep(rm, st); await sweep(rm, st, { at: T0 + 9.5 * DAY }); await sweep(rm, st, { at: T0 + 10 * DAY })
  check("9t-6b an annual renewal announced on time gets its SECOND notice 15 to 22 days ahead, once, on the same rail, and nothing is held",
    mail.length === 2 && seconds().length === 1 && /renews/.test(seconds()[0]?.subject ?? "") && st.calls === 0, { mail: mail.map((p) => p.ledger?.cycle), calls: st.calls })
  // FIXTURE MOVED (legal r3): the second-notice call left the first planner's branch (a row the first planner skipped was never
  // asked); the control still removes that one call.
  const noSecond = await mutant(OPS, "if (!heldNow && longTerm && !isTrial && row.current_period_end) await sendSecondAnnualNotice(", "if (false) await sendSecondAnnualNotice(")
  rm = rWorld({ daysLeft: 31 }); st = stripeFor(31); reset()
  await sweep(rm, st, { mod: noSecond }); await sweep(rm, st, { at: T0 + 9.5 * DAY, mod: noSecond })
  check("9t-6b CONTROL without the second-notice call the same renewal gets one email (the case sees the second one missing)", !noSecond.__noMutation && !noSecond.__loadError && mail.length === 1 && seconds().length === 0, noSecond.__loadError ?? mail.length)
  // STRICTER ASSERTION (legal r3: a late annual renewal had one notice, 02 §3 promises two): the hold moves the charge to 30 days
  // after the late notice, and the reminder now comes 22 to 15 days before THAT date, once, stating it — never before its window.
  rm = rWorld({ daysLeft: 29 }); st = stripeFor(29); reset()
  await sweep(rm, st); await sweep(rm, st, { at: T0 + 7.5 * DAY })
  const early6c = seconds().length
  await sweep(rm, st, { at: T0 + 9.5 * DAY }); await sweep(rm, st, { at: T0 + 10 * DAY })
  const moved6c = new Date(T0 + 30 * DAY).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
  check("9t-6c a first notice that was late (the renewal is held): no reminder before its window, then ONE reminder 22 to 15 days before the moved charge, stating the moved date, and the hold stands",
    st.paused && early6c === 0 && seconds().length === 1 && String(seconds()[0]?.text ?? "").includes(`Charge date: on or after ${moved6c}`) && st.resumes === 0,
    { early6c, cycles: mail.map((p) => p.ledger?.cycle), t: String(seconds()[0]?.text ?? "").slice(0, 300) })
  const noHeldSecond = await mutant(OPS, "await heldSecondNotice(svc, row, renewal, first + lead, now, deps, out)", "void 0")
  rm = rWorld({ daysLeft: 29 }); st = stripeFor(29); reset()
  await sweep(rm, st, { mod: noHeldSecond }); await sweep(rm, st, { at: T0 + 9.5 * DAY, mod: noHeldSecond })
  check("9t-6c CONTROL without the release's reminder the held renewal gets one email again (the case sees the second one missing)", !noHeldSecond.__noMutation && !noHeldSecond.__loadError && mail.length === 1 && seconds().length === 0, noHeldSecond.__loadError ?? mail.map((p) => p.ledger?.cycle))
  rm = rWorld({ daysLeft: 31 }); st = stripeFor(31); reset()
  await sweep(rm, st); await sweep(rm, st, { at: T0 + 15.5 * DAY, sends: false }); await sweep(rm, st, { at: T0 + 15.7 * DAY, sends: false })
  check("9t-6d a second notice still undelivered as its window closes: platform billing is told once, and the renewal is not held for it", said9(/second notice of the ANNUAL renewal/) === 1 && st.calls === 0 && seconds().length === 0, staff.map((n) => n.body))
  // 9t-6i (legal r3: during dunning the second notice was skipped and nobody was told). A failing payment keeps the row out of the
  // sweep through the whole window; once it is active again with the window closed, platform billing is told once — no late
  // reminder, and the renewal is not held for it (the on-time first notice is the notice the renewal relies on, 02 §3).
  const dunning = async (mod?: any) => {
    rm = rWorld({ daysLeft: 31 }); st = stripeFor(31); reset()
    await sweep(rm, st, { mod })
    rm.tables.subscriptions[0].status = "past_due"
    for (const d of [7, 12, 16]) await sweep(rm, st, { at: T0 + d * DAY, mod })
    rm.tables.subscriptions[0].status = "active"
    await sweep(rm, st, { at: T0 + 17 * DAY, mod }); await sweep(rm, st, { at: T0 + 17.5 * DAY, mod })
  }
  await dunning()
  check("9t-6i a second notice missed while a payment was failing: platform billing is told once when the row is active again, no late reminder is sent, and nothing is held",
    said9(/second notice of the ANNUAL renewal/) === 1 && said9(/not sent while its window was open/) === 1 && seconds().length === 0 && st.calls === 0 && mail.length === 1, staff.map((n) => n.body))
  const noMissed = await mutant(OPS, "if (!delivered && left <= (SECOND_ANNUAL_CLOSE_DAYS + 1) * DAY_MS) {", "if (false) {")
  await dunning(noMissed)
  check("9t-6i CONTROL without the missed-window note the same dunning case tells nobody (the case sees the note missing)", !noMissed.__noMutation && !noMissed.__loadError && said9(/second notice of the ANNUAL renewal/) === 0, noMissed.__loadError ?? staff.map((n) => n.body))
  // B-03: a MONTHLY renewal that changes the price is announced 30 days ahead; its 7-day notice holds the charge until 30 days after it.
  rm = rWorld({ daysLeft: 7.5, term: 30 }); st = stripeFor(7.5, "month", { last: 150000 }); reset(); await sweep(rm, st)
  const priceHold = rm.tables.agent_action_ledger.find((l: any) => l.action === "billing.subscription.hold_renewal")
  await sweep(rm, st, { at: T0 + 29.9 * DAY }); const early30 = st.resumes; await sweep(rm, st, { at: T0 + 30.1 * DAY })
  check("9t-6e a MONTHLY renewal that changes the price, announced 7.5 days ahead: held, the hold records the 30-day lead, and collection resumes 30 days after the notice — not 7",
    mail.length === 1 && st.calls === 1 && priceHold?.detail?.leadDays === 30 && early30 === 0 && st.resumes === 1, { calls: st.calls, detail: priceHold?.detail, early30, r: st.resumes })
  rm = rWorld({ daysLeft: 7.5, term: 30 }); st = stripeFor(7.5, "month"); reset(); await sweep(rm, st)
  check("9t-6f CONTRAST the same monthly renewal at the same price is charged as planned (nothing held)", mail.length === 1 && st.calls === 0, { n: mail.length, calls: st.calls })
  const lead7 = await mutant(OPS, "export const PRICE_CHANGE_NOTICE_DAYS = 30", "export const PRICE_CHANGE_NOTICE_DAYS = 7")
  rm = rWorld({ daysLeft: 7.5, term: 30 }); st = stripeFor(7.5, "month", { last: 150000 }); reset(); await sweep(rm, st, { mod: lead7 })
  check("9t-6f CONTROL with a 7-day price-change lead the same renewal is not held (the case sees the 30 days)", !lead7.__noMutation && !lead7.__loadError && st.calls === 0, lead7.__loadError ?? st.calls)
  // 02 §5: every cancellation is confirmed by email, once, on the billing rail.
  const ccMail: any[] = []
  const ccDeps = (m: any) => ({ stripe: stripeFor(20).client, notifyStaff: async (_s: any, n: any) => { staff.push(n); return 1 },
    send: async (p: any) => { ccMail.push(p); m.tables.agent_action_ledger.push({ brokerage_id: B1, subject_type: "subscription", subject_id: S1, idempotency_key: `k:${p.ledger.cycle}`, status: "executed", settled_at: new Date(T0).toISOString() }); return { success: true } } })
  rm = rWorld({ daysLeft: 20 }); reset()
  const ends = new Date(T0 + 20 * DAY).toISOString()
  const cc1: any = await quiet(() => ops.sendCancellationConfirmation?.(rm, { id: S1, brokerage_id: B1 }, ends, ccDeps(rm)))
  const cc2: any = await quiet(() => ops.sendCancellationConfirmation?.(rm, { id: S1, brokerage_id: B1 }, ends, ccDeps(rm)))
  const ccText = String(ccMail[0]?.text ?? "")
  check("9t-6g a cancellation is confirmed by email once: it will not renew, nothing more is charged, the date access ends, and canceling deletes nothing",
    ccMail.length === 1 && /subscription is canceled/.test(ccMail[0]?.subject ?? "") && /nothing more will be charged/.test(ccText) && /You keep access until [A-Z][a-z]+ \d{1,2}, \d{4}/.test(ccText) && /deletes nothing/.test(ccText) && (cc2?.replayed ?? 0) >= 1,
    { n: ccMail.length, cc1, cc2, ccText })
  rm = rWorld({ daysLeft: 20 }); reset(); const sentBefore = ccMail.length
  const cc3: any = await quiet(() => ops.sendCancellationConfirmation?.(rm, { id: S1, brokerage_id: B1 }, null, ccDeps(rm)))
  check("9t-6h CONTRAST no recorded end date: no email states a date, platform billing is told, and the result says held", ccMail.length === sentBefore && !!cc3?.held && staff.length >= 1, { cc3, staff: staff.length })
  // 9t-6k (legal r4, P2.2): ONE cancellation notice, dated from Stripe's own answer. The staff door reads the end off Stripe's reply
  // to its own cancel (stripeCancelAtPeriodEnd, driven against the stub client), and the webhook off the subscription Stripe then
  // sends — scheduled (updated) and ended (deleted) — through the one rule; the notice's ledger cycle is that date, so whichever
  // runs second sends nothing. An immediate cancel is said as ended. Driven in memory (SIMULATED).
  {
    const PE = Math.floor((Math.floor((T0 + 20 * DAY) / DAY) * DAY + 12 * 3_600_000) / 1000)
    const dayOf9k = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    const key9k = process.env.STRIPE_SECRET_KEY; process.env.STRIPE_SECRET_KEY = "sk_test_proof"; G.__LP2.periodEnd = PE; G.__LP2.stripeUpdates = []
    const doorAnswer: any = await quiet(() => ops.stripeCancelAtPeriodEnd?.("sub_lp2"))
    if (key9k === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = key9k
    const updatedEnds = ops.stripeCancellationEndsAt?.({ id: "sub_lp2", status: "active", cancel_at_period_end: true, cancel_at: PE, current_period_end: PE })
    const deletedEnds = ops.stripeCancellationEndsAt?.({ id: "sub_lp2", status: "canceled", cancel_at_period_end: false, cancel_at: PE, ended_at: PE, canceled_at: Math.floor(T0 / 1000), current_period_end: PE })
    const at0 = { now: new Date(T0) }
    rm = rWorld({ daysLeft: 20 }); reset(); const before9k = ccMail.length
    for (const e of [doorAnswer?.endsAt ?? null, updatedEnds, deletedEnds]) await quiet(() => ops.sendCancellationConfirmation?.(rm, { id: S1, brokerage_id: B1 }, e, { ...ccDeps(rm), ...at0 }))
    const one = ccMail.slice(before9k)
    check("9t-6k a staff cancel followed by the webhook (the cancel scheduled, then the end) sends ONE email, dated the period end Stripe answered — not the day staff clicked",
      doorAnswer?.applied === true && doorAnswer?.endsAt === new Date(PE * 1000).toISOString() && updatedEnds === doorAnswer.endsAt && deletedEnds === doorAnswer.endsAt
      && one.length === 1 && String(one[0]?.text ?? "").includes(`You keep access until ${dayOf9k(PE * 1000)}`), { doorAnswer, updatedEnds, deletedEnds, n: one.length, text: String(one[0]?.text ?? "").slice(0, 400) })
    rm = rWorld({ daysLeft: 20 }); reset(); const before9kc = ccMail.length
    for (const e of [new Date(T0).toISOString(), updatedEnds]) await quiet(() => ops.sendCancellationConfirmation?.(rm, { id: S1, brokerage_id: B1 }, e, { ...ccDeps(rm), ...at0 }))
    check("9t-6k CONTROL the old staff door, which dated its notice the moment of the click, and the webhook send TWO emails with two dates (the case sees a second notice)", ccMail.length - before9kc === 2, ccMail.length - before9kc)
    const nowEnds = ops.stripeCancellationEndsAt?.({ id: "sub_lp2", status: "canceled", cancel_at_period_end: false, cancel_at: null, ended_at: Math.floor(T0 / 1000), canceled_at: Math.floor(T0 / 1000), current_period_end: PE })
    rm = rWorld({ daysLeft: 20 }); reset(); const before9ki = ccMail.length
    await quiet(() => ops.sendCancellationConfirmation?.(rm, { id: S1, brokerage_id: B1 }, nowEnds, { ...ccDeps(rm), now: new Date(T0 + 60_000) }))
    const nowText = String(ccMail[before9ki]?.text ?? "")
    check("9t-6k an IMMEDIATE cancel is dated when Stripe ended it and said as ended — never a promise of access",
      nowEnds === new Date(Math.floor(T0 / 1000) * 1000).toISOString() && ccMail.length - before9ki === 1 && /Your access ended on [A-Z][a-z]+ \d{1,2}, \d{4}\b/.test(nowText) && !/keep access/.test(nowText), nowText.slice(0, 300))
    const datedFromStripe = (door: string, hook: string) => /stripeEndsAt\.set\(s\.id, r\.applied \? r\.endsAt \?\? null/.test(door) && /const endsAt = stripeEndsAt\.get\(s\.id\) \?\? null/.test(door)
      && /const endsAt = stripeCancellationEndsAt\(sub\)/.test(hook) && /endsAt = stripeCancellationEndsAt\(await stripe\.subscriptions\.update\(subscriptionId!, \{ cancel_at_period_end: true \}\)\)/.test(code("lib/billing/stripe-subscription-ops.ts"))
    const doorSrc9k = code("app/actions/superadmin/brokerage-management.ts"), hookSrc9k = code("app/api/billing/webhook/route.ts")
    check("9t-6k the staff door dates the notice from Stripe's answer to its own cancel, and the webhook from the same rule", datedFromStripe(doorSrc9k, hookSrc9k))
    check("9t-6k CONTROL the finder sees a door that dates the notice itself", !datedFromStripe(doorSrc9k.replace("const endsAt = stripeEndsAt.get(s.id) ?? null", "const endsAt = new Date().toISOString()"), hookSrc9k))
  }
  // 9t-6l (legal r4, P2.6): a renewal payment Stripe could not collect is EMAILED to the people who answer for the charge, once per
  // invoice, on the billing rail (dispatchEmail, the send ledger). Before this the webhook rang a bell addressed to no seat and the
  // daily ladder emailed only where a SendGrid key was set. Driven in memory (SIMULATED).
  {
    const dayOf9l = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    const retryAt = Math.floor((Math.floor((T0 + 3 * DAY) / DAY) * DAY + 12 * 3_600_000))
    const inv = (id: string, o: Record<string, unknown> = {}) => ({ id, amountDueCents: 4900, currency: "usd", nextAttemptAt: new Date(retryAt).toISOString(), payUrl: `https://invoice.stripe.example/i/${id}`, ...o })
    const at9l = { now: new Date(T0) }
    rm = rWorld({ daysLeft: 20 }); reset(); const b0 = ccMail.length, s0 = staff.length
    const f1: any = await quiet(() => ops.sendPaymentFailedNotice?.(rm, { id: S1, brokerage_id: B1 }, inv("in_r4a"), { ...ccDeps(rm), ...at9l }))
    const f1Mail = ccMail.slice(b0), f1Text = String(f1Mail[0]?.text ?? "")
    check("9t-6l a failed renewal payment is emailed to the people who answer for the charge: the amount, when Stripe tries again, where to pay or change the card, and what happens after the grace days — nothing deleted",
      typeof ops.sendPaymentFailedNotice === "function" && f1?.sent >= 1 && f1Mail.length === f1?.sent && /Payment failed for your .+ subscription/.test(f1Mail[0]?.subject ?? "")
      && f1Text.includes("We could not collect $49.00 USD") && f1Text.includes(`Stripe will try the same card again on ${dayOf9l(retryAt)}`) && f1Text.includes("https://invoice.stripe.example/i/in_r4a")
      && /still not made 7 days after the invoice date, signing in opens the billing page until it is paid\. Nothing is deleted\./.test(f1Text)
      && f1Mail.every((m: any) => m.channelPurpose === "transactional" && m.systemSource === "billing_lifecycle" && /^payment_failed:in_r4a:/.test(String(m.ledger?.cycle ?? ""))), { f1, f1Text: f1Text.slice(0, 500) })
    const f2: any = await quiet(() => ops.sendPaymentFailedNotice?.(rm, { id: S1, brokerage_id: B1 }, inv("in_r4a"), { ...ccDeps(rm), ...at9l }))
    check("9t-6l ONCE PER INVOICE: Stripe's retry of the same invoice (or a redelivered event) sends nothing more", ccMail.length - b0 === f1Mail.length && (f2?.replayed ?? 0) >= 1 && f2?.sent === 0, { f2 })
    const f3: any = await quiet(() => ops.sendPaymentFailedNotice?.(rm, { id: S1, brokerage_id: B1 }, inv("in_r4b", { nextAttemptAt: null }), { ...ccDeps(rm), ...at9l }))
    const f3Text = String(ccMail[ccMail.length - 1]?.text ?? "")
    check("9t-6l CONTROL a LATER invoice that fails is told again (the key is the invoice), and with no retry scheduled it says so — never a promised date",
      f3?.sent >= 1 && /No further automatic attempt to collect this payment is scheduled\./.test(f3Text) && !/try the same card again/.test(f3Text), { f3, f3Text: f3Text.slice(0, 300) })
    rm = rWorld({ daysLeft: 20 }); reset(); const b4 = ccMail.length
    const f4: any = await quiet(() => ops.sendPaymentFailedNotice?.(rm, { id: S1, brokerage_id: B1 }, inv("in_r4c", { amountDueCents: null }), { ...ccDeps(rm), ...at9l }))
    check("9t-6l an invoice that states no amount is HELD: no email states a guessed figure, and platform billing is told", ccMail.length === b4 && !!f4?.held && /does not state the amount/.test(String(f4?.held)) && staff.length > s0, { f4 })
    const hook9l = code("app/api/billing/webhook/route.ts")
    const failedCase = (h: string) => { const i = h.indexOf('case "invoice.payment_failed"'); const j = h.indexOf("case \"customer.subscription.created\"", i); return i < 0 ? "" : h.slice(i, j < 0 ? undefined : j) }
    const wiresFailed = (h: string) => /await sendPaymentFailedNotice\(supabase, row as \{ id: string; brokerage_id: string \}, \{\s*id: stripeInvoiceId,/.test(failedCase(h)) && /if \(error\) \{\s*refused\.push\(`billing_invoices: \$\{error\.message\}`\)\s*break/.test(failedCase(h))
      && failedCase(h).indexOf("sendPaymentFailedNotice(") > failedCase(h).indexOf('if ((known as { status?: string } | null)?.status === "paid") break')
    check("9t-6l the billing webhook's invoice.payment_failed handler sends it — after a paid invoice is ruled out and the invoice row is recorded", wiresFailed(hook9l))
    check("9t-6l CONTROL the finder sees a handler that only rings the bell", !wiresFailed(hook9l.replace(/await sendPaymentFailedNotice\(supabase, row as /, "await nothing(supabase, row as ")))
  }
  // 9t-6j (legal r3, WIRED): every door that cancels confirms on the ONE rail — the staff door (only where the renewal is stopped)
  // and the Stripe webhook (a portal or dashboard cancel arrives as an update; an end as a deletion). Read from stripped source.
  const caseBody = (src: string, label: string) => { const i = src.indexOf(`case "${label}"`); if (i < 0) return ""; const j = src.indexOf("break\n      }", i); return src.slice(i, j < 0 ? undefined : j) }
  const wiresCancel = (door: string, hook: string) =>
    /if \(!renewalStopped\.has\(s\.id\)\) continue[\s\S]{0,200}sendCancellationConfirmation\(svc, \{ id: s\.id, brokerage_id: params\.brokerageId \}, endsAt\)/.test(door)
    && /confirmCancellationByEmail\(supabase, brokerageId, subscription\)/.test(caseBody(hook, "customer.subscription.deleted"))
    && /cancel_at_period_end \|\| \(current as any\)\?\.cancel_at\) await confirmCancellationByEmail\(supabase, brokerageId, current\)/.test(caseBody(hook, "customer.subscription.updated"))
    && /await sendCancellationConfirmation\(svc, row, endsAt\)/.test(hook)
  const doorSrc = code("app/actions/superadmin/brokerage-management.ts"), hookSrc = code("app/api/billing/webhook/route.ts")
  check("9t-6j the staff cancel door and the Stripe webhook (portal or dashboard cancel, and the end) confirm the cancellation on the same rail", wiresCancel(doorSrc, hookSrc))
  check("9t-6j CONTROL the wiring finder sees a door whose call is commented out, and a webhook that confirms only on deletion",
    !wiresCancel(stripComments(doorSrc.replace("sendCancellationConfirmation(svc, { id: s.id", "// sendCancellationConfirmation(svc, { id: s.id")), hookSrc)
      && !wiresCancel(doorSrc, hookSrc.replace("await confirmCancellationByEmail(supabase, brokerageId, current)", "void 0")))

  // r9 P1 (review probe A2): the ONLY email of a late annual notice must not promise a date that will not happen.
  const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
  rm = rWorld({ daysLeft: 20 }); st = stripeFor(20); reset(); await sweep(rm, st); await sweep(rm, st, { at: T0 + DAY })
  const lateText = mail[0]?.text ?? ""
  check("9t-11 first emailed 20 days out: held first, and that email states the moved date, not the old one", mail.length === 1 && st.paused && /renewal charge is moved/.test(mail[0].subject) && lateText.includes(`Charge date: on or after ${dayOf(T0 + 30 * DAY)}`) && lateText.includes(dayOf(T0 + 20 * DAY)) && !/Next renewal date/.test(lateText) && !new RegExp(`before ${dayOf(T0 + 20 * DAY)}`).test(lateText) && said9(/renewal is HELD/) === 1, lateText)
  rm = rWorld({ daysLeft: 31 }); st = stripeFor(31); reset(); await sweep(rm, st)
  check("9t-12 CONTROL an on-time notice keeps the original date and is not held", mail.length === 1 && !st.paused && mail[0].text.includes(dayOf(T0 + 31 * DAY)) && !/moved|on or after/.test(mail[0].subject + mail[0].text), mail[0]?.text)
  const lateAfter = await mutant(OPS, `const pre = reminder.kind === "renewal" ? await guardRenewal(svc, row, reminder, null, !!longTerm, now, deps) : null`, `const pre = null as { held: boolean; error: string | null } | null`)
  rm = rWorld({ daysLeft: 20 }); st = stripeFor(20); reset(); await sweep(rm, st, { mod: lateAfter })
  check("9t-13 CONTROL holding only after the send writes the old date", !lateAfter.__noMutation && !lateAfter.__loadError && mail.length === 2 && !/on or after/.test(mail[0].text) && /on or after/.test(mail[1].text), lateAfter.__loadError ?? mail[0]?.text)

  // r9 P2: 1,001 old released holds and ONE unreleased, older than all of them.
  const many = async (mod: any) => { const m: any = rWorld({ daysLeft: 1.5 }); const s9 = stripeFor(1.5); reset(); await sweep(m, s9)
    const led = m.tables.agent_action_ledger as any[]; const mine = led.find((l) => l.action === "billing.subscription.hold_renewal"); mine.created_at = "2020-01-01T00:00:00Z"
    for (let n = 0; n < 1001; n++) { const at = new Date(Date.parse("2021-01-01T00:00:00Z") + n * 60_000).toISOString(), detail = { renewal: new Date(Date.parse("2021-02-01T00:00:00Z") + n * DAY).toISOString() }
      for (const action of ["billing.subscription.hold_renewal", "billing.subscription.resume_renewal"]) led.push({ id: `old-${action}-${n}`, brokerage_id: B2, subject_type: "subscription", subject_id: "old-sub", action, status: "executed", detail, created_at: at, idempotency_key: `old:${action}:${n}` }) }
    await sweep(m, s9, { at: T0 + 30.1 * DAY, mod }); return s9 }
  const paged = await many(ops)
  check("9t-14 1,001 released holds and one unreleased: the unreleased one is resumed", paged.resumes === 1 && paged.paused === false, { r: paged.resumes })
  const unordered = await mutant(OPS, `.order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, from + PAGE - 1)`, `.order("created_at", { ascending: false }).range(from, 999)`)
  const newest = await many(unordered)
  check("9t-15 CONTROL a newest-first read capped at 1,000 misses it", !unordered.__noMutation && !unordered.__loadError && newest.resumes === 0 && newest.paused, { r: newest.resumes, e: unordered.__loadError })

  // r10: a refused pause is retried each tick; a hold that lands after the original-date email sends ONE corrected notice.
  const refusingR10 = (mod: any, n: number) => async () => { rm = rWorld({ daysLeft: 20 }); st = stripeFor(20); reset(); let calls = 0
    const stripe = st; const run = (at: number, sends = true) => { G.__LP2.clock = at; return quiet(() => mod.runSubscriptionLifecycleSweep(rm, new Date(at), { stripe: stripe.client, notifyStaff: async (_s: any, x: any) => { staff.push(x); return 1 }, resumeRenewal: stripe.resume,
      pauseRenewal: async (id: string) => { if (++calls <= n) throw new Error("stripe refused"); return stripe.pause(id) },
      send: async (p: any) => { if (!sends || !p.ledger.cycle.startsWith("renewal")) return { success: false }; mail.push(p); rm.tables.agent_action_ledger.push({ brokerage_id: B1, subject_type: "subscription", subject_id: S1, idempotency_key: `k:${p.ledger.cycle}`, status: "executed", settled_at: new Date(at).toISOString() }); return { success: true } } })) as Promise<any> }
    return { run, calls: () => calls } }
  let r3 = await refusingR10(ops, 4)()
  for (const d of [0, 1, 2, 3]) await r3.run(T0 + d * DAY)
  const beforeR10 = { calls: r3.calls(), paused: st.paused, mail: mail.length, text: mail[0]?.text ?? "" }
  await r3.run(T0 + 4 * DAY); await r3.run(T0 + 5 * DAY)
  check("9t-16 a refused pause is retried every tick (past the 3-failure cap) until it lands", beforeR10.calls === 4 && !beforeR10.paused && beforeR10.mail === 1 && beforeR10.text.includes(dayOf(T0 + 20 * DAY)) && r3.calls() === 5 && st.paused, { beforeR10, calls: r3.calls(), paused: st.paused })
  check("9t-17 the hold after the original-date email sends exactly ONE corrected notice, in the moved wording", mail.length === 2 && /renewal charge is moved/.test(mail[1].subject) && mail[1].text.includes(`Charge date: on or after ${dayOf(T0 + 34 * DAY)}`), mail.map((m) => m.subject))
  await r3.run(T0 + 30.1 * DAY); const early10 = st.resumes; await r3.run(T0 + 34.1 * DAY)
  check("9t-18 it resumes 30 days after the CORRECTED notice, never before the date that notice gave", early10 === 0 && st.resumes === 1 && mail.length === 2, { early10, r: st.resumes, m: mail.length })
  const silent = await mutant(OPS, "correction: delivered }", "correction: false }")
  const noCorr = await mutant(OPS, "if (delivered) await sendSubscriptionReminder(", "if (false) await sendSubscriptionReminder(")
  r3 = await refusingR10(noCorr, 1)(); await r3.run(T0); await r3.run(T0 + DAY)
  check("9t-19 CONTROL without the corrected send the only email keeps the old date", !noCorr.__noMutation && !noCorr.__loadError && !silent.__noMutation && st.paused && mail.length === 1, noCorr.__loadError ?? mail.length)

  // r10: 250 subscriptions' holds: the released ids are asked for a hundred at a time.
  const chunked = async (mod: any) => { const m: any = rWorld({ daysLeft: 1.5 }); const s10 = stripeFor(1.5); reset(); await sweep(m, s10)
    const led = m.tables.agent_action_ledger as any[]
    for (let n = 0; n < 249; n++) for (const action of ["billing.subscription.hold_renewal", "billing.subscription.resume_renewal"]) led.push({ id: `c-${action}-${n}`, brokerage_id: B2, subject_type: "subscription", subject_id: `old-sub-${n}`, action, status: "executed", detail: { renewal: "2021-02-01T00:00:00.000Z" }, created_at: "2021-01-01T00:00:00Z", idempotency_key: `c:${action}:${n}` })
    const sizes: number[] = []
    const spy = new Proxy(m, { get(t: any, k) { if (k !== "from") return typeof t[k] === "function" ? t[k].bind(t) : t[k]; return (tb: string) => { const q = t.from(tb); if (tb !== "agent_action_ledger") return q; const wrap = (o: any): any => new Proxy(o, { get(x: any, m2) { if (m2 === "in") return (c: string, v: any[]) => { if (c === "subject_id") sizes.push(v.length); return wrap(x.in(c, v)) }; const f = x[m2]; if (m2 === "then") return f?.bind(x); return typeof f === "function" ? (...a: any[]) => { const r = f.apply(x, a); return r === x ? wrap(x) : r } : f } }); return wrap(q) } } })
    await sweep(spy, s10, { at: T0 + 30.1 * DAY, mod }); return { sizes, resumes: s10.resumes } }
  const c100 = await chunked(ops)
  check("9t-20 250 ids are read in chunks of at most 100 and the unreleased hold still resumes", c100.sizes.reduce((a, b) => a + b, 0) === 250 && Math.max(...c100.sizes) <= 100 && c100.resumes === 1, c100)
  const wholeR10 = await mutant(OPS, "ids.slice(i, i + 100)", "ids")
  const cw = await chunked(wholeR10)
  check("9t-21 CONTROL an unchunked read sends all 250 at once", !wholeR10.__noMutation && !wholeR10.__loadError && Math.max(...cw.sizes) === 250, cw)

  // r9 P2: the ledger AND the exception store refuse: staff are rung, and the answer is never "known".
  const mute = (m: any) => new Proxy(m, { get(t: any, k) { if (k !== "from") return typeof t[k] === "function" ? t[k].bind(t) : t[k]; return (tb: string) => { if (tb !== "agent_action_ledger" && tb !== "self_heal_events") return t.from(tb); const q: any = new Proxy(function () {}, { get(_x, m2) { if (m2 === "then") return (res: any) => res({ data: null, error: { message: "refused" } }); return () => q } }); return q } } })
  const bothRefused = async (mod: any) => { rWorld({ daysLeft: 3 }); const rung: any[] = []; const out: any = await quiet(() => mod.__raiseOnce(mute(G.__LP2.svc()), { brokerageId: B1, subjectType: "subscription", subjectId: S1, subject: "billing:probe", detail: {}, title: "t", body: "b" }, async (_s: any, n: any) => { rung.push(n); return 1 })); return { out, rung: rung.length } }
  const exposed = await mutant(OPS, "async function raiseOnce(", "export const __raiseOnce = (...a: Parameters<typeof raiseOnce>) => raiseOnce(...a)\nasync function raiseOnce(")
  const br = await bothRefused(exposed)
  check("9p-5 both the ledger and the exception store refused: platform staff are rung and it answers 'could_not_escalate'", br.out === "could_not_escalate" && br.rung === 1, br)

  rm = rWorld({ daysLeft: 1.5 }); st = stripeFor(1.5); reset(); await sweep(rm, st); st.cancel = true
  await sweep(rm, st, { at: T0 + 2 * DAY }); await sweep(rm, st, { at: T0 + 31 * DAY })
  check("9t-7 cancelled during the hold: nothing is collected and billing is told to void the draft", st.resumes === 0 && st.draft?.auto_advance === false && said9(/void the draft invoice in_held/) === 1, staff.map((n) => n.body))
  rm = rWorld({ daysLeft: 1.5 }); st = stripeFor(1.5); reset(); await sweep(rm, st); st.behavior = "void"
  await sweep(rm, st, { at: T0 + 31 * DAY })
  check("9t-8 CONTRAST a pause a person set afterwards is left alone", st.resumes === 0 && st.paused, st.resumes)
  rm = rWorld({ daysLeft: 1.5 }); st = stripeFor(1.5, "year", { ignoresResume: true }); reset(); await sweep(rm, st)
  const bad = await sweep(rm, st, { at: T0 + 31 * DAY })
  check("9t-9 a resume Stripe does not show back is not recorded as done, and is said", bad?.renewalsResumed === 0 && resumed() === 0 && said9(/COULD NOT RESUME/) === 1 && bad.errors.some((e: string) => /not confirmed/.test(e)), { bad, s: staff.map((n) => n.body) })
  const noRelease = await mutant(OPS, "const stillHeld = await releaseRenewalHolds(svc, now, deps, out)", "const stillHeld = new Set<string>()")
  rm = rWorld({ daysLeft: 1.5 }); st = stripeFor(1.5); reset(); await sweep(rm, st, { mod: noRelease }); await sweep(rm, st, { at: T0 + 31 * DAY, mod: noRelease })
  check("9t-10 CONTROL without the release the hold is never lifted", !noRelease.__noMutation && !noRelease.__loadError && st.calls === 1 && st.resumes === 0 && st.paused, noRelease.__loadError)
  rm = rWorld({ daysLeft: 2 }); st = stripeFor(2, "year", { dead: true }); reset()
  const u1 = await sweep(rm, st, { sends: false })
  check("9u unreadable subscription: a hold is attempted and 'could not check' is escalated, never silent", st.calls === 1 && u1?.renewalsHeld === 0 && said9(/COULD NOT CHECK OR HOLD/) === 1 && u1.errors.some((e: string) => /not confirmed/.test(e)), { u1, s: staff.map((n) => n.body) })
  rm = rWorld({ daysLeft: 2 }); st = stripeFor(2, "year", { ignoresPause: true }); reset(); const u2 = await sweep(rm, st, { sends: false })
  check("9v a pause Stripe does not show back is not reported as held", u2?.renewalsHeld === 0 && said9(/renewal is HELD/) === 0 && said9(/COULD NOT CHECK OR HOLD/) === 1, u2)
  // RULE MOVED BY THE OWNER (OI-W160-14, owner-delegated ruling, 2026-12-30): an undelivered MONTHLY notice holds the charge only when the renewal changes price or terms or ends a
  // trial or promotion. A routine one is charged as planned; the notice keeps retrying, staff are told, the receipt goes out.
  const monthly = async (o: { last?: number; lastOff?: number }, mod = ops) => { rm = rWorld({ daysLeft: 2, term: 30 }); st = stripeFor(2, "month", o); reset(); let tries = 0
    const wrapped = { ...mod, runSubscriptionLifecycleSweep: (m: any, at: Date, d: any) => mod.runSubscriptionLifecycleSweep(m, at, { ...d, send: async (p: any) => { if (p.ledger.cycle.startsWith("renewal")) tries++; return d.send(p) } }) }
    await sweep(rm, st, { sends: false, mod: wrapped }); await sweep(rm, st, { sends: false, at: T0 + DAY, mod: wrapped }); return { calls: st.calls, paused: st.paused, tries, told: said9(/not delivered/), held: said9(/renewal is HELD/) } }
  const same = await monthly({})
  check("9w a same-price monthly renewal is charged on time: never paused, the notice retried each tick, billing told once", same.calls === 0 && !same.paused && same.tries === 2 && same.told === 1 && same.held === 0, same)
  const dearer = await monthly({ last: 150000 })
  check("9w-2 a monthly renewal that changes the price is held", dearer.calls === 1 && dearer.paused && dearer.held === 1, dearer)
  const promo = await monthly({ lastOff: 40000 })
  check("9w-3 a monthly renewal that ends a promotional price is held", promo.calls === 1 && promo.paused && promo.held === 1, promo)
  const holdsAll = await mutant(OPS, "if (!change) return { held: false, error: null }", "")
  const all9 = await monthly({}, holdsAll)
  check("9w-4 CONTROL without the comparison the routine renewal is paused too", !holdsAll.__noMutation && !holdsAll.__loadError && all9.paused, holdsAll.__loadError ?? all9)
  rm = rWorld({ daysLeft: 2, term: 30 }); reset(); const got: any[] = []
  const pay = () => quiet(() => ops.sendPaymentReceipt?.(rm, { id: S1, brokerage_id: B1 }, { id: "in_1", amount_paid: 199000, currency: "usd" }, { send: async (p: any) => { got.push(p); return { success: true } } })) as Promise<any>
  await pay()
  check("9w-5 the charged renewal's receipt states Stripe's paid amount, once per invoice and person, from the webhook", got.length === 1 && /\$1,990\.00 USD/.test(got[0].text) && got[0].ledger.cycle === `receipt:in_1:${U_SEAT}` && /sendPaymentReceipt\(supabase, row, inv\)/.test(code("app/api/billing/webhook/route.ts")), got)
  rm = rWorld({ daysLeft: 2, over: { cancel_at: new Date(T0 + 2 * DAY).toISOString() } }); st = stripeFor(2); reset(); await sweep(rm, st, { sends: false })
  check("9x a subscription set to cancel is not paused", st.calls === 0)
  const noGuard = await mutant(OPS, "const end = Date.parse(plan.aboutIso)\n  const left", "return { held: false, error: null }\n  const end = Date.parse(plan.aboutIso)\n  const left")
  rm = rWorld({ daysLeft: 2 }); st = stripeFor(2); reset(); await sweep(rm, st, { sends: false, mod: noGuard })
  check("9y CONTROL without the stage the annual charge goes unheld", !noGuard.__noMutation && !noGuard.__loadError && st.calls === 0, noGuard.__loadError)
  // ── a record that cannot be read is never silent (r8 B), and an escalation is one however many ticks ask (r8 D) ──
  const refusing = (): any => { const q: any = new Proxy(function () {}, { get(_t, k) { if (k === "then") return (res: any) => res({ data: null, error: { message: "refused" } }); return () => q } }); return q }
  const broken = (m: any, table: string, ops_?: string[]) => new Proxy(m, { get(t: any, k) { if (k !== "from") return typeof t[k] === "function" ? t[k].bind(t) : t[k]; return (tb: string) => (tb !== table ? t.from(tb) : !ops_ ? refusing() : new Proxy(t.from(tb), { get(q: any, op) { return ops_.includes(String(op)) ? () => refusing() : typeof q[op] === "function" ? q[op].bind(q) : q[op] } })) } })
  const withStaff = (m: any) => { m.tables.users.push({ id: U_STAFF9, brokerage_id: B2, user_type: "admin", platform_role: "support", email: "staff@example.test" }); return m }
  const items = (m: any, re: RegExp) => m.tables.self_heal_events.filter((e: any) => re.test(e.subject)).length
  rm = withStaff(rWorld({ daysLeft: 2 })); st = stripeFor(2); reset()
  const r1 = await sweep(broken(rm, "subscriptions"), st); await sweep(broken(rm, "subscriptions"), st)
  check("9u-2 the subscriptions read refused: nothing sent or paused, ONE 'could not check' item and bell across two ticks, the result says unchecked", mail.length === 0 && st.calls === 0 && items(rm, /could_not_check:subscriptions/) === 1 && said9(/COULD NOT CHECK/) === 1 && r1?.unchecked?.length === 1, { r1, s: staff.map((n) => n.body) })
  for (const [label, days, term, iv] of [["annual 10 days out", 10, 365, "year"], ["monthly 5 days out", 5, 30, "month"]] as const) {
    rm = withStaff(rWorld({ daysLeft: days, term })); st = stripeFor(days, iv); reset()
    const r = await sweep(broken(rm, "agent_action_ledger"), st)
    check(`9u-3 send ledger unreadable, ${label}: refused, one item, one bell`, mail.length === 0 && items(rm, /could_not_check:send ledger/) === 1 && said9(/COULD NOT CHECK \(send ledger\)/) === 1 && r?.unchecked?.length >= 1, { r, s: staff.map((n) => n.body) })
  }
  G.__LP2.cron = []
  const route = await load("app/api/cron/billing-dunning/route.ts")
  const run = async (m: any) => { G.__LP2.mem = m; G.__LP2.cron = []; const res: any = await quiet(() => route.GET?.({ headers: new Map() })); return { status: res?.status, cron: G.__LP2.cron } }
  const down = await run(broken(withStaff(rWorld({ daysLeft: 200 })), "subscriptions")), fine = await run(rWorld({ daysLeft: 200 }))
  check("9u-4 the dunning cron records FAILURE when a record could not be read (CONTRAST: success when it could)", down.status === 500 && down.cron.length === 1 && /^failure:.*could not check/.test(down.cron[0]) && fine.status === 200 && J9(fine.cron) === J9(["success"]), { down, fine })
  G.__LP2.realLedger = true
  for (const [label, ops_] of [["its reads refused", ["select"]], ["its inserts refused", ["insert"]]] as const) {
    rm = rWorld({ daysLeft: 3 }); st = stripeFor(3); reset()
    await sweep(broken(rm, "self_heal_events", [...ops_]), st, { sends: false }); await sweep(broken(rm, "self_heal_events", [...ops_]), st, { sends: false })
    check(`9p-2 the exception store with ${label}: still one escalation across two ticks`, said9(/ANNUAL renewal/) === 1, staff.map((n) => n.body))
  }
  rm = rWorld({ daysLeft: 3 }); st = stripeFor(3); reset()
  await quiet(async () => { G.__LP2.clock = T0; const go = () => ops.runSubscriptionLifecycleSweep?.(rm, new Date(T0), { stripe: st.client, pauseRenewal: st.pause, resumeRenewal: st.resume, notifyStaff: async (_s: any, n: any) => { staff.push(n); return 1 }, send: async () => ({ success: false }) }); await Promise.all([go(), go()]) })
  check("9p-3 two concurrent ticks: one escalation, one row", said9(/ANNUAL renewal/) === 1 && items(rm, /:t-3$/) === 1, { bells: said9(/ANNUAL renewal/), rows: items(rm, /:t-3$/) })
  rm = withStaff(rWorld({ daysLeft: 3 })); st = stripeFor(3); reset()
  await sweep(broken(rm, "agent_action_ledger"), st, { sends: false }); await sweep(broken(rm, "agent_action_ledger"), st, { sends: false })
  check("9p-4 the dedupe ledger itself refused: one exception item per subject, never a second bell", items(rm, /could_not_check:send ledger/) === 1 && said9(/COULD NOT CHECK/) === 1 && said9(/ANNUAL renewal/) === 1, staff.map((n) => n.body))
  G.__LP2.realLedger = false

  const key = process.env.STRIPE_SECRET_KEY; process.env.STRIPE_SECRET_KEY = "sk_test_proof"; G.__LP2.stripeUpdates = []
  await quiet(() => ops.stripePauseCollection("sub_lp2", true, "keep_as_draft"))
  if (key === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = key
  check("9z the hold keeps the invoice as a draft: nothing charged, nothing voided", J9(G.__LP2.stripeUpdates) === J9([["sub_lp2", { pause_collection: { behavior: "keep_as_draft" } }]]), G.__LP2.stripeUpdates)
  G.__LP2.ledger = null

  section("7 — nothing model-authored reaches an appraiser")
  const ai = await load("lib/vendors/appraiser-independence.ts")
  const facts = (aiSourcedCompCount: number | null) => ({ transactionId: "t", actor: { impersonating: false, isTransactionAgent: true, brokerageId: B1 }, packet: { brokerageId: B1, documentType: "appraiser_packet", transactionId: "t", ref: "docref://x", aiSourcedCompCount }, recipient: { kind: "typed", email: "appraiser@example.test", confirmed: true } })
  check("7a the existing send block refuses AI-sourced or unknown comparables and passes a clean packet", ai.appraiserPacketSendVerdict?.(facts(2))?.ok === false && ai.appraiserPacketSendVerdict?.(facts(null))?.ok === false && ai.appraiserPacketSendVerdict?.(facts(0))?.ok === true)
  const body = (src: string, fn: string) => { const s = blankStrings(stripComments(src)); const i = s.indexOf(`async function ${fn}(`); if (i < 0) return ""; const j = s.indexOf("\nasync function ", i + 20); const k = s.indexOf("\nexport async function ", i + 20); return s.slice(i, Math.min(...[j, k, s.length].filter((x) => x > 0))) }
  const PACKET_SRC = raw("app/actions/ai-listing-packet.ts")
  const callsModel = (s: string) => /generateText\s*\(/.test(s)
  const appr = body(PACKET_SRC, "fetchAppraiserSiteReport")
  check("7b the listing binder's appraiser section calls no model (it prints recorded facts)", appr.length > 100 && !callsModel(appr) && /appraiserPropertyFacts\(listing\)/.test(appr))
  check("7c CONTROL the finder sees the sibling section's model call, and a planted one here", callsModel(body(PACKET_SRC, "fetchTaxRecordReport")) && callsModel(`${appr}\n await generateText({})`))
  check("7d the reach inventory names this door", (ai.APPRAISER_REACH_ROUTES ?? []).some((x: any) => x.file === "app/actions/ai-listing-packet.ts" && x.authorship === "deterministic"))

  const PDF = "lib/documents/listing-packet-pdf.ts"
  const pdf = await load(PDF)
  const GPT = "Market commentary: values are rising; this home should appraise well."
  const oldJob = { output_url: "https://files.example/binder.pdf", config: { content: [{ type: "appraiser_report", content: { marketCommentary: GPT } }, { type: "listing_flyer", content: { headline: "Home" } }] } }
  const kept = pdf.withholdModelAppraiserSection?.(oldJob)
  check("7e an already-stored model-written appraiser section is withheld, with its hosted PDF", !!kept && kept.output_url === null && !JSON.stringify(kept).includes("appraise well") && JSON.stringify(kept).includes("headline"), kept)
  const newJob = { output_url: "u", config: { content: [{ type: "appraiser_report", content: { authorship: "recorded-facts-v1", site: {} } }] } }
  check("7f CONTRAST the recorded-facts section is left as it is", pdf.withholdModelAppraiserSection?.(newJob) === newJob)
  const spec = pdf.listingPacketSpec?.(oldJob.config.content, { address: "1 Oak" }, {}, null, "today")
  check("7g a re-render never prints the old words", !!spec && !JSON.stringify(spec).includes("appraise well"))
  check("7h both job readers pass through the withholding; lot size carries its unit", /withholdModelAppraiserSection/.test(code("app/actions/seller-open-house.ts")) && /packets \?\? \[\]\)\.map\(\(p: any\) => withholdModelAppraiserSection\(p\)\)/.test(code("app/actions/ai-listing-packet.ts")) && /lot_size_unit === "acres"/.test(code(PDF)))
  const DEF = "app/actions/appraisal-defense.ts"
  const defWorld = () => { const m = world({
    cma_reports: [{ id: "r1", brokerage_id: B1, property_address: "1 Oak", recommended_price: 400000 }],
    cma_comparables: [{ id: "k1", cma_id: "r1", address: "2 Elm", sale_price: 390000, distance_miles: 0.5, source_provider: "rentcast" }, { id: "k2", cma_id: "r1", address: "3 AI Way", sale_price: 900000, distance_miles: 0.1, source_provider: "perplexity" }, { id: "k3", cma_id: "r1", address: "4 Unsourced Ct", sale_price: 910000, distance_miles: 0.05, source_provider: null }],
    cma_price_adjustments: [{ cma_report_id: "r1", adjustment_type: "price_recommendation", adjustment_amount: 5, rationale: "MODEL SAYS raise it" }, { cma_report_id: "r1", comparable_property_id: "k1", comparable_address: "2 Elm", adjustment_type: "bedrooms", adjustment_amount: 1000, rationale: "state rate" }],
  }); G.__LP2.seat = { id: U_SEAT, email: "seat@example.test" }; return m }
  const build = async (m: any) => { defWorld(); return String(JSON.stringify(await quiet(() => m.buildAppraisalDefensePackage?.({ cmaReportId: "r1" })))) }
  const made = await build(await load(DEF))
  check("7i DRIVEN the reconsideration package is stored facts: no AI-sourced comparable, no model rationale, the factual adjustment kept", /"success":true/.test(made) && made.includes("2 Elm") && made.includes("state rate") && !made.includes("3 AI Way") && !made.includes("MODEL SAYS"), made)
  check("7i-2 a comparable with NO recorded source is not in the package", !made.includes("4 Unsourced Ct"), made)
  check("7i-3 one provenance rule: provider and MLS rows pass; no record, 'none' and an AI search do not", ["idxbroker", "rentcast", "batchdata"].every((s) => ai.compProvenanceProven?.(s) === true) && [null, undefined, "", "none", "perplexity"].every((s) => ai.compProvenanceProven?.(s as any) === false))
  const loose = await mutant(DEF, "const recorded = comps.filter((c) => compProvenanceProven(c.source_provider))", 'const recorded = comps.filter((c) => c.source_provider !== "perplexity")')
  check("7i-4 CONTROL the old filter lets the unsourced row through", (await build(loose)).includes("4 Unsourced Ct"), loose.__noMutation ?? loose.__loadError)
  check("7i-5 the appraiser packet applies the same rule where it gathers comparables (source check)", /closed: known\(sourced\.closedComps\),\s*pending: known\(sourced\.pendingComps\),\s*active: known\(sourced\.activeComps\)/.test(code("lib/kernel/appraiser-packet.ts")) && /compProvenanceProven\(c\.sourceProvider\)/.test(code("lib/kernel/appraiser-packet.ts")))
  const leaky = await mutant(DEF, 'const factual = (adjustments ?? []).filter((a: any) => a.adjustment_type !== "price_recommendation")', "const factual = (adjustments ?? [])")
  check("7j MUTATION without the filter the model's words reach the package", (await build(leaky)).includes("MODEL SAYS"), leaky.__noMutation ?? leaky.__loadError)
  const blank = await build(await load(DEF))
  check("7l a blank contract price prints no price at all: the model's recommended price never appears", !blank.includes("400000") && !blank.includes("400,000") && /"contractPrice":null/.test(blank) && /"listPrice":null/.test(blank), blank)
  const fallback = await mutant(DEF, "const contractPrice = input.contractPrice ?? null", "const contractPrice = input.contractPrice ?? report.recommended_price ?? null")
  check("7m CONTROL the old fallback puts the model's number on the page", (await build(fallback)).includes("400,000"), fallback.__noMutation ?? fallback.__loadError)
  check("7k it calls no model and is in the reach inventory", !/generateText|generateObject|@\/lib\/ai\//.test(code(DEF)) && (ai.APPRAISER_REACH_ROUTES ?? []).some((x: any) => x.file === DEF && x.authorship === "deterministic"))
  check("7n an old binder in the library is labelled, and the appraiser send door refuses a listing packet", /Agent working copy, not for the appraiser/.test(raw("app/actions/generated-documents.ts")) && /appraiserSection/.test(code("app/actions/generated-documents.ts")) && ai.appraiserPacketSendVerdict?.({ ...facts(0), packet: { ...facts(0).packet, documentType: "listing_packet" } })?.reason === "not_an_appraiser_packet")

  const vc = "lib/did/voice-consent.ts"
  const vcm = await load(vc)
  check("7o the provider-account voice and face tasks are platform staff's, with tenant words that do not send the tenant to the platform's account", (code(vc).match(/platformOnly\(`/g) ?? []).length >= 4 && /platformProviderTask\(svc, a\.brokerageId, \[[^\]]*\], staff, title, detail\)/.test(code(vc)) && !vcm.__loadError && !/platformOnly\(`[^`]*(provider account by hand|platform's [A-Za-z-]+ account)[^`]*`, /.test(code(vc)))

  // ── r8 H: telling the requester, and a provider deletion that leaves a record ──
  section("7b — the requester is told by email and bell; a provider deletion is a task and a ledger entry (driven)")
  const CON = "app/actions/superadmin/support-console.ts"
  const consoleMod = await load(CON)
  const U_STAFFH = "a0000007-0000-4000-8000-000000000160", T_H = "d0000007-0000-4000-8000-000000000160"
  const hw = () => { const m: any = world({ users: [{ id: U_STAFFH, brokerage_id: B2, user_type: "admin", platform_role: "support", email: "staff@example.test" }, { id: U_SEAT, brokerage_id: B1, user_type: "broker_owner", email: "seat@example.test" }],
    support_tickets: [{ id: T_H, brokerage_id: B1, submitted_by_user_id: U_SEAT, lane: "tenant_to_platform", subject: "Account deletion request: your own account", category: "account_deletion", priority: "high", status: "open" }], superadmin_audit_log: [] })
    G.__LP2.seat = { id: U_STAFFH, email: "staff@example.test" }; G.__LP2.ctx = { isAuthenticated: true, userId: U_STAFFH, brokerageId: B2, userType: "admin", platformRole: "support" }; G.__LP2.mail = []; G.__LP2.mailRefuses = false; G.__LP2.ledger = null; return m }
  const close = async (mod: any) => await quiet(() => mod.setTicketStatusAction?.({ ticketId: T_H, status: "resolved", reason: "Deleted on request; transaction files kept." })) as any
  let hm: any = hw(); const r8h1 = await close(consoleMod)
  const bell = () => hm.tables.notifications.filter((n: any) => n.user_id === U_SEAT && n.type === "account_deletion_outcome")
  check("7p closing a deletion request tells the person who asked by bell AND email", r8h1?.ok === true && bell().length === 1 && G.__LP2.mail.length === 1 && G.__LP2.mail[0].to === "seat@example.test" && /transaction files kept/.test(G.__LP2.mail[0].text), { r8h1, mail: G.__LP2.mail, b: bell() })
  hm = hw(); G.__LP2.mailRefuses = true; const r8h2 = await close(consoleMod)
  check("7q the email refused: the staff action does not return ok and says the person was NOT told", r8h2?.ok === false && /NOT told/.test(r8h2.error ?? "") && /provider refused/.test(r8h2.error ?? ""), r8h2)
  hm = hw(); const r8h3: any = await (async () => { const real = hm.from.bind(hm); hm.from = (t: string) => (t === "notifications" ? { select: () => real(t).select("id"), insert: async () => ({ data: null, error: { message: "refused" } }) } : real(t)); return close(consoleMod) })()
  check("7r the bell refused: not ok either", r8h3?.ok === false && /NOT told/.test(r8h3.error ?? ""), r8h3)
  const deaf = await mutant(CON, "if (telling) {", "if (false) {")
  hm = hw(); G.__LP2.mailRefuses = true; const r8h4 = await close(deaf)
  check("7s CONTROL without the check the action claims success", !deaf.__noMutation && !deaf.__loadError && r8h4?.ok === true, { e: deaf.__loadError, r8h4 })
  G.__LP2.mailRefuses = false; G.__LP2.mail = []
  const am: any = dw(); as(U_AGENT, "agent", "agent@example.test"); am.tables.users[1].email = "agent@example.test"; await req("seat", "agent@example.test")
  check("7t the deletion request is acknowledged by email too, in the fixed wording", G.__LP2.mail.length === 1 && G.__LP2.mail[0].to === "agent@example.test" && /What goes:/.test(G.__LP2.mail[0].text), G.__LP2.mail)
  const F1 = "face-1"
  const vw = () => world({ users: [{ id: U_STAFFH, brokerage_id: B2, user_type: "admin", platform_role: "support" }, { id: U_SEAT, brokerage_id: B1, user_type: "broker_owner" }], agents: [{ id: "a1000000-0000-4000-8000-000000000160", brokerage_id: B1, user_id: U_SEAT, is_active: true }], tasks: [],
    agent_voice_consents: [{ id: "c1", brokerage_id: B1, agent_id: "a1000000-0000-4000-8000-000000000160", elevenlabs_voice_id: null, likeness_ids: [F1], revoked_at: null, twin_grant: null }] })
  const withdraw = async (mod: any) => { const m: any = vw(); G.__LP2.ledger = null; G.__LP2.realLedger = true; const r: any = await quiet(() => mod.revokeTwinLikenessEverywhere?.(m, { brokerageId: B1, likenessId: F1, revokedByUserId: U_SEAT })); G.__LP2.realLedger = false; return { r, tasks: m.tables.tasks as any[], led: m.tables.agent_action_ledger.filter((l: any) => l.action === "voice.provider_deletion.task"), bells: m.tables.notifications.filter((n: any) => n.user_id === U_STAFFH) } }
  const r8w1 = await withdraw(vcm)
  check("7u a withdrawn face: platform staff are told AND a task row and a ledger entry are written", r8w1.r?.ok && r8w1.bells.length === 1 && r8w1.tasks.length === 1 && /face-1/.test(r8w1.tasks[0].title) && r8w1.led.length === 1 && r8w1.led[0].status === "executed" && r8w1.r.humanTaskIds.length === 1, { r: r8w1.r, t: r8w1.tasks, l: r8w1.led, b: r8w1.bells.length })
  const bellOnly = await mutant(vc, "return { told: told > 0, ...(await writeLikenessTask(svc, brokerageId, tenantTitle, tenantDetail)) }", "return { told: told > 0, id: null, error: null }")
  const r8w2 = await withdraw(bellOnly)
  check("7v CONTROL a bell-only deletion leaves no task", !bellOnly.__noMutation && !bellOnly.__loadError && r8w2.tasks.length === 0, bellOnly.__loadError)

  // r9 P2: the SAME face withdrawn again (a new grant) is a new withdrawal, so a new task.
  const twice = async (mod: any) => { const m: any = vw(); G.__LP2.ledger = null; G.__LP2.realLedger = true
    await quiet(() => mod.revokeTwinLikenessEverywhere?.(m, { brokerageId: B1, likenessId: F1, revokedByUserId: U_SEAT }))
    m.tables.agent_voice_consents.push({ id: "c2", brokerage_id: B1, agent_id: "a1000000-0000-4000-8000-000000000160", elevenlabs_voice_id: null, likeness_ids: [F1], revoked_at: null, twin_grant: null })
    await quiet(() => mod.revokeTwinLikenessEverywhere?.(m, { brokerageId: B1, likenessId: F1, revokedByUserId: U_SEAT })); G.__LP2.realLedger = false; return (m.tables.tasks as any[]).length }
  const two = await twice(vcm)
  check("7w withdrawing the same face a second time writes a second task", two === 2, two)
  const byText = await mutant(vc, "${[...withdrawal].sort().join(\",\")}|${staffText}", "${staffText}")
  const oneOnly = await twice(byText)
  check("7x CONTROL keyed on the words alone, the second withdrawal writes nothing", !byText.__noMutation && !byText.__loadError && oneOnly === 1, byText.__loadError ?? oneOnly)

  section("8 — counsel packet (every file stays DRAFT)")
  const packet = raw("docs/legal/drafts/v2026-12-29/00-COUNSEL-REVIEW-PACKET.md")
  const row = (t: string, id: string) => t.split("\n").find((l) => l.startsWith(`| ${id} |`)) ?? ""
  // WORDING MOVED: the packet now says which drafts were not rebuilt, not that none of 01-11 was.
  const DIR = "docs/legal/drafts/v2026-12-29", rebuilt = ["02", "03", "05", "07", "09"], notRebuilt = ["01", "04", "06", "08", "10", "11"]
  const draftsHold = () => { const inDir = (existsSync(join(ROOT, DIR)) ? readdirSync(join(ROOT, DIR)) : []).filter((f) => f.endsWith(".md")); return rebuilt.every((n) => inDir.some((f) => f.startsWith(`${n}-`))) && !inDir.some((f) => notRebuilt.some((n) => f.startsWith(`${n}-`))) && inDir.every((f) => /DRAFT — NOT IN FORCE/.test(raw(`${DIR}/${f}`)) && packet.includes(f)) }
  check("8a the packet says it is a partial rebuild and which drafts were not remade; the folder matches; every file is DRAFT", /DRAFT — NOT IN FORCE/.test(packet) && /DRAFT — not approved by counsel/.test(proc) && /Drafts 01, 04, 06, 08, 10 and 11 were NOT rebuilt/.test(packet) && draftsHold())
  const planted = join(ROOT, DIR, `06-LP2-PLANTED-${process.pid}.md`)
  let caught = false
  if (existsSync(join(ROOT, DIR))) { writeFileSync(planted, "# A file that is not a draft and that the packet does not name\n"); try { caught = !draftsHold() } finally { unlinkSync(planted) } }
  check("8a CONTROL a planted file in the folder is caught, and removing it restores the answer", caught && draftsHold())
  check("8d the renewal-law, annual-reminder, records and biometric questions are asked", [/17\. \*\*Reach of the automatic-renewal law/, /18\. \*\*Annual reminder/, /19\. \*\*Records kept at the platform/, /20\. \*\*Voice and face models/].every((q) => q.test(packet)))
  check("8g m1408 is recorded as applied, with its date", /Holds today: m1408 is applied \(ledger `20261216041812`, 2026-12-16\)/.test(row(packet, "MP-4")))
  check("8 CONTROL the row finder returns nothing for a row that is not there", row(packet, "MP-99") === "")

  section("10 — refunds: a chosen paid invoice by credit note, booked once (legal r3e; SIMULATED, stubbed Stripe)")
  // OWNER (2026-12-31): "yes add a refund button inside the OS as we have coupon creation trials, etc." The staff door refunds a
  // CHOSEN paid invoice as a Stripe credit note; the webhook books refunds made in Stripe; both meet on one row per refund.
  {
    const C1 = "cus_alpha", C2 = "cus_beta"
    const refundStripe = () => {
      const st: any = { invoices: {} as Record<string, any>, notes: [] as any[], refunds: {} as Record<string, any>, charges: {} as Record<string, any>, keys: [] as string[], params: [] as any[], created: 0, byKey: {} as Record<string, any> }
      let n = 0
      const addInvoice = (id: string, customer: string, paid: number) => {
        const pi = `pi_${id}`
        st.invoices[id] = { id, number: `NO-${id}`, customer, status: "paid", amount_paid: paid, post_payment_credit_notes_amount: 0, created: 1, currency: "usd", pi }
        st.charges[`ch_${id}`] = { id: `ch_${id}`, object: "charge", customer, payment_intent: pi, amount: paid, amount_refunded: 0 }
      }
      const makeRefund = (invoiceId: string, amount: number, status = "succeeded") => {
        const inv = st.invoices[invoiceId], ch = st.charges[`ch_${invoiceId}`], id = `re_${++n}`
        st.refunds[id] = { id, object: "refund", amount, currency: "usd", charge: ch.id, payment_intent: inv.pi, status, failure_reason: status === "failed" ? "expired_or_canceled_card" : null }
        if (status !== "failed" && status !== "canceled") ch.amount_refunded += amount
        return st.refunds[id]
      }
      const client = {
        invoices: {
          retrieve: async (id: string) => { const i = st.invoices[id]; if (!i) throw Object.assign(new Error("No such invoice"), { code: "resource_missing" }); return { ...i } },
          list: async (p: any) => ({ data: Object.values(st.invoices).filter((i: any) => i.customer === p.customer && i.status === p.status).map((i: any) => ({ ...i })) }),
        },
        creditNotes: {
          list: async (p: any) => ({ data: st.notes.filter((c: any) => c.invoice === p.invoice) }),
          create: async (p: any, o: any) => {
            st.keys.push(o?.idempotencyKey ?? null); st.params.push(p)
            if (o?.idempotencyKey && st.byKey[o.idempotencyKey]) return st.byKey[o.idempotencyKey]
            const inv = st.invoices[p.invoice]
            st.created++
            const r = makeRefund(inv.id, p.refund_amount)
            inv.post_payment_credit_notes_amount += p.amount
            const cn = { id: `cn_${st.created}`, object: "credit_note", invoice: inv.id, customer: inv.customer, currency: "usd", amount: p.amount, post_payment_amount: p.amount, out_of_band_amount: null, status: "issued", metadata: p.metadata, refunds: [{ refund: r.id, amount_refunded: p.refund_amount, type: "refund" }] }
            st.notes.push(cn)
            if (o?.idempotencyKey) st.byKey[o.idempotencyKey] = cn
            return cn
          },
        },
        refunds: { retrieve: async (id: string) => ({ ...st.refunds[id] }), list: async (p: any) => ({ data: Object.values(st.refunds).filter((r: any) => r.charge === p.charge) }) },
        charges: { retrieve: async (id: string) => ({ ...st.charges[id] }) },
        invoicePayments: {
          list: async (p: any) => {
            const inv = p.invoice ? st.invoices[p.invoice] : Object.values(st.invoices).find((x: any) => x.pi === p.payment?.payment_intent)
            return { data: inv ? [{ invoice: inv.id, payment: { type: "payment_intent", payment_intent: inv.pi }, status: "paid" }] : [] }
          },
        },
        paymentIntents: { retrieve: async (pi: string) => { const inv: any = Object.values(st.invoices).find((x: any) => x.pi === pi); return { id: pi, latest_charge: inv ? { ...st.charges[`ch_${inv.id}`] } : null } } },
      }
      return { st, client, addInvoice, makeRefund }
    }
    const subs = [{ id: S1, brokerage_id: B1, stripe_customer_id: C1, stripe_subscription_id: "sub_a" }, { id: S2, brokerage_id: B2, stripe_customer_id: C2, stripe_subscription_id: "sub_b" }]
    const inv = (id: string, b: string, amount: number) => ({ id: `bi_${id}`, brokerage_id: b, stripe_invoice_id: id, amount_cents: amount, status: "paid", refunded_cents: 0 })
    const w = world({ subscriptions: subs, billing_refunds: [], billing_invoices: [inv("in_a1", B1, 10000), inv("in_a2", B1, 5000), inv("in_a3", B1, 4000), inv("in_a4", B1, 6000), inv("in_a5", B1, 3000), inv("in_b1", B2, 7000)] })
    const R = refundStripe()
    for (const [id, c, amt] of [["in_a1", C1, 10000], ["in_a2", C1, 5000], ["in_a3", C1, 4000], ["in_a4", C1, 6000], ["in_a5", C1, 3000], ["in_b1", C2, 7000]] as const) R.addInvoice(id, c, amt)
    const refundIt = (a: any) => ops.stripeRefundInvoiceByCreditNote({ brokerageId: B1, customerId: C1, ...a }, { client: R.client })
    const book = (input: any) => quiet(() => ops.recordStripeRefund(w, input, { client: R.client, notify: notifyStaff }))
    const rows = (): Row[] => w.tables.billing_refunds ?? []
    const net = (id: string) => (w.tables.billing_invoices ?? []).find((r: Row) => r.stripe_invoice_id === id)?.refunded_cents
    const ev = (type: string, object: any) => ({ type, data: { object } })

    // 10a FULL
    const full = await refundIt({ invoiceId: "in_a1", amountCents: null, requestId: "req-full-0001" })
    const fullBook: any = await book({ brokerageId: B1, creditNote: full.creditNote, source: "staff_button" })
    check("10a FULL refund: the chosen invoice is credited in full by ONE credit note with refund_amount; one refund row keyed on the refund id (staff_button, succeeded); the invoice row's net is the whole amount",
      full.applied && full.creditNote?.amount === 10000 && R.st.params[0]?.refund_amount === 10000 && R.st.params[0]?.invoice === "in_a1" && R.st.created === 1 && rows().length === 1 && rows()[0].stripe_key === "re_1" && rows()[0].status === "succeeded"
      && rows()[0].source === "staff_button" && rows()[0].stripe_invoice_id === "in_a1" && rows()[0].stripe_credit_note_id === "cn_1" && net("in_a1") === 10000 && fullBook.refused?.length === 0, { full: full.error, rows: rows(), fullBook })
    const again = await refundIt({ invoiceId: "in_a1", amountCents: null, requestId: "req-full-0002" })
    check("10a CONTROL a second refund of that invoice is refused (nothing is left) and Stripe is not asked to make one", !again.applied && /Nothing is left to refund/.test(again.error ?? "") && R.st.keys.length === 1, again)

    // 10b PARTIAL, and the refundable ceiling
    const part = await refundIt({ invoiceId: "in_a2", amountCents: 3000, requestId: "req-part-0001" })
    await book({ brokerageId: B1, creditNote: part.creditNote, source: "staff_button" })
    check("10b PARTIAL refund of $30.00 of a $50.00 invoice: one credit note of 3000, booked, the net 3000, $20.00 left", part.applied && part.creditNote?.amount === 3000 && R.st.params.at(-1)?.refund_amount === 3000 && part.remainingCents === 2000 && net("in_a2") === 3000, part)
    const keysBefore = R.st.keys.length
    const over = await refundIt({ invoiceId: "in_a2", amountCents: 2500, requestId: "req-part-0002" })
    check("10b an amount above what is still refundable is refused before Stripe is asked, naming the figure left", !over.applied && /more than the \$20\.00 still refundable/.test(over.error ?? "") && R.st.keys.length === keysBefore, over)
    const rest = await refundIt({ invoiceId: "in_a2", amountCents: 2000, requestId: "req-part-0003" })
    await book({ brokerageId: B1, creditNote: rest.creditNote, source: "staff_button" })
    check("10b CONTROL the exact remainder is allowed, and the net is then the whole invoice", rest.applied && net("in_a2") === 5000, rest.error)
    R.makeRefund("in_a3", 1000) // a refund made on the charge in the Stripe Dashboard, outside any credit note
    const past = await refundIt({ invoiceId: "in_a3", amountCents: 3500, requestId: "req-dash-0001" })
    const within = await refundIt({ invoiceId: "in_a3", amountCents: 3000, requestId: "req-dash-0002" })
    check("10b a refund made on the charge outside a credit note counts against what is left ($30.00 of $40.00); CONTROL the $30.00 is allowed",
      !past.applied && /\$30\.00 still refundable/.test(past.error ?? "") && within.applied, { past: past.error, within: within.error })

    // 10c ONE request id → ONE refund (a double click)
    const createdBefore = R.st.created
    const [d1, d2] = await Promise.all([refundIt({ invoiceId: "in_a4", amountCents: 1000, requestId: "req-dbl-00001" }), refundIt({ invoiceId: "in_a4", amountCents: 1000, requestId: "req-dbl-00001" })])
    await book({ brokerageId: B1, creditNote: d1.creditNote, source: "staff_button" }); await book({ brokerageId: B1, creditNote: d2.creditNote, source: "staff_button" })
    const a4Rows = rows().filter((r) => r.stripe_invoice_id === "in_a4")
    check("10c a double click (the same request id twice) sends one idempotency key and makes ONE credit note and ONE booked row; the net counts it once",
      d1.applied && d2.applied && d1.idempotencyKey === d2.idempotencyKey && d1.creditNote?.id === d2.creditNote?.id && R.st.created === createdBefore + 1 && a4Rows.length === 1 && net("in_a4") === 1000, { d1: d1.idempotencyKey, d2: d2.idempotencyKey, a4Rows })
    const d3 = await refundIt({ invoiceId: "in_a4", amountCents: 1000, requestId: "req-dbl-00002" })
    check("10c CONTROL a new refund form (another request id) is another key and another refund", d3.applied && d3.idempotencyKey !== d1.idempotencyKey && R.st.created === createdBefore + 2, d3.idempotencyKey)

    // 10d the button's refund, then the webhook's arrival: ONE row
    const cn1 = R.st.notes.find((c: any) => c.id === "cn_1")
    for (const e of [ev("credit_note.created", cn1), ev("refund.created", R.st.refunds.re_1), ev("refund.updated", R.st.refunds.re_1), ev("charge.refunded", R.st.charges.ch_in_a1)]) await book({ brokerageId: B1, event: e })
    const re1 = rows().filter((r) => r.stripe_key === "re_1")
    check("10d the button refunds, then credit_note.created, refund.created, refund.updated and charge.refunded arrive: still ONE row for the refund, still marked staff_button, the net unchanged",
      re1.length === 1 && re1[0].source === "staff_button" && re1[0].stripe_credit_note_id === "cn_1" && re1[0].stripe_charge_id === "ch_in_a1" && net("in_a1") === 10000, re1)
    const dash = Object.values(R.st.refunds).find((r: any) => r.charge === "ch_in_a3" && !R.st.notes.some((c: any) => c.refunds.some((x: any) => x.refund === r.id)))
    const before = rows().length
    await book({ brokerageId: B1, event: ev("refund.created", dash) })
    const dashRow = rows().find((r) => r.stripe_key === (dash as any)?.id)
    check("10d CONTROL a different refund (made in the Dashboard on the charge) books its OWN row, found from its payment's invoice, not marked staff_button",
      rows().length === before + 1 && dashRow?.stripe_invoice_id === "in_a3" && dashRow?.source === undefined && dashRow?.status === "succeeded", dashRow)

    // 10e a credit note that credits the customer's balance, then is voided
    const balNote = { id: "cn_bal", object: "credit_note", invoice: "in_b1", customer: C2, currency: "usd", amount: 2500, post_payment_amount: 2500, out_of_band_amount: 0, refunds: [], status: "issued" }
    await quiet(() => ops.recordStripeRefund(w, { brokerageId: B2, event: ev("credit_note.created", balNote) }, { client: R.client, notify: notifyStaff }))
    const bal = rows().find((r) => r.stripe_key === "cn_bal")
    const balNet = net("in_b1")
    await quiet(() => ops.recordStripeRefund(w, { brokerageId: B2, event: ev("credit_note.voided", { ...balNote, status: "void" }) }, { client: R.client, notify: notifyStaff }))
    check("10e a credit note that credits the balance is booked as a balance credit on its own key (the credit note) for its own tenant, and the net shows it",
      bal?.kind === "balance_credit" && bal?.brokerage_id === B2 && bal?.amount_cents === 2500 && balNet === 2500, { bal, balNet })
    check("10e CONTROL voiding it marks the same row voided (no second row) and takes it out of the net", rows().filter((r) => r.stripe_key === "cn_bal").length === 1 && rows().find((r) => r.stripe_key === "cn_bal")?.status === "voided" && net("in_b1") === 0, net("in_b1"))

    // 10f a FAILED refund raises ONE staff exception
    const failedRefund = R.makeRefund("in_a5", 1500, "failed")
    const alertsBefore = alerts.length
    const f1: any = await book({ brokerageId: B1, event: ev("refund.failed", failedRefund) })
    const f2: any = await book({ brokerageId: B1, event: ev("refund.updated", failedRefund) })
    const exc = (w.tables.self_heal_events ?? []).filter((e: Row) => e.subject === `billing:refund_failed:${failedRefund.id}`)
    check("10f a failed refund is booked failed with its reason, raises ONE staff exception (exception centre and bell) however often it arrives, and leaves the net untouched",
      rows().find((r) => r.stripe_key === failedRefund.id)?.status === "failed" && rows().find((r) => r.stripe_key === failedRefund.id)?.failure_reason === "expired_or_canceled_card"
      && exc.length === 1 && alerts.length === alertsBefore + 1 && f1.raised?.[0]?.endsWith(":told") && f2.raised?.[0]?.endsWith(":known") && (net("in_a5") ?? 0) === 0, { exc, f1, f2 })
    check("10f CONTROL a succeeded refund raises none", (fullBook.raised ?? []).length === 0)

    // 10g a DUPLICATE event (Stripe redelivers the same event id): nothing re-runs
    let runs = 0
    G.__LP2.ledger = null; G.__LP2.realLedger = true // the REAL action ledger, on this world (the at-most-once is its unique key)
    const once = () => ops.withStripeEventLedger({ eventId: "evt_lp2_refund_dup", eventType: "refund.created", brokerageId: B1 }, async () => { runs++; return book({ brokerageId: B1, event: ev("refund.created", R.st.refunds.re_1) }) }, { client: w })
    const first: any = await quiet(once), second: any = await quiet(once)
    const ledgerRows = (w.tables.agent_action_ledger ?? []).filter((r: Row) => JSON.stringify(r).includes("evt_lp2_refund_dup"))
    check("10g a duplicate delivery of one event id replays: the booking ran once, one ledger row names the event, and the refund is still one row",
      first?.kind === "applied" && second?.kind === "replay" && runs === 1 && ledgerRows.length === 1 && rows().filter((r) => r.stripe_key === "re_1").length === 1, { first: first?.kind, second: second?.kind, runs, ledger: ledgerRows.length })
    const other: any = await quiet(() => ops.withStripeEventLedger({ eventId: "evt_lp2_refund_other", eventType: "refund.updated", brokerageId: B1 }, async () => { runs++; return null }, { client: w }))
    check("10g CONTROL another event id about the same refund does run", other?.kind === "applied" && runs === 2, other)
    G.__LP2.realLedger = false

    // 10h an UNKNOWN customer, 10i a CROSS-TENANT customer — the tenant comes from the customer → brokerage mapping
    const tenantOf = (object: any, svc: any = w) => ops.resolveStripeRefundTenant(R.client, svc, ev(object.object === "refund" ? "refund.created" : object.object === "charge" ? "charge.refunded" : "credit_note.created", object))
    const unknown = await tenantOf({ object: "credit_note", id: "cn_x", customer: "cus_nobody" })
    const noCustomer = await tenantOf({ object: "credit_note", id: "cn_y" })
    check("10h a credit note for a customer no brokerage holds — or naming no customer — is not booked to anyone", unknown.kind === "unknown_customer" && noCustomer.kind === "unknown_customer", { unknown, noCustomer })
    const viaCharge = await tenantOf(R.st.refunds.re_1), direct = await tenantOf({ object: "credit_note", id: "cn_z", customer: C2 })
    check("10h CONTROL a refund (which names no customer) resolves through its charge's customer to its brokerage, and a credit note through its own", viaCharge.kind === "tenant" && (viaCharge as any).brokerageId === B1 && direct.kind === "tenant" && (direct as any).brokerageId === B2, { viaCharge, direct })
    const claimsOther = await tenantOf({ object: "credit_note", id: "cn_w", customer: C1, metadata: { brokerage_id: B2 } })
    const twoHolders = await tenantOf({ object: "credit_note", id: "cn_v", customer: C1 }, memSupabase({ subscriptions: [...subs, { id: u("e", 3), brokerage_id: B2, stripe_customer_id: C1 }] }))
    check("10i CROSS-TENANT refused: a credit note whose brokerage_id names another tenant than its customer's, and a customer two brokerages hold", claimsOther.kind === "cross_tenant" && twoHolders.kind === "cross_tenant", { claimsOther, twoHolders })
    check("10i CONTROL the same credit note naming its own tenant resolves", (await tenantOf({ object: "credit_note", id: "cn_u", customer: C1, metadata: { brokerage_id: B1 } })).kind === "tenant")
    const wrongInvoice = await refundIt({ invoiceId: "in_b1", amountCents: 100, requestId: "req-cross-0001" })
    check("10i the staff door refuses another tenant's invoice and makes no credit note", !wrongInvoice.applied && /not this tenant's/.test(wrongInvoice.error ?? "") && !R.st.notes.some((c: any) => c.invoice === "in_b1"), wrongInvoice)

    // 10j the wiring, from STRIPPED source
    const route = code("app/api/billing/webhook/route.ts"), opsSrc = code(OPS), door = code("app/actions/superadmin/brokerage-management.ts"), ui = code("app/dashboard/superadmin/brokerages/[id]/brokerage-actions.tsx")
    const scope = await load("lib/billing/stripe-account-scope.ts")
    const refundEvents: string[] = [...(scope.STRIPE_REFUND_WEBHOOK_EVENTS ?? [])]
    const routeWired = (r: string) => refundEvents.length === 6 && refundEvents.every((e) => r.includes(`case "${e}":`)) && /recordStripeRefund\(supabase,/.test(r)
      && r.indexOf("resolveStripeRefundTenant(stripe, supabase, event)") > 0 && r.indexOf("resolveStripeRefundTenant(stripe, supabase, event)") < r.indexOf("withStripeEventLedger({")
    check("10j the billing webhook handles the six refund events, resolves their tenant from the customer BEFORE the event ledger, and books through the one writer; the registered event list carries them",
      routeWired(route) && refundEvents.every((e) => (scope.TENANT_BILLING_WEBHOOK_EVENTS ?? []).includes(e)), refundEvents)
    check("10j CONTROL the finder sees a route that books without resolving the tenant first", !routeWired(route.replace("resolveStripeRefundTenant(stripe, supabase, event)", "null")))
    const writerBody = (src: string) => { const at = src.indexOf("export async function recordStripeRefund("); return at < 0 ? "" : src.slice(at, src.indexOf("\nexport ", at + 10) < 0 ? undefined : src.indexOf("\nexport ", at + 10)) }
    const mails = (b: string) => /dispatchEmail|sendEmail|sendPaymentReceipt|sendSubscription|confirmCancellationByEmail/.test(b)
    check("10j the refund writer sends no email (Stripe's own receipt is the customer's notice)", writerBody(opsSrc).length > 500 && !mails(writerBody(opsSrc)))
    check("10j CONTROL a planted email send in the writer is caught", mails(writerBody(opsSrc).replace("return out\n}", "await dispatchEmail(x)\n  return out\n}")))
    const doorWired = (d: string) => { const at = d.indexOf("export async function issueRefundAction("), b = at < 0 ? "" : d.slice(at, d.indexOf("\nexport ", at + 10) < 0 ? undefined : d.indexOf("\nexport ", at + 10))
      return /requireSuperadmin\(\)/.test(b) && /requirePlatformStepUp\(\)/.test(b) && /A reason is required/.test(b) && /stripeRefundInvoiceByCreditNote\(/.test(b) && /recordStripeRefund\(svc,/.test(b) && /action: "brokerage\.refund_issued"/.test(b) && /requestId:/.test(b) }
    check("10j the staff door keeps the gate, the step-up, the required reason and the audit row, refunds by credit note with the form's request id, and books the refund", doorWired(door))
    check("10j CONTROL the finder sees a door that dropped the step-up", !doorWired(door.split("requirePlatformStepUp()").join("Promise.resolve({ ok: true })")))
    check("10j the staff screen lists the tenant's paid invoices to choose from and sends the chosen invoice and the form's request id",
      /listRefundableInvoicesAction\(brokerage\.id\)/.test(ui) && /invoiceId: inv\.id/.test(ui) && /requestId: refundRequestId/.test(ui))
    check("10j a credit note is hunted as a money-moving call beside a refund (the platform key moves no tenant money)", ["refunds.create", "creditNotes.create"].every((c) => (scope.MONEY_MOVING_STRIPE_CALLS ?? []).includes(c)))

    // 10l (legal r4, P3) the STAFF BUTTON driven through its door (issueRefundAction), on the REAL action ledger: the refund runs
    // inside withActionLedger keyed on the opened form, and a refund Stripe REFUSES leaves an audit row too. SIMULATED.
    {
      const BM = await load("app/actions/superadmin/brokerage-management.ts")
      const U_STAFF = u("f", 1), STAFF_EMAIL = "staff@example.test"
      ;(w.tables.users ??= []).push({ id: U_STAFF, brokerage_id: null, user_type: "broker", platform_role: "superadmin", email: STAFF_EMAIL })
      w.tables.superadmin_audit_log ??= []
      const fresh = { id: U_STAFF, email: STAFF_EMAIL, last_sign_in_at: new Date().toISOString() }
      // The live column's default (m687: attempts integer NOT NULL DEFAULT 1), which the in-memory store does not apply by itself.
      const fromW = w.from.bind(w)
      ;(w as any).from = (t: string) => { const b: any = fromW(t); if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) } return b }
      G.__LP2.mem = w; G.__LP2.seat = fresh; G.__LP2.realLedger = true; G.__LP2.stripeClient = R.client
      process.env.STRIPE_SECRET_KEY = "sk_test_lp2_refund_door"
      const audits = (a: string) => (w.tables.superadmin_audit_log ?? []).filter((r: Row) => r.action === a)
      const ledgerOf = () => (w.tables.agent_action_ledger ?? []).filter((r: Row) => r.action === "billing.refund.issue")
      const brief = () => ledgerOf().map((r: Row) => ({ key: r.idempotency_key, status: r.status, attempts: r.attempts, outcome: r.outcome, ref: r.provider_ref }))
      const args = (requestId: string, amountCents = 500) => ({ brokerageId: B1, reason: "Charged twice for December", invoiceId: "in_a4", amountCents, requestId })
      const made0 = R.st.created
      try {
        check("10l the refund door loads", typeof BM.issueRefundAction === "function", BM.__loadError)
        const realCreate = R.client.creditNotes.create
        R.client.creditNotes.create = async () => { throw new Error("Stripe refused the credit note: the charge is disputed") }
        const refused: any = await quiet(() => BM.issueRefundAction(args("req-r4-refuse-01")))
        R.client.creditNotes.create = realCreate
        const ra = audits("brokerage.refund_refused")
        check("10l a refund STRIPE REFUSES leaves an audit row too — who asked, the reason, the invoice and amount, and Stripe's answer — and the ledger records the attempt as failed; no credit note",
          refused?.ok === false && /disputed/.test(refused?.error ?? "") && ra.length === 1 && ra[0].actor_user_id === U_STAFF && ra[0].details?.reason === "Charged twice for December"
          && ra[0].details?.invoice_id === "in_a4" && ra[0].details?.amount_cents === 500 && /disputed/.test(String(ra[0].details?.stripe_error ?? ""))
          && ledgerOf().length === 1 && ledgerOf()[0].status === "failed" && ledgerOf()[0].actor_user_id === U_STAFF && R.st.created === made0, { refused, ra, ledger: brief() })
        const retried: any = await quiet(() => BM.issueRefundAction(args("req-r4-refuse-01")))
        check("10l the SAME form sent again after Stripe refused does refund — a failed attempt is taken again — once, with its issued audit row and the ledger settled executed",
          retried?.ok === true && R.st.created === made0 + 1 && audits("brokerage.refund_issued").length === 1 && ledgerOf().filter((r: Row) => r.status === "executed").length === 1
          && ledgerOf().find((r: Row) => r.status === "executed")?.provider_ref === retried?.creditNoteId, { retried, ledger: brief() })
        const again: any = await quiet(() => BM.issueRefundAction(args("req-r4-refuse-01")))
        check("10l a SECOND submit of a form that refunded refunds nothing more, and says so in words", again?.ok === false && /already submitted/.test(again?.error ?? "") && R.st.created === made0 + 1 && audits("brokerage.refund_issued").length === 1, again)
        const other: any = await quiet(() => BM.issueRefundAction(args("req-r4-second-02", 300)))
        check("10l CONTROL a newly opened form (another request id) is a new refund", other?.ok === true && R.st.created === made0 + 2 && audits("brokerage.refund_issued").length === 2, other)
        const ledgered = ledgerOf().length
        G.__LP2.seat = { ...fresh, last_sign_in_at: new Date(Date.now() - 6 * 3_600_000).toISOString() }
        const stale: any = await quiet(() => BM.issueRefundAction(args("req-r4-stale-003")))
        check("10l CONTROL without a fresh sign-in the door refuses before Stripe is asked or the ledger is written", stale?.ok === false && R.st.created === made0 + 2 && ledgerOf().length === ledgered, stale)
      } finally { G.__LP2.realLedger = false; G.__LP2.stripeClient = null; G.__LP2.seat = null; delete process.env.STRIPE_SECRET_KEY; (w as any).from = fromW }
      const doorBody = (d: string) => { const at = d.indexOf("export async function issueRefundAction("); return at < 0 ? "" : d.slice(at, d.indexOf("\nexport ", at + 10) < 0 ? undefined : d.indexOf("\nexport ", at + 10)) }
      const insideLedger = (b: string) => { const at = b.indexOf("await withActionLedger<RefundOutcome>("); return at > 0 && [b.indexOf("stripeRefundInvoiceByCreditNote({", at), b.indexOf("recordStripeRefund(svc,", at), b.indexOf('action: "brokerage.refund_refused"', at), b.indexOf('action: "brokerage.refund_issued"', at)].every((i) => i > at) && b.indexOf("stripeRefundInvoiceByCreditNote({") > at }
      check("10l the button's Stripe call, its booking and both of its audit rows sit inside the action ledger's run", insideLedger(doorBody(door)))
      check("10l CONTROL the finder sees a door that refunds outside the ledger", !insideLedger(doorBody(door).replace("await withActionLedger<RefundOutcome>(", "await noLedger(")))
      const hookLedgered = (r: string) => { const at = r.indexOf("const applied = await withStripeEventLedger({"), end = r.indexOf("if (refused.length > 0) throw", at), c = r.indexOf('case "refund.created":')
        return at > 0 && c > at && end > c && /recordStripeRefund\(supabase, \{ brokerageId: eventTenant,/.test(r.slice(c, end)) }
      check("10l ALREADY WIRED the webhook's refund booking runs inside the Stripe event ledger (withStripeEventLedger → withActionLedger, driven in 10g), for the tenant resolved before it (10j)", hookLedgered(route))
      check("10l CONTROL the finder sees a booking outside the event ledger", !hookLedgered(route.replace("const applied = await withStripeEventLedger({", "const applied = await noLedger({")))
    }

    // 10k m1613 NOT APPLIED: every use of its schema answers in words and is relayed (the register rows of packet m1613 cite these)
    const ABSENT_REFUND_TABLE = "10k-m1613-absent-billing_refunds-write", ABSENT_REFUND_READ = "10k-m1613-absent-billing_refunds-read", ABSENT_NET = "10k-m1613-absent-refunded_cents-write"
    const noTable = world({ subscriptions: subs, billing_invoices: [inv("in_a1", B1, 10000)] }, { missingTables: ["billing_refunds"] } as any)
    const t1: any = await quiet(() => ops.recordStripeRefund(noTable, { brokerageId: B1, creditNote: cn1, source: "staff_button" }, { client: R.client, notify: notifyStaff }))
    check(`${ABSENT_REFUND_TABLE}: with no billing_refunds table the booking is refused in words that name the table, nothing is booked, and the refusal is returned (the webhook throws on it, so Stripe redelivers; the door shows it)`,
      t1.booked?.length === 0 && t1.refused?.some((x: string) => /billing_refunds re_1: relation "public\.billing_refunds" does not exist/.test(x)) && /refused\.push\(\.\.\.booked\.refused\)/.test(route)
      && /booked\.refused\.length \? \{ warning:/.test(door), t1)
    const errChain: any = { eq: () => errChain, then: (res: any) => res({ data: null, error: { message: 'relation "public.billing_refunds" does not exist', code: "42P01" } }) }
    const readFails = world({ subscriptions: subs, billing_refunds: [], billing_invoices: [inv("in_a1", B1, 10000)] })
    const readFailsSvc = { from: (t: string) => t === "billing_refunds" ? { upsert: (...a: any[]) => (readFails.from("billing_refunds") as any).upsert(...a), select: () => errChain } : readFails.from(t) }
    const t2: any = await quiet(() => ops.recordStripeRefund(readFailsSvc, { brokerageId: B1, creditNote: cn1 }, { client: R.client, notify: notifyStaff }))
    check(`${ABSENT_REFUND_READ}: when the refunds cannot be read back the invoice's net is not guessed; the read's refusal is returned in words`,
      t2.refused?.some((x: string) => /^billing_refunds read: relation/.test(x)) && (readFails.tables.billing_invoices ?? [])[0]?.refunded_cents === 0, t2)
    const noNet = world({ subscriptions: subs, billing_refunds: [], billing_invoices: [inv("in_a1", B1, 10000)] }, { missingColumns: { billing_invoices: ["refunded_cents"] } })
    const t3: any = await quiet(() => ops.recordStripeRefund(noNet, { brokerageId: B1, creditNote: cn1 }, { client: R.client, notify: notifyStaff }))
    check(`${ABSENT_NET}: with no billing_invoices.refunded_cents the refund row is still booked and the net's refusal is returned in words naming the column`,
      t3.booked?.includes("re_1") && t3.refused?.some((x: string) => /^billing_invoices\.refunded_cents: column "refunded_cents"/.test(x)), t3)
    check("10k CONTROL with the schema present the same booking is refused nowhere", (await quiet(() => ops.recordStripeRefund(world({ subscriptions: subs, billing_refunds: [], billing_invoices: [inv("in_a1", B1, 10000)] }), { brokerageId: B1, creditNote: cn1 }, { client: R.client, notify: notifyStaff })) as any).refused?.length === 0)
  }

  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
