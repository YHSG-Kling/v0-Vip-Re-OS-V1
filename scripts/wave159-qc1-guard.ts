#!/usr/bin/env tsx
/**
 * scripts/wave159-qc1-guard.ts — WAVE 159 · ROUND QZ · LANE QC1: ONE tenant Business Administration hub (Settings → Business
 * administration, app/settings/users/page.tsx) over the doors it links and upgrades. Gates QZ07 (buy seats with the proration and
 * the renewal shown first, sandbox or capped, with a receipt), QZ35 (seat billing counts each ACTIVE entitled revenue seat once;
 * extra assignments never double-charge; staff and sponsored seats stay distinct) and the users/seat half of QZ31 (several people
 * hold one role; the role and assignment editor writes on the server).
 *
 * DRIVES THE REAL PRODUCT DOORS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159QC1_ROOT (default:
 * this tree) so the same file run against the pre-round tree shows which cases were red there:
 *   §1 QZ35 — lib/kernel/seat-usage.ts resolveSeatUsage (the count the gate and the bill read), resolveSeatLedger, and the hub's
 *      door app/actions/billing.ts getSeatLedgerAction.
 *   §2 QZ07 — app/actions/billing.ts previewSeatPurchaseAction / buySeatPackagesAction / setSeatSpendCapAction /
 *      getBillingAdminAction over lib/billing/stripe-subscription-ops.ts stripeSetSeatPackages and a COUNTED fake Stripe SDK.
 *   §3 QZ31 — app/dashboard/settings/offices/actions.ts assignResponsibilityAction / endResponsibilityAction /
 *      getResponsibilityBoardAction over lib/kernel/tenant-creation.ts.
 *   §4 the journey — add user → invite (app/actions/admin/invite-user.ts inviteUser) → accept (lib/onboarding/state-machine.ts
 *      acceptUserInvitationOnFirstLogin) → assign → buy a seat (sandbox) → revoke (app/actions/admin/update-user.ts
 *      revokeMemberAccess), every state read back from the tables.
 *   §5 wiring (source rules on stripped source, each with a positive control).
 *   §6 QZ35 follow-up — the invitation doors keep the seat honest (app/actions/admin/invitations.ts revokeInvitationAction releases
 *      the seat a never-joined invitee held; resendInvitationAction asks the seat gate before it re-seats, with a receipt), and the
 *      overage projection's active agents are the gate's count (lib/kernel/billing.ts calculateOverageExposure).
 * Dates come from the run (no calendar fixture judged against the clock); ids are fixed and uuid-shaped; rows the doors mint are
 * found by email or by action, never by a random id. Nothing is written inside the repository (W159QC1_DUMP, when set, must point
 * outside it — the renderer reads the hub's three views from there).
 */
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { mentionsFigure, figureFinderControl } from "./figure-absence"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159QC1_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const code = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? blankStrings(stripComments(readFileSync(p, "utf8"))) : "" }
const stripped = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QC1 = {
  db: null as MemClient | null, user: null as { id: string; email: string | null } | null, providers: 0, fetches: 0,
  stripe: { retrieves: 0, updates: [] as Array<{ id: string; body: any }>, livemode: false as boolean, items: [] as Array<{ id: string; price: { id: string }; quantity: number }> },
}
const S = "globalThis.__QC1"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/navigation": "export function redirect(u){ throw new Error('NEXT_REDIRECT ' + u) }; export function notFound(){ throw new Error('NEXT_NOT_FOUND') }; export function useRouter(){ return { refresh(){}, push(){}, replace(){} } }; export function usePathname(){ return '/' }; export function useSearchParams(){ return new URLSearchParams() }",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }; export { createClient as createServerClient }`,
  // THE COUNTED STRIPE SDK: retrieve answers the subscription in the mode the scenario sets; update records the exact body (quantity,
  // proration_behavior, proration_date) and applies it to the items, so a second purchase sees the first.
  "@/lib/stripe": `const Q = () => ${S}.stripe; export const STRIPE_API_VERSION = 'fixture'; export const stripe = { subscriptions: {
    retrieve: async (id) => { Q().retrieves++; return { id, livemode: Q().livemode, items: { data: Q().items.map((i) => ({ ...i })) } } },
    update: async (id, body) => { Q().updates.push({ id, body }); for (const it of body.items ?? []) { if (it.price) Q().items.push({ id: 'si_seat_' + Q().items.length, price: { id: it.price }, quantity: it.quantity }); else { const x = Q().items.find((y) => y.id === it.id); if (x && it.deleted) Q().items = Q().items.filter((y) => y !== x); else if (x) x.quantity = it.quantity } } return { id, items: { data: Q().items.map((i) => ({ ...i })) } } } } }; export async function getPlatformStripe(){ return stripe }`,
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/providers/dispatch": `export const dispatchEmail = async () => { ${S}.providers++; return { success: false, error: 'mail seam' } }`,
  "@/lib/ai/models": `const no = async () => { ${S}.providers++; throw new Error('model seam') }; export const generateTextRouted = no; export const generateObjectRouted = no; export function selectModelForTask(){ return { model: 'fixture' } }`,
}
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k]
G.fetch = async () => { G.__QC1.fetches++; throw new Error("no network in the QC1 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors; fatal to nothing */ })
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (a && a.endsWith(".tsx")) return next(pathToFileURL(a).href, ctx)
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} ABSENT AT BASE` }; try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }
const quiet = async (f: () => Promise<any>): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}
const fn = (mod: any, name: string): ((...a: any[]) => Promise<any>) | null => (mod && typeof mod[name] === "function" ? mod[name] : null)
const absent = (what: string) => ({ __absent: `${what} ABSENT AT BASE` })

// ── the world: tenant A (Harbor Realty, brokerage plan, TWO offices) and tenant B (Ridge Homes) ─────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const L1 = id("2", 1), L2 = id("2", 2), LX = id("2", 3)
const T1 = id("3", 1)
const U_OWN = id("4", 1), U_AG1 = id("4", 2), U_AG2 = id("4", 3), U_LEAD = id("4", 4), U_TC1 = id("4", 5), U_TC2 = id("4", 6)
const U_CO1 = id("4", 7), U_CO2 = id("4", 8), U_GONE = id("4", 9), U_INACT = id("4", 10), U_SUSP = id("4", 11), U_VEND = id("4", 12)
const U_INV = id("4", 13), U_OFF = id("4", 14), U_X = id("4", 20)
const SUB_A = id("5", 1), TIER_BRK = id("6", 1), INV_A = id("7", 1)
const DAY = 86_400_000
const NOW = Date.now()
const iso = (offsetDays: number) => new Date(NOW + offsetDays * DAY).toISOString()
const PERIOD_START = iso(-10), PERIOD_END = iso(20)
const SEAT_PRICE = "price_seat_brokerage_fixture"
const PKG_CENTS = 12_500, PLAN_CENTS = 49_900, INVOICE_FIGURE = "4,321.09"

function world(): MemClient {
  const u = (uid: string, b: string, t: string, first: string, last: string, extra: Row = {}) => ({ id: uid, brokerage_id: b, user_type: t, first_name: first, last_name: last, email: `${first.toLowerCase()}@${b === BA ? "harbor" : "ridge"}.test`, status: "active", deleted_at: null, platform_role: null, location_id: L1, team_id: null, ...extra })
  const m = memSupabase({
    brokerages: [
      { id: BA, name: "Harbor Realty", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U_OWN } } },
      { id: BB, name: "Ridge Homes", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U_X } } },
    ],
    locations: [
      { id: L1, brokerage_id: BA, name: "Harbor Office", status: "active", managing_broker_user_id: null, seat_cap: null },
      { id: L2, brokerage_id: BA, name: "Bayside Office", status: "active", managing_broker_user_id: null, seat_cap: null },
      { id: LX, brokerage_id: BB, name: "Ridge Office", status: "active", managing_broker_user_id: null, seat_cap: null },
    ],
    teams: [{ id: T1, brokerage_id: BA, name: "Harbor Team", location_id: L1, team_lead_id: U_LEAD, deleted_at: null }],
    users: [
      u(U_OWN, BA, "broker_owner", "Olivia", "Owner"),
      u(U_AG1, BA, "agent", "Ann", "Agent", { team_id: T1 }),
      u(U_AG2, BA, "agent", "Ben", "Seller", { location_id: L2 }),
      u(U_LEAD, BA, "team_lead", "Lena", "Lead", { team_id: T1, location_id: null }),
      u(U_TC1, BA, "tc", "Tara", "Coordinator"),
      u(U_TC2, BA, "tc", "Theo", "Closer"),
      u(U_CO1, BA, "compliance_officer", "Cora", "Compliance"),
      u(U_CO2, BA, "compliance_officer", "Cal", "Review"),
      u(U_GONE, BA, "agent", "Gail", "Gone", { deleted_at: iso(-30) }),
      u(U_INACT, BA, "agent", "Ivan", "Inactive", { status: "inactive" }),
      u(U_SUSP, BA, "agent", "Sam", "Suspended", { status: "suspended" }),
      u(U_VEND, BA, "vendor", "Vera", "Vendor"),
      u(U_INV, BA, "agent", "Iris", "Invited"),
      u(U_OFF, BA, "agent", "Otto", "Paused"),
      u(U_X, BB, "broker_owner", "Xena", "Ridge", { location_id: LX }),
    ],
    // Ann also holds a coordinator grant (an EXTRA assignment); Ben's grant repeats his type (a duplicate) — neither is a 2nd seat.
    user_role_assignments: [
      { id: id("8", 1), user_id: U_AG1, brokerage_id: BA, role: "tc" },
      { id: id("8", 2), user_id: U_AG2, brokerage_id: BA, role: "agent" },
    ],
    agents: [
      { id: id("9", 1), user_id: U_AG1, brokerage_id: BA, is_active: true, team_id: T1 },
      { id: id("9", 2), user_id: U_AG2, brokerage_id: BA, is_active: true },
      { id: id("9", 3), user_id: U_LEAD, brokerage_id: BA, is_active: true, team_id: T1 },
      { id: id("9", 4), user_id: U_OFF, brokerage_id: BA, is_active: false },
      { id: id("9", 5), user_id: U_GONE, brokerage_id: BA, is_active: true },
      { id: id("9", 6), user_id: U_INACT, brokerage_id: BA, is_active: true },
    ],
    user_invitations: [
      { id: id("a", 1), brokerage_id: BA, email: "iris@harbor.test", user_type: "agent", status: "pending", expires_at: iso(5), created_at: iso(-2) },
    ],
    organization_members: [],
    subscription_tiers: [
      { id: TIER_BRK, tier_name: "brokerage", is_active: true, max_agents: 7, seat_package_size: 5, seat_package_price_cents: PKG_CENTS, stripe_seat_price_id: SEAT_PRICE, monthly_price_cents: PLAN_CENTS },
    ],
    subscriptions: [
      { id: SUB_A, brokerage_id: BA, status: "active", tier_id: TIER_BRK, stripe_subscription_id: "sub_fixture_harbor", seat_packages: 0, extra_seats: 0, custom_seat_limit: null, current_period_start: PERIOD_START, current_period_end: PERIOD_END, cancel_at: null, updated_at: iso(-10) },
    ],
    billing_invoices: [{ id: INV_A, brokerage_id: BA, invoice_date: iso(-10).slice(0, 10), amount_cents: 432_109, status: "paid", pdf_url: null }],
    // World update (wave 159 round QZ, lane SD): the projection now decides "no plan limits on record" on plan_limits for the
    // tenant's tier (lib/kernel/billing.ts) — the reference rows live holds 17 of per tier. One brokerage-tier row (the video
    // allowance the projection already read) keeps this world's projection running; the seat assertions below are unchanged.
    plan_limits: [{ id: id("d", 1), plan_tier: "brokerage", metric: "video_minutes", limit_value: 300, soft_limit_threshold: 0.8 }],
    agent_action_ledger: [],
    superadmin_audit_log: [],
    activities: [],
  }, { stampCreatedAt: true, uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  // The identity provider: an invite creates the auth user FIRST and the on_auth_user_created trigger seeds public.users with the
  // auth id (lib/kernel/users.ts provisionTenantOwner's invariant) — modelled as the canary harness models it.
  const authUsers: Array<{ id: string; email: string; last_sign_in_at?: string | null }> = []
  let n = 0
  const admin = {
    // An address that already has an auth account is never a second account: one that has signed in is refused, one that never
    // has is invited again and the SAME user comes back (how the identity provider treats an unconfirmed invitee).
    inviteUserByEmail: async (email: string) => { const e = email.toLowerCase(); const had = authUsers.find((x) => x.email === e); if (had) return had.last_sign_in_at ? { data: { user: null }, error: { message: "A user with this email address has already been registered" } } : { data: { user: { id: had.id, email: e } }, error: null }; const uid = id("b", ++n); authUsers.push({ id: uid, email: e }); (m.tables.users ??= []).push({ id: uid, email: e, created_at: new Date().toISOString() }); return { data: { user: { id: uid, email: e } }, error: null } },
    createUser: async () => ({ data: { user: null }, error: { message: "createUser is not modelled in the QC1 guard" } }),
    listUsers: async () => ({ data: { users: authUsers }, error: null }),
    getUserById: async (uid: string) => ({ data: { user: authUsers.find((x) => x.id === uid) ?? null }, error: null }),
    updateUserById: async () => ({ data: { user: null }, error: null }),
    deleteUser: async () => ({ data: null, error: null }),
    generateLink: async () => ({ data: null, error: { message: "generateLink is not modelled" } }),
  }
  ;(m as any).auth = {
    admin,
    getUser: async () => (G.__QC1.user ? { data: { user: { ...G.__QC1.user, user_metadata: {}, app_metadata: {} } }, error: null } : { data: { user: null }, error: { message: "no session" } }),
  }
  ;(m as any).rpc = async (f: string) => ({ data: null, error: { message: `rpc ${f} is not modelled (refused, not faked)`, code: "42883" } })
  ;(m as any).__auth = authUsers
  return m
}
const T = (t: string): Row[] => (G.__QC1.db as MemClient).tables[t] ?? []
const as = (uid: string | null) => { const u = uid ? T("users").find((r) => r.id === uid) : null; G.__QC1.user = uid ? { id: uid, email: (u?.email as string) ?? null } : null }
const fresh = () => { G.__QC1.db = world(); G.__QC1.stripe = { retrieves: 0, updates: [], livemode: false, items: [] }; as(null) }
const writesTo = (table: string, since: number) => ((G.__QC1.db as MemClient).writes ?? []).slice(since).filter((w: any) => w.table === table)
const mark = () => ((G.__QC1.db as MemClient).writes ?? []).length
const SANDBOX_KEY = "sk_test_" + "fixture".padEnd(24, "0"), LIVE_KEY = "sk_live_" + "fixture".padEnd(24, "0")

async function main() {
  console.log(`wave159-qc1-guard — root ${ROOT}`)
  const SU = await load("lib/kernel/seat-usage.ts")
  const BL = await load("app/actions/billing.ts")
  const OF = await load("app/dashboard/settings/offices/actions.ts")
  const UU = await load("app/actions/admin/update-user.ts")
  const IU = await load("app/actions/admin/invite-user.ts")
  const SM = await load("lib/onboarding/state-machine.ts")
  const TC = await load("lib/kernel/tenant-creation.ts")
  // The holders reader moved out of tenant-creation (lane QA): lib/kernel/resolve-user-office.ts.
  const RESP = await load("lib/kernel/resolve-user-office.ts")
  const IV = await load("app/actions/admin/invitations.ts")
  const KB = await load("lib/kernel/billing.ts")
  const PD = await load("lib/usage/period.ts")
  for (const [n, mod] of [["seat-usage", SU], ["billing actions", BL], ["offices actions", OF], ["update-user", UU], ["invite-user", IU], ["state-machine", SM], ["tenant-creation", TC], ["invitation actions", IV], ["billing kernel", KB]] as const) {
    check(`the ${n} module loads`, !mod.__err, mod.__err)
  }

  // ════ §1 QZ35 — THE SEAT COUNT THE GATE AND THE BILL READ ═══════════════════════════════════════════════════════════════
  section("§1 QZ35 — each ACTIVE entitled revenue seat once; extra assignments never double-charge; staff and sponsored distinct")
  fresh()
  const usage = await quiet(() => SU.resolveSeatUsage(G.__QC1.db, BA))
  const PRODUCERS_WORKING = [U_OWN, U_AG1, U_AG2, U_LEAD, U_INV, U_OFF]
  check("QZ35 NEGATIVE (RED AT BASE) — a REMOVED member (users.deleted_at stamped) and an INACTIVE one hold no seat: resolveSeatUsage — the count the seat gate and the bill read — counts the 6 working producers, not 8",
    usage?.ok === true && usage.seatCount === 6 && !usage.seatHolderIds.includes(U_GONE) && !usage.seatHolderIds.includes(U_INACT) && PRODUCERS_WORKING.every((x) => usage.seatHolderIds.includes(x)),
    { seatCount: usage?.seatCount, holders: usage?.seatHolderIds })
  check("QZ35 POSITIVE CONTROL — a SUSPENDED member was already out (the rule the fix extends), and a duplicate or extra role grant is not a second seat (Ann: agent + coordinator grant; Ben: agent + agent grant)",
    usage?.ok === true && !usage.seatHolderIds.includes(U_SUSP) && usage.seatHolderIds.filter((x: string) => x === U_AG1).length === 1 && usage.seatHolderIds.filter((x: string) => x === U_AG2).length === 1)
  check("QZ35 POSITIVE — the removed member is not a person either (peopleCount excludes deleted rows: 13 of the 14 tenant-A rows)", usage?.peopleCount === 13, usage?.peopleCount)

  const ledgerFn = fn(SU, "resolveSeatLedger")
  const L = ledgerFn ? await quiet(() => ledgerFn(G.__QC1.db, BA, { now: new Date(NOW) })) : absent("resolveSeatLedger")
  const row = (uid: string) => (L?.rows ?? []).find((r: any) => r.userId === uid)
  check("QZ35 POSITIVE — the seat ledger counts each revenue seat ONCE and agrees with the gate's count (6 = resolveSeatUsage.seatCount, usageAgrees): 5 active + 1 invited-and-holding",
    L?.ok === true && L.revenueSeats === 6 && L.usageAgrees === true && L.revenueActive === 5 && L.revenueInvited === 1, L?.__absent ?? { revenueSeats: L?.revenueSeats, agrees: L?.usageAgrees, active: L?.revenueActive, invited: L?.revenueInvited })
  check("QZ35 POSITIVE — extra assignments never double-charge: Ann holds two roles and is ONE revenue seat (extraAssignmentsAbsorbed 1; Ben's duplicate grant adds nothing)",
    L?.ok === true && L.extraAssignmentsAbsorbed === 1 && row(U_AG1)?.roles?.length === 2 && row(U_AG1)?.seatClass === "revenue" && row(U_AG2)?.roles?.length === 1, L?.__absent ?? { extra: L?.extraAssignmentsAbsorbed, ann: row(U_AG1), ben: row(U_AG2) })
  check("QZ35 POSITIVE — staff and sponsored seats stay distinct: 4 staff never billed (2 coordinators, 2 compliance officers), 5 producer seats sponsored by the brokerage, 1 account-holder seat (the owner), 1 partner (the vendor), 3 not counted",
    L?.ok === true && L.staffSeats === 4 && L.sponsoredSeats === 5 && L.accountHolderSeats === 1 && L.partners === 1 && L.notCounted === 3
      && [U_TC1, U_TC2, U_CO1, U_CO2].every((x) => row(x)?.seatClass === "staff" && row(x)?.payer === null) && row(U_OWN)?.payer === "account_holder" && row(U_VEND)?.seatClass === "partner",
    L?.__absent ?? { staff: L?.staffSeats, sponsored: L?.sponsoredSeats, holder: L?.accountHolderSeats, partners: L?.partners, notCounted: L?.notCounted })
  check("QZ35 POSITIVE — every member carries a state: invited (with the invitation's expiry), removed, inactive, access removed; a switched-off agent record still seated is FLAGGED, never hidden",
    L?.ok === true && row(U_INV)?.state === "invited" && row(U_INV)?.invite?.expiresAt === iso(5) && row(U_GONE)?.state === "removed" && row(U_GONE)?.countsTowardLimit === false
      && row(U_INACT)?.state === "inactive" && row(U_SUSP)?.state === "suspended" && row(U_OFF)?.deactivatedProducerStillSeated === true && row(U_AG2)?.deactivatedProducerStillSeated === false,
    L?.__absent ?? { inv: row(U_INV), off: row(U_OFF)?.deactivatedProducerStillSeated })
  {
    const refused = ledgerFn ? await quiet(() => ledgerFn(memSupabase({ users: [] }, { refuse: { user_invitations: "permission denied" } }) as any, BA)) : absent("resolveSeatLedger")
    check("QZ35 FAIL CLOSED — a refused read refuses the ledger in words; no count is shown", refused?.ok === false && refused.rows?.length === 0 && /could not be read/.test(String(refused.error)), refused?.__absent ?? refused?.error)
  }
  // The hub's door: tenant from the SESSION, the admin roster, the viewer's hierarchy.
  const seatDoor = fn(BL, "getSeatLedgerAction")
  as(U_OWN)
  const ownView = seatDoor ? await quiet(() => seatDoor()) : absent("getSeatLedgerAction")
  check("QZ35 POSITIVE — the hub's door (getSeatLedgerAction) gives the owner of record the whole tenant's ledger and names offices and teams by NAME (no id on the screen)",
    ownView?.ok === true && ownView.scope === "tenant" && ownView.ledger?.revenueSeats === 6 && ownView.officeNames?.[L1] === "Harbor Office" && ownView.teamNames?.[T1] === "Harbor Team", ownView?.__absent ?? ownView?.error)
  as(U_AG2)
  const agentView = seatDoor ? await quiet(() => seatDoor()) : absent("getSeatLedgerAction")
  check("QZ35 NEGATIVE — an agent asking the seat ledger door is refused in words and sees no person", agentView?.ok === false && agentView.ledger === null && /managed by/.test(String(agentView.error)), agentView?.__absent ?? agentView)
  as(U_X)
  const otherView = seatDoor ? await quiet(() => seatDoor()) : absent("getSeatLedgerAction")
  check("QZ35 NEGATIVE — another tenant's owner reads THEIR ledger only: none of Harbor Realty's people or offices appear",
    otherView?.ok === true && otherView.ledger?.rows?.length === 1 && !/Harbor|harbor\.test|Olivia|Iris/.test(JSON.stringify(otherView)), otherView?.__absent ?? otherView?.ledger?.rows?.map((r: any) => r.name))
  as(U_LEAD)
  const leadView = seatDoor ? await quiet(() => seatDoor()) : absent("getSeatLedgerAction")
  check("QZ35 POSITIVE — a team lead of a two-office tenant sees their team's people (and themself) with counts recomputed over what they may see",
    leadView?.ok === true && leadView.scope === "scoped" && (leadView.ledger?.rows ?? []).every((r: any) => r.teamId === T1 || r.userId === U_LEAD) && leadView.ledger?.revenueSeats === (leadView.ledger?.rows ?? []).filter((r: any) => r.seatClass === "revenue").length && leadView.ledger?.rows?.length === 2,
    leadView?.__absent ?? leadView?.ledger?.rows?.map((r: any) => r.name))

  // ── §1b the other tenant SHAPES (QZ07: "all tenant shapes") — a TEAM tenant and a SOLO agent tenant, through the same count and
  // the same door. The account holder of a team or solo plan IS the payer (sponsorSeatExclusion), never "sponsored by" itself.
  {
    const BT = id("1", 7), BS = id("1", 8), T2 = id("3", 2)
    const U_TL = id("4", 30), U_TA1 = id("4", 31), U_TA2 = id("4", 32), U_TTC = id("4", 33), U_SOLO = id("4", 40)
    const p = (uid: string, b: string, t: string, first: string, extra: Row = {}) => ({ id: uid, brokerage_id: b, user_type: t, first_name: first, last_name: "Shape", email: `${first.toLowerCase()}@shape.test`, status: "active", deleted_at: null, location_id: null, team_id: null, ...extra })
    const shapes = memSupabase({
      brokerages: [
        { id: BT, name: "Cove Team", plan_tier: "team", billing_metadata: { provisioning: { owner_user_id: U_TL } } },
        { id: BS, name: "Solo Desk", plan_tier: "solo_agent", billing_metadata: { provisioning: { owner_user_id: U_SOLO } } },
      ],
      locations: [], teams: [{ id: T2, brokerage_id: BT, name: "Cove Team", location_id: null, team_lead_id: U_TL, deleted_at: null }],
      users: [
        p(U_TL, BT, "team_lead", "Tom", { team_id: T2 }), p(U_TA1, BT, "agent", "Tia", { team_id: T2 }), p(U_TA2, BT, "agent", "Ted", { team_id: T2 }),
        p(U_TTC, BT, "tc", "Tess", { team_id: T2 }), p(U_SOLO, BS, "admin", "Sol"),
      ],
      // Tia also holds a coordinator grant — on a team plan too, an extra assignment is not a second seat.
      user_role_assignments: [{ id: id("8", 9), user_id: U_TA1, brokerage_id: BT, role: "tc" }],
      agents: [], user_invitations: [], organization_members: [], subscription_tiers: [], subscriptions: [], billing_invoices: [],
      agent_action_ledger: [], superadmin_audit_log: [], activities: [],
    }, { stampCreatedAt: true, uuidIds: true }) as MemClient
    ;(shapes as any).auth = { getUser: async () => (G.__QC1.user ? { data: { user: { ...G.__QC1.user, user_metadata: {}, app_metadata: {} } }, error: null } : { data: { user: null }, error: { message: "no session" } }) }
    const teamL = ledgerFn ? await quiet(() => ledgerFn(shapes, BT, { now: new Date(NOW) })) : absent("resolveSeatLedger")
    const soloL = ledgerFn ? await quiet(() => ledgerFn(shapes, BS, { now: new Date(NOW) })) : absent("resolveSeatLedger")
    const tRow = (uid: string) => (teamL?.rows ?? []).find((r: any) => r.userId === uid)
    const sRow = (uid: string) => (soloL?.rows ?? []).find((r: any) => r.userId === uid)
    const revenueOnce = (l: any) => l?.ok === true && l.usageAgrees === true && l.revenueSeats === new Set((l.rows ?? []).filter((r: any) => r.seatClass === "revenue").map((r: any) => r.userId)).size
    check("QZ07 POSITIVE (tenant shape: TEAM) — the team lead who holds the account is an ACCOUNT-HOLDER seat (the payer), its agents are sponsored, its coordinator is staff, and an extra coordinator grant is not a second seat; the ledger agrees with the gate's count",
      revenueOnce(teamL) && tRow(U_TL)?.seatClass === "revenue" && tRow(U_TL)?.payer === "account_holder" && [U_TA1, U_TA2].every((x) => tRow(x)?.payer === "sponsored")
        && tRow(U_TTC)?.seatClass === "staff" && tRow(U_TA1)?.roles?.length === 2 && teamL.extraAssignmentsAbsorbed === 1 && teamL.revenueSeats === teamL.usage?.seatCount,
      teamL?.__absent ?? teamL?.rows?.map((r: any) => `${r.name}:${r.seatClass}/${r.payer}`))
    check("QZ07 POSITIVE (tenant shape: SOLO) — the solo plan's own account holder is shown as the ACCOUNT (covered by the plan, the payer), never as unbilled staff and never \"sponsored by\" itself; the ledger still agrees with the gate's count",
      revenueOnce(soloL) && soloL.rows?.length === 1 && sRow(U_SOLO)?.seatClass === "account" && sRow(U_SOLO)?.payer === "account_holder" && soloL.sponsoredSeats === 0 && soloL.staffSeats === 0
        && soloL.revenueSeats === soloL.usage?.seatCount,
      soloL?.__absent ?? soloL?.rows?.map((r: any) => `${r.name}:${r.seatClass}/${r.payer}`))
    const keep = G.__QC1.db
    G.__QC1.db = shapes
    as(U_TL)
    const teamDoor = seatDoor ? await quiet(() => seatDoor()) : absent("getSeatLedgerAction")
    as(U_TA2)
    const teamAgentDoor = seatDoor ? await quiet(() => seatDoor()) : absent("getSeatLedgerAction")
    as(U_SOLO)
    const soloDoor = seatDoor ? await quiet(() => seatDoor()) : absent("getSeatLedgerAction")
    G.__QC1.db = keep; as(null)
    check("QZ07 POSITIVE (tenant shapes) — the hub's door serves the team lead their team's ledger and the solo agent their own, each from the SESSION's tenant",
      teamDoor?.ok === true && (teamDoor.ledger?.rows ?? []).length === 4 && (teamDoor.ledger?.rows ?? []).every((r: any) => [U_TL, U_TA1, U_TA2, U_TTC].includes(r.userId))
        && soloDoor?.ok === true && (soloDoor.ledger?.rows ?? []).length === 1 && soloDoor.ledger.rows[0].userId === U_SOLO,
      { team: teamDoor?.__absent ?? teamDoor?.error ?? teamDoor?.ledger?.rows?.length, solo: soloDoor?.__absent ?? soloDoor?.error ?? soloDoor?.ledger?.rows?.length })
    check("QZ07 NEGATIVE (tenant shape: TEAM) — an agent on the team plan is refused the seat ledger in words and sees no person",
      teamAgentDoor?.ok === false && teamAgentDoor.ledger === null, teamAgentDoor?.__absent ?? teamAgentDoor)
  }

  // ════ §2 QZ07 — BUY SEATS: PREVIEW FIRST, SANDBOX OR CAPPED, WITH A RECEIPT ══════════════════════════════════════════════
  section("§2 QZ07 — seat availability, purchase, proration, renewal and payer shown before any charge; sandbox or capped; a receipt")
  fresh(); process.env.STRIPE_SECRET_KEY = SANDBOX_KEY
  const buy = fn(BL, "buySeatPackagesAction"), preview = fn(BL, "previewSeatPurchaseAction"), setCap = fn(BL, "setSeatSpendCapAction"), billingView = fn(BL, "getBillingAdminAction")
  as(U_OWN)
  {
    const m0 = mark()
    const blind = buy ? await quiet(() => buy(1)) : absent("buySeatPackagesAction")
    check("QZ07 NEGATIVE (RED AT BASE) — buying seats WITHOUT a preview is refused in words: Stripe is never reached (0 retrievals, 0 updates) and no subscription row is written",
      blind?.ok === false && /Preview the change first/.test(String(blind.error)) && G.__QC1.stripe.retrieves === 0 && G.__QC1.stripe.updates.length === 0 && writesTo("subscriptions", m0).length === 0,
      { blind, stripeUpdates: G.__QC1.stripe.updates.length })
  }
  const pv = preview ? await quiet(() => preview(1)) : absent("previewSeatPurchaseAction")
  const fr = pv?.preview?.fractionRemaining
  const expectCharge = typeof fr === "number" ? Math.round(1 * PKG_CENTS * fr) : NaN
  check("QZ07 POSITIVE — the preview shows availability, price, proration, renewal and payer before any charge: 6 seats in use, limit 7 → 12, $125.00 × the period left charged now, renewal $499.00 + $125.00, paid by Harbor Realty, mode Test (sandbox), no blocker; Stripe untouched",
    pv?.ok === true && pv.mode === "sandbox" && pv.payerName === "Harbor Realty" && pv.seatsInUse === 6 && pv.limitBefore === 7 && pv.limitAfter === 12
      && pv.preview?.seatDelta === 5 && pv.preview?.creditCents === 0 && pv.preview?.chargeCents === expectCharge && pv.preview?.proratedNetCents === expectCharge
      && pv.preview?.renewalTotalCents === PLAN_CENTS + PKG_CENTS && fr > 0.6 && fr < 0.7 && pv.blockers?.length === 0 && typeof pv.digest === "string" && G.__QC1.stripe.retrieves === 0,
    pv?.__absent ?? pv)
  {
    const m0 = mark()
    const forged = buy && pv?.digest ? await quiet(() => buy(1, { digest: pv.digest.replace(/^./, (c: string) => (c === "a" ? "b" : "a")), prorationAt: pv.prorationAt })) : absent("the preview digest")
    check("QZ07 NEGATIVE — a forged or stale digest is refused (something changed since the preview); Stripe never reached", forged?.ok === false && /changed since the preview/.test(String(forged.error)) && G.__QC1.stripe.updates.length === 0 && writesTo("subscriptions", m0).length === 0, forged)
    const otherQty = buy && pv?.digest ? await quiet(() => buy(3, { digest: pv.digest, prorationAt: pv.prorationAt })) : absent("the preview digest")
    check("QZ07 NEGATIVE — the preview's digest cannot buy a DIFFERENT quantity (3 packages on a 1-package preview)", otherQty?.ok === false && G.__QC1.stripe.updates.length === 0, otherQty)
  }
  // The purchase, on the preview.
  const m1 = mark()
  const bought = buy && pv?.digest ? await quiet(() => buy(1, { digest: pv.digest, prorationAt: pv.prorationAt })) : absent("buySeatPackagesAction with a preview")
  const upd = G.__QC1.stripe.updates[0]
  const subRow = T("subscriptions").find((r) => r.id === SUB_A)
  const receiptRow = T("agent_action_ledger").find((r) => r.action === "billing.subscription.seat_packages_set")
  check("QZ07 POSITIVE — the confirmed SANDBOX purchase reaches Stripe ONCE with quantity 1, create_prorations and proration_date = the previewed instant; the subscription row is written (1 package, 5 extra seats)",
    bought?.ok === true && G.__QC1.stripe.updates.length === 1 && upd?.body?.items?.[0]?.quantity === 1 && upd?.body?.items?.[0]?.price === SEAT_PRICE
      && upd?.body?.proration_behavior === "create_prorations" && upd?.body?.proration_date === pv?.prorationAt && subRow?.seat_packages === 1 && subRow?.extra_seats === 5 && writesTo("subscriptions", m1).length === 1,
    bought?.__absent ?? { bought, upd })
  check("QZ07 POSITIVE — THE RECEIPT is the action-ledger row, read back: FINANCIAL, executed, sandbox, 0 → 1 packages, the previewed proration, the digest — and the result carries its reference",
    bought?.ok === true && !!receiptRow && receiptRow.risk_class === "FINANCIAL" && receiptRow.status === "executed" && (receiptRow.detail as any)?.mode === "sandbox"
      && (receiptRow.detail as any)?.to_packages === 1 && (receiptRow.detail as any)?.prorated_net_cents === expectCharge && (receiptRow.detail as any)?.preview_digest === pv?.digest
      && bought.receipt?.reference === receiptRow.id && bought.receipt?.mode === "sandbox" && bought.receipt?.stripeLivemode === false && bought.receipt?.proratedNetCents === expectCharge,
    { receipt: bought?.receipt, row: receiptRow && { status: receiptRow.status, risk: receiptRow.risk_class, detail: receiptRow.detail } })
  {
    const again = buy && pv?.digest ? await quiet(() => buy(1, { digest: pv.digest, prorationAt: pv.prorationAt })) : absent("replay")
    check("QZ07 NEGATIVE — replaying the same confirmation buys nothing twice (the facts moved: refused, still ONE Stripe update, ONE receipt)",
      again?.ok === false && G.__QC1.stripe.updates.length === 1 && T("agent_action_ledger").filter((r) => r.action === "billing.subscription.seat_packages_set").length === 1, again)
  }
  const bv = billingView ? await quiet(() => billingView()) : absent("getBillingAdminAction")
  check("QZ07 POSITIVE — the hub's billing door shows the plan, 1 package × 5 seats at $125.00, the limit 12, 6 in use, sandbox mode, the receipt and the invoice",
    bv?.ok === true && bv.tierLabel === "Brokerage" && bv.seatPackages === 1 && bv.packageSize === 5 && bv.packagePriceCents === PKG_CENTS && bv.seatLimit === 12 && bv.seatsInUse === 6
      && bv.mode === "sandbox" && bv.receipts?.length === 1 && bv.receipts[0].mode === "sandbox" && bv.invoices?.length === 1 && bv.canSetCap === true && bv.payerName === "Harbor Realty",
    bv?.__absent ?? bv)
  // LIVE: no paid activation without a cap.
  process.env.STRIPE_SECRET_KEY = LIVE_KEY
  {
    const s0 = G.__QC1.stripe.updates.length, r0 = G.__QC1.stripe.retrieves
    const lp = preview ? await quiet(() => preview(2)) : absent("previewSeatPurchaseAction")
    const lb = buy && lp?.digest ? await quiet(() => buy(2, { digest: lp.digest, prorationAt: lp.prorationAt })) : lp
    check("QZ07 NEGATIVE — a LIVE key with NO recorded seat-spend cap: the preview names the missing cap and the purchase is refused before Stripe (0 retrievals, 0 updates)",
      lp?.ok === true && lp.mode === "live" && lp.capRequired === true && lp.blockers?.some((b: string) => /no monthly seat-spend cap/.test(b)) && lb?.ok === false && /cap/.test(String(lb.error))
        && G.__QC1.stripe.updates.length === s0 && G.__QC1.stripe.retrieves === r0, { lp: lp?.blockers ?? lp, lb })
    as(U_LEAD)
    const leadCap = setCap ? await quiet(() => setCap(1_000_000)) : absent("setSeatSpendCapAction")
    check("QZ07 NEGATIVE — a team lead (commerce roster, not the books) cannot record the cap; the brokerage row is unchanged", leadCap?.ok === false && /finance admin/.test(String(leadCap.error)) && !("seat_spend_cap_cents" in ((T("brokerages").find((b) => b.id === BA)?.billing_metadata as any) ?? {})), leadCap)
    as(U_CO1)
    const coPrev = preview ? await quiet(() => preview(2)) : absent("previewSeatPurchaseAction")
    check("QZ07 NEGATIVE — a compliance officer can neither preview nor buy seats (they never obligate the brokerage to pay)", coPrev?.ok === false && /Only a broker, owner, admin or team lead/.test(String(coPrev.error)), coPrev)
    as(U_OWN)
    const capped = setCap ? await quiet(() => setCap(20_000)) : absent("setSeatSpendCapAction")
    check("QZ07 POSITIVE — the owner records a $200.00 monthly seat-spend cap (counted write on billing_metadata, audited)", capped?.ok === true && (T("brokerages").find((b) => b.id === BA)?.billing_metadata as any)?.seat_spend_cap_cents === 20_000 && (T("brokerages").find((b) => b.id === BA)?.billing_metadata as any)?.provisioning?.owner_user_id === U_OWN, capped)
    const over = preview ? await quiet(() => preview(2)) : absent("previewSeatPurchaseAction")
    check("QZ07 NEGATIVE — 2 packages ($250.00 a month) over the $200.00 cap: the preview says so and nothing can be bought", over?.ok === true && over.withinCap === false && over.blockers?.some((b: string) => /over your monthly seat-spend cap/.test(b)), over?.blockers ?? over)
    await quiet(() => setCap!(50_000))
    const within = preview ? await quiet(() => preview(2)) : absent("previewSeatPurchaseAction")
    const mismatch = buy && within?.digest ? await quiet(() => buy(2, { digest: within.digest, prorationAt: within.prorationAt })) : within
    check("QZ07 NEGATIVE — inside the cap on a LIVE key, a subscription Stripe reports in TEST mode is refused before any write (a sandbox purchase never lands on a live bill, nor the reverse): one retrieval, 0 updates",
      within?.ok === true && within.blockers?.length === 0 && mismatch?.ok === false && /test mode/.test(String(mismatch.error)) && G.__QC1.stripe.updates.length === s0 && T("subscriptions").find((r) => r.id === SUB_A)?.seat_packages === 1,
      { within: within?.blockers, mismatch })
  }
  process.env.STRIPE_SECRET_KEY = "not-a-stripe-key"
  {
    const up = preview ? await quiet(() => preview(2)) : absent("previewSeatPurchaseAction")
    check("QZ07 NEGATIVE — a key whose mode cannot be told refuses (no seats sold from an unknown environment)", up?.mode === "unknown" && up.blockers?.some((b: string) => /\btest\b[\s\S]*\blive\b/i.test(b)), up?.blockers ?? up)
  }
  process.env.STRIPE_SECRET_KEY = SANDBOX_KEY
  as(U_X)
  {
    const xb = billingView ? await quiet(() => billingView()) : absent("getBillingAdminAction")
    check("QZ07 NEGATIVE — another tenant's owner reads none of Harbor Realty's money (no invoice figure, no receipt, their own empty package count)",
      xb?.ok === true && !mentionsFigure(JSON.stringify(xb), INVOICE_FIGURE) && !mentionsFigure(JSON.stringify(xb), "432109") && xb.receipts?.length === 0 && xb.invoices?.length === 0 && xb.payerName === "Ridge Homes", xb?.__absent ?? xb)
    check("QZ07 POSITIVE CONTROL — the figure finder sees the invoice figure where it IS (tenant A's own view) and passes its self-test", figureFinderControl() && mentionsFigure(JSON.stringify(bv ?? {}), "432109"))
  }
  as(null)

  // ════ §3 QZ31 — SEVERAL PEOPLE PER ROLE; THE ASSIGNMENT EDITOR WRITES ON THE SERVER ═══════════════════════════════════
  section("§3 QZ31 (users / seat half) — two holders of one role at once, primary and backup, scoped and dated; server writes")
  fresh(); process.env.STRIPE_SECRET_KEY = SANDBOX_KEY
  const assign = fn(OF, "assignResponsibilityAction"), endR = fn(OF, "endResponsibilityAction"), boardFn = fn(OF, "getResponsibilityBoardAction"), holdersFn = fn(RESP, "listResponsibilityHolders")
  as(U_OWN)
  const a1 = assign ? await quiet(() => assign({ userId: U_TC1, role: "tc", standing: "primary", scope: "location", locationId: L1 })) : absent("assignResponsibilityAction")
  const a2 = assign ? await quiet(() => assign({ userId: U_TC2, role: "tc", standing: "backup", scope: "location", locationId: L1 })) : absent("assignResponsibilityAction")
  const a3 = assign ? await quiet(() => assign({ userId: U_CO1, role: "compliance_officer", standing: "primary", scope: "location", locationId: L1 })) : absent("assignResponsibilityAction")
  const a4 = assign ? await quiet(() => assign({ userId: U_CO2, role: "compliance_officer", standing: "primary", scope: "location", locationId: L1 })) : absent("assignResponsibilityAction")
  const a5 = assign ? await quiet(() => assign({ userId: U_AG1, role: "tc", standing: "backup", scope: "team", teamId: T1 })) : absent("assignResponsibilityAction")
  const tcs = holdersFn ? await quiet(() => holdersFn(G.__QC1.db, BA, { role: "tc", locationId: L1 })) : absent("listResponsibilityHolders")
  const cos = holdersFn ? await quiet(() => holdersFn(G.__QC1.db, BA, { role: "compliance_officer", locationId: L1 })) : absent("listResponsibilityHolders")
  check("QZ31 POSITIVE — two coordinators (primary + backup) and two compliance officers hold their role at Harbor Office AT ONCE, read back from organization_members: every holder is returned, primary first — none is picked as \"the\" holder",
    [a1, a2, a3, a4].every((r) => r?.ok === true) && tcs?.ok === true && tcs.holders.length === 2 && tcs.holders[0].userId === U_TC1 && tcs.holders[0].standing === "primary" && tcs.holders[1].userId === U_TC2
      && cos?.ok === true && cos.holders.length === 2 && new Set(cos.holders.map((h: any) => h.userId)).size === 2,
    a1?.__absent ?? { a1, a2, a3, a4, tcs: tcs?.holders?.map((h: any) => [h.userId, h.standing]), cos: cos?.holders?.length })
  check("QZ31 POSITIVE — an agent holding a coordinator GRANT (user_role_assignments) is assignable as a team's backup coordinator; the role is held, never conferred by the assignment",
    a5?.ok === true && (T("organization_members").find((m) => m.user_id === U_AG1 && m.team_id === T1)?.permissions as any)?.responsibilities?.[0]?.role === "tc", a5)
  check("QZ31 POSITIVE — every assignment is a ledgered server write (tenant.responsibility.assign, OPERATIONAL, the human who asked)",
    T("agent_action_ledger").filter((r) => r.action === "tenant.responsibility.assign" && r.status === "executed" && r.risk_class === "OPERATIONAL").length === 5, T("agent_action_ledger").map((r) => `${r.action}:${r.status}`))
  const board = boardFn ? await quiet(() => boardFn()) : absent("getResponsibilityBoardAction")
  const tcRole = (board?.roles ?? []).find((r: any) => r.role === "tc")
  check("QZ31 POSITIVE — the editor's board lists each role's eligible people and every holder by NAME with a scope label (Harbor Office / Harbor Team), primary and backup",
    board?.ok === true && board.aggregate === true && tcRole?.holders?.length === 3 && tcRole.holders.some((h: any) => h.name === "Tara Coordinator" && h.scopeLabel === "Harbor Office" && h.standing === "primary")
      && tcRole.holders.some((h: any) => h.name === "Ann Agent" && h.scopeLabel === "Harbor Team") && tcRole.eligible.map((p: any) => p.name).sort().join("|") === "Ann Agent|Tara Coordinator|Theo Closer",
    board?.__absent ?? tcRole)
  {
    const L2x = ledgerFn ? await quiet(() => ledgerFn(G.__QC1.db, BA, { now: new Date(NOW) })) : absent("resolveSeatLedger")
    check("QZ35 POSITIVE — assignments are not seats: after five assignments the revenue seats, staff seats and the gate's count are unchanged (6 / 4 / 6)",
      L2x?.ok === true && L2x.revenueSeats === 6 && L2x.staffSeats === 4 && L2x.usage?.seatCount === 6, L2x?.__absent ?? { r: L2x?.revenueSeats, s: L2x?.staffSeats })
  }
  {
    const m0 = mark()
    const notHeld = assign ? await quiet(() => assign({ userId: U_AG2, role: "tc", standing: "primary", scope: "location", locationId: L1 })) : absent("assignResponsibilityAction")
    check("QZ31 NEGATIVE — a person who does not HOLD the role (Ben, an agent with no coordinator grant) cannot be assigned it; no membership is written",
      notHeld?.ok === false && /does not hold this role/.test(String(notHeld.error)) && writesTo("organization_members", m0).length === 0, notHeld)
    const foreign = assign ? await quiet(() => assign({ userId: U_TC1, role: "tc", standing: "backup", scope: "location", locationId: LX })) : absent("assignResponsibilityAction")
    check("QZ31 NEGATIVE — another tenant's office cannot be named (Ridge Office): refused, nothing written", foreign?.ok === false && /not one of this workspace's offices/.test(String(foreign.error)) && writesTo("organization_members", m0).length === 0, foreign)
    const gone = assign ? await quiet(() => assign({ userId: U_SUSP, role: "tc", standing: "backup", scope: "location", locationId: L1 })) : absent("assignResponsibilityAction")
    check("QZ31 NEGATIVE — a person whose access is removed cannot be assigned work", gone?.ok === false, gone)
    as(U_LEAD)
    const outside = assign ? await quiet(() => assign({ userId: U_TC1, role: "tc", standing: "backup", scope: "location", locationId: L2 })) : absent("assignResponsibilityAction")
    check("QZ31 NEGATIVE — a team lead of a two-office tenant cannot assign in an office they do not lead (Bayside Office)", outside?.ok === false && /office you lead/.test(String(outside.error)) && writesTo("organization_members", m0).length === 0, outside)
    as(U_AG2)
    const agentTry = assign ? await quiet(() => assign({ userId: U_TC1, role: "tc", standing: "backup", scope: "location", locationId: L1 })) : absent("assignResponsibilityAction")
    const agentBoard = boardFn ? await quiet(() => boardFn()) : absent("getResponsibilityBoardAction")
    check("QZ31 NEGATIVE — an agent can neither assign nor read the board", agentTry?.ok === false && agentBoard?.ok === false && (agentBoard.roles ?? []).length === 0 && writesTo("organization_members", m0).length === 0, { agentTry, agentBoard: agentBoard?.error })
  }
  as(U_OWN)
  {
    const theo = tcs?.holders?.find((h: any) => h.userId === U_TC2)
    const ended = endR && theo ? await quiet(() => endR({ membershipId: theo.membershipId, role: "tc", reason: "covering another office" })) : absent("endResponsibilityAction")
    const after = holdersFn ? await quiet(() => holdersFn(G.__QC1.db, BA, { role: "tc", locationId: L1 })) : absent("listResponsibilityHolders")
    const entry = ((T("organization_members").find((m) => m.id === theo?.membershipId)?.permissions as any)?.responsibilities ?? [])[0]
    check("QZ31 POSITIVE — ending the backup coordinator's assignment leaves the primary in force; the entry is ENDED (ended_at, ended_by, reason), never deleted, and the end is ledgered",
      ended?.ok === true && after?.ok === true && after.holders.length === 1 && after.holders[0].userId === U_TC1 && !!entry?.ended_at && entry?.ended_by === U_OWN && entry?.end_reason === "covering another office"
        && T("agent_action_ledger").some((r) => r.action === "tenant.responsibility.end" && r.status === "executed"),
      ended?.__absent ?? { ended, after: after?.holders?.length, entry })
  }
  if (process.env.W159QC1_DUMP) {
    const out = resolve(process.env.W159QC1_DUMP)
    if (out.startsWith(resolve(ROOT) + "/")) throw new Error("W159QC1_DUMP must point outside the repository")
    as(U_OWN)
    const views = { ledger: await quiet(() => seatDoor!()), billing: null as any, board: await quiet(() => boardFn!()), viewerId: U_OWN }
    // the billing view after a sandbox purchase, for the render
    const p = await quiet(() => preview!(1)); await quiet(() => buy!(1, { digest: p.digest, prorationAt: p.prorationAt }))
    // …and one invitation sent and then revoked, so the render shows a released seat beside the held ones.
    const inv0 = fn(IU, "inviteUser"), rev0 = fn(IV, "revokeInvitationAction")
    if (inv0 && rev0) { await quiet(() => inv0({ email: "rae@harbor.test", firstName: "Rae", lastName: "Recalled", userType: "agent" })); const ri = T("user_invitations").find((r) => r.email === "rae@harbor.test"); if (ri) await quiet(() => rev0(String(ri.id))) }
    views.billing = await quiet(() => billingView!())
    views.ledger = await quiet(() => seatDoor!())
    writeFileSync(out, JSON.stringify(views, null, 2))
    console.log(`  (hub views written to ${out} for the renderer)`)
    fresh(); as(U_OWN)
  }
  as(null)

  // ════ §4 THE JOURNEY — add user → invite → accept → assign → buy a seat (sandbox) → revoke ════════════════════════════════
  section("§4 the journey — add user → invite → accept → assign → buy a seat (sandbox) → revoke, every state read back")
  fresh(); process.env.STRIPE_SECRET_KEY = SANDBOX_KEY
  const invite = fn(IU, "inviteUser"), accept = fn(SM, "acceptUserInvitationOnFirstLogin"), revoke = fn(UU, "revokeMemberAccess")
  as(U_OWN)
  const nora = invite ? await quiet(() => invite({ email: "nora@harbor.test", firstName: "Nora", lastName: "New", userType: "agent" })) : absent("inviteUser")
  const noraRow = T("users").find((r) => r.email === "nora@harbor.test")
  const noraInv = T("user_invitations").find((r) => r.email === "nora@harbor.test")
  check("QZ35 NEGATIVE (RED AT BASE) — the 7th producer on a 7-seat plan is ADMITTED once removed and inactive members hold no seat (at base the two phantom seats made it the 9th and the invite was refused)",
    nora?.success === true && !!noraRow && noraRow.brokerage_id === BA && noraRow.user_type === "agent" && noraInv?.status === "pending", nora)
  const L3 = ledgerFn ? await quiet(() => ledgerFn(G.__QC1.db, BA, { now: new Date(NOW) })) : absent("resolveSeatLedger")
  const noraL = (L3?.rows ?? []).find((r: any) => r.email === "nora@harbor.test")
  check("JOURNEY invite — the invited member shows as Invited, holding a revenue seat sponsored by the brokerage (7 of 7)", L3?.ok === true && noraL?.state === "invited" && noraL?.seatClass === "revenue" && noraL?.payer === "sponsored" && L3.revenueSeats === 7, L3?.__absent ?? noraL)
  const theo = invite ? await quiet(() => invite({ email: "tess@harbor.test", firstName: "Tess", lastName: "Desk", userType: "tc" })) : absent("inviteUser")
  check("JOURNEY invite — a coordinator joins at 7 of 7 (staff take no seat): admitted, and the revenue count stays 7", theo?.success === true && (await quiet(() => SU.resolveSeatUsage(G.__QC1.db, BA)))?.seatCount === 7, theo)
  const pia0 = invite ? await quiet(() => invite({ email: "pia@harbor.test", firstName: "Pia", lastName: "Next", userType: "agent" })) : absent("inviteUser")
  check("JOURNEY seat door — the 8th producer is refused at the limit and the refusal carries the way through (buy seats among the paths); nobody is created",
    pia0?.success === false && (pia0.seatDecision?.paths ?? []).some((p: any) => p.kind === "buy_seats") && !T("users").some((r) => r.email === "pia@harbor.test"), pia0)
  const nId = String(noraRow?.id ?? "")
  const acc = accept && noraRow ? await quiet(() => accept({ userId: nId, email: "nora@harbor.test", brokerageId: BA })) : absent("acceptUserInvitationOnFirstLogin")
  const L4 = ledgerFn ? await quiet(() => ledgerFn(G.__QC1.db, BA, { now: new Date(NOW) })) : absent("resolveSeatLedger")
  check("JOURNEY accept — first sign-in accepts the invitation (status accepted, accepted_user_id = the member) and the hub shows her Active, still ONE seat",
    acc?.accepted === true && T("user_invitations").find((r) => r.email === "nora@harbor.test")?.status === "accepted" && T("user_invitations").find((r) => r.email === "nora@harbor.test")?.accepted_user_id === nId
      && (L4?.rows ?? []).find((r: any) => r.userId === nId)?.state === "active" && L4?.revenueSeats === 7, { acc, state: (L4?.rows ?? []).find((r: any) => r.userId === nId)?.state })
  const tessId = String(T("users").find((r) => r.email === "tess@harbor.test")?.id ?? "")
  await quiet(() => accept!({ userId: tessId, email: "tess@harbor.test", brokerageId: BA }))
  const asg = assign ? await quiet(() => assign({ userId: tessId, role: "tc", standing: "primary", scope: "team", teamId: T1 })) : absent("assignResponsibilityAction")
  check("JOURNEY assign — the new coordinator is assigned as the Harbor Team's primary coordinator (server write, ledgered)", asg?.ok === true && (holdersFn ? (await quiet(() => holdersFn(G.__QC1.db, BA, { role: "tc", teamId: T1 })))?.holders?.some((h: any) => h.userId === tessId) : false), asg)
  const p1 = preview ? await quiet(() => preview(1)) : absent("previewSeatPurchaseAction")
  const b1 = buy && p1?.digest ? await quiet(() => buy(1, { digest: p1.digest, prorationAt: p1.prorationAt })) : p1
  const pia = invite ? await quiet(() => invite({ email: "pia@harbor.test", firstName: "Pia", lastName: "Next", userType: "agent" })) : absent("inviteUser")
  check("JOURNEY buy a seat (sandbox) — preview then confirm: one test-mode Stripe update, a receipt; the limit is 12 and the 8th producer is now admitted",
    b1?.ok === true && b1.receipt?.mode === "sandbox" && !!b1.receipt?.reference && b1.effectiveLimit === 12 && G.__QC1.stripe.updates.length === 1 && pia?.success === true, { b1: b1?.error ?? b1?.receipt, pia })
  const piaId = String(T("users").find((r) => r.email === "pia@harbor.test")?.id ?? "")
  const before = (await quiet(() => SU.resolveSeatUsage(G.__QC1.db, BA)))?.seatCount
  {
    as(U_AG2)
    const m0 = mark()
    const agentRevoke = revoke ? await quiet(() => revoke({ userId: piaId })) : absent("revokeMemberAccess")
    check("JOURNEY revoke NEGATIVE — an agent cannot remove anyone's access (nothing written)", agentRevoke?.success === false && writesTo("users", m0).length === 0, agentRevoke)
    as(U_OWN)
    const self = revoke ? await quiet(() => revoke({ userId: U_OWN })) : absent("revokeMemberAccess")
    const foreign = revoke ? await quiet(() => revoke({ userId: U_X })) : absent("revokeMemberAccess")
    check("JOURNEY revoke NEGATIVE — the owner cannot remove their own access, nor a member of another tenant", self?.success === false && foreign?.success === false && T("users").find((r) => r.id === U_X)?.status === "active" && writesTo("users", m0).length === 0, { self, foreign })
  }
  const rv = revoke ? await quiet(() => revoke({ userId: piaId, reason: "offer withdrawn" })) : absent("revokeMemberAccess")
  const rt = revoke ? await quiet(() => revoke({ userId: tessId, reason: "left the brokerage" })) : absent("revokeMemberAccess")
  const after = (await quiet(() => SU.resolveSeatUsage(G.__QC1.db, BA)))?.seatCount
  const L5 = ledgerFn ? await quiet(() => ledgerFn(G.__QC1.db, BA, { now: new Date(NOW) })) : absent("resolveSeatLedger")
  const tessHolders = holdersFn ? await quiet(() => holdersFn(G.__QC1.db, BA, { role: "tc", teamId: T1 })) : absent("listResponsibilityHolders")
  check("JOURNEY revoke — removing the invited producer's access suspends her, REVOKES her pending invitation and frees her seat (8 → 7); the hub shows Access removed, not counted",
    rv?.success === true && T("users").find((r) => r.id === piaId)?.status === "suspended" && T("user_invitations").find((r) => r.email === "pia@harbor.test")?.status === "revoked"
      && before === 8 && after === 7 && (L5?.rows ?? []).find((r: any) => r.userId === piaId)?.state === "suspended" && (L5?.rows ?? []).find((r: any) => r.userId === piaId)?.countsTowardLimit === false,
    { rv, before, after })
  check("JOURNEY revoke — removing the coordinator's access ends her office and team placements, so her assignment is no longer in force (no holder left behind)",
    rt?.success === true && (rt.membershipsRevoked ?? 0) >= 1 && T("organization_members").filter((m) => m.user_id === tessId && !m.revoked_at).length === 0 && !(tessHolders?.holders ?? []).some((h: any) => h.userId === tessId),
    { rt, holders: tessHolders?.holders?.length })
  check("JOURNEY evidence — each removal is a ledgered act (tenant.member.access_revoke, executed) and no provider was reached outside the counted Stripe seam (0 fetches, 0 other providers)",
    T("agent_action_ledger").filter((r) => r.action === "tenant.member.access_revoke" && r.status === "executed").length === 2 && G.__QC1.fetches === 0 && G.__QC1.providers === 0,
    { ledger: T("agent_action_ledger").map((r) => `${r.action}:${r.status}`), fetches: G.__QC1.fetches, providers: G.__QC1.providers })
  as(null)

  // ════ §6 QZ35 FOLLOW-UP — the invitation doors and the overage projection read the ONE seat count ═══════════════════════════
  section("§6 QZ35 — revoking an invitation frees its seat; re-sending one asks the seat gate; overage active agents = the gate's count")
  fresh(); as(U_OWN)
  const revokeInv = fn(IV, "revokeInvitationAction"), resendInv = fn(IV, "resendInvitationAction")
  const seatCount = async () => (await quiet(() => SU.resolveSeatUsage(G.__QC1.db, BA)))?.seatCount
  const auth = () => (G.__QC1.db as any).__auth as Array<{ id: string; email: string; last_sign_in_at?: string | null }>
  const c0 = await seatCount()
  const rae = invite ? await quiet(() => invite({ email: "rae@harbor.test", firstName: "Rae", lastName: "Recalled", userType: "agent" })) : absent("inviteUser")
  const raeId = String(T("users").find((r) => r.email === "rae@harbor.test")?.id ?? "")
  const raeInv = String(T("user_invitations").find((r) => r.email === "rae@harbor.test")?.id ?? "")
  const c1 = await seatCount()
  const m6 = mark()
  const rr = revokeInv && raeInv ? await quiet(() => revokeInv(raeInv)) : absent("revokeInvitationAction")
  const c2 = await seatCount()
  const L6 = ledgerFn ? await quiet(() => ledgerFn(G.__QC1.db, BA, { now: new Date(NOW) })) : absent("resolveSeatLedger")
  const raeL = (L6?.rows ?? []).find((r: any) => r.userId === raeId)
  check("QZ35 revoke NEGATIVE (RED AT BASE) — revoking the invitation of someone who never joined FREES the seat it held: the count the gate and the bill read goes back (6 → 7 → 6); at base the revoked invitee stayed billed",
    rae?.success === true && c0 === 6 && c1 === 7 && rr?.ok === true && c2 === 6, { rae: rae?.success ?? rae, c0, c1, rr, c2 })
  check("QZ35 revoke POSITIVE — the door says so and the hub reads it back: seatReleased, the member row inactive, the invitation revoked, the ledger row \"invite_revoked\" and NOT counted (notCounted 3 → 4), a tenant.invitation.revoke receipt",
    rr?.seatReleased === true && /seat it held is free/.test(String(rr?.note)) && T("users").find((r) => r.id === raeId)?.status === "inactive" && T("user_invitations").find((r) => r.id === raeInv)?.status === "revoked"
      && raeL?.state === "invite_revoked" && raeL?.countsTowardLimit === false && L6?.notCounted === 4 && L6?.usageAgrees === true
      && T("agent_action_ledger").some((r) => r.action === "tenant.invitation.revoke" && r.status === "executed") && writesTo("users", m6).length >= 1,
    { rr, status: T("users").find((r) => r.id === raeId)?.status, raeL: raeL && { state: raeL.state, counts: raeL.countsTowardLimit }, notCounted: L6?.notCounted, ledger: T("agent_action_ledger").map((r) => `${r.action}:${r.status}`) })
  {
    // Iris's invitation is pending, but she HAS signed in (the identity provider says so): revoking a stray invitation never locks
    // out someone who joined — her seat stays and the door says how to free it.
    auth().push({ id: U_INV, email: "iris@harbor.test", last_sign_in_at: iso(-1) })
    const k0 = await seatCount()
    const ri = revokeInv ? await quiet(() => revokeInv(id("a", 1))) : absent("revokeInvitationAction")
    const k1 = await seatCount()
    check("QZ35 revoke PROTECTIVE — an invitee who already signed in keeps their seat when a stray invitation is revoked (status active, the count unchanged) and the door names the way to free it",
      ri?.ok === true && ri.seatReleased !== true && T("users").find((r) => r.id === U_INV)?.status === "active" && k0 === k1 && typeof k0 === "number" && (ri.note === undefined || /already joined/.test(String(ri.note))), { ri, k0, k1 })
  }
  // RESEND: Rae's revoked invitation is re-sent while there is room — the gate admits it and her seat comes back, with a receipt.
  const authBefore = auth().length
  const rs = resendInv && raeInv ? await quiet(() => resendInv(raeInv)) : absent("resendInvitationAction")
  const c3 = await seatCount()
  check("QZ35 resend POSITIVE — re-sending the revoked invitation within the limit restores the seat (6 → 7): the member row active, the invitation pending again, no second account, and a tenant.invitation.resend receipt",
    rs?.ok === true && c3 === 7 && T("users").find((r) => r.id === raeId)?.status === "active" && T("user_invitations").find((r) => r.id === raeInv)?.status === "pending"
      && T("users").filter((r) => r.email === "rae@harbor.test").length === 1 && auth().length === authBefore
      && T("agent_action_ledger").some((r) => r.action === "tenant.invitation.resend" && r.status === "executed"),
    { rs, c3, ledger: T("agent_action_ledger").map((r) => `${r.action}:${r.status}`) })
  {
    // At 7 of 7, a FAILED invitation (its first email never left, so no account exists yet) is re-sent: that re-send would CREATE
    // a producer seat, so the gate must refuse it before anything is dispatched.
    T("user_invitations").push({ id: id("a", 9), brokerage_id: BA, email: "zed@harbor.test", user_type: "agent", status: "failed", expires_at: iso(2), created_at: iso(-1), invited_by: U_OWN })
    const a0 = auth().length, m7 = mark()
    const rz = resendInv ? await quiet(() => resendInv(id("a", 9))) : absent("resendInvitationAction")
    check("QZ35 resend NEGATIVE (RED AT BASE) — at 7 of 7, re-sending a failed invitation is REFUSED by the seat gate before dispatch: no email, no account, no users row, the count stays 7, the invitation stays failed, and the refusal carries the buy-seats path",
      rz?.ok === false && auth().length === a0 && !T("users").some((r) => r.email === "zed@harbor.test") && (await seatCount()) === 7 && T("user_invitations").find((r) => r.id === id("a", 9))?.status === "failed"
        && (rz.seatDecision?.paths ?? []).some((p: any) => p.kind === "buy_seats") && rz.status !== "failed" && writesTo("users", m7).length === 0,
      { rz, count: await seatCount(), zed: T("users").filter((r) => r.email === "zed@harbor.test").length })
  }
  // OVERAGE: billing_usage.active_agents had no writer; the projection now asks the seat gate for the count AND the limit.
  {
    const overage = fn(KB, "calculateOverageExposure"), gate = fn(SU, "seatGate")
    const verdict = gate ? await quiet(() => gate(G.__QC1.db, BA, "agent", { seatsRequested: 0 })) : absent("seatGate")
    const ox = overage ? await quiet(() => overage({ brokerageId: BA, projectionDays: 30 })) : absent("calculateOverageExposure")
    const aa = ox?.metrics?.active_agents
    check("QZ35 overage POSITIVE (RED AT BASE) — the projection's active agents ARE the gate's count (7 = resolveSeatUsage.seatCount = seatGate.seatCount) against the gate's effective limit (7), flat over the window, no exposure",
      ox?.success === true && aa?.current === (await seatCount()) && aa?.current === verdict?.seatCount && aa?.limit === verdict?.decision?.limit && aa?.projected === aa?.current && aa?.overage === 0,
      ox?.__absent ?? { aa, gate: { count: verdict?.seatCount, limit: verdict?.decision?.limit }, err: ox?.error })
    // A stale billing_usage row says 0 active agents, and the plan is lowered to 5 seats: 2 seats over must show as exposure.
    const period = typeof PD?.currentBillingPeriodLabel === "function" ? PD.currentBillingPeriodLabel() : "unknown"
    ;((G.__QC1.db as MemClient).tables.billing_usage ??= []).push({ id: id("c", 1), brokerage_id: BA, period_label: period, recorded_at: iso(0), ai_calls_count: 0, video_minutes: 0, storage_bytes: 0, scraper_calls: 0, active_agents: 0 })
    T("subscription_tiers").forEach((t) => { if (t.id === TIER_BRK) t.max_agents = 5 })
    const v2 = gate ? await quiet(() => gate(G.__QC1.db, BA, "agent", { seatsRequested: 0 })) : absent("seatGate")
    const o2 = overage ? await quiet(() => overage({ brokerageId: BA, projectionDays: 30 })) : absent("calculateOverageExposure")
    const a2 = o2?.metrics?.active_agents
    check("QZ35 overage NEGATIVE (RED AT BASE) — a stale billing_usage row reading 0 active agents is IGNORED: 7 seats on a 5-seat limit project 2 seats over ($200 = 20000 cents), the same limit the gate refuses at",
      o2?.success === true && a2?.current === 7 && a2?.limit === 5 && v2?.decision?.limit === 5 && v2?.allowed === false && a2?.overage === 20_000 && o2.totalExposureCents >= 20_000,
      o2?.__absent ?? { a2, gateLimit: v2?.decision?.limit, err: o2?.error })
  }
  as(null)

  // ════ §5 WIRING — the hub is the settings route, links the doors, and prints no key ══════════════════════════════════════
  section("§5 wiring — the ONE hub upgrades /settings/users; source rules on stripped source, each with a positive control")
  const page = code("app/settings/users/page.tsx"), client = stripped("app/settings/users/users-management-client.tsx"), sidebar = stripped("app/components/settings/SettingsSidebar.tsx")
  check("QZ31 wiring — Settings → Business administration renders the hub from the three gated doors (seat ledger, billing, assignment board) above the people list — no new route",
    /<BusinessAdminHub\b/.test(page) && /getSeatLedgerAction\(\)/.test(page) && /getBillingAdminAction\(\)/.test(page) && /getResponsibilityBoardAction\(\)/.test(page) && page.indexOf("<BusinessAdminHub") < page.indexOf("<UsersManagementClient") && !existsSync(join(ROOT, "app/settings/business-admin")))
  check("QZ31 wiring — the settings rail names the hub (\"Business administration\" → /settings/users)", /label:\s*'Business administration',\s*href:\s*'\/settings\/users'/.test(sidebar))
  const LINKS = ["/dashboard/settings/offices", "/dashboard/settings/teams", "/dashboard/settings/territories", "/dashboard/admin/assignment-rules", "/dashboard/settings/team/tc", "/dashboard/admin/users/invitations", "/dashboard/admin/billing", "/settings/billing"]
  const missingLinks = LINKS.filter((l) => !client.includes(`"${l}"`) && !client.includes(`'${l}'`))
  const deadLinks = LINKS.filter((l) => !existsSync(join(ROOT, "app", l, "page.tsx")))
  check("QZ31 wiring — the hub links every settings route it upgrades (offices, teams, territories, lead routing, TC desk, invitations, office billing, plans and usage) and every link has a page", missingLinks.length === 0 && deadLinks.length === 0, { missingLinks, deadLinks })
  check("QZ07 wiring — the hub's seat purchase runs preview → confirm through the ONE panel (SeatPurchasePanel: previewSeatPurchaseAction, then buySeatPackagesAction with the digest and instant)",
    /<SeatPurchasePanel\b/.test(client) && /previewSeatPurchaseAction\(/.test(stripped("app/dashboard/admin/billing/seat-door-card.tsx")) && /buySeatPackagesAction\(target,\s*\{\s*digest:/.test(stripped("app/dashboard/admin/billing/seat-door-card.tsx")))
  // A rendered child only: `key={r.role}` / `value={t}` are attributes React never prints (lookbehind on `=`).
  const RAW_KEY = /(?<!=)\{\s*(?:u|r|row|user|m)\.(?:user_type|role)\s*(?:\?\?[^}]*)?\}/g
  const rawHits = (client.match(RAW_KEY) ?? []).length
  check("QZ35 wiring — the people screens print role LABELS, never a raw role key (0 `{x.user_type}` / `{x.role}` renders)", rawHits === 0, client.match(RAW_KEY))
  check("QZ35 wiring POSITIVE CONTROL — the raw-key finder catches the specimen it was written for and passes the label form and a React key", ("<td>{u.user_type ?? \"agent\"}</td>".match(RAW_KEY) ?? []).length === 1 && ("<td>{userTypeLabel(u.user_type)}</td><li key={r.role}>".match(RAW_KEY) ?? []).length === 0)
  const removeDoor = stripped("app/settings/users/users-management-client.tsx")
  // PIN MOVED (wave 159 round QZ, lane FI): this read ">= 2" because there were TWO people lists (the hub's and "People and roles"),
  // each with its own removal. The review ruled the duplicate a defect and the lists were merged into ONE (UsersManagementClient),
  // so the count of call sites is now DERIVED — every "Remove access" confirmation on the screen runs the door — instead of pinned
  // to the number of lists that happened to exist. The rule is unchanged: the door, never the bare status flip.
  const removeDialogs = (removeDoor.match(/<DialogTitle>Remove access for/g) ?? []).length
  check("QZ35 wiring — every \"Remove access\" confirmation on the people screen runs the ONE revocation door (revokeMemberAccess), never the bare status flip", removeDialogs >= 1 && (removeDoor.match(/revokeMemberAccess\(/g) ?? []).length >= removeDialogs && !/updateUser\(\{[^}]*status:\s*"suspended"/.test(removeDoor), { removeDialogs, calls: (removeDoor.match(/revokeMemberAccess\(/g) ?? []).length })

  // ── the report ────────────────────────────────────────────────────────────────────────────────────────────────────────
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QC1_PASS" : "WAVE159_QC1_FAIL")
  if (failed) console.log("FAILED:\n  - " + fails.join("\n  - "))
  console.log(`
BLIND SPOTS
  · SIMULATED database (scripts/in-memory-supabase.ts): no row security, CHECK, FK, trigger or the m958 active-scope unique key;
    the identity provider's invite (auth.admin.inviteUserByEmail) and the on_auth_user_created seed are modelled, not called.
  · STRIPE is a counted fake SDK: it records the update body (quantity, proration_behavior, proration_date) and answers livemode
    as the scenario sets it; Stripe's own proration arithmetic is NOT exercised — the preview mirrors its documented formula and
    the purchase pins proration_date to the previewed instant, which is what makes them agree. No live key was ever used.
  · The seat-spend cap is compared with the seat packages' monthly line (packages × price), not with the plan price or usage.
  · The ledger counts an INVITED member as holding a seat (reserved against the limit, as the gate always has) and shows them
    apart. Revoking an invitation frees the seat only for an invitee who never joined (no accepted invitation, never signed in);
    when sign-in cannot be read the seat is KEPT and the door says so — the identity provider's last_sign_in_at is modeled here.
    A switched-off agents row (lib/agents/agent-deactivation.ts, lane QM2) still bills until access is removed.
  · calculateOverageExposure's active agents come from the seat gate; its other four metrics still read billing_usage and are
    not judged here. The writer/reader census (opposite-missing) was NOT run on this tree (whole-tree scanner, integrator's).
  · Wiring checks read stripped source; the rendered screens are proven by the Playwright renders in the lane report, not here.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_QC1_FAIL`); process.exit(1) })
