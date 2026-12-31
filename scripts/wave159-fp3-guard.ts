#!/usr/bin/env tsx
/**
 * scripts/wave159-fp3-guard.ts — test:wave159-fp3 · WAVE 159 · ROUND QZ · FIX LANE FP3 — the remaining P2 findings of review A and
 * the notes fix lane FP1 handed on, DRIVEN through the real exported functions over the in-memory database
 * (scripts/in-memory-supabase.ts, unmodified — the guard wraps the client it returns; it never changes the shared fake).
 *
 *   A-P2-4   coaching moment reads capped at 500, unordered — lib/kernel/agent-coaching.ts adoptPublishedCoachingCourse (and the
 *            four sibling tenant-wide moment reads) page to the end through the ONE pager (readTenantMoments → readRosterPages);
 *   A-P2-5   team membership read from agents.team_id alone — listTeamCoachingMoments (lib/kernel/agent-coaching.ts) and
 *            getTeamDashboard (app/actions/multi-persona.ts) ask the ONE precedence rule (resolveTenantAgentTeams);
 *   A-P2-8   the old lead's tasks read unordered, capped, then filtered — lib/kernel/authority-reactions.ts rerouteTeamMoveWork
 *            (driven through lib/kernel/users.ts assignUserToTeam) reads every list to the end;
 *   A-P2-11  the no-self-verify rule read submitters from checked_by and a best-effort timeline only — app/actions/
 *            transaction-compliance.ts updateComplianceCheck also reads the action ledger's compliance.evidence.submit receipts;
 *   A-P2-12  a deal in a terminal status other than closed fell in neither set — lib/kernel/brokerage-transfer.ts
 *            runBrokerageTransferMigration keeps every ended deal (derived from the vocabulary) with the closed ones;
 *   A-P2-13  the team move ran before the rest of the patch — app/actions/admin/update-user.ts updateUser and
 *            app/actions/admin/agent-profile.ts updateAgentProfileAction say "The team move was made; the other changes were not
 *            saved" when a later write fails, and the profile's pure validations run BEFORE the move;
 *   FP1-B12  the telephone cap was checked, not reserved — lib/voice/number-provisioning.ts provisionNumber claims a reservation
 *            on the action ledger and lib/billing/phone-plan-resolve.ts readTelephoneSpend counts every other claim in flight;
 *   FP1-n1   setTelephoneSpendCapAction replaced billing_metadata wholesale — app/actions/phone-provisioning.ts compares-and-sets;
 *   FP1-n2   a re-claim came back without its detail — lib/kernel/action-ledger.ts rereadWinner (a settle's governancePatch);
 *   FP1-n5   updateUser had no rank rule — it asks the SAME rule revokeMemberAccess asks (authorizeMemberRankChange, authorityRankOf);
 *   FP1-n3   provider_metadata writers on ai_video_projects did not move updated_at — a stripped-source scan of the five writers.
 *
 * THE MODEL OF POSTGREST'S max-rows: the wrapped client answers at most 1,000 rows per request whatever `.limit()` asked,
 * answers `select(..., { count, head })`, refuses ONE statement (table + method + arguments) on demand WITHOUT running it, and
 * lets a check write "concurrently" at the instant an UPDATE is built.
 *
 * Each part runs in its own process, ONE AFTER ANOTHER (never side by side): the parts stub different seams (the session doors,
 * the provider, the deal desk), and one process per part keeps one part's stubs out of another's modules.
 *
 * Run:     NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fp3-guard.ts
 * Base:    W159FP3_ROOT=<a tree> … (modules are loaded from that tree)
 * Result:  WAVE159_FP3_PASS | WAVE159_FP3_FAIL, then "N passed, M failed", then BLIND SPOTS.
 */
import { registerHooks } from "node:module"
import { spawnSync } from "node:child_process"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159FP3_ROOT || process.cwd()
const PART = process.env.W159FP3_PART || ""
const PARTS = ["coaching", "team", "deal", "phone", "ledger"] as const
type Part = (typeof PARTS)[number]

const BLIND_SPOTS = [
  "SIMULATED database: no row security, no CHECKs, no triggers (no updated_at trigger on brokerages or ai_video_projects — the compare-and-set stamps updated_at itself); the one column default modelled is agent_action_ledger.attempts = 1 (m687).",
  "max-rows is modelled at 1,000 per request; a project configured lower would end every paged read after its first page (readRosterPages's own published blind spot).",
  "FP1-B12: two concurrent purchases are interleaved by the event loop, not by two database sessions; the reservation's guarantee (each door INSERTS its claim before it READS the others) is the paid-egress one and is asserted as 'never two over the cap', not 'exactly one'. Both may refuse when only one fits (the conservative side).",
  "FP1-n3 is a SOURCE scan of the five writers fix lane FP1 named: it sees `.update({ … })` object literals only (a payload built in a variable is invisible); other provider_metadata writers outside those five files are not judged here (named in the lane report).",
  "A-P2-4: listClientsSharedWithMe still answers an EMPTY list on a refused read (its return shape has no error; the page renders it) — named in the lane report as a residual, not asserted here.",
]

// ═══ THE ORCHESTRATOR — no product module is loaded here ═══════════════════════════════════════════════════════════════════
if (!PART) {
  let passed = 0, failed = 0
  const fails: string[] = []
  console.log(`wave159-fp3-guard — fix lane FP3 (modules from ${ROOT === process.cwd() ? "this tree" : ROOT})`)
  for (const p of PARTS) {
    const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1]], { env: { ...process.env, W159FP3_PART: p }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    const out = r.stdout ?? ""
    process.stdout.write(out.split("\n").filter((l) => !l.startsWith("FP3_PART_RESULT ") && !l.startsWith("FP3_FAIL ")).join("\n"))
    const m = /^FP3_PART_RESULT (\S+) passed=(\d+) failed=(\d+)$/m.exec(out)
    if (!m) {
      failed++
      fails.push(`part "${p}" did not finish (exit ${r.status ?? "?"}${r.signal ? `, ${r.signal}` : ""})`)
      console.log(`\n  ✗ part "${p}" did not finish — ${String(r.stderr ?? "").trim().split("\n").slice(-6).join(" | ").slice(0, 900)}`)
      continue
    }
    passed += Number(m[2]); failed += Number(m[3])
    for (const l of out.split("\n")) if (l.startsWith("FP3_FAIL ")) fails.push(l.slice(9))
  }
  console.log(`\n${"─".repeat(100)}`)
  if (fails.length) { console.log("FAILED:"); for (const f of fails) console.log(`  · ${f}`) }
  console.log(failed === 0 ? "WAVE159_FP3_PASS" : "WAVE159_FP3_FAIL")
  console.log(`${passed} passed, ${failed} failed`)
  console.log("BLIND SPOTS:")
  for (const b of BLIND_SPOTS) console.log(`  · ${b}`)
  process.exit(failed === 0 ? 0 : 1)
}

// ═══ ONE PART — the harness ═════════════════════════════════════════════════════════════════════════════════════════════════
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`); console.log(`FP3_FAIL ${name.slice(0, 120)}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

const G = globalThis as any
G.__FP3 = {
  db: null as MemClient | null, seat: null as string | null, ctx: null as Row | null, net: 0, sends: 0, events: 0, modelCalls: 0,
  /** Refuse ONE statement: (table, method, args) → true. The statement is NOT run; it resolves `{ data: null, error }`. */
  refuseOp: null as null | ((table: string, method: string, args: unknown[]) => boolean),
  beforeUpdate: null as null | ((table: string, patch: Row) => void),
  twilio: { calls: [] as string[], purchases: [] as string[] },
  clientFor: null as any,
}
const F = G.__FP3
const S = "globalThis.__FP3"
const MAX_ROWS = 1000

/** The fake, made to answer as PostgREST does where the checks depend on it (see the header). Mutates and returns `m`. */
function harden(m: any): MemClient {
  const base = m.from
  m.from = (table: string) => {
    const b = base(table)
    let count: null | { head: boolean } = null
    let writing = false
    let refused = false
    const sel = b.select, upd = b.update, ins = b.insert, ups = b.upsert, del = b.delete, th = b.then, ms = b.maybeSingle, sg = b.single
    // THE COLUMN DEFAULT the re-claim compares on: agent_action_ledger.attempts integer NOT NULL DEFAULT 1 (m687). The fake applies none.
    const DEFAULTS: Record<string, Row> = { agent_action_ledger: { attempts: 1 } }
    const ask = (method: string, args: unknown[]) => { if (F.refuseOp && F.refuseOp(table, method, args)) refused = true }
    const REFUSAL = () => ({ data: null, error: { message: `permission denied for table ${table} (fixture)`, code: "42501" } })
    b.insert = (p: Row | Row[], o?: unknown) => { writing = true; ask("insert", [p, o]); const d = DEFAULTS[table]; const fill = (r: Row) => (d ? { ...d, ...r } : r); return ins(Array.isArray(p) ? p.map(fill) : fill(p), o) }
    if (typeof ups === "function") b.upsert = (p: Row | Row[], o?: unknown) => { writing = true; ask("upsert", [p, o]); return ups(p, o) }
    if (typeof del === "function") b.delete = (...a: unknown[]) => { writing = true; ask("delete", a); return del(...a) }
    b.update = (patch: Row, ...rest: unknown[]) => { writing = true; ask("update", [patch]); const hook = F.beforeUpdate; if (hook) hook(table, patch); return upd(patch, ...rest) }
    b.select = (c?: string, o?: { count?: string; head?: boolean }) => { if (!writing) ask("select", [c, o]); if (o?.count) count = { head: !!o.head }; return sel(c) }
    b.then = (res: any, rej: any) => {
      if (refused) return Promise.resolve(REFUSAL()).then(res, rej)
      return th.call(b, (r: any) => {
        if (!r || r.error) return res(r)
        if (count) { const n = Array.isArray(r.data) ? r.data.length : r.data ? 1 : 0; return res({ ...r, count: n, data: count.head ? null : r.data }) }
        if (Array.isArray(r.data) && r.data.length > MAX_ROWS) return res({ ...r, data: r.data.slice(0, MAX_ROWS) })
        return res(r)
      }, rej)
    }
    b.maybeSingle = async () => (refused ? REFUSAL() : ms())
    b.single = async () => (refused ? REFUSAL() : sg())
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
G.fetch = async () => { F.net++; throw new Error("network blocked by the FP3 guard") }
for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN|_SECRET|SUPABASE|STRIPE|TWILIO/.test(k)) delete process.env[k]
// A coaching moment's state is sealed under a subkey of this key; a fixture value, not a secret.
process.env.SECRETS_ENCRYPTION_KEY = "fp3-guard-test-key-not-a-secret-0123456789abcdef"
process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors are fatal to nothing here */ })

// ── THE COUNTED PROVIDER SEAM (the phone part): every function the real Twilio adapter exports, each one counted; only a
//    purchase "succeeds", and no request leaves this process (the model is scripts/wave159-qc2-guard.ts). ─────────────────────
G.__FP3.twilioCall = async (name: string, args: unknown[]) => {
  F.twilio.calls.push(name)
  if (name === "purchaseIncomingPhoneNumber") {
    F.twilio.purchases.push(String(args[1]))
    return { ok: true, status: 201, data: { sid: `PN${String(F.twilio.purchases.length).padStart(32, "0")}` }, error: null }
  }
  if (name === "searchAvailableLocalNumbers" || name === "searchAvailableTollFreeNumbers") return { ok: true, status: 200, data: [], error: null }
  return { ok: false, status: 503, data: null, error: "SIMULATED provider seam — no Twilio call is made by this guard" }
}
const exportedFunctions = (rel: string): string[] => {
  const p = join(ROOT, rel)
  const src = existsSync(p) ? stripComments(readFileSync(p, "utf8")) : ""
  return [...new Set([...src.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)/gm)].map((m) => m[1]))]
}
const TENANCY_OVERRIDES: Record<string, string> = {
  resolveTenantTwilioCreds: `async () => ({ accountSid: "AC_SIMULATED", authToken: "SIMULATED", tier: "subaccount" })`,
  ensureTenantSubaccount: `async () => ({ ok: false, notConfigured: true, error: "SIMULATED: no master credentials" })`,
  rollupVoiceUsage: `() => ({ minutes: 0, calls: 0 })`,
}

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
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.modelCalls++; return { text: "{}" } }; export async function generateObjectRouted(){ ${S}.modelCalls++; return { object: {} } }; export async function streamTextRouted(){ ${S}.modelCalls++; return { textStream: (async function*(){ yield "x" })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.modelCalls++; return { data: null } }; export async function generateAIText(){ ${S}.modelCalls++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.modelCalls++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.modelCalls++; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": `const s = () => { ${S}.sends++; return { success: true, providerKey: "fixture", messageId: "fixture-" + ${S}.sends } }; export async function dispatchEmail(){ return s() }; export async function dispatchPlatformEmail(){ return s() }; export async function dispatchSms(){ return s() }; export async function dispatchDirectMail(){ return s() }; export async function dispatchVideo(){ return s() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ return { recorded: true } }`,
  "lib/kernel/notification-engine.ts": `export async function processKernelEvent(){ return { success: true } }`,
  "lib/kernel/emit.ts": `export async function emitKernelEvent(){ ${S}.events++; return { ok: true, id: "evt-" + ${S}.events, deduped: false, inserted: true, lifecycleEventId: "ev-" + ${S}.events, fanOutOk: true, error: null } }`,
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ return { success: true } }`,
  "lib/kernel/manager-signals.ts": `export async function publishManagerSignal(){ return { ok: true, success: true, signalId: "sig-fixture" } }`,
  "lib/vendor-governance/meter-vendor.ts": `export async function meterVendorSpend(){ return true }`,
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
}
if (PART === "coaching") {
  BY_URL["lib/education/skill-freshness-radar.ts"] = "export async function loadAgentCompetency(){ return { gaps: [] } }"
  BY_URL["lib/portal/journey-milestone-events.ts"] = "export async function emitJourneyCompletionEvents(){ return { emitted: [], errors: [] } }"
}
if (PART === "deal") {
  // THE SESSION and THE DEAL DESK stand in: who is signed in is the check's choice (F.ctx); the desk admits them (who may work a
  // deal is not what these checks judge — the no-self-verify rule behind it is). agentsOnDeal and every other export stay real.
  BY_URL["lib/identity/get-agent-context.ts"] = `export async function getAgentContext(){ const c = ${S}.ctx; return c ? { isAuthenticated: true, ...c } : { isAuthenticated: false } }`
  BY_URL["lib/transactions/role-guard.ts"] = `export async function decideDealDesk(){ return { allowed: true, via: "fixture", reason: "" } }`
}
/** Full replacements (the real module is never evaluated). */
const FULL: Record<string, string> = {
  "lib/stripe.ts": "export const STRIPE_API_VERSION = 'fixture'; export const stripe = new Proxy({}, { get(){ throw new Error('stripe seam (FP3 guard)') } }); export function getStripe(){ throw new Error('stripe seam (FP3 guard)') }",
  "lib/providers/twilio/client.ts": exportedFunctions("lib/providers/twilio/client.ts").map((n) => `export const ${n} = async (...a) => ${S}.twilioCall(${JSON.stringify(n)}, a)`).join("\n") || "export {}",
  "lib/voice/twilio-tenancy.ts": exportedFunctions("lib/voice/twilio-tenancy.ts").map((n) => `export const ${n} = ${TENANCY_OVERRIDES[n] ?? "async () => null"}`).join("\n") || "export {}",
}
const DOORS = new Set(["app/actions/admin/update-user.ts", "app/actions/admin/agent-profile.ts", "app/actions/multi-persona.ts", "app/actions/transaction-compliance.ts", "app/actions/phone-provisioning.ts"].map(realUrl))
function inertActions(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "fixture stub" })`).join("\n") || "export {}"
}
/** A "use client" module is a boundary a server module only REFERENCES: replaced by inert components of the same export names. */
function clientStub(file: string): string | null {
  let src = ""
  try { src = readFileSync(file, "utf8") } catch { return null }
  if (!/^\s*["']use client["']/.test(stripComments(src))) return null
  const names = new Set<string>()
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1])
  for (const m of stripComments(src).matchAll(/^export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && /^[A-Za-z_$][\w$]*$/.test(n) && n !== "default") names.add(n) }
  const hasDefault = /^export\s+default\b/m.test(src)
  return [...names].map((n) => `export function ${n}(){ return null }`).join("; ") + (hasDefault ? "; export default function ClientStub(){ return null }" : "")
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
    if (path.startsWith("file:") && /\.(tsx|jsx)$/.test(path)) { const stub = clientStub(fileURLToPath(path)); if (stub !== null) return { url: dataUrl(stub), shortCircuit: true } }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { console.log(`    (could not load ${p}: ${String((e as Error)?.message ?? e).slice(0, 300)})`); return {} } }
/** Silence the product's own logging while it runs. Re-entrant (two overlapping calls — the racing purchases — restore the REAL
 *  console only when the last one finishes). */
const REAL_CONSOLE = { error: console.error, warn: console.warn, log: console.log, info: console.info }
let quietDepth = 0
async function quiet<R>(f: () => Promise<R>): Promise<{ r: any; threw: string | null }> {
  if (quietDepth++ === 0) { console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {} }
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x).slice(0, 400) } } finally { if (--quietDepth === 0) Object.assign(console, REAL_CONSOLE) }
}
async function as<R>(seat: string | null, f: () => Promise<R>) { F.seat = seat; return quiet(f) }
const T = (t: string): Row[] => ((F.db as MemClient).tables[t] ?? []) as Row[]
const refusedR = (x: { r: any; threw: string | null }) => !!x.threw || x.r == null || x.r === false || x.r?.success === false || x.r?.ok === false
const errOf = (x: { r: any; threw: string | null }) => String(x.threw ?? x.r?.error ?? x.r?.reason ?? "")
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const HOUR = 3_600_000, DAY = 86_400_000
const NOW = Date.now()
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString()
const V0 = "2026-01-01T00:00:00.000Z"
/** Make this world the one every stubbed door sees. */
function install(m: any): MemClient { F.db = harden(m); F.beforeUpdate = null; F.refuseOp = null; F.twilio = { calls: [], purchases: [] }; return F.db }
const LEDGER_OPTS = { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }

// ═══ PART: coaching — A-P2-4 (the moment reads, paged) and A-P2-5 (who is on the team: the one precedence rule) ═══════════════
async function partCoaching() {
  const T0 = new Date(NOW)
  const B1 = id("1", 1), T1 = id("3", 1), T2 = id("3", 2)
  const U = { ann: id("a", 1), bea: id("a", 2), bo: id("a", 3), tess: id("a", 4), olive: id("a", 5) }
  const AG = { ann: id("c", 1), bea: id("c", 2), bo: id("c", 3) }
  const QUIZ = [0, 1, 2].map((k) => ({ question: `Question ${k + 1} about the price conversation?`, options: ["Ask what they compare it to", "Cut the price", "Change the subject"], correct_idx: 0 }))
  /** `beaMoved`: Bea moved to Team One by users.team_id (the second step of the precedence rule); her agents.team_id still says Team Two. */
  const fresh = (o: { beaMoved?: boolean } = {}) => {
    const usr = (uid: string, type: string, team: string | null, first: string) => ({ id: uid, brokerage_id: B1, user_type: type, platform_role: null, team_id: team, location_id: null, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}@example.test`, created_at: V0, status: "active", deleted_at: null })
    const ag = (aid: string, user: string, team: string | null, first: string) => ({ id: aid, user_id: user, brokerage_id: B1, team_id: team, location_id: null, is_active: true, first_name: first, last_name: "Fixture", email: `${first.toLowerCase()}.agent@example.test` })
    const m = install(memSupabase({
      brokerages: [{ id: B1, name: "Fixture Realty", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U.bo } } }],
      users: [usr(U.ann, "agent", T1, "Ann"), usr(U.bea, "agent", o.beaMoved ? T1 : T2, "Bea"), usr(U.bo, "broker", null, "Bo"), usr(U.tess, "team_lead", T1, "Tess"), usr(U.olive, "broker_owner", null, "Olive")],
      agents: [ag(AG.ann, U.ann, T1, "Ann"), ag(AG.bea, U.bea, T2, "Bea"), ag(AG.bo, U.bo, null, "Bo")],
      teams: [{ id: T1, brokerage_id: B1, name: "Team One", team_lead_id: U.tess, location_id: null, deleted_at: null, created_at: V0 }, { id: T2, brokerage_id: B1, name: "Team Two", team_lead_id: null, location_id: null, deleted_at: null, created_at: V0 }],
      organization_members: [{ id: id("9", 1), brokerage_id: B1, user_id: U.olive, scope_kind: "tenant", location_id: null, team_id: null, role: null, access_level: "leadership", revoked_at: null, permissions: {} }],
      locations: [], team_members: [], role_assignments: [], user_role_assignments: [], agent_mentor_relationships: [], contacts: [],
      learning_modules: [], learning_assignments: [], learning_module_channel_publications: [], knowledge_articles: [], help_topics_kb: [], template_marketplace: [],
      showings: [], showing_feedback: [], transaction_deadlines: [], transaction_documents: [], contact_consent_events: [], transactions: [], tours: [], offers: [], calendar_events: [],
      buyer_fatigue_scores: [], agent_retention_scores: [], agent_client_messages: [], mentor_sessions: [], tasks: [], notifications: [], manager_signals: [],
      agent_action_ledger: [], agent_points_log: [], agent_certifications: [], call_coaching_insights: [], ai_tool_usage: [], content_topic_bank: [],
      saved_properties: [], showing_requests: [], kernel_events: [], relationship_edges: [], journey_stage_progress: [], client_portal_activity: [],
    }, LEDGER_OPTS)) as any
    m.auth = { getUser: async () => ({ data: { user: null }, error: null }) }
    return m as MemClient
  }
  const AC = await load("lib/kernel/agent-coaching.ts")
  const MP = await load("app/actions/multi-persona.ts")
  const route = AC.routeTeachableMoment, feedback = AC.recordMomentFeedback, adopt = AC.adoptPublishedCoachingCourse, listTeam = AC.listTeamCoachingMoments
  const dashboard = MP.getTeamDashboard
  check("A-P2-4/5 the coaching kernel and the team dashboard door load", [route, feedback, adopt, listTeam, dashboard].every((f) => typeof f === "function"))
  const routeAs = async (who: "ann" | "bea") => (await quiet(() => route(F.db, { brokerageId: B1, agentUserId: U[who], kind: "pricing_objection", now: T0 }))).r

  section("A-P2-4 · a published course is adopted by EVERY waiting moment, however many moments the tenant holds (paged, never a 500-row sample)")
  const enrolled = (cid: string, who: string) => T("learning_assignments").some((x) => x.module_id === cid && x.agent_user_id === who)
  /** Ann's moment raised and accepted, its course published — then `pad` other moments of the tenant placed AHEAD of hers. */
  const adoptWorld = async (pad: number) => {
    fresh()
    const a = await routeAs("ann")
    const cid = String(a?.plan?.courseDraftId ?? "")
    await quiet(() => feedback(F.db, { brokerageId: B1, userId: U.ann, momentId: a?.plan?.momentId, event: "accepted", now: T0 }))
    const row = T("learning_modules").find((m) => m.id === cid)
    if (row) { row.status = "published"; row.published_at = T0.toISOString(); row.team_id = null; if (!Array.isArray(row.quiz_questions) || row.quiz_questions.length === 0) row.quiz_questions = QUIZ }
    // THE PADDING: other moments of this tenant (an older sweep's, sealed for nobody this check reads) the unordered read returned first.
    T("tasks").unshift(...Array.from({ length: pad }, (_, i) => ({ id: id("d", i + 1), brokerage_id: B1, source: "coaching_moment", description: null, status: "completed", tags: ["coaching_moment"], assigned_to_agent_id: null, created_at: iso(-30 * DAY) })))
    const ad = cid ? (await quiet(() => adopt(F.db, { brokerageId: B1, moduleId: cid }))).r : null
    return { cid, ad }
  }
  const p0 = await adoptWorld(0)
  check("A-P2-4 POSITIVE (control) with no other moments, Ann's accepted moment adopts the published course: she is enrolled", !!p0.cid && enrolled(p0.cid, U.ann) && p0.ad?.error == null, { cid: !!p0.cid, ad: p0.ad })
  const p1 = await adoptWorld(600)
  check("A-P2-4 NEGATIVE 600 other moments ahead of Ann's do not hide it: the course is still adopted and Ann enrolled (a `.limit(500)` read returned only the 600 and adopted nothing)",
    !!p1.cid && enrolled(p1.cid, U.ann) && p1.ad?.adopted === 1 && p1.ad?.error == null, { cid: !!p1.cid, ad: p1.ad, enrolled: p1.cid ? enrolled(p1.cid, U.ann) : null })
  fresh()
  F.refuseOp = (t: string, m: string) => t === "tasks" && m === "select"
  const blind = (await quiet(() => adopt(F.db, { brokerageId: B1, moduleId: id("e", 1) }))).r
  F.refuseOp = null
  check("A-P2-4 POSITIVE (control) the moments refused → the adoption says so (an error, 0 adopted) — never \"none waiting\"", blind?.adopted === 0 && /could not be read/.test(String(blind?.error ?? "")), blind)
  const ac = stripComments(raw("lib/kernel/agent-coaching.ts"))
  const capped = (ac.match(/\.eq\("source", MOMENT_SOURCE\)[^\n]*\.limit\(500\)/g) ?? []).length
  check("A-P2-4 NEGATIVE (stripped source) no tenant-wide moment read is capped at 500 any more — each pages through the one pager (readTenantMoments)",
    capped === 0 && (ac.match(/readTenantMoments</g) ?? []).length >= 5, { capped, pagedReads: (ac.match(/readTenantMoments</g) ?? []).length })
  check("A-P2-4 POSITIVE CONTROL the source finder sees a capped moment read when one is planted", ((`x.eq("source", MOMENT_SOURCE).limit(500)`).match(/\.eq\("source", MOMENT_SOURCE\)[^\n]*\.limit\(500\)/g) ?? []).length === 1)

  section("A-P2-5 · the team lead's coaching list and the team dashboard follow the ONE precedence rule, not agents.team_id alone")
  const names = (r: any) => ((r?.rows ?? []) as Array<{ agentName?: string }>).map((x) => String(x.agentName ?? ""))
  fresh({ beaMoved: true })
  await routeAs("ann"); await routeAs("bea")
  const lead = (await quiet(() => listTeam(F.db, { brokerageId: B1, leadUserId: U.tess }))).r
  check("A-P2-5 POSITIVE (control) Team One's lead sees Ann's moment (on Team One by every fact)", lead?.ok === true && names(lead).some((n) => /Ann/.test(n)), lead?.ok ? names(lead) : lead)
  check("A-P2-5 NEGATIVE Bea, moved onto Team One by users.team_id (her agents.team_id still says Team Two), is on Team One's lead's coaching list (she was missing)",
    lead?.ok === true && names(lead).some((n) => /Bea/.test(n)), lead?.ok ? names(lead) : lead)
  F.refuseOp = (t: string, m: string) => t === "agents" && m === "select"
  const leadBlind = (await quiet(() => listTeam(F.db, { brokerageId: B1, leadUserId: U.tess }))).r
  F.refuseOp = null
  check("A-P2-5 POSITIVE (control) the roster refused → the list is refused in words, never an empty team", leadBlind?.ok === false && /could not be read/.test(String(leadBlind?.error ?? "")), leadBlind)
  const ids = (x: { r: any }) => ((x.r?.teamMembers ?? []) as Array<{ id: string }>).map((a) => a.id)
  fresh({ beaMoved: true })
  const d1 = await as(U.olive, () => dashboard(T1))
  const d2 = await as(U.olive, () => dashboard(T2))
  check("A-P2-5 POSITIVE (control) the owner's Team One dashboard lists Ann", !d1.threw && ids(d1).includes(AG.ann), { threw: d1.threw, ids: ids(d1) })
  check("A-P2-5 NEGATIVE the owner's Team One dashboard lists Bea (moved there), and Team Two's no longer does (agents.team_id alone kept her on Team Two)",
    !d1.threw && !d2.threw && ids(d1).includes(AG.bea) && !ids(d2).includes(AG.bea), { t1: ids(d1), t2: ids(d2), threw: d1.threw ?? d2.threw })
  fresh({ beaMoved: true })
  F.refuseOp = (t: string, m: string) => t === "team_members" && m === "select"
  const dBlind = await as(U.olive, () => dashboard(T1))
  F.refuseOp = null
  check("A-P2-5 NEGATIVE (fail closed) a refused roster read refuses the dashboard in words — never a team shown without the people the rule would add",
    !!dBlind.threw && /could not be read/.test(dBlind.threw), dBlind.threw ?? ids(dBlind))
}

// ═══ PART: team — A-P2-8 (the old lead's tasks, paged), A-P2-13 (the team move first, said), FP1-n5 (the rank rule) ═══════════
async function partTeam() {
  const BA = id("1", 1)
  const LA1 = id("2", 1), LA2 = id("2", 2)
  const TA1 = id("3", 1), TA2 = id("3", 2)
  const U_OWNA = id("a", 1), U_BADM = id("a", 2), U_BRKA1 = id("a", 3), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6), U_AGA1 = id("a", 7), U_AGA2 = id("a", 8)
  const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4)
  const C_A1 = id("e", 1), C_L1 = id("e", 2)
  const TK_MOVER = id("8", 1), TK_LEADOWN = id("8", 2), TK_DONE = id("8", 3)
  const usr = (uid: string, t: string, location_id: string | null = null, team_id: string | null = null): Row => ({ id: uid, brokerage_id: BA, user_type: t, platform_role: null, location_id, team_id, team_role: null, status: "active", deleted_at: null, email: `${uid.slice(0, 4)}${uid.slice(-2)}@example.test`, first_name: `First${uid.slice(-2)}`, last_name: "Person", created_at: V0 })
  const ag = (aid: string, uid: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: BA, team_id, location_id, is_active: true })
  const om = (n: number, uid: string, scope_kind: string, location_id: string | null, team_id: string | null, access_level = "member"): Row =>
    ({ id: id("6", n), brokerage_id: BA, user_id: uid, scope_kind, location_id, team_id, access_level, role: null, source: "provisioning", revoked_at: null, evidence: {}, permissions: {}, created_at: V0 })
  /** scripts/wave159-qm2-guard.ts's team world, trimmed to one tenant, plus a broker_admin. Agent 1 is on team 1 by every fact;
   *  the old lead holds an open task on agent 1's contact, one on their own contact and a completed one. `pad` = that many MORE
   *  open tasks of the old lead (on their own contact) placed AHEAD of the mover's task. */
  const fresh = (o: { pad?: number } = {}) => install(memSupabase({
    brokerages: [{ id: BA, name: "Tenant A", plan_tier: "multi_location", status: "active", billing_metadata: { provisioning: { owner_user_id: U_OWNA } } }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", name: "North", seat_cap: null }, { id: LA2, brokerage_id: BA, status: "active", name: "South", seat_cap: null }],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null, created_at: "2025-01-01T00:00:00.000Z", name: "Team One" },
      { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null, created_at: "2025-02-01T00:00:00.000Z", name: "Team Two" },
    ],
    users: [usr(U_OWNA, "broker_owner"), usr(U_BADM, "broker_admin"), usr(U_BRKA1, "broker", LA1), usr(U_LEADA1, "team_lead", LA1), usr(U_LEADA2, "team_lead", LA2), usr(U_AGA1, "agent", LA1, TA1), usr(U_AGA2, "agent", LA2, TA2)],
    organization_members: [
      om(1, U_OWNA, "tenant", null, null, "leadership"), om(2, U_BADM, "tenant", null, null, "leadership"), om(4, U_BRKA1, "location", LA1, null, "leadership"),
      om(5, U_LEADA1, "location", LA1, null), om(6, U_LEADA1, "team", null, TA1, "leadership"), om(7, U_LEADA2, "location", LA2, null), om(8, U_LEADA2, "team", null, TA2, "leadership"),
      om(9, U_AGA1, "location", LA1, null), om(10, U_AGA1, "team", null, TA1), om(11, U_AGA2, "location", LA2, null), om(12, U_AGA2, "team", null, TA2),
    ],
    agents: [ag(AGA_L1, U_LEADA1, TA1, LA1), ag(AGA_L2, U_LEADA2, TA2, LA2), ag(AGA1, U_AGA1, TA1, LA1), ag(AGA2, U_AGA2, TA2, LA2)],
    team_members: [
      { id: id("7", 1), brokerage_id: BA, agent_id: AGA1, team_id: TA1, role: "member", is_active: true, effective_from: "2025-06-01", effective_to: null, split_percent: 70, source_of_funds: "agent" },
      { id: id("7", 2), brokerage_id: BA, agent_id: AGA2, team_id: TA2, role: "member", is_active: true, effective_from: "2025-06-01", effective_to: null, split_percent: 80, source_of_funds: "agent" },
    ],
    contacts: [
      { id: C_A1, contact_id: id("e", 11), brokerage_id: BA, agent_id: AGA1, team_id: TA1, location_id: LA1, first_name: "Avery", last_name: "One", email: "a1@example.test", deleted_at: null },
      { id: C_L1, contact_id: id("e", 12), brokerage_id: BA, agent_id: AGA_L1, team_id: TA1, location_id: LA1, first_name: "Lee", last_name: "Lead", email: "l1@example.test", deleted_at: null },
    ],
    tasks: [
      ...Array.from({ length: o.pad ?? 0 }, (_, i) => ({ id: id("d", i + 1), brokerage_id: BA, assigned_to_agent_id: AGA_L1, contact_id: C_L1, transaction_id: null, listing_id: null, status: "pending", title: `Lead's own follow-up ${i}`, updated_at: V0 })),
      { id: TK_MOVER, brokerage_id: BA, assigned_to_agent_id: AGA_L1, contact_id: C_A1, transaction_id: null, listing_id: null, status: "pending", title: "Call Avery back", updated_at: V0 },
      { id: TK_LEADOWN, brokerage_id: BA, assigned_to_agent_id: AGA_L1, contact_id: C_L1, transaction_id: null, listing_id: null, status: "pending", title: "Lead's own follow-up", updated_at: V0 },
      { id: TK_DONE, brokerage_id: BA, assigned_to_agent_id: AGA_L1, contact_id: C_A1, transaction_id: null, listing_id: null, status: "completed", title: "Done already", updated_at: V0 },
    ],
    social_posts: [], marketing_assets: [], newsletter_campaigns: [], listings: [], transactions: [], leads: [], relationship_edges: [], agent_action_ledger: [], action_ledger: [],
    notifications: [], user_role_assignments: [], brokerage_settings: [], activities: [], lifecycle_events: [], impersonation_sessions: [], transaction_assignments: [],
    transaction_coordinators: [], managed_agent_sessions: [], agent_commission_profiles: [], subscriptions: [], subscription_tiers: [], user_invitations: [], superadmin_audit_log: [],
  }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } }))
  const USR = await load("lib/kernel/users.ts")
  const UU = await load("app/actions/admin/update-user.ts")
  const AP = await load("app/actions/admin/agent-profile.ts")
  const assign = USR.assignUserToTeam, updateUser = UU.updateUser, profile = AP.updateAgentProfileAction
  check("A-P2-8/13 · FP1-n5 the team mover's door, updateUser and the agent-profile door load", [assign, updateUser, profile].every((f) => typeof f === "function"))
  const task = (tid: string) => T("tasks").find((t) => t.id === tid)
  const user = (uid: string) => T("users").find((u) => u.id === uid)
  const agentRow = (aid: string) => T("agents").find((a) => a.id === aid)

  section("A-P2-8 · the old lead's open tasks on the moved agent's records are rerouted however many tasks the old lead holds")
  fresh()
  const m0 = await as(U_OWNA, () => assign({ userId: U_AGA1, teamId: TA2, brokerageId: BA, callerUserId: U_OWNA }))
  check("A-P2-8 POSITIVE (control) the move reroutes the old lead's task on the agent's contact to the new team's lead; the lead's own task stays",
    m0.r?.success === true && task(TK_MOVER)?.assigned_to_agent_id === AGA_L2 && task(TK_LEADOWN)?.assigned_to_agent_id === AGA_L1, { r: m0.r ?? m0.threw, mover: task(TK_MOVER)?.assigned_to_agent_id })
  fresh({ pad: 600 })
  const m1 = await as(U_OWNA, () => assign({ userId: U_AGA1, teamId: TA2, brokerageId: BA, callerUserId: U_OWNA }))
  const re = T("agent_action_ledger").filter((r) => r.action === "membership.queue.recheck")
  check("A-P2-8 NEGATIVE an old lead with 600 more open tasks ahead of it: the mover's task is STILL rerouted (a read capped at 500 never saw it, and the receipt recorded 'no change' as if that were all)",
    m1.r?.success === true && task(TK_MOVER)?.assigned_to_agent_id === AGA_L2, { r: m1.r ?? m1.threw, mover: task(TK_MOVER)?.assigned_to_agent_id, recheck: re.map((r) => [r.status, r.outcome]) })
  check("A-P2-8 POSITIVE (control) none of the old lead's 600 tasks on their OWN contact moved, and the completed task stayed",
    T("tasks").filter((t) => t.contact_id === C_L1 && t.assigned_to_agent_id !== AGA_L1).length === 0 && task(TK_DONE)?.assigned_to_agent_id === AGA_L1)
  check("A-P2-8 POSITIVE evidence: the queue recheck's receipt counts the one task it rerouted (tasks=1)", re.length === 1 && re[0].status === "executed" && /tasks=1$/.test(String(re[0].outcome ?? "")), re.map((r) => [r.status, r.outcome]))

  section("A-P2-13 · a later write that fails after the team move says the move was made — and the profile's pure checks run BEFORE it")
  const MOVED = /^The team move was made; the other changes were not saved/
  fresh()
  F.refuseOp = (t: string, m: string, a: unknown[]) => t === "users" && m === "update" && !!a[0] && typeof a[0] === "object" && "first_name" in (a[0] as Row)
  const u1 = await as(U_OWNA, () => updateUser({ userId: U_AGA1, updates: { team_id: TA2, first_name: "Renamed" } }))
  F.refuseOp = null
  check("A-P2-13 NEGATIVE (updateUser) the move landed and the name write was refused: the answer says \"The team move was made; the other changes were not saved\" (it was the bare database error, which reads as nothing changed)",
    u1.r?.success === false && MOVED.test(errOf(u1)) && user(U_AGA1)?.team_id === TA2 && user(U_AGA1)?.first_name !== "Renamed", { r: u1.r ?? u1.threw, team: user(U_AGA1)?.team_id })
  fresh()
  F.refuseOp = (t: string, m: string, a: unknown[]) => t === "users" && m === "update" && !!a[0] && typeof a[0] === "object" && "first_name" in (a[0] as Row)
  const u2 = await as(U_OWNA, () => updateUser({ userId: U_AGA1, updates: { first_name: "Renamed" } }))
  F.refuseOp = null
  check("A-P2-13 POSITIVE (control) the same refusal with NO team change is refused without claiming a move (the sentence never lies)", u2.r?.success === false && !MOVED.test(errOf(u2)) && user(U_AGA1)?.team_id === TA1, { r: u2.r ?? u2.threw })
  fresh()
  const u3 = await as(U_OWNA, () => updateUser({ userId: U_AGA1, updates: { team_id: TA2, first_name: "Renamed" } }))
  check("A-P2-13 POSITIVE (control) nothing refused → both land: team 2 and the new name", u3.r?.success === true && user(U_AGA1)?.team_id === TA2 && user(U_AGA1)?.first_name === "Renamed", { r: u3.r ?? u3.threw })
  fresh()
  const p1 = await as(U_OWNA, () => profile({ targetUserId: U_AGA1, teamId: TA2, capAnniversaryDate: "2026-02-30" }))
  check("A-P2-13 NEGATIVE (agent profile) a refused cap date refuses the WHOLE form, the move included: agent 1 is still on team 1 (the move had already been made)",
    p1.r?.ok === false && /cap anniversary/i.test(errOf(p1)) && user(U_AGA1)?.team_id === TA1 && agentRow(AGA1)?.team_id === TA1, { r: p1.r ?? p1.threw, users: user(U_AGA1)?.team_id, agents: agentRow(AGA1)?.team_id })
  fresh()
  F.refuseOp = (t: string, m: string, a: unknown[]) => t === "agents" && m === "update" && !!a[0] && typeof a[0] === "object" && "license_number" in (a[0] as Row)
  const p2 = await as(U_OWNA, () => profile({ targetUserId: U_AGA1, teamId: TA2, licenseNumber: "TX-0420" }))
  F.refuseOp = null
  check("A-P2-13 NEGATIVE (agent profile) the move landed and the profile write was refused: the answer says the move was made and the rest was not saved",
    p2.r?.ok === false && MOVED.test(errOf(p2)) && user(U_AGA1)?.team_id === TA2, { r: p2.r ?? p2.threw, team: user(U_AGA1)?.team_id })
  fresh()
  const p3 = await as(U_OWNA, () => profile({ targetUserId: U_AGA1, teamId: TA2, licenseNumber: "TX-0420" }))
  check("A-P2-13 POSITIVE (control) nothing refused → the move and the license both land", p3.r?.ok === true && user(U_AGA1)?.team_id === TA2 && agentRow(AGA1)?.license_number === "TX-0420", { r: p3.r ?? p3.threw })

  section("FP1-n5 · updateUser asks the SAME rank rule revokeMemberAccess asks — nobody edits the owner or a seat at or above their own")
  fresh()
  const e1 = await as(U_BADM, () => updateUser({ userId: U_OWNA, updates: { first_name: "Hijacked", status: "suspended" } }))
  check("FP1-n5 NEGATIVE a broker_admin editing the broker_owner (name and status) is REFUSED in words; the owner is unchanged (it suspended the owner)",
    e1.r?.success === false && /owns this brokerage/.test(errOf(e1)) && user(U_OWNA)?.first_name !== "Hijacked" && user(U_OWNA)?.status === "active", { r: e1.r ?? e1.threw, owner: { name: user(U_OWNA)?.first_name, status: user(U_OWNA)?.status } })
  fresh()
  const e2 = await as(U_BADM, () => updateUser({ userId: U_BRKA1, updates: { first_name: "Peer" } }))
  check("FP1-n5 NEGATIVE a broker_admin editing a broker — a PEER seat — is refused (at or above their own)", e2.r?.success === false && /at or above yours/.test(errOf(e2)) && user(U_BRKA1)?.first_name !== "Peer", { r: e2.r ?? e2.threw })
  fresh()
  const e3 = await as(U_BADM, () => updateUser({ userId: U_AGA1, updates: { first_name: "Avery" } }))
  const e4 = await as(U_OWNA, () => updateUser({ userId: U_BADM, updates: { first_name: "Bianca" } }))
  const e5 = await as(U_BADM, () => updateUser({ userId: U_BADM, updates: { phone: "+15125550199" } }))
  check("FP1-n5 POSITIVE (control) a broker_admin edits an agent, the owner edits the broker_admin, and a person edits their own phone — all saved",
    e3.r?.success === true && e4.r?.success === true && e5.r?.success === true && user(U_AGA1)?.first_name === "Avery" && user(U_BADM)?.first_name === "Bianca", { e3: e3.r ?? e3.threw, e4: e4.r ?? e4.threw, e5: e5.r ?? e5.threw })
  fresh()
  F.refuseOp = (t: string, m: string) => t === "user_role_assignments" && m === "select"
  const e6 = await as(U_OWNA, () => updateUser({ userId: U_BADM, updates: { first_name: "Bianca" } }))
  F.refuseOp = null
  check("FP1-n5 NEGATIVE (fail closed) the seats cannot be compared (grants refused) → nothing is changed, said in words", e6.r?.success === false && /could not be compared/.test(errOf(e6)) && user(U_BADM)?.first_name !== "Bianca", { r: e6.r ?? e6.threw })
  const uu = stripComments(raw("app/actions/admin/update-user.ts"))
  // WORDING MOVED (wave 160 lane LV-COMMS r5): the rule moved from update-user.ts to lib/auth/role-grants.ts, unchanged, so the
  // supervisor doors ask it too. Still written once, asked by both doors here; control: a second copy in the door file is counted.
  const rg = stripComments(raw("lib/auth/role-grants.ts"))
  const once = (door: string) => (rg.match(/function authorizeMemberRankChange\(/g) ?? []).length === 1 && (door.match(/authorizeMemberRankChange\(/g) ?? []).length === 2 && !/function\s+authorizeMemberRankChange|authorityRankOf\(/.test(door)
  check("FP1-n5 CONTROL: a second copy of the rule in the door file is caught", !once(uu + "\nasync function authorizeMemberRankChange() {}"))
  check("FP1-n5 ONE RULE (stripped source): the rank comparison is written once (authorizeMemberRankChange), asked by BOTH doors",
    once(uu),
    { authorityRankOf: (uu.match(/authorityRankOf\(/g) ?? []).length, calls: (uu.match(/authorizeMemberRankChange\(/g) ?? []).length })
}

// ═══ PART: deal — A-P2-11 (who submitted the evidence: the ledger too) and A-P2-12 (ended deals stay with the origin) ═════════
async function partDeal() {
  // ── A-P2-11 ──
  const BA = id("1", 1)
  const U = { OWN: id("a", 1), BRK: id("a", 2), AG: id("a", 3), AG2: id("a", 4) }
  const A = { AG: id("c", 3), AG2: id("c", 4) }
  const DX = id("d", 1), BLK = id("e", 1)
  const sub = (n: number, who: string, status: string): Row => ({ id: id("f", n), brokerage_id: BA, action: "compliance.evidence.submit", status, attempts: 1, actor_type: "user", actor_user_id: who, subject_type: "transaction", subject_id: DX, idempotency_key: `fp3-evidence-${n}`, detail: { check_id: BLK, from: "pending", to: "needs_review" }, created_at: V0 })
  /** The deal's blocking disclosure is IN REVIEW; its row names the LATEST submitter (agent 2). `ledger` = the evidence receipts on
   *  the action ledger; `timeline` = whether the broker's submission also left its timeline echo (the best-effort write). */
  const fresh = (o: { ledger?: Row[]; timeline?: boolean } = {}) => install(memSupabase({
    brokerages: [{ id: BA, name: "Harbor Realty", plan_tier: "brokerage", billing_metadata: { provisioning: { owner_user_id: U.OWN } } }],
    users: [
      { id: U.OWN, brokerage_id: BA, user_type: "broker_owner", first_name: "Olivia", last_name: "Owner", status: "active" },
      { id: U.BRK, brokerage_id: BA, user_type: "broker", first_name: "Brett", last_name: "Broker", status: "active" },
      { id: U.AG, brokerage_id: BA, user_type: "agent", first_name: "Ann", last_name: "Agent", status: "active" },
      { id: U.AG2, brokerage_id: BA, user_type: "agent", first_name: "Ben", last_name: "Agent", status: "active" },
    ],
    agents: [{ id: A.AG, user_id: U.AG, brokerage_id: BA, is_active: true }, { id: A.AG2, user_id: U.AG2, brokerage_id: BA, is_active: true }],
    transactions: [{ id: DX, brokerage_id: BA, agent_id: A.AG, buyer_agent_id: null, seller_agent_id: null, status: "pending" }],
    transaction_compliance_log: [{ id: BLK, brokerage_id: BA, transaction_id: DX, check_type: "property_disclosure", check_label: "Property Disclosure Signed", status: "needs_review", is_blocking: true, checked_by: U.AG2, resolved_by: null, created_at: V0, updated_at: "2026-03-05T00:00:00.000Z" }],
    transaction_timeline: o.timeline ? [{ id: id("4", 1), brokerage_id: BA, transaction_id: DX, activity_type: "compliance_evidence_submitted", performed_by: U.BRK, metadata: { check_id: BLK }, description: "x", created_at: V0 }] : [],
    agent_action_ledger: [...(o.ledger ?? [])], action_ledger: [], notifications: [], transaction_assignments: [], transaction_coordinators: [], correction_requests: [],
  }, LEDGER_OPTS))
  const TCO = await load("app/actions/transaction-compliance.ts")
  const verify = TCO.updateComplianceCheck
  check("A-P2-11 the compliance door loads", typeof verify === "function")
  const pass = (who: string, type: string) => { F.ctx = { userId: who, brokerageId: BA, userType: type, agentId: null }; return quiet(() => verify({ checkId: BLK, transactionId: DX, brokerageId: BA, status: "pass", resolutionNotes: "Reviewed the signed disclosure in the file." })) }
  const status = () => T("transaction_compliance_log")[0]?.status

  section("A-P2-11 · the person who submitted a blocking item's evidence never verifies it — read from the action ledger, not only the timeline")
  fresh({ ledger: [sub(1, U.BRK, "executed")] })
  const self = await pass(U.BRK, "broker")
  check("A-P2-11 NEGATIVE the broker's evidence is on the ledger (receipt executed), but its timeline echo never landed and a later submitter is on the row: the broker's own verify is REFUSED, the row still in review (it passed)",
    self.r?.success === false && /submitted the evidence/.test(errOf(self)) && status() === "needs_review", { r: self.r ?? self.threw, status: status() })
  fresh({ ledger: [sub(1, U.BRK, "executed")] })
  const other = await pass(U.OWN, "broker_owner")
  check("A-P2-11 POSITIVE (control) another reviewer (the owner, who submitted nothing) verifies the same item", other.r?.success === true && status() === "pass" && T("transaction_compliance_log")[0]?.resolved_by === U.OWN, { r: other.r ?? other.threw, status: status() })
  fresh({ timeline: true })
  const tl = await pass(U.BRK, "broker")
  check("A-P2-11 POSITIVE (control) a submission recorded ONLY on the timeline (an older one) is still read: refused", tl.r?.success === false && status() === "needs_review", { r: tl.r ?? tl.threw })
  fresh({ ledger: [sub(1, U.BRK, "failed"), sub(2, U.BRK, "skipped")] })
  const failedSub = await pass(U.BRK, "broker")
  check("A-P2-11 POSITIVE (control) a claim that FAILED or was SKIPPED wrote nothing and is not a submission: the broker may verify", failedSub.r?.success === true && status() === "pass", { r: failedSub.r ?? failedSub.threw })
  fresh({ ledger: [sub(1, U.BRK, "executed")] })
  F.refuseOp = (t: string, m: string) => t === "agent_action_ledger" && m === "select"
  const blind = await pass(U.OWN, "broker_owner")
  F.refuseOp = null
  check("A-P2-11 NEGATIVE (fail closed) the evidence receipts cannot be read → a blocking pass changes nothing, said in words (it passed without asking)",
    blind.r?.success === false && /could not confirm who submitted/.test(errOf(blind)) && status() === "needs_review", { r: blind.r ?? blind.threw, status: status() })

  // ── A-P2-12 ──
  section("A-P2-12 · an adoption keeps EVERY ended deal (lost, archived — derived from the vocabulary) with the closed ones in the origin")
  const TT = id("f", 1), TS = id("f", 2), TA = id("f", 3), TO = id("f", 4), TISA = id("f", 5)
  const TX_CLOSED = id("b", 1), TX_LOST = id("b", 2), TX_ARCH = id("b", 3), TX_OPEN = id("b", 4), TX_NULL = id("b", 5)
  const TK_L = id("b", 21), TK_A = id("b", 22), TK_O = id("b", 23), DOC_A = id("b", 31), OF_L = id("b", 41)
  const BT = await load("lib/kernel/brokerage-transfer.ts")
  const TXS = await load("lib/transactions/transaction-status.ts")
  const families: Array<{ table: string }> = Array.isArray(BT.TRANSFER_DATA_FAMILIES) ? BT.TRANSFER_DATA_FAMILIES : []
  check("A-P2-12 the transfer rail loads", typeof BT.requestBrokerageTransfer === "function" && typeof BT.recordBrokerageTransferConsent === "function" && families.length > 0)
  const transferWorld = () => {
    const seed: Record<string, Row[]> = {
      brokerages: [
        { id: TT, name: "Harbor Realty", plan_tier: "brokerage", status: "active", deleted_at: null, archived_at: null, ai_isa_system_user_id: null },
        { id: TS, name: "Harbor Realty", plan_tier: "solo_agent", status: "active", deleted_at: null, archived_at: null, ai_isa_system_user_id: TISA },
      ],
      users: [
        { id: TA, email: "max@harbor.test", brokerage_id: TT, user_type: "broker_owner", platform_role: null, first_name: "Max", last_name: "Ng", team_id: null },
        { id: TO, email: "dana@solo.test", brokerage_id: TS, user_type: "admin", platform_role: null, first_name: "Dana", last_name: "Lee", team_id: null },
        { id: TISA, email: "isa@solo.test", brokerage_id: TS, user_type: "isa", platform_role: "ai_isa_system", first_name: "ISA", last_name: "", team_id: null },
      ],
      agents: [{ id: "ag-o", user_id: TO, brokerage_id: TS, team_id: null }],
      teams: [],
      user_role_assignments: [{ id: "ura-o", user_id: TO, role: "admin", brokerage_id: TS }],
      subscriptions: [
        { id: "sub-t", brokerage_id: TT, status: "active", stripe_subscription_id: "sub_T", stripe_customer_id: "cus_T", trial_end: null, current_period_end: "2026-11-01", created_at: "2026-01-01" },
        { id: "sub-s", brokerage_id: TS, status: "trialing", stripe_subscription_id: null, stripe_customer_id: null, trial_end: "2026-10-28", current_period_end: "2026-10-28", created_at: "2026-10-01" },
      ],
      brokerage_transfer_requests: [], agent_action_ledger: [], notifications: [], lifecycle_events: [],
      agent_commissions: [{ id: id("b", 51), brokerage_id: TS, transaction_id: TX_ARCH, agent_id: "ag-o", gross_commission: 9000 }],
    }
    for (const f of families) seed[f.table] = seed[f.table] ?? []
    seed.transactions.push(
      { id: TX_CLOSED, brokerage_id: TS, agent_id: "ag-o", status: "closed", offer_id: null },
      { id: TX_LOST, brokerage_id: TS, agent_id: "ag-o", status: "lost", offer_id: OF_L },
      // An ARCHIVED deal — a closed deal archived later still carries its commission rows here, in the origin.
      { id: TX_ARCH, brokerage_id: TS, agent_id: "ag-o", status: "archived", offer_id: null },
      { id: TX_OPEN, brokerage_id: TS, agent_id: "ag-o", status: "active", offer_id: null },
      { id: TX_NULL, brokerage_id: TS, agent_id: "ag-o", offer_id: null },
    )
    seed.offers.push({ id: OF_L, brokerage_id: TS, transaction_id: TX_LOST })
    seed.tasks.push({ id: TK_L, brokerage_id: TS, transaction_id: TX_LOST }, { id: TK_A, brokerage_id: TS, transaction_id: TX_ARCH }, { id: TK_O, brokerage_id: TS, transaction_id: TX_OPEN })
    seed.documents.push({ id: DOC_A, brokerage_id: TS, transaction_id: TX_ARCH })
    seed.contacts.push({ id: "ct-s", brokerage_id: TS, agent_id: "ag-o" })
    return install(memSupabase(seed, { uuidIds: true }))
  }
  const NOWD = new Date(NOW)
  const deps = (svc: MemClient) => ({
    now: () => NOWD,
    assignUserToBrokerage: async (p: Row) => {
      await svc.from("users").update({ brokerage_id: p.brokerageId }).eq("id", p.userId)
      await svc.from("agents").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId)
      await svc.from("user_role_assignments").update({ brokerage_id: p.brokerageId }).eq("user_id", p.userId)
      return { success: true }
    },
    assignRole: async (p: Row) => {
      await svc.from("users").update({ user_type: p.newRole }).eq("id", p.userId)
      await svc.from("user_role_assignments").upsert({ user_id: p.userId, role: p.newRole, brokerage_id: p.brokerageId, team_id: p.teamId ?? null }, { onConflict: "user_id,role" })
      return { success: true }
    },
    domainRecords: async () => ({ success: true, agentId: "ag", coordinatorId: null, domainRecordsCreated: [] }),
    seatGate: async () => ({ allowed: true, reason: "within_limit", message: null }),
    mayUseAndAfford: async () => ({ allowed: true, reason: "ok" }),
    readiness: async () => ({ ready: true, blockers: [], checkedAt: NOWD.toISOString() }),
    emit: async () => ({}),
    notifyAdmins: async () => 1,
    notifyStaff: async () => 1,
  })
  const adopt = async () => {
    const svc = F.db as MemClient
    const req = await BT.requestBrokerageTransfer(svc, { targetBrokerageId: TT, initiatedByUserId: TA, subjectEmail: "dana@solo.test", targetRole: "agent", reason: "Welcome aboard" }, deps(svc))
    if (!req?.ok) return { stage: "request", req }
    const consent = await BT.recordBrokerageTransferConsent(svc, { requestId: req.request.id, actor: { userId: TO, brokerageId: TS, kind: "subject" }, decision: "consent", statement: "I, Dana Lee, consent to moving my workspace into Harbor Realty.", channel: "settings_ui" }, deps(svc))
    return { stage: "consent", consent }
  }
  transferWorld()
  const run = await quiet(adopt)
  const where = (t: string, rid: string) => T(t).find((r) => r.id === rid)?.brokerage_id
  const reqRow = T("brokerage_transfer_requests")[0]
  const dealsRec = reqRow?.migration?.deals as Row | undefined
  check("A-P2-12 POSITIVE (control) the adoption ran to completion; the closed deal stays in the origin and the open deal moves with its task",
    run.r?.stage === "consent" && run.r?.consent?.ok === true && reqRow?.status === "completed" && where("transactions", TX_CLOSED) === TS && where("transactions", TX_OPEN) === TT && where("tasks", TK_O) === TT,
    { stage: run.r?.stage ?? run.threw, status: reqRow?.status, last: reqRow?.migration?.last_error, closed: where("transactions", TX_CLOSED), open: where("transactions", TX_OPEN) })
  check("A-P2-12 NEGATIVE the LOST deal and the ARCHIVED deal stay in the origin (they moved with the person — in neither set)",
    where("transactions", TX_LOST) === TS && where("transactions", TX_ARCH) === TS, { lost: where("transactions", TX_LOST), archived: where("transactions", TX_ARCH) })
  check("A-P2-12 NEGATIVE every row linked to the ended deals stays with them: the lost deal's offer and task, the archived deal's task and document (its commission rows never move)",
    where("offers", OF_L) === TS && where("tasks", TK_L) === TS && where("tasks", TK_A) === TS && where("documents", DOC_A) === TS && where("agent_commissions", id("b", 51)) === TS,
    { offer: where("offers", OF_L), taskL: where("tasks", TK_L), taskA: where("tasks", TK_A), doc: where("documents", DOC_A) })
  check("A-P2-12 POSITIVE evidence: the migration record counts the ended deals it kept (2) beside the closed one (1), and names the status-less deal that moved under the consent",
    !!dealsRec && dealsRec.retained_closed === 1 && dealsRec.retained_ended === 2 && Array.isArray(dealsRec.moved_other) && (dealsRec.moved_other as Row[]).some((d) => d.id === TX_NULL) && !!dealsRec.agreement,
    dealsRec ?? "no deals record")
  const vocab: string[] = [...(TXS.TRANSACTION_STATUSES ?? TXS.TRANSACTION_STATUS_VALUES ?? [])]
  const terminal: string[] = [...(TXS.TRANSACTION_STATUSES_TERMINAL ?? [])], open: string[] = [...(TXS.TRANSACTION_STATUSES_OPEN ?? [])]
  const kept = [...(BT.TRANSFER_RETAINED_DEAL_STATUSES ?? []), ...(BT.TRANSFER_RETAINED_ENDED_DEAL_STATUSES ?? [])]
  check("A-P2-12 DERIVED: the kept statuses ARE the vocabulary's terminal set (closed column + every other ended status), none typed beside it",
    terminal.length > 0 && JSON.stringify([...kept].sort()) === JSON.stringify([...terminal].sort()) && !kept.some((s) => open.includes(s)), { kept, terminal, vocab: vocab.length })
}

// ═══ PART: phone — FP1-B12 (the cap RESERVED, not only checked) and FP1-n1 (the cap set by compare-and-set) ════════════════════
async function partPhone() {
  const BA = id("1", 1)
  const U_OWN = id("4", 1), U_AG1 = id("4", 4)
  const T1 = id("3", 1), L1 = id("2", 1), A1 = id("5", 1), N1 = id("6", 1)
  /** scripts/wave159-qc2-guard.ts's world, trimmed: one number active, `included` in the plan, $3.00 a month beyond it, and a cap. */
  const fresh = (o: { included?: number; capCents?: number | null; ledger?: Row[] } = {}) => {
    const m = memSupabase({
      brokerages: [{ id: BA, name: "Harbor Realty", slug: "harbor-realty", status: "active", plan_tier: "brokerage", updated_at: "2026-12-01T00:00:00.000Z",
        billing_metadata: { provisioning: { owner_user_id: U_OWN }, ...(o.capCents == null ? {} : { telephone_spend_cap_cents: o.capCents }) } }],
      subscription_tiers: [{ id: id("7", 1), tier_name: "brokerage", is_active: true, features: { limits: { included_phone_numbers: o.included ?? 1, overage_number_cents: 300, max_phone_numbers: 10 } } }],
      locations: [{ id: L1, brokerage_id: BA, name: "Harbor Office", office_code: "HQ", status: "active", managing_broker_user_id: null }],
      teams: [{ id: T1, brokerage_id: BA, name: "Harbor Team", location_id: L1, team_lead_id: null, public_slug: null, deleted_at: null }],
      users: [
        { id: U_OWN, brokerage_id: BA, user_type: "broker_owner", first_name: "Olivia", last_name: "Owner", email: "olivia@harbor.test", status: "active", deleted_at: null, platform_role: null, location_id: L1, team_id: null },
        { id: U_AG1, brokerage_id: BA, user_type: "agent", first_name: "Ann", last_name: "Agent", email: "ann@harbor.test", status: "active", deleted_at: null, platform_role: null, location_id: L1, team_id: T1 },
      ],
      agents: [{ id: A1, user_id: U_AG1, brokerage_id: BA, is_active: true, team_id: T1, location_id: L1, public_slug: null }],
      tenant_phone_numbers: [{ id: N1, brokerage_id: BA, scope_type: "brokerage", agent_user_id: null, team_id: null, phone_number: "+15125550100", phone_digits: "+15125550100", number_source: "byoc_twilio", is_active: true, twilio_number_sid: "PN_FIXTURE_HARBOR" }],
      tenant_custom_domains: [], brokerage_settings: [], organization_members: [], user_role_assignments: [],
      agent_action_ledger: [...(o.ledger ?? [])], audit_log: [], phone_number_events: [], superadmin_audit_log: [], lifecycle_events: [], manager_signals: [], platform_incidents: [],
    }, { ...LEDGER_OPTS, missingColumns: { tenant_phone_numbers: ["location_id"] } }) as any
    m.auth = { admin: {}, getUser: async () => ({ data: { user: null }, error: { message: "no session" } }) }
    return install(m)
  }
  const PPR = await load("lib/billing/phone-plan-resolve.ts")
  const PP = await load("app/actions/phone-provisioning.ts")
  const readSpend = PPR.readTelephoneSpend, setCap = PP.setTelephoneSpendCapAction, purchase = PP.purchaseBrokerageNumberAction
  check("FP1-B12/n1 the spend reader and the purchase and cap doors load", [readSpend, setCap, purchase].every((f) => typeof f === "function"))
  const ACTION = "telephony.number.purchase"
  const claim = (n: number, ageMs: number): Row => ({ id: id("f", n), brokerage_id: BA, action: ACTION, status: "proposed", attempts: 1, actor_type: "user", actor_user_id: U_OWN, subject_type: "brokerage", subject_id: BA, idempotency_key: `fp3-inflight-${n}`, detail: { reserved_numbers: 1, scope_type: "brokerage" }, created_at: iso(-ageMs), updated_at: iso(-ageMs) })

  section("FP1-B12 · the spend gate counts every purchase still in flight as bought (the reservation)")
  // One number active, one included, $3.00 beyond it, a $3.00 cap: exactly ONE more (paid) number fits.
  fresh({ capCents: 300 })
  const s0 = (await quiet(() => readSpend(F.db, BA, 1))).r
  check("FP1-B12 POSITIVE (control) nothing in flight: one more number fits the $3.00 cap (allowed, paid)", s0?.ok === true && s0.verdict?.allowed === true && s0.verdict?.paid === true, s0)
  fresh({ capCents: 300, ledger: [claim(1, 60_000)] })
  const s1 = (await quiet(() => readSpend(F.db, BA, 1))).r
  check("FP1-B12 NEGATIVE another purchase is in flight (its claim reserves one number, a minute old): this one would be the SECOND paid number and is refused (it was allowed — checked, not reserved)",
    s1?.ok === true && s1.verdict?.allowed === false, s1)
  fresh({ capCents: 300, ledger: [claim(1, 60 * 60_000)] })
  const s2 = (await quiet(() => readSpend(F.db, BA, 1))).r
  check("FP1-B12 POSITIVE (control) a claim untouched for an hour (a run that died) holds nothing: allowed", s2?.ok === true && s2.verdict?.allowed === true, s2)
  fresh({ capCents: 300, ledger: [claim(1, 60_000)] })
  F.refuseOp = (t: string, m: string) => t === "agent_action_ledger" && m === "select"
  const s3 = (await quiet(() => readSpend(F.db, BA, 1))).r
  F.refuseOp = null
  check("FP1-B12 NEGATIVE (fail closed) the claims in flight cannot be read → refused in words (nothing bought on a guess)", s3?.ok === false && /nothing was bought/.test(String(s3?.error ?? "")), s3)
  // THE REVIEW OF 4d50bbdd2: another purchase saves its number and settles its claim BETWEEN the gate's two reads (claims, active
  // count). The hook finishes it the moment the SECOND of those two tables is first touched — whatever order the reader uses — so the
  // first read saw it one way and the second sees it the other. Counted first and claims read second, it fell between both reads
  // and this purchase was allowed over the cap; read claims-first, it is held or active (or both — the conservative side).
  fresh({ capCents: 300, ledger: [claim(1, 60_000)] })
  let firstRead: string | null = null
  let settledBetween = false
  F.refuseOp = (t: string, m: string) => {
    if (m !== "select" || (t !== "tenant_phone_numbers" && t !== "agent_action_ledger")) return false
    if (firstRead === null) { firstRead = t; return false }
    if (t !== firstRead && !settledBetween) {
      settledBetween = true
      const nums = T("tenant_phone_numbers")
      nums.push({ ...nums[0], id: id("e", 9), phone_number: "+15125550199", phone_digits: "+15125550199", is_active: true })
      const c = T("agent_action_ledger").find((r) => r.idempotency_key === "fp3-inflight-1")
      if (c) c.status = "executed"
    }
    return false
  }
  const s4 = (await quiet(() => readSpend(F.db, BA, 1))).r
  F.refuseOp = null
  check("FP1-B12 POSITIVE (control) the scenario really finished the other purchase between the two reads (its number saved, its claim settled)",
    settledBetween && T("tenant_phone_numbers").length === 2 && T("agent_action_ledger").some((r) => r.idempotency_key === "fp3-inflight-1" && r.status === "executed"), { firstRead, settledBetween })
  check("FP1-B12 NEGATIVE (review of 4d50bbdd2) a purchase that settles BETWEEN the gate's reads is still counted: this second paid number is refused (it was allowed — missed by both reads)",
    s4?.ok === true && s4.verdict?.allowed === false && firstRead === "agent_action_ledger", { firstRead, s4 })

  section("FP1-B12 · two purchases pressed at once under a cap that fits ONE are never both bought (the door, a counted provider seam)")
  fresh({ capCents: 300 })
  F.seat = U_OWN
  const one = await quiet(() => purchase({ phoneNumber: "+15125550111", teamId: T1 }))
  const receipts = () => T("agent_action_ledger").filter((r) => r.action === ACTION)
  check("FP1-B12 POSITIVE (control) one purchase under the cap: bought ONCE (one provider purchase, one number saved)",
    one.r?.success === true && F.twilio.purchases.length === 1 && T("tenant_phone_numbers").filter((r) => r.phone_number === "+15125550111").length === 1, { r: one.r ?? one.threw, purchases: F.twilio.purchases })
  check("FP1-B12 POSITIVE evidence: the purchase is receipted on the action ledger — its claim reserved one number and settled executed (the active count now holds it)",
    receipts().length === 1 && receipts()[0].status === "executed" && (receipts()[0].detail as Row)?.reserved_numbers === 1 && receipts()[0].actor_user_id === U_OWN, receipts().map((r) => [r.status, r.detail, r.actor_user_id]))
  fresh({ capCents: 300 })
  F.seat = U_OWN
  const [ra, rb] = await Promise.all([quiet(() => purchase({ phoneNumber: "+15125550121", teamId: T1 })), quiet(() => purchase({ phoneNumber: "+15125550122", teamId: T1 }))])
  const saved = T("tenant_phone_numbers").filter((r) => r.is_active !== false).length
  check(`FP1-B12 NEGATIVE two purchases at once, room for one paid number: at most ONE is bought and at most two numbers are active (${F.twilio.purchases.length} bought here; both were bought — $6.00 against a $3.00 cap)`,
    F.twilio.purchases.length <= 1 && saved <= 2, { purchases: F.twilio.purchases, saved, a: ra.r ?? ra.threw, b: rb.r ?? rb.threw })
  check("FP1-B12 POSITIVE every claim the two presses made is SETTLED (executed or skipped — the release); none is left holding a number",
    receipts().length === 2 && receipts().every((r) => r.status === "executed" || r.status === "skipped"), receipts().map((r) => r.status))

  section("FP1-n1 · the telephone cap is merged onto the CURRENT billing record (compare-and-set), never written back over a concurrent change")
  fresh()
  F.seat = U_OWN
  const c0 = await quiet(() => setCap(1_000))
  const bm = () => (T("brokerages")[0]?.billing_metadata ?? {}) as Row
  const capRows = () => T("agent_action_ledger").filter((r) => r.action === "telephone.spend_cap.set")
  check("FP1-n1 POSITIVE (control) the owner sets the cap: recorded, the provisioning record kept, the receipt executed with from/to",
    c0.r?.ok === true && bm().telephone_spend_cap_cents === 1_000 && bm().provisioning?.owner_user_id === U_OWN && capRows().length === 1 && capRows()[0].status === "executed" && (capRows()[0].detail as Row)?.to_cents === 1_000,
    { r: c0.r ?? c0.threw, bm: bm(), rec: capRows().map((r) => r.status) })
  fresh()
  F.seat = U_OWN
  let injected = false
  F.beforeUpdate = (table: string, patch: Row) => {
    if (injected || table !== "brokerages" || !patch?.billing_metadata) return
    injected = true
    const row = T("brokerages")[0]
    row.billing_metadata = { ...(row.billing_metadata ?? {}), seat_spend_cap_cents: 25_000 }
    row.updated_at = new Date(Date.parse(String(row.updated_at)) + 60_000).toISOString()
  }
  const c1 = await quiet(() => setCap(2_000))
  F.beforeUpdate = null
  check("FP1-n1 NEGATIVE a billing write that lands between the cap's read and its write is KEPT: the telephone cap AND the seat cap are both on the record (the cap's write replaced it)",
    injected && c1.r?.ok === true && bm().telephone_spend_cap_cents === 2_000 && bm().seat_spend_cap_cents === 25_000 && bm().provisioning?.owner_user_id === U_OWN, { injected, r: c1.r ?? c1.threw, bm: bm() })
  fresh()
  F.seat = U_OWN
  F.beforeUpdate = (table: string, patch: Row) => {
    if (table !== "brokerages" || !patch?.billing_metadata) return
    const row = T("brokerages")[0]
    row.updated_at = new Date(Date.parse(String(row.updated_at)) + 60_000).toISOString()
  }
  const c2 = await quiet(() => setCap(3_000))
  F.beforeUpdate = null
  check("FP1-n1 NEGATIVE a record that changes on EVERY attempt is refused in words after a bounded number of tries — nothing overwritten, the receipt failed (it overwrote on the first try)",
    c2.r?.ok === false && /kept changing/.test(errOf(c2)) && bm().telephone_spend_cap_cents == null && capRows().length === 1 && capRows()[0].status === "failed", { r: c2.r ?? c2.threw, bm: bm(), rec: capRows().map((r) => r.status) })
  fresh()
  F.seat = U_AG1
  const c3 = await quiet(() => setCap(500))
  check("FP1-n1 POSITIVE (control) an agent still cannot set the cap (the gate is unchanged)", c3.r?.ok === false && bm().telephone_spend_cap_cents == null, c3.r ?? c3.threw)
}

// ═══ PART: ledger — FP1-n2 (a re-claim carries its detail) and FP1-n3 (provider_metadata writers move updated_at) ═════════════
async function partLedger() {
  section("FP1-n2 · a RE-CLAIMED action hands its detail on — a settle's governance patch lands on a retry as on a first try")
  const BA = id("1", 1)
  const AL = await load("lib/kernel/action-ledger.ts")
  const withLedger = AL.withActionLedger
  check("FP1-n2 the action ledger loads", typeof withLedger === "function")
  const DETAIL = { governance: { plane: "fixture", verdict: "pending" }, keep: "the claim's own detail" }
  const world = (prior: Row | null) => install(memSupabase({ brokerages: [{ id: BA, name: "Fixture Realty" }], agent_action_ledger: prior ? [prior] : [] }, LEDGER_OPTS))
  const runOnce = (key: string) => quiet(() => withLedger(
    { brokerageId: BA, action: "fixture.retry.run", actor: { type: "system" }, subject: { type: "brokerage", id: BA }, reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", systemSource: "fp3_guard", idempotencyKey: key, detail: DETAIL },
    async () => ({ ok: true }),
    { settle: () => ({ status: "executed", outcome: "done", governancePatch: { verdict: "allowed", decided_by: "fp3 guard" } }), replay: () => ({ ok: false }) },
    { client: F.db },
  ))
  const row = (key: string) => T("agent_action_ledger").find((r) => r.idempotency_key === key)
  world(null)
  const first = await runOnce("fp3-first-1")
  const f = row("fp3-first-1")
  check("FP1-n2 POSITIVE (control) a FIRST claim: the run runs and the governance patch lands on the claim's detail (the detail kept)",
    first.r?.ok === true && f?.status === "executed" && (f?.detail as Row)?.governance?.verdict === "allowed" && (f?.detail as Row)?.keep === DETAIL.keep, { r: first.r ?? first.threw, detail: f?.detail })
  world({ id: id("f", 1), brokerage_id: BA, action: "fixture.retry.run", status: "skipped", attempts: 1, actor_type: "system", subject_type: "brokerage", subject_id: BA, idempotency_key: "fp3-retry-1", detail: DETAIL, created_at: iso(-HOUR), outcome: "held" })
  const again = await runOnce("fp3-retry-1")
  const g = row("fp3-retry-1")
  check("FP1-n2 NEGATIVE a RE-CLAIM (the key's earlier try was skipped): the run runs, and the governance patch lands on the row's own detail (it was dropped — the re-claim came back with no detail)",
    again.r?.ok === true && g?.status === "executed" && g?.attempts === 2 && (g?.detail as Row)?.governance?.verdict === "allowed" && (g?.detail as Row)?.keep === DETAIL.keep, { r: again.r ?? again.threw, attempts: g?.attempts, detail: g?.detail })
  const al = stripComments(raw("lib/kernel/action-ledger.ts"))
  const reclaim = /\.update\(\{ status: "proposed", attempts:[\s\S]{0,400}?\.select\("([^"]+)"\)/.exec(al)
  check("FP1-n2 (stripped source) the re-claim selects the detail with the id", !!reclaim && /\bdetail\b/.test(reclaim[1]), reclaim?.[1] ?? "no re-claim found")

  section("FP1-n3 · every UPDATE of ai_video_projects that writes provider_metadata in the five named writers also moves updated_at")
  /** The `.update({ … })` object literals of one source that write provider_metadata at the TOP level of the patch: table, line,
   *  stamped. Read from source with comments blanked (positions kept) and strings blanked for the brace walk. */
  const updatesOf = (src: string) => {
    const code = blankComments(src)
    const shape = blankStrings(code)
    const out: Array<{ line: number; table: string | null; stamped: boolean }> = []
    const re = /\.update\(\s*\{/g
    let m: RegExpExecArray | null
    while ((m = re.exec(shape))) {
      const open = shape.indexOf("{", m.index)
      let depth = 0, end = -1
      for (let i = open; i < shape.length; i++) { const c = shape[i]; if (c === "{" || c === "[" || c === "(") depth++; else if (c === "}" || c === "]" || c === ")") { depth--; if (depth === 0) { end = i; break } } }
      if (end < 0) continue
      // TOP LEVEL ONLY: every character nested deeper than the patch object itself is blanked, so a key inside provider_metadata
      // (or any nested value) is not read as a column of the patch.
      let d = 0, top = ""
      for (let i = open; i <= end; i++) { const c = shape[i]; if (c === "{" || c === "[" || c === "(") d++; top += d <= 1 ? c : " "; if (c === "}" || c === "]" || c === ")") d-- }
      if (!/[{,\s]provider_metadata\s*:/.test(top)) continue
      const before = code.slice(Math.max(0, m.index - 400), m.index)
      const froms = [...before.matchAll(/\.from\(\s*["'`](\w+)["'`]\s*\)/g)]
      out.push({ line: code.slice(0, m.index).split("\n").length, table: froms.length ? froms[froms.length - 1][1] : null, stamped: /[{,\s]updated_at\s*:/.test(top) })
    }
    return out
  }
  const FILES = ["lib/video/intro-video-reactor.ts", "lib/video/chapter-video-generator.ts", "app/actions/link-to-video.ts", "app/actions/video-generation.ts", "app/actions/creative-playbooks.ts"]
  const found = FILES.map((f) => ({ f, sites: updatesOf(raw(f)).filter((s) => s.table === "ai_video_projects") }))
  const unstamped = found.flatMap((x) => x.sites.filter((s) => !s.stamped).map((s) => `${x.f}:${s.line}`))
  check(`FP1-n3 NEGATIVE every provider_metadata UPDATE of ai_video_projects in the five writers stamps updated_at (${found.reduce((n, x) => n + x.sites.length, 0)} sites; the Video Studio's compare-and-set could not see them)`,
    found.every((x) => x.sites.length >= 1) && unstamped.length === 0, { perFile: found.map((x) => `${x.f}: ${x.sites.length}`), unstamped })
  const specimen = (stamp: string) => `await svc.from("ai_video_projects").update({ status: "generating", provider_metadata: { provider: "did", ${stamp ? "" : "updated_at: 1"} }, ${stamp} }).eq("id", x)`
  const pc1 = updatesOf(specimen("")), pc2 = updatesOf(specimen("updated_at: new Date().toISOString()"))
  check("FP1-n3 POSITIVE CONTROL the finder flags a planted unstamped writer (an updated_at INSIDE provider_metadata does not count) and passes a stamped one",
    pc1.length === 1 && pc1[0].table === "ai_video_projects" && pc1[0].stamped === false && pc2.length === 1 && pc2[0].stamped === true, { pc1, pc2 })
  const studio = updatesOf(raw("lib/video/video-staging.ts")).filter((s) => s.table === "ai_video_projects")
  check("FP1-n3 POSITIVE CONTROL the finder sees the Video Studio's own compare-and-set write (lib/video/video-staging.ts) as stamped", studio.length >= 1 && studio.every((s) => s.stamped), studio)
  const avatar = updatesOf(raw("lib/video/avatar-track-submit.ts")).filter((s) => s.table === "ai_video_projects")
  check("FP1-n3 NOT A DEFECT lib/video/avatar-track-submit.ts writes provider_metadata only on the INSERT of a new row (no UPDATE carries it — nothing a compare-and-set could have read)",
    avatar.length === 0 && /\.insert\(/.test(stripComments(raw("lib/video/avatar-track-submit.ts"))), avatar)
}

const RUN: Record<Part, () => Promise<void>> = { coaching: partCoaching, team: partTeam, deal: partDeal, phone: partPhone, ledger: partLedger }
;(async () => {
  console.log(`\n▶ part: ${PART}`)
  try { await RUN[PART as Part]() } catch (e) { check(`part ${PART} ran to the end`, false, String((e as Error)?.stack ?? e).slice(0, 600)) }
  check(`part ${PART}: no network call was attempted`, F.net === 0, F.net)
  console.log(`FP3_PART_RESULT ${PART} passed=${passed} failed=${failed}`)
  process.exit(0)
})()
