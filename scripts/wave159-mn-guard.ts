#!/usr/bin/env tsx
/**
 * scripts/wave159-mn-guard.ts — WAVE 159 · DEC 23 · LANE MN (money paths): the team step pays the deal's TEAM OF RECORD (QZ12 /
 * QZ36), the closed-deal reconciler reads the settlement ledger (Z20 / RA12, and §15.4 2A — a closed deal without accounted-for
 * commission is an exception), and a vendor-seat Stripe event with no tenant is held as an exception, never applied unledgered
 * (RA13).
 *
 * DRIVES THE REAL exported code over scripts/in-memory-supabase.ts, loaded from W159MN_ROOT (default: this tree), so the same file
 * run against the unfixed tree shows which cases were admitted there:
 *   · lib/commission/waterfall/08-team-split.ts applyTeamSplit (final and preview) — the stage the engine runs as step 8 — and the
 *     same resolver (lib/commission/agreement-terms.ts resolveTeamOfRecord) routing the payout: lib/commission/settlement-ledger.ts
 *     loadSettlementGraph / brokeragePayoutRoute;
 *   · lib/finance/commission-leak-reaper.ts readClosedDealCommission / reconcileClosedDealCommission / commissionExceptionHold /
 *     reapCommissionLeaks, over lib/commission/settlement-ledger.ts loadSettlementGraph (the deal's payment lines) and the pure
 *     judge lib/finance/commission-leak-policy.ts judgeClosedDealCommission;
 *   · POST /api/webhooks/stripe/vendor, then lib/kernel/ingress-reconciliation.ts runIngressReconciliation (the dead-letter replay).
 * SIMULATED AND COUNTED: the payment provider's signature check (a stub that returns the event), platform-staff notifications, the
 * kernel event emitter. No live database, no provider call, no message sent, no money moved. Evidence tier: code-simulated.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-mn-guard.ts
 * Red at base:  W159MN_ROOT=<unfixed tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-mn-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159MN_ROOT || process.cwd()
const DEBUG = process.env.W159MN_DEBUG === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 110)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${detail.slice(0, 600)}`}`) }
}
const J = (x: unknown) => { try { return JSON.stringify(x) ?? String(x) } catch { return String(x) } }
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const src = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__MN = { mem: null as MemClient | null, staff: 0, stripeEvent: null as any, stripeSigner: { ownerType: "platform", ownerId: "platform" } }
const S = "globalThis.__MN"
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.mem }; export { createClient as createServerClient }`,
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }; export function collectErrorSync(){ return null }",
  "lib/notifications/platform-staff.ts": `export async function notifyPlatformStaff(){ ${S}.staff++; return { ok: true } }`,
  "lib/kernel/emit.ts": "export const emitKernelEvent = async () => ({ inserted: true }); export const asWriteResult = () => ({ error: null })",
}
const OVERRIDE: Record<string, string> = {
  "lib/billing/stripe-webhook-secrets.ts": `export async function verifyStripeWebhook(){ const e = ${S}.stripeEvent; return e ? { status: 'verified', event: e, ...${S}.stripeSigner } : { status: 'unverified', message: 'SIMULATED' } }`,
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
G.fetch = async (url: string) => { throw new Error(`SIMULATED: no network in the MN guard (${String(url)})`) }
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
  const mem = memSupabase({ agent_action_ledger: [], self_heal_events: [], ingress_dead_letters: [], notifications: [], manager_signals: [], transaction_tasks: [], ...seed },
    { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...opts })
  const m = mem as any
  const orig = m.from.bind(m)
  m.from = (t: string) => {
    const b: any = orig(t)
    if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) }
    return b
  }
  m.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } })
  G.__MN.mem = mem
  return mem
}
const T = (t: string) => (((G.__MN.mem as MemClient).tables[t] ?? []) as Row[])

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = () => randomUUID()
const B1 = id(), B2 = id()
const TA = id(), TB = id(), TX = id()
const U_AG = id(), UL_A = id(), UL_B = id(), UL_X = id()
const AG = id(), AL_A = id(), AL_B = id(), AL_X = id()
const CLOSED_ON = "2026-05-15", MOVED_ON = "2026-07-01", AFTER_MOVE = "2026-08-03"
const NET_CENTS = 1_000_000 // $10,000 to the agent after the brokerage split

async function main() {
  console.log(`wave159-mn-guard — ROOT=${ROOT}${process.env.W159MN_ROOT ? "  (RED-AT-BASE RUN)" : ""}`)

  // ════ QZ12 / QZ36 ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("QZ12 / QZ36 — the team step pays the deal's TEAM OF RECORD, never the team the agent is on today")
  const S08 = await load("lib/commission/waterfall/08-team-split.ts")
  check("[load] stage 08 exports applyTeamSplit", typeof S08.applyTeamSplit === "function")
  const teamWorld = (extra: Record<string, Row[]> = {}): Record<string, Row[]> => ({
    teams: [
      { id: TA, brokerage_id: B1, name: "Team A", team_lead_id: UL_A, team_split_type: "percent", team_split_percent: 10, team_split_value: null, terms_effective_date: "2025-01-01", cap_amount: null, deleted_at: null },
      { id: TB, brokerage_id: B1, name: "Team B", team_lead_id: UL_B, team_split_type: "percent", team_split_percent: 20, team_split_value: null, terms_effective_date: "2025-01-01", cap_amount: null, deleted_at: null },
      { id: TX, brokerage_id: B2, name: "Elsewhere", team_lead_id: UL_X, team_split_type: "percent", team_split_percent: 30, team_split_value: null, terms_effective_date: "2025-01-01", cap_amount: null, deleted_at: null },
    ],
    agents: [
      // The closing agent closed on team A and has since MOVED to team B: agents.team_id says B today.
      { id: AG, user_id: U_AG, brokerage_id: B1, team_id: TB },
      { id: AL_A, user_id: UL_A, brokerage_id: B1, team_id: TA },
      { id: AL_B, user_id: UL_B, brokerage_id: B1, team_id: TB },
      { id: AL_X, user_id: UL_X, brokerage_id: B2, team_id: TX },
    ],
    team_members: [], commission_splits: [], commission_calculations: [], team_commission_profiles: [], contract_signatures: [],
    agent_commission_profiles: [], team_cap_tracking: [],
    ...extra,
  })
  const ctx = (tx: string, asOf: string) => ({
    transactionId: tx, brokerageId: B1, agentId: AG, agentNetCents: NET_CENTS, brokerageFinalCents: 0, companyObligations: [],
    capStatus: "pre_cap", agreement: { asOf, terms: null },
  })
  const run08 = async (tables: Record<string, Row[]>, tx: string, asOf: string, mode?: "preview" | "final", opts: Record<string, unknown> = {}) => {
    mk(tables, opts)
    return drive(() => (mode ? S08.applyTeamSplit(ctx(tx, asOf), mode) : S08.applyTeamSplit(ctx(tx, asOf))))
  }
  const share = (r: any) => ((r?.teamDistributions ?? []) as Row[]).find((d) => d.team_line_role === "team_share" || (d.distribution_type === "team_member" && d.agent_id !== AG))
  const paidTo = (r: any) => { const s = share(r); return s ? { team: s.team_id, lead: s.agent_id, dollars: s.calculated_amount } : null }
  const stamp = (tx: string, team: string) => ({ id: id(), brokerage_id: B1, transaction_id: tx, agent_id: AG, metadata: { team_id: team, team_source: "user" } })
  const dated = (team: string, from: string | null, to: string | null, extra: Row = {}) => ({ id: id(), team_id: team, agent_id: AG, brokerage_id: B1, role: "member", split_percent: 0, source_of_funds: "agent", effective_from: from, effective_to: to, is_active: to === null, ...extra })

  // A1 — the commission record's QM2 stamp names team A.
  const D1 = id()
  const a1 = await run08(teamWorld({ commission_splits: [stamp(D1, TA)] }), D1, CLOSED_ON, "final")
  check("QZ12 NEGATIVE (RED AT BASE) the agent closed on team A (the commission record's stamp) and has moved to team B — a RECALCULATION pays team A's lead $1,000 (team A's 10%), never team B",
    !a1.threw && J(paidTo(a1.r)) === J({ team: TA, lead: AL_A, dollars: 1000 }) && a1.r?.agentFinalNetCents === NET_CENTS - 100_000 && a1.r?.teamOfRecord?.source === "commission_record",
    J({ paid: paidTo(a1.r), net: a1.r?.agentFinalNetCents, tor: a1.r?.teamOfRecord, threw: a1.threw }))
  check("QZ12 NEGATIVE (RED AT BASE) …and the stage SAYS it: a finding names the agent's current team B and the team of record A",
    ((a1.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => f.includes(TB) && f.includes(TA)), J(a1.r?.teamOfRecord))
  // A2 — the agent's DATED roster rows: on A until the move, on B from it.
  const D2 = id()
  // PIN MOVED (wave 159 Dec 23, lane MN3 — independent review FIX2 P1-2): the dated A row (ended at the move) beside a B row from the
  // move day used to settle on the roster's dates alone ("the current team's rows all begin after the deal"). A roster row's start
  // is the day it was TYPED (addTeamMember stamps today), not the day the agent joined, so the roster's dates settle nothing now:
  // with no record the deal is held by name. The regression control below: the SAME rows with the move ON RECORD (moveSeatToTeam's
  // team.member.move receipt, off team A on the move day) — the dated membership decides again and team A is paid.
  const a2 = await run08(teamWorld({ team_members: [dated(TA, "2026-01-01", "2026-06-30"), dated(TB, MOVED_ON, null)] }), D2, CLOSED_ON, "final")
  check("QZ12 NEGATIVE (pin moved, MN3) with no stamp and NO record of the move, the roster's dates alone (team A ended at the move, team B from it) settle nothing — held by name (a row's start is the day it was typed), team B is not paid either",
    !!a2.threw && /\[commission-engine:team-of-record\]/.test(a2.threw) && /the day it was typed/.test(a2.threw) && paidTo(a2.r) === null, J({ paid: paidTo(a2.r), threw: a2.threw }))
  const moved: Row = { id: id(), brokerage_id: B1, action: "team.member.move", actor_type: "user", actor_user_id: UL_A, subject_type: "user", subject_id: U_AG, status: "executed", attempts: 1, idempotency_key: null, detail: { via: "qz12_guard", from_team_id: TA, to_team_id: TB }, created_at: `${MOVED_ON}T15:00:00.000Z` }
  const a2r = await run08(teamWorld({ team_members: [dated(TA, "2026-01-01", "2026-06-30"), dated(TB, MOVED_ON, null)], agent_action_ledger: [moved] }), D2, CLOSED_ON, "final")
  check("QZ12 NEGATIVE (the moved pin's regression control; RED AT the MN base, green on 761ff4040 and after) with no stamp, the agent's DATED membership in force on the deal's date (team A) and the move off team A ON RECORD after the deal decide — team A is paid, not team B",
    !a2r.threw && J(paidTo(a2r.r)) === J({ team: TA, lead: AL_A, dollars: 1000 }) && a2r.r?.teamOfRecord?.source === "membership_on_deal_date", J({ paid: paidTo(a2r.r), tor: a2r.r?.teamOfRecord, threw: a2r.threw }))
  // A3 — an older calculation row (written before team_of_record existed) recorded the team-lead agreement it priced with.
  const D3 = id()
  const legacyCalc = { id: id(), brokerage_id: B1, transaction_id: D3, agent_id: AG, calculated_at: "2026-05-16T10:00:00.000Z", engine_inputs: { team_agreement: { teamId: TA, source: "live_team", asOf: CLOSED_ON } } }
  const a3 = await run08(teamWorld({ commission_calculations: [legacyCalc] }), D3, CLOSED_ON, "final")
  check("QZ36 NEGATIVE (RED AT BASE) with neither stamp nor dated roster, the deal's FIRST calculation (its recorded team-lead agreement, team A) decides — a recalculation after the move still pays team A",
    !a3.threw && J(paidTo(a3.r)) === J({ team: TA, lead: AL_A, dollars: 1000 }) && a3.r?.teamOfRecord?.source === "first_calculation", J({ paid: paidTo(a3.r), tor: a3.r?.teamOfRecord, threw: a3.threw }))
  // A3b — the ENGINE PATH round trip: the first calculation is priced while the agent is on A; stage 11 stores the team of record;
  // the agent moves; the recalculation reads it back.
  const D3b = id()
  const firstWorld = teamWorld(); (firstWorld.agents.find((a) => a.id === AG) as Row).team_id = TA
  const first = await run08(firstWorld, D3b, CLOSED_ON, "final")
  const stored = first.r?.teamOfRecord ? { team_id: first.r.teamOfRecord.teamId, source: first.r.teamOfRecord.source, findings: first.r.teamOfRecord.findings } : null
  check("QZ36 POSITIVE (RED AT BASE — the named fallback is new) the first calculation (agent on team A, no record yet) pays team A and says the CURRENT team was used — the fallback is named, never silent",
    J(paidTo(first.r)) === J({ team: TA, lead: AL_A, dollars: 1000 }) && first.r?.teamOfRecord?.source === "current_team"
      && ((first.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => /no team of record/.test(f) && /current team/.test(f)), J({ paid: paidTo(first.r), tor: first.r?.teamOfRecord }))
  const calcRow = { id: id(), brokerage_id: B1, transaction_id: D3b, agent_id: AG, calculated_at: "2026-05-16T10:00:00.000Z", engine_inputs: { team_agreement: null, team_of_record: stored } }
  const a3b = await run08(teamWorld({ commission_calculations: [calcRow] }), D3b, CLOSED_ON, "final")
  check("QZ36 NEGATIVE (RED AT BASE) ROUND TRIP: the team of record stage 11 stored on that first calculation is read back — after the move the recalculation still pays team A",
    !a3b.threw && J(paidTo(a3b.r)) === J({ team: TA, lead: AL_A, dollars: 1000 }) && a3b.r?.teamOfRecord?.source === "first_calculation", J({ stored, paid: paidTo(a3b.r), tor: a3b.r?.teamOfRecord, threw: a3b.threw }))
  const D3c = id()
  const noTeamCalc = { id: id(), brokerage_id: B1, transaction_id: D3c, agent_id: AG, calculated_at: "2026-05-16T10:00:00.000Z", engine_inputs: { team_of_record: { team_id: null, source: "none", findings: [] } } }
  const a3c = await run08(teamWorld({ commission_calculations: [noTeamCalc] }), D3c, CLOSED_ON, "final")
  check("QZ36 NEGATIVE (RED AT BASE) a deal first calculated with NO team stays a no-team deal: the agent's later team B is not paid on it",
    !a3c.threw && paidTo(a3c.r) === null && a3c.r?.agentFinalNetCents === NET_CENTS, J({ paid: paidTo(a3c.r), net: a3c.r?.agentFinalNetCents, threw: a3c.threw }))

  // A4 — a deal created AFTER the move pays team B.
  const D4 = id()
  const a4 = await run08(teamWorld(), D4, AFTER_MOVE, "final")
  check("QZ12 POSITIVE (both trees) a deal created after the move, with no record, pays team B (the agent's team now — team B's 20%, $2,000)",
    !a4.threw && J(paidTo(a4.r)) === J({ team: TB, lead: AL_B, dollars: 2000 }) && a4.r?.agentFinalNetCents === NET_CENTS - 200_000, J({ paid: paidTo(a4.r), threw: a4.threw }))
  check("QZ12 POSITIVE (RED AT BASE) …and the stage's finding says no team of record exists and the current team (agents.team_id) was used",
    a4.r?.teamOfRecord?.source === "current_team" && a4.r?.teamOfRecord?.teamId === TB && ((a4.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => /no team of record/.test(f) && /agents\.team_id/.test(f)), J(a4.r?.teamOfRecord))
  const D4b = id()
  const a4b = await run08(teamWorld({ team_members: [dated(TA, "2026-01-01", "2026-06-30"), dated(TB, MOVED_ON, null)] }), D4b, AFTER_MOVE, "final")
  check("QZ12 POSITIVE (RED AT BASE — the source is new; the payment to B holds in both trees) a deal after the move with the dated roster pays team B from the membership in force that day",
    !a4b.threw && J(paidTo(a4b.r)) === J({ team: TB, lead: AL_B, dollars: 2000 }) && a4b.r?.teamOfRecord?.source === "membership_on_deal_date", J({ paid: paidTo(a4b.r), tor: a4b.r?.teamOfRecord }))
  // A5 — the current team's own dates exclude the deal date: the agent JOINED team B after this deal.
  const D5 = id()
  const a5 = await run08(teamWorld({ team_members: [dated(TB, MOVED_ON, null)] }), D5, CLOSED_ON, "final")
  check("QZ12 NEGATIVE (RED AT BASE) the agent JOINED team B after this deal (team B's own membership dates exclude the deal date) — team B is not paid; the agent keeps the full net",
    !a5.threw && paidTo(a5.r) === null && a5.r?.agentFinalNetCents === NET_CENTS && ((a5.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => f.includes(TB)), J({ paid: paidTo(a5.r), tor: a5.r?.teamOfRecord, threw: a5.threw }))
  // A6 — a member split row on team B is not paid on a deal recorded to team A.
  const D6 = id()
  const a6 = await run08(teamWorld({ commission_splits: [stamp(D6, TA)], team_members: [{ id: id(), team_id: TB, agent_id: AG, brokerage_id: B1, role: "member", split_percent: 5, source_of_funds: "agent", effective_from: null, effective_to: null, is_active: true }] }), D6, CLOSED_ON, "final")
  const memberLines = (r: any) => ((r?.teamDistributions ?? []) as Row[]).filter((d) => d.team_line_role === "member_split")
  check("QZ12 NEGATIVE (RED AT BASE) a member split on team B is NOT paid on a deal recorded to team A (said in the findings); team A's share still is",
    !a6.threw && memberLines(a6.r).length === 0 && J(paidTo(a6.r)) === J({ team: TA, lead: AL_A, dollars: 1000 }) && ((a6.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => /member split/.test(f) && f.includes(TB)),
    J({ members: memberLines(a6.r), paid: paidTo(a6.r), tor: a6.r?.teamOfRecord }))
  check("QZ12 POSITIVE CONTROL (both trees) the same team-B member row IS paid on a deal with no record (the roster reads as before: $500, 5%)",
    (await (async () => { const r = await run08(teamWorld({ team_members: [{ id: id(), team_id: TB, agent_id: AG, brokerage_id: B1, role: "member", split_percent: 5, source_of_funds: "agent", effective_from: null, effective_to: null, is_active: true }] }), id(), AFTER_MOVE, "final"); return memberLines(r.r).length === 1 && memberLines(r.r)[0].calculated_amount === 500 })()))

  // A7 — HOLDS, by name.
  const HOLD = /\[commission-engine:team-of-record\]/
  const D7 = id()
  const h1 = await run08(teamWorld({ commission_splits: [stamp(D7, TX)] }), D7, CLOSED_ON, "final")
  check("QZ12 NEGATIVE (RED AT BASE) HOLD: the record names a team that is not a team of this brokerage — a FINAL is refused BY NAME ([commission-engine:team-of-record]), never paid to the agent's team today",
    !!h1.threw && HOLD.test(h1.threw) && /not a team of this brokerage/.test(h1.threw) && h1.threw.includes(TX), J({ threw: h1.threw, paid: paidTo(h1.r) }))
  const h2 = await run08(teamWorld({ commission_splits: [stamp(D7, TX)] }), D7, CLOSED_ON, "preview")
  check("QZ12 NEGATIVE (RED AT BASE) HOLD in a PREVIEW: nothing thrown, NO team is paid, the agent's net is shown untouched, and the finding carries the hold",
    !h2.threw && paidTo(h2.r) === null && (h2.r?.teamDistributions ?? []).length === 0 && h2.r?.agentFinalNetCents === NET_CENTS && ((h2.r?.teamOfRecord?.findings ?? []) as string[]).some((f) => /not a team of this brokerage/.test(f)),
    J({ threw: h2.threw, paid: paidTo(h2.r), net: h2.r?.agentFinalNetCents, tor: h2.r?.teamOfRecord }))
  const D8 = id()
  const h3 = await run08(teamWorld({ commission_splits: [stamp(D8, TA)], team_members: [dated(TB, "2026-01-01", null)] }), D8, CLOSED_ON, "final")
  check("QZ12 NEGATIVE (RED AT BASE) HOLD: the commission record (team A) and the dated membership on the deal's date (team B) disagree — refused by name, both teams named",
    !!h3.threw && HOLD.test(h3.threw) && h3.threw.includes(TA) && h3.threw.includes(TB), J({ threw: h3.threw, paid: paidTo(h3.r) }))
  const D9 = id()
  const h4 = await run08(teamWorld({ commission_splits: [stamp(D9, TA)] }), D9, CLOSED_ON, "final", { refuse: { commission_splits: "SIMULATED refusal on commission_splits" } })
  check("QZ12 NEGATIVE (RED AT BASE) FAIL CLOSED: the commission record cannot be read — a HOLD naming the refused read, never 'no team' and never the current team",
    !!h4.threw && HOLD.test(h4.threw) && /could not be read/.test(h4.threw), J({ threw: h4.threw, paid: paidTo(h4.r) }))
  const D10 = id()
  const h5 = await run08(teamWorld({ commission_splits: [stamp(D10, TA), stamp(D10, TB)] }), D10, CLOSED_ON, "final")
  check("QZ12 NEGATIVE (RED AT BASE) HOLD: two commission records name two different teams — a person decides",
    !!h5.threw && HOLD.test(h5.threw) && /different teams/.test(h5.threw), J({ threw: h5.threw }))
  const D11 = id()
  const h6 = await run08(teamWorld(), D11, CLOSED_ON, "final", { refuse: { commission_calculations: "SIMULATED refusal on commission_calculations" } })
  check("QZ36 NEGATIVE (RED AT BASE) FAIL CLOSED: the deal's earlier calculations cannot be read — a HOLD, not a fallback to the current team",
    !!h6.threw && HOLD.test(h6.threw) && /earlier calculations/.test(h6.threw), J({ threw: h6.threw, paid: paidTo(h6.r) }))

  // A8 — the wiring the driven stage cannot show (stripped source supplements).
  const engine = stripComments(src("lib/commission/engine.ts"))
  const s11 = stripComments(src("lib/commission/waterfall/11-validate-persist.ts"))
  const s08 = stripComments(src("lib/commission/waterfall/08-team-split.ts"))
  const PASSES_MODE = /applyTeamSplit\(\s*context\s*,\s*calculationMode\s*\)/
  const STORES_TOR = /team_of_record\s*:\s*c\.teamOfRecord\s*\?\s*\{\s*team_id\s*:\s*c\.teamOfRecord\.teamId/
  check("QZ12 (RED AT BASE) the engine hands step 8 its calculation mode (a preview never throws the hold; a final does)", PASSES_MODE.test(engine))
  check("QZ36 (RED AT BASE) stage 11 stores the team of record on every calculation it records (engine_inputs.team_of_record from the stage-08 resolution)", STORES_TOR.test(s11))
  const holdAt = s08.indexOf("[commission-engine:team-of-record]"), tryAt = s08.indexOf("try {", s08.indexOf("export async function applyTeamSplit("))
  check("QZ12 (RED AT BASE) the hold is thrown BEFORE (outside) the team-lead override's best-effort catch, so it reaches the engine's failure path",
    holdAt > 0 && tryAt > 0 && holdAt < tryAt && !/resolveTeamLeadAgreement[\s\S]{0,400}from\('agents'\)\s*\.select\('team_id'\)/.test(s08), J({ holdAt, tryAt }))
  check("QZ12 POSITIVE CONTROL the wiring finders see a planted call without the mode and a planted store without the record",
    !PASSES_MODE.test("context = await applyTeamSplit(context)") && !STORES_TOR.test("team_agreement: c.teamAgreement ?? null,") && PASSES_MODE.test("await applyTeamSplit(context, calculationMode)"))

  // ════ QZ12 — THE PAYOUT HALF: the settlement graph routes the agent's own line by the deal's team of record ═════════════════
  section("QZ12 (payout route) — the settlement graph routes the agent's own line (team-paid or direct) by the deal's TEAM OF RECORD, never by agents.team_id today")
  const SLr = await load("lib/commission/settlement-ledger.ts")
  check("[load] the settlement graph reader and the kernel's payout-route gate load", typeof SLr.loadSettlementGraph === "function" && typeof SLr.brokeragePayoutRoute === "function")
  const D_OLD = id(), D_OLD_CALC = id(), D_NEW = id()
  // The agent's executed team agreements — team A's (in force from 2026-01-01) and team B's (signed at the move): each says the TEAM
  // pays the agent, so the route a line takes names the team it goes through.
  const sig = (team: string, from: string) => ({ id: id(), agent_id: AG, team_id: team, brokerage_id: B1, contract_type: "team_agreement", esign_status: "fully_signed", fully_signed_at: `${from}T12:00:00.000Z`, effective_date: from, amends_contract_signature_id: null, field_values: { commission_paid_by: "team" } })
  const txn = (tid: string, on: string) => ({ id: tid, brokerage_id: B1, agent_id: AG, stage: "CLOSED", status: "closed", close_date: on, contract_date: on, property_address: `${tid.slice(0, 4)} Harbor Way` })
  const agentLine = (tid: string) => ({ id: id(), brokerage_id: B1, transaction_id: tid, distribution_type: "agent", agent_id: AG, team_id: null, referral_partner_id: null, calculated_amount: 8000, status: "pending", entry_type: null, adjusts_distribution_id: null, paid_at: null, team_line_role: null })
  const routeWorld = (extra: Record<string, Row[]> = {}) => teamWorld({
    transactions: [txn(D_OLD, CLOSED_ON), txn(D_OLD_CALC, CLOSED_ON), txn(D_NEW, AFTER_MOVE)],
    commission_distributions: [agentLine(D_OLD), agentLine(D_OLD_CALC), agentLine(D_NEW)],
    contract_signatures: [sig(TA, "2026-01-01"), sig(TB, MOVED_ON)],
    commission_splits: [stamp(D_OLD, TA)],
    commission_calculations: [{ id: id(), brokerage_id: B1, transaction_id: D_OLD_CALC, agent_id: AG, calculated_at: "2026-05-16T10:00:00.000Z", engine_inputs: { team_agreement: null, team_of_record: { team_id: TA, source: "current_team", findings: [] } } }],
    brokerage_settings: [], transaction_title_escrow: [], commission_settlement_payments: [],
    ...extra,
  })
  const graphOf = async (tid: string, extra: Record<string, Row[]> = {}, opts: Record<string, unknown> = {}) => {
    mk(routeWorld(extra), opts)
    return drive(() => SLr.loadSettlementGraph(G.__MN.mem, { brokerageId: B1, transactionId: tid, today: "2026-12-23" }))
  }
  const agentRoute = (g: any) => {
    const o = ((g?.r?.graph?.obligations ?? []) as Row[]).find((x) => x.distributionType === "agent" && x.payee?.id === AG)
    return o ? { route: o.route, team: o.routeTeamId ?? null, edges: ((g?.r?.graph?.edges ?? []) as Row[]).map((e) => String(e.key)).sort() } : null
  }
  const viaTeam = (team: string) => ({ route: "via_team", team, edges: [`b>team:${team}`, `team:${team}>agent:${AG}`].sort() })
  const findingsOf = (g: any): string[] => (g?.r?.findings ?? []) as string[]

  const gOld = await graphOf(D_OLD)
  check("QZ12 NEGATIVE (RED AT BASE) PAYOUT ROUTE: the agent closed on team A (the commission record's stamp) and has moved to team B — the old deal's own line still routes THROUGH TEAM A (brokerage → team A → agent), never by agents.team_id today",
    gOld.r?.ok === true && J(agentRoute(gOld)) === J(viaTeam(TA)), J({ ok: gOld.r?.ok, error: gOld.r?.error, route: agentRoute(gOld), threw: gOld.threw }))
  check("QZ12 NEGATIVE (RED AT BASE) …and the graph SAYS it: a finding names the commission record's team A and the agent's current team B",
    findingsOf(gOld).some((f) => /team of record/.test(f) && /commission record/.test(f) && f.includes(TA) && f.includes(TB)), J(findingsOf(gOld)))
  const gCalc = await graphOf(D_OLD_CALC)
  check("QZ36 NEGATIVE (RED AT BASE) PAYOUT ROUTE: with only the deal's FIRST calculation recording team A (the team_of_record stage 11 stores), the old deal routes through team A after the move",
    gCalc.r?.ok === true && J(agentRoute(gCalc)) === J(viaTeam(TA)), J({ ok: gCalc.r?.ok, error: gCalc.r?.error, route: agentRoute(gCalc) }))
  mk(routeWorld())
  const gate = await drive(() => SLr.brokeragePayoutRoute(G.__MN.mem, { brokerageId: B1, transactionId: D_OLD, agentId: AG, today: "2026-12-23" }))
  check("QZ12 NEGATIVE (RED AT BASE) the kernel's payout gate (brokeragePayoutRoute — markCommissionPaid / initiateCommissionPayout) reads the old deal as TEAM-PAID by team A, so the brokerage does not pay the agent's line itself",
    J(gate.r) === J({ ok: true, teamPaid: true, teamId: TA }), J({ gate: gate.r, threw: gate.threw }))
  const gNew = await graphOf(D_NEW)
  check("QZ12 POSITIVE (both trees) a deal created after the move, with no record, routes through team B (the agent's team now, under team B's agreement)",
    gNew.r?.ok === true && J(agentRoute(gNew)) === J(viaTeam(TB)), J({ ok: gNew.r?.ok, error: gNew.r?.error, route: agentRoute(gNew) }))
  check("QZ12 POSITIVE (RED AT BASE) …and the graph's finding says the deal has no team of record and the current team (agents.team_id) was used — the fallback is named, never silent",
    findingsOf(gNew).some((f) => /no team of record/.test(f) && /agents\.team_id/.test(f) && f.includes(TB)), J(findingsOf(gNew)))

  const ROUTE_HOLD = /team_of_record_hold/
  const gRef = await graphOf(D_OLD, {}, { refuse: { commission_splits: "SIMULATED refusal on commission_splits" } })
  check("QZ12 NEGATIVE (RED AT BASE) FAIL CLOSED: the commission record cannot be read — the graph is refused BY NAME (team_of_record_hold), never routed by the agent's team today",
    gRef.r?.ok === false && ROUTE_HOLD.test(String(gRef.r?.error)) && /could not be read/.test(String(gRef.r?.error)), J({ r: gRef.r, route: agentRoute(gRef), threw: gRef.threw }))
  mk(routeWorld(), { refuse: { commission_splits: "SIMULATED refusal on commission_splits" } })
  const gateRef = await drive(() => SLr.brokeragePayoutRoute(G.__MN.mem, { brokerageId: B1, transactionId: D_OLD, agentId: AG, today: "2026-12-23" }))
  check("QZ12 NEGATIVE (RED AT BASE) FAIL CLOSED: the payout gate refuses that deal by name (payee_route_unreadable: team_of_record_hold) — the brokerage never pays a line whose team is unknown",
    gateRef.r?.ok === false && /payee_route_unreadable/.test(String(gateRef.r?.error)) && ROUTE_HOLD.test(String(gateRef.r?.error)), J({ gate: gateRef.r, threw: gateRef.threw }))
  const gRoster = await graphOf(D_NEW, {}, { refuse: { team_members: "SIMULATED refusal on team_members" } })
  check("QZ12 NEGATIVE (RED AT BASE) FAIL CLOSED: the agent's roster (team_members) cannot be read — held by name, not routed by the current team",
    gRoster.r?.ok === false && ROUTE_HOLD.test(String(gRoster.r?.error)) && /team_members/.test(String(gRoster.r?.error)), J({ r: gRoster.r, route: agentRoute(gRoster) }))
  const gConflict = await graphOf(D_OLD, { team_members: [dated(TB, "2026-01-01", null)] })
  check("QZ12 NEGATIVE (RED AT BASE) HOLD: the commission record (team A) and the agent's dated membership on the deal's date (team B) disagree — the graph is refused by name, both teams named",
    gConflict.r?.ok === false && ROUTE_HOLD.test(String(gConflict.r?.error)) && String(gConflict.r?.error).includes(TA) && String(gConflict.r?.error).includes(TB), J({ r: gConflict.r, route: agentRoute(gConflict) }))
  const gSeam = await graphOf(D_OLD, {}, { refuse: { agents: "SIMULATED refusal on agents" } })
  check("QZ12 POSITIVE CONTROL (both trees) the refusal seam bites on the graph's path: a refused agents read refuses the graph in either tree (agents_read_refused), so a passing hold above is not a dead seam",
    gSeam.r?.ok === false && /agents_read_refused/.test(String(gSeam.r?.error)), J(gSeam.r))
  const ledgerSrc = stripComments(src("lib/commission/settlement-ledger.ts"))
  const termsSrc = stripComments(src("lib/commission/agreement-terms.ts"))
  const stageSrc = stripComments(src("lib/commission/waterfall/08-team-split.ts"))
  const CALLS_ONE = /resolveTeamOfRecord\(\s*svc\b/
  const DEFINES = /export async function resolveTeamOfRecord\(/
  const OWN_READ = /from\(\s*["'](?:commission_splits|team_members|commission_calculations)["']\s*\)/
  const STAGE_IMPORT = /from\s+["'][^"']*waterfall\/\d\d[^"']*["']|import\(\s*["'][^"']*waterfall\/\d\d/
  check("QZ12 (RED AT BASE) ONE RESOLVER: agreement-terms.ts defines resolveTeamOfRecord, the team step and the settlement graph both call it, and the graph reads no team record of its own (no commission_splits / team_members / commission_calculations read in settlement-ledger.ts) nor imports a waterfall stage",
    DEFINES.test(termsSrc) && !DEFINES.test(stageSrc) && /resolveTeamOfRecord\(\s*supabase\s*,\s*context\b/.test(stageSrc) && CALLS_ONE.test(ledgerSrc) && !OWN_READ.test(ledgerSrc) && !STAGE_IMPORT.test(ledgerSrc),
    J({ defined: DEFINES.test(termsSrc), stageDefines: DEFINES.test(stageSrc), ledgerCalls: CALLS_ONE.test(ledgerSrc), ownRead: OWN_READ.test(ledgerSrc), stageImport: STAGE_IMPORT.test(ledgerSrc) }))
  check("QZ12 POSITIVE CONTROL the one-resolver finders see a planted second resolver, a planted stage import and a planted call",
    OWN_READ.test(`svc.from("commission_splits").select("metadata")`) && OWN_READ.test(`svc.from('team_members')`) && STAGE_IMPORT.test(`import { x } from "./waterfall/08-team-split"`)
      && STAGE_IMPORT.test(`await import("./waterfall/08-team-split")`) && CALLS_ONE.test("await resolveTeamOfRecord(svc as never, ids, asOf, null)") && !CALLS_ONE.test("resolveTeamOfRecord(supabase, context)"))

  // ════ Z20 / RA12 / §15.4 2A ════════════════════════════════════════════════════════════════════════════════════════════════
  section("Z20 / RA12 — the closed-deal reconciler reads the settlement ledger; §15.4 2A — a closed deal without accounted-for commission is an exception")
  const R = await load("lib/finance/commission-leak-reaper.ts")
  const P = await load("lib/finance/commission-leak-policy.ts")
  const SL = await load("lib/commission/settlement-ledger.ts")
  check("[load] the reconciler, the judge and the settlement graph reader load", typeof R.readClosedDealCommission === "function" && typeof P.judgeClosedDealCommission === "function" && typeof SL.loadSettlementGraph === "function")
  const NOW = new Date()
  const DAY = 86_400_000
  const ymd = (off: number) => new Date(NOW.getTime() + off * DAY).toISOString().slice(0, 10)
  const iso = (off: number) => new Date(NOW.getTime() + off * DAY).toISOString()
  const U_FIN = id(), U_A1 = id(), U_A2 = id(), U_X = id()
  const A1 = id(), A2 = id(), A_X = id()
  const D_OK = id(), D_TOL = id(), D_OVER = id(), D_BEYOND = id(), D_UNM = id(), D_REV = id(), D_NOREC = id(), D_NEITHER = id(), D_OPEN = id(), D_ELSE = id()
  const closed = (tid: string, extra: Row = {}) => ({ id: tid, brokerage_id: B1, agent_id: A1, stage: "CLOSED", status: "closed", close_date: ymd(-5), contract_date: ymd(-40), purchase_price: 400_000, commission_percentage: 2.5, property_address: `${tid.slice(0, 4)} Ridge Rd`, ...extra })
  const payable = (tid: string, gross: number) => ({ id: id(), brokerage_id: B1, transaction_id: tid, agent_id: A1, status: "approved", gross_commission: gross, agent_commission: gross * 0.8, net_to_agent: gross * 0.8, approved_at: iso(-4), approved_by: U_FIN, deposit_received_at: iso(-3), paid_at: null, payment_initiated_at: null, payment_received_at: null, reconciled_at: null })
  const line = (tid: string, dollars: number) => ({ id: id(), brokerage_id: B1, transaction_id: tid, distribution_type: "agent", agent_id: A1, team_id: null, referral_partner_id: null, calculated_amount: dollars, status: "pending", entry_type: null, adjusts_distribution_id: null, paid_at: null, team_line_role: null })
  const finWorld = (): Record<string, Row[]> => ({
    brokerages: [{ id: B1, name: "Harbor Realty", offers_cda: false, plan_tier: "brokerage", subscription_status: "active" }, { id: B2, name: "Elsewhere Realty", offers_cda: false }],
    users: [
      { id: U_FIN, brokerage_id: B1, user_type: "broker", email: "fin@example.test", platform_role: null, location_id: null },
      { id: U_A1, brokerage_id: B1, user_type: "agent", email: "a1@example.test", platform_role: null, location_id: null },
      { id: U_A2, brokerage_id: B1, user_type: "agent", email: "a2@example.test", platform_role: null, location_id: null },
      { id: U_X, brokerage_id: B2, user_type: "broker", email: "x@example.test", platform_role: null, location_id: null },
    ],
    agents: [
      { id: A1, user_id: U_A1, brokerage_id: B1, team_id: null, is_active: true },
      { id: A2, user_id: U_A2, brokerage_id: B1, team_id: null, is_active: true },
      { id: A_X, user_id: U_X, brokerage_id: B2, team_id: null, is_active: true },
    ],
    transactions: [
      closed(D_OK), closed(D_TOL), closed(D_OVER), closed(D_BEYOND), closed(D_UNM), closed(D_REV), closed(D_NOREC, { commission_percentage: null }), closed(D_NEITHER, { commission_percentage: null }),
      closed(D_OPEN, { stage: "UNDER_CONTRACT", status: "under_contract", close_date: null }),
      closed(D_ELSE, { brokerage_id: B2, agent_id: A_X }),
    ],
    agent_commissions: [payable(D_OK, 10_000), payable(D_TOL, 10_000), payable(D_OVER, 10_000), payable(D_BEYOND, 10_000), payable(D_UNM, 10_000), payable(D_REV, 10_000), payable(D_OPEN, 10_000)],
    commission_distributions: [line(D_OK, 8_000), line(D_TOL, 8_000), line(D_OVER, 8_000), line(D_BEYOND, 12_000), line(D_UNM, 8_000), line(D_REV, 8_000), line(D_NOREC, 8_000), line(D_OPEN, 8_000)],
    commission_settlement_payments: [],
    commission_calculations: [], closing_disclosure_agreement: [], referrals: [], commission_adjustments: [], transaction_documents: [],
    brokerage_settings: [], transaction_title_escrow: [], contract_signatures: [], teams: [], transaction_coordinators: [],
  })
  // The edge each deal OWES is derived from the deal's own settlement graph — never written into the proof.
  mk(finWorld())
  const g = await drive(() => SL.loadSettlementGraph(G.__MN.mem, { brokerageId: B1, transactionId: D_OK, today: ymd(0) }))
  const agentEdge = ((g.r?.graph?.edges ?? []) as Row[]).find((e) => e.leg === "brokerage_to_payee" && e.payee?.type === "agent" && e.payee?.id === A1)
  check("SETUP the deal's settlement graph owes the agent's line on one brokerage → agent edge, $8,000 (800,000 cents)", !!agentEdge && agentEdge.amountCents === 800_000, J({ ok: g.r?.ok, edges: g.r?.graph?.edges, threw: g.threw }))
  const EDGE = String(agentEdge?.key ?? `b>agent:${A1}`)
  const pay = (tid: string, cents: number, extra: Row = {}) => ({
    id: id(), brokerage_id: B1, transaction_id: tid, edge_key: EDGE, leg: "brokerage_to_payee", payer_type: "brokerage", payer_id: B1, payee_type: "agent", payee_id: A1,
    team_id: null, method: "check", amount_cents: cents, paid_on: ymd(-2), reference: `chk-${tid.slice(0, 4)}`, proof_url: null, verification_status: "attested",
    entry_type: "payment", reverses_payment_id: null, origin: "external_attested", idempotency_key: `settle:${id()}`, routing: null, obligation_keys: [], note: null,
    recorded_by: U_FIN, recorded_at: iso(-2), ...extra,
  })
  const revId = id()
  const payments = (): Row[] => [
    pay(D_OK, 800_000), pay(D_TOL, 800_050), pay(D_OVER, 850_000), pay(D_BEYOND, 1_200_000), pay(D_UNM, 800_000, { edge_key: `b>agent:${A2}`, payee_id: A2 }),
    pay(D_REV, 300_000, { id: revId, edge_key: `b>agent:${A2}`, payee_id: A2 }), pay(D_REV, -300_000, { edge_key: `b>agent:${A2}`, payee_id: A2, entry_type: "reversal", reverses_payment_id: revId }),
    pay(D_NOREC, 800_000), pay(D_OPEN, 800_000), pay(D_ELSE, 500_000),
  ]
  const world = (opts: Record<string, unknown> = {}, more: (t: Record<string, Row[]>) => void = () => {}) => { const t = finWorld(); t.commission_settlement_payments = payments(); more(t); return mk(t, opts) }
  const verdictOf = async (tid: string, brokerageId = B1) => { const r = await drive(() => R.readClosedDealCommission(G.__MN.mem, brokerageId, tid, NOW)); return { v: r.r?.verdict, threw: r.threw } }
  const kinds = (v: any): string[] => ((v?.findings ?? []) as Row[]).map((f) => String(f.kind))

  world()
  const vOk = await verdictOf(D_OK)
  check("Z20 NEGATIVE (both trees) a closed deal whose recorded settlement payment matches its line exactly reconciles — no settlement finding, no freeze",
    vOk.v?.verdict === "reconciled" && vOk.v?.freeze === false, J({ v: vOk.v?.verdict, kinds: kinds(vOk.v), threw: vOk.threw }))
  const vTol = await verdictOf(D_TOL)
  check("Z20 NEGATIVE (both trees) (c) a line paid 50 cents over what it owes is WITHIN the one-dollar tolerance — reconciles", vTol.v?.verdict === "reconciled", J({ v: vTol.v?.verdict, kinds: kinds(vTol.v) }))
  const vOver = await verdictOf(D_OVER)
  check("Z20 POSITIVE (RED AT BASE) (c) a line recorded as paid $500 more than it owes is settlement_amount_conflict, and it FREEZES the deal's payouts",
    vOver.v?.verdict === "exception" && kinds(vOver.v).includes("settlement_amount_conflict") && vOver.v?.freeze === true, J({ v: vOver.v?.verdict, kinds: kinds(vOver.v) }))
  const vBeyond = await verdictOf(D_BEYOND)
  check("Z20 POSITIVE (RED AT BASE) (c) the brokerage recorded paying out $12,000 on a deal whose commission ledger's gross is $10,000 — settlement_amount_conflict",
    vBeyond.v?.verdict === "exception" && kinds(vBeyond.v).includes("settlement_amount_conflict"), J({ v: vBeyond.v?.verdict, kinds: kinds(vBeyond.v) }))
  const vUnm = await verdictOf(D_UNM)
  check("RA12 POSITIVE (RED AT BASE) (b) a payment on a line the deal does not owe (another agent's edge) is settlement_unmatched, and it freezes",
    vUnm.v?.verdict === "exception" && kinds(vUnm.v).includes("settlement_unmatched") && vUnm.v?.freeze === true, J({ v: vUnm.v?.verdict, kinds: kinds(vUnm.v) }))
  const vRev = await verdictOf(D_REV)
  check("RA12 NEGATIVE (both trees) (b) a payment on that same unowed edge that was fully REVERSED carries no money — reconciles", vRev.v?.verdict === "reconciled", J({ v: vRev.v?.verdict, kinds: kinds(vRev.v) }))
  const vNoRec = await verdictOf(D_NOREC)
  check("RA12 POSITIVE (RED AT BASE) (a)+(b) a closed deal with NO commission record but a settlement payment: commission_missing AND settlement_unmatched",
    vNoRec.v?.verdict === "exception" && kinds(vNoRec.v).includes("commission_missing") && kinds(vNoRec.v).includes("settlement_unmatched"), J({ kinds: kinds(vNoRec.v) }))
  const vNeither = await verdictOf(D_NEITHER)
  check("§15.4 2A NEGATIVE (both trees — it ALREADY held at base) (a) a closed deal with NEITHER a commission record NOR a settlement payment is an exception (commission_missing), never an invisible success",
    vNeither.v?.verdict === "exception" && J(kinds(vNeither.v)) === J(["commission_missing"]) && vNeither.v?.freeze === true, J({ kinds: kinds(vNeither.v) }))
  const vOpen = await verdictOf(D_OPEN)
  check("RA12 POSITIVE (RED AT BASE) (b) money recorded as paid on a deal that has NOT closed is settlement_unmatched (it used to read 'not closed')",
    vOpen.v?.verdict === "exception" && J(kinds(vOpen.v)) === J(["settlement_unmatched"]), J({ v: vOpen.v?.verdict, kinds: kinds(vOpen.v) }))
  const vElse = await verdictOf(D_ELSE)
  check("RA12 POSITIVE (RED AT BASE) (b) a payment this brokerage recorded against a deal it does not have matches no deal — settlement_unmatched",
    vElse.v?.verdict === "exception" && J(kinds(vElse.v)) === J(["settlement_unmatched"]), J({ v: vElse.v?.verdict, kinds: kinds(vElse.v) }))
  const vElseOwner = await verdictOf(D_ELSE, B2)
  check("RA12 NEGATIVE (both trees) the deal's own brokerage never reads this brokerage's payment row (tenant-pinned): no settlement finding on its side",
    !!vElseOwner.v && !kinds(vElseOwner.v).some((k) => k.startsWith("settlement_")), J({ v: vElseOwner.v?.verdict, kinds: kinds(vElseOwner.v) }))

  // Tenant pin + positive control: another tenant's row on the same deal id is never read; the same row under THIS tenant is.
  world({}, (t) => { t.commission_settlement_payments.push(pay(D_OK, 9_999_900, { brokerage_id: B2, edge_key: `b>agent:${A_X}`, payee_id: A_X })) })
  const vPin = await verdictOf(D_OK)
  check("Z20 NEGATIVE (both trees) TENANT PIN another brokerage's payment row naming this deal is not read — the deal still reconciles", vPin.v?.verdict === "reconciled", J({ kinds: kinds(vPin.v) }))
  world({}, (t) => { t.commission_settlement_payments.push(pay(D_OK, 9_999_900, { edge_key: `b>agent:${A_X}`, payee_id: A_X })) })
  const vPinCtl = await verdictOf(D_OK)
  check("Z20 POSITIVE CONTROL (RED AT BASE) the same row under THIS brokerage is seen (settlement_unmatched) — the pin, not blindness, kept it out above",
    vPinCtl.v?.verdict === "exception" && kinds(vPinCtl.v).includes("settlement_unmatched"), J({ kinds: kinds(vPinCtl.v) }))
  // Fail closed / absent ledger.
  world({ refuse: { commission_settlement_payments: "SIMULATED refusal on commission_settlement_payments" } })
  const vRef = await verdictOf(D_OK)
  check("Z20 NEGATIVE (RED AT BASE) FAIL CLOSED a REFUSED settlement-payments read is facts_unreadable naming the settlement payments — it freezes, never reads as 'no payments'",
    vRef.v?.verdict === "exception" && kinds(vRef.v).includes("facts_unreadable") && /settlement payments/.test(J(vRef.v?.findings)) && vRef.v?.freeze === true, J({ kinds: kinds(vRef.v), findings: vRef.v?.findings }))
  world({ missingTables: ["commission_settlement_payments"] })
  const vAbs = await verdictOf(D_OK)
  check("Z20 NEGATIVE (both trees) a database without the settlement ledger (m1120 absent, 42P01) reads as no payments — the deal reconciles on its record, as settlement-ledger.ts reads it",
    vAbs.v?.verdict === "reconciled", J({ kinds: kinds(vAbs.v), findings: vAbs.v?.findings }))

  // Durable: the existing raise, the freeze every payout door asks, and the reaper's reach.
  world()
  const RAISE = "finance.commission_exception.raise"
  const raises = (tid: string) => T("agent_action_ledger").filter((r) => r.action === RAISE && r.subject_id === tid)
  await drive(() => R.reconcileClosedDealCommission(G.__MN.mem, { brokerageId: B1, transactionId: D_OVER, trigger: "reaper", now: NOW }))
  await drive(() => R.reconcileClosedDealCommission(G.__MN.mem, { brokerageId: B1, transactionId: D_OVER, trigger: "reaper", now: NOW }))
  const rOver = raises(D_OVER)
  check("Z20 POSITIVE (RED AT BASE) DURABLE the existing exception is raised ONCE on the action ledger — kinds [settlement_amount_conflict], freeze true, amounts_written false; a re-run raises no second",
    rOver.length === 1 && J(rOver[0].detail?.kinds) === J(["settlement_amount_conflict"]) && rOver[0].detail?.freeze === true && rOver[0].detail?.amounts_written === false && rOver[0].brokerage_id === B1,
    J(rOver.map((r) => r.detail)))
  const holdOver = await drive(() => R.commissionExceptionHold(G.__MN.mem, B1, D_OVER))
  const holdOk = await drive(() => R.commissionExceptionHold(G.__MN.mem, B1, D_OK))
  check("Z20 POSITIVE (RED AT BASE) the payout freeze every door asks HOLDS the over-recorded deal, in words; the matched deal is not held",
    holdOver.r?.held === true && /disagree with its commission ledger/.test(String(holdOver.r?.reason)) && holdOk.r?.held === false, J({ over: holdOver.r, ok: holdOk.r }))
  await drive(() => R.reconcileClosedDealCommission(G.__MN.mem, { brokerageId: B1, transactionId: D_ELSE, trigger: "reaper", now: NOW }))
  const rElse = raises(D_ELSE)
  check("RA12 POSITIVE (RED AT BASE) a payment against a deal this brokerage does not have is RAISED on this brokerage's ledger (settlement_unmatched) — with no task, which would need the tenant's own deal",
    rElse.length === 1 && J(rElse[0].detail?.kinds) === J(["settlement_unmatched"]) && rElse[0].brokerage_id === B1 && T("transaction_tasks").filter((x) => x.transaction_id === D_ELSE).length === 0, J({ raises: rElse.map((r) => r.detail), tasks: T("transaction_tasks").filter((x) => x.transaction_id === D_ELSE) }))
  world()
  await drive(() => R.reapCommissionLeaks(B1, G.__MN.mem, { now: NOW }))
  const rOpen = raises(D_OPEN)
  check("RA12 POSITIVE (RED AT BASE) the reaper reaches a deal named only by a settlement payment (not closed, so the closed-deal scan never saw it) and raises it",
    rOpen.length === 1 && J(rOpen[0].detail?.kinds) === J(["settlement_unmatched"]), J({ raises: rOpen.map((r) => r.detail), all: T("agent_action_ledger").map((r) => [r.action, r.subject_id === D_OPEN]) }))
  check("RA12 NEGATIVE (both trees) the reaper raises nothing for the matched deal (D_OK) and nothing for the reversed one (D_REV)", raises(D_OK).length === 0 && raises(D_REV).length === 0, J({ ok: raises(D_OK).length, rev: raises(D_REV).length }))

  // The pure judge — the finder and its positive control, on the same facts.
  if (typeof P.judgeClosedDealCommission === "function") {
    const base = { now: NOW, unreadable: [], deal: { status: "closed", stage: "CLOSED", close_date: ymd(-5) }, payables: [{ id: "p1", agentId: A1, gross: 10_000, status: "approved", approvedAt: iso(-4), depositReceivedAt: iso(-3) }], rateResolvedFrom: null, cda: null, referralObligations: [], referralLinesLive: 0, approvedAdjustments: [], zeroFee: null }
    const judge = (settlement: unknown, extra: Row = {}) => { try { return P.judgeClosedDealCommission({ ...base, ...extra, settlement }) } catch (e) { return { verdict: `threw ${(e as Error).message}`, findings: [] } } }
    const clean = judge({ edges: [{ key: EDGE, netCents: 800_100, owedCents: 800_000 }], brokeragePaidOutCents: 800_100 })
    const over = judge({ edges: [{ key: EDGE, netCents: 800_101, owedCents: 800_000 }], brokeragePaidOutCents: 800_101 })
    check("Z20 POSITIVE CONTROL (RED AT BASE) the pure judge at the tolerance edge: exactly $1.00 over what the line owes is tolerated, $1.01 over is settlement_amount_conflict",
      kinds(clean).length === 0 && kinds(over).includes("settlement_amount_conflict"), J({ clean: kinds(clean), over: kinds(over), cv: (clean as Row).verdict }))
    const excused = judge({ edges: [{ key: EDGE, netCents: 800_000, owedCents: 800_000 }], brokeragePaidOutCents: 800_000 }, { payables: [], zeroFee: { valid: true, attestationId: "att-1", problems: [] } })
    check("RA12 NEGATIVE (RED AT BASE) a zero-fee ATTESTATION never explains money that moved: a no-record deal with a payment stays an exception (settlement_unmatched) — the attestation excuses only the missing record",
      (excused as Row).verdict === "exception" && J(kinds(excused)) === J(["settlement_unmatched"]), J({ v: (excused as Row).verdict, kinds: kinds(excused) }))
    const fz = [...((over as Row).findings ?? []), ...((excused as Row).findings ?? [])].filter((f: Row) => String(f.kind).startsWith("settlement_")).map((f: Row) => [f.kind, f.freezes])
    check("Z20 (RED AT BASE) both settlement kinds FREEZE every payout on the deal (each finding the judge returns carries freezes: true)",
      fz.length === 2 && fz.every(([, f]) => f === true) && (over as Row).freeze === true, J(fz))
  }

  // ════ RA13 ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("RA13 — a vendor-seat Stripe event with no tenant of record is HELD as an exception, never applied unledgered")
  const sv = await load("app/api/webhooks/stripe/vendor/route.ts")
  const recon = await load("lib/kernel/ingress-reconciliation.ts")
  const runRecon = async (m: MemClient, now = new Date()) => typeof recon.runIngressReconciliation === "function" ? quiet(() => recon.runIngressReconciliation(m, now)) : null
  if (typeof sv.POST === "function") {
    const PROFILE = id(), SEAT = id(), EVT = `evt_mn_${id().slice(0, 8)}`
    const vm = (seatTenant: string | null, opts: Record<string, unknown> = {}) => mk({
      vendor_marketplace_profiles: [{ id: PROFILE, user_id: SEAT, status: "approved", subscription_status: "active" }],
      users: [{ id: SEAT, brokerage_id: seatTenant, user_type: "vendor" }],
      vendor_payouts: [],
    }, opts)
    const post = () => new Request(`${APP_URL}/api/webhooks/stripe/vendor`, { method: "POST", headers: { "stripe-signature": "SIMULATED" }, body: "{}" }) as any
    const T0 = Math.floor(Date.now() / 1000)
    G.__MN.stripeEvent = { id: EVT, type: "customer.subscription.deleted", created: T0, data: { object: { id: "sub_mn", status: "canceled", metadata: { vendor_profile_id: PROFILE } } } }
    const prof = () => T("vendor_marketplace_profiles").find((r) => r.id === PROFILE)
    const profWrites = () => (G.__MN.mem as MemClient).writes.filter((w) => w.table === "vendor_marketplace_profiles" && w.op === "update" && w.matched > 0).length
    const heals = () => T("self_heal_events").filter((h) => h.subject === `stripe_vendor:${EVT}`)
    const letters = () => T("ingress_dead_letters").filter((l) => l.external_ref === EVT)

    const m = vm(null)
    const s1 = await drive(() => sv.POST(post()))
    // PIN MOVED (round B, lane MN2 — review A, P2-5): a tenantless RESTRICTIVE event IS applied now, to the profile its Stripe ids
    // name (scripts/wave159-mn2-guard.ts proves it). This fixture's profile records NO Stripe id, so the event's metadata alone
    // names it — and that is still held: the hold below is the "not tied by its Stripe ids" case, and the regression control.
    check("RA13 NEGATIVE (RED AT BASE) a subscription cancellation for a vendor seat with NO tenant, on a profile its Stripe ids do not tie, is not applied: 500 (the provider redelivers), the vendor's status untouched, no status write",
      s1.r?.status === 500 && prof()?.subscription_status === "active" && prof()?.status === "approved" && profWrites() === 0, J({ status: s1.r?.status, body: s1.body, profile: prof(), writes: profWrites() }))
    check("RA13 POSITIVE (RED AT BASE) …it is RECORDED as an exception: one escalated self_heal_events row (the platform's tenantless ledger, flow stripe_vendor_event_orphan) naming no_tenant_of_record, and the event is parked by its verified id",
      heals().length === 1 && heals()[0].outcome === "escalated" && heals()[0].brokerage_id == null && /^no_tenant_of_record/.test(String(heals()[0].detail?.reason)) && heals()[0].detail?.flow === "stripe_vendor_event_orphan"
        && letters().length === 1 && letters()[0].payload?.lane === "subscription" && /no_tenant_of_record/.test(String(s1.body?.error)), J({ heals: heals(), letters: letters().map((l) => l.payload?.lane), body: s1.body }))
    check("RA13 NEGATIVE (both trees) no action-ledger row was invented for it (agent_action_ledger.brokerage_id is NOT NULL — a tenantless receipt would be a row filed under a tenant that does not own it)",
      T("agent_action_ledger").length === 0, J(T("agent_action_ledger")))
    const s2 = await drive(() => sv.POST(post()))
    check("RA13 NEGATIVE (RED AT BASE) the provider's REDELIVERY of the same held event is held again — still one exception row and one parked letter (no duplicate), still not applied",
      s2.r?.status === 500 && heals().length === 1 && letters().length === 1 && prof()?.subscription_status === "active", J({ status: s2.r?.status, heals: heals().length, letters: letters().length }))
    const rr0 = await runRecon(m)
    check("RA13 NEGATIVE (RED AT BASE) the daily reconciler does NOT apply the held event blind: no receipt exists, so the letter waits (pending) and the vendor's status is untouched",
      !!rr0 && letters()[0]?.status === "pending" && prof()?.subscription_status === "active", J({ rr0, letter: letters()[0]?.status, profile: prof() }))
    // A person gives the seat its brokerage; the next redelivery applies it ledgered; the reconciler closes the letter from the receipt.
    ;(T("users").find((u) => u.id === SEAT) as Row).brokerage_id = B1
    const s3 = await drive(() => sv.POST(post()))
    const receipt = T("agent_action_ledger").find((r) => r.idempotency_key === `stripe_vendor:${EVT}`)
    check("RA13 POSITIVE (both trees) once the seat has its tenant, the redelivery applies it WITH a receipt (stripe_vendor:<event id>, executed, under that tenant) — canceled + suspended",
      s3.r?.status === 200 && prof()?.subscription_status === "canceled" && prof()?.status === "suspended" && receipt?.status === "executed" && receipt?.brokerage_id === B1, J({ status: s3.r?.status, body: s3.body, receipt, profile: prof() }))
    const rr1 = await runRecon(m)
    check("RA13 POSITIVE (RED AT BASE) the parked letter is reconciled from that receipt — never re-applied blind (exactly one status write)",
      !!rr1 && letters()[0]?.status === "reconciled" && profWrites() === 1, J({ rr1, letter: letters()[0]?.status, writes: profWrites() }))
    // A refused seat read is not "no tenant applied blind" either.
    G.__MN.stripeEvent = { ...G.__MN.stripeEvent, id: `${EVT}_r` }
    vm(B1, { refuse: { users: "SIMULATED refusal on users" } })
    const s4 = await drive(() => sv.POST(post()))
    check("RA13 NEGATIVE (RED AT BASE) a REFUSED read of the vendor seat's tenant HOLDS the event by name (could not be read) — 500, parked, the status untouched",
      s4.r?.status === 500 && /could not be read/.test(String(s4.body?.error)) && prof()?.subscription_status === "active" && T("ingress_dead_letters").some((l) => l.external_ref === `${EVT}_r`), J({ status: s4.r?.status, body: s4.body, profile: prof() }))
    // Control: a seat WITH a tenant applies ledgered on the first delivery (unchanged behaviour).
    G.__MN.stripeEvent = { ...G.__MN.stripeEvent, id: `${EVT}_t` }
    vm(B1)
    const s5 = await drive(() => sv.POST(post()))
    check("RA13 POSITIVE CONTROL (both trees) a seat WITH a tenant applies on the first delivery with its receipt — the hold is the tenantless branch only",
      s5.r?.status === 200 && prof()?.subscription_status === "canceled" && T("agent_action_ledger").some((r) => r.idempotency_key === `stripe_vendor:${EVT}_t` && r.status === "executed") && T("self_heal_events").length === 0,
      J({ status: s5.r?.status, body: s5.body, ledger: T("agent_action_ledger").map((r) => r.idempotency_key) }))
  } else check("[load] the vendor webhook route exports POST", false)
  const route = stripComments(src("app/api/webhooks/stripe/vendor/route.ts"))
  const tenantless = (() => { const i = route.indexOf("if (!brokerageId) {"); if (i < 0) return ""; const j = route.indexOf("\n  }\n", i); return route.slice(i, j < 0 ? undefined : j) })()
  const APPLIES = /await\s+write\(\)/
  // PIN MOVED (lane MN2, P2-5): the tenantless branch applies the restrictive direction through its own pinned update; it still
  // never calls the ledgered applier write() (which grants as well as restricts) and still returns held for the rest.
  check("RA13 (RED AT BASE) the tenantless branch never calls the ledgered applier (no write() call inside it) and returns held for what it does not apply", tenantless.length > 0 && !APPLIES.test(tenantless) && /return\s*\{\s*held:/.test(tenantless), tenantless.slice(0, 300))
  check("RA13 POSITIVE CONTROL the finder sees a planted `const w = await write()` in a branch", APPLIES.test("if (!brokerageId) {\n const w = await write()\n return result"))

  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  if (failed) { console.log("FAILED:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(`\nBLIND SPOTS: SIMULATED throughout (in-memory client; no row security, CHECK, FK or trigger; no live database, provider or send).
  · QZ12 stage 08 is driven alone; the engine's catch of the hold (→ commission_calculation_failed, success:false) is the stage-03b
    pattern and is read from source here, not driven. A team move ON the deal's date leaves both dated rows in force that day (the
    mover ends the old row with effective_to = the move date) — that deal HOLDS for a person, by design.
  · QZ12 an undated roster row speaks only of NOW (is_active) and is never taken as the deal's record; with no record at all the
    agent's current team is the fallback and the finding says so.
  · QZ12 payout route: the settlement graph routes an 'agent' line by the same resolver; a 'team_member' line names its own team
    and is not re-resolved. A route FROZEN at the first payment still wins over the team of record (money already moved). A hold
    refuses the whole graph, so the finance settlement view refuses the page that holds such a deal (its existing fail-closed rule).
  · QZ36 a calculation recorded before this lane carries team_agreement only when an override applied; one that priced no override
    says nothing about the team, and the recalculation falls back to the current team (said).
  · Z20 a payment is matched to the deal's CURRENT settlement graph; an under-payment is an open balance, not a conflict. Money
    ARRIVING from the settlement agent is not on the payments ledger. The reaper reaches deals named by a payment in the last 120 days.
  · RA13 the held exception lives on self_heal_events (tenantless) and the parked letter; the action ledger cannot hold a tenantless
    row (agent_action_ledger.brokerage_id NOT NULL, FK brokerages — measured live 2026-12-23). The reaction half of RA13 (a re-claimed
    'proposed' receipt advances or expires) is lane QH's and proven by test:wave159-qh, not here.`)
  console.log(failed === 0 ? "WAVE159_MN_PASS" : "WAVE159_MN_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_MN_FAIL"); process.exit(1) })
