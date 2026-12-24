#!/usr/bin/env tsx
/**
 * scripts/wave159-fp1-guard.ts — test:wave159-fp1 · WAVE 159 · ROUND QZ · FIX LANE FP1 — the server-side P2 findings of the two
 * independent reviews of the round-QZ diff, DRIVEN through the real exported functions over the in-memory database
 * (scripts/in-memory-supabase.ts, unmodified — the guard wraps the client it returns; it never changes the shared fake).
 *
 *   A1  seat ledger and roster reads silently capped (review A P2-1 / P2-2) — lib/kernel/approval-authority.ts: the standing-grant
 *       facts (machineGrantCoversSend), the authority context (listDecisionCardsForActor) and the backup choices
 *       (loadAuthorityControls) read every row they judge, paged, and fail closed;
 *   A2  a coaching course from ANOTHER team is reused or adopted (P2-3) — lib/kernel/agent-coaching.ts routeTeachableMoment /
 *       adoptPublishedCoachingCourse honour the team scope (rowInTeamScope), as matchCourseByTerms already did;
 *   A3  a broker_admin can suspend the broker_owner (P2-7) — app/actions/admin/update-user.ts revokeMemberAccess refuses a target
 *       ranked at or above the caller (lib/auth/role-grants.ts, the ONE authority ordering) or the tenant's principal;
 *   A4  the seat spend cap is a read-modify-write of billing_metadata (P2-6) — app/actions/billing.ts setSeatSpendCapAction
 *       compares-and-sets on brokerages.updated_at (the lib/settings/brokerage-settings-merge.ts precedent), inside withActionLedger;
 *   A5  the phone allowance falls back to a default on a refused read (P2-9) — lib/billing/phone-plan-resolve.ts readTelephoneSpend
 *       fails closed;
 *   A6  "the prospect follow-up re-plans every run" (P2-10) — NOT A DEFECT: the audit-only branch of actOnPlan is unreachable; this
 *       guard enumerates the chooser's whole input space under the permission actOnPlan can be given, with a positive control;
 *   B7  a compliance officer sets another agent's availability and backups — app/actions/command-center.ts setDecisionCoverageAction;
 *   B8  the assistant's receipt offers an undo the server then refuses — lib/voice-admin/intent-interface-live.ts executeIntent;
 *   B9  the coordinator undo does not restore the previous primary — intent-interface-live.ts undoIntentAction;
 *   B10 unbounded / capped reads: the paid-spend reservation (lib/vendor-governance/paid-egress.ts), the agent's own commission
 *       totals (lib/finance/commission-leak-policy.ts loadOwnCommissionTotals), the announcement roster (app/actions/communications.ts);
 *   B11 the Video Studio cut save overwrites a concurrent provider_metadata write — lib/video/video-staging.ts saveVideoStudioCut.
 *
 * THE MODEL OF POSTGREST'S max-rows: the wrapped client answers at most 1,000 rows per request (a default Supabase project's
 * max-rows), whatever `.limit()` asked — silently, as PostgREST does. It also answers `select(..., { count, head })` (the fake
 * does not), refuses a named table on demand, and lets a check write "concurrently" at the instant an UPDATE is built.
 *
 * Each part runs in its own process, ONE AFTER ANOTHER (never side by side): the parts stub different seams (the session doors,
 * the coordinator door, the model), and one process per part keeps one part's stubs out of another's modules.
 *
 * Run:     NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-fp1-guard.ts
 * Base:    W159FP1_ROOT=<a tree> … (modules are loaded from that tree)
 * Result:  WAVE159_FP1_PASS | WAVE159_FP1_FAIL, then "N passed, M failed", then BLIND SPOTS.
 */
import { registerHooks } from "node:module"
import { spawnSync } from "node:child_process"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159FP1_ROOT || process.cwd()
const PART = process.env.W159FP1_PART || ""
const PARTS = ["authority", "coaching", "admin", "money", "intent", "comms"] as const
type Part = (typeof PARTS)[number]

const BLIND_SPOTS = [
  "SIMULATED database: no row security, no CHECKs, no triggers (the live brokerages.updated_at trigger is not modelled — the compare-and-set stamps updated_at itself); the one column default modelled is agent_action_ledger.attempts = 1 (m687).",
  "max-rows is modelled at 1,000 per request; a project configured lower would end every paged read after its first page (readRosterPages's own published blind spot).",
  "A6 is proven over the chooser's input space as actOnPlan can call it (email permitted, no letter now); it does not run the cron.",
  "B11: provider_metadata writers that replace the object wholesale WITHOUT stamping updated_at (lib/video/intro-video-reactor.ts, app/actions/video-generation.ts at render kick-off) are invisible to the updated_at compare-and-set — they replace the whole object anyway.",
  "B12 (the telephone cap is checked but not reserved) is NOT FIXED and has no check here — see the lane report for the next action.",
]

// ═══ THE ORCHESTRATOR — no product module is loaded here ═══════════════════════════════════════════════════════════════════
if (!PART) {
  let passed = 0, failed = 0
  const fails: string[] = []
  console.log(`wave159-fp1-guard — the round-QZ reviews' server-side P2 fixes (modules from ${ROOT === process.cwd() ? "this tree" : ROOT})`)
  for (const p of PARTS) {
    const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1]], { env: { ...process.env, W159FP1_PART: p }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    const out = r.stdout ?? ""
    process.stdout.write(out.split("\n").filter((l) => !l.startsWith("FP1_PART_RESULT ") && !l.startsWith("FP1_FAIL ")).join("\n"))
    const m = /^FP1_PART_RESULT (\S+) passed=(\d+) failed=(\d+)$/m.exec(out)
    if (!m) {
      failed++
      fails.push(`part "${p}" did not finish (exit ${r.status ?? "?"}${r.signal ? `, ${r.signal}` : ""})`)
      console.log(`\n  ✗ part "${p}" did not finish — ${String(r.stderr ?? "").trim().split("\n").slice(-6).join(" | ").slice(0, 900)}`)
      continue
    }
    passed += Number(m[2]); failed += Number(m[3])
    for (const l of out.split("\n")) if (l.startsWith("FP1_FAIL ")) fails.push(l.slice(9))
  }
  console.log(`\n${"─".repeat(100)}`)
  if (fails.length) { console.log("FAILED:"); for (const f of fails) console.log(`  · ${f}`) }
  console.log(failed === 0 ? "WAVE159_FP1_PASS" : "WAVE159_FP1_FAIL")
  console.log(`${passed} passed, ${failed} failed`)
  console.log("BLIND SPOTS:")
  for (const b of BLIND_SPOTS) console.log(`  · ${b}`)
  process.exit(failed === 0 ? 0 : 1)
}

// ═══ ONE PART — the harness ═════════════════════════════════════════════════════════════════════════════════════════════════
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`); console.log(`FP1_FAIL ${name.slice(0, 120)}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

const G = globalThis as any
G.__FP = {
  db: null as MemClient | null, seat: null as string | null, session: { brokerageId: "", userId: "" }, model: {} as unknown, modelCalls: 0,
  sends: 0, net: 0, events: 0, metered: 0, calls: 0, doorCalls: [] as Array<{ door: string; args: any }>, tcRefuse: null as string | null,
  beforeUpdate: null as null | ((table: string, patch: Row) => void), refuse: null as null | ((table: string) => boolean),
  clientFor: null as any,
}
const F = G.__FP
const S = "globalThis.__FP"
const MAX_ROWS = 1000

/** The fake, made to answer as PostgREST does where the checks depend on it (see the header). Mutates and returns `m`. */
function harden(m: any): MemClient {
  const base = m.from
  m.from = (table: string) => {
    const b = base(table)
    let count: null | { head: boolean } = null
    const sel = b.select, upd = b.update, ins = b.insert, th = b.then, ms = b.maybeSingle, sg = b.single
    // THE COLUMN DEFAULT the re-claim compares on: agent_action_ledger.attempts integer NOT NULL DEFAULT 1
    // (supabase/migrations/m687-action-ledger-and-event-causation.sql). The fake applies no defaults.
    const DEFAULTS: Record<string, Row> = { agent_action_ledger: { attempts: 1 } }
    b.insert = (p: Row | Row[], o?: unknown) => { const d = DEFAULTS[table]; const fill = (r: Row) => (d ? { ...d, ...r } : r); return ins(Array.isArray(p) ? p.map(fill) : fill(p), o) }
    const refused = () => (F.refuse && F.refuse(table) ? { data: null, error: { message: `permission denied for table ${table} (fixture)`, code: "42501" } } : null)
    b.select = (c?: string, o?: { count?: string; head?: boolean }) => { if (o?.count) count = { head: !!o.head }; return sel(c) }
    b.update = (patch: Row) => { const hook = F.beforeUpdate; if (hook) hook(table, patch); return upd(patch) }
    b.then = (res: any, rej: any) => th.call(b, (r: any) => {
      const x = refused()
      if (x) return res(x)
      if (!r || r.error) return res(r)
      if (count) { const n = Array.isArray(r.data) ? r.data.length : r.data ? 1 : 0; return res({ ...r, count: n, data: count.head ? null : r.data }) }
      if (Array.isArray(r.data) && r.data.length > MAX_ROWS) return res({ ...r, data: r.data.slice(0, MAX_ROWS) })
      return res(r)
    }, rej)
    b.maybeSingle = async () => refused() ?? ms()
    b.single = async () => refused() ?? sg()
    return b
  }
  m.rpc = async (name: string) => ({ data: null, error: { message: `rpc ${name} is not modelled (fixture)`, code: "PGRST202" } })
  return m as MemClient
}
F.clientFor = (seat: string | null) => {
  const c = Object.create(F.db)
  c.auth = { getUser: async () => ({ data: { user: seat ? { id: seat, email: `${seat.slice(0, 8)}@example.test`, user_metadata: {}, app_metadata: {} } : null }, error: seat ? null : { message: "no session" } }) }
  return c
}
G.fetch = async () => { F.net++; throw new Error("network blocked by the FP1 guard") }
for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN|_SECRET|SUPABASE|STRIPE|TWILIO/.test(k)) delete process.env[k]
// A coaching moment's state is sealed under a subkey of this key; a fixture value, not a secret.
process.env.SECRETS_ENCRYPTION_KEY = "fp1-guard-test-key-not-a-secret-0123456789abcdef"
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors are fatal to nothing here */ })

// ── seams (installed before any product module loads) ────────────────────────────────────────────────────────────────────────
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/navigation": "export function redirect(u){ throw new Error('NEXT_REDIRECT ' + u) }; export function notFound(){ throw new Error('NEXT_NOT_FOUND') }; export function useRouter(){ return { push(){}, replace(){}, refresh(){} } }; export function usePathname(){ return '/' }; export function useSearchParams(){ return new URLSearchParams() }",
}
/** "export * from <real>; <overrides>" — the real module keeps every other export. */
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.clientFor(${S}.seat) }; export async function createServerClient(){ return ${S}.clientFor(${S}.seat) }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.db }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.modelCalls++; return { text: "{}" } }; export async function generateObjectRouted(){ ${S}.modelCalls++; return { object: ${S}.model } }; export async function streamTextRouted(){ ${S}.modelCalls++; return { textStream: (async function*(){ yield "x" })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.modelCalls++; return { data: null } }; export async function generateAIText(){ ${S}.modelCalls++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.modelCalls++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.modelCalls++; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": `export async function dispatchEmail(){ ${S}.sends++; return { success: true, providerKey: "fixture", messageId: "fixture-" + ${S}.sends } }; export async function dispatchSms(){ ${S}.sends++; return { success: true, providerKey: "fixture", messageId: "fixture-" + ${S}.sends } }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ return { recorded: true } }`,
  "lib/kernel/notification-engine.ts": `export async function processKernelEvent(){ return { success: true } }`,
  "lib/kernel/emit.ts": `export async function emitKernelEvent(){ ${S}.events++; return { ok: true, id: "evt-" + ${S}.events, deduped: false, inserted: true, lifecycleEventId: "ev-" + ${S}.events, fanOutOk: true, error: null } }`,
  "lib/kernel/manager-signals.ts": `export async function publishManagerSignal(){ return { ok: true, success: true, signalId: "sig-fixture" } }`,
  "lib/vendor-governance/meter-vendor.ts": `export async function meterVendorSpend(){ ${S}.metered++; return true }`,
}
if (PART === "authority") {
  BY_URL["lib/teams/team-scope.ts"] = `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.db.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`
}
if (PART === "coaching") {
  BY_URL["lib/education/skill-freshness-radar.ts"] = "export async function loadAgentCompetency(){ return { gaps: [] } }"
  BY_URL["lib/portal/journey-milestone-events.ts"] = "export async function emitJourneyCompletionEvents(){ return { emitted: [], errors: [] } }"
}
if (PART === "intent") {
  BY_URL["lib/branding/resolve-brand-context.ts"] = `export async function resolveBrandContext(){ return { brokerageName: "Fixture Realty LLC", displayName: "Fixture Homes", agentName: "Avery Fixture", display: { phone: "(555) 010-2000", websiteWordmark: "fixture.example", tagline: "Homes, plainly shown", licenseLine: "License # FX-1 (TX)", brokerageLicenseLine: "Brokerage License # FXB-1 (TX)" }, visual: { primaryColor: "#123d5a", secondaryColor: "#d8c08a", accentColor: "#2e8a7a", logoUrl: null, fontFamily: null }, fairHousing: { shortDisclosure: "Equal Housing Opportunity." } } }`
  BY_URL["lib/billing/billing-access.ts"] = "export async function mayUseFeature(){ return { allowed: true } }"
}
/** Full replacements (the real module is never evaluated). */
const FULL: Record<string, string> = {
  "lib/stripe.ts": "export const STRIPE_API_VERSION = 'fixture'; export const stripe = new Proxy({}, { get(){ throw new Error('stripe seam (FP1 guard)') } }); export function getStripe(){ throw new Error('stripe seam (FP1 guard)') }",
  // THE COORDINATOR DOOR, stood in by the REAL writer it calls (lib/transactions/tc-pool.ts writeCoordinatorAssignment — keep the
  // previous primary as a named helper, or end them), and an unassign that does what endCoordinatorAssignment does (the row ended,
  // the deal's coordinator_id cleared when it names that coordinator). The gate (requireTcAdmin / requireDealAssigner) is the
  // session tenant here; a refusal can be forced (tcRefuse) to model a door that said no.
  "app/dashboard/settings/team/tc/tc-actions.ts": `
    const Q = () => ${S}
    export async function assignTransactionToCoordinator(d){ Q().doorCalls.push({ door: "assignTransactionToCoordinator", args: d })
      if (Q().tcRefuse) return { success: false, error: Q().tcRefuse }
      if (d.brokerageId !== Q().session.brokerageId) return { success: false, error: "Not your workspace" }
      const tc = await import(${JSON.stringify(realUrl("lib/transactions/tc-pool.ts"))})
      const w = await tc.writeCoordinatorAssignment(Q().db, { brokerageId: d.brokerageId, transactionId: d.transactionId, coordinatorId: d.coordinatorId, assignedByUserId: Q().session.userId, enforceCapacity: true, keepPreviousAsHelper: d.keepPreviousAsHelper === true })
      if (!w.ok) return { success: false, error: w.error }
      if (w.alreadyPrimary) return { success: false, error: "Transaction is already assigned to this coordinator" }
      const { data, error } = await Q().db.from("transaction_assignments").select("id").eq("transaction_id", d.transactionId).eq("coordinator_id", d.coordinatorId).eq("brokerage_id", d.brokerageId).maybeSingle()
      return error || !data ? { success: false, error: error ? error.message : "no row" } : { success: true, assignment: { id: data.id } } }
    export async function unassignTransactionFromCoordinator(id){ Q().doorCalls.push({ door: "unassignTransactionFromCoordinator", args: id })
      const b = Q().session.brokerageId
      const { data: row } = await Q().db.from("transaction_assignments").select("id, transaction_id, coordinator_id, ended_at").eq("id", id).eq("brokerage_id", b).maybeSingle()
      if (!row || row.ended_at) return { success: false, error: "That assignment has already ended" }
      await Q().db.from("transactions").update({ coordinator_id: null }).eq("id", row.transaction_id).eq("brokerage_id", b).eq("coordinator_id", row.coordinator_id).select("id")
      const { data } = await Q().db.from("transaction_assignments").update({ is_primary: false, ended_at: new Date().toISOString(), ended_by: Q().session.userId }).eq("id", id).eq("brokerage_id", b).select("id")
      return (data ?? []).length === 1 ? { success: true } : { success: false, error: "Assignment not found" } }`,
  "app/dashboard/settings/offices/actions.ts": `export async function assignResponsibilityAction(){ return { ok: false, error: "fixture" } }; export async function endResponsibilityAction(){ return { ok: false, error: "fixture" } }`,
}
const DOORS = new Set(["app/actions/command-center.ts", "app/actions/admin/update-user.ts", "app/actions/billing.ts", "app/actions/communications.ts"].map(realUrl))
function inertActions(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "fixture stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const full = Object.keys(FULL).find((k) => path === realUrl(k))
    if (full) return { url: dataUrl(FULL[full]), shortCircuit: true }
    if (path.startsWith(realUrl("app/actions/")) && !DOORS.has(path) && /\.tsx?$/.test(path)) return { url: dataUrl(inertActions(new URL(path))), shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { console.log(`    (could not load ${p}: ${String((e as Error)?.message ?? e).slice(0, 300)})`); return {} } }
/** Silence the product's own logging while it runs. Re-entrant (two overlapping calls — the racing saves — restore the REAL
 *  console only when the last one finishes; a naive save/restore pair would leave it silenced for the rest of the part). */
const REAL_CONSOLE = { error: console.error, warn: console.warn, log: console.log, info: console.info }
let quietDepth = 0
async function quiet<R>(f: () => Promise<R>): Promise<{ r: any; threw: string | null }> {
  if (quietDepth++ === 0) { console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {} }
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x).slice(0, 400) } } finally { if (--quietDepth === 0) Object.assign(console, REAL_CONSOLE) }
}
async function as<R>(seat: string | null, f: () => Promise<R>) { F.seat = seat; return quiet(f) }
const T = (t: string): Row[] => ((F.db as MemClient).tables[t] ?? []) as Row[]
const refusedR = (x: { r: any; threw: string | null }) => !!x.threw || x.r == null || x.r === false || x.r?.success === false || x.r?.ok === false
const errOf = (x: { r: any; threw: string | null }) => String(x.threw ?? x.r?.error ?? x.r?.reason ?? x.r?.say ?? "")
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const HOUR = 3_600_000, DAY = 86_400_000
const NOW = Date.now()
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString()
/** "Earlier TODAY" for the daily cap (machineGrantCoversSend counts releases from UTC midnight): an hour ago, but never before
 *  today's UTC midnight — at 00:49 UTC "an hour ago" is yesterday, and the cap test then read a spent cap as room left. */
const earlierToday = (): string => { const d = new Date(NOW); return new Date(Math.max(NOW - HOUR, Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))).toISOString() }
/** Make this world the one every stubbed door sees. */
function install(m: any): MemClient { F.db = harden(m); F.beforeUpdate = null; F.refuse = null; F.doorCalls = []; F.tcRefuse = null; return F.db }

// ═══ PART: authority — A1 (the grant facts, the authority context, the backup choices) and B7 (who records availability) ════
async function partAuthority() {
  const BA = id("1", 1), LA1 = id("2", 1), TA1 = id("3", 1)
  const U = { OWN: id("a", 1), BRK1: id("a", 2), LEAD1: id("a", 4), AG1: id("a", 6), CO1: id("a", 9), MACH: id("a", 15) }
  const A = { L1: id("c", 1), AG1: id("c", 3) }
  const C1 = id("e", 1), M1 = id("6", 1)
  const fresh = (pad: { users?: number; members?: number; ledger?: Row[] } = {}) => {
    const usr = (uid: string, t: string, loc: string | null, team: string | null, first: string): Row =>
      ({ id: uid, brokerage_id: BA, user_type: t, platform_role: null, location_id: loc, team_id: team, first_name: first, last_name: uid.slice(-2), email: `u${uid.slice(-4)}@example.test`, status: "active", deleted_at: null })
    const mem = (rid: string, user_id: string, scope_kind: string, loc: string | null, team: string | null, role: string | null = null): Row =>
      ({ id: rid, brokerage_id: BA, user_id, scope_kind, location_id: loc, team_id: team, role, access_level: scope_kind === "tenant" && !role ? "leadership" : "member", revoked_at: null, permissions: {} })
    return install(memSupabase({
      brokerages: [{ id: BA, plan_tier: "multi_location", name: "Alder Realty", ai_isa_system_user_id: U.MACH }],
      brokerage_settings: [],
      locations: [{ id: LA1, brokerage_id: BA, status: "active", name: "North office", managing_broker_user_id: null }],
      teams: [{ id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEAD1, deleted_at: null }],
      // PADDING FIRST: the rows a capped, unordered read returns before it reaches the ones the rule needs.
      users: [
        ...Array.from({ length: pad.users ?? 0 }, (_, i) => usr(id("f", i + 1), "agent", LA1, null, `Pad${i}`)),
        usr(U.OWN, "broker_owner", null, null, "Olive"), usr(U.BRK1, "broker", LA1, null, "Brett"), usr(U.LEAD1, "team_lead", LA1, TA1, "Lena"),
        usr(U.AG1, "agent", LA1, TA1, "Ava"), usr(U.CO1, "compliance_officer", null, null, "Cora"), usr(U.MACH, "isa", null, null, "Assistant"),
      ],
      organization_members: [
        ...Array.from({ length: pad.members ?? 0 }, (_, i) => mem(id("d", i + 1), id("b", i + 1), "location", LA1, null)),
        mem(id("9", 1), U.OWN, "tenant", null, null), mem(id("9", 2), U.BRK1, "location", LA1, null), mem(id("9", 4), U.LEAD1, "team", LA1, TA1),
        mem(id("9", 6), U.AG1, "team", LA1, TA1, "agent"), mem(id("9", 9), U.CO1, "location", LA1, null, "compliance_officer"),
      ],
      agents: [
        { id: A.L1, user_id: U.LEAD1, brokerage_id: BA, team_id: TA1, location_id: LA1, is_active: true, coverage_until: null, covering_agent_id: null },
        { id: A.AG1, user_id: U.AG1, brokerage_id: BA, team_id: TA1, location_id: LA1, is_active: true, coverage_until: null, covering_agent_id: null },
      ],
      team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], listings: [], transactions: [], leads: [],
      contacts: [{ id: C1, contact_id: C1, brokerage_id: BA, agent_id: A.AG1, location_id: LA1, team_id: TA1, first_name: "Nora", last_name: "Client", email: "nora@example.test", phone: "+12125550123", sms_opt_out: false, email_opt_out: false, email_unsubscribed: false, tcpa_consent: false, tc_user_id: null, compliance_officer_id: null, nurture_status: null, deleted_at: null }],
      agent_client_messages: [{ id: M1, brokerage_id: BA, status: "proposed", channel: "email", recipient_contact_id: C1, recipient_lead_id: null, entity_type: "contact", entity_id: C1, audience: "seller", agent_kind: "deal_coordinator", subject: "Inspection update", body: "The inspection response is due Friday — here is the plan we agreed.", rationale: "The response deadline is close.", proposed_at: iso(-6 * HOUR), created_at: iso(-6 * HOUR), approved_by: null, managed_agent_session_id: null }],
      agent_action_ledger: [...(pad.ledger ?? [])], notifications: [], managed_agents: [], transparency_updates: [],
    }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, missingColumns: { contacts: ["isa_user_id"] } }))
  }
  const AUTH = await load("lib/kernel/approval-authority.ts")
  const DOOR = await load("app/actions/command-center.ts")
  const covers = AUTH.machineGrantCoversSend, ctlFor = AUTH.loadAuthorityControls, cardsFor = AUTH.listDecisionCardsForActor
  const recordGrant = DOOR.recordMachineGrantAction, setCoverage = DOOR.setDecisionCoverageAction
  check("A1/B7 the authority module and the Command Center door load", typeof covers === "function" && typeof ctlFor === "function" && typeof cardsFor === "function" && typeof recordGrant === "function" && typeof setCoverage === "function")
  const RELEASE = AUTH.MACHINE_GRANT_ACTIONS?.release ?? "authority.machine_release.approve"
  const grant = (maxPerDay = 50) => as(U.OWN, () => recordGrant({ purposes: ["ai_isa"], channels: ["email"], audiences: ["buyer", "seller"], maxPerDay, effectiveFrom: iso(-2 * DAY), expiresAt: iso(30 * DAY) }))
  const covered = async () => (await quiet(() => covers(F.db, { brokerageId: BA, channel: "email" }))).r as { covered?: boolean; reason?: string } | undefined
  const releaseRow = (n: number, grantId: string, createdAt: string): Row => ({ brokerage_id: BA, action: RELEASE, status: "executed", idempotency_key: `fp1-release-${grantId.slice(0, 8)}-${n}-${createdAt.slice(0, 10)}`, actor_type: "user", detail: { grant_id: grantId }, created_at: createdAt })
  const OLD = 2100 // past BOTH the read's own .limit(2000) and the 1,000-row max-rows
  const oldReleases = () => Array.from({ length: OLD }, (_, i) => releaseRow(i, "00000000-retired-grant", iso(-40 * DAY)))

  section("A1 · the standing grant's facts are read in full — the signing receipt and today's releases (machineGrantCoversSend)")
  fresh()
  const g0 = await grant(); const c0 = await covered()
  check("A1 POSITIVE (control) a grant the owner records covers the AI ISA's own email at once (the receipt is read back)", !refusedR(g0) && c0?.covered === true, { grant: errOf(g0), c0 })
  fresh({ ledger: oldReleases() })
  const g1 = await grant(); const c1 = await covered()
  check(`A1 NEGATIVE ${OLD} older ledger rows of the grant actions ahead of the signing receipt do not hide it: the grant still covers (it read "no receipt" when the read stopped at its cap)`,
    !refusedR(g1) && c1?.covered === true, { grant: errOf(g1), c1 })
  fresh()
  const g2 = await grant(50); const gid2 = String(g2.r?.grantId ?? "")
  T("agent_action_ledger").push(...oldReleases(), ...Array.from({ length: 50 }, (_, i) => releaseRow(i, gid2, earlierToday())))
  const c2 = await covered()
  check("A1 NEGATIVE a grant whose daily cap (50) is spent today stops covering, though the 50 releases sit behind 2,100 older rows (it covered — FAIL OPEN — when the cap read stopped short)",
    !!gid2 && c2?.covered === false, { gid: !!gid2, c2 })
  fresh()
  const g3 = await grant(50); const gid3 = String(g3.r?.grantId ?? "")
  T("agent_action_ledger").push(...oldReleases(), ...Array.from({ length: 49 }, (_, i) => releaseRow(i, gid3, earlierToday())))
  const c3 = await covered()
  check("A1 POSITIVE (control) 49 of 50 releases today: the grant still covers (the count is exact, not a blanket refusal)", !!gid3 && c3?.covered === true, c3)

  section("A1 · the backup choices and the authority context read every seat and membership (paged, ordered, fail closed)")
  const pick = (c: any) => ((c?.backupChoices ?? []) as Array<{ userId: string }>).map((b) => b.userId)
  fresh()
  const k0 = (await quiet(() => ctlFor(F.db, { userId: U.AG1, brokerageId: BA }))).r
  fresh({ users: 250 })
  const k1 = (await quiet(() => ctlFor(F.db, { userId: U.AG1, brokerageId: BA }))).r
  check("A1 POSITIVE (control) the agent's backup choices offer their team lead", k0?.ok === true && pick(k0).includes(U.LEAD1), { ok: k0?.ok, n: pick(k0).length })
  check("A1 NEGATIVE with 250 other seats ahead of the team lead, the backup choices still offer the lead (the read stopped at 200)", k1?.ok === true && pick(k1).includes(U.LEAD1), { ok: k1?.ok ?? k1?.reason, n: pick(k1).length })
  const holds = (c: any) => !!c?.ok && Array.isArray(c.actionIds) && c.actionIds.includes(M1)
  const cardsOf = async (uid: string) => (await quiet(() => cardsFor(F.db, { userId: uid, brokerageId: BA }))).r
  // The agent records themselves away with their team lead as backup — through the door (the B7 control's own path).
  const awayWithLead = async () => as(U.AG1, () => setCoverage({ awayFrom: iso(-HOUR), awayUntil: iso(2 * DAY), backupUserIds: [U.LEAD1] }))
  const routed = (c: any) => c?.cards?.[M1]?.routedTo ?? null
  fresh()
  const w0 = await awayWithLead(); const d0 = await cardsOf(U.LEAD1)
  fresh({ users: 250, members: 2100 })
  const w1 = await awayWithLead(); const d1 = await cardsOf(U.LEAD1)
  check("A1 POSITIVE (control) the agent is away and named their team lead as backup: the lead holds the card and it is routed to them",
    !refusedR(w0) && holds(d0) && routed(d0) === "You", { away: errOf(w0), ok: d0?.ok ?? d0?.reason, routedTo: routed(d0) })
  check("A1 NEGATIVE with 2,100 memberships and 250 seats ahead of theirs, the card is STILL routed to the recorded backup (the away record and the backup's seat fell past the reads' caps, so it was routed to the away agent, or to nobody)",
    !refusedR(w1) && holds(d1) && routed(d1) === "You", { away: errOf(w1), ok: d1?.ok ?? d1?.reason, routedTo: routed(d1) })

  section("B7 · a compliance officer reviews an agent's work but does not set their availability or backups")
  const coverageOf = () => JSON.stringify(T("organization_members").filter((r) => r.user_id === U.AG1).map((r) => r.permissions))
  fresh()
  const before = coverageOf()
  const co = await as(U.CO1, () => setCoverage({ userId: U.AG1, awayFrom: iso(-HOUR), awayUntil: iso(2 * DAY), backupUserIds: [U.CO1] }))
  check("B7 NEGATIVE the compliance officer recording another agent's away window and naming themselves the backup is REFUSED in words, and the agent's record is unchanged",
    refusedR(co) && /compliance officer/i.test(errOf(co)) && coverageOf() === before, { r: co.r ?? co.threw, changed: coverageOf() !== before })
  fresh()
  const lead = await as(U.LEAD1, () => setCoverage({ userId: U.AG1, awayFrom: iso(-HOUR), awayUntil: iso(2 * DAY), backupUserIds: [U.LEAD1] }))
  fresh()
  const self = await as(U.AG1, () => setCoverage({ awayFrom: iso(-HOUR), awayUntil: iso(2 * DAY), backupUserIds: [U.LEAD1] }))
  check("B7 POSITIVE (control) the agent's team lead, and the agent themselves, still record it", !refusedR(lead) && !refusedR(self), { lead: errOf(lead), self: errOf(self) })
}

// ═══ PART: coaching — A2 (a course of ANOTHER team is never reused or adopted) ═════════════════════════════════════════════
async function partCoaching() {
  const T0 = new Date(NOW)
  const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-0000159f0f00`.slice(0, 36)
  const B1 = u("b", 1), T1 = u("7", 1), T2 = u("7", 2)
  const U = { ann: u("a", 1), bea: u("a", 4), bo: u("a", 5), tess: u("a", 6) }
  const AG = { ann: u("e", 1), bea: u("e", 4), bo: u("e", 5) }
  const TEAMC = u("d", 9)
  const QUIZ = [0, 1, 2].map((k) => ({ question: `Question ${k + 1} about the price conversation?`, options: ["Ask what they compare it to", "Cut the price", "Change the subject"], correct_idx: 0 }))
  const fresh = (o: { teamCourse?: boolean } = {}) => {
    const usr = (uid: string, type: string, team: string | null, first: string) => ({ id: uid, brokerage_id: B1, user_type: type, platform_role: null, team_id: team, location_id: null, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}@example.test`, created_at: "2026-01-01T00:00:00.000Z", status: "active", deleted_at: null })
    const ag = (aid: string, user: string, team: string | null, first: string) => ({ id: aid, user_id: user, brokerage_id: B1, team_id: team, location_id: null, is_active: true, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}.agent@example.test` })
    const m = install(memSupabase({
      brokerages: [{ id: B1, name: "Fixture Realty", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U.bo } } }],
      users: [usr(U.ann, "agent", T1, "Ann"), usr(U.bea, "agent", T2, "Bea"), usr(U.bo, "broker", null, "Bo"), usr(U.tess, "team_lead", T1, "Tess")],
      agents: [ag(AG.ann, U.ann, T1, "Ann"), ag(AG.bea, U.bea, T2, "Bea"), ag(AG.bo, U.bo, null, "Bo")],
      teams: [{ id: T1, brokerage_id: B1, name: "Team One", team_lead_id: U.tess, location_id: null, deleted_at: null, created_at: "2026-01-01T00:00:00.000Z" }, { id: T2, brokerage_id: B1, name: "Team Two", team_lead_id: null, location_id: null, deleted_at: null, created_at: "2026-01-01T00:00:00.000Z" }],
      locations: [], team_members: [], role_assignments: [], user_role_assignments: [], agent_mentor_relationships: [], contacts: [],
      // Team One's OWN course for the moment, written by its lead and waiting for review — scoped to Team One.
      learning_modules: o.teamCourse ? [{ id: TEAMC, brokerage_id: B1, team_id: T1, title: "Team One: the price conversation", summary: "How Team One answers a price objection.", body: "# Team One\n\n## Lesson 1\n\nAsk first.", status: "pending_review", gap_tags: ["moment:pricing_objection"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: U.tess, is_ai_generated: false, required: false, display_priority: 0, view_count: 0 }] : [],
      learning_assignments: [], learning_module_channel_publications: [], knowledge_articles: [], help_topics_kb: [], template_marketplace: [],
      showings: [], showing_feedback: [], transaction_deadlines: [], transaction_documents: [], contact_consent_events: [], transactions: [], tours: [], offers: [], calendar_events: [],
      buyer_fatigue_scores: [], agent_retention_scores: [], agent_client_messages: [], mentor_sessions: [], tasks: [], notifications: [], manager_signals: [],
      agent_action_ledger: [], agent_points_log: [], agent_certifications: [], call_coaching_insights: [], ai_tool_usage: [], content_topic_bank: [],
      saved_properties: [], showing_requests: [], kernel_events: [], relationship_edges: [], journey_stage_progress: [], client_portal_activity: [],
    }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })) as any
    m.auth = { getUser: async () => ({ data: { user: null }, error: null }) }
    return m as MemClient
  }
  const AC = await load("lib/kernel/agent-coaching.ts")
  const route = AC.routeTeachableMoment, feedback = AC.recordMomentFeedback, adopt = AC.adoptPublishedCoachingCourse
  check("A2 the coaching kernel loads (routeTeachableMoment, recordMomentFeedback, adoptPublishedCoachingCourse)", typeof route === "function" && typeof feedback === "function" && typeof adopt === "function")
  const routeAs = async (who: "ann" | "bea") => (await quiet(() => route(F.db, { brokerageId: B1, agentUserId: U[who], kind: "pricing_objection", now: T0 }))).r

  section("A2 · a course scoped to another team is never handed to this agent's moment")
  fresh({ teamCourse: true })
  const bea = await routeAs("bea")
  const beaCourse = T("learning_modules").find((m) => m.id === bea?.plan?.courseDraftId)
  check("A2 NEGATIVE Team Two's agent's moment is NOT linked to Team One's course (a course for the whole brokerage, or none, is — never another team's)",
    bea?.ok === true && bea.plan?.courseDraftId !== TEAMC && (!beaCourse || beaCourse.team_id == null || beaCourse.team_id === T2), { ok: bea?.ok, linked: bea?.plan?.courseDraftId === TEAMC ? "Team One's course" : bea?.plan?.courseDraftId ?? null })
  fresh({ teamCourse: true })
  const ann = await routeAs("ann")
  check("A2 POSITIVE (control) Team One's own agent's moment IS linked to Team One's course (reused, not written twice)",
    ann?.ok === true && ann.plan?.courseDraftId === TEAMC && T("learning_modules").filter((m) => (m.gap_tags ?? []).includes("moment:pricing_objection")).length === 1, { ok: ann?.ok, linked: ann?.plan?.courseDraftId })

  section("A2 · a course re-scoped to one team after it was linked is adopted only by that team's moments")
  fresh()
  const a1 = await routeAs("ann"), b1 = await routeAs("bea")
  const cid = String(a1?.plan?.courseDraftId ?? "")
  await quiet(() => feedback(F.db, { brokerageId: B1, userId: U.ann, momentId: a1?.plan?.momentId, event: "accepted", now: T0 }))
  await quiet(() => feedback(F.db, { brokerageId: B1, userId: U.bea, momentId: b1?.plan?.momentId, event: "accepted", now: T0 }))
  const row = T("learning_modules").find((m) => m.id === cid)
  const linkedBoth = !!cid && b1?.plan?.courseDraftId === cid
  if (row) { row.team_id = T1; row.status = "published"; row.published_at = T0.toISOString(); if (!Array.isArray(row.quiz_questions) || row.quiz_questions.length === 0) row.quiz_questions = QUIZ }
  const ad = (await quiet(() => adopt(F.db, { brokerageId: B1, moduleId: cid }))).r
  const enrolled = (who: string) => T("learning_assignments").some((x) => x.module_id === cid && x.agent_user_id === who)
  const told = (who: string) => T("notifications").some((n) => n.type === "coaching.course_ready" && n.entity_id === cid && n.user_id === who)
  check("A2 NEGATIVE the course, now Team One's, is NOT adopted by Team Two's accepted moment: Bea is neither enrolled nor told it is ready",
    linkedBoth && !enrolled(U.bea) && !told(U.bea), { linkedBoth, beaEnrolled: enrolled(U.bea), beaTold: told(U.bea), adopted: ad?.adopted })
  check("A2 POSITIVE (control) Team One's accepted moment adopts it: Ann is enrolled and told", linkedBoth && enrolled(U.ann) && told(U.ann), { annEnrolled: enrolled(U.ann), annTold: told(U.ann), adopted: ad?.adopted })
}

// ═══ PART: admin — A3 (who may remove whose access) and A4 (the seat spend cap, compare-and-set) ═════════════════════════
async function partAdmin() {
  const BA = id("1", 1)
  const U = { OWN: id("4", 1), BADM: id("4", 2), BRK: id("4", 3), AG: id("4", 4), AG2: id("4", 5) }
  const TIER = id("6", 1), SUB = id("5", 1)
  const STAMP = "2026-12-01T00:00:00.000Z"
  const fresh = () => {
    const usr = (uid: string, t: string, first: string) => ({ id: uid, brokerage_id: BA, user_type: t, first_name: first, last_name: "Harbor", email: `${first.toLowerCase()}@harbor.test`, status: "active", deleted_at: null, platform_role: null, location_id: null, team_id: null })
    return install(memSupabase({
      brokerages: [{ id: BA, name: "Harbor Realty", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U.OWN } }, updated_at: STAMP }],
      users: [usr(U.OWN, "broker_owner", "Olivia"), usr(U.BADM, "broker_admin", "Bianca"), usr(U.BRK, "broker", "Brett"), usr(U.AG, "agent", "Ann"), usr(U.AG2, "agent", "Ben")],
      agents: [{ id: id("9", 1), user_id: U.AG, brokerage_id: BA, is_active: true }, { id: id("9", 2), user_id: U.AG2, brokerage_id: BA, is_active: true }],
      user_role_assignments: [], organization_members: [], user_invitations: [], teams: [], locations: [], activities: [], superadmin_audit_log: [], agent_action_ledger: [],
      subscription_tiers: [{ id: TIER, tier_name: "brokerage", is_active: true, max_agents: 7, seat_package_size: 5, seat_package_price_cents: 12_500, stripe_seat_price_id: "price_seat_fixture", monthly_price_cents: 49_900 }],
      subscriptions: [{ id: SUB, brokerage_id: BA, status: "active", tier_id: TIER, stripe_subscription_id: "sub_fixture_harbor", seat_packages: 0, extra_seats: 0, custom_seat_limit: null, current_period_start: iso(-10 * DAY), current_period_end: iso(20 * DAY), cancel_at: null, updated_at: iso(-10 * DAY) }],
    }, { stampCreatedAt: true, uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } }))
  }
  const UU = await load("app/actions/admin/update-user.ts")
  const BL = await load("app/actions/billing.ts")
  const revoke = UU.revokeMemberAccess, setCap = BL.setSeatSpendCapAction
  check("A3/A4 the member-access door and the billing door load", typeof revoke === "function" && typeof setCap === "function")
  const statusOf = (uid: string) => T("users").find((r) => r.id === uid)?.status

  section("A3 · removing a member's access never reaches a seat ranked at or above the caller's")
  fresh()
  const up = await as(U.BADM, () => revoke({ userId: U.OWN, reason: "testing the rank rule" }))
  check("A3 NEGATIVE a broker_admin removing the broker_owner's access is REFUSED in words, and the owner stays active (they were suspended and locked out)",
    refusedR(up) && statusOf(U.OWN) === "active", { r: up.r ?? up.threw, owner: statusOf(U.OWN) })
  fresh()
  const peer = await as(U.BADM, () => revoke({ userId: U.BRK, reason: "testing the rank rule" }))
  check("A3 NEGATIVE a broker_admin (a broker seat) removing a broker — a peer — is refused, and the broker stays active",
    refusedR(peer) && statusOf(U.BRK) === "active", { r: peer.r ?? peer.threw, broker: statusOf(U.BRK) })
  fresh()
  const down = await as(U.BADM, () => revoke({ userId: U.AG, reason: "left the brokerage" }))
  fresh()
  const ownDown = await as(U.OWN, () => revoke({ userId: U.BADM, reason: "role ended" }))
  check("A3 POSITIVE (control) a broker_admin removes an agent, and the owner removes the broker_admin (both suspended)",
    !refusedR(down) && !refusedR(ownDown) && statusOf(U.BADM) === "suspended", { down: errOf(down), ownDown: errOf(ownDown), badm: statusOf(U.BADM) })

  section("A4 · the seat spend cap is merged onto the CURRENT billing record (compare-and-set), inside its ledger receipt")
  fresh()
  const plain = await as(U.OWN, () => setCap(20_000))
  const bm0 = T("brokerages")[0]?.billing_metadata ?? {}
  const rec0 = T("agent_action_ledger").filter((r) => r.action === "billing.seat_spend_cap.set")
  check("A4 POSITIVE (control) the owner sets the cap: recorded, the provisioning record kept, the receipt executed",
    plain.r?.ok === true && bm0.seat_spend_cap_cents === 20_000 && bm0.provisioning?.owner_user_id === U.OWN && rec0.length === 1 && rec0[0].status === "executed", { r: plain.r ?? plain.threw, bm0, rec: rec0.map((r) => r.status) })
  fresh()
  let injected = false
  F.beforeUpdate = (table: string, patch: Row) => {
    if (injected || table !== "brokerages" || !patch?.billing_metadata) return
    injected = true
    const row = T("brokerages")[0]
    row.billing_metadata = { ...(row.billing_metadata ?? {}), telephone_spend_cap_cents: 9_900 }
    row.updated_at = new Date(Date.parse(String(row.updated_at)) + 60_000).toISOString()
  }
  const raced = await as(U.OWN, () => setCap(30_000))
  F.beforeUpdate = null
  const bm1 = T("brokerages")[0]?.billing_metadata ?? {}
  check("A4 NEGATIVE a billing write that lands between the cap's read and its write is KEPT: the cap and the other write are both on the record (the cap's write replaced it)",
    injected && raced.r?.ok === true && bm1.seat_spend_cap_cents === 30_000 && bm1.telephone_spend_cap_cents === 9_900 && bm1.provisioning?.owner_user_id === U.OWN, { injected, r: raced.r ?? raced.threw, bm1 })
}

// ═══ PART: money — A5, A6, B10a, B10b, B11 ═══════════════════════════════════════════════════════════════════════════════════
async function partMoney() {
  // ── A5 ──
  section("A5 · the telephone spend reader fails CLOSED when the plan's allowance cannot be read")
  const BP = id("1", 7)
  const phoneWorld = () => install(memSupabase({
    brokerages: [{ id: BP, plan_tier: "team", billing_metadata: {} }],
    subscription_tiers: [{ id: id("6", 7), tier_name: "team", is_active: true, features: { limits: {} } }],
    tenant_phone_numbers: [],
  }, { uuidIds: true }))
  const PPR = await load("lib/billing/phone-plan-resolve.ts")
  const readSpend = PPR.readTelephoneSpend
  phoneWorld()
  const okRead = readSpend ? (await quiet(() => readSpend(F.db, BP, 1))).r : null
  check("A5 POSITIVE (control) with the plan readable the spend reader answers (ok, with a verdict)", okRead?.ok === true && !!okRead.verdict, okRead)
  phoneWorld()
  F.refuse = (t: string) => t === "subscription_tiers"
  const blind = readSpend ? (await quiet(() => readSpend(F.db, BP, 1))).r : null
  F.refuse = null
  check("A5 NEGATIVE the plan's phone allowance refused → the spend reader REFUSES in words (it answered with a default allowance, so a number could be bought on a guess)",
    blind?.ok === false && /could not be read|allowance|plan/i.test(String(blind?.error ?? "")), blind)
  phoneWorld()
  F.refuse = (t: string) => t === "brokerages"
  const blindB = readSpend ? (await quiet(() => readSpend(F.db, BP, 1))).r : null
  F.refuse = null
  check("A5 POSITIVE (control) the brokerage row refused → refused (it already was: its billing record is read on the same door)", blindB?.ok === false, blindB)

  // ── A6 ──
  section("A6 · NOT A DEFECT: the prospect follow-up's audit-only plan branch is unreachable (enumerated, with a positive control)")
  const SAC = await load("lib/video/situation-artifact-choice.ts")
  const choose = SAC.chooseSituationArtifact
  const NEEDS: string[] = [...(SAC.PROSPECT_NEEDS ?? [])]
  const AUTOMATED = ["written_guide", "calculator", "educational_video", "consultation"]
  const SEND_OR_PERSON = new Set([...AUTOMATED, "agent_task"])
  const subsets = <X,>(xs: X[]): X[][] => xs.reduce<X[][]>((acc, x) => acc.concat(acc.map((s) => [...s, x])), [[]])
  const video = { table: "ai_video_projects", id: "v1", playUrl: "https://example.test/v.mp4", thumbnailUrl: null, format: "video_reel", audience: "platform_prospect", compliance: "approved" }
  const sit = (trigger: string, statedNeeds: string[], assets: Row, history: Row[], permission: Row) => ({
    kind: "prospect_followup", sourceFacts: [], agentAssigned: false,
    recipient: { type: "prospect", videoOptOut: false, playableVia: ["email"], writtenVia: ["email"] }, producer: { avatarReady: null, renderReady: false },
    prospect: { trigger, statedNeeds, permission, assets, history },
  })
  let cases = 0
  const strays: string[] = []
  if (typeof choose === "function" && NEEDS.length === 4) {
    for (const trigger of ["first_touch", "quiet"]) for (const needs of subsets(NEEDS)) for (const calc of [true, false]) for (const vid of [true, false]) for (const cons of [true, false])
      for (const sent of subsets(AUTOMATED)) for (const bounce of [false, true]) for (const letterIfEmailFails of [false, true]) for (const mailed of [false, true]) {
        const assets = { calculator: calc ? { url: "https://example.test/pricing" } : null, video: vid ? video : null, consultation: cons ? { url: "https://example.test/book" } : null }
        const history = [...sent.map((a) => ({ artifact: a, outcome: "sent" })), ...(bounce ? [{ artifact: "written_guide", outcome: "delivery_failed" }] : []), ...(mailed ? [{ artifact: "direct_mail_letter", outcome: "sent" }] : [])]
        cases++
        const c = choose(sit(trigger, needs, assets, history, { email: true, letter: false, letterIfEmailFails, reason: "email permitted (fixture)" }))
        if (!SEND_OR_PERSON.has(c?.chosen)) strays.push(`${trigger}/${needs.join("+") || "none"}/${c?.chosen}`)
      }
  }
  check(`A6 NOT A DEFECT — under the permission actOnPlan is always given (email permitted, no letter now), the chooser picks an email artifact or a person in all ${cases} enumerated situations: the audit-only branch (letter / no touch) is never taken, so nothing is re-planned every run`,
    cases === 2 * 16 * 8 * 16 * 2 * 2 * 2 && strays.length === 0, { cases, strays: strays.slice(0, 5) })
  const letter = typeof choose === "function" ? choose(sit("first_touch", [], { calculator: null, video: null, consultation: null }, [], { email: false, letter: true, letterIfEmailFails: false, reason: "postal only (fixture)" })) : null
  check("A6 POSITIVE CONTROL the same finder DOES see an audit-only choice when the permission allows it (no email, a letter permitted: the letter)", letter?.chosen === "direct_mail_letter", { letter: letter?.chosen })
  const pf = stripComments(raw("lib/platform/prospect-followup.ts"))
  const gated = (rung: string) => new RegExp(`if \\(consentStops\\(p, "prospect_${rung}"\\)\\) continue[\\s\\S]{0,200}?planTouch\\(p, "${rung}"\\)[\\s\\S]{0,120}?actOnPlan\\(p, "${rung}"`).test(pf)
  const sameRule = /const channel = platformOutreachChannel\(\{ kind, details: p\.details, source: p\.source, hasEmail: true, suppressed: false, brand \}\)[\s\S]{0,80}?if \(channel\.channel === "email"\) return false/.test(pf) &&
    /const now = platformOutreachChannel\(\{ kind, details, source: p\.source, hasEmail: true, suppressed: false, brand \}\)[\s\S]{0,1500}?permission: \{ email: now\.channel === "email", letter: now\.channel === "direct_mail"/.test(pf)
  check("A6 the premise, read from stripped source: both rungs plan and act only after consentStops passed, and consentStops asks the SAME channel rule with the same facts that set permission.letter (so letter is false whenever a plan is acted on)",
    gated("intro") && gated("nudge") && sameRule, { intro: gated("intro"), nudge: gated("nudge"), sameRule })

  // ── B10a ──
  section("B10 · the paid-spend reservation reads every in-flight claim (paged; only the window that can hold budget)")
  const BQ = id("1", 8)
  const spendWorld = (inflight: boolean) => install(memSupabase({
    brokerages: [{ id: BQ, plan_tier: "solo_agent", billing_metadata: {} }],
    vendor_usage_tracking: [{ id: id("7", 1), brokerage_id: BQ, total_cost: 49.0, request_metadata: {}, created_at: iso(-2 * HOUR) }],
    agent_action_ledger: [
      // 1,100 settled reservations from earlier this month (executed, booked on the meter) — they hold nothing.
      ...Array.from({ length: 1100 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, brokerage_id: BQ, action: "fixture.paid.call", status: "executed", idempotency_key: `fp1-old-${i}`, detail: { reserved_usd: 0.1, book: "vendor" }, created_at: new Date(Math.max(Date.UTC(new Date(NOW).getUTCFullYear(), new Date(NOW).getUTCMonth(), 1), NOW - 3 * DAY)).toISOString(), updated_at: null, settled_at: iso(-3 * DAY) })),
      // ONE purchase in flight right now ($0.95 reserved).
      ...(inflight ? [{ id: "ffffffff-0000-4000-8000-000000000001", brokerage_id: BQ, action: "fixture.paid.call", status: "proposed", idempotency_key: "fp1-inflight", detail: { reserved_usd: 0.95 }, created_at: iso(-60_000), updated_at: iso(-60_000), settled_at: null }] : []),
    ],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }))
  const PE = await load("lib/vendor-governance/paid-egress.ts")
  const run = PE.runPaidEgress
  const buy = async (key: string) => { F.calls = 0; const r = (await quiet(() => run({ brokerageId: BQ, vendor: "fixture_vendor", usageType: "fixture", action: "fixture.paid.call", estimatedCostUsd: 0.1, reserve: true, idempotencyKey: key, systemSource: "w159fp1", actor: { type: "system" } }, async () => { F.calls++; return { ok: true } }, () => ({ ok: true })))).r; return { r, calls: F.calls } }
  spendWorld(false)
  const free = run ? await buy("fp1-buy-a") : null
  check("B10 POSITIVE (control) $49.00 spent of $50, nothing in flight: a $0.10 purchase runs once", free?.r?.ran === true && free.calls === 1, free)
  spendWorld(true)
  const held = run ? await buy("fp1-buy-b") : null
  check("B10 NEGATIVE the same purchase while $0.95 is in flight behind 1,100 settled claims is REFUSED before the call (it ran — the in-flight claim was past the read's 1,000-row answer)",
    held?.r?.ran === false && held.r.reason === "budget_refused" && held.calls === 0, held)

  // ── B10b ──
  section("B10 · the agent's own commission tiles read every deal they count (paged, closings narrowed to the year)")
  const BC = id("1", 9), AGX = id("c", 9)
  const year = new Date(NOW).getUTCFullYear()
  install(memSupabase({
    transactions: [
      ...Array.from({ length: 1100 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, brokerage_id: BC, agent_id: AGX, status: "closed", close_date: `${year - 6}-05-01`, estimated_close_date: null, property_address: `${i} Old Road`, commission_amount: 100, estimated_commission: null, commission_percentage: null, purchase_price: 100000 })),
      ...[1, 2, 3].map((n) => ({ id: `eeeeeeee-0000-4000-8000-00000000000${n}`, brokerage_id: BC, agent_id: AGX, status: "closed", close_date: `${year}-01-0${n + 1}`, estimated_close_date: null, property_address: `${n} New Street`, commission_amount: 1000, estimated_commission: null, commission_percentage: null, purchase_price: 300000 })),
      ...[1, 2].map((n) => ({ id: `ffffffff-0000-4000-8000-00000000000${n}`, brokerage_id: BC, agent_id: AGX, status: "pending", close_date: null, estimated_close_date: `${year + 1}-01-1${n}`, property_address: `${n} Escrow Lane`, commission_amount: null, estimated_commission: 2500, commission_percentage: null, purchase_price: 400000 })),
    ],
  }, { uuidIds: true }))
  const CLP = await load("lib/finance/commission-leak-policy.ts")
  const totals = CLP.loadOwnCommissionTotals ? (await quiet(() => CLP.loadOwnCommissionTotals(F.db, { agentId: AGX, brokerageId: BC }, new Date(NOW)))).r : null
  check("B10 NEGATIVE an agent with 1,100 older closings still sees THIS year's 3 closings ($3,000) and their 2 deals in escrow (both read 0 — the read stopped at 1,000 older rows)",
    totals?.ok === true && totals.totals.ytdClosings === 3 && totals.totals.ytdGross === 3000 && totals.totals.pendingDeals.length === 2, totals?.ok ? { closings: totals.totals.ytdClosings, gross: totals.totals.ytdGross, escrow: totals.totals.pendingDeals.length } : totals)
  F.refuse = (t: string) => t === "transactions"
  const blindTotals = CLP.loadOwnCommissionTotals ? (await quiet(() => CLP.loadOwnCommissionTotals(F.db, { agentId: AGX, brokerageId: BC }, new Date(NOW)))).r : null
  F.refuse = null
  check("B10 POSITIVE (control) the deals refused → the tiles are refused in words, never a confident $0", blindTotals?.ok === false && /could not be read/.test(String(blindTotals?.error ?? "")), blindTotals)

  // ── B11 ──
  section("B11 · the Video Studio cut save never overwrites a concurrent write to the video's provider record")
  const BV = id("1", 10), V1 = id("8", 1), UV = id("a", 30)
  const SCRIPT = "Thinking about selling this spring? Inventory in Pace is up and homes are moving faster. Buyers are back, and pricing right matters more than ever. Call me today for your free home value review."
  const cut = { presenter: { mode: "ai_stock", faceId: "public_amber_casual@avt_PfMblk", voiceId: "21m00Tcm4TlvDq8ikWAM" }, hook: "Homes in Pace are selling faster", captionEdits: { "1": "Inventory in Pace is up" }, thumbnailSeconds: { vertical_9x16: 0.5 } }
  const videoWorld = () => install(memSupabase({
    ai_video_projects: [{ id: V1, brokerage_id: BV, agent_id: null, approval_status: "pending_review", is_published: false, video_type: "market_update", provider_metadata: { composition_id: "MarketUpdateReel", input_props: { captionScript: SCRIPT } }, video_metadata: {}, updated_at: "2026-12-01T00:00:00.000Z" }],
  }, { uuidIds: true }))
  const VS = await load("lib/video/video-staging.ts")
  const save = VS.saveVideoStudioCut
  const deps = { screen: () => [] as string[] }
  const pmOf = () => T("ai_video_projects")[0]?.provider_metadata ?? {}
  videoWorld()
  const s0 = save ? (await quiet(() => save(F.db, { brokerageId: BV, videoId: V1, userId: UV, expectedRevision: 0, cut }, deps))).r : null
  check("B11 POSITIVE (control) the cut saves at revision 1 on the master; the composition is untouched", s0?.ok === true && s0.revision === 1 && pmOf().studio?.revision === 1 && pmOf().composition_id === "MarketUpdateReel", s0)
  videoWorld()
  let hit = false
  F.beforeUpdate = (table: string, patch: Row) => {
    if (hit || table !== "ai_video_projects" || !patch?.provider_metadata) return
    hit = true
    const row = T("ai_video_projects")[0]
    row.provider_metadata = { ...(row.provider_metadata ?? {}), render_job: "job-concurrent" }
    row.updated_at = new Date(Date.parse(String(row.updated_at)) + 60_000).toISOString()
  }
  const s1 = save ? (await quiet(() => save(F.db, { brokerageId: BV, videoId: V1, userId: UV, expectedRevision: 0, cut }, deps))).r : null
  F.beforeUpdate = null
  check("B11 NEGATIVE a provider write that lands between the save's read and its write is KEPT: the saved cut and the other write are both on the record (the save replaced it)",
    hit && s1?.ok === true && pmOf().studio?.revision === 1 && pmOf().render_job === "job-concurrent" && pmOf().composition_id === "MarketUpdateReel", { hit, s1, keys: Object.keys(pmOf()) })
  videoWorld()
  const [ra, rb] = save ? await Promise.all([
    quiet(() => save(F.db, { brokerageId: BV, videoId: V1, userId: UV, expectedRevision: 0, cut: { ...cut, hook: "The first save lands first" } }, deps)),
    quiet(() => save(F.db, { brokerageId: BV, videoId: V1, userId: UV, expectedRevision: 0, cut: { ...cut, hook: "The second save comes later" } }, deps)),
  ]) : [null, null] as any
  const landed = [ra?.r, rb?.r].filter((r) => r?.ok === true).length, lost = [ra?.r, rb?.r].filter((r) => r?.ok === false && r.conflict === true).length
  check("B11 POSITIVE (control) two racing saves from the same revision still resolve to exactly one landing and one conflict (the retry never turns a revision conflict into an overwrite)",
    landed === 1 && lost === 1 && pmOf().studio?.revision === 1, { landed, lost, rev: pmOf().studio?.revision })
}

// ═══ PART: intent — B8 (the receipt never offers an undo the server refuses) and B9 (the coordinator undo restores the previous) ═
async function partIntent() {
  const ix = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000159f01`
  const BA = ix("a", 1)
  const U_BRK = ix("1", 1), U_JAKE = ix("1", 5), U_OLGA = ix("1", 7)
  const AG_BRK = ix("2", 1)
  const T1 = ix("5", 1), TCJ = ix("6", 1), TCO = ix("6", 3), AS_OLD = ix("8", 1)
  const NOWD = new Date("2026-12-16T15:00:00Z")
  const fresh = (previous: boolean) => install(memSupabase({
    brokerages: [{ id: BA, name: "Fixture Realty", plan_tier: "multi_location", state: "TX" }],
    users: [
      { id: U_BRK, brokerage_id: BA, user_type: "broker_owner", platform_role: null, location_id: null, team_id: null, email: "avery@example.test", first_name: "Avery", last_name: "Fixture", deleted_at: null, status: "active" },
      { id: U_JAKE, brokerage_id: BA, user_type: "tc", platform_role: null, location_id: null, team_id: null, email: "jake@example.test", first_name: "Jake", last_name: "Turner", deleted_at: null, status: "active" },
      { id: U_OLGA, brokerage_id: BA, user_type: "tc", platform_role: null, location_id: null, team_id: null, email: "olga@example.test", first_name: "Olga", last_name: "Previous", deleted_at: null, status: "active" },
    ],
    agents: [{ id: AG_BRK, user_id: U_BRK, brokerage_id: BA, team_id: null, location_id: null, is_active: true }],
    organization_members: [{ id: ix("9", 1), brokerage_id: BA, user_id: U_BRK, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null, permissions: {} }],
    locations: [], teams: [], team_members: [], user_role_assignments: [], brokerage_settings: [], listings: [], contacts: [], marketing_assets: [], ai_message_drafts: [], learning_modules: [], messages: [], voice_commands: [],
    transactions: [{ id: T1, brokerage_id: BA, agent_id: AG_BRK, property_address: "12 Oak Street", status: "pending", coordinator_id: previous ? TCO : null, deleted_at: null }],
    transaction_coordinators: [
      { id: TCJ, brokerage_id: BA, user_id: U_JAKE, display_name: "Jake Turner", is_active: true, max_active_deals: 20 },
      { id: TCO, brokerage_id: BA, user_id: U_OLGA, display_name: "Olga Previous", is_active: true, max_active_deals: 20 },
    ],
    transaction_assignments: previous ? [{ id: AS_OLD, brokerage_id: BA, transaction_id: T1, coordinator_id: TCO, is_primary: true, assigned_by: U_BRK, assigned_at: "2026-12-01T00:00:00Z", ended_at: null, ended_by: null }] : [],
    agent_action_ledger: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["brokerage_id", "idempotency_key"]] } }))
  const I = await load("lib/voice-admin/intent-interface.ts")
  const X = await load("lib/voice-admin/intent-interface-live.ts")
  check("B8/B9 the intent interpreter and its live executor load", typeof I.interpretIntent === "function" && typeof X.executeIntent === "function" && typeof X.undoIntentAction === "function")
  const BROKER = { userId: U_BRK, userType: "broker_owner", platformRole: null, agentId: AG_BRK, payer: null }
  const TA = { brokerageId: BA }
  const ctx = { transactionId: T1 }
  const assign = async () => {
    F.session = { brokerageId: BA, userId: U_BRK }
    const i = I.interpretIntent({ utterance: "Assign Jake as coordinator on this deal", modality: "text", actor: BROKER, tenant: TA, screen: "deal", context: ctx, now: NOWD })
    return (await quiet(() => X.executeIntent(i, { actor: BROKER, tenant: TA, confirmed: true, context: ctx, svc: F.db, draftEdits: null }))).r
  }
  const undo = async (receiptId: string | null) => (await quiet(() => X.undoIntentAction({ receiptId: String(receiptId ?? "") }, { actor: BROKER, tenant: TA, svc: F.db }))).r
  const offered = (e: any) => e?.receipt?.undo?.available === true

  section("B8 · the receipt offers an undo only when the server will honour it")
  fresh(false)
  const ok1 = await assign(); const un1 = await undo(ok1?.receipt?.ledgerId)
  check("B8 POSITIVE (control) a first-time assignment's receipt offers the undo, and the undo is done", ok1?.status === "done" && offered(ok1) && un1?.status === "done", { exec: ok1?.status, offered: offered(ok1), undo: un1?.status, say: un1?.say })
  fresh(false)
  F.tcRefuse = "The coordinator door refused it (fixture)."
  const first = await assign()
  F.tcRefuse = null
  const retry = await assign()
  const un2 = await undo(retry?.receipt?.ledgerId)
  const rows = T("agent_action_ledger").filter((r) => r.action === "transaction.coordinator.assistant_assign")
  check("B8 NEGATIVE the same request retried after a refusal (one receipt, claimed again) never offers an undo the server then refuses: the offer and the undo agree",
    first?.status !== "done" && retry?.status === "done" && rows.length === 1 && offered(retry) === (un2?.status === "done"), { first: first?.status, retry: retry?.status, receipts: rows.length, offered: offered(retry), reason: retry?.receipt?.undo?.reason, undo: un2?.status, say: un2?.say })

  section("B9 · undoing a coordinator assignment restores the coordinator it replaced")
  fresh(true)
  const made = await assign()
  // Values, not row references — the undo mutates these rows in place.
  const mid = { olgaPrimary: T("transaction_assignments").find((r) => r.coordinator_id === TCO)?.is_primary ?? null, deal: T("transactions")[0]?.coordinator_id ?? null }
  const back = await undo(made?.receipt?.ledgerId)
  const olga = T("transaction_assignments").find((r) => r.coordinator_id === TCO)
  const jake = T("transaction_assignments").find((r) => r.coordinator_id === TCJ)
  check("B9 NEGATIVE after the assistant put Jake over Olga (kept as a helper), its undo makes Olga the primary again and the deal names her; Jake's assignment is ended (Olga was left a helper and the deal had NO coordinator)",
    made?.status === "done" && mid.olgaPrimary === false && mid.deal === TCJ && back?.status === "done" &&
      olga?.is_primary === true && !olga?.ended_at && T("transactions")[0]?.coordinator_id === TCO && !!jake?.ended_at && jake?.is_primary === false,
    { made: made?.status, mid, undo: back?.status, say: back?.say, olga: olga && { primary: olga.is_primary, ended: olga.ended_at }, jake: jake && { primary: jake.is_primary, ended: jake.ended_at }, deal: T("transactions")[0]?.coordinator_id })
  fresh(false)
  const made2 = await assign()
  const back2 = await undo(made2?.receipt?.ledgerId)
  const j2 = T("transaction_assignments").find((r) => r.coordinator_id === TCJ)
  check("B9 POSITIVE (control) with no coordinator before, the undo ends the assignment through the coordinator door's unassign (the record id) and the deal names nobody",
    back2?.status === "done" && F.doorCalls.some((c: any) => c.door === "unassignTransactionFromCoordinator" && c.args === made2?.receipt?.record?.id) && !!j2?.ended_at && T("transactions")[0]?.coordinator_id == null,
    { undo: back2?.status, say: back2?.say, ended: j2?.ended_at ?? null })
}

// ═══ PART: comms — B10c (the announcement roster reads every recipient) ═════════════════════════════════════════════════════
async function partComms() {
  const BA = id("1", 11), LA = id("2", 11)
  const OWN = id("a", 40)
  const N = 1100
  const fresh = () => install(memSupabase({
    brokerages: [{ id: BA, name: "Harbor Realty", plan_tier: "brokerage" }],
    users: [
      { id: OWN, brokerage_id: BA, user_type: "broker_owner", platform_role: null, location_id: null, team_id: null, first_name: "Olivia", last_name: "Owner", email: "olivia@harbor.test", status: "active", deleted_at: null },
      ...Array.from({ length: N }, (_, i) => ({ id: id("b", i + 1), brokerage_id: BA, user_type: "agent", platform_role: null, location_id: LA, team_id: null, first_name: `Agent${i}`, last_name: "Harbor", email: `a${i}@harbor.test`, status: "active", deleted_at: null })),
    ],
    agents: Array.from({ length: N }, (_, i) => ({ id: id("c", i + 1), user_id: id("b", i + 1), brokerage_id: BA, team_id: null, location_id: LA, is_active: true })),
    organization_members: [{ id: id("9", 40), brokerage_id: BA, user_id: OWN, scope_kind: "tenant", location_id: null, team_id: null, role: null, access_level: "leadership", revoked_at: null, permissions: {} }],
    locations: [{ id: LA, brokerage_id: BA, name: "Harbor Office", status: "active", managing_broker_user_id: null }],
    teams: [], team_members: [], user_role_assignments: [], notifications: [], agent_action_ledger: [], action_ledger: [], lifecycle_events: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }))
  const COMM = await load("app/actions/communications.ts")
  const send = COMM.notifyBrokerageAgentsAction
  check("B10 the announcement door loads", typeof send === "function")
  section("B10 · an announcement reaches every person in its audience (the roster read is paged, never capped)")
  const notified = () => new Set(T("notifications").map((n) => n.user_id)).size
  fresh()
  const all = send ? await quiet(() => send({ subject: "Friday meeting", body: "Moved to 9am.", priority: "medium", scope: "brokerage", teamId: null }, { client: F.db, actorUserId: OWN })) : { r: null, threw: "absent" }
  check(`B10 NEGATIVE a whole-brokerage announcement in a ${N}-agent brokerage reaches all ${N} agents (it reached at most 1,000 — the roster read's cap)`,
    all.r?.ok === true && notified() >= N, { r: all.r ?? all.threw, notified: notified() })
  fresh()
  const office = send ? await quiet(() => send({ subject: "Office meeting", body: "In the big room.", priority: "medium", scope: "office", officeId: LA }, { client: F.db, actorUserId: OWN })) : { r: null, threw: "absent" }
  check(`B10 NEGATIVE an office announcement to an office of ${N} agents reaches all of them`, office.r?.ok === true && notified() >= N, { r: office.r ?? office.threw, notified: notified() })
  fresh()
  F.refuse = (t: string) => t === "agents"
  const blind = send ? await quiet(() => send({ subject: "Friday meeting", body: "Moved to 9am.", priority: "medium", scope: "brokerage", teamId: null }, { client: F.db, actorUserId: OWN })) : { r: null, threw: "absent" }
  F.refuse = null
  check("B10 POSITIVE (control) the roster refused → the announcement is refused and nothing is sent (never a partial audience)", refusedR(blind) && notified() === 0, { r: blind.r ?? blind.threw, notified: notified() })
}

const RUN: Record<Part, () => Promise<void>> = { authority: partAuthority, coaching: partCoaching, admin: partAdmin, money: partMoney, intent: partIntent, comms: partComms }
;(async () => {
  console.log(`\n▶ part: ${PART}`)
  try { await RUN[PART as Part]() } catch (e) { check(`part ${PART} ran to the end`, false, String((e as Error)?.stack ?? e).slice(0, 600)) }
  check(`part ${PART}: no network call was attempted`, F.net === 0, F.net)
  console.log(`FP1_PART_RESULT ${PART} passed=${passed} failed=${failed}`)
  process.exit(0)
})()
