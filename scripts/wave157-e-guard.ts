#!/usr/bin/env tsx
/**
 * scripts/wave157-e-guard.ts — wave 157, lane 157E. A PAYING BROKERAGE / TEAM CANCELS: ITS DEPENDENTS ARE OFFERED THEIR OWN PLAN,
 * DRIVEN. Owner: "if the brokerage or team payers decide to cancel the plan, the payers teams/users have a chance to convert to a
 * paying tenant account." D13 (30 calendar days after the PAID-THROUGH date, affirmative agreement before any charge, documented
 * custody) and D14 (brokerage archives preserved; only consented / authorized portable information moves).
 *
 * Every scenario DRIVES lib/kernel/sponsor-conversion.ts on the in-memory client, with the REAL createTenantCore
 * (lib/kernel/tenant-creation.ts) behind activation (its env-bound executors — owner domain rows, ISA actor, assistant, event bus,
 * curriculum, baseline, readiness and the HOSTED STRIPE CHECKOUT — are counted stubs, as scripts/subscriber-convergence-guard.ts
 * injects them), the REAL revokeScopeMemberships, the REAL reactToMembershipChange (the queue recheck), the REAL seatGate and the
 * REAL executeAgentDeactivation (the brokerage's own successor decision).
 *
 *   §A  W157-10  a brokerage paying 10 agents cancels → 10 offers, 0 charges, 0 new subscriptions; an unrelated paying tenant is
 *                untouched; four elect, the rest do not; each elector's own billing relationship starts only after their explicit
 *                agreement AND after the paid-through date; non-electors never get a subscription.
 *   §B  W157-11  a sponsored team converts under the existing Team tier within its real seat cap; a member joins the team's plan
 *                (0 relationships for the member); the new team tenant inherits NO brokerage contacts / credentials.
 *   §C  W157-12  an agent with an open deal is HELD (deal_coordinator) until the brokerage names a successor; the deal stays under the
 *                former brokerage; no closing record is deleted; the converted seat has no membership left in the old tenant.
 *   §D  W157-13  a TEAM-tier payer cancelling affects only its own members; another team tenant is untouched; no duplicate fee.
 *   §E  W157-33  the payer reinstates → open offers withdrawn ONCE, converted seats keep their own plan, no duplicate seat,
 *                subscription, notification or charge; a second reconcile changes nothing.
 *   §F  W157-34  (billing side; the payout topology is lane 157F's) — no conversion step writes a commission table, and the
 *                commission rows are byte-identical before and after every scenario.
 *   §G  the ARBITER priority, the D13 window, the custody matrix, and the wiring (reactor, cron, page, session doors).
 *
 * SIMULATED: Stripe is a counted stub (no checkout session is created, no card is charged); the "verified billing" Stripe would
 * confirm (checkout.session.completed → 'active') is NOT driven — the row is proven to stay paywalled ('trialing', trial_end ≤ now)
 * until then. Email is a counted stub of the governed egress (dispatchEmail is not called).
 * RED AT BASE: W157E_ROOT=<base tree> runs the same checks against the pre-wave tree; every driven door is ABSENT there.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157E_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const src = (f: string) => stripComments(raw(f))

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__E = { mem: null as MemClient | null, emits: 0 }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__E.mem }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => { globalThis.__E.emits++; return { inserted: true } }; export const asWriteResult = () => ({ error: null })",
  "@/lib/stripe": "export const stripe = new Proxy({}, { get() { throw new Error('stripe is a seam in this proof — never called') } }); export const getPlatformStripe = async () => { throw new Error('stripe is a seam in this proof — never called') }",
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
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <X,>(fn: () => Promise<X>): Promise<X> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive<X>(fn: () => Promise<X>): Promise<{ r: any; threw: string | null }> {
  // agent_action_ledger.attempts has DEFAULT 1 (m687); the in-memory client applies no defaults (as scripts/wave156-s-guard.ts does).
  for (const r of ((G.__E.mem as MemClient | null)?.tables.agent_action_ledger ?? [])) r.attempts ??= 1
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── TIME: every date is derived from THIS run's clock; the product takes `deps.now` ─────────────────────────────────────
const DAY = 86_400_000
const RUN = Date.now()
const P = new Date(RUN + 10 * DAY).toISOString()            // the sponsor's paid-through date (in the future at issue time)
const at = (ms: number) => () => new Date(ms)
const BEFORE_P = at(RUN)                                       // issue / decide: before the paid-through date
const AFTER_P = at(Date.parse(P) + 1 * DAY)                    // inside the window
const PAST_WINDOW = at(Date.parse(P) + 31 * DAY)               // the window (30 calendar days) has closed

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2), B3 = u("b", 3), TT = u("b", 4), TT2 = u("b", 5)
const S1 = u("5", 1), S2 = u("5", 2), S3 = u("5", 3), ST = u("5", 4), ST2 = u("5", 5)
const BO = u("a", 1), TC1 = u("a", 2), X1 = u("a", 3)
const A = (n: number) => u("c", n)            // B1's ten agents (users.id)
const AG = (n: number) => u("d", n)           // their agents.id
const L1 = u("e", 1), M1 = u("e", 2), M2 = u("e", 3), M3 = u("e", 4), L2 = u("e", 5), N1 = u("e", 6), BO3 = u("e", 7)
const T1 = u("f", 1), T2 = u("f", 2)
const OWN = u("9", 1), P1 = u("9", 2), P2 = u("9", 3), Q1 = u("9", 4), Q0 = u("9", 5)
const TX1 = u("7", 1), C1 = u("6", 1), C3 = u("6", 3), CD1 = u("8", 1)

const TIERS: Row[] = [
  { id: u("4", 1), tier_name: "solo_agent", display_name: "Solo Agent", max_agents: 2, monthly_price_cents: 4900, annual_price_cents: 49000, setup_fee_cents: 0, is_active: true },
  { id: u("4", 2), tier_name: "team", display_name: "Team", max_agents: 10, monthly_price_cents: 19900, annual_price_cents: 199000, setup_fee_cents: 0, is_active: true },
  { id: u("4", 3), tier_name: "brokerage", display_name: "Brokerage", max_agents: 30, monthly_price_cents: 49900, annual_price_cents: 499000, setup_fee_cents: 0, is_active: true },
  { id: u("4", 4), tier_name: "multi_location", display_name: "Multi-Location", max_agents: null, monthly_price_cents: null, annual_price_cents: null, setup_fee_cents: null, is_active: true },
]
const sub = (id: string, b: string, over: Row = {}): Row => ({ id, brokerage_id: b, status: "active", cancel_at: null, cancelled_at: null, current_period_start: new Date(Date.parse(P) - 30 * DAY).toISOString(), current_period_end: P, trial_end: null, stripe_subscription_id: null, tier_id: null, created_at: new Date(RUN - 90 * DAY).toISOString(), ...over })
const usr = (id: string, b: string, type: string, email: string, over: Row = {}): Row => ({ id, brokerage_id: b, user_type: type, email, first_name: email.split("@")[0], last_name: "Test", status: "active", deleted_at: null, team_id: null, platform_role: null, ...over })

function world(): MemClient {
  const agentsB1 = Array.from({ length: 10 }, (_, i) => usr(A(i + 1), B1, "agent", `agent${i + 1}@b1.test`))
  return memSupabase({
    brokerages: [
      { id: B1, name: "Sponsor Realty", plan_tier: "brokerage", status: "active", billing_metadata: {} },
      { id: B2, name: "Independent Solo", plan_tier: "solo_agent", status: "active", billing_metadata: {} },
      { id: B3, name: "Team Sponsor Realty", plan_tier: "brokerage", status: "active", billing_metadata: {} },
      { id: TT, name: "Paying Team", plan_tier: "team", status: "active", billing_metadata: {} },
      { id: TT2, name: "Other Team", plan_tier: "team", status: "active", billing_metadata: {} },
    ],
    subscriptions: [
      sub(S1, B1, { cancel_at: new Date(RUN).toISOString() }),   // cancel requested — paid through P
      sub(S2, B2), sub(S3, B3), sub(ST, TT, { cancel_at: new Date(RUN).toISOString() }), sub(ST2, TT2),
    ],
    subscription_tiers: TIERS.map((r) => ({ ...r })),
    users: [
      usr(BO, B1, "broker_owner", "owner@b1.test"), usr(TC1, B1, "tc", "tc@b1.test"), ...agentsB1,
      usr(X1, B2, "agent", "solo@b2.test"),
      usr(BO3, B3, "broker_owner", "owner@b3.test"),
      usr(L1, B3, "team_lead", "lead1@b3.test", { team_id: T1 }), usr(M1, B3, "agent", "m1@b3.test", { team_id: T1 }), usr(M2, B3, "agent", "m2@b3.test", { team_id: T1 }), usr(M3, B3, "agent", "m3@b3.test", { team_id: T1 }),
      usr(L2, B3, "team_lead", "lead2@b3.test", { team_id: T2 }), usr(N1, B3, "agent", "n1@b3.test", { team_id: T2 }),
      usr(OWN, TT, "team_lead", "own@tt.test"), usr(P1, TT, "agent", "p1@tt.test"), usr(P2, TT, "agent", "p2@tt.test"),
      usr(Q0, TT2, "team_lead", "q0@tt2.test"), usr(Q1, TT2, "agent", "q1@tt2.test"),
    ],
    agents: [
      ...Array.from({ length: 10 }, (_, i) => ({ id: AG(i + 1), user_id: A(i + 1), brokerage_id: B1, team_id: null, license_number: `LIC-${i + 1}`, is_active: true })),
      ...[L1, M1, M2, M3].map((id, i) => ({ id: u("3", i + 1), user_id: id, brokerage_id: B3, team_id: T1, license_number: `T1-${i}`, is_active: true })),
      ...[L2, N1].map((id, i) => ({ id: u("3", i + 11), user_id: id, brokerage_id: B3, team_id: T2, license_number: `T2-${i}`, is_active: true })),
      ...[P1, P2].map((id, i) => ({ id: u("3", i + 21), user_id: id, brokerage_id: TT, team_id: null, license_number: `TT-${i}`, is_active: true })),
      { id: u("3", 31), user_id: Q1, brokerage_id: TT2, team_id: null, license_number: "TT2-1", is_active: true },
    ],
    teams: [
      { id: T1, brokerage_id: B3, name: "Alpha Team", team_lead_id: L1, deleted_at: null, location_id: null },
      { id: T2, brokerage_id: B3, name: "Beta Team", team_lead_id: L2, deleted_at: null, location_id: null },
    ],
    locations: [{ id: u("2", 1), brokerage_id: B1, name: "Head Office" }],
    organization_members: [
      { id: u("1", 1), brokerage_id: B1, user_id: A(1), scope_kind: "tenant", location_id: null, team_id: null, revoked_at: null, evidence: {} },
      { id: u("1", 2), brokerage_id: B1, user_id: A(2), scope_kind: "tenant", location_id: null, team_id: null, revoked_at: null, evidence: {} },
    ],
    // B1's book: A4 holds an open deal + a client; A1 holds nothing (its book was already handed over).
    contacts: [
      { id: C1, brokerage_id: B1, agent_id: AG(4), source_agent_id: null, deleted_at: null, first_name: "Client" },
      { id: C3, brokerage_id: B3, agent_id: u("3", 12), source_agent_id: null, deleted_at: null, first_name: "Team Client" },   // N1's (Beta team) client
    ],
    leads: [],
    transactions: [{ id: TX1, brokerage_id: B1, agent_id: AG(4), buyer_agent_id: null, seller_agent_id: null, contact_id: C1, status: "under_contract", stage: "CLOSING_PREP", deleted_at: null }],
    commission_distributions: [{ id: CD1, brokerage_id: B1, transaction_id: TX1, agent_id: AG(4), amount: 9000, status: "pending", distribution_type: "agent" }],
    agent_commissions: [],
    platform_credentials: [{ id: u("2", 9), brokerage_id: B3, agent_user_id: L1, platform: "google", access_token: "sealed", is_active: true }],
    sequence_enrollments: [{ id: u("2", 5), brokerage_id: B1, enrolled_by: A(1), status: "active", trigger_metadata: {} }],
    social_posts: [], orchestrator_tasks: [],
    sponsor_conversion_offers: [], notifications: [], agent_action_ledger: [], lifecycle_events: [],
    marketing_assets: [], calendar_events: [], qr_codes: [], book_projects: [], user_role_assignments: [], activities: [], tasks: [], transaction_tasks: [], listings: [], property_alerts: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], sponsor_conversion_offers: [["brokerage_id", "subject_user_id", "subject_kind", "cycle_key"]] } })
}

// ── counted executors ───────────────────────────────────────────────────────────────────────────────────────────────────
const C = { emails: 0, adminBells: 0, checkouts: 0, domain: 0, moves: 0 }
const resetCounts = () => { C.emails = 0; C.adminBells = 0; C.checkouts = 0; C.domain = 0; C.moves = 0 }
let mem: MemClient
let tc: any
const tenantDeps = () => ({
  domainRecords: async (p: any) => { C.domain++; await mem.from("agents").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId).select("id"); return { success: true, agentId: null, coordinatorId: null, domainRecordsCreated: ["agents"] } },
  isaActor: async () => ({ userId: null, created: false }),
  starterAssistant: async () => ({ seeded: false, withPhoto: false }),
  emitEvent: async () => ({ inserted: true }),
  curriculum: async () => ({ authored: 0, topics: 0 }),
  // THE HOSTED STRIPE CHECKOUT — SIMULATED. Counted; nothing is charged.
  checkout: async (_s: any, i: any) => { C.checkouts++; return { ok: true, url: `https://checkout.stripe.test/${i.brokerageId}`, sessionId: `cs_sim_${C.checkouts}`, setupFeeCents: 0, setupFeeWaived: false, recurringCents: 0, discount: null } },
  accountRepair: async () => ({ success: true, repaired: [] }),
  operatingBaseline: async (_s: any, id: string) => ({ ok: true, websitePath: `/site/${id}`, snapshotVersion: null, items: [], refused: [], preserved: [] }),
  readiness: async () => ({ ready: true, blockers: [], checkedAt: new Date(RUN).toISOString() }),
  reportOutcome: async () => ({}),
  structure: { invite: async () => ({ success: true }), report: async () => ({}) },
})
const deps = (now: () => Date, over: Record<string, unknown> = {}) => ({
  now,
  notifyAdmins: async () => { C.adminBells++; return 1 },
  sendEmail: async () => { C.emails++; return { success: true } },
  siteUrl: () => "https://app.example.test",
  createTenant: (s: any, i: any) => tc.createTenantCore(s, i, tenantDeps()),
  assignUserToBrokerage: async (p: any) => {   // the canonical mover's effect (users + agents rows), counted
    C.moves++
    const { error } = await mem.from("users").update({ brokerage_id: p.brokerageId }).eq("id", p.userId).select("id")
    await mem.from("agents").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId).select("id")
    return { success: !error }
  },
  assignUserToTeam: async (p: any) => { await mem.from("users").update({ team_id: p.teamId }).eq("id", p.userId).select("id"); return { success: true } },
  ...over,
})
const T = (t: string): Row[] => mem.tables[t] ?? []
const offersOf = (b: string) => T("sponsor_conversion_offers").filter((o) => o.brokerage_id === b)
const offerFor = (b: string, userId: string, kind = "agent") => offersOf(b).find((o) => o.subject_user_id === userId && o.subject_kind === kind)
const subsCount = () => T("subscriptions").length
const writesTo = (table: string, pred: (p: Row) => boolean = () => true) => mem.writes.filter((w) => w.table === table && pred(w.payload)).length

async function main() {
  let sc: any = null
  try { sc = await quiet(() => load("lib/kernel/sponsor-conversion.ts")); tc = await quiet(() => load("lib/kernel/tenant-creation.ts")) }
  catch (e) { console.log(`  (lib/kernel/sponsor-conversion.ts cannot be loaded from ${ROOT}: ${(e as Error).message.slice(0, 160)})`) }
  const absent = !sc

  // ═══ §A — W157-10 ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A · W157-10 — a brokerage paying 10 agents cancels: each eligible dependent is offered its own plan; nothing is charged")
  mem = world(); G.__E.mem = mem; resetCounts()
  const subsBefore = subsCount()
  const b2Before = JSON.stringify(T("subscriptions").find((s) => s.id === S2))
  const issue1 = absent ? { r: null, threw: "absent at base" } : await drive(() => sc.issueSponsorConversionOffers(mem, { payerBrokerageId: B1, trigger: "cancel_requested", actorUserId: BO }, deps(BEFORE_P)))
  check("W157-10 POSITIVE: the payer's cancellation issues one offer to each of its 10 agents", issue1.r?.ok === true && issue1.r.issued === 10 && offersOf(B1).length === 10, issue1.r ?? issue1.threw)
  check("W157-10: staff (tc) and the payer's own admin are NOT offered a self-pay plan (they are not sponsored producer seats)", !!issue1.r && !offerFor(B1, TC1) && !offerFor(B1, BO))
  check("W157-10: every offer states plan, price, effective date = paid-through, a 30-day window, and what continues / stays",
    offersOf(B1).length === 10 && offersOf(B1).every((o) => o.offered_tier === "solo_agent" && o.terms?.price?.monthly_cents === 4900 && o.terms.effective_at === P && Date.parse(o.window_ends_at) - Date.parse(P) === 30 * DAY && o.terms.stays_with_brokerage.length > 0 && o.terms.continues.length > 0 && /Nothing is charged/.test(o.terms.charge_statement)))
  check("W157-10: each person is told through the existing rails — 10 in-app bells, 10 emails (governed egress stub), the payer once",
    T("notifications").filter((n) => n.type === "sponsor_conversion_offer").length === 10 && C.emails === 10 && C.adminBells === 1, { bells: T("notifications").length, emails: C.emails, admin: C.adminBells })
  check("W157-10 NEGATIVE: the cancellation created NO subscription and opened NO checkout (no auto-created subscription, no charge)", subsCount() === subsBefore && C.checkouts === 0, { subs: subsCount(), checkouts: C.checkouts })
  check("W157-10 NEGATIVE: the unrelated paying tenant's subscription is untouched (no write, byte-identical)", JSON.stringify(T("subscriptions").find((s) => s.id === S2)) === b2Before && writesTo("subscriptions") === 0 && !offersOf(B2).length)
  const emailsAfterFirst = C.emails
  const issue2 = absent ? { r: null } : await drive(() => sc.issueSponsorConversionOffers(mem, { payerBrokerageId: B1, trigger: "cancel_requested", actorUserId: BO }, deps(BEFORE_P)))
  check("W157-10: a second issue for the same cycle issues nothing and sends nothing (idempotent)", issue2.r?.ok === true && (issue2.r.issued ?? 0) === 0 && offersOf(B1).length === 10 && C.emails === emailsAfterFirst, issue2.r)

  // Four elect, one declines, five do nothing.
  const accept = (userId: string, over: Record<string, unknown> = {}, now = BEFORE_P) => {
    const o = offerFor(B1, userId)
    return drive(() => sc.respondToSponsorConversionOffer(mem, { offerId: o?.id, actor: { userId, brokerageId: B1 }, decision: "accept", termsDigest: o?.terms_digest, billingCycle: "monthly", ...over }, deps(now)))
  }
  const wrongDigest = absent ? { r: null } : await accept(A(1), { termsDigest: "0".repeat(64) })
  check("W157-10 NEGATIVE: agreeing to terms other than the stored offer's (stale digest) is refused — no affirmative agreement, no consent", wrongDigest.r?.ok === false && wrongDigest.r.code === "terms_changed" && offerFor(B1, A(1))?.status === "offered", wrongDigest.r)
  const otherPerson = absent ? { r: null } : await drive(() => sc.respondToSponsorConversionOffer(mem, { offerId: offerFor(B1, A(1))?.id, actor: { userId: A(2), brokerageId: B1 }, decision: "accept", termsDigest: offerFor(B1, A(1))?.terms_digest }, deps(BEFORE_P)))
  const adminForThem = absent ? { r: null } : await drive(() => sc.respondToSponsorConversionOffer(mem, { offerId: offerFor(B1, A(1))?.id, actor: { userId: BO, brokerageId: B1 }, decision: "accept", termsDigest: offerFor(B1, A(1))?.terms_digest }, deps(BEFORE_P)))
  const crossTenant = absent ? { r: null } : await drive(() => sc.respondToSponsorConversionOffer(mem, { offerId: offerFor(B1, A(1))?.id, actor: { userId: A(1), brokerageId: B2 }, decision: "accept", termsDigest: offerFor(B1, A(1))?.terms_digest }, deps(BEFORE_P)))
  check("W157-10 NEGATIVE: another agent, the payer's admin, or the right person from another tenant cannot agree on someone's behalf",
    otherPerson.r?.code === "not_your_offer" && adminForThem.r?.code === "not_your_offer" && crossTenant.r?.code === "not_your_offer" && offerFor(B1, A(1))?.status === "offered")
  const elect: Array<{ r: any; threw: string | null }> = absent ? [] : [await accept(A(1)), await accept(A(2)), await accept(A(3)), await accept(A(4))]
  const declined = absent ? { r: null } : await drive(() => sc.respondToSponsorConversionOffer(mem, { offerId: offerFor(B1, A(5))?.id, actor: { userId: A(5), brokerageId: B1 }, decision: "decline" }, deps(BEFORE_P)))
  check("W157-10 POSITIVE: four agents independently agree to their existing plan; one declines; five do nothing",
    elect.length === 4 && elect.every((e) => e.r?.ok === true && e.r.status === "accepted" && e.r.charges === 0) && declined.r?.status === "declined" &&
    offersOf(B1).filter((o) => o.status === "accepted").length === 4 && offersOf(B1).filter((o) => o.status === "offered").length === 5, elect.map((e) => e.r?.code ?? e.threw))
  check("W157-10: each acceptance carries consent evidence (who, when, the digest of the exact terms, the cycle chosen)",
    offersOf(B1).filter((o) => o.status === "accepted").length === 4 && offersOf(B1).filter((o) => o.status === "accepted").every((o) => o.consent?.user_id === o.subject_user_id && o.consent?.terms_digest === o.terms_digest && o.consent?.billing_cycle === "monthly" && o.consent?.decision === "accept"))
  check("W157-10 NEGATIVE: agreeing charged nothing and created no subscription (consent is not a charge)", subsCount() === subsBefore && C.checkouts === 0)

  // Activation before the paid-through date = the sponsor still pays: wait.
  const early = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B1, A(1))?.id, actor: { userId: A(1), brokerageId: B1 } }, deps(BEFORE_P)))
  check("W157-10 / D13 NEGATIVE: before the paid-through date the seat is still the sponsor's — no second payment relationship", early.r?.ok === false && early.r.code === "wait" && subsCount() === subsBefore && C.checkouts === 0, early.r)
  const a1 = absent ? { r: null, threw: "absent" } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B1, A(1))?.id, actor: { userId: A(1), brokerageId: B1 } }, deps(AFTER_P)))
  const a1Tenant = a1.r?.brokerageId
  const a1Sub = T("subscriptions").filter((s) => s.brokerage_id === a1Tenant)
  check("W157-10 POSITIVE: after the paid-through date the elector's OWN tenant exists with exactly ONE billing relationship (POSITIVE CONTROL for the counters above)",
    a1.r?.ok === true && !!a1Tenant && a1Tenant !== B1 && a1Sub.length === 1 && a1.r.billingRelationships === 1 && subsCount() === subsBefore + 1 && C.checkouts === 1, a1.r ?? a1.threw)
  check("W157-10: that relationship is PAYWALLED until Stripe verifies payment (trialing, trial_end ≤ now — the person pays on Stripe's page; SIMULATED)",
    a1Sub.length === 1 && a1Sub[0].status === "trialing" && Date.parse(a1Sub[0].trial_end) <= Date.now() + 1000 && /checkout\.stripe\.test/.test(a1.r?.checkoutUrl ?? ""), a1Sub[0])
  const a1Again = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B1, A(1))?.id, actor: { userId: A(1), brokerageId: a1Tenant } }, deps(AFTER_P)))
  check("W157-10 NEGATIVE: activating again opens no second relationship and no second checkout (one payment relationship per seat)", a1Again.r?.ok === true && a1Again.r.billingRelationships === 0 && subsCount() === subsBefore + 1 && C.checkouts === 1, a1Again.r)
  const nonElectorTry = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B1, A(6))?.id, actor: { userId: A(6), brokerageId: B1 } }, deps(AFTER_P)))
  check("W157-10 NEGATIVE: a person who never agreed cannot be activated — no subscription for any non-elector", nonElectorTry.r?.ok === false && nonElectorTry.r.code === "not_accepted" && [5, 6, 7, 8, 9, 10].every((n) => T("users").find((x) => x.id === A(n))?.brokerage_id === B1))
  const late = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B1, A(2))?.id, actor: { userId: A(2), brokerageId: B1 } }, deps(PAST_WINDOW)))
  check("D13 NEGATIVE: after the 30-day window an accepted-but-unstarted offer is closed — nothing is created", late.r?.ok === false && late.r.code === "expired" && subsCount() === subsBefore + 1, late.r)
  const a2 = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B1, A(2))?.id, actor: { userId: A(2), brokerageId: B1 } }, deps(AFTER_P)))
  check("D13 POSITIVE CONTROL: the same offer started INSIDE the window converts (the window, not the offer, refused above)", a2.r?.ok === true && a2.r.billingRelationships === 1, a2.r)

  // Old authority ends at once; queued sends rechecked.
  const a1User = T("users").find((x) => x.id === A(1))
  check("§4 old authority ends AT ONCE: the converted seat sits only in its new tenant, its sponsor memberships are revoked",
    a1User?.brokerage_id === a1Tenant && T("organization_members").filter((m) => m.user_id === A(1) && m.brokerage_id === B1 && !m.revoked_at).length === 0 &&
    T("organization_members").filter((m) => m.user_id === A(2) && m.brokerage_id === B1 && !m.revoked_at).length === 0, a1User)
  check("§4 queued sends under the old seat are held by the queue recheck (reactToMembershipChange, driven) — the enrollment is paused",
    T("sequence_enrollments").find((e) => e.enrolled_by === A(1))?.status === "paused" &&
    T("agent_action_ledger").some((l) => l.action === "membership.queue.recheck" && l.brokerage_id === B1), T("sequence_enrollments"))
  check("§4 POSITIVE CONTROL: a seat that did not convert keeps its standing (no enrollment of a stayer was touched, A6 still in B1)", T("users").find((x) => x.id === A(6))?.brokerage_id === B1)

  // ═══ §C — W157-12 (deal custody) ═══════════════════════════════════════════════════════════════════════════════════════
  section("§C · W157-12 — an agent converts while a closing is pending: the deal stays under the correct controller")
  const txBefore = JSON.stringify(T("transactions"))
  const cdBefore = JSON.stringify(T("commission_distributions"))
  const held = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B1, A(4))?.id, actor: { userId: A(4), brokerageId: B1 } }, deps(AFTER_P)))
  check("W157-12 NEGATIVE→HOLD: an open deal role in the former brokerage HOLDS activation (arbiter winner deal_coordinator, compliance_officer handed the contract) — no tenant, no charge",
    held.r?.ok === false && held.r.code === "custody_hold" && held.r.arbitration?.winner === "deal_coordinator" && held.r.arbitration.handoffs.some((h: Row) => h.manager === "compliance_officer") &&
    T("users").find((x) => x.id === A(4))?.brokerage_id === B1 && subsCount() === subsBefore + 2, held.r)
  check("W157-12: the hold is recorded on the offer and the payer is told what to do (deal_coordinator + data_steward touchpoints)",
    !!offerFor(B1, A(4))?.holds?.reasons?.length && C.adminBells >= 3)
  check("W157-12: while held, the deal row is byte-identical (no controller change, no deletion)", JSON.stringify(T("transactions")) === txBefore)
  const ad = absent ? null : await quiet(() => load("lib/agents/agent-deactivation.ts"))
  const deact = ad ? await drive(() => ad.executeAgentDeactivation(mem, { brokerageId: B1, agentId: AG(4), userId: A(4), successorAgentId: AG(10), agentBookDisposition: "reassign", actorUserId: BO })) : { r: null }
  const a4 = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B1, A(4))?.id, actor: { userId: A(4), brokerageId: B1 } }, deps(AFTER_P)))
  const tx = T("transactions").find((t) => t.id === TX1)
  check("W157-12 POSITIVE: once the brokerage names a successor (executeAgentDeactivation, driven), the agent converts",
    deact.r?.ok !== false && a4.r?.ok === true && a4.r.billingRelationships === 1, { deact: deact.r ?? deact.threw, a4: a4.r })
  check("W157-12: the pending closing stays with the FORMER brokerage under the successor — never in the new tenant, never deleted",
    !!tx && tx.brokerage_id === B1 && tx.agent_id === AG(10) && T("transactions").length === 1 && !T("transactions").some((t) => t.brokerage_id === a4.r?.brokerageId), tx)
  check("W157-12 NEGATIVE: no dual access — the converted seat holds no live membership in the old tenant and its users row points only at the new one",
    T("users").find((x) => x.id === A(4))?.brokerage_id === a4.r?.brokerageId && T("organization_members").filter((m) => m.user_id === A(4) && m.brokerage_id === B1 && !m.revoked_at).length === 0)
  check("W157-34 (billing side; seam with 157F): the earned commission row is byte-identical after the conversion (payment custody not rewritten by a plan change)",
    JSON.stringify(T("commission_distributions")) === cdBefore && writesTo("commission_distributions") === 0)

  // ═══ §E — W157-33 (reinstatement) ═══════════════════════════════════════════════════════════════════════════════════════
  section("§E · W157-33 — the payer reinstates: memberships reconcile once; no duplicate seat, subscription, notice or charge")
  const preRec = absent ? { r: null } : await drive(() => sc.reconcileSponsorReinstatement(mem, { payerBrokerageId: B1 }, deps(AFTER_P)))
  check("W157-33 POSITIVE CONTROL: while the payer is still cancelling, reconcile withdraws nothing", preRec.r?.ok === true && preRec.r.reinstated === false && preRec.r.withdrawn === 0, preRec.r)
  const s1 = T("subscriptions").find((s) => s.id === S1)!; s1.cancel_at = null; s1.status = "active"
  const omBefore = T("organization_members").length, usersBefore = JSON.stringify(T("users").filter((x) => x.brokerage_id === B1).map((x) => x.id).sort())
  const subsBeforeRec = subsCount(), bellsBeforeRec = T("notifications").length, checkoutsBefore = C.checkouts
  const rec1 = absent ? { r: null } : await drive(() => sc.reconcileSponsorReinstatement(mem, { payerBrokerageId: B1 }, deps(AFTER_P)))
  const openLeft = offersOf(B1).filter((o) => o.status === "offered" || o.status === "accepted").length
  check("W157-33 POSITIVE: every OPEN offer is withdrawn once (A3 accepted-unstarted + 5 untouched); converted seats keep their own plan",
    rec1.r?.ok === true && rec1.r.reinstated === true && rec1.r.withdrawn === 6 && openLeft === 0 && offersOf(B1).filter((o) => o.status === "converted").length === 3 && rec1.r.converted === 3, rec1.r)
  check("W157-33: each withdrawn person is told once; the payer once", T("notifications").length - bellsBeforeRec === 6 && rec1.r?.notified === 6)
  const rec2 = absent ? { r: null } : await drive(() => sc.reconcileSponsorReinstatement(mem, { payerBrokerageId: B1 }, deps(AFTER_P)))
  check("W157-33 NEGATIVE: a second reconcile withdraws nothing and notifies no one (idempotent)", rec2.r?.ok === true && rec2.r.withdrawn === 0 && T("notifications").length - bellsBeforeRec === 6, rec2.r)
  check("W157-33 NEGATIVE: no duplicate seat / membership / subscription / charge — memberships and B1's roster unchanged, no checkout",
    T("organization_members").length === omBefore && JSON.stringify(T("users").filter((x) => x.brokerage_id === B1).map((x) => x.id).sort()) === usersBefore && subsCount() === subsBeforeRec && C.checkouts === checkoutsBefore)
  const reissue = absent ? { r: null } : await drive(() => sc.issueSponsorConversionOffers(mem, { payerBrokerageId: B1, trigger: "cancel_requested", actorUserId: BO }, deps(AFTER_P)))
  check("W157-33 NEGATIVE: a reinstated payer's (late) cancel event issues no new offers", reissue.r?.ok === false && reissue.r.code === "payer_reinstated", reissue.r)
  const withdrawnStart = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B1, A(3))?.id, actor: { userId: A(3), brokerageId: B1 } }, deps(AFTER_P)))
  check("W157-33 NEGATIVE: a withdrawn acceptance can no longer open a billing relationship", withdrawnStart.r?.ok === false && subsCount() === subsBeforeRec, withdrawnStart.r)

  // ═══ §B — W157-11 (team) ═════════════════════════════════════════════════════════════════════════════════════════════
  section("§B · W157-11 — a sponsored team converts under the existing Team tier; it inherits no brokerage client list or credential")
  const issueT = absent ? { r: null } : await drive(() => sc.issueSponsorConversionOffers(mem, { payerBrokerageId: B3, trigger: "sponsorship_removed", scope: { kind: "team", teamId: T1 }, actorUserId: BO3 }, deps(BEFORE_P)))
  const teamOffer = offerFor(B3, L1, "team")
  check("W157-11 POSITIVE: removing ONE team's sponsorship offers the team (to its lead, Team tier, 4 seats ≤ cap 10) and each of its 4 people",
    issueT.r?.ok === true && issueT.r.issued === 5 && teamOffer?.offered_tier === "team" && teamOffer.terms.seats === 4 && teamOffer.terms.seat_cap === 10, issueT.r)
  check("W157-13 NEGATIVE (in-brokerage): the other team's people get no offer", !offerFor(B3, L2) && !offerFor(B3, N1) && !offerFor(B3, L2, "team"))
  const resp = (b: string, userId: string, kind = "agent", over: Row = {}) => { const o = offerFor(b, userId, kind); return drive(() => sc.respondToSponsorConversionOffer(mem, { offerId: o?.id, actor: { userId, brokerageId: b }, decision: "accept", termsDigest: o?.terms_digest, billingCycle: "monthly", ...over }, deps(BEFORE_P))) }
  const m3own = absent ? { r: null } : await resp(B3, M3)
  const leadTeam = absent ? { r: null } : await resp(B3, L1, "team")
  check("W157-11: the team accepts; a member who already took their own plan is not seated (or billed) twice on the team",
    m3own.r?.status === "accepted" && leadTeam.r?.status === "accepted" && JSON.stringify(offerFor(B3, L1, "team")?.terms.seat_user_ids) === JSON.stringify([L1, M1, M2].sort()), offerFor(B3, L1, "team")?.terms)
  const m1join = absent ? { r: null } : await resp(B3, M1)
  check("W157-11: a member on the team's accepted plan agrees to JOIN it — no price, no billing cycle, nothing charged to them",
    m1join.r?.status === "accepted" && offerFor(B3, M1)?.consent?.join_team === true && offerFor(B3, M1)?.consent?.billing_cycle === null, offerFor(B3, M1)?.consent)
  const m1early = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B3, M1)?.id, actor: { userId: M1, brokerageId: B3 } }, deps(AFTER_P)))
  check("W157-11 NEGATIVE: the member cannot join before the lead starts the team plan — and the seat stays where it was", m1early.r?.code === "team_not_converted" && T("users").find((x) => x.id === M1)?.brokerage_id === B3, m1early.r)
  const subsBeforeTeam = subsCount()
  const lt = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B3, L1, "team")?.id, actor: { userId: L1, brokerageId: B3 } }, deps(AFTER_P)))
  const teamTenant = lt.r?.brokerageId
  check("W157-11 POSITIVE: the lead starts the team's own tenant on the EXISTING Team tier with ONE billing relationship",
    lt.r?.ok === true && lt.r.billingRelationships === 1 && T("brokerages").find((b) => b.id === teamTenant)?.plan_tier === "team" && subsCount() === subsBeforeTeam + 1, lt.r)
  check("W157-11 NEGATIVE: the team inherits NO brokerage-wide client list or credential (0 contacts, 0 credentials in the new tenant)",
    T("contacts").filter((c) => c.brokerage_id === teamTenant).length === 0 && T("platform_credentials").filter((c) => c.brokerage_id === teamTenant).length === 0)
  check("W157-11 POSITIVE CONTROL: the former brokerage still holds its client and the lead's old credential row (nothing was copied OR moved)",
    T("contacts").some((c) => c.id === C3 && c.brokerage_id === B3) && T("platform_credentials").some((c) => c.brokerage_id === B3))
  const m1 = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B3, M1)?.id, actor: { userId: M1, brokerageId: B3 } }, deps(AFTER_P)))
  check("W157-11: the member joins the team's tenant through the seat gate (REAL seatGate) — 0 billing relationships for the member",
    m1.r?.ok === true && m1.r.brokerageId === teamTenant && m1.r.billingRelationships === 0 && subsCount() === subsBeforeTeam + 1 && T("users").find((x) => x.id === M1)?.brokerage_id === teamTenant, m1.r)
  const m3 = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B3, M3)?.id, actor: { userId: M3, brokerageId: B3 } }, deps(AFTER_P)))
  check("W157-11: the member who chose their own plan gets their own tenant (one relationship), not a seat on the team", m3.r?.ok === true && m3.r.billingRelationships === 1 && m3.r.brokerageId !== teamTenant, m3.r)
  // Seat cap: a team plan whose catalogue cap is already full refuses a joining member (fresh world, cap 1).
  {
    const saveMem = mem
    mem = world(); G.__E.mem = mem
    mem.tables.subscription_tiers.find((r) => r.tier_name === "team")!.max_agents = 10
    await quiet(async () => {
      await sc?.issueSponsorConversionOffers(mem, { payerBrokerageId: B3, trigger: "sponsorship_removed", scope: { kind: "team", teamId: T1 }, actorUserId: BO3 }, deps(BEFORE_P))
      for (const [id, k] of [[L1, "team"], [M1, "agent"]] as const) { const o = offerFor(B3, id, k); await sc?.respondToSponsorConversionOffer(mem, { offerId: o?.id, actor: { userId: id, brokerageId: B3 }, decision: "accept", termsDigest: o?.terms_digest }, deps(BEFORE_P)) }
      await sc?.activateSponsorConversion(mem, { offerId: offerFor(B3, L1, "team")?.id, actor: { userId: L1, brokerageId: B3 } }, deps(AFTER_P))
    })
    mem.tables.subscription_tiers.find((r) => r.tier_name === "team")!.max_agents = 1
    const full = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(B3, M1)?.id, actor: { userId: M1, brokerageId: B3 } }, deps(AFTER_P)))
    check("W157-11 NEGATIVE: the team's real seat cap is enforced — a member is refused a seat over the cap and stays where they were",
      full.r?.ok === false && full.r.code === "seat_gate" && T("users").find((x) => x.id === M1)?.brokerage_id === B3, full.r)
    mem = saveMem; G.__E.mem = mem
  }

  // ═══ §D — W157-13 (team payer) ═════════════════════════════════════════════════════════════════════════════════════════
  section("§D · W157-13 — a TEAM payer cancelling affects only its own sponsored members")
  const tt2Before = JSON.stringify({ u: T("users").filter((x) => x.brokerage_id === TT2), s: T("subscriptions").filter((s) => s.brokerage_id === TT2) })
  const writesBefore = mem.writes.length
  const issueTT = absent ? { r: null } : await drive(() => sc.issueSponsorConversionOffers(mem, { payerBrokerageId: TT, trigger: "cancel_requested", actorUserId: OWN }, deps(BEFORE_P)))
  check("W157-13 POSITIVE: the team payer's two members are offered; the paying owner is not; no team offer (the payer IS the team)",
    issueTT.r?.ok === true && issueTT.r.issued === 2 && !!offerFor(TT, P1) && !!offerFor(TT, P2) && !offerFor(TT, OWN) && !offersOf(TT).some((o) => o.subject_kind === "team"), issueTT.r)
  check("W157-13 NEGATIVE: another team tenant's seats and subscription are untouched (no write touches it)",
    JSON.stringify({ u: T("users").filter((x) => x.brokerage_id === TT2), s: T("subscriptions").filter((s) => s.brokerage_id === TT2) }) === tt2Before &&
    !mem.writes.slice(writesBefore).some((w) => w.payload?.brokerage_id === TT2) && !offersOf(TT2).length)
  const p1a = absent ? { r: null } : await resp(TT, P1)
  const p1b = absent ? { r: null } : await resp(TT, P1)
  const subsTT = subsCount(), coTT = C.checkouts
  const p1x = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(TT, P1)?.id, actor: { userId: P1, brokerageId: TT } }, deps(AFTER_P)))
  const p1y = absent ? { r: null } : await drive(() => sc.activateSponsorConversion(mem, { offerId: offerFor(TT, P1)?.id, actor: { userId: P1, brokerageId: p1x.r?.brokerageId } }, deps(AFTER_P)))
  check("W157-13 NEGATIVE: no duplicate fee — accepting twice is one consent, activating twice is one subscription and one checkout",
    p1a.r?.status === "accepted" && p1b.r?.ok === true && p1x.r?.billingRelationships === 1 && p1y.r?.billingRelationships === 0 && subsCount() === subsTT + 1 && C.checkouts === coTT + 1, { p1x: p1x.r, p1y: p1y.r })

  // ═══ §F — W157-34 source side ══════════════════════════════════════════════════════════════════════════════════════════
  section("§F · W157-34 (billing side) — no conversion step writes a commission table")
  const scSrc = src("lib/kernel/sponsor-conversion.ts")
  const writesCommission = (code: string) => /\.from\(\s*["'`](commission_[a-z_]*|agent_commissions|transaction_commissions|commission_splits)["'`]\s*\)\s*\.(insert|update|upsert|delete)\b/.test(code)
  check("W157-34 POSITIVE CONTROL: the finder recognises a commission write in a specimen", writesCommission(`svc.from("commission_distributions").update({ status: "paid" })`))
  check("W157-34 NEGATIVE: lib/kernel/sponsor-conversion.ts writes NO commission table (stripped source)", scSrc.length > 0 && !writesCommission(scSrc), scSrc.length)
  check("W157-34: the custody matrix names earned commissions as former-brokerage custody, never moved by this module",
    !absent && sc.SPONSOR_CUSTODY_MATRIX.some((m: Row) => m.tables.includes("commission_distributions") && m.custodian === "former_brokerage" && m.cls === "not_transferable" && m.moved_by_this_module === false))

  // ═══ §G — arbiter, window, custody, wiring ═════════════════════════════════════════════════════════════════════════════
  section("§G · the arbiter, the D13 window, the custody matrix and the wiring")
  if (!absent) {
    const base = { offerStatus: "accepted", sponsorLive: false, now: new Date(Date.parse(P) + DAY).toISOString(), paidThroughAt: P, windowEndsAt: new Date(Date.parse(P) + 30 * DAY).toISOString(), openDealRoles: 0, heldContacts: 0, openLeads: 0, queuedSends: 0 }
    const arb = (o: Row) => sc.arbitrateSponsorConversion({ ...base, ...o })
    check("arbiter: a live sponsor withdraws first (finance_manager), even over a closed window and an open deal", arb({ sponsorLive: true, openDealRoles: 2, now: new Date(Date.parse(P) + 40 * DAY).toISOString() }).verdict === "withdraw")
    check("arbiter: a closed window expires (cron_manager) before any hold", arb({ openDealRoles: 2, now: new Date(Date.parse(P) + 40 * DAY).toISOString() }).winner === "cron_manager")
    check("arbiter: before paid-through → wait (finance_manager)", arb({ now: new Date(Date.parse(P) - DAY).toISOString() }).verdict === "wait")
    check("arbiter: an open deal holds with deal_coordinator, a held book with data_steward", arb({ openDealRoles: 1 }).winner === "deal_coordinator" && arb({ heldContacts: 1 }).winner === "data_steward")
    check("arbiter: queued sends always hand off to campaign_orchestrator; a clean seat activates (POSITIVE CONTROL)", arb({ queuedSends: 3 }).handoffs.some((h: Row) => h.manager === "campaign_orchestrator") && arb({}).verdict === "activate")
    const reg = raw("lib/kernel/manager-registry.ts")
    const keys = Object.values(sc.SPONSOR_CONVERSION_ROUTES) as string[]
    check("every touchpoint routes to a REAL registered manager key (finance_manager, data_steward, compliance_officer, deal_coordinator, campaign_orchestrator, cron_manager)",
      keys.length > 0 && keys.every((k) => new RegExp(`["']${k}["']`).test(reg)) && ["finance_manager", "data_steward", "compliance_officer", "deal_coordinator", "campaign_orchestrator", "cron_manager"].every((k) => keys.includes(k)))
    check("D13: the window constant is 30 calendar days and opens AT the paid-through date", sc.SPONSOR_CONVERSION_WINDOW_DAYS === 30 && sc.conversionWindow(P).effectiveAt === P && Date.parse(sc.conversionWindow(P).windowEndsAt) - Date.parse(P) === 30 * DAY)
    check("D13: a failed payment was paid through the START of its period; a cancellation through the END", sc.paidThroughFor("payment_suspension", { current_period_start: "S", current_period_end: "E" }) === "S" && sc.paidThroughFor("cancel_requested", { current_period_start: "S", current_period_end: "E" }) === "E")
    const snap = raw("scripts/schema-snapshot.ts")
    const bt = await quiet(() => load("lib/kernel/brokerage-transfer.ts"))
    const tables = [...new Set((sc.SPONSOR_CUSTODY_MATRIX as Row[]).flatMap((m) => m.tables as string[]))]
    const missing = tables.filter((t) => !new RegExp(`^\\s*${t}: \\[`, "m").test(snap))
    check(`custody matrix: every table it names is a LIVE table in the schema snapshot (${tables.length} tables)`, tables.length >= 15 && missing.length === 0, missing)
    check("custody matrix POSITIVE CONTROL: the table finder rejects a made-up table", !new RegExp(`^\\s*no_such_table_157e: \\[`, "m").test(snap))
    check("custody matrix: one vocabulary — every class is a brokerage-transfer CHILD_TRANSFER_CLASSES value; nothing is moved by this module; the 9 named items are covered",
      (sc.SPONSOR_CUSTODY_MATRIX as Row[]).every((m) => (bt.CHILD_TRANSFER_CLASSES as string[]).includes(m.cls) && m.moved_by_this_module === false) &&
      ["contacts", "documents", "communications", "marketing_assets", "calendar_events", "qr_codes", "book_projects", "platform_credentials", "transactions"].every((t) => tables.includes(t)))
    // expiry sweep with a clock, with a control
    const saveMem = mem
    mem = world(); G.__E.mem = mem
    await quiet(() => sc.issueSponsorConversionOffers(mem, { payerBrokerageId: B1, trigger: "cancel_requested", actorUserId: BO }, deps(BEFORE_P)))
    const subsSweep = subsCount()
    const sw0 = await drive(() => sc.runSponsorConversionSweep(mem, deps(AFTER_P, { loadAccess: async () => ({ state: "active", blocked: false }) })))
    check("cron_manager sweep: the team payer whose plan is ending (cancel_at, no offers yet) has offers issued by the sweep — its owner excluded; the live payers get none",
      sw0.r?.issued === 2 && offersOf(TT).length === 2 && !offerFor(TT, OWN) && !offersOf(B2).length && !offersOf(TT2).length && !offersOf(B3).length, sw0.r)
    const openBefore = T("sponsor_conversion_offers").filter((o) => o.status === "offered" || o.status === "accepted").length
    const sw1 = await drive(() => sc.runSponsorConversionSweep(mem, deps(PAST_WINDOW, { loadAccess: async () => ({ state: "active", blocked: false }) })))
    check("cron_manager sweep: inside the window nothing expires (CONTROL); past it every open offer expires — nothing charged, nothing created",
      sw0.r?.expired === 0 && openBefore === 12 && sw1.r?.expired === openBefore && T("sponsor_conversion_offers").every((o) => o.status === "expired") && subsCount() === subsSweep, { sw0: sw0.r, sw1: sw1.r })
    const tSub = T("subscriptions").find((s) => s.id === ST2)!; tSub.status = "past_due"
    const sw2 = await drive(() => sc.runSponsorConversionSweep(mem, deps(AFTER_P, { loadAccess: async (_s: any, b: string) => (b === TT2 ? { state: "past_due", blocked: true } : { state: "active", blocked: false }) })))
    check("cron_manager sweep: a payer suspended for non-payment (past due, access refused) triggers payment_suspension offers", offersOf(TT2).length === 1 && offersOf(TT2)[0].trigger === "payment_suspension", sw2.r)
    mem = saveMem; G.__E.mem = mem
    // the payer's view never carries the dependents' billing
    const pv = await drive(() => sc.listPayerSponsorOffers(mem, B1))
    check("payer view: status only — no plan, price, terms or consent of any dependent", pv.r?.ok === true && pv.r.offers.length === 10 && pv.r.offers.every((o: Row) => !("terms" in o) && !("consent" in o) && !("offered_tier" in o)), pv.r?.offers?.[0])
    const mine = await drive(() => sc.listMySponsorOffers(mem, A(6)))
    check("the person's view: only their own offers", mine.r?.ok === true && mine.r.offers.length === 1 && mine.r.offers[0].subject_user_id === A(6))
  } else {
    check("arbiter / window / custody / sweep (ABSENT AT BASE)", false, "lib/kernel/sponsor-conversion.ts does not exist")
  }
  const reactor = src("lib/kernel/event-reactor.ts")
  check("wiring: the SUBSCRIPTION_CANCELLED reaction issues offers (skipping a billing handoff) and the restoring events reconcile reinstatement",
    /issueSponsorConversionOffers\(svc,\s*\{\s*payerBrokerageId:\s*params\.brokerageId,\s*trigger:\s*"cancel_requested"/.test(reactor) && /brokerage_handoff/.test(reactor) && /reconcileSponsorReinstatement\(svc/.test(reactor))
  check("wiring: the daily billing cron runs the sponsor conversion sweep (cron_manager stewards the window)", /runSponsorConversionSweep\(svc\)/.test(src("app/api/cron/billing-dunning/route.ts")))
  const acts = src("app/actions/sponsor-conversion.ts")
  const exportsAll = [...acts.matchAll(/export\s+(async\s+)?function\s+(\w+)/g)]
  const exportParams = [...acts.matchAll(/export\s+async\s+function\s+\w+\(([^)]*)\)/g)].map((m) => m[1])
  check("session doors: a 'use server' file whose every export is async, and no export takes a tenant id from the caller",
    /^\s*["']use server["']/.test(raw("app/actions/sponsor-conversion.ts")) && exportsAll.length >= 5 && exportsAll.every((m) => !!m[1]) && exportParams.length === exportsAll.length && exportParams.every((p) => !/brokerage/i.test(p)), { exports: exportsAll.map((m) => m[2]), exportParams })
  check("session doors POSITIVE CONTROL: the export finder sees a non-async export in a specimen", [..."export function x() {}".matchAll(/export\s+(async\s+)?function\s+(\w+)/g)].some((m) => !m[1]))
  check("surface: /dashboard/admin/billing (the paywall's exempt page) mounts the person's offer card and the payer's status card",
    /SponsorConversionOfferCard/.test(src("app/dashboard/admin/billing/page.tsx")) && /SponsorConversionPayerCard/.test(src("app/dashboard/admin/billing/page.tsx")) && /isPaywalledPath|PAYWALL_EXEMPT_PREFIXES/.test(raw("lib/billing/billing-access.ts")) && raw("lib/billing/billing-access.ts").includes(`"/dashboard/admin/billing"`))
  check("§4 queued sends are re-judged AT EXECUTION: the governed egress asks the billing gate for 'comms.send' (stripped source)",
    /mayUseAndAfford\(/.test(src("lib/providers/dispatch.ts")) && /["']comms\.send["']/.test(src("lib/providers/dispatch.ts")))
  check("migration m1115 declares the table with row security and the one-offer-per-cycle key (NOT applied by this lane)",
    /CREATE TABLE IF NOT EXISTS public\.sponsor_conversion_offers/.test(raw("supabase/migrations/m1115-sponsor-conversion-offers.sql")) && /ENABLE ROW LEVEL SECURITY/.test(raw("supabase/migrations/m1115-sponsor-conversion-offers.sql")) && /sponsor_conversion_offers_one_per_cycle/.test(raw("supabase/migrations/m1115-sponsor-conversion-offers.sql")))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE157_E_PASS" : "WAVE157_E_FAIL")
  if (failed) console.log(`FAILED: ${fails.join(" | ")}`)
  console.log(`BLIND SPOTS: Stripe is SIMULATED (a counted checkout stub; the webhook's checkout.session.completed → 'active' — the VERIFIED payment — is not driven, only the paywalled 'trialing' row before it). Email is a counted stub of dispatchEmail (the governed egress itself is not driven). Row security of m1115 and of the old tenant's documents is not driven (the in-memory client has no RLS): "no old-tenant access" is proven on the two facts the live policies read (users.brokerage_id and active organization_members), not on a policy. The canonical membership mover (lib/kernel/users.ts assignUserToBrokerage) and the owner's domain rows are counted executors with the same row effect; seatGate, revokeScopeMemberships, reactToMembershipChange, executeAgentDeactivation and createTenantCore are REAL. The export of a released personal sphere is NOT built (D14 explicit_transfer needs the brokerage's release + each client's consent) — the custody plan is read-only. A re-cancel inside the SAME paid period after a reinstatement reuses the cycle key and issues no fresh offers (named, not fixed). The reactor / cron wiring is source-checked, not driven.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
