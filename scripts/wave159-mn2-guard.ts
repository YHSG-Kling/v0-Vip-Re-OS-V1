#!/usr/bin/env tsx
/**
 * scripts/wave159-mn2-guard.ts — WAVE 159 · DEC 23 · ROUND B · LANE MN2 (money and authority), on independent review A of lane MN:
 *   P0-1  an open-ended dated membership naming a team the agent has LEFT never out-ranks the agent's team today — held by name
 *         unless another record (the first calculation; the current team's own dates — withdrawn by MN3 P1-2) settles it;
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
 * LANE MN2b, on independent review B of lane MN2 (assertions prefixed "MN2b"; red at base = f6d8cc5a2, the integration head):
 *   P0-1  an ENDED dated row naming a team the agent has left is held like an open one unless a record settles it — the stale row
 *         the Remove button, moveSeatToTeam's next move or m1510 ends TODAY never pays the old team for a deal after the move
 *         (driven through removeTeamMember and moveSeatToTeam); settled by the first recorded team move off that team or by a
 *         person's dates (correctTeamMembershipDates' receipt);
 *   P1-1  the current team's dates settle only when EVERY current-team row begins after the deal (withdrawn by MN3 P1-2: they
 *         settle nothing now — a roster row's start is the day it was typed);
 *   P1-2  the date door refuses an overlap of two of the agent's rows on one team and runs addTeamMember's cap on a re-activation;
 *         two rows in force on one team hold the deal (a split is never paid twice);
 *   P1-4 / P2-1  one ordering read for the vendor's Stripe events (receipts AND applied self-heal rows), both directions;
 *   P2-2  a restrictive event for a superseded subscription is held by name;
 *   P2-3  approveCampaignPlayAction returns the refusal's reason;
 *   P2-4  the date door names the already-calculated deals the re-dating changes; a paid deal keeps its frozen routing.
 * (P1-3, the machine release's own receipt key and the cap counted by claim / settle, is driven in test:wave159-qa, MN2b P1-3.)
 * LANE MN3, on independent review FIX2 of lane MN2b (assertions prefixed "MN3"; red at base = 761ff4040, the integration head):
 *   P1-1  the machine release's key names the GRANT (agent-client-messages.ts releaseClientMessageAsMachine): a release held under
 *         grant A and retried after A was replaced by grant B is a new claim under B — B's daily cap counts it and its receipt names B;
 *   P1-2  the recorded moves are read FIRST; a roster row's dates never settle a stale row (a row's start is the day it was typed);
 *         a recorded move off another team, or into another team before the deal, holds by name; only a person's dates override
 *         that; the first calculation and the first recorded move off the old team still settle (supersedes MN2b P1-1 / MN2 P0-1's
 *         "current team's own dates" — both pins moved, their regression control is "MN3 P1-2 POSITIVE … the move off team A");
 *   P2-6  a date receipt settles only what it changed: a start-only re-save settles nothing; an open end a person set or confirmed
 *         speaks for deals up to that day; both dates re-saved unchanged is an explicit confirmation of both;
 *   P2-8  the date door pages EVERY calculation row of the agent (agreement-terms.ts agentCalculatedDealIds), so it never answers
 *         "no deal changes team" over a deal it never read; a partial answer counts what it left out.
 *   EXPORT (owner ruling 26, "team leads can export their teams' numbers only"): app/actions/financials.ts exportCommissionsCSV
 *         admits a seat that leads a team (teams.team_lead_id) for the deals the payout's resolver (resolveTeamOfRecord) credits to
 *         a team it leads — never by the agent's team today; a held deal is left out and counted; no brokerage column; every other
 *         answer is the one "Forbidden" (another team's agent, another tenant, a colleague, a refused roster read).
 *
 * DRIVES THE REAL exported code over scripts/in-memory-supabase.ts, loaded from W159MN2_ROOT (default: this tree). SIMULATED: the
 * session (getAgentContext returns the fixture's seat), the Stripe signature check (returns the event), notifications and the
 * kernel event emitter. No live database, no provider call, no money moved. Evidence tier: code-simulated.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-mn2-guard.ts
 * Red at base:  restore the product files from 1737a8a5f (git show 1737a8a5f:<file> > <file>), run, restore. The census also
 *               measures the base tree itself from git (no checkout needed). MN2b: the same, from f6d8cc5a2. MN3: from 761ff4040.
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
G.__MN2 = { mem: null as MemClient | null, ctx: null as Record<string, unknown> | null, stripeEvent: null as any, sends: [] as Array<Record<string, unknown>> }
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
  // MN3 P1-1: the AI ISA's release reaches the ONE sender; the provider hop is counted here, never made (no send, no network).
  "lib/providers/dispatch.ts": `export async function dispatchEmail(p){ ${S}.sends.push({ channel: 'email', ...p }); return { success: true, providerKey: 'fixture', messageId: 'fixture-' + ${S}.sends.length } }; export async function dispatchSms(p){ ${S}.sends.push({ channel: 'sms', ...p }); return { success: true, providerKey: 'fixture', messageId: 'fixture-' + ${S}.sends.length } }`,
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
    // PIN MOVED (lane MN3 — review FIX2 P1-2 supersedes it): "the current team's own dated row begins after the deal, so team A is
    // paid" read a roster row's START as the day the agent joined. It is the day the row was TYPED (moveSeatToTeam writes no roster
    // row; addTeamMember stamps today), so the same world now HOLDS by name. The REGRESSION CONTROL is the same rows WITH the move
    // off team A on record — paid to team A — asserted as "MN3 P1-2 POSITIVE … the move off team A on record" below.
    const s1 = await run08(world({ team_members: [openA, dated(TB, MOVED_ON, null)] }), id(), CLOSED_ON)
    check("P0-1 NEGATIVE (pin moved, MN3) the current team's OWN dated row begins after the deal and nothing else is on record: a roster row's start is the day it was typed, not the day the agent joined — held by name, team A is not paid on dates alone",
      !!s1.threw && HOLD.test(s1.threw) && s1.threw.includes(TA) && /the day it was typed/.test(s1.threw) && paidTo(s1.r) === null, J({ threw: s1.threw, paid: paidTo(s1.r), tor: s1.r?.teamOfRecord }))
    const D3 = id()
    const calcA = { id: id(), brokerage_id: B1, transaction_id: D3, agent_id: AG, calculated_at: "2026-05-16T10:00:00.000Z", engine_inputs: { team_of_record: { team_id: TA, source: "current_team", findings: [] } } }
    const s2 = await run08(world({ team_members: [openA], commission_calculations: [calcA] }), D3, CLOSED_ON)
    check("P0-1 POSITIVE the deal's FIRST calculation priced it with team A: the open row is confirmed — team A is paid",
      !s2.threw && J(paidTo(s2.r)) === J({ team: TA, dollars: 1000 }) && ((s2.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => /confirmed by the deal's first calculation/.test(f)), J({ threw: s2.threw, paid: paidTo(s2.r) }))
    const s3 = await run08(world({ team_members: [openA] }, TA), id(), AFTER_MOVE)
    check("P0-1 POSITIVE CONTROL (both trees) an agent still ON team A with an open A row: no hold — team A is paid (only a row naming a team the agent LEFT is questioned)",
      !s3.threw && J(paidTo(s3.r)) === J({ team: TA, dollars: 1000 }), J({ threw: s3.threw, paid: paidTo(s3.r) }))
    // PIN MOVED (lane MN2b — review B P0-1 supersedes it): "a CLOSED dated A row still decides its deal" was true of ANY end date,
    // which is exactly the hole — the Remove button, moveSeatToTeam's next move and m1510 end a stale row TODAY. A closed row now
    // decides its deal when a record says the end is the day the agent left: here, the move OFF team A recorded on the end date
    // (lib/kernel/tenant-creation.ts moveSeatToTeam's team.member.move receipt). The REGRESSION CONTROL is the same row with no
    // record — held — asserted as "MN2b P0-1 NEGATIVE … no record at all (the m1510 shape)" below.
    const endedA = dated(TA, "2026-01-01", "2026-06-30")
    const moveOffA = { id: id(), brokerage_id: B1, action: "team.member.move", actor_type: "user", actor_user_id: U_OWN, subject_type: "user", subject_id: U_AG, status: "executed", attempts: 1, idempotency_key: null, detail: { via: "mn2_guard", from_team_id: TA, to_team_id: TB, roster_rows_to_end: [endedA.id] }, created_at: "2026-06-30T15:00:00.000Z" }
    const s4 = await run08(world({ team_members: [endedA], agent_action_ledger: [moveOffA] }), id(), CLOSED_ON)
    check("P0-1 POSITIVE CONTROL (pin moved, MN2b) a CLOSED dated A row ended BY the recorded move off team A still decides its deal: team A is paid, and the record says why",
      !s4.threw && J(paidTo(s4.r)) === J({ team: TA, dollars: 1000 }) && ((s4.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => /first recorded team move after the deal, off team/.test(f)), J({ threw: s4.threw, paid: paidTo(s4.r), tor: s4.r?.teamOfRecord }))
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
    // The correction's receipt travels with the rows (MN2b): a person's dates are the record resolveTeamOfRecord reads for a row
    // whose team the agent has since left — the world below is the same database, not a fresh one without its ledger.
    const t = (G.__MN2.mem as MemClient).tables
    const carried = () => ({ team_members: t.team_members.filter((r) => r.brokerage_id === B1), agent_action_ledger: t.agent_action_ledger.slice() })
    const after1 = await run08(world(carried()), id(), CLOSED_ON)
    const after2 = await run08(world(carried()), id(), AFTER_MOVE)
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

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // MN2b — independent review B of lane MN2 (wave 159 Dec 23 round B). Red at base = f6d8cc5a2 (the integration head MN2 merged into).
  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  const TC3 = id(), UL_C = id()
  const teamsABC = (): Row[] => [...teams(), { id: TC3, brokerage_id: B1, name: "Team C", team_lead_id: UL_C, team_split_type: "percent", team_split_percent: 30, team_split_value: null, terms_effective_date: "2025-01-01", cap_amount: null, deleted_at: null, location_id: null }]
  const TODAY = new Date().toISOString().slice(0, 10)
  const findingsOf = (r: any) => ((r?.teamOfRecord?.findings ?? []) as string[])

  section("MN2b P0-1 — a stale row ENDED after the agent left (Remove, the next move, m1510) never pays the old team for a deal after the move")
  {
    // (a) THE REMOVE BUTTON — the reviewer's scenario, driven through the real door: the agent moved A → B before 43ec87b58 (the A
    //     row was never ended); the finance admin clicks Remove on the A row, so effective_to = TODAY, long after the move.
    const TMA2 = await load("app/actions/admin/team-members.ts")
    const legacyA = (): Row => ({ ...dated(TA, "2026-01-01", null), id: "tm-legacy-a" })
    mk(world({ team_members: [legacyA()] })); seat(U_OWN, B1, "broker_owner")
    const removed = typeof TMA2.removeTeamMember === "function" ? await drive(() => TMA2.removeTeamMember("tm-legacy-a")) : { r: null, body: null, threw: "removeTeamMember absent" }
    const afterRemove = (G.__MN2.mem as MemClient).tables
    const rowA = afterRemove.team_members.find((r) => r.id === "tm-legacy-a")
    check("MN2b P0-1 SETUP the Remove button ends the stale A row TODAY (is_active false, effective_to today) — the end date the review named",
      removed.r?.ok === true && rowA?.is_active === false && rowA?.effective_to === TODAY, J({ removed: removed.r ?? removed.threw, row: rowA }))
    const keep = () => ({ team_members: afterRemove.team_members.slice(), agent_action_ledger: afterRemove.agent_action_ledger.slice() })
    const rm1 = await run08(world(keep()), id(), AFTER_MOVE)
    check("MN2b P0-1 NEGATIVE (RED AT BASE) after Remove, a deal dated AFTER the move (no stamp): the FINAL is held by name — the A row 'ends on' today, the agent is on team B, nobody records them still on A — team A is never paid",
      !!rm1.threw && HOLD.test(rm1.threw) && rm1.threw.includes(TA) && rm1.threw.includes(TB) && /ends on/.test(rm1.threw) && rm1.threw.includes(TODAY) && DOOR_RX.test(rm1.threw), J({ threw: rm1.threw, paid: paidTo(rm1.r) }))
    mk(world({ ...keep(), transactions: [{ id: "deal-rm", brokerage_id: B1, agent_id: AG, stage: "CLOSED", status: "closed", close_date: AFTER_MOVE, contract_date: AFTER_MOVE }], commission_distributions: [{ id: id(), brokerage_id: B1, transaction_id: "deal-rm", distribution_type: "agent", agent_id: AG, team_id: null, referral_partner_id: null, calculated_amount: 8000, status: "pending", entry_type: null, adjusts_distribution_id: null, paid_at: null, team_line_role: null }] }))
    const grm = await drive(() => SL.loadSettlementGraph(G.__MN2.mem, { brokerageId: B1, transactionId: "deal-rm", today: TODAY }))
    check("MN2b P0-1 NEGATIVE (RED AT BASE) …and the PAYOUT route reads the same resolver: the settlement graph is refused by name (team_of_record_hold … ends on), never routed through team A",
      grm.r?.ok === false && /team_of_record_hold/.test(String(grm.r?.error)) && /ends on/.test(String(grm.r?.error)), J({ ok: grm.r?.ok, error: grm.r?.error, threw: grm.threw }))
    // (b) m1510's shape: the packet ends every stale row TODAY and writes no receipt — an ended row with no record at all.
    const m1510 = await run08(world({ team_members: [{ ...dated(TA, "2026-01-01", TODAY), is_active: false }] }), id(), AFTER_MOVE)
    check("MN2b P0-1 NEGATIVE (RED AT BASE; the regression control of the moved pin) the m1510 shape — the stale row ended today, no record at all: held by name, never paid to team A",
      !!m1510.threw && HOLD.test(m1510.threw) && /ends on/.test(m1510.threw), J({ threw: m1510.threw, paid: paidTo(m1510.r) }))
    // (c) THE NEXT MOVE — the form review A named: moveSeatToTeam B → C ends the stale A row TODAY, its receipt saying the agent
    //     left team B (users.team_id as it read), not team A. Driven through the real one team-move writer.
    const TCm = await load("lib/kernel/tenant-creation.ts")
    if (typeof TCm.moveSeatToTeam === "function") {
      mk({ ...world({ team_members: [legacyA()] }), teams: teamsABC(), organization_members: [] })
      const mv = await drive(() => TCm.moveSeatToTeam(G.__MN2.mem, { brokerageId: B1, userId: U_AG, toTeamId: TC3, actorUserId: U_OWN, via: "mn2b_guard" }))
      const mt = (G.__MN2.mem as MemClient).tables
      const ended = mt.team_members.find((r) => r.id === "tm-legacy-a")
      const receipt = mt.agent_action_ledger.find((r) => r.action === "team.member.move")
      check("MN2b P0-1 SETUP moveSeatToTeam B → C ends the stale A row TODAY and records the move off team B (from_team_id = B)",
        mv.r?.ok === true && ended?.is_active === false && ended?.effective_to === TODAY && (receipt?.detail as Row)?.from_team_id === TB && (receipt?.detail as Row)?.to_team_id === TC3, J({ mv: mv.r ?? mv.threw, ended, receipt: receipt?.detail }))
      const mvRun = await run08({ ...world({ team_members: mt.team_members.slice(), agent_action_ledger: mt.agent_action_ledger.slice() }, TC3), teams: teamsABC() }, id(), AFTER_MOVE)
      check("MN2b P0-1 NEGATIVE (RED AT BASE) after that next move, a deal dated after the agent left A: held by name — the hold says their first recorded move after the deal was off team B, not team A",
        !!mvRun.threw && HOLD.test(mvRun.threw) && /ends on/.test(mvRun.threw) && /first recorded team move after the deal was off team/.test(mvRun.threw) && mvRun.threw.includes(TB), J({ threw: mvRun.threw, paid: paidTo(mvRun.r) }))
      // THE LEGITIMATE MOVE — the positive: the agent is ON team A; moveSeatToTeam A → B ends the A row today, recording the move
      // off team A. A deal from before that move still pays team A.
      mk({ ...world({ team_members: [legacyA()] }, TA), users: users().map((u) => (u.id === U_AG ? { ...u, team_id: TA } : u)), organization_members: [] })
      const legit = await drive(() => TCm.moveSeatToTeam(G.__MN2.mem, { brokerageId: B1, userId: U_AG, toTeamId: TB, actorUserId: U_OWN, via: "mn2b_guard" }))
      const lt = (G.__MN2.mem as MemClient).tables
      const lRun = await run08(world({ team_members: lt.team_members.slice(), agent_action_ledger: lt.agent_action_ledger.slice() }), id(), CLOSED_ON)
      check("MN2b P0-1 POSITIVE the real move A → B (moveSeatToTeam, from_team_id = A) ends the A row today: a deal from before the move still pays team A, and the record says it was the move off team A",
        legit.r?.ok === true && !lRun.threw && J(paidTo(lRun.r)) === J({ team: TA, dollars: 1000 }) && findingsOf(lRun.r).some((f) => /first recorded team move after the deal, off team/.test(f)), J({ legit: legit.r ?? legit.threw, threw: lRun.threw, paid: paidTo(lRun.r), f: findingsOf(lRun.r) }))
    } else check("[load] lib/kernel/tenant-creation.ts exports moveSeatToTeam", false)
    // (d) THE PERSON SETTLES IT — the door the hold names: the finance admin re-dates the A row to the real move (2026-06-30).
    if (typeof TMA2.correctTeamMembershipDates === "function") {
      mk(world(keep())); seat(U_OWN, B1, "broker_owner")
      const fixed = await drive(() => TMA2.correctTeamMembershipDates({ memberId: "tm-legacy-a", effectiveFrom: "2026-01-01", effectiveTo: "2026-06-30", reason: "the agent moved to team B on July 1" }))
      const ft = (G.__MN2.mem as MemClient).tables
      const after = () => world({ team_members: ft.team_members.slice(), agent_action_ledger: ft.agent_action_ledger.slice() })
      const before1 = await run08(after(), id(), CLOSED_ON)
      const after1 = await run08(after(), id(), AFTER_MOVE)
      check("MN2b P0-1 POSITIVE after the finance admin re-dates the row (one FINANCIAL receipt), the deal from team A's period pays team A — the dates a person set — and the deal after the move pays team B",
        fixed.r?.ok === true && !before1.threw && J(paidTo(before1.r)) === J({ team: TA, dollars: 1000 }) && findingsOf(before1.r).some((f) => /dates a person set/.test(f)) && !after1.threw && J(paidTo(after1.r)) === J({ team: TB, dollars: 2000 }),
        J({ fixed: fixed.r ?? fixed.threw, b: before1.threw ?? paidTo(before1.r), a: after1.threw ?? paidTo(after1.r) }))
    }
    const still = await run08(world({ team_members: [{ ...dated(TA, "2026-01-01", TODAY), is_active: false }] }, TA), id(), AFTER_MOVE)
    check("MN2b P0-1 POSITIVE CONTROL (both trees) an ended A row for an agent STILL ON team A is not questioned — team A is paid (only a team the agent has LEFT is checked)",
      !still.threw && J(paidTo(still.r)) === J({ team: TA, dollars: 1000 }), J({ threw: still.threw, paid: paidTo(still.r) }))
    mk(world({ team_members: [{ ...dated(TA, "2026-01-01", TODAY), is_active: false }] }), { refuse: { agent_action_ledger: "SIMULATED: the ledger read is refused" } })
    const refusedEv = await drive(() => S08.applyTeamSplit(ctx08(id(), AFTER_MOVE), "final"))
    check("MN2b P0-1 NEGATIVE the evidence read fails CLOSED: a refused ledger read holds the deal by name ('could not be read'), never pays team A",
      !!refusedEv.threw && HOLD.test(refusedEv.threw) && /could not be read/.test(refusedEv.threw), J({ threw: refusedEv.threw, paid: paidTo(refusedEv.r) }))
  }

  section("MN2b P1-1 — the current team's dates settle an old row only when EVERY current-team row begins after the deal")
  {
    const r = await run08(world({ team_members: [dated(TA, "2026-01-01", null), dated(TB, "2025-01-01", "2025-12-31")] }), id(), CLOSED_ON)
    check("MN2b P1-1 NEGATIVE (RED AT BASE) the agent was on B (row ENDED before the deal), then A (open row), then moved back to B by an old writer: the ended B row settles nothing — held by name, team A is not paid on 'B's dates begin after the deal' (false)",
      !!r.threw && HOLD.test(r.threw) && r.threw.includes(TA) && !findingsOf(r.r).some((f) => /begin after the deal/.test(f)), J({ threw: r.threw, paid: paidTo(r.r), f: findingsOf(r.r) }))
    // PIN MOVED (lane MN3 — review FIX2 P1-2): the current team's dates no longer settle anything, even when EVERY row begins after
    // the deal. Regression control: "MN3 P1-2 POSITIVE … the move off team A on record" (same rows plus the receipt — paid to A).
    const p = await run08(world({ team_members: [dated(TA, "2026-01-01", null), dated(TB, MOVED_ON, null)] }), id(), CLOSED_ON)
    check("MN2b P1-1 NEGATIVE (pin moved, MN3) the current team's only row begins AFTER the deal: no longer settled — held by name, the finding names the typed start, team A is not paid",
      !!p.threw && HOLD.test(p.threw) && /the day it was typed/.test(p.threw) && paidTo(p.r) === null, J({ threw: p.threw, paid: paidTo(p.r) }))
    const mixed = await run08(world({ team_members: [dated(TA, "2026-01-01", null), dated(TB, "2025-01-01", "2025-12-31"), dated(TB, MOVED_ON, null)] }), id(), CLOSED_ON)
    check("MN2b P1-1 NEGATIVE (RED AT BASE) one current-team row after the deal and one ENDED before it: not EVERY row begins after — still held",
      !!mixed.threw && HOLD.test(mixed.threw), J({ threw: mixed.threw, paid: paidTo(mixed.r) }))
  }

  section("MN2b P1-2 — the date door never makes two of the agent's rows on one team overlap, re-activation runs addTeamMember's cap, the split is never paid twice")
  {
    const TMA3 = await load("app/actions/admin/team-members.ts")
    const rows2 = (): Row[] => [
      { ...dated(TA, "2025-01-01", "2025-06-30"), id: "tm-r1", split_percent: 10, is_active: false },
      { ...dated(TA, "2026-01-01", null), id: "tm-r2", split_percent: 10 },
    ]
    const tm = (rid: string) => T("team_members").find((r) => r.id === rid)
    const exec = () => T("agent_action_ledger").filter((r) => r.action === "team.member.correct_dates" && r.status === "executed").length
    if (typeof TMA3.correctTeamMembershipDates === "function") {
      const corr = (memberId: string, from: string, to: string | null) => drive(() => TMA3.correctTeamMembershipDates({ memberId, effectiveFrom: from, effectiveTo: to, reason: "re-dating the agent's membership" }))
      mk(world({ team_members: rows2() }, TA)); seat(U_OWN, B1, "broker_owner")
      const reopen = await corr("tm-r1", "2025-01-01", null)
      const backdate = await corr("tm-r2", "2025-03-01", null)
      check("MN2b P1-2 NEGATIVE (RED AT BASE) clearing the OLD row's end date, or moving the NEW row's start back over it, would make two rows of the agent on team A overlap: both refused by name ('overlap … paid twice'), nothing saved, no executed receipt",
        reopen.r?.ok === false && /overlap/.test(String(reopen.r?.error)) && /twice/.test(String(reopen.r?.error)) && backdate.r?.ok === false && /overlap/.test(String(backdate.r?.error))
          && tm("tm-r1")?.effective_to === "2025-06-30" && tm("tm-r2")?.effective_from === "2026-01-01" && exec() === 0, J({ reopen: reopen.r, backdate: backdate.r, r1: tm("tm-r1"), r2: tm("tm-r2") }))
      const fine = await corr("tm-r1", "2025-01-01", "2025-09-30")
      check("MN2b P1-2 POSITIVE re-dating the old row inside its own period (ends 2025-09-30, before the new row starts) is saved, with its receipt",
        fine.r?.ok === true && tm("tm-r1")?.effective_to === "2025-09-30" && exec() === 1, J({ fine: fine.r ?? fine.threw, r1: tm("tm-r1") }))
      // Re-activation runs the same cap check addTeamMember runs (validateTeamMember over agentFundedTotal): another agent already
      // takes 50% agent-funded on team A; re-opening a 60% row would total 110%.
      const AG2 = id()
      const capWorld = (pct: number) => mk({ ...world({ team_members: [{ ...dated(TA, "2025-01-01", "2025-06-30"), id: "tm-cap", split_percent: pct, is_active: false }, { id: id(), team_id: TA, agent_id: AG2, brokerage_id: B1, role: "member", split_percent: 50, source_of_funds: "agent", effective_from: "2025-01-01", effective_to: null, is_active: true }] }, TA), agents: [...world({}, TA).agents, { id: AG2, user_id: U_AGENT2, brokerage_id: B1, team_id: TA }] })
      capWorld(60); seat(U_OWN, B1, "broker_owner")
      const over = await corr("tm-cap", "2025-01-01", null)
      check("MN2b P1-2 NEGATIVE (RED AT BASE) re-activating an ended 60% agent-funded row on a team whose other agent-funded splits are 50%: refused with addTeamMember's own words ('would total 110%'), nothing saved",
        over.r?.ok === false && /110%/.test(String(over.r?.error)) && tm("tm-cap")?.is_active === false && tm("tm-cap")?.effective_to === "2025-06-30", J({ over: over.r, row: tm("tm-cap") }))
      capWorld(30); seat(U_OWN, B1, "broker_owner")
      const under = await corr("tm-cap", "2025-01-01", null)
      check("MN2b P1-2 POSITIVE the same re-activation at 30% fits the cap: saved, the row is active again",
        under.r?.ok === true && tm("tm-cap")?.is_active === true && tm("tm-cap")?.effective_to === null, J({ under: under.r ?? under.threw, row: tm("tm-cap") }))
    } else check("[load] correctTeamMembershipDates loads", false)
    // The engine's floor, should a pair exist anyway (a seed, an import): the split is never paid twice.
    const memberLines = (r: any) => ((r?.teamDistributions ?? []) as Row[]).filter((d) => d.distribution_type === "team_member" && d.agent_id === AG && d.team_line_role === "member_split").length
    const twice = await run08(world({ team_members: [{ ...dated(TA, "2025-01-01", null), split_percent: 10 }, { ...dated(TA, "2026-01-01", null), split_percent: 10 }] }, TA), id(), CLOSED_ON)
    check("MN2b P1-2 NEGATIVE (RED AT BASE) two of the agent's rows on team A both in force on the deal's date: the FINAL is held by name ('2 memberships on team … never paid twice') — no member split is paid twice",
      !!twice.threw && HOLD.test(twice.threw) && /2 memberships on team/.test(twice.threw) && /never paid twice/.test(twice.threw), J({ threw: twice.threw, lines: memberLines(twice.r) }))
    const once = await run08(world({ team_members: [{ ...dated(TA, "2026-01-01", null), split_percent: 10 }] }, TA), id(), CLOSED_ON)
    check("MN2b P1-2 POSITIVE CONTROL (both trees) one row: the member split is paid ONCE (one member_split line) — the counter sees a split when there is one",
      !once.threw && memberLines(once.r) === 1, J({ threw: once.threw, lines: memberLines(once.r) }))
  }

  section("MN2b P2-4 — the date door names the already-calculated deals the re-dating changes; a deal with a payment keeps its frozen routing")
  {
    const TMA4 = await load("app/actions/admin/team-members.ts")
    if (typeof TMA4.correctTeamMembershipDates === "function") {
      const D_A = id(), D_P = id(), D_OUT = id(), D_IN = id(), LINE_P = id()
      const txn = (tid: string, on: string, addr: string): Row => ({ id: tid, brokerage_id: B1, agent_id: AG, stage: "CLOSED", status: "closed", close_date: on, contract_date: on, property_address: addr })
      const calc = (tid: string): Row => ({ id: id(), brokerage_id: B1, transaction_id: tid, agent_id: AG, calculated_at: "2026-12-01T00:00:00.000Z", engine_inputs: {} })
      const payP: Row = { id: id(), brokerage_id: B1, transaction_id: D_P, edge_key: `brokerage>team:${TA}`, leg: "brokerage_to_team", payer_type: "brokerage", payer_id: B1, payee_type: "team", payee_id: TA, team_id: TA, method: "check", amount_cents: 800_000, paid_on: "2026-05-30", reference: "chk-p", proof_url: null, verification_status: "attested", entry_type: "payment", reverses_payment_id: null, origin: "external_attested", idempotency_key: `settle:${id()}`, routing: { [`dist:${LINE_P}`]: `via_team:${TA}` }, obligation_keys: [`dist:${LINE_P}`], note: null, recorded_by: U_OWN, recorded_at: "2026-05-30T12:00:00.000Z" }
      const p4World = (opts: Record<string, unknown> = {}) => mk(world({
        team_members: [{ ...dated(TA, "2026-01-01", null), id: "tm-p4" }],
        transactions: [txn(D_A, CLOSED_ON, "10 Alder Lane"), txn(D_P, "2026-05-20", "20 Paid Street"), txn(D_OUT, "2025-06-01", "30 Old Road"), txn(D_IN, "2026-07-15", "40 Inside Court")],
        commission_calculations: [calc(D_A), calc(D_P), calc(D_OUT), calc(D_IN)],
        commission_distributions: [{ id: LINE_P, brokerage_id: B1, transaction_id: D_P, distribution_type: "agent", agent_id: AG, team_id: null, referral_partner_id: null, calculated_amount: 8000, status: "pending", entry_type: null, adjusts_distribution_id: null, paid_at: null, team_line_role: null }],
        commission_settlement_payments: [payP],
      }, TA), opts)
      p4World(); seat(U_OWN, B1, "broker_owner")
      const re = await drive(() => TMA4.correctTeamMembershipDates({ memberId: "tm-p4", effectiveFrom: "2026-06-01", effectiveTo: null, reason: "the agent joined team A on June 1" }))
      const changed = ((re.r?.changedDeals ?? []) as Row[])
      const byId = (tid: string) => changed.find((c) => c.transactionId === tid)
      check("MN2b P2-4 NEGATIVE (RED AT BASE) moving the A row's start from Jan 1 to Jun 1 changes two already-calculated, unstamped deals: the answer NAMES both (Team A → no team), in words",
        re.r?.ok === true && changed.length === 2 && byId(D_A)?.before === "team Team A" && byId(D_A)?.after === "no team" && !!byId(D_P) && /10 Alder Lane/.test(String(re.r?.note)) && /20 Paid Street/.test(String(re.r?.note)) && /recalculate it/.test(String(re.r?.note)),
        J({ r: re.r ?? re.threw }))
      check("MN2b P2-4 POSITIVE the deal with a recorded payment is marked as keeping the routing frozen at that payment; a deal outside both date ranges (2025) and one inside both (Jul 15) are not listed",
        byId(D_P)?.paymentRecorded === true && /frozen at that first payment/.test(String(re.r?.note)) && !byId(D_OUT) && !byId(D_IN) && byId(D_A)?.paymentRecorded === false, J({ changed }))
      const rc = T("agent_action_ledger").find((r) => r.action === "team.member.correct_dates")
      check("MN2b P2-4 POSITIVE the receipt carries the deals in the dates' window as they read BEFORE the change (evidence for the person who reviews it)",
        rc?.status === "executed" && Array.isArray((rc?.detail as Row)?.deals_in_window) && ((rc?.detail as Row).deals_in_window as Row[]).some((d) => d.transaction_id === D_P && d.payment_recorded === true), J({ detail: rc?.detail }))
      const g = await drive(() => SL.loadSettlementGraph(G.__MN2.mem, { brokerageId: B1, transactionId: D_P, today: TODAY }))
      const ob = ((g.r?.graph?.obligations ?? []) as Row[]).find((o) => o.key === `dist:${LINE_P}`)
      check("MN2b P2-4 POSITIVE (proved, not claimed) the paid deal's payout after the re-dating still routes its line through team A — the routing frozen at the first payment (source frozen_at_first_payment), though its team of record is now 'no team'",
        g.r?.ok === true && ob?.route === "via_team" && ob?.routeTeamId === TA && ob?.routeSource === "frozen_at_first_payment" && /was not on it for this deal/.test(J(g.r?.findings)), J({ ok: g.r?.ok, error: g.r?.error, ob, findings: g.r?.findings }))
      p4World({ refuse: { commission_calculations: "SIMULATED: refused" } }); seat(U_OWN, B1, "broker_owner")
      const blind = await drive(() => TMA4.correctTeamMembershipDates({ memberId: "tm-p4", effectiveFrom: "2026-06-01", effectiveTo: null, reason: "the agent joined team A on June 1" }))
      check("MN2b P2-4 NEGATIVE the deals cannot be named (a refused read): nothing is saved — a re-dating never moves deals silently",
        blind.r?.ok === false && /could not be read/.test(String(blind.r?.error)) && T("team_members").find((r) => r.id === "tm-p4")?.effective_from === "2026-01-01", J({ blind: blind.r }))
    } else check("[load] correctTeamMembershipDates loads", false)
  }

  section("MN2b P1-4 / P2-1 / P2-2 — one ordering read for the vendor's Stripe events; a superseded subscription never suspends")
  if (typeof sv.POST === "function") {
    const PROFILE = id(), SEAT = id(), E = `evt_mn2b_${id().slice(0, 8)}`
    const vm = (seatTenant: string | null, prof: Row = {}) => mk({
      vendor_marketplace_profiles: [{ id: PROFILE, user_id: SEAT, status: "approved", subscription_status: "active", stripe_customer_id: "cus_mn2", stripe_subscription_id: "sub_mn2", subscription_tier: "pro", ...prof }],
      users: [{ id: SEAT, brokerage_id: seatTenant, user_type: "vendor" }], vendor_payouts: [],
    })
    const post = () => new Request(`${APP_URL}/api/webhooks/stripe/vendor`, { method: "POST", headers: { "stripe-signature": "SIMULATED" }, body: "{}" }) as any
    const T0 = Math.floor(Date.now() / 1000)
    const ev = (eid: string, type: string, status: string | null, created: number, obj: Row = {}) => ({ id: eid, type, created, data: { object: { id: "sub_mn2", customer: "cus_mn2", status, metadata: { vendor_profile_id: PROFILE }, ...obj } } })
    const prof = () => T("vendor_marketplace_profiles").find((r) => r.id === PROFILE)
    const seatRow = () => T("users").find((r) => r.id === SEAT) as Row
    const send = async (e: Row) => { G.__MN2.stripeEvent = e; return drive(() => sv.POST(post())) }

    // P1-4: tenantless cancellation at T0 applied; the seat gets its brokerage; an OLDER 'active' (T0 − 1h) is redelivered.
    vm(null)
    const c1 = await send(ev(`${E}_del`, "customer.subscription.deleted", "canceled", T0))
    seatRow().brokerage_id = B1
    const c2 = await send(ev(`${E}_oldup`, "customer.subscription.updated", "active", T0 - 3600))
    check("MN2b P1-4 NEGATIVE (RED AT BASE) a cancellation applied WITHOUT a tenant (self-heal record), then the seat gets its brokerage and an OLDER 'active' is redelivered: stale — 200, the vendor stays canceled + suspended, the receipt settles skipped (stale_out_of_order)",
      c1.r?.status === 200 && c2.r?.status === 200 && c2.body?.stale === true && prof()?.subscription_status === "canceled" && prof()?.status === "suspended"
        && T("agent_action_ledger").some((r) => r.idempotency_key === `stripe_vendor:${E}_oldup` && r.status === "skipped" && r.outcome === "stale_out_of_order"),
      J({ c1: c1.r?.status, c2: c2.r?.status, body: c2.body, profile: prof(), ledger: T("agent_action_ledger").map((r) => [r.idempotency_key, r.status, r.outcome]) }))
    const c3 = await send(ev(`${E}_newup`, "customer.subscription.updated", "active", T0 + 3600))
    check("MN2b P1-4 POSITIVE CONTROL (both trees) a NEWER 'active' after that cancellation is not stale: applied through its receipt — the vendor is reinstated (approved, active)",
      c3.r?.status === 200 && !c3.body?.stale && prof()?.subscription_status === "active" && prof()?.status === "approved", J({ c3: c3.r?.status, body: c3.body, profile: prof() }))
    // P2-1: an 'active' at T0 applied WITH a receipt; the seat loses its tenant; an OLDER failed payment (T0 − 1h) is retried.
    vm(B1, { subscription_status: "past_due" })
    const a1 = await send(ev(`${E}_act`, "customer.subscription.updated", "active", T0))
    seatRow().brokerage_id = null
    const a2 = await send(ev(`${E}_oldfail`, "invoice.payment_failed", null, T0 - 3600, { id: "in_old", subscription: "sub_mn2" }))
    check("MN2b P2-1 NEGATIVE (RED AT BASE) an 'active' applied WITH a receipt, then the seat loses its tenant and an OLDER failed payment is retried: the tenantless branch reads the receipts too — stale, 200, the vendor stays active, no self-heal application",
      a1.r?.status === 200 && prof()?.subscription_status === "active" && a2.r?.status === 200 && a2.body?.stale === true && !T("self_heal_events").some((h) => h.detail?.applied === true),
      J({ a1: a1.r?.status, a2: a2.r?.status, body: a2.body, profile: prof(), heals: T("self_heal_events").map((h) => h.detail) }))
    const a3 = await send(ev(`${E}_newfail`, "invoice.payment_failed", null, T0 + 3600, { id: "in_new", subscription: "sub_mn2" }))
    check("MN2b P2-1 POSITIVE CONTROL (both trees) a NEWER failed payment for that tenantless seat still applies (restrictive, recorded applied: true): past_due",
      a3.r?.status === 200 && prof()?.subscription_status === "past_due" && T("self_heal_events").some((h) => h.subject === `stripe_vendor:${E}_newfail` && h.detail?.applied === true), J({ a3: a3.r?.status, body: a3.body, profile: prof() }))
    // P2-2: the profile records sub_new; a cancellation for the superseded sub_mn2 (same customer) arrives without a tenant.
    vm(null, { stripe_subscription_id: "sub_new" })
    const s1 = await send(ev(`${E}_super`, "customer.subscription.deleted", "canceled", T0))
    check("MN2b P2-2 NEGATIVE (RED AT BASE) a cancellation for a SUPERSEDED subscription (same customer, the profile records another): held by name (500, 'superseded subscription', both ids named), nothing written",
      s1.r?.status === 500 && prof()?.subscription_status === "active" && prof()?.status === "approved" && /superseded subscription/.test(String(s1.body?.error)) && /sub_new/.test(String(s1.body?.error)) && /sub_mn2/.test(String(s1.body?.error)),
      J({ s1: s1.r?.status, body: s1.body, profile: prof() }))
    const s2 = await send(ev(`${E}_cur`, "customer.subscription.deleted", "canceled", T0 + 60, { id: "sub_new" }))
    const tie = T("self_heal_events").find((h) => h.subject === `stripe_vendor:${E}_cur`)
    check("MN2b P2-2 POSITIVE the cancellation of the RECORDED subscription applies, tied by the subscription id",
      s2.r?.status === 200 && prof()?.subscription_status === "canceled" && tie?.detail?.tied_by === "stripe_subscription_id", J({ s2: s2.r?.status, body: s2.body, tie: tie?.detail }))
    vm(null, { stripe_subscription_id: "sub_new" })
    const s3 = await send(ev(`${E}_inv`, "invoice.payment_failed", null, T0, { id: "in_oneoff", subscription: undefined }))
    const tie3 = T("self_heal_events").find((h) => h.subject === `stripe_vendor:${E}_inv`)
    check("MN2b P2-2 POSITIVE CONTROL (both trees) a failed payment that names NO subscription still ties by the customer id and applies",
      s3.r?.status === 200 && prof()?.subscription_status === "past_due" && tie3?.detail?.tied_by === "stripe_customer_id", J({ s3: s3.r?.status, body: s3.body, tie: tie3?.detail }))
  } else check("[load] the vendor webhook route exports POST", false)

  section("MN2b P2-3 — approveCampaignPlayAction returns the refusal's reason, never a silent '0 approved'")
  {
    const CC = await load("app/dashboard/admin/campaign-center/actions.ts")
    if (typeof CC.approveCampaignPlayAction === "function") {
      const ccWorld = () => mk({ brokerages: [{ id: B1, name: "One", ai_isa_system_user_id: null }], users: [{ id: U_MBRK, brokerage_id: B1, user_type: "broker", platform_role: "ai_isa_system" }, { id: U_OWN, brokerage_id: B1, user_type: "broker_owner", platform_role: null }] })
      ccWorld(); seat(U_MBRK, B1, "broker")
      const mach = await drive(() => CC.approveCampaignPlayAction("spring_listings"))
      ccWorld(); G.__MN2.ctx = null
      const anon = await drive(() => CC.approveCampaignPlayAction("spring_listings"))
      check("MN2b P2-3 NEGATIVE (RED AT BASE) a MACHINE session and a signed-out call each come back with the refusal's reason (AI seat / not authorized) beside 0 approved — not a silent '0 approved'",
        mach.r?.approved === 0 && /AI seat/.test(String(mach.r?.refused)) && anon.r?.approved === 0 && /Not authorized/.test(String(anon.r?.refused)), J({ mach: mach.r ?? mach.threw, anon: anon.r ?? anon.threw }))
      ccWorld(); seat(U_OWN, B1, "broker_owner")
      const person = await drive(() => CC.approveCampaignPlayAction("spring_listings"))
      check("MN2b P2-3 POSITIVE CONTROL a person's call carries no refusal (whatever the play holds, it is counted, not refused)", !person.threw && person.r && person.r.refused === undefined && typeof person.r.approved === "number", J({ person: person.r ?? person.threw }))
      const btn = stripComments(src("app/dashboard/admin/campaign-center/approve-buttons.tsx"))
      check("MN2b P2-3 POSITIVE the play button shows the refusal's words", /result\?\.refused\s*&&/.test(btn) && /\{result\.refused\}/.test(btn), "")
    } else check("[load] app/dashboard/admin/campaign-center/actions.ts exports approveCampaignPlayAction", false)
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // MN3 — independent review FIX2 of lane MN2b (wave 159 Dec 23 round B). Red at base = 761ff4040 (the integration head).
  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("MN3 P1-2 — a roster row's dates never pay the old team: the recorded moves are read first, and only a record or a person settles a stale row")
  {
    const TMA5 = await load("app/actions/admin/team-members.ts")
    const TCm5 = await load("lib/kernel/tenant-creation.ts")
    const legacy = (): Row => ({ ...dated(TA, "2026-01-01", null), id: "tm-mn3-a" })
    const carryOf = (t: Record<string, Row[]>) => ({ team_members: t.team_members.slice(), agent_action_ledger: t.agent_action_ledger.slice() })
    // (1) B ADDED BY HAND LATER — the review's first scenario, driven through the real doors: the agent moved A → B before 43ec87b58
    //     (A's row never ended, no move receipt); months later the finance admin records the B split (addTeamMember stamps today).
    if (typeof TMA5.addTeamMember === "function" && typeof TMA5.removeTeamMember === "function") {
      mk(world({ team_members: [legacy()] })); seat(U_OWN, B1, "broker_owner")
      const added = await drive(() => TMA5.addTeamMember({ teamId: TB, agentId: AG, role: "member", splitPercent: 10, sourceOfFunds: "agent" }))
      const t1 = (G.__MN2.mem as MemClient).tables
      const bRow = t1.team_members.find((r) => r.team_id === TB && r.agent_id === AG)
      check("MN3 P1-2 SETUP the finance admin records the agent's B split months after the move (addTeamMember): the B row starts TODAY — the day it was typed",
        added.r?.ok === true && bRow?.effective_from === TODAY, J({ added: added.r ?? added.threw, bRow }))
      const w1 = carryOf(t1)
      const h1 = await run08(world(w1), id(), AFTER_MOVE)
      check("MN3 P1-2 NEGATIVE (RED AT BASE) a deal between the real move and the typing (no stamp, no move on record): HELD by name — the B row's start is the day it was typed, not the day the agent joined — team A is never paid on dates alone",
        !!h1.threw && HOLD.test(h1.threw) && h1.threw.includes(TA) && /the day it was typed/.test(h1.threw) && h1.threw.includes(TODAY) && DOOR_RX.test(h1.threw), J({ threw: h1.threw, paid: paidTo(h1.r) }))
      mk(world(w1)); seat(U_OWN, B1, "broker_owner")
      const rm = await drive(() => TMA5.removeTeamMember("tm-mn3-a"))
      const h2 = await run08(world(carryOf((G.__MN2.mem as MemClient).tables)), id(), AFTER_MOVE)
      check("MN3 P1-2 NEGATIVE (RED AT BASE) …and after Remove ends the stale A row today (the review's 'or later ended by Remove'): still held ('ends on' today, the typed start named), never paid to team A",
        rm.r?.ok === true && !!h2.threw && HOLD.test(h2.threw) && /ends on/.test(h2.threw) && /the day it was typed/.test(h2.threw), J({ rm: rm.r ?? rm.threw, threw: h2.threw, paid: paidTo(h2.r) }))
    } else check("[load] app/actions/admin/team-members.ts exports addTeamMember and removeTeamMember", false)
    // (2) C AFTER A RECORDED B → C MOVE — the review's second scenario: A's stale row, the agent on B (that move unrecorded), then
    //     moveSeatToTeam B → C today (it ends the A row today; its receipt says from_team_id = B) and the C split typed today.
    if (typeof TCm5.moveSeatToTeam === "function" && typeof TMA5.addTeamMember === "function") {
      mk({ ...world({ team_members: [legacy()] }), teams: teamsABC(), organization_members: [] }); seat(U_OWN, B1, "broker_owner")
      const mv = await drive(() => TCm5.moveSeatToTeam(G.__MN2.mem, { brokerageId: B1, userId: U_AG, toTeamId: TC3, actorUserId: U_OWN, via: "mn3_guard" }))
      const addC = await drive(() => TMA5.addTeamMember({ teamId: TC3, agentId: AG, role: "member", splitPercent: 10, sourceOfFunds: "agent" }))
      const t3 = (G.__MN2.mem as MemClient).tables
      const cRow = t3.team_members.find((r) => r.team_id === TC3 && r.agent_id === AG)
      const h3 = await run08({ ...world(carryOf(t3), TC3), teams: teamsABC() }, id(), AFTER_MOVE)
      check("MN3 P1-2 NEGATIVE (RED AT BASE) the first recorded move after the deal was off team B (B → C) and C's row was typed after it: the moves are read FIRST and contradict team A — held by name ('off team B … not team A'), never paid to A on C's dates",
        mv.r?.ok === true && addC.r?.ok === true && cRow?.effective_from === TODAY && !!h3.threw && HOLD.test(h3.threw) && /first recorded team move after the deal was off team/.test(h3.threw) && h3.threw.includes(TB) && /contradicts/.test(h3.threw),
        J({ mv: mv.r ?? mv.threw, addC: addC.r ?? addC.threw, cRow, threw: h3.threw, paid: paidTo(h3.r) }))
    } else check("[load] lib/kernel/tenant-creation.ts exports moveSeatToTeam", false)
    // (3) A RECORD SETTLES IT — the cases MN2b proved, kept — and a record that contradicts the row holds.
    const moveRec = (from: string | null, to: string | null, on: string): Row => ({ id: id(), brokerage_id: B1, action: "team.member.move", actor_type: "user", actor_user_id: U_OWN, subject_type: "user", subject_id: U_AG, status: "executed", attempts: 1, idempotency_key: null, detail: { via: "mn3_guard", from_team_id: from, to_team_id: to }, created_at: `${on}T15:00:00.000Z` })
    const typedB = (): Row => ({ ...dated(TB, TODAY, null), id: "tm-mn3-b" })
    const ok1 = await run08(world({ team_members: [legacy(), typedB()], agent_action_ledger: [moveRec(TA, TB, MOVED_ON)] }), id(), CLOSED_ON)
    check("MN3 P1-2 POSITIVE (the regression control of both moved pins; RED AT BASE on its reason — the base paid it on the roster's dates, not the record) the move off team A on record (A → B on the move day), the B row typed later: the deal before the move pays team A, and the record says it was the move off team A",
      !ok1.threw && J(paidTo(ok1.r)) === J({ team: TA, dollars: 1000 }) && findingsOf(ok1.r).some((f) => /first recorded team move after the deal, off team/.test(f)), J({ threw: ok1.threw, paid: paidTo(ok1.r), f: findingsOf(ok1.r) }))
    const after1 = await run08(world({ team_members: [legacy(), typedB()], agent_action_ledger: [moveRec(TA, TB, MOVED_ON)] }), id(), AFTER_MOVE)
    check("MN3 P1-2 NEGATIVE (RED AT BASE) …and a deal AFTER that recorded move, still under the open A row: the last recorded move before the deal put the agent on team B — held, never paid to team A",
      !!after1.threw && HOLD.test(after1.threw) && /last recorded team move before the deal put them on team/.test(after1.threw) && after1.threw.includes(TB), J({ threw: after1.threw, paid: paidTo(after1.r) }))
    const DC = id()
    const calcA: Row = { id: id(), brokerage_id: B1, transaction_id: DC, agent_id: AG, calculated_at: "2026-05-16T10:00:00.000Z", engine_inputs: { team_of_record: { team_id: TA, source: "membership_on_deal_date", findings: [] } } }
    const ok2 = await run08(world({ team_members: [legacy(), typedB()], commission_calculations: [calcA] }), DC, CLOSED_ON)
    check("MN3 P1-2 POSITIVE the deal's first calculation priced it with team A and no recorded move says otherwise: settled — team A is paid",
      !ok2.threw && J(paidTo(ok2.r)) === J({ team: TA, dollars: 1000 }) && findingsOf(ok2.r).some((f) => /confirmed by the deal's first calculation/.test(f)), J({ threw: ok2.threw, paid: paidTo(ok2.r) }))
    const bad2 = await run08(world({ team_members: [legacy(), typedB()], commission_calculations: [calcA], agent_action_ledger: [moveRec(TB, TC3, "2026-09-01")] }), DC, CLOSED_ON)
    check("MN3 P1-2 NEGATIVE (RED AT BASE) the same first calculation, but the agent's first recorded move after the deal was off team B: the moves are read first — the contradiction holds by name; a calculation never out-ranks the record",
      !!bad2.threw && HOLD.test(bad2.threw) && /contradicts/.test(bad2.threw) && bad2.threw.includes(TB), J({ threw: bad2.threw, paid: paidTo(bad2.r) }))
    const ctl = await run08(world({ team_members: [legacy()] }, TA), id(), AFTER_MOVE)
    check("MN3 P1-2 POSITIVE CONTROL (both trees) an agent still ON team A: no record is asked for — team A is paid",
      !ctl.threw && J(paidTo(ctl.r)) === J({ team: TA, dollars: 1000 }), J({ threw: ctl.threw, paid: paidTo(ctl.r) }))
  }

  section("MN3 P2-6 — a date receipt settles only what it changed: re-saving only the START never confirms a stale end")
  {
    const TMA6 = await load("app/actions/admin/team-members.ts")
    if (typeof TMA6.correctTeamMembershipDates === "function") {
      const fix = (memberId: string, from: string, to: string | null) => drive(() => TMA6.correctTeamMembershipDates({ memberId, effectiveFrom: from, effectiveTo: to, reason: "correcting the agent's membership dates" }))
      const carry = () => { const t = (G.__MN2.mem as MemClient).tables; return { team_members: t.team_members.filter((r) => r.brokerage_id === B1), agent_action_ledger: t.agent_action_ledger.slice() } }
      // (a) the legacy open A row (the agent is on B today); the finance admin fixes ONLY its start (Jan 1 → Feb 1).
      mk(world({ team_members: [{ ...dated(TA, "2026-01-01", null), id: "tm-mn3-s" }] })); seat(U_OWN, B1, "broker_owner")
      const startOnly = await fix("tm-mn3-s", "2026-02-01", null)
      const w1 = carry()
      const s1 = await run08(world(w1), id(), AFTER_MOVE)
      check("MN3 P2-6 NEGATIVE (RED AT BASE) the finance admin re-saves ONLY the open A row's start: the receipt settles nothing about when the agent left — a later deal is still HELD, never paid to team A on it, and the door's answer says only the start changed",
        startOnly.r?.ok === true && /Only the start date changed/.test(String(startOnly.r?.note)) && !!s1.threw && HOLD.test(s1.threw) && /no end date/.test(s1.threw), J({ fix: startOnly.r ?? startOnly.threw, threw: s1.threw, paid: paidTo(s1.r) }))
      // (b) the admin then SETS the end at the real move: the receipt settles what it changed.
      mk(world(w1)); seat(U_OWN, B1, "broker_owner")
      const endSet = await fix("tm-mn3-s", "2026-02-01", "2026-06-30")
      const w2 = carry()
      const e1 = await run08(world(w2), id(), CLOSED_ON)
      const e2 = await run08(world(w2), id(), AFTER_MOVE)
      check("MN3 P2-6 POSITIVE the admin then SETS the end at the real move (Jun 30): the deal from team A's period pays team A ('the dates a person set'), and the deal after the move pays team B (the A row no longer covers it)",
        endSet.r?.ok === true && !e1.threw && J(paidTo(e1.r)) === J({ team: TA, dollars: 1000 }) && findingsOf(e1.r).some((f) => /dates a person set/.test(f)) && !e2.threw && J(paidTo(e2.r)) === J({ team: TB, dollars: 2000 }),
        J({ fix: endSet.r ?? endSet.threw, e1: e1.threw ?? paidTo(e1.r), e2: e2.threw ?? paidTo(e2.r) }))
      // (c) a person CONFIRMS an ended row's dates as they stand (no change): an explicit confirmation — the door is never locked.
      mk(world({ team_members: [{ ...dated(TA, "2026-01-01", "2026-06-30"), id: "tm-mn3-c", is_active: false }] })); seat(U_OWN, B1, "broker_owner")
      const conf = await fix("tm-mn3-c", "2026-01-01", "2026-06-30")
      const c1 = await run08(world(carry()), id(), CLOSED_ON)
      check("MN3 P2-6 POSITIVE CONTROL (both trees) a person re-saves an ended row's dates unchanged — an explicit confirmation of both: the deal inside them pays team A (a hand move with no receipt is never locked out)",
        conf.r?.ok === true && !c1.threw && J(paidTo(c1.r)) === J({ team: TA, dollars: 1000 }) && findingsOf(c1.r).some((f) => /dates a person/.test(f)), J({ fix: conf.r ?? conf.threw, threw: c1.threw, paid: paidTo(c1.r) }))
      // (d) an OPEN end a person confirmed speaks only for deals up to that day. SIMULATED: the receipt is re-dated to Jul 15.
      mk(world({ team_members: [{ ...dated(TA, "2026-01-01", null), id: "tm-mn3-o" }] })); seat(U_OWN, B1, "broker_owner")
      const openConf = await fix("tm-mn3-o", "2026-01-01", null)
      const w4 = carry()
      w4.agent_action_ledger = w4.agent_action_ledger.map((r) => (r.action === "team.member.correct_dates" ? { ...r, created_at: "2026-07-15T12:00:00.000Z" } : r))
      const o1 = await run08(world(w4), id(), "2026-07-10")
      const o2 = await run08(world(w4), id(), AFTER_MOVE)
      check("MN3 P2-6 NEGATIVE (RED AT BASE) a person confirmed the OPEN A row on Jul 15 (SIMULATED receipt date): a deal on Jul 10 pays team A, but a deal on Aug 3 — after the confirmation — is held: an open end never speaks for later deals",
        openConf.r?.ok === true && !o1.threw && J(paidTo(o1.r)) === J({ team: TA, dollars: 1000 }) && !!o2.threw && HOLD.test(o2.threw), J({ fix: openConf.r ?? openConf.threw, o1: o1.threw ?? paidTo(o1.r), o2: o2.threw ?? paidTo(o2.r) }))
    } else check("[load] correctTeamMembershipDates loads", false)
  }

  section("MN3 P2-8 — the date door reads every calculated deal: past 1,000 calculation rows it still names the deal it moves, and a partial answer counts what it left out")
  {
    const TMA8 = await load("app/actions/admin/team-members.ts")
    if (typeof TMA8.correctTeamMembershipDates === "function") {
      const D_OLD = id(), D_HIT = id()
      const txn8 = (tid: string, on: string, addr: string): Row => ({ id: tid, brokerage_id: B1, agent_id: AG, stage: "CLOSED", status: "closed", close_date: on, contract_date: on, property_address: addr })
      const calc8 = (tid: string, n: number): Row => ({ id: `calc-${String(n).padStart(5, "0")}`, brokerage_id: B1, transaction_id: tid, agent_id: AG, calculated_at: "2026-12-01T00:00:00.000Z", engine_inputs: {} })
      const p8 = (recalcs: number) => { mk(world({
        team_members: [{ ...dated(TA, "2026-01-01", null), id: "tm-p8" }],
        transactions: [txn8(D_OLD, "2025-03-01", "1 Old Deal Way"), txn8(D_HIT, CLOSED_ON, "2 Moved Deal Road")],
        commission_calculations: [...Array.from({ length: recalcs }, (_, i) => calc8(D_OLD, i)), calc8(D_HIT, 99999)],
      }, TA)); seat(U_OWN, B1, "broker_owner") }
      const redate = (memberId: string, from: string, to: string | null) => drive(() => TMA8.correctTeamMembershipDates({ memberId, effectiveFrom: from, effectiveTo: to, reason: "the agent joined team A on June 1" }))
      const names = (r: any) => ((r?.changedDeals ?? []) as Row[]).some((c) => c.transactionId === D_HIT) && /2 Moved Deal Road/.test(String(r?.note))
      p8(1000)
      const big = await redate("tm-p8", "2026-06-01", null)
      check("MN3 P2-8 NEGATIVE (RED AT BASE) an agent with 1,000 earlier calculation rows (one old deal recalculated 1,000 times) and the moved deal's row after them: the answer still NAMES the moved deal (Team A → no team) — never 'No already-calculated deal changes team' over a deal it never read",
        big.r?.ok === true && names(big.r) && !/^No already-calculated deal changes team/.test(String(big.r?.note)), J({ r: big.r ?? big.threw }))
      p8(3)
      const small = await redate("tm-p8", "2026-06-01", null)
      check("MN3 P2-8 POSITIVE CONTROL (both trees) the same deals with three earlier rows: the answer names the moved deal",
        small.r?.ok === true && names(small.r), J({ r: small.r ?? small.threw }))
      const many = Array.from({ length: 55 }, () => id())
      const dayOf = (i: number) => new Date(Date.UTC(2026, 1, 1) + i * 86_400_000).toISOString().slice(0, 10)
      mk(world({ team_members: [{ ...dated(TA, "2026-01-01", null), id: "tm-p8m" }], transactions: many.map((tid, i) => txn8(tid, dayOf(i), `${i + 1} Many Deals Row`)), commission_calculations: many.map((tid, i) => calc8(tid, i)) }, TA)); seat(U_OWN, B1, "broker_owner")
      const part = await redate("tm-p8m", "2026-01-01", "2026-11-30")
      check("MN3 P2-8 POSITIVE (both trees) a partial answer says so and counts what it omitted: 55 deals in the dates, none changes team — 'among the 50 most recent … (5 older not checked)', never a bare 'No already-calculated deal changes team.'",
        part.r?.ok === true && /among the 50 most recent in these dates \(5 older not checked\)/.test(String(part.r?.note)), J({ r: part.r ?? part.threw }))
    } else check("[load] correctTeamMembershipDates loads", false)
  }

  section("MN3 P1-1 — a release retried under a NEW grant counts under that grant: the next sweep releases at most its daily cap, and every receipt names the grant that ran")
  {
    const AUTH = await load("lib/kernel/approval-authority.ts")
    const ACM = await load("lib/agents/agent-client-messages.ts")
    if (typeof ACM.releaseClientMessageAsMachine === "function" && typeof AUTH.machineGrantDigest === "function") {
      const BM = B3, U_O = id(), U_M = id(), HOURMS = 3_600_000, DAYMS = 86_400_000
      const at = (ms: number) => new Date(Date.now() + ms).toISOString()
      const RELEASE = String(AUTH.MACHINE_GRANT_ACTIONS.release)
      const grant = async (max: number): Promise<Row> => {
        const body = { id: id(), revision: 1, machine: "ai_isa", purposes: ["deal_coordinator"], channels: ["email"], audiences: ["seller"], max_per_day: max, effective_from: at(-2 * DAYMS), expires_at: at(30 * DAYMS), machine_user_id: U_M, consent_rule: AUTH.MACHINE_GRANT_CONSENT_RULE, signed_by: U_O, signer_user_type: "broker_owner", signed_at: at(-2 * DAYMS) }
        return { ...body, digest: await AUTH.machineGrantDigest(body) }
      }
      const signed = (g: Row): Row => ({ id: id(), brokerage_id: BM, action: AUTH.MACHINE_GRANT_ACTIONS.record, status: "executed", actor_type: "user", actor_user_id: U_O, subject_type: "brokerage", subject_id: BM, idempotency_key: `mn3:grant:${g.id}`, attempts: 1, detail: { grant_id: g.id, digest: g.digest, revision: 1 }, created_at: at(-2 * DAYMS), updated_at: at(-2 * DAYMS) })
      const K = 5
      const policy = (gs: Row[]) => ({ [AUTH.PUBLICATION_APPROVAL_POLICY_KEY]: { [AUTH.MACHINE_GRANTS_KEY]: gs } })
      const scenario = async (capB: number) => {
        const gA = await grant(1), gB = await grant(capB)
        const C = Array.from({ length: K }, () => id()), M = Array.from({ length: K }, () => id())
        G.__MN2.sends = []
        mk({
          brokerages: [{ id: BM, name: "Mariner Realty", plan_tier: "brokerage", ai_isa_system_user_id: U_M }],
          users: [{ id: U_O, brokerage_id: BM, user_type: "broker_owner", platform_role: null, first_name: "Odette", last_name: "Owner", location_id: null, team_id: null }, { id: U_M, brokerage_id: BM, user_type: "isa", platform_role: null, first_name: "Assistant", last_name: "AI", location_id: null, team_id: null }],
          user_role_assignments: [], organization_members: [], transparency_updates: [], managed_agents: [], leads: [],
          brokerage_settings: [{ id: id(), brokerage_id: BM, settings: policy([gA]) }],
          contacts: C.map((cid, i) => ({ id: cid, contact_id: cid, brokerage_id: BM, agent_id: null, first_name: `Client${i}`, last_name: "Seller", email: `client${i}@example.test`, phone: "+12125550123", sms_opt_out: false, email_opt_out: false, email_unsubscribed: false, tcpa_consent: false, nurture_status: null, preferred_channel: null, contact_type: "seller", deleted_at: null })),
          agent_client_messages: M.map((mid, i) => ({ id: mid, brokerage_id: BM, status: "proposed", channel: "email", recipient_contact_id: C[i], recipient_lead_id: null, entity_type: "contact", entity_id: C[i], audience: "seller", agent_kind: "deal_coordinator", subject: "Inspection update", body: `The inspection response is due Friday — step ${i + 1} of the plan.`, rationale: "deadline", proposed_at: at(-6 * HOURMS), created_at: at(-6 * HOURMS), approved_by: null })),
          // Another release under grant A is IN FLIGHT, so every release under A (cap 1) is held inside its claim: the backlog.
          agent_action_ledger: [signed(gA), signed(gB), { id: id(), brokerage_id: BM, action: RELEASE, status: "proposed", actor_type: "manager", actor_manager_key: "ai_isa", subject_type: "agent_client_message", subject_id: id(), idempotency_key: "authority:machine_release:mn3-other-send:in-flight", attempts: 1, detail: { grant_id: gA.id }, created_at: at(0), updated_at: at(0) }],
        })
        const rel = (mid: string) => drive(() => ACM.releaseClientMessageAsMachine({ brokerageId: BM, messageId: mid, actor: { kind: "ai_isa" } }))
        for (const mid of M) await rel(mid)
        const rows = () => T("agent_action_ledger").filter((r) => r.action === RELEASE && (M as string[]).includes(String(r.subject_id)))
        const backlog = rows().map((r): Row => ({ ...r, detail: { ...(r.detail as Row) } }))
        const heldA = backlog.length === K && backlog.every((r) => r.status === "skipped" && r.outcome === "daily_cap_reached" && (r.detail as Row)?.grant_id === gA.id) && G.__MN2.sends.length === 0
        // The owner REPLACES grant A with grant B: A revoked on its stored entry, B recorded with its signing receipt.
        T("brokerage_settings")[0].settings = policy([{ ...gA, revoked_at: at(0), revoked_by: U_O, revoke_reason: "replaced by a new grant" }, gB])
        const out: any[] = []
        for (const mid of M) out.push(await rel(mid))
        const executed = rows().filter((r) => r.status === "executed")
        return { gA, gB, heldA, sent: G.__MN2.sends.length, executed, out }
      }
      const two = await scenario(2)
      check("MN3 P1-1 SETUP (both trees) grant A (a daily cap of one, another release in flight) holds a backlog of five: five release receipts skipped daily_cap_reached, each naming grant A, nothing sent",
        two.heldA, J({ heldA: two.heldA }))
      check("MN3 P1-1 NEGATIVE (RED AT BASE) grant A is replaced by grant B (a daily cap of two) and the next sweep re-tries the backlog: AT MOST TWO are sent — the receipt in flight is counted under the grant that runs, the other three are held by B's cap",
        two.sent === 2 && two.out.filter((o) => o.r?.ok === false && /daily cap/.test(J(o.r?.reasons))).length === 3, J({ sent: two.sent, out: two.out.map((o) => o.r?.ok ? "sent" : J(o.r?.reasons ?? o.threw).slice(0, 120)) }))
      check("MN3 P1-1 POSITIVE (RED AT BASE) every release receipt that ran names grant B — its id and its digest — never the revoked grant A",
        two.executed.length === 2 && two.executed.every((r) => (r.detail as Row)?.grant_id === two.gB.id && (r.detail as Row)?.grant_digest === two.gB.digest), J({ executed: two.executed.map((r) => (r.detail as Row)?.grant_id === two.gB.id ? "B" : (r.detail as Row)?.grant_id === two.gA.id ? "A" : r.detail) }))
      const five = await scenario(5)
      check("MN3 P1-1 POSITIVE CONTROL (both trees) the same backlog under a grant B with a daily cap of five: all five go — B's cap counts, it does not simply refuse",
        five.heldA && five.sent === 5, J({ heldA: five.heldA, sent: five.sent, out: five.out.map((o) => o.r?.ok ? "sent" : J(o.r?.reasons ?? o.threw).slice(0, 120)) }))
    } else check("[load] lib/agents/agent-client-messages.ts exports releaseClientMessageAsMachine and approval-authority loads", false)
  }

  section("MN3 EXPORT — owner ruling 26: a team lead exports their teams' numbers only — the deals the payout credits to a team they lead")
  {
    const FIN = await load("app/actions/financials.ts")
    if (typeof FIN.exportCommissionsCSV === "function") {
      const YR = new Date().getFullYear()
      const B2X = id(), U_A2 = id(), AG_A2 = id(), U_X = id(), AG_X = id()
      const D_A = id(), D_B = id(), D_H = id(), D_O = id(), D_X = id()
      const txn = (tid: string, b: string, agent: string, on: string): Row => ({ id: tid, brokerage_id: b, agent_id: agent, stage: "CLOSED", status: "closed", close_date: on, contract_date: on, property_address: `${tid.slice(0, 4)} Export Lane` })
      const stamp = (tid: string, b: string, agent: string, team: string): Row => ({ id: id(), brokerage_id: b, transaction_id: tid, agent_id: agent, metadata: { team_id: team } })
      const comm = (tid: string | null, b: string, agent: string, on: string, agentCents: number): Row => ({ id: id(), brokerage_id: b, agent_id: agent, transaction_id: tid, close_date: on, side: "listing", status: "paid", gross_commission: 10000, agent_split_percent: 70, agent_commission: agentCents, brokerage_commission: 9101 })
      const exWorld = (refuse?: Record<string, string>) => {
        const base = world({
          users: [...users(), { id: U_A2, brokerage_id: B1, user_type: "agent", platform_role: null, first_name: "Ada", last_name: "OnA", location_id: null, team_id: TA }, { id: U_X, brokerage_id: B2X, user_type: "agent", platform_role: null, first_name: "Xan", last_name: "Other", location_id: null, team_id: null }],
          organization_members: [{ id: id(), brokerage_id: B1, user_id: U_OWN, scope_kind: "tenant", location_id: null, team_id: null, role: null, access_level: "leadership", revoked_at: null, permissions: {} }],
          user_role_assignments: [], locations: [],
          transactions: [txn(D_A, B1, AG, `${YR}-03-10`), txn(D_B, B1, AG, `${YR}-09-10`), txn(D_H, B1, AG, `${YR}-10-01`), txn(D_O, B1, AG_A2, `${YR}-04-01`), txn(D_X, B2X, AG_X, `${YR}-04-02`)],
          // Credited by the commission record's stamp — the resolver's first source: D_A to team A (before the move), D_B to team B;
          // D_H's two records name two teams, so its team of record is HELD.
          commission_splits: [stamp(D_A, B1, AG, TA), stamp(D_B, B1, AG, TB), stamp(D_H, B1, AG, TA), stamp(D_H, B1, AG, TB), stamp(D_O, B1, AG_A2, TA), stamp(D_X, B2X, AG_X, TA)],
          agent_commissions: [comm(D_A, B1, AG, `${YR}-03-10`, 1111), comm(D_B, B1, AG, `${YR}-09-10`, 2222), comm(D_H, B1, AG, `${YR}-10-01`, 3333), comm(null, B1, AG, `${YR}-11-01`, 4444), comm(D_O, B1, AG_A2, `${YR}-04-01`, 5555), comm(D_X, B2X, AG_X, `${YR}-04-02`, 6666)],
        })
        base.brokerages = [...base.brokerages, { id: B2X, name: "Other Realty", plan_tier: "brokerage", ai_isa_system_user_id: null }]
        base.agents = [...base.agents, { id: AG_A2, user_id: U_A2, brokerage_id: B1, team_id: TA }, { id: AG_X, user_id: U_X, brokerage_id: B2X, team_id: null }]
        mk(base, refuse ? { refuse } : {})
      }
      const as = async (userId: string, b: string, userType: string, agentId: string | null, target: string, refuse?: Record<string, string>) => {
        exWorld(refuse); seat(userId, b, userType); (G.__MN2.ctx as Record<string, unknown>).agentId = agentId
        const x = await drive(() => FIN.exportCommissionsCSV(target))
        return { r: x.r, threw: x.threw, csv: String(x.r?.csv ?? ""), ok: x.r?.success === true }
      }
      const has = (csv: string, cents: number) => csv.includes(`"${cents.toFixed(2)}"`)
      const FORBIDDEN = J({ success: false, error: "Forbidden" })
      const leadB = await as(UL_B, B1, "team_lead", AL_B, AG)
      check("MN3 EXPORT POSITIVE (RED AT BASE) team B's lead exports the moved agent's commissions: the deal the payout credits to team B is in it, with its figures, and the answer says only their teams' deals are included",
        leadB.ok && has(leadB.csv, 2222) && leadB.csv.includes(D_B) && /Only the deals credited to a team you lead/.test(String(leadB.r?.note)), J({ r: leadB.r ?? leadB.threw }))
      check("MN3 EXPORT NEGATIVE (RED AT BASE on the positive's export) a deal credited to the agent's PREVIOUS team (team A, before the move) is not in team B's lead's export — never routed by the agent's team today",
        leadB.ok && !has(leadB.csv, 1111) && !leadB.csv.includes(D_A), J({ csv: leadB.csv }))
      check("MN3 EXPORT NEGATIVE (RED AT BASE on the positive's export) a HELD deal (two records name two teams) is in no team lead's export, and the answer counts it and says why; a record with no deal is left out and counted too",
        leadB.ok && !has(leadB.csv, 3333) && !has(leadB.csv, 4444) && leadB.r?.omitted?.held === 1 && leadB.r?.omitted?.noDeal === 1 && /1 deal left out: the team of record is held/.test(String(leadB.r?.note)),
        J({ omitted: leadB.r?.omitted, note: leadB.r?.note }))
      check("MN3 EXPORT NEGATIVE (RED AT BASE on the positive's export) no brokerage net: the team lead's export carries no Brokerage Commission column and no brokerage figure",
        leadB.ok && !/Brokerage Commission/.test(leadB.csv) && !has(leadB.csv, 9101), J({ head: leadB.csv.split("\n")[0] }))
      const leadA = await as(UL_A, B1, "team_lead", AL_A, AG)
      check("MN3 EXPORT POSITIVE (RED AT BASE) team A's lead exports the same moved agent: only the deal credited to team A — never the agent's team-B deal",
        leadA.ok && has(leadA.csv, 1111) && !has(leadA.csv, 2222) && !has(leadA.csv, 3333), J({ r: leadA.r ?? leadA.threw }))
      const otherTeam = await as(UL_B, B1, "team_lead", AL_B, AG_A2)
      const ghost = await as(UL_B, B1, "team_lead", AL_B, id())
      check("MN3 EXPORT NEGATIVE (both trees) team B's lead asking for an agent on team A (whose deals are team A's): 'Forbidden' — exactly the answer for an agent id that does not exist, so the export is no ID oracle",
        J(otherTeam.r) === FORBIDDEN && J(ghost.r) === FORBIDDEN && !has(otherTeam.csv, 5555), J({ other: otherTeam.r, ghost: ghost.r }))
      const tenant = await as(UL_B, B1, "team_lead", AL_B, AG_X)
      check("MN3 EXPORT NEGATIVE (both trees) a team lead asking for another tenant's agent (whose deal is stamped with this tenant's team A id): 'Forbidden'",
        J(tenant.r) === FORBIDDEN, J({ r: tenant.r }))
      const colleague = await as(U_A2, B1, "agent", AG_A2, AG)
      check("MN3 EXPORT NEGATIVE (both trees) an agent who leads no team asking for a colleague's commissions: 'Forbidden'",
        J(colleague.r) === FORBIDDEN, J({ r: colleague.r }))
      const blind = await as(UL_B, B1, "team_lead", AL_B, AG, { teams: "SIMULATED: the team roster could not be read" })
      check("MN3 EXPORT NEGATIVE (fail closed) a team lead whose led-team roster cannot be read: 'Forbidden', nothing exported (POSITIVE CONTROL: the first check above, the same seat with the roster readable)",
        J(blind.r) === FORBIDDEN, J({ r: blind.r ?? blind.threw }))
      const own = await as(U_AG, B1, "agent", AG, AG)
      check("MN3 EXPORT POSITIVE CONTROL (both trees) the agent's own export: every record of theirs this year, with the brokerage column — unchanged",
        own.ok && [1111, 2222, 3333, 4444].every((c) => has(own.csv, c)) && /Brokerage Commission/.test(own.csv), J({ r: own.r ?? own.threw }))
      const fin = await as(U_OWN, B1, "broker_owner", null, AG)
      check("MN3 EXPORT POSITIVE CONTROL (both trees) a finance admin (the tenant owner) exports the agent: every record, with the brokerage column — unchanged",
        fin.ok && [1111, 2222, 3333, 4444].every((c) => has(fin.csv, c)) && /Brokerage Commission/.test(fin.csv), J({ r: fin.r ?? fin.threw }))
    } else check("[load] app/actions/financials.ts exports exportCommissionsCSV", false)
  }

  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  if (failed) { console.log("FAILED:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(`
BLIND SPOTS (published beside the numbers):
  · P2-3's census covers approve* / decide* / mark*Approved exports of "use server" files written as \`export async function\`; reject*
    doors, re-exports (\`export { x as approveY }\`) and non-"use server" approval paths (cron, webhooks) are not in it. A door counts as
    wired when its body — comments stripped — calls the check or a same-file function that does; WHERE in the body is not judged
    (the wiring here puts it first). Four doors are driven; the rest are read.
  · P0-1 settles a row naming a team the agent has left (open OR ended, MN2b) only by a person's dates on the row
    (team.member.correct_dates, the dates it changed — MN3 P2-6), the first calculation, or the agent's first recorded team move
    after the deal (team.member.move) naming that team as the one left; the roster's dates settle nothing (MN3 P1-2). The moves are
    read first: a recorded move off another team after the deal, or into another team before it, holds — only a person's dates
    out-rank that. Any other evidence (an HR record, a signed agreement's dates) is not read — such a deal is held for a person. A
    move recorded only by a writer older than moveSeatToTeam leaves no receipt: two legacy moves (A → B → A) and then a recorded
    move off A read as "moved off A after the deal". A receipt's day is its created_at (UTC); MN3 P2-6 (d) re-dates one (SIMULATED).
  · MN3 P1-1 drives the AI ISA's release through releaseClientMessageAsMachine with the dispatcher counted, not called; the
    backlog is made by another release in flight under grant A. Release receipts claimed under the old key (message and revision,
    no grant) stay as they are: a re-try after this change is a new claim under the grant that runs.
  · MN3 P2-8 pages the calculation rows 500 at a time up to readRosterPages' ceiling (100,000 rows), then refuses in words; the
    transactions read is chunked 200 ids a time. The answer names the 50 most recent deals in the dates and counts the rest.
  · MN3 EXPORT credits deals by the commission record's stamp in the fixture (the resolver's first source); the roster / first
    calculation / recorded-move sources are the ones P0-1 … MN3 P1-2 drive. A deal credited to another team or to none is left
    out and NOT counted (that is another team's number); only held deals and records with no deal are counted. A team lead is
    admitted for an agent on a led team NOW (the led-team roster's precedence rule) or credited to one on any deal this year;
    an agent formerly on the lead's team whose deals are all held reads as outside it ("Forbidden"). The export covers the
    current calendar year, as the agent's own export does. The UI's scoped button is on /dashboard/financials/team (read, not
    rendered here).
  · P1-1's reversal bypass needs a payment row carrying the routing frozen at the first payment; a legacy payment with empty routing
    stays held (the hold still names the finance admin).
  · P2-5 applies restrictive events only when the profile's own stripe_customer_id or stripe_subscription_id equals the event's
    (MN2b P2-2: the subscription first — a recorded subscription that differs holds); a profile that records neither is held as
    before. Ordering (MN2b): the executed provider-event receipts AND the applied self-heal rows, on both paths. The ledgered
    (tenanted) path does not compare subscription ids.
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
