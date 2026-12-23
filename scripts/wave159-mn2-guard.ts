#!/usr/bin/env tsx
/**
 * scripts/wave159-mn2-guard.ts — WAVE 159 · DEC 23 · ROUND B · LANE MN2 (money and authority), on independent review A of lane MN:
 *   P0-1  an open-ended dated membership naming a team the agent has LEFT never out-ranks the agent's team today — held by name
 *         unless another record (the first calculation, the current team's own dates) settles it;
 *   P1-1  the hold names a door a person can use — app/actions/admin/team-members.ts correctTeamMembershipDates (finance admin,
 *         session tenant, office reach, one FINANCIAL receipt) — a soft-deleted team of record names who decides, and a reversal
 *         of a payment already recorded is not blocked by the hold;
 *   P2-1  a record written while the agent was on NO team reads as "no team" (an explicit metadata.team_id = null) — the team the
 *         agent joins later is never paid on it (the writer half is driven in test:wave159-qm2, MN2-P2-1);
 *   P2-2  an AI ISA naming (brokerages.ai_isa_system_user_id) counts only from the seat's OWN brokerage — both directions;
 *   P2-3  every "use server" approve / decide door asks machineDeciderRefusal first — a census over app/ and lib/, with planted
 *         controls, and the doors the review named driven with a machine session;
 *   P2-5  a tenantless Stripe vendor event in the RESTRICTIVE direction is applied to the profile its Stripe ids name and recorded
 *         on the self-heal ledger; the permissive direction stays held;
 *   P2-6  the reconciler keeps a team-of-record hold's reason in its exception.
 * (P2-4, the grant's daily cap under concurrent sends, is driven through the real dispatcher in test:wave159-qa, MN2-P2-4.)
 *
 * DRIVES THE REAL exported code over scripts/in-memory-supabase.ts, loaded from W159MN2_ROOT (default: this tree). SIMULATED: the
 * session (getAgentContext returns the fixture's seat), the Stripe signature check (returns the event), notifications and the
 * kernel event emitter. No live database, no provider call, no money moved. Evidence tier: code-simulated.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-mn2-guard.ts
 * Red at base:  restore the product files from 1737a8a5f (git show 1737a8a5f:<file> > <file>), run, restore. The census also
 *               measures the base tree itself from git (no checkout needed).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { join, relative } from "node:path"
import { randomUUID } from "node:crypto"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159MN2_ROOT || process.cwd()
const BASE_SHA = "1737a8a5f"
const DEBUG = process.env.W159MN2_DEBUG === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 110)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${detail.slice(0, 700)}`}`) }
}
const J = (x: unknown) => { try { return JSON.stringify(x) ?? String(x) } catch { return String(x) } }
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const src = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__MN2 = { mem: null as MemClient | null, ctx: null as Record<string, unknown> | null, stripeEvent: null as any }
const S = "globalThis.__MN2"
const UNAUTH = "{ userId: '', agentId: null, brokerageId: null, teamId: null, userType: '', role: '', isAuthenticated: false, isImpersonating: false, impersonatorUserId: null, impersonationMode: null }"
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ const m = ${S}.mem ?? {}; const c = ${S}.ctx; if (c === 'THROW') throw new Error('SIMULATED: the sign-in could not be read'); return new Proxy(m, { get(t, k){ if (k === 'auth') return { getUser: async () => ({ data: { user: c && c.isAuthenticated ? { id: c.userId, user_metadata: {} } : null }, error: null }) }; const v = t[k]; return typeof v === 'function' ? v.bind(t) : v } }) }; export { createClient as createServerClient }`,
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }; export function collectErrorSync(){ return null }",
  "lib/notifications/platform-staff.ts": "export async function notifyPlatformStaff(){ return { ok: true } }",
  "lib/kernel/emit.ts": "export const emitKernelEvent = async () => ({ inserted: true }); export const asWriteResult = () => ({ error: null })",
}
const OVERRIDE: Record<string, string> = {
  "lib/identity/get-agent-context.ts": `export async function getAgentContext(){ if (${S}.ctx === 'THROW') throw new Error('SIMULATED: the session could not be read'); return ${S}.ctx ?? ${UNAUTH} }`,
  "lib/billing/stripe-webhook-secrets.ts": `export async function verifyStripeWebhook(){ const e = ${S}.stripeEvent; return e ? { status: 'verified', event: e, ownerType: 'platform', ownerId: 'platform' } : { status: 'unverified', message: 'SIMULATED' } }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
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
})
const APP_URL = "https://app.example.test"
G.fetch = async (url: string) => { throw new Error(`SIMULATED: no network in the MN2 guard (${String(url)})`) }
process.env.NEXT_PUBLIC_APP_URL = APP_URL
for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "STRIPE_SECRET_KEY", "SENDGRID_API_KEY", "RESEND_API_KEY", "TWILIO_AUTH_TOKEN"]) delete process.env[k]
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
const quiet = async <T,>(fn: () => Promise<T> | T): Promise<Awaited<T>> => {
  if (DEBUG) return await fn()
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; body: any; threw: string | null }> {
  try { const r = await quiet(fn); const body = r && typeof r.json === "function" ? await r.clone().json().catch(() => null) : null; return { r, body, threw: null } }
  catch (e) { return { r: undefined, body: null, threw: (e as Error)?.message ?? String(e) } }
}
/** The live ledger's shape: idempotency_key UNIQUE, attempts NOT NULL DEFAULT 1. */
function mk(seed: Record<string, Row[]>, opts: Record<string, unknown> = {}): MemClient {
  const mem = memSupabase({ agent_action_ledger: [], self_heal_events: [], ingress_dead_letters: [], notifications: [], manager_signals: [], ...seed },
    { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...opts })
  const m = mem as any
  const orig = m.from.bind(m)
  m.from = (t: string) => {
    const b: any = orig(t)
    if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) }
    return b
  }
  m.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } })
  G.__MN2.mem = mem
  return mem
}
const T = (t: string) => (((G.__MN2.mem as MemClient).tables[t] ?? []) as Row[])
const seat = (userId: string, brokerageId: string, userType: string) => { G.__MN2.ctx = { userId, agentId: null, brokerageId, teamId: null, userType, role: userType, isAuthenticated: true, isImpersonating: false, impersonatorUserId: null, impersonationMode: null } }

// ── fixtures ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = () => randomUUID()
const B1 = id(), B2 = id(), B3 = id()
const TA = id(), TB = id()
const U_AG = id(), UL_A = id(), UL_B = id(), U_OWN = id(), U_LEAD = id(), U_AGENT2 = id(), U_MBRK = id(), U_X2 = id(), U_P1 = id(), U_N3 = id()
const AG = id(), AL_A = id(), AL_B = id()
const CLOSED_ON = "2026-05-15", MOVED_ON = "2026-07-01", AFTER_MOVE = "2026-08-03"
const NET_CENTS = 1_000_000
const DOOR_RX = /\/dashboard\/team\/members/

async function main() {
  console.log(`wave159-mn2-guard — ROOT=${ROOT}${process.env.W159MN2_ROOT ? "  (RED-AT-BASE RUN)" : ""}`)
  const S08 = await load("lib/commission/waterfall/08-team-split.ts")
  const SL = await load("lib/commission/settlement-ledger.ts")
  check("[load] stage 08 and the settlement ledger load", typeof S08.applyTeamSplit === "function" && typeof SL.loadSettlementGraph === "function" && typeof SL.reverseSettlementPayment === "function")

  const teams = (deletedA: string | null = null): Row[] => [
    { id: TA, brokerage_id: B1, name: "Team A", team_lead_id: UL_A, team_split_type: "percent", team_split_percent: 10, team_split_value: null, terms_effective_date: "2025-01-01", cap_amount: null, deleted_at: deletedA, location_id: null },
    { id: TB, brokerage_id: B1, name: "Team B", team_lead_id: UL_B, team_split_type: "percent", team_split_percent: 20, team_split_value: null, terms_effective_date: "2025-01-01", cap_amount: null, deleted_at: null, location_id: null },
  ]
  const users = (): Row[] => [
    { id: U_OWN, brokerage_id: B1, user_type: "broker_owner", platform_role: null, first_name: "Olive", last_name: "Owner", location_id: null, team_id: null },
    { id: U_LEAD, brokerage_id: B1, user_type: "team_lead", platform_role: null, first_name: "Lena", last_name: "Lead", location_id: null, team_id: TA },
    { id: U_AGENT2, brokerage_id: B1, user_type: "agent", platform_role: null, first_name: "Abe", last_name: "Agent", location_id: null, team_id: null },
    { id: U_AG, brokerage_id: B1, user_type: "agent", platform_role: null, first_name: "Ava", last_name: "Mover", location_id: null, team_id: TB },
    { id: UL_A, brokerage_id: B1, user_type: "team_lead", platform_role: null, location_id: null, team_id: TA },
    { id: UL_B, brokerage_id: B1, user_type: "team_lead", platform_role: null, location_id: null, team_id: TB },
  ]
  const world = (extra: Record<string, Row[]> = {}, agentTeam: string | null = TB, deletedA: string | null = null): Record<string, Row[]> => ({
    brokerages: [{ id: B1, name: "Harbor Realty", plan_tier: "brokerage", ai_isa_system_user_id: null }],
    teams: teams(deletedA), users: users(),
    agents: [{ id: AG, user_id: U_AG, brokerage_id: B1, team_id: agentTeam }, { id: AL_A, user_id: UL_A, brokerage_id: B1, team_id: TA }, { id: AL_B, user_id: UL_B, brokerage_id: B1, team_id: TB }],
    team_members: [], commission_splits: [], commission_calculations: [], team_commission_profiles: [], contract_signatures: [],
    agent_commission_profiles: [], team_cap_tracking: [], brokerage_settings: [], transaction_title_escrow: [], commission_settlement_payments: [],
    ...extra,
  })
  const ctx08 = (tx: string, asOf: string) => ({ transactionId: tx, brokerageId: B1, agentId: AG, agentNetCents: NET_CENTS, brokerageFinalCents: 0, companyObligations: [], capStatus: "pre_cap", agreement: { asOf, terms: null } })
  const run08 = async (tables: Record<string, Row[]>, tx: string, asOf: string, mode: "preview" | "final" = "final") => { mk(tables); return drive(() => S08.applyTeamSplit(ctx08(tx, asOf), mode)) }
  const share = (r: any) => ((r?.teamDistributions ?? []) as Row[]).find((d) => d.team_line_role === "team_share" || (d.distribution_type === "team_member" && d.agent_id !== AG))
  const paidTo = (r: any) => { const s = share(r); return s ? { team: s.team_id, dollars: s.calculated_amount } : null }
  const dated = (team: string, from: string | null, to: string | null): Row => ({ id: id(), team_id: team, agent_id: AG, brokerage_id: B1, role: "member", split_percent: 0, source_of_funds: "agent", effective_from: from, effective_to: to, is_active: to === null })
  const HOLD = /\[commission-engine:team-of-record\]/

  // ════ P0-1 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P0-1 — an open-ended dated membership naming a team the agent has LEFT is held by name, never paid over the current team")
  {
    // The reviewer's scenario: the agent moved A → B (agents.team_id = B), the dated A row was never ended, the deal has no stamp.
    const D1 = id(), D2 = id()
    const openA = dated(TA, "2026-01-01", null)
    const h1 = await run08(world({ team_members: [openA] }), D1, CLOSED_ON)
    check("P0-1 NEGATIVE (RED AT BASE) moved A → B, the dated A row still OPEN, no stamp: a FINAL is held by name ([commission-engine:team-of-record]) naming team A, 'no end date' and the agent's team today — never paid to team A on a stale row",
      !!h1.threw && HOLD.test(h1.threw) && h1.threw.includes(TA) && /no end date/.test(h1.threw) && h1.threw.includes(TB), J({ threw: h1.threw, paid: paidTo(h1.r) }))
    check("P1-1 POSITIVE (RED AT BASE) …and the hold names the door a person can use: the membership's start / end dates on Team Members & Splits (/dashboard/team/members), by the office's finance admin",
      !!h1.threw && DOOR_RX.test(h1.threw) && /finance admin/.test(h1.threw), J({ threw: h1.threw }))
    const h2 = await run08(world({ team_members: [openA] }), D2, AFTER_MOVE)
    check("P0-1 NEGATIVE (RED AT BASE) the same open A row on a deal created AFTER the move: held — team A is never paid for a deal the agent closed on team B",
      !!h2.threw && HOLD.test(h2.threw) && h2.threw.includes(TA), J({ threw: h2.threw, paid: paidTo(h2.r) }))
    const p1 = await run08(world({ team_members: [openA] }), id(), CLOSED_ON, "preview")
    check("P0-1 NEGATIVE (RED AT BASE) the same case in a PREVIEW: nothing thrown, NO team is paid, the agent's net untouched, the finding carries the hold",
      !p1.threw && paidTo(p1.r) === null && p1.r?.agentFinalNetCents === NET_CENTS && ((p1.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => /no end date/.test(f)), J({ threw: p1.threw, paid: paidTo(p1.r), tor: p1.r?.teamOfRecord }))
    // Settled by another record — the positive cases.
    const s1 = await run08(world({ team_members: [openA, dated(TB, MOVED_ON, null)] }), id(), CLOSED_ON)
    check("P0-1 POSITIVE the current team's OWN dated row begins after the deal (the agent joined B on the move): the open A row is the only membership that day — team A is paid, and the record says why",
      !s1.threw && J(paidTo(s1.r)) === J({ team: TA, dollars: 1000 }) && ((s1.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => /current team's own dates begin after/.test(f)), J({ threw: s1.threw, paid: paidTo(s1.r), tor: s1.r?.teamOfRecord }))
    const D3 = id()
    const calcA = { id: id(), brokerage_id: B1, transaction_id: D3, agent_id: AG, calculated_at: "2026-05-16T10:00:00.000Z", engine_inputs: { team_of_record: { team_id: TA, source: "current_team", findings: [] } } }
    const s2 = await run08(world({ team_members: [openA], commission_calculations: [calcA] }), D3, CLOSED_ON)
    check("P0-1 POSITIVE the deal's FIRST calculation priced it with team A: the open row is confirmed — team A is paid",
      !s2.threw && J(paidTo(s2.r)) === J({ team: TA, dollars: 1000 }) && ((s2.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => /confirmed by the deal's first calculation/.test(f)), J({ threw: s2.threw, paid: paidTo(s2.r) }))
    const s3 = await run08(world({ team_members: [openA] }, TA), id(), AFTER_MOVE)
    check("P0-1 POSITIVE CONTROL (both trees) an agent still ON team A with an open A row: no hold — team A is paid (only a row naming a team the agent LEFT is questioned)",
      !s3.threw && J(paidTo(s3.r)) === J({ team: TA, dollars: 1000 }), J({ threw: s3.threw, paid: paidTo(s3.r) }))
    const s4 = await run08(world({ team_members: [dated(TA, "2026-01-01", "2026-06-30")] }), id(), CLOSED_ON)
    check("P0-1 POSITIVE CONTROL (both trees) a CLOSED dated A row (ended at the move) still decides its deal: team A is paid",
      !s4.threw && J(paidTo(s4.r)) === J({ team: TA, dollars: 1000 }), J({ threw: s4.threw, paid: paidTo(s4.r) }))
    mk(world({ team_members: [openA], transactions: [{ id: D1, brokerage_id: B1, agent_id: AG, stage: "CLOSED", status: "closed", close_date: CLOSED_ON, contract_date: CLOSED_ON }], commission_distributions: [{ id: id(), brokerage_id: B1, transaction_id: D1, distribution_type: "agent", agent_id: AG, team_id: null, referral_partner_id: null, calculated_amount: 8000, status: "pending", entry_type: null, adjusts_distribution_id: null, paid_at: null, team_line_role: null }] }))
    const g = await drive(() => SL.loadSettlementGraph(G.__MN2.mem, { brokerageId: B1, transactionId: D1, today: "2026-12-23" }))
    check("P0-1 NEGATIVE (RED AT BASE) the PAYOUT ROUTE reads the same resolver: the settlement graph is refused by name (team_of_record_hold), never routed through team A",
      g.r?.ok === false && /team_of_record_hold/.test(String(g.r?.error)) && /no end date/.test(String(g.r?.error)), J({ r: g.r?.ok, error: g.r?.error, threw: g.threw }))
  }

  // ════ P2-1 — the resolver honours an explicit "no team" ══════════════════════════════════════════════════════════════════
  section("P2-1 — a record written while the agent was on NO team reads as 'no team': the team they join later is not paid")
  {
    const D = id()
    const nullStamp = { id: id(), brokerage_id: B1, transaction_id: D, agent_id: AG, metadata: { team_id: null, team_source: "none" } }
    const r = await run08(world({ commission_splits: [nullStamp] }), D, AFTER_MOVE)
    check("P2-1 NEGATIVE (RED AT BASE) the commission record says NO team (metadata.team_id = null) and the agent is on team B today: NO team is paid, the agent keeps the full net, the source is the commission record",
      !r.threw && paidTo(r.r) === null && r.r?.agentFinalNetCents === NET_CENTS && r.r?.teamOfRecord?.source === "commission_record" && r.r?.teamOfRecord?.teamId === null, J({ threw: r.threw, paid: paidTo(r.r), tor: r.r?.teamOfRecord }))
    const keyless = { id: id(), brokerage_id: B1, transaction_id: D, agent_id: AG, metadata: { fee_breakdown: {} } }
    const c = await run08(world({ commission_splits: [keyless] }), D, AFTER_MOVE)
    check("P2-1 POSITIVE CONTROL (both trees) a record with NO team_id key says nothing — the deal has no record and the agent's current team B is paid (named fallback)",
      !c.threw && J(paidTo(c.r)) === J({ team: TB, dollars: 2000 }) && c.r?.teamOfRecord?.source === "current_team", J({ threw: c.threw, paid: paidTo(c.r), tor: c.r?.teamOfRecord }))
    const two = await run08(world({ commission_splits: [nullStamp, { ...nullStamp, id: id(), metadata: { team_id: TA } }] }), D, AFTER_MOVE)
    check("P2-1 NEGATIVE (RED AT BASE) one record says NO team and another says team A: two answers — held by name ('no team' among them), a person decides",
      !!two.threw && HOLD.test(two.threw) && /no team/.test(two.threw) && two.threw.includes(TA), J({ threw: two.threw }))
    const calcNone = { id: id(), brokerage_id: B1, transaction_id: D, agent_id: AG, calculated_at: "2026-05-16T10:00:00.000Z", engine_inputs: { team_of_record: { team_id: null, source: "none", findings: [] } } }
    const kept = await run08(world({ commission_calculations: [calcNone] }), D, AFTER_MOVE)
    check("P2-1 POSITIVE (both trees — the earlier calculation's rule is kept) a deal first calculated with NO team stays a no-team deal: team B is not paid",
      !kept.threw && paidTo(kept.r) === null, J({ threw: kept.threw, paid: paidTo(kept.r) }))
    const TPLsrc = stripComments(src("lib/finance/team-pl-writer.ts"))
    const FINsrc = stripComments(src("lib/kernel/financial.ts"))
    const WRITES_NULL = /team_id:\s*null,\s*team_source:\s*"none"/
    check("P2-1 (RED AT BASE) the writer (lib/kernel/financial.ts createCommissionRecord) stamps team_id: null when the one precedence rule found no team, and the team P&L honours a null stamp",
      WRITES_NULL.test(FINsrc) && /\.\.\.teamStamp/.test(FINsrc) && /Map<string,\s*string\s*\|\s*null>/.test(TPLsrc), J({ writer: WRITES_NULL.test(FINsrc), pnl: /Map<string,\s*string\s*\|\s*null>/.test(TPLsrc) }))
    check("P2-1 POSITIVE CONTROL the finder sees a planted null stamp and refuses the base's conditional spread", WRITES_NULL.test(`{ team_id: null, team_source: "none" }`) && !WRITES_NULL.test(`...(team?.teamId ? { team_id: team.teamId, team_source: team.source } : {})`))
  }

  // ════ P1-1 — the door ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P1-1 — a team-of-record hold has a door a person can use: correct a membership's dates (finance admin, session tenant, office reach, receipt)")
  const TMA = await load("app/actions/admin/team-members.ts")
  const correct = typeof TMA.correctTeamMembershipDates === "function" ? TMA.correctTeamMembershipDates : null
  check("[load] app/actions/admin/team-members.ts exports correctTeamMembershipDates", !!correct)
  if (correct) {
    const openRow = (): Row => ({ ...dated(TA, "2026-01-01", null), id: "tm-open-a" })
    const doorWorld = (extra: Record<string, Row[]> = {}) => mk(world({ team_members: [openRow(), { ...dated(TA, "2026-01-01", null), id: "tm-foreign", brokerage_id: B2 }], ...extra }))
    const row = () => T("team_members").find((r) => r.id === "tm-open-a")
    const receipts = () => T("agent_action_ledger").filter((r) => r.action === "team.member.correct_dates")
    const call = (input: Record<string, unknown>) => drive(() => correct({ memberId: "tm-open-a", effectiveFrom: "2026-01-01", effectiveTo: "2026-06-30", reason: "moved to team B on July 1", ...input }))

    doorWorld(); seat(U_LEAD, B1, "team_lead")
    const asLead = await call({})
    doorWorld(); seat(U_AGENT2, B1, "agent")
    const asAgent = await call({})
    check("P1-1 NEGATIVE the team lead (an interested party to its own team's money) and an agent are refused — nothing saved, no receipt",
      asLead.r?.ok === false && /finance admin/.test(String(asLead.r?.error)) && asAgent.r?.ok === false && row()?.effective_to === null && receipts().length === 0, J({ lead: asLead.r, agent: asAgent.r }))
    doorWorld(); seat(U_OWN, B1, "broker_owner")
    const foreign = await call({ memberId: "tm-foreign" })
    const bad = [await call({ effectiveTo: "2025-12-31" }), await call({ effectiveFrom: "01/01/2026" }), await call({ reason: "x" })]
    check("P1-1 NEGATIVE another tenant's membership is not found (the tenant is the SESSION's); an end before the start, a malformed date and a missing reason are refused — nothing saved",
      foreign.r?.ok === false && /not found/i.test(String(foreign.r?.error)) && bad.every((b) => b.r?.ok === false) && row()?.effective_to === null && T("team_members").find((r) => r.id === "tm-foreign")?.effective_to === null,
      J({ foreign: foreign.r, bad: bad.map((b) => b.r) }))
    doorWorld(); seat(U_OWN, B1, "broker_owner")
    const ok = await call({})
    const rc = receipts()[0]
    check("P1-1 POSITIVE (RED AT BASE — the door is new) the finance admin ends team A's open row at the move: saved (effective_to 2026-06-30, is_active false), with ONE FINANCIAL receipt naming who, why and the dates before and after",
      ok.r?.ok === true && row()?.effective_to === "2026-06-30" && row()?.is_active === false && receipts().length === 1 && rc?.status === "executed" && rc?.risk_class === "FINANCIAL"
        && (rc?.detail as Row)?.before && ((rc?.detail as Row).before as Row).effective_to === null && ((rc?.detail as Row).after as Row).effective_to === "2026-06-30" && /moved to team B/.test(String((rc?.detail as Row).reason)),
      J({ r: ok.r, row: row(), receipt: rc ? { status: rc.status, risk: rc.risk_class, detail: rc.detail } : null }))
    // After the correction the hold clears: the old deal pays A (closed row), the post-move deal pays B (no record → current team).
    const t = (G.__MN2.mem as MemClient).tables
    const after1 = await run08(world({ team_members: t.team_members.filter((r) => r.brokerage_id === B1) }), id(), CLOSED_ON)
    const after2 = await run08(world({ team_members: t.team_members.filter((r) => r.brokerage_id === B1) }), id(), AFTER_MOVE)
    check("P1-1 POSITIVE (RED AT BASE) after the correction the hold clears: the deal closed on team A pays team A, the deal after the move pays team B",
      !after1.threw && J(paidTo(after1.r)) === J({ team: TA, dollars: 1000 }) && !after2.threw && J(paidTo(after2.r)) === J({ team: TB, dollars: 2000 }), J({ a1: after1.threw ?? paidTo(after1.r), a2: after2.threw ?? paidTo(after2.r) }))
    // Compare-and-set: someone changed the row first → 0 rows → nothing saved.
    doorWorld(); seat(U_OWN, B1, "broker_owner")
    const m = G.__MN2.mem as any
    const origFrom = m.from.bind(m)
    let raced = false
    m.from = (tb: string) => { const b = origFrom(tb); if (tb === "team_members" && !raced) { const up = b.update.bind(b); b.update = (p: any) => { raced = true; const r0 = row(); if (r0) r0.effective_to = "2026-03-31"; return up(p) } } return b }
    const race = await call({})
    m.from = origFrom
    check("P1-1 NEGATIVE the write is a compare-and-set on the dates as read: a row changed between the read and the write matches nothing — 'changed while you were editing', nothing saved, the receipt settles failed",
      race.r?.ok === false && /changed while you were editing/.test(String(race.r?.error)) && row()?.effective_to === "2026-03-31" && receipts().every((r) => r.status !== "executed"), J({ r: race.r, row: row(), receipts: receipts().map((r) => r.status) }))
    if (typeof TMA.listTeamMembers === "function") {
      doorWorld({ team_members: [openRow(), { ...dated(TA, "2025-01-01", "2025-12-31"), id: "tm-ended" }] }); seat(U_OWN, B1, "broker_owner")
      const act = await drive(() => TMA.listTeamMembers(TA))
      const all = await drive(() => TMA.listTeamMembers(TA, { includeEnded: true }))
      check("P1-1 POSITIVE the roster shows each membership's dates, and lists ENDED memberships on request (the rows a correction may need)",
        act.r?.ok === true && act.r.rows.length === 1 && act.r.rows[0].effective_from === "2026-01-01" && "effective_to" in act.r.rows[0] && all.r?.ok === true && all.r.rows.some((x: Row) => x.id === "tm-ended"),
        J({ active: act.r, all: all.r?.rows?.map((x: Row) => x.id) }))
    } else check("P1-1 POSITIVE listTeamMembers loads", false)
    const ui = stripComments(src("app/dashboard/team/members/members-client.tsx")), page = stripComments(src("app/dashboard/team/members/page.tsx"))
    check("P1-1 POSITIVE the door is WIRED: the Team Members & Splits screen calls correctTeamMembershipDates behind a control the page shows only to the finance admin (the action re-checks from the session)",
      /correctTeamMembershipDates\(\{/.test(ui) && /canCorrectDates/.test(ui) && /canCorrectDates=\{isBrokerageFinanceAdmin\(/.test(page), J({ ui: /correctTeamMembershipDates\(\{/.test(ui), page: /canCorrectDates=\{isBrokerageFinanceAdmin\(/.test(page) }))
  }

  // ── P1-1 — a soft-deleted team of record: who decides is named, and a recorded payment can still be reversed ──────────────────
  section("P1-1 — a soft-deleted team of record names who decides; a reversal of a payment already recorded is not blocked")
  {
    const D = id()
    const sig = { id: id(), agent_id: AG, team_id: TA, brokerage_id: B1, contract_type: "team_agreement", esign_status: "fully_signed", fully_signed_at: "2026-01-01T12:00:00.000Z", effective_date: "2026-01-01", amends_contract_signature_id: null, field_values: { commission_paid_by: "team" } }
    const deal = { id: D, brokerage_id: B1, agent_id: AG, stage: "CLOSED", status: "closed", close_date: CLOSED_ON, contract_date: CLOSED_ON, property_address: "1 Harbor Way" }
    const line = { id: id(), brokerage_id: B1, transaction_id: D, distribution_type: "agent", agent_id: AG, team_id: null, referral_partner_id: null, calculated_amount: 8000, status: "pending", entry_type: null, adjusts_distribution_id: null, paid_at: null, team_line_role: null }
    const stampA = { id: id(), brokerage_id: B1, transaction_id: D, agent_id: AG, metadata: { team_id: TA, team_source: "user" } }
    const sdWorld = (deletedA: string | null, payments: Row[]) => mk(world({ transactions: [deal], commission_distributions: [line], contract_signatures: [sig], commission_splits: [stampA], commission_settlement_payments: payments }, TB, deletedA))
    sdWorld(null, [])
    const g0 = await drive(() => SL.loadSettlementGraph(G.__MN2.mem, { brokerageId: B1, transactionId: D, today: "2026-12-23" }))
    const edge = ((g0.r?.graph?.edges ?? []) as Row[]).find((e) => e.leg === "brokerage_to_team")
    check("SETUP while team A stands, the deal's line routes through team A (brokerage → team A → agent)", g0.r?.ok === true && !!edge && String(edge.key).includes(TA), J({ ok: g0.r?.ok, error: g0.r?.error, edges: (g0.r?.graph?.edges ?? []).map((e: Row) => e.key) }))
    const PAY = id()
    const payment: Row = { id: PAY, brokerage_id: B1, transaction_id: D, edge_key: String(edge?.key ?? ""), leg: "brokerage_to_team", payer_type: "brokerage", payer_id: B1, payee_type: "team", payee_id: TA, team_id: TA, method: "check", amount_cents: 800_000, paid_on: "2026-05-20", reference: "chk-1", proof_url: null, verification_status: "attested", entry_type: "payment", reverses_payment_id: null, origin: "external_attested", idempotency_key: `settle:${id()}`, routing: g0.r?.graph?.routing ?? {}, obligation_keys: [], note: null, recorded_by: U_OWN, recorded_at: "2026-05-20T12:00:00.000Z" }
    sdWorld("2026-09-01T00:00:00.000Z", [payment])
    const held = await drive(() => SL.loadSettlementGraph(G.__MN2.mem, { brokerageId: B1, transactionId: D, today: "2026-12-23" }))
    check("P1-1 POSITIVE (RED AT BASE) team A was soft-deleted after the payment: the graph is held by name, says it was deleted, names WHO decides (the brokerage's finance admin) and that a recorded payment can still be reversed",
      held.r?.ok === false && /team_of_record_hold/.test(String(held.r?.error)) && /deleted/.test(String(held.r?.error)) && /finance admin decides/.test(String(held.r?.error)) && /can still be reversed/.test(String(held.r?.error)), J({ error: held.r?.error }))
    const actor = { userId: U_OWN, brokerageId: B1, agentId: null, ledTeamIds: [] as string[], financeAdmin: true, userType: "broker_owner", isTenantPrincipal: true }
    const rev = await drive(() => SL.reverseSettlementPayment(G.__MN2.mem, actor, { transactionId: D, paymentId: PAY, reason: "the check was voided by the bank", today: "2026-12-23" }))
    const reversals = T("commission_settlement_payments").filter((p) => p.entry_type === "reversal" && p.reverses_payment_id === PAY)
    check("P1-1 NEGATIVE (RED AT BASE) the hold does NOT block reversing the payment already recorded: one reversal row, following the routing frozen at the first payment (said in its findings), under one FINANCIAL receipt",
      rev.r?.ok === true && reversals.length === 1 && Number(reversals[0].amount_cents) === -800_000 && ((rev.r?.findings ?? []) as string[]).some((f) => /frozen at the first payment/.test(f))
        && T("agent_action_ledger").some((r) => r.action === "finance.settlement_payment.reverse" && r.status === "executed"),
      J({ rev: rev.r ?? rev.threw, reversals: reversals.length }))
    sdWorld("2026-09-01T00:00:00.000Z", [])
    const noPay = await drive(() => SL.reverseSettlementPayment(G.__MN2.mem, actor, { transactionId: D, paymentId: id(), reason: "nothing was ever paid", today: "2026-12-23" }))
    check("P1-1 POSITIVE CONTROL (both trees) with NO payment recorded there is no frozen routing: the reversal door is still refused by the hold (the bypass is for money already moved, nothing else)",
      noPay.r?.ok === false && /team_of_record_hold/.test(String(noPay.r?.error)), J({ r: noPay.r }))
  }

  // ════ P2-2 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P2-2 — an AI ISA naming counts only from the seat's OWN brokerage (both directions)")
  const AUTH = await load("lib/kernel/approval-authority.ts")
  const refusal = typeof AUTH.machineDeciderRefusal === "function" ? AUTH.machineDeciderRefusal : null
  check("[load] machineDeciderRefusal and machineDeciderRefusalForSession load", !!refusal && typeof AUTH.machineDeciderRefusalForSession === "function")
  if (refusal) {
    const nWorld = () => mk({
      brokerages: [{ id: B1, name: "One", ai_isa_system_user_id: U_X2 }, { id: B2, name: "Two", ai_isa_system_user_id: U_P1 }, { id: B3, name: "Three", ai_isa_system_user_id: U_N3 }],
      users: [
        { id: U_P1, brokerage_id: B1, user_type: "broker", platform_role: null }, { id: U_X2, brokerage_id: B2, user_type: "broker", platform_role: null },
        { id: U_N3, brokerage_id: B3, user_type: "broker", platform_role: null }, { id: U_MBRK, brokerage_id: B1, user_type: "broker", platform_role: "ai_isa_system" },
      ],
      brokerage_settings: [], agent_action_ledger: [],
    })
    nWorld()
    const v = { p1: await quiet(() => refusal(G.__MN2.mem, U_P1)), x2: await quiet(() => refusal(G.__MN2.mem, U_X2)), n3: await quiet(() => refusal(G.__MN2.mem, U_N3)), mbrk: await quiet(() => refusal(G.__MN2.mem, U_MBRK)) }
    check("P2-2 NEGATIVE (RED AT BASE) direction 1: tenant One names tenant Two's broker as ITS AI ISA — that broker is still a person at every door (null)", v.x2 === null, J(v))
    check("P2-2 NEGATIVE (RED AT BASE) direction 2: tenant Two names tenant One's broker — tenant One's broker is still a person (null)", v.p1 === null, J(v))
    check("P2-2 POSITIVE tenant Three names its OWN broker seat: refused as an AI seat; a non-human platform role is refused wherever it sits (control)",
      typeof v.n3 === "string" && /AI seat/.test(String(v.n3)) && typeof v.mbrk === "string" && /AI seat/.test(String(v.mbrk)), J(v))
    const signer = typeof AUTH.standingPolicySignerPermitted === "function" ? AUTH.standingPolicySignerPermitted : null
    nWorld()
    const sP1 = signer ? await quiet(() => signer(G.__MN2.mem, B1, U_P1)) : null
    const sN3 = signer ? await quiet(() => signer(G.__MN2.mem, B3, U_N3)) : null
    check("P2-2 NEGATIVE (RED AT BASE) the signer door too: tenant One's broker, named by tenant Two, is not refused as a machine (any refusal is the seat's own rule, never 'AI seat'); tenant Three's own named seat is",
      !!signer && !/AI seat/.test(String((sP1 as Row | null)?.reason ?? "")) && (sN3 as Row | null)?.ok === false && /AI seat/.test(String((sN3 as Row | null)?.reason)), J({ sP1, sN3 }))
    const finSrc = stripComments(src("app/actions/financials.ts"))
    const UNPINNED = /\.eq\(\s*["']ai_isa_system_user_id["']\s*,\s*userId\s*\)/
    const copies = walk(["app", "lib"]).filter((f) => f !== "lib/kernel/approval-authority.ts" && UNPINNED.test(blankComments(src(f))))
    check("P2-2 (RED AT BASE) ONE machine rule: the export doors' copy (app/actions/financials.ts machineSeatRefused) asks machineDeciderRefusal, and no other file reads the naming unpinned",
      /machineSeatRefused[\s\S]{0,400}machineDeciderRefusal\(/.test(finSrc) && copies.length === 0, J({ copies }))
    check("P2-2 POSITIVE CONTROL the copy finder sees a planted unpinned read", UNPINNED.test(`svc.from("brokerages").select("id").eq("ai_isa_system_user_id", userId).limit(1)`))
  }

  // ════ P2-3 — the census ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("P2-3 — every \"use server\" approve / decide door asks machineDeciderRefusal first (census over app/ and lib/)")
  {
    const EXEMPT: Record<string, string> = {
      "app/actions/buyer-search/conversational-search.ts#decideCriteriaChangeAction": "the BUYER's own decision on their own saved-search criteria, made on their portal — not an approval on the business's behalf",
    }
    const now = censusOf((f) => src(f), walk(["app", "lib"]))
    const missing = now.doors.filter((d) => !d.wired && !EXEMPT[`${d.file}#${d.name}`])
    console.log(`  · census: ${now.doors.length} approve/decide doors in ${now.files} "use server" files; wired ${now.doors.filter((d) => d.wired).length}; exempt ${Object.keys(EXEMPT).length}; arrow-function exports not covered: ${now.arrowExports}`)
    check("P2-3 (RED AT BASE) every approve* / decide* / mark*Approved export of a \"use server\" file calls machineDeciderRefusal(ForSession) — directly or through a same-file gate that does — except the named exemptions",
      now.doors.length >= 55 && missing.length === 0, J(missing.map((d) => `${d.file}#${d.name}`)))
    check("P2-3 the review's named doors are among the wired: approveDialBatchAction, decideContentApproval, markCommissionApprovedAction, approveTwin",
      ["approveDialBatchAction", "decideContentApproval", "markCommissionApprovedAction", "approveTwin"].every((n) => now.doors.some((d) => d.name === n && d.wired)), J(now.doors.filter((d) => ["approveDialBatchAction", "decideContentApproval", "markCommissionApprovedAction", "approveTwin"].includes(d.name))))
    check("P2-3 the census has no blind arrow-function form: no \"use server\" file exports an approve / decide door as `export const … = async`", now.arrowExports === 0, String(now.arrowExports))
    let baseLine = "base not measured (git unavailable)"
    try {
      const files = [...new Set(now.doors.map((d) => d.file))]
      const base = censusOf((f) => { try { return execFileSync("git", ["show", `${BASE_SHA}:${f}`], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }) } catch { return "" } }, files)
      const baseMissing = base.doors.filter((d) => !d.wired && !EXEMPT[`${d.file}#${d.name}`]).length
      baseLine = `base ${BASE_SHA}: ${base.doors.length} doors, ${baseMissing} missing the machine check; now: ${now.doors.length} doors, ${missing.length} missing`
    } catch { /* reported below */ }
    console.log(`  · ${baseLine}`)
    const planted = censusOf((f) => ({
      "p/a.ts": `"use server"\nexport async function approveThing(id: string) { const ctx = await gate(); return save(id) }\n`,
      "p/b.ts": `// a comment first\n"use server"\nasync function gateB() { const m = await machineDeciderRefusal(undefined, "u"); return m }\nexport async function decideThing() { await gateB(); return 1 }\n`,
      "p/c.ts": `"use server"\nexport async function approveOther() {\n  // machineDeciderRefusal(undefined, ctx.userId) — a tombstone is not a call site\n  return 1\n}\n`,
      "p/d.ts": `export async function approveNotAServerFile() { return 1 }\n`,
    } as Record<string, string>)[f] ?? "", ["p/a.ts", "p/b.ts", "p/c.ts", "p/d.ts"])
    const st = Object.fromEntries(planted.doors.map((d) => [d.name, d.wired]))
    check("P2-3 POSITIVE CONTROL the census flags a planted door with no check and a door whose only 'check' is a comment, admits one gated through a same-file helper, and ignores a file that is not \"use server\"",
      st.approveThing === false && st.approveOther === false && st.decideThing === true && !("approveNotAServerFile" in st), J(st))

    // Driven: the review's doors refuse a MACHINE session before they read anything; a person gets past the machine check.
    const doors: Array<[string, string, (m: any) => Promise<any>]> = [
      ["app/actions/voice-dial-batch.ts", "approveDialBatchAction", (m) => m.approveDialBatchAction(id())],
      ["app/actions/content-approval-workflow.ts", "decideContentApproval", (m) => m.decideContentApproval({ activityId: id(), decision: "approved" })],
      ["app/actions/financial-kernel.ts", "markCommissionApprovedAction", (m) => m.markCommissionApprovedAction({ commissionId: id() })],
      ["app/actions/twin-studio.ts", "approveTwin", (m) => m.approveTwin(id())],
    ]
    const rows: string[] = []
    let machinesRefused = true, peoplePass = true
    for (const [file, name, call] of doors) {
      const mod = await load(file)
      if (typeof mod[name] !== "function") { rows.push(`${name}: NOT LOADED`); machinesRefused = false; peoplePass = false; continue }
      mk({ brokerages: [{ id: B1, name: "One", ai_isa_system_user_id: null }], users: [{ id: U_MBRK, brokerage_id: B1, user_type: "broker", platform_role: "ai_isa_system" }, { id: U_OWN, brokerage_id: B1, user_type: "broker_owner", platform_role: null }] })
      seat(U_MBRK, B1, "broker")
      const mx = await drive(() => call(mod))
      const mErr = String(mx.r?.error ?? mx.r?.reason ?? mx.threw ?? "")
      const writes = (G.__MN2.mem as MemClient).writes.length
      seat(U_OWN, B1, "broker_owner")
      const px = await drive(() => call(mod))
      const pErr = String(px.r?.error ?? px.r?.reason ?? px.threw ?? "")
      rows.push(`${name}: machine=${mErr.slice(0, 60)} | person=${pErr.slice(0, 50) || "ok"}`)
      if (!/AI seat/.test(mErr) || writes !== 0) machinesRefused = false
      if (/AI seat/.test(pErr)) peoplePass = false
    }
    check("P2-3 NEGATIVE (RED AT BASE) a MACHINE session (a broker seat carrying the AI ISA's platform role) is refused as an AI seat at approveDialBatchAction, decideContentApproval, markCommissionApprovedAction and approveTwin — before any write",
      machinesRefused, J(rows))
    check("P2-3 POSITIVE the same four doors let a person (the owner) past the machine check — whatever the door's own checks then answer, it is not the AI-seat refusal", peoplePass, J(rows))
    // The session form of the check fails CLOSED: an unreadable session refuses; a seat that cannot be checked refuses; only a
    // session that cleanly reads as signed out answers null (the door's own sign-in gate then refuses in its own words).
    if (typeof AUTH.machineDeciderRefusalForSession === "function") {
      mk({ users: [{ id: U_OWN, brokerage_id: B1, user_type: "broker_owner", platform_role: null }], brokerages: [{ id: B1, ai_isa_system_user_id: null }] })
      G.__MN2.ctx = "THROW"
      const unreadable = await quiet(() => AUTH.machineDeciderRefusalForSession())
      G.__MN2.ctx = null
      const signedOut = await quiet(() => AUTH.machineDeciderRefusalForSession())
      seat(U_OWN, B1, "broker_owner")
      const person = await quiet(() => AUTH.machineDeciderRefusalForSession())
      const m = G.__MN2.mem as any
      const keep = m.from
      m.from = () => { throw new Error("SIMULATED: the users read is refused") }
      const unchecked = await quiet(() => AUTH.machineDeciderRefusalForSession())
      m.from = keep
      check("P2-3 NEGATIVE the session form fails CLOSED: a session no reader can read refuses ('could not be read'); a seat whose check cannot run refuses ('could not be checked') — never 'no session'",
        /could not be read/.test(String(unreadable)) && /could not be checked/.test(String(unchecked)), J({ unreadable, unchecked }))
      check("P2-3 POSITIVE a person's session answers null, and a cleanly signed-out session answers null (the door's own gate refuses it)", person === null && signedOut === null, J({ person, signedOut }))
    }
    const fk = stripComments(src("app/actions/financial-kernel.ts"))
    check("P2-3 (RED AT BASE) the commission approval records the SESSION's seat as approver — a body-supplied approvedBy is ignored (it could have named a machine past the check)",
      /approvedBy:\s*ctx\.userId,\s*ctx\s*\}/.test(fk) && !/input\.approvedBy\s*\?\?/.test(fk), "")
  }

  // ════ P2-5 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P2-5 — a tenantless Stripe vendor event that only TAKES AWAY is applied to the profile its Stripe ids name; a reinstatement stays held")
  const sv = await load("app/api/webhooks/stripe/vendor/route.ts")
  if (typeof sv.POST === "function") {
    const PROFILE = id(), SEAT = id(), EVT = `evt_mn2_${id().slice(0, 8)}`
    const vm = (seatTenant: string | null, prof: Row = {}, opts: Record<string, unknown> = {}) => mk({
      vendor_marketplace_profiles: [{ id: PROFILE, user_id: SEAT, status: "approved", subscription_status: "active", stripe_customer_id: "cus_mn2", stripe_subscription_id: "sub_mn2", subscription_tier: "pro", ...prof }],
      users: [{ id: SEAT, brokerage_id: seatTenant, user_type: "vendor" }], vendor_payouts: [],
    }, opts)
    const post = () => new Request(`${APP_URL}/api/webhooks/stripe/vendor`, { method: "POST", headers: { "stripe-signature": "SIMULATED" }, body: "{}" }) as any
    const T0 = Math.floor(Date.now() / 1000)
    const ev = (eid: string, type: string, status: string | null, created = T0, obj: Row = {}) => ({ id: eid, type, created, data: { object: { id: "sub_mn2", customer: "cus_mn2", status, metadata: { vendor_profile_id: PROFILE }, ...obj } } })
    const prof = () => T("vendor_marketplace_profiles").find((r) => r.id === PROFILE)
    const profWrites = () => (G.__MN2.mem as MemClient).writes.filter((w) => w.table === "vendor_marketplace_profiles" && w.op === "update" && w.matched > 0).length
    const heals = (eid: string) => T("self_heal_events").filter((h) => h.subject === `stripe_vendor:${eid}`)
    const letters = (eid: string) => T("ingress_dead_letters").filter((l) => l.external_ref === eid)

    vm(null)
    G.__MN2.stripeEvent = ev(EVT, "customer.subscription.deleted", "canceled")
    const s1 = await drive(() => sv.POST(post()))
    check("P2-5 POSITIVE (RED AT BASE) a CANCELLATION for a vendor seat with NO tenant, on the profile its Stripe ids name: APPLIED — 200, canceled + suspended, exactly one status write, not parked",
      s1.r?.status === 200 && prof()?.subscription_status === "canceled" && prof()?.status === "suspended" && profWrites() === 1 && letters(EVT).length === 0, J({ status: s1.r?.status, body: s1.body, profile: prof(), writes: profWrites() }))
    const h = heals(EVT)
    check("P2-5 POSITIVE (RED AT BASE) …and it is RECORDED on the tenantless self-heal ledger: one row, flow stripe_vendor_event_orphan, applied: true, direction restrictive, tied by the Stripe id, naming no_tenant_of_record (a person still gives the seat its brokerage) — no action-ledger row invented",
      h.length === 1 && h[0].brokerage_id == null && h[0].detail?.applied === true && h[0].detail?.direction === "restrictive" && /^stripe_(customer|subscription)_id$/.test(String(h[0].detail?.tied_by)) && /^no_tenant_of_record/.test(String(h[0].detail?.reason))
        && h[0].detail?.flow === "stripe_vendor_event_orphan" && T("agent_action_ledger").length === 0, J({ heals: h, ledger: T("agent_action_ledger").length }))
    const s2 = await drive(() => sv.POST(post()))
    check("P2-5 NEGATIVE the provider's REDELIVERY of the applied event writes nothing more — still one status write, one record", s2.r?.status === 200 && profWrites() === 1 && heals(EVT).length === 1, J({ status: s2.r?.status, writes: profWrites(), heals: heals(EVT).length }))
    G.__MN2.stripeEvent = ev(`${EVT}_old`, "invoice.payment_failed", null, T0 - 3600, { id: "in_mn2", subscription: "sub_mn2" })
    const s3 = await drive(() => sv.POST(post()))
    check("P2-5 NEGATIVE an OLDER restrictive event (a failed payment from before the cancellation) delivered after it is stale: nothing written, the vendor stays canceled",
      s3.r?.status === 200 && s3.body?.stale === true && prof()?.subscription_status === "canceled" && profWrites() === 1, J({ status: s3.r?.status, body: s3.body, profile: prof() }))
    // The permissive direction — the regression control the old pin protected: a reinstatement with no tenant is held.
    vm(null, { status: "suspended", subscription_status: "canceled" })
    G.__MN2.stripeEvent = ev(`${EVT}_up`, "customer.subscription.updated", "active")
    const s4 = await drive(() => sv.POST(post()))
    check("P2-5 NEGATIVE (both trees — the regression control) a REINSTATEMENT (subscription.updated active) for a seat with no tenant is still HELD: 500, parked, the vendor stays canceled + suspended, an escalated record with applied: false",
      s4.r?.status === 500 && prof()?.subscription_status === "canceled" && prof()?.status === "suspended" && profWrites() === 0 && letters(`${EVT}_up`).length === 1 && heals(`${EVT}_up`)[0]?.detail?.applied === false,
      J({ status: s4.r?.status, body: s4.body, profile: prof(), heals: heals(`${EVT}_up`) }))
    vm(null, { stripe_customer_id: "cus_someone_else", stripe_subscription_id: "sub_someone_else" })
    G.__MN2.stripeEvent = ev(`${EVT}_nt`, "customer.subscription.deleted", "canceled")
    const s5 = await drive(() => sv.POST(post()))
    check("P2-5 NEGATIVE a cancellation whose Stripe ids are NOT the ones recorded on the metadata-named profile is not applied: held (500), the reason says the ids do not tie, nothing written",
      s5.r?.status === 500 && profWrites() === 0 && prof()?.subscription_status === "active" && /not the one recorded on the profile/.test(String(s5.body?.error)), J({ status: s5.r?.status, body: s5.body }))
    vm(B1)
    G.__MN2.stripeEvent = ev(`${EVT}_t`, "customer.subscription.deleted", "canceled")
    const s6 = await drive(() => sv.POST(post()))
    check("P2-5 POSITIVE CONTROL (both trees) a seat WITH a tenant still applies through its action-ledger receipt (stripe_vendor:<event id>, executed), with no self-heal row",
      s6.r?.status === 200 && prof()?.subscription_status === "canceled" && T("agent_action_ledger").some((r) => r.idempotency_key === `stripe_vendor:${EVT}_t` && r.status === "executed") && T("self_heal_events").length === 0, J({ status: s6.r?.status, ledger: T("agent_action_ledger").map((r) => r.idempotency_key) }))
  } else check("[load] the vendor webhook route exports POST", false)

  // ════ P2-6 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P2-6 — the reconciler keeps a team-of-record hold's reason in its exception")
  {
    const R = await load("lib/finance/commission-leak-reaper.ts")
    if (typeof R.readClosedDealCommission === "function") {
      const D = id(), D2 = id(), TX = id()
      const deal = (tid: string) => ({ id: tid, brokerage_id: B1, agent_id: AG, stage: "CLOSED", status: "closed", close_date: "2026-12-18", contract_date: "2026-11-10", purchase_price: 400_000, commission_percentage: 2.5, property_address: `${tid.slice(0, 4)} Ridge Rd` })
      const comm = (tid: string) => ({ id: id(), brokerage_id: B1, transaction_id: tid, agent_id: AG, status: "approved", gross_commission: 10_000, agent_commission: 8_000, net_to_agent: 8_000, approved_at: "2026-12-19T00:00:00.000Z", approved_by: U_OWN, deposit_received_at: "2026-12-19T00:00:00.000Z", paid_at: null, close_date: "2026-12-18" })
      const ln = (tid: string) => ({ id: id(), brokerage_id: B1, transaction_id: tid, distribution_type: "agent", agent_id: AG, team_id: null, referral_partner_id: null, calculated_amount: 8000, status: "pending", entry_type: null, adjusts_distribution_id: null, paid_at: null, team_line_role: null })
      mk(world({
        transactions: [deal(D), deal(D2)], agent_commissions: [comm(D), comm(D2)], commission_distributions: [ln(D), ln(D2)],
        commission_splits: [{ id: id(), brokerage_id: B1, transaction_id: D, agent_id: AG, metadata: { team_id: TX } }],
        closing_disclosure_agreement: [], referrals: [], commission_adjustments: [], transaction_documents: [], transaction_coordinators: [],
        // The reconciler reads the settlement graph only for a deal whose ledger carries money: one attested payment on each deal.
        commission_settlement_payments: [D, D2].map((tid) => ({ id: id(), brokerage_id: B1, transaction_id: tid, edge_key: `brokerage>agent:${AG}:${tid.slice(0, 4)}`, leg: "brokerage_to_payee", payer_type: "brokerage", payer_id: B1, payee_type: "agent", payee_id: AG, amount_cents: 100_000, entry_type: "payment", reverses_payment_id: null, routing: {}, paid_on: "2026-12-20", verification_status: "attested", recorded_at: "2026-12-20T12:00:00.000Z" })),
      }, null))
      const NOW = new Date("2026-12-23T12:00:00.000Z")
      const v = await drive(() => R.readClosedDealCommission(G.__MN2.mem, B1, D, NOW))
      const findings = J(v.r?.verdict?.findings ?? v.r)
      check("P2-6 NEGATIVE (RED AT BASE) a closed deal whose settlement graph is HELD on its team of record: the exception is facts_unreadable AND carries the hold's reason (which team, why) — not only 'the deal's settlement graph'",
        v.r?.verdict?.verdict === "exception" && /facts_unreadable/.test(findings) && /held on its team of record/.test(findings) && findings.includes(TX) && /not a team of this brokerage/.test(findings), findings.slice(0, 600))
      const v2 = await drive(() => R.readClosedDealCommission(G.__MN2.mem, B1, D2, NOW))
      check("P2-6 POSITIVE CONTROL (both trees) the same world's deal with no hold reads its settlement graph — no 'held on its team of record' text", !!v2.r?.verdict && !/held on its team of record/.test(J(v2.r?.verdict?.findings ?? [])), J(v2.r?.verdict?.findings ?? v2.threw))
    } else check("[load] lib/finance/commission-leak-reaper.ts exports readClosedDealCommission", false)
  }

  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  if (failed) { console.log("FAILED:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(`
BLIND SPOTS (published beside the numbers):
  · P2-3's census covers approve* / decide* / mark*Approved exports of "use server" files written as \`export async function\`; reject*
    doors, re-exports (\`export { x as approveY }\`) and non-"use server" approval paths (cron, webhooks) are not in it. A door counts as
    wired when its body — comments stripped — calls the check or a same-file function that does; WHERE in the body is not judged
    (the wiring here puts it first). Four doors are driven; the rest are read.
  · P0-1 settles an open row only by the first calculation or the current team's own dates; any other evidence (an HR record, a
    signed agreement's dates) is not read — such a deal is held for a person.
  · P1-1's reversal bypass needs a payment row carrying the routing frozen at the first payment; a legacy payment with empty routing
    stays held (the hold still names the finance admin).
  · P2-5 applies restrictive events only when the profile's own stripe_customer_id or stripe_subscription_id equals the event's;
    a profile that records neither is held as before. Its ordering is read from the self-heal ledger's applied rows only.
  · The live database is not driven here (code-simulated tier).`)
  console.log(failed ? "WAVE159_MN2_FAIL" : "WAVE159_MN2_PASS")
  process.exit(failed ? 1 : 0)
}

/** Every .ts / .tsx file under the given roots (relative to ROOT), skipping node_modules and dot-directories. */
function walk(roots: string[]): string[] {
  const out: string[] = []
  const go = (dir: string) => {
    const abs = join(ROOT, dir)
    if (!existsSync(abs)) return
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue
      const rel = join(dir, e.name)
      if (e.isDirectory()) go(rel)
      else if (/\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(relative(ROOT, join(ROOT, rel)))
    }
  }
  for (const r of roots) go(r)
  return out
}

/** The P2-3 census: every approve / decide / mark*Approved export of a "use server" file, and whether it asks the machine check. */
function censusOf(read: (f: string) => string, files: string[]): { files: number; doors: Array<{ file: string; name: string; wired: boolean }>; arrowExports: number } {
  const CALL = /\bmachineDeciderRefusal(?:ForSession)?\s*\(/
  const doors: Array<{ file: string; name: string; wired: boolean }> = []
  let serverFiles = 0, arrowExports = 0
  for (const f of files) {
    const raw = read(f)
    if (!raw || !/use server/.test(raw)) continue
    let code: string
    try { code = blankComments(raw) } catch { code = raw }
    const first = code.replace(/^\s+/, "")
    if (!/^["']use server["']/.test(first)) continue
    serverFiles++
    let noStr: string
    try { noStr = blankStrings(code) } catch { noStr = code }
    arrowExports += (noStr.match(/^export const (?:approve|decide|mark\w*Approved)\w*\s*=\s*async\b/gm) ?? []).length
    const bodyOf = (at: number): string => {
      const open = noStr.indexOf("{", noStr.indexOf(")", at))
      // the body opens at the first "{" after the signature whose preceding text closes every bracket
      let i = at, depthP = 0, start = -1
      for (; i < noStr.length; i++) {
        const ch = noStr[i]
        if (ch === "(") depthP++
        else if (ch === ")") depthP--
        else if (ch === "{" && depthP === 0) {
          const before = noStr.slice(at, i).replace(/=>/g, "")
          const angle = (before.match(/</g) ?? []).length - (before.match(/>/g) ?? []).length
          const braces = (before.match(/\{/g) ?? []).length - (before.match(/\}/g) ?? []).length
          if (angle === 0 && braces === 0 && /\)\s*(?::[\s\S]*)?$/.test(before)) { start = i; break }
        }
      }
      if (start < 0) start = open
      let depth = 0
      for (let j = start; j < noStr.length; j++) {
        if (noStr[j] === "{") depth++
        else if (noStr[j] === "}") { depth--; if (depth === 0) return code.slice(start, j + 1) }
      }
      return code.slice(start)
    }
    const helpers = new Map<string, string>()
    for (const m of noStr.matchAll(/^(?:export\s+)?async\s+function\s+(\w+)\s*\(|^(?:export\s+)?function\s+(\w+)\s*\(/gm)) {
      const nm = m[1] ?? m[2]
      if (nm) helpers.set(nm, bodyOf(m.index ?? 0))
    }
    const callsCheck = (body: string, seen: Set<string>, depth: number): boolean => {
      if (CALL.test(body)) return true
      if (depth >= 3) return false
      for (const [nm, hb] of helpers) {
        if (seen.has(nm)) continue
        if (new RegExp(`\\b${nm}\\s*\\(`).test(body)) { seen.add(nm); if (callsCheck(hb, seen, depth + 1)) return true }
      }
      return false
    }
    for (const m of noStr.matchAll(/^export async function ((?:approve|decide|mark\w*Approved)\w*)\s*\(/gm)) {
      const body = bodyOf(m.index ?? 0)
      doors.push({ file: f, name: m[1], wired: callsCheck(body, new Set([m[1]]), 0) })
    }
  }
  return { files: serverFiles, doors, arrowExports }
}

main().catch((e) => { console.error(e); console.log("WAVE159_MN2_FAIL"); process.exit(1) })
