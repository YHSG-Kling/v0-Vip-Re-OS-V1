#!/usr/bin/env tsx
/**
 * scripts/wave157-l-guard.ts — wave 157, lane 157L. REAL PRODUCTION RELEASE BOUNDARIES: a static test, an old SHA or a
 * simulation never stands in for live evidence.
 *
 * §A  W157-29 — SECURITY READBACK GREEN is reached only by a dated live read by a named reader. The REAL release-state rule
 *     (lib/platform/go-live-readiness.ts releaseStateVerdict) is DRIVEN: evidence citing a `.sql` / migration file or a
 *     test / guard run is refused (red at base: accepted); a simulation (`simulated` origin, a `LIVE` status, dry-run /
 *     fixture / synthetic evidence) never sets a live state (dry run red at base); every specimen is still accepted.
 * §B  W157-30 — CODE GREEN certifies the EXACT pushed commit. The verdict refuses a row with no freshness reader (red at
 *     base: accepted), and codeShaFreshness is DRIVEN on a throwaway git repository in os.tmpdir(): the certified commit is
 *     fresh, an older one stale, a sheet-only commit keeps it fresh, a code commit makes it stale. ciCertifiesSha /
 *     latestGreenClaim are DRIVEN over GitHub's REST shape with the facts measured on 2026-11-30 (runs 46426984167 /
 *     46426984181 at 968ce599): the measured SHA is certified; the same runs refused for a newer pushed SHA; a cancelled half
 *     refuses; a failing e2e refuses. (absent at base: the functions did not exist.)
 * §C  W157-31 — the owner-approved MANUAL E2E. e2eRequiredJobs DERIVES the jobs from .github/workflows/e2e.yml;
 *     manualE2EVerdict is DRIVEN: the measured GitHub history (one 2026-07-21 dispatch of the old one-job workflow + nightly
 *     schedule runs) is NOT a pass; no dispatch = NOT RUN; queued = PENDING; overlapping halves = HALVES OVERLAPPED; another
 *     commit / a failure are refused; the sequential all-green run PASSES (positive control). manualE2ERecorded lifts the
 *     MANUAL-E2E blocker only from a dated PASSED line with run id, workflow_dispatch, head and no-overlap; MANUAL-E2E blocks
 *     PREVIEW LIVE VERIFIED. (absent at base.)
 * §D  W157-28 — role and tenant-shape access, SIMULATED (in-memory database, the REAL gates): the four tenant shapes (solo +
 *     assistant; team sponsor; brokerage admin; multi-location brokerage with offices and two teams) plus a team lead on a
 *     member deal, an off-platform vendor and a portal Contact, through resolveLeadVisibility / leadRowInScope
 *     (lib/auth/lead-visibility.ts), assertCanActOnContact (lib/auth/contact-access.ts, via registerHooks seams for the
 *     session and the service client) and loadDealWorkAccess (lib/auth/deal-work-ownership.ts). NEGATIVES: an agent sees
 *     Leads (refused — already true at base); a team lead reads ANOTHER team's Contact (refused — RED AT BASE: admitted).
 * §E  Provider truth. getBrokerageProviderReadiness is DRIVEN: a saved credential no provider confirmed reads
 *     `saved_unverified`, never Connected (red at base: live_connected); a confirmed one reads live_connected (control). The
 *     go-live board's AI-gateway row is DRIVEN with a COUNTED connector stub: a present key is checked live and a refused key
 *     reads broken (red at base: "ready" with zero calls); the key never appears in any detail.
 * §F  The owner sheet (docs/operations/WAVE157-OWNER-ACTION-SHEET.md): every step has its fields, in the required order; no
 *     owner SQL is re-pasted (cited by section); the release-state table is judged by the one rule; R6 and MANUAL-E2E lines.
 *
 * RED AT BASE: W157L_ROOT=<pre-wave tree> runs the same checks against the starting commit.
 * Honesty: §D and §E are SIMULATED (in-memory). Nothing here reads GitHub, the live database or a provider.
 */
import { existsSync, readFileSync, readdirSync, statSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157L_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams (installed before any product module loads) ─────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__L = { mem: null as MemClient | null, seat: null as string | null, connectorCalls: [] as Array<{ connector: string; path: string }>, connectorOk: true }
G.__L.ctx = () => {
  const m = G.__L.mem as MemClient
  const user = G.__L.seat ? (m.tables.users ?? []).find((r: Row) => r.id === G.__L.seat) : null
  const agent = user ? (m.tables.agents ?? []).find((a: Row) => a.user_id === user.id) : null
  return user
    ? { isAuthenticated: true, userId: user.id, agentId: agent?.id ?? null, brokerageId: user.brokerage_id, userType: user.user_type, isImpersonating: false, impersonationMode: null, impersonatorUserId: null }
    : { isAuthenticated: false, userId: "", agentId: null, brokerageId: null, userType: null, isImpersonating: false, impersonationMode: null, impersonatorUserId: null }
}
const GLOBAL_STUBS: Record<string, string> = { "server-only": "export {}" }
/** Stubs bound to ONE importer (parentURL contains the key), so no other module is handed a partial module. */
const PARENT_STUBS: Record<string, Record<string, string>> = {
  "lib/auth/contact-access.ts": {
    "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__L.mem }",
    "@/lib/identity/get-agent-context": "export const getAgentContext = async () => globalThis.__L.ctx()",
    "@/lib/platform/acting-context": "export const READ_ONLY_ACTING_ERROR = 'read-only impersonation'",
  },
  "lib/platform/go-live-readiness.ts": {
    "@/lib/agentic-os/connector-gateway": "export async function callConnector(req){ globalThis.__L.connectorCalls.push({ connector: req.connector, path: req.path }); return globalThis.__L.connectorOk ? { ok: true, status: 200, data: {} } : { ok: false, status: 401, data: { error: 'invalid key sk-provider-body-detail' } } }",
    "@/lib/providers/payment": "export async function getStripeBalance(){ return { success: false, notConfigured: true, error: null } }",
    "@/lib/kernel/email-deliverability": "export async function probeSendgridDomainAuth(){ return { status: 'not_configured', detail: 'unset' } }",
    "@/lib/billing/resolve-stripe-account": "export async function resolvePlatformStripeAccount(){ return { status: 'unresolved' } }",
    "@/lib/external/batchdata-mcp": "export async function callBatchDataMcp(){ return { ok: false, error: 'unset' } }",
  },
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
    if (GLOBAL_STUBS[spec] !== undefined) return { url: dataUrl(GLOBAL_STUBS[spec]), shortCircuit: true }
    const parent = String(ctx?.parentURL ?? "")
    for (const [p, stubs] of Object.entries(PARENT_STUBS)) if (parent.includes(p) && stubs[spec] !== undefined) return { url: dataUrl(stubs[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
const today = new Date().toISOString().slice(0, 10)
const FIVE = ["CODE GREEN", "SECURITY READBACK GREEN", "LEGAL/LICENSING READY", "PREVIEW LIVE VERIFIED", "PUBLIC RELEASE AUTHORIZED"]

let lib: any = {}, rules: any = {}
const row = (k: string, over: Record<string, string> = {}) => { const s = lib.RELEASE_STATES.find((x: any) => x.key === k); return { state: k, status: "MET", date: today, origin: s.specimen.origin, reader: s.specimen.reader, evidence: s.specimen.evidence, ...over } }
const specimenSha = () => (typeof lib.codeGreenSha === "function" ? lib.codeGreenSha(row("CODE GREEN").evidence) : /\b(?:head|at)\s+([0-9a-f]{7,40})\b/.exec(row("CODE GREEN").evidence)?.[1]) ?? ""
const specimenFresh = (sha: string) => (sha === specimenSha() ? "fresh" : "stale")
const met = (k: string, over: Record<string, string> = {}, open: string[] = []) => lib.releaseStateVerdict(k, row(k, over), { openBlockers: open, otherStatesMet: true, codeShaFresh: specimenFresh })

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA() {
  section("§A W157-29 — SECURITY READBACK GREEN only from a dated live read; a simulation never sets a live state")
  const sec = "SECURITY READBACK GREEN"
  check("W157-29 POSITIVE CONTROL — the owner's dated live read on hrvaqgvukzxfskkcrwbt (pg_policies + storage_bucket_policy_readiness()) with no open blocker is MET", met(sec).met === true, met(sec))
  const sqlFile = met(sec, { evidence: `${row(sec).evidence}; applied per supabase/migrations/m855-brokerage-forms-storage-policies.sql` })
  check("W157-29 NEGATIVE — the same row citing a static SQL file is NOT MET (a file of SQL that exists has not been applied)", sqlFile.met === false, sqlFile)
  const testRun = met(sec, { evidence: `${row(sec).evidence}; test:storage-policy-readiness green, chain GUARD_EXIT=0` })
  check("W157-29 NEGATIVE — the same row resting on a test / guard run is NOT MET (a passing test proves code, never the live project)", testRun.met === false, testRun)
  check("W157-29 NEGATIVE — a test origin (ci / local_chain) can never satisfy it, whatever the evidence says", !met(sec, { origin: "ci" }).met && !met(sec, { origin: "local_chain" }).met)
  check("W157-29 NEGATIVE — LEGAL/LICENSING READY and PUBLIC RELEASE AUTHORIZED refuse a static artifact too; their specimens are accepted (control)",
    !met("LEGAL/LICENSING READY", { evidence: `${row("LEGAL/LICENSING READY").evidence}; docs/legal draft passes test:legal-packets` }).met && met("LEGAL/LICENSING READY").met
    && !met("PUBLIC RELEASE AUTHORIZED", { evidence: "owner: go — npm run guard green" }).met && met("PUBLIC RELEASE AUTHORIZED").met)
  check("W157-29 NEGATIVE — the live read is refused while any blocker it names is open (O1, O1-LM, O2, R6), each alone",
    ["O1", "O1-LM", "O2", "R6"].every((b) => !met(sec, {}, [b]).met))

  // A simulation can never set a state LIVE.
  const sims: string[] = []
  for (const k of FIVE.filter((x) => x !== "CODE GREEN")) {
    if (met(k, { status: "LIVE" }).met) sims.push(`${k}: status LIVE accepted`)
    if (met(k, { origin: "simulated" }).met) sims.push(`${k}: simulated origin accepted`)
    for (const w of ["a dry run of the journey", "against the fixture tenant", "synthetic sign-in", "emulated provider"]) if (met(k, { evidence: `${row(k).evidence}; ${w}` }).met) sims.push(`${k}: "${w}" accepted`)
    if (!met(k).met) sims.push(`${k}: its live specimen refused (control)`)
  }
  check(`W157-29 SIMULATION NEVER SETS A LIVE STATE — for the four live states a 'LIVE' status, a simulated origin, and dry-run / fixture / synthetic / emulated evidence are all refused; each live specimen is accepted (${FIVE.length - 1} × 7 controls)`, sims.length === 0, sims)
  check("W157-29 CODE GREEN is not live: a simulated origin is refused there too", !met("CODE GREEN", { origin: "simulated" }).met)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const HEAD968 = "968ce5995c6c7e1e9c2d3484f249bec253172c23"
/** GitHub REST shape, the facts read on 2026-11-30 (`actions/runs?head_sha=968ce599…` and each run's `/jobs`). */
const job = (name: string, conclusion: string | null, started_at: string, completed_at: string) => ({ name, status: "completed", conclusion, started_at, completed_at })
const MEASURED_CI = [
  { id: 46426984167, name: "guards", event: "pull_request", status: "completed", conclusion: "success", head_sha: HEAD968, jobs: [
    job("egress-guards-half (first)", "success", "2026-11-30T13:17:58Z", "2026-11-30T13:49:01Z"), job("egress-guards-half (second)", "success", "2026-11-30T13:17:58Z", "2026-11-30T13:42:39Z"), job("egress-guards", "success", "2026-11-30T13:49:03Z", "2026-11-30T13:49:06Z")] },
  { id: 46426984181, name: "build", event: "pull_request", status: "completed", conclusion: "success", head_sha: HEAD968, jobs: [
    job("next-build-half (dashboard)", "success", "2026-11-30T13:17:58Z", "2026-11-30T13:38:47Z"), job("next-build-half (rest)", "success", "2026-11-30T13:17:58Z", "2026-11-30T13:35:27Z"), job("next-build-full", "skipped", "2026-11-30T13:17:57Z", "2026-11-30T13:17:56Z"), job("next-build", "success", "2026-11-30T13:38:49Z", "2026-11-30T13:38:52Z")] },
  { id: 46426952112, name: "guards", event: "push", status: "completed", conclusion: "success", head_sha: HEAD968, jobs: [
    job("egress-guards-half (second)", "success", "2026-11-30T13:17:47Z", "2026-11-30T13:48:51Z"), job("egress-guards-half (first)", "success", "2026-11-30T13:17:47Z", "2026-11-30T13:41:29Z"), job("egress-guards", "success", "2026-11-30T13:48:53Z", "2026-11-30T13:48:57Z")] },
]

function tempRepo(): { dir: string; git: (...a: string[]) => string; commit: (files: Record<string, string>, msg: string) => string } {
  const dir = mkdtempSync(join(tmpdir(), "w157l-sha-"))
  const git = (...a: string[]) => { const r = spawnSync("git", a, { cwd: dir, encoding: "utf8" }); if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`); return r.stdout.trim() }
  git("init", "-q"); git("config", "user.email", "w157l@example.test"); git("config", "user.name", "w157l"); git("config", "commit.gpgsign", "false")
  const commit = (files: Record<string, string>, msg: string) => {
    for (const [f, c] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), c) }
    git("add", "-A"); git("commit", "-q", "-m", msg); return git("rev-parse", "HEAD")
  }
  return { dir, git, commit }
}

async function sectionB() {
  section("§B W157-30 — CODE GREEN, the build, the chain and CI certify the EXACT pushed SHA")
  const cg = (over: Record<string, string>, fresh?: (s: string) => string) => lib.releaseStateVerdict("CODE GREEN", row("CODE GREEN", over), { openBlockers: [], ...(fresh ? { codeShaFresh: fresh } : {}) })
  const noReader = cg({})
  check("W157-30 NEGATIVE — a CODE GREEN row with no reader that compares its commit with the pushed tree is NOT MET (fail closed)", noReader.met === false, noReader)
  check("W157-30 POSITIVE CONTROL — the specimen (head + chain exit line + CI run id), judged against a reader that finds its commit fresh, is MET", cg({}, specimenFresh).met === true, cg({}, specimenFresh))
  check("W157-30 NEGATIVE — a row with the exit line and run id but NO commit is NOT MET; a row with no CI run id is NOT MET",
    !cg({ evidence: "guards run 46426984167 green; chain log final line GUARD_EXIT=0" }, () => "fresh").met && !cg({ evidence: `head ${specimenSha()}: chain log final line GUARD_EXIT=0` }, specimenFresh).met)

  if (typeof rules.codeShaFreshness !== "function" || typeof rules.ciCertifiesSha !== "function" || typeof rules.latestGreenClaim !== "function") {
    check("W157-30 the exact-SHA rules exist in scripts/release-rules.ts (codeShaFreshness, ciCertifiesSha, latestGreenClaim)", false, "absent")
    return
  }
  // A throwaway repository: the freshness reader is the REAL one, over real git.
  const repo = tempRepo()
  try {
    const shaA = repo.commit({ "lib/a.ts": "export const a = 1\n" }, "A")
    const shaB = repo.commit({ "lib/a.ts": "export const a = 2\n" }, "B")
    const fresh1 = rules.codeShaFreshness(repo.dir)
    const vB = cg({ evidence: `head ${shaB.slice(0, 8)}: guards run 46426984167 green; chain log final line GUARD_EXIT=0` }, fresh1)
    const vA = cg({ evidence: `head ${shaA.slice(0, 8)}: guards run 46426984167 green; chain log final line GUARD_EXIT=0` }, fresh1)
    check("W157-30 POSITIVE — the row naming the commit the tree IS reads MET (real git, real codeShaFreshness)", vB.met === true, vB)
    check("W157-30 NEGATIVE — the row naming an OLDER commit is refused as 'an old SHA's green is not the latest green'", vA.met === false && /OLDER tree/.test(vA.why), vA)
    repo.commit({ "docs/operations/WAVE157-OWNER-ACTION-SHEET.md": "| CODE GREEN | MET |\n" }, "C: write the row")
    const fresh2 = rules.codeShaFreshness(repo.dir)
    check("W157-30 POSITIVE — writing the row in the owner sheet (a sheet-only commit) does not make the certified commit stale", fresh2(shaB) === "fresh")
    repo.commit({ "lib/a.ts": "export const a = 3\n" }, "D: code changed")
    const fresh3 = rules.codeShaFreshness(repo.dir)
    check("W157-30 NEGATIVE — any code commit after it makes the row stale; an unknown commit reads unknown (never fresh)", fresh3(shaB) === "stale" && fresh3("0123456789abcdef0123456789abcdef01234567") === "unknown")
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }

  const cert = rules.ciCertifiesSha(HEAD968, MEASURED_CI)
  check(`W157-30 POSITIVE — the measured runs certify 968ce599 exactly (guards ${cert.guardsRun}, build ${cert.buildRun}: both halves + verdict, next-build)`, cert.certified === true && cert.guardsRun === 46426984167 && cert.buildRun === 46426984181, cert)
  const NEWER = "5a1b2c3d4e5f60718293a4b5c6d7e8f901234567"
  const stale = rules.ciCertifiesSha(NEWER, MEASURED_CI)
  check("W157-30 NEGATIVE — the SAME green runs do not certify a newer pushed SHA (an old SHA's CI is never the pushed commit's CI)", stale.certified === false && stale.why.some((w: string) => /no guards run/.test(w)), stale)
  const cancelled = MEASURED_CI.map((r) => r.id === 46426984167 ? { ...r, id: 46426999999, jobs: r.jobs.map((j) => j.name === "egress-guards-half (second)" ? { ...j, conclusion: "cancelled" } : j) } : r)
  check("W157-30 NEGATIVE — a newer guards run at the same SHA with a CANCELLED half refuses the certification (the newest attempt decides)", rules.ciCertifiesSha(HEAD968, cancelled).certified === false)
  const claimOld = rules.latestGreenClaim({ claimedSha: HEAD968, pushedSha: NEWER, runs: [...MEASURED_CI, ...MEASURED_CI.map((r) => ({ ...r, id: r.id + 1, head_sha: NEWER }))] })
  check("W157-30 NEGATIVE — 'latest green' claimed for the OLD SHA while a newer one is pushed is refused, by name", claimOld.allowed === false && claimOld.why.some((w: string) => /older SHA/.test(w)), claimOld)
  const claimOk = rules.latestGreenClaim({ claimedSha: NEWER, pushedSha: NEWER, runs: MEASURED_CI.map((r) => ({ ...r, head_sha: NEWER })) })
  check("W157-30 POSITIVE CONTROL — the claim for the pushed SHA with its own green runs is allowed", claimOk.allowed === true, claimOk)
  const claimE2E = rules.latestGreenClaim({ claimedSha: NEWER, pushedSha: NEWER, runs: [...MEASURED_CI.map((r) => ({ ...r, head_sha: NEWER })), { id: 47000000001, name: "e2e", event: "workflow_dispatch", status: "completed", conclusion: "failure", head_sha: NEWER, jobs: [] }] })
  check("W157-30 NEGATIVE — a FAILING e2e run on the pushed SHA makes 'latest green' refused", claimE2E.allowed === false && claimE2E.why.some((w: string) => /e2e run 47000000001/.test(w)), claimE2E)

  const sheet = raw("docs/operations/WAVE157-OWNER-ACTION-SHEET.md")
  const rows = lib.parseReleaseStateTable(sheet)
  const v = lib.releaseStateVerdict("CODE GREEN", rows.get("CODE GREEN"), { openBlockers: [], codeShaFresh: rules.codeShaFreshness(ROOT) })
  check(`W157-30 the owner sheet's CODE GREEN row reads MET only if the rule accepts it against THIS tree (now: ${v.met ? "MET" : `NOT MET — ${v.why}`}; derived)`, rows.has("CODE GREEN") && (rows.get("CODE GREEN")?.status !== "MET" || v.met))
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC() {
  section("§C W157-31 — the owner-approved MANUAL E2E is attributed to a real run, or it did not run")
  if (typeof rules.e2eRequiredJobs !== "function" || typeof rules.manualE2EVerdict !== "function" || typeof rules.manualE2ERecorded !== "function") {
    check("W157-31 the manual-E2E rules exist in scripts/release-rules.ts (e2eRequiredJobs, manualE2EVerdict, manualE2ERecorded)", false, "absent")
    return
  }
  const req = rules.e2eRequiredJobs(raw(".github/workflows/e2e.yml"))
  check(`W157-31 the required jobs are DERIVED from e2e.yml: flows "${req.flows}", halves ${JSON.stringify(req.halves)}, verdict "${req.verdict}"`, !!req.flows && req.halves.length >= 2 && !!req.verdict && req.all.length === req.halves.length + 2, req)
  const third = rules.e2eRequiredJobs(raw(".github/workflows/e2e.yml").replace(/shard: \[first, second\]/, "shard: [first, second, third]"))
  check("W157-31 POSITIVE CONTROL — a third shard added to the workflow becomes a required third half (nothing pinned)", third.halves.length === req.halves.length + 1)

  const H = req.halves
  const t = (m: number) => new Date(Date.UTC(2026, 11, 1, 8, 0) + m * 60_000).toISOString().replace(".000", "")
  const e2eRun = (over: Record<string, unknown>, jobs: any[]) => ({ id: 47100000001, name: "e2e", path: ".github/workflows/e2e.yml", event: "workflow_dispatch", status: "completed", conclusion: "success", head_sha: HEAD968, jobs, ...over })
  const seqJobs = () => [job(req.flows, "success", t(0), t(10)), job(H[0], "success", t(11), t(40)), job(H[1], "success", t(41), t(70)), job(req.verdict, "success", t(71), t(72))]
  // The measured history: 134 runs; ONE dispatch (2026-07-21, the old one-job workflow); every other run a nightly schedule on main.
  const measured = [
    { id: 46499521069, name: "e2e", path: ".github/workflows/e2e.yml", event: "schedule", status: "completed", conclusion: "success", head_sha: "f18bce181b6aa98b818af5ddcd0d1c16283735ea", jobs: [job("e2e-flows", "success", "2026-11-30T19:50:03Z", "2026-11-30T19:55:07Z")] },
    { id: 29818531549, name: "e2e", path: ".github/workflows/e2e.yml", event: "workflow_dispatch", status: "completed", conclusion: "success", head_sha: "f18bce181b6aa98b818af5ddcd0d1c16283735ea", jobs: [job("e2e-flows", "success", "2026-07-21T09:30:18Z", "2026-07-21T09:35:50Z")] },
  ]
  const vMeasured = rules.manualE2EVerdict(measured, req)
  check(`W157-31 THE MEASURED HISTORY IS NOT A PASS — the only dispatch (run 29818531549, 2026-07-21) ran the old one-job workflow: ${vMeasured.state}`, vMeasured.state === "RAN AN OLDER WORKFLOW" && vMeasured.runId === 29818531549, vMeasured)
  check("W157-31 NEGATIVE — nightly schedule runs alone are NOT the manual run (NOT RUN); no runs at all is NOT RUN",
    rules.manualE2EVerdict(measured.filter((r) => r.event === "schedule"), req).state === "NOT RUN" && rules.manualE2EVerdict([], req).state === "NOT RUN")
  check("W157-31 NEGATIVE — a queued / in-progress / waiting dispatch is PENDING, never 'ran'",
    ["queued", "in_progress", "waiting"].every((s) => rules.manualE2EVerdict([e2eRun({ status: s, conclusion: null }, [])], req).state === "PENDING"))
  const pass = rules.manualE2EVerdict([...measured, e2eRun({}, seqJobs())], req, HEAD968)
  check(`W157-31 POSITIVE CONTROL — flows, then half, then half, then verdict, all green, one at a time: PASSED (durations ${JSON.stringify(pass.durations)})`, pass.state === "PASSED" && pass.durations[req.flows] === 10 && pass.durations[H[0]] === 29, pass)
  const overlap = seqJobs().map((j) => j.name === H[1] ? { ...j, started_at: t(30) } : j)
  check("W157-31 NEGATIVE — the two credentialed halves OVERLAPPING in the one live database is its own failure, though every job is green", rules.manualE2EVerdict([e2eRun({}, overlap)], req).state === "HALVES OVERLAPPED")
  const early = seqJobs().map((j) => j.name === H[0] ? { ...j, started_at: t(5) } : j)
  check("W157-31 NEGATIVE — a half that starts before the flows finished overlaps too", rules.manualE2EVerdict([e2eRun({}, early)], req).state === "HALVES OVERLAPPED")
  check("W157-31 NEGATIVE — a failing half is FAILED; a run on another commit is RAN ON ANOTHER COMMIT",
    rules.manualE2EVerdict([e2eRun({ conclusion: "failure" }, seqJobs().map((j) => j.name === H[1] ? { ...j, conclusion: "failure" } : j))], req).state === "FAILED"
    && rules.manualE2EVerdict([e2eRun({}, seqJobs())], req, "5a1b2c3d4e5f60718293a4b5c6d7e8f901234567").state === "RAN ON ANOTHER COMMIT")

  const good = "- MANUAL-E2E status: PASSED 2026-12-02 — run 47100000001 workflow_dispatch head 968ce599; flows 10 min, first half 29 min, second half 29 min, verdict success; halves did not overlap"
  const recordedNeg = [
    "- MANUAL-E2E status: NOT RUN — read 2026-11-30",
    "- MANUAL-E2E status: PENDING 2026-12-02 — run 47100000001 workflow_dispatch head 968ce599 queued",
    good.replace("workflow_dispatch", "schedule"),
    good.replace(" halves did not overlap", ""),
    good.replace("run 47100000001", "the run"),
    good.replace("head 968ce599; ", ""),
    `${good} (simulated)`,
  ].filter((l) => rules.manualE2ERecorded(l))
  check("W157-31 NEGATIVE — a NOT RUN / PENDING line, a schedule run, no no-overlap fact, no run id, no head, or a simulated line never lifts MANUAL-E2E", recordedNeg.length === 0, recordedNeg)
  check("W157-31 POSITIVE CONTROL — the dated PASSED line with run id, workflow_dispatch, head and no overlap lifts it", rules.manualE2ERecorded(good) === true)
  const sheet = raw("docs/operations/WAVE157-OWNER-ACTION-SHEET.md")
  const line = /^- MANUAL-E2E status:[^\n]*$/m.exec(sheet)?.[0] ?? ""
  const lifted = rules.manualE2ERecorded(sheet)
  check(`W157-31 the owner sheet carries the MANUAL-E2E line, and it reads PASSED only if the rule accepts it (now: ${lifted ? "PASSED" : "NOT lifted"} — derived)`, line.length > 0 && (lifted || !/\bPASSED\b/.test(line)), line)
  check("W157-31 MANUAL-E2E blocks PREVIEW LIVE VERIFIED and PUBLIC RELEASE AUTHORIZED; with it discharged the specimens are MET (control)",
    !met("PREVIEW LIVE VERIFIED", {}, ["MANUAL-E2E"]).met && !met("PUBLIC RELEASE AUTHORIZED", {}, ["MANUAL-E2E"]).met && met("PREVIEW LIVE VERIFIED").met && met("PUBLIC RELEASE AUTHORIZED").met)
  const rb = raw("scripts/release-blockers-guard.ts")
  check("W157-31 test:release-blockers derives the MANUAL-E2E obligation from the sheet through the one rule (so §H's open blockers carry it)", /id:\s*"MANUAL-E2E"/.test(rb) && /manualE2ERecorded\(/.test(rb))
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
// solo + assistant
const B_SOLO = id("b", 1), U_SOLO = id("a", 1), U_ASSIST = id("a", 2), AG_SOLO = id("e", 1), C_SOLO = id("c", 1)
// team sponsor (a team-tier tenant: the team is the tenant)
const B_TEAM = id("b", 2), U_TL = id("a", 3), U_TM = id("a", 4), AG_TL = id("e", 3), AG_TM = id("e", 4), T_SPONSOR = id("f", 1), C_TM = id("c", 2)
// brokerage admin
const B_BRK = id("b", 3), U_BA = id("a", 5), U_CO = id("a", 6), U_BAGENT = id("a", 7), AG_BAGENT = id("e", 7), C_BRK = id("c", 3)
// multi-location: two offices, two teams
const B_ML = id("b", 4), LOC1 = id("1", 1), LOC2 = id("1", 2), T_A = id("f", 2), T_B = id("f", 3)
const U_LA = id("a", 8), U_LB = id("a", 9), U_AA = id("a", 10), U_AB = id("a", 11), U_TC1 = id("a", 12), U_PORTAL = id("a", 13), U_TC_WIDE = id("a", 14), U_CO_ML = id("a", 15)
const AG_A = id("e", 10), AG_B = id("e", 11), C_A = id("c", 4), C_B = id("c", 5), C_PORTAL = id("c", 6), D_A = id("d", 1), D_B = id("d", 2)
const user = (uid: string, brokerage_id: string, user_type: string, extra: Row = {}) => ({ id: uid, brokerage_id, user_type, platform_role: null, status: "active", deleted_at: null, ...extra })
function accessWorld(opts: { refuse?: Record<string, string> } = {}): MemClient {
  return memSupabase({
    brokerages: [{ id: B_SOLO, plan_tier: "solo_agent" }, { id: B_TEAM, plan_tier: "team" }, { id: B_BRK, plan_tier: "brokerage" }, { id: B_ML, plan_tier: "multi_location" }],
    users: [
      user(U_SOLO, B_SOLO, "broker_owner"), user(U_ASSIST, B_SOLO, "tc"),
      user(U_TL, B_TEAM, "team_lead"), user(U_TM, B_TEAM, "agent"),
      user(U_BA, B_BRK, "broker_admin"), user(U_CO, B_BRK, "compliance_officer"), user(U_BAGENT, B_BRK, "agent"),
      user(U_LA, B_ML, "team_lead", { location_id: LOC1 }), user(U_LB, B_ML, "team_lead", { location_id: LOC2 }), user(U_AA, B_ML, "agent", { location_id: LOC1 }),
      user(U_AB, B_ML, "agent", { location_id: LOC2 }), user(U_TC1, B_ML, "tc", { location_id: LOC1 }), user(U_PORTAL, B_ML, "contact"),
      user(U_TC_WIDE, B_ML, "tc"), user(U_CO_ML, B_ML, "compliance_officer", { location_id: LOC1 }),
    ],
    agents: [
      { id: AG_SOLO, user_id: U_SOLO, brokerage_id: B_SOLO, team_id: null, is_active: true },
      { id: AG_TL, user_id: U_TL, brokerage_id: B_TEAM, team_id: T_SPONSOR, is_active: true }, { id: AG_TM, user_id: U_TM, brokerage_id: B_TEAM, team_id: T_SPONSOR, is_active: true },
      { id: AG_BAGENT, user_id: U_BAGENT, brokerage_id: B_BRK, team_id: null, is_active: true },
      { id: AG_A, user_id: U_AA, brokerage_id: B_ML, team_id: T_A, location_id: LOC1, is_active: true }, { id: AG_B, user_id: U_AB, brokerage_id: B_ML, team_id: T_B, location_id: LOC2, is_active: true },
    ],
    teams: [
      { id: T_SPONSOR, brokerage_id: B_TEAM, team_lead_id: U_TL, deleted_at: null },
      { id: T_A, brokerage_id: B_ML, team_lead_id: U_LA, location_id: LOC1, deleted_at: null }, { id: T_B, brokerage_id: B_ML, team_lead_id: U_LB, location_id: LOC2, deleted_at: null },
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [],
    // staff memberships (organization_members, scope_kind tenant / location / team): the office-1 coordinator and the office-1
    // compliance officer are pinned to LOC1; U_TC_WIDE holds none; one revoked row is ignored. WAVE 159 RESUME (OC-5): a
    // coordinator's reach is its ASSIGNMENTS (contacts.tc_user_id below), never these memberships.
    organization_members: [
      { id: id("9", 1), brokerage_id: B_ML, user_id: U_TC1, scope_kind: "location", location_id: LOC1, team_id: null, access_level: "member", revoked_at: null },
      { id: id("9", 2), brokerage_id: B_ML, user_id: U_TC1, scope_kind: "tenant", location_id: null, team_id: null, access_level: "member", revoked_at: "2026-11-01T00:00:00Z" },
      { id: id("9", 3), brokerage_id: B_ML, user_id: U_CO_ML, scope_kind: "location", location_id: LOC1, team_id: null, access_level: "member", revoked_at: null },
    ],
    contacts: [
      { id: C_SOLO, brokerage_id: B_SOLO, agent_id: AG_SOLO, team_id: null, tc_user_id: U_ASSIST, email: null, mailing_address: null, mailing_city: null, mailing_state: null, mailing_zip: null },
      { id: C_TM, brokerage_id: B_TEAM, agent_id: AG_TM, team_id: T_SPONSOR, email: null, mailing_address: null, mailing_city: null, mailing_state: null, mailing_zip: null },
      { id: C_BRK, brokerage_id: B_BRK, agent_id: AG_BAGENT, team_id: null, email: null, mailing_address: null, mailing_city: null, mailing_state: null, mailing_zip: null },
      { id: C_A, brokerage_id: B_ML, agent_id: AG_A, team_id: T_A, location_id: LOC1, tc_user_id: U_TC1, email: null, mailing_address: null, mailing_city: null, mailing_state: null, mailing_zip: null },
      { id: C_B, brokerage_id: B_ML, agent_id: AG_B, team_id: T_B, location_id: LOC2, email: null, mailing_address: null, mailing_city: null, mailing_state: null, mailing_zip: null },
      { id: C_PORTAL, brokerage_id: B_ML, agent_id: AG_A, team_id: T_A, contact_user_id: U_PORTAL, email: null, mailing_address: null, mailing_city: null, mailing_state: null, mailing_zip: null },
    ],
    transactions: [
      { id: D_A, brokerage_id: B_ML, agent_id: AG_A, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status: "active", stage: "under_contract" },
      { id: D_B, brokerage_id: B_ML, agent_id: AG_B, buyer_agent_id: null, seller_agent_id: null, coordinator_id: null, status: "active", stage: "under_contract" },
    ],
  }, { refuse: opts.refuse })
}

async function sectionD() {
  section("§D W157-28 — role and tenant-shape access (SIMULATED: the real gates over an in-memory database)")
  const lv = await quiet(() => load("lib/auth/lead-visibility.ts"))
  const ca = await quiet(() => load("lib/auth/contact-access.ts"))
  const dw = await quiet(() => load("lib/auth/deal-work-ownership.ts"))
  const db = accessWorld()
  G.__L.mem = db
  const seatOf = (uid: string) => db.tables.users.find((r: Row) => r.id === uid)!
  const leads = (uid: string) => quiet(() => lv.resolveLeadVisibility(db, { userId: uid, userType: seatOf(uid).user_type, platformRole: null, brokerageId: seatOf(uid).brokerage_id }))
  const contact = async (uid: string | null, cid: string) => { G.__L.seat = uid; G.__L.mem = db; return quiet(() => ca.assertCanActOnContact(cid, { intent: "read" })) }

  // 1 · solo + assistant
  const solo = await leads(U_SOLO), assist = await leads(U_ASSIST)
  check("W157-28 SOLO + ASSISTANT — the solo principal holds the lead desk (brokerage scope); the assistant seat (tc) does not",
    solo.allowed === true && solo.scope.kind === "brokerage" && assist.allowed === false, { solo, assist })
  // WAVE 159 RESUME (159A3, OC-5): the assistant seat (tc) acts on the Contact ASSIGNED to it (C_SOLO.tc_user_id) — the assertion
  // REPLACES the tenant-wide admission it pinned (a coordinator is no longer admitted by seat alone).
  check("W157-28 SOLO + ASSISTANT — the principal acts on the solo tenant's Contact, and the assistant (tc) on the Contact assigned to it (positive)", (await contact(U_SOLO, C_SOLO)).ok === true && (await contact(U_ASSIST, C_SOLO)).ok === true)
  // 2 · team sponsor (team-tier tenant)
  const tl = await leads(U_TL), tm = await leads(U_TM)
  check("W157-28 TEAM SPONSOR — the team lead of the team-tier tenant sees the tenant's lead desk (sole-team collapse); the sponsored member agent sees NO Leads",
    tl.allowed === true && tl.scope.kind === "brokerage" && tl.soleTeamTenant === true && tm.allowed === false, { tl, tm })
  check("W157-28 TEAM SPONSOR — the team lead acts on a member's Contact (positive)", (await contact(U_TL, C_TM)).ok === true)
  // 3 · brokerage admin
  const ba = await leads(U_BA), co = await leads(U_CO), bag = await leads(U_BAGENT)
  check("W157-28 BROKERAGE ADMIN — broker_admin holds the brokerage-wide lead desk; the compliance officer and the agent do not",
    ba.allowed === true && ba.scope.kind === "brokerage" && co.allowed === false && bag.allowed === false, { ba, co, bag })
  // 4 · multi-location brokerage with offices and two teams
  const la = await leads(U_LA), aa = await leads(U_AA)
  check("W157-28 MULTI-LOCATION — team A's lead is TEAM-scoped (not the brokerage's desk): team A's worked lead is in scope, team B's and the unassigned pool are not",
    la.allowed === true && la.scope.kind === "team" && lv.leadRowInScope(la.scope, { brokerage_id: B_ML, agent_id: AG_A }) === true
    && lv.leadRowInScope(la.scope, { brokerage_id: B_ML, agent_id: AG_B }) === false && lv.leadRowInScope(la.scope, { brokerage_id: B_ML, agent_id: null }) === false, la)
  check("W157-28 NEGATIVE — an AGENT sees no Leads, in every shape (multi-location office agent, brokerage agent, sponsored member)",
    aa.allowed === false && bag.allowed === false && tm.allowed === false, { aa })
  const laOwn = await contact(U_LA, C_A), laOther = await contact(U_LA, C_B)
  check("W157-28 POSITIVE — team A's lead acts on a Contact worked by team A", laOwn.ok === true, laOwn)
  check("W157-28 NEGATIVE — team A's lead is REFUSED team B's Contact in the same brokerage (owner ruling L4)", laOther.ok === false, laOther)
  check("W157-28 the agent acts on their own Contact and is refused the other office's agent's Contact", (await contact(U_AA, C_A)).ok === true && (await contact(U_AA, C_B)).ok === false)
  // team lead on a member deal
  const deal = async (uid: string, tx: string) => { const r = await quiet(() => dw.loadDealWorkAccess(db, { userId: uid, brokerageId: seatOf(uid).brokerage_id, userType: seatOf(uid).user_type, transactionId: tx })); return r.ok ? r.access.capabilities.read === true : false }
  check("W157-28 TEAM LEAD ON A MEMBER DEAL — team A's lead reads the deal of a team-A agent; team B's lead does not; the deal's own agent does (control)",
    await deal(U_LA, D_A) === true && await deal(U_LB, D_A) === false && await deal(U_AA, D_A) === true)
  // off-platform vendor and portal Contact
  const noSeat = await contact(null, C_A)
  const noSeatLeads = await quiet(() => lv.resolveLeadVisibility(db, { userId: "", userType: "vendor", platformRole: null, brokerageId: null }))
  check("W157-28 OFF-PLATFORM VENDOR — with no session it acts on no Contact and reaches no lead desk", noSeat.ok === false && noSeatLeads.allowed === false, { noSeat, noSeatLeads })
  const portalLeads = await leads(U_PORTAL)
  check("W157-28 PORTAL CONTACT — a Contact seat reaches no lead desk and cannot work another Contact's record through the staff gate", portalLeads.allowed === false && (await contact(U_PORTAL, C_A)).ok === false)
  // cross-tenant and fail closed
  check("W157-28 NEGATIVE — another tenant's admin is refused this tenant's Contact", (await contact(U_BA, C_A)).ok === false && (await contact(U_SOLO, C_B)).ok === false)
  const held = memSupabase(accessWorld().tables, { refuse: { teams: "permission denied for table teams" } })
  G.__L.seat = U_LA; G.__L.mem = held
  const heldR = await quiet(() => ca.assertCanActOnContact(C_A, { intent: "read" }))
  check("W157-28 FAIL CLOSED — when the team roster cannot be read, the team lead is refused even their own team's Contact (positive twin above)", heldR.ok === false, heldR)
  G.__L.mem = db
  // DELEGATED OFFICES — WAVE 159 RESUME (lane 159A3, owner ruling OC-5, 2026-12-07): a coordinator acts ONLY on the Contacts
  // explicitly ASSIGNED to them (contacts.tc_user_id; lib/auth/agent-work-oversight.ts assertAssignedWork) — "no adjacent
  // team/office". This REPLACES (does not remove) the three W157-28 assertions that pinned the reversed default: the office-1
  // membership positive (now: the ASSIGNED Contact — C_A is assigned to U_TC1 in accessWorld), the "no membership stays
  // brokerage-wide" control (now: a coordinator with NO assignment is refused both offices' Contacts), and the membership
  // fail-closed case (now: the assignment read). The office-2 negative stands unchanged in substance.
  const tcOwn = await contact(U_TC1, C_A), tcOther = await contact(U_TC1, C_B)
  check("W157-28 DELEGATED OFFICE POSITIVE (OC-5) — a coordinator acts on the Contact ASSIGNED to them (contacts.tc_user_id)", tcOwn.ok === true, tcOwn)
  check("W157-28 DELEGATED OFFICE NEGATIVE — the same coordinator is REFUSED office 2's unassigned Contact (a revoked tenant-wide membership does not widen it)", tcOther.ok === false, tcOther)
  const wideA = await contact(U_TC_WIDE, C_A), wideB = await contact(U_TC_WIDE, C_B)
  check("W157-28 DELEGATED OFFICE CONTROL (OC-5 REVERSES 'brokerage-wide') — a coordinator with NO assignment is refused every Contact, in words naming the assignment",
    wideA.ok === false && wideB.ok === false && /not assigned to you/.test(wideA.error ?? ""), { wideA, wideB })
  check("W157-28 DOCUMENTED EXCEPTION — a compliance officer placed in office 1 still reviews office 2's Contact (deal-work-ownership adds compliance_reviewer tenant-wide)",
    (await contact(U_CO_ML, C_A)).ok === true && (await contact(U_CO_ML, C_B)).ok === true)
  const heldM = memSupabase(accessWorld().tables, { refuse: { transaction_coordinators: "permission denied for table transaction_coordinators" } })
  G.__L.seat = U_TC1; G.__L.mem = heldM
  const heldMR = await quiet(() => ca.assertCanActOnContact(C_A, { intent: "read" }))
  check("W157-28 FAIL CLOSED — when the coordinator's assignments cannot be read, even their assigned Contact is held", heldMR.ok === false && /could not be read/.test(heldMR.error ?? ""), heldMR)
  G.__L.mem = db
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionE() {
  section("§E Provider truth — a configured string is never 'connected'; provider errors and secrets never reach the row (SIMULATED)")
  const pp = await quiet(() => load("lib/platform/provider-posture.ts"))
  const BID = id("b", 9)
  const svc = (seed: Record<string, Row[]>) => memSupabase({ integration_credentials: [], agent_api_credentials: [], platform_credentials: [], brokerage_integrations: [], ...seed })
  const base = await quiet(() => pp.getBrokerageProviderReadiness(svc({}), BID))
  const target = base.rows.find((r: any) => r.state === "needs_connection")
  check("§E a tenant-connectable provider exists in the registry to test with", !!target, base.rows.slice(0, 3))
  if (!target) return
  const p = target.provider
  const stateOf = async (seed: Record<string, Row[]>) => (await quiet(() => pp.getBrokerageProviderReadiness(svc(seed), BID))).rows.find((r: any) => r.provider === p)
  const saved = await stateOf({ integration_credentials: [{ provider_name: p, is_active: true, brokerage_id: BID }] })
  check(`PROVIDER TRUTH NEGATIVE — a key string SAVED for ${p} (integration_credentials, no verification) is NOT 'connected' and not ready: ${saved?.state}`, saved?.state !== "live_connected" && saved?.ready === false, saved)
  const untested = await stateOf({ platform_credentials: [{ platform: p, test_status: "pending", is_active: true, brokerage_id: BID }] })
  const unverified = await stateOf({ agent_api_credentials: [{ service_name: p, is_verified: false, is_active: true, brokerage_id: BID }] })
  check("PROVIDER TRUTH NEGATIVE — a platform_credentials row whose check is pending, and an agent credential not verified, are not 'connected' either",
    untested?.state !== "live_connected" && unverified?.state !== "live_connected", { untested: untested?.state, unverified: unverified?.state })
  const passedRow = await stateOf({ platform_credentials: [{ platform: p, test_status: "pass", is_active: true, brokerage_id: BID }] })
  const verified = await stateOf({ agent_api_credentials: [{ service_name: p, is_verified: true, is_active: true, brokerage_id: BID }] })
  check("PROVIDER TRUTH POSITIVE CONTROL — a check that PASSED, or a verified agent credential, reads live_connected and ready", passedRow?.state === "live_connected" && passedRow?.ready === true && verified?.state === "live_connected", { passedRow: passedRow?.state, verified: verified?.state })
  check("PROVIDER TRUTH — the saved-but-unconfirmed row says it is waiting for confirmation, not connected", /hasn't been confirmed|confirmed/i.test(saved?.note ?? "") && !/^Connected/.test(saved?.note ?? ""), saved?.note)

  // The go-live board: a present AI-gateway key is checked live (counted), and a refusal never leaks the key or the body.
  const SECRET = "sk-w157l-test-key-never-printed"
  for (const k of Object.keys(process.env)) if (/^(NEXT_PUBLIC_APP_URL|CRON_SECRET|TWILIO_|SENDGRID_|ELEVENLABS_|DID_|BATCHDATA_|CONVERSATION_RELAY|RELAY_SHARED|STRIPE_)/.test(k)) delete process.env[k]
  process.env.AI_GATEWAY_API_KEY = SECRET
  const gl = await quiet(() => load("lib/platform/go-live-readiness.ts"))
  const board = async (ok: boolean) => { G.__L.connectorCalls = []; G.__L.connectorOk = ok; const r = await quiet(() => gl.runGoLiveReadiness(memSupabase({ brokerages: [], platform_credentials: [], subscriber_service_areas: [] }))); return { r, calls: [...G.__L.connectorCalls] } }
  const refused = await board(false)
  const gw = refused.r.domains.find((x: any) => x.key === "ai_gateway")
  const gwCalls = refused.calls.filter((c: any) => /ai-gateway/.test(c.connector))
  check(`PROVIDER TRUTH NEGATIVE — a PRESENT gateway key the gateway refuses reads 'broken', not 'ready' (${gwCalls.length} live check counted)`, gw?.status === "broken" && gwCalls.length === 1, { gw, calls: refused.calls })
  const accepted = await board(true)
  const gw2 = accepted.r.domains.find((x: any) => x.key === "ai_gateway")
  check("PROVIDER TRUTH POSITIVE CONTROL — the same key accepted by the live check reads 'ready'", gw2?.status === "ready", gw2)
  const leak = [...refused.r.domains, ...accepted.r.domains].filter((x: any) => x.detail.includes(SECRET) || /sk-provider-body-detail/.test(x.detail))
  check("PROVIDER TRUTH — no board row prints the key or the provider's response body", leak.length === 0, leak)
  check("PROVIDER TRUTH — the key-leak finder sees a planted key (positive control)", [{ detail: `x ${SECRET}` }].filter((x) => x.detail.includes(SECRET)).length === 1)
  delete process.env.AI_GATEWAY_API_KEY
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
/** The seven credential resolvers (+ the external-activity mirror) whose positive answer is "a credential exists". */
const RESOLVER_FILES = ["lib/integrations/connection-manager.ts", "lib/connections/resolve-scoped.ts", "lib/property/rentcast-eligibility.ts",
  "lib/providers/groundtruth-ads.ts", "lib/providers/stackadapt-ads.ts", "lib/providers/openai-ads.ts", "lib/providers/vibe.ts", "lib/intent/external-activity.ts"]
/** FINDER — a resolver result type or value that spells its positive answer "connected" (stripped source). */
const connectedSpellings = (src: string): string[] => [...src.matchAll(/\{\s*status:\s*"connected"\s*[;,]|status\s*[!=]==\s*"connected"/g)].map((m) => m[0])

async function sectionE2() {
  section("§E2 Provider truth, closed — one vocabulary, three-way truth on the tenant surface, entitlement apart from health (SIMULATED)")
  const strip = (await import(pathToFileURL(join(process.cwd(), "scripts/strip-comments.ts")).href)).stripComments as (s: string) => string
  const spelled = RESOLVER_FILES.flatMap((f) => connectedSpellings(strip(raw(f))).map((s) => `${f}: ${s}`))
  const shared = RESOLVER_FILES.filter((f) => /import\s*\{[^}]*\bCREDENTIAL_FOUND\b[^}]*\}\s*from\s*"@\/lib\/connections\/connection-truth"/.test(strip(raw(f))))
  check(`PROVIDER TRUTH — the ${RESOLVER_FILES.length} credential resolvers answer CREDENTIAL_FOUND from ONE shared type (lib/connections/connection-truth.ts), never "connected" (${spelled.length} spellings; ${shared.length}/${RESOLVER_FILES.length} import the shared type)`, spelled.length === 0 && shared.length === RESOLVER_FILES.length, spelled.slice(0, 6))
  check("PROVIDER TRUTH POSITIVE CONTROL — the spelling finder sees a planted `{ status: \"connected\"; conn }` and a `status === \"connected\"`", connectedSpellings('type X = { status: "connected"; conn: C } | Y; if (r.status === "connected") go()').length === 2)

  const truthMod = await quiet(() => load("lib/connections/connection-truth.ts")).catch(() => ({} as any))
  if (typeof truthMod.connectionTruthOfCredential !== "function") { check("PROVIDER TRUTH — the one three-way rule exists (lib/connections/connection-truth.ts)", false, "absent"); return }
  const T = truthMod.connectionTruthOfCredential
  check("PROVIDER TRUTH — the ONE rule: pass / verified / OAuth-connected = confirmed; saved or pending = saved_unconfirmed; none, inactive or refused = not_configured",
    T({ is_active: true, test_status: "pass" }) === "confirmed" && T({ is_active: true, is_verified: true }) === "confirmed" && T({ is_active: true, status: "connected" }) === "confirmed"
    && T({ is_active: true }) === "saved_unconfirmed" && T({ is_active: true, test_status: "pending" }) === "saved_unconfirmed"
    && T(null) === "not_configured" && T({ is_active: false, test_status: "pass" }) === "not_configured" && T({ is_active: true, test_status: "fail" }) === "not_configured" && T({ is_active: true, status: "error" }) === "not_configured")
  check("PROVIDER TRUTH — only a confirmed connection is labelled \"Connected\"", truthMod.CONNECTION_TRUTH_LABEL?.confirmed === "Connected" && truthMod.CONNECTION_TRUTH_LABEL?.saved_unconfirmed !== "Connected" && truthMod.CONNECTION_TRUTH_LABEL?.not_configured !== "Connected")

  // The tenant ads page's Ad Accounts card + the launch gate (lib/ads/connection-status.ts), DRIVEN.
  const cs = await quiet(() => load("lib/ads/connection-status.ts"))
  const BID = id("b", 8)
  const adDb = (rows: Row[]) => memSupabase({ platform_credentials: rows.map((r) => ({ brokerage_id: BID, account_id: "act_1", is_active: true, ...r })) })
  const pending = await quiet(() => cs.getAdConnections(BID, adDb([{ platform: "facebook", test_status: "pending" }, { platform: "google_ads", test_status: null }])))
  check("TENANT ADS CARD NEGATIVE — a Meta / Google ad account SAVED but not confirmed reads 'saved_unconfirmed', never connected", pending.every((c: any) => c.connected === false && c.truth === "saved_unconfirmed"), pending)
  const gate = await quiet(() => cs.isAdPlatformConnected(BID, "facebook", adDb([{ platform: "facebook", test_status: "pending" }])))
  check("TENANT ADS LAUNCH GATE NEGATIVE — a campaign does not launch on an unconfirmed account; the refusal says it is waiting for confirmation", gate.connected === false && /not yet confirmed/.test(gate.reason ?? ""), gate)
  const ok = await quiet(() => cs.getAdConnections(BID, adDb([{ platform: "facebook", test_status: "pass" }])))
  check("TENANT ADS CARD POSITIVE CONTROL — the OAuth-confirmed account (test_status 'pass') reads connected / confirmed; an absent one reads not_configured",
    ok.find((c: any) => c.platform === "facebook")?.truth === "confirmed" && ok.find((c: any) => c.platform === "facebook")?.connected === true && ok.find((c: any) => c.platform === "google")?.truth === "not_configured", ok)
  const card = strip(raw("app/dashboard/campaigns/ads/ads-dashboard-client.tsx"))
  check("TENANT ADS CARD — the badge text is the shared label (CONNECTION_TRUTH_LABEL), not a hand-written Connected", /CONNECTION_TRUTH_LABEL\[c\.truth\]/.test(card) && !/\?\s*"Connected"\s*:\s*"Not connected"/.test(card))

  // Included (an entitlement) is not healthy (a health fact).
  const pp = await quiet(() => load("lib/platform/provider-posture.ts"))
  const probe = await quiet(() => pp.getBrokerageProviderReadiness(memSupabase({}), BID))
  const included = probe.rows.find((r: any) => r.state === "live_platform")
  if (!included) { console.log("  · §E2 no platform key is set in this environment, so no 'Included' row to judge — the health split is exercised with a planted key below") }
  const envKey = (await quiet(() => load("lib/agentic-os/connector-probe.ts"))).PLATFORM_PROVIDER_KEYS as Record<string, string>
  const planted = Object.entries(envKey).find(([p]) => probe.rows.some((r: any) => r.provider === p && (r.scope === "platform" || r.scope === "both")))
  if (!planted) { check("§E2 a platform-provided provider with an env home exists to judge", false); return }
  const [prov, envVar] = planted
  const prior = process.env[envVar]; process.env[envVar] = "w157l-planted-platform-key"
  try {
    const healthy = (await quiet(() => pp.getBrokerageProviderReadiness(memSupabase({ self_heal_events: [] }), BID))).rows.find((r: any) => r.provider === prov)
    const failing = (await quiet(() => pp.getBrokerageProviderReadiness(memSupabase({ self_heal_events: [{ id: "she-1", action: "provider_probe", subject: `platform_provider:${prov}`, brokerage_id: null, created_at: new Date().toISOString() }] }), BID))).rows.find((r: any) => r.provider === prov)
    const unknown = (await quiet(() => pp.getBrokerageProviderReadiness(memSupabase({}, { refuse: { self_heal_events: "permission denied" } }), BID))).rows.find((r: any) => r.provider === prov)
    check(`INCLUDED ≠ HEALTHY POSITIVE CONTROL — ${prov} with the platform key and no failed check reads Included, ready, 'no_failure_reported' (never 'working')`, healthy?.state === "live_platform" && healthy?.ready === true && healthy?.platformHealth === "no_failure_reported", healthy)
    check(`INCLUDED ≠ HEALTHY NEGATIVE — the same lane after the platform's live probe FAILED stays Included (the entitlement) but is NOT ready and says it isn't working`, failing?.state === "live_platform" && failing?.ready === false && failing?.platformHealth === "failing" && /isn't working right now/.test(failing?.note ?? ""), failing)
    check("INCLUDED ≠ HEALTHY — an unreadable health ledger reads 'unknown', never 'no failure reported'", unknown?.platformHealth === "unknown" && /couldn't be checked/.test(unknown?.note ?? ""), unknown)
    const failingOther = (await quiet(() => pp.getBrokerageProviderReadiness(memSupabase({ self_heal_events: [{ id: "she-2", action: "provider_probe", subject: `platform_provider:${prov}`, brokerage_id: BID, created_at: new Date().toISOString() }] }), BID))).rows.find((r: any) => r.provider === prov)
    check("INCLUDED ≠ HEALTHY — a TENANT-scoped probe row is not the platform's key failing (only brokerage_id null rows count)", failingOther?.platformHealth === "no_failure_reported", failingOther)
  } finally { if (prior === undefined) delete process.env[envVar]; else process.env[envVar] = prior }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
/**
 * THE PROVIDER-ERROR LEAK FINDER (published). Denominator: every tenant route and server action — `app/actions/**` and
 * `app/api/**\/route.ts`, minus paths under superadmin / platform / cron / webhooks / internal and minus files gated by
 * requireSuperadminAuth / requirePlatformStaff (platform staff may read provider detail). In each file that calls a provider
 * (callConnector, callBatchDataMcp, fetch to an https host, or a function imported from @/lib/providers/* or
 * @/lib/external/*), it tracks the identifiers bound to `await <provider fn>(…)` and flags a returned
 * `error | message | detail | reason | description` property that relays `<id>.error | .message | .body | .data |
 * .statusText | .detail | .raw` — directly or inside a template — unless it passes through the existing tenant presenter
 * (handleError / presentTenantError / tenantCopyVerdict) or a provider-failure classifier (classifyTenantProviderFailure,
 * redact*). BLIND SPOTS: an error relayed through a helper's return value, a catch block's `e.message`, a page that renders
 * a provider object, and a provider call reached through a non-provider module are not seen.
 */
function providerErrorRelays(files: Array<{ path: string; src: string }>): { scanned: number; providerFiles: number; hits: string[] } {
  const PROVIDER = /\b(callConnector|callBatchDataMcp|runPaidEgress)\s*\(|from\s+"@\/lib\/(providers|external)\/|fetch\(\s*[`"']https:\/\//
  const SANITIZED = /\b(handleError|presentTenantError|tenantCopyVerdict|classifyTenantProviderFailure|redact\w*)\s*\(/
  let providerFiles = 0
  const hits: string[] = []
  for (const { path, src: s } of files) {
    if (/requireSuperadminAuth|requirePlatformStaff/.test(s) || !PROVIDER.test(s)) continue
    providerFiles++
    const fns = new Set(["callConnector", "callBatchDataMcp", "fetch"])
    for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*"@\/lib\/(?:providers|external)\/[^"]+"/g)) for (const n of m[1].split(",")) { const nm = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop(); if (nm) fns.add(nm) }
    for (const m of s.matchAll(/const\s*\{([^}]*)\}\s*=\s*await\s+import\(\s*"@\/lib\/(?:providers|external)\/[^"]+"\s*\)/g)) for (const n of m[1].split(",")) { const nm = n.trim().split(/\s*:\s*/).pop(); if (nm) fns.add(nm) }
    const ids = new Set<string>()
    for (const m of s.matchAll(/(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*await\s+(\w+)\s*(?:<[^>]*>)?\(/g)) if (fns.has(m[2])) ids.add(m[1])
    if (!ids.size) continue
    const alt = [...ids].join("|"), member = "(?:error|message|body|data|statusText|detail|raw)"
    const RELAY = new RegExp(`\\b(?:error|message|detail|reason|description)\\s*:\\s*(?:\`[^\`]*\\$\\{[^}]*\\b(?:${alt})\\??\\.${member}\\b[^}]*\\}[^\`]*\`|(?:${alt})\\??\\.${member}\\b(?![\\w(]))`, "g")
    for (const m of s.matchAll(RELAY)) {
      const before = s.slice(Math.max(0, m.index! - 200), m.index!)
      const lineStart = s.lastIndexOf("\n", m.index!) + 1
      if (SANITIZED.test(s.slice(lineStart, m.index! + m[0].length + 40)) || /classifyTenantProviderFailure\(\s*\{[^}]*$/.test(before)) continue
      hits.push(`${path}:${s.slice(0, m.index).split("\n").length}: ${m[0].slice(0, 80)}`)
    }
  }
  return { scanned: files.length, providerFiles, hits }
}

async function sectionG() {
  section("§G Provider errors and secret details never reach a tenant — the leak finder, its denominator, its control")
  const { stripComments } = await import(pathToFileURL(join(process.cwd(), "scripts/strip-comments.ts")).href)
  const { walkTs } = await import(pathToFileURL(join(process.cwd(), "scripts/runtime-roots.ts")).href)
  const files = (walkTs(join(ROOT, "app")) as string[])
    .map((f) => f.slice(ROOT.length + 1))
    .filter((r) => (r.startsWith("app/actions/") || /^app\/api\/.*route\.ts$/.test(r)) && !/\/(superadmin|platform|cron|webhooks|internal)\//.test(r))
    .map((r) => ({ path: r, src: stripComments(readFileSync(join(ROOT, r), "utf8")) as string }))
  const res = providerErrorRelays(files)
  check(`PROVIDER ERRORS — no tenant route / server action relays a provider's raw error (${res.scanned} tenant files scanned, ${res.providerFiles} call a provider; ${res.hits.length} raw relays)`, res.scanned > 300 && res.providerFiles > 10 && res.hits.length === 0, res.hits)
  const planted = providerErrorRelays([{ path: "planted.ts", src: 'import { createCheckoutSession } from "@/lib/providers/payment"\nexport async function a() {\n  const checkout = await createCheckoutSession({})\n  return { success: false, error: checkout.error ?? "x" }\n}\nexport async function b() {\n  const checkout = await createCheckoutSession({})\n  return { success: false, error: handleError(checkout.error ?? "x", "c").error }\n}' }])
  check("PROVIDER ERRORS POSITIVE CONTROL — the finder flags a planted raw `checkout.error` relay and passes the same relay through handleError", planted.hits.length === 1 && /planted\.ts:4/.test(planted.hits[0]), planted)
  const errs = await quiet(() => load("lib/errors/index.ts"))
  const stripeRaw = "Invalid API Key provided: sk_live_****************abcd"
  const relayed = await quiet(async () => errs.handleError(stripeRaw, "w157l").error as string)
  check("PROVIDER ERRORS DRIVEN — the presenter the fixed sites now use turns Stripe's key-bearing refusal into a plain sentence with a reference (no key fragment), and passes a plain refusal unchanged",
    !/sk_live|\*\*\*\*/.test(relayed) && /reference|Ref/i.test(relayed) && (await quiet(async () => errs.handleError("Address is required", "w157l").error)) === "Address is required", relayed)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionF() {
  section("§F the owner sheet — one dated list in release-critical order, owner SQL cited not pasted")
  const sheet = raw("docs/operations/WAVE157-OWNER-ACTION-SHEET.md")
  // F1 was pinned to a WAYPOINT (wave 158, lane 158N): "the Wave 157 sheet IS the current sheet" could pass only until the next
  // wave's sheet took over — and the rule it meant was that the release rules read a sheet that exists and that this one is
  // either that sheet or an honestly superseded record (its CODE GREEN row not MET, still exempt from CODE GREEN freshness).
  const W157 = "docs/operations/WAVE157-OWNER-ACTION-SHEET.md"
  const isCurrent = rules.OWNER_ACTION_SHEET === W157
  const superseded = Array.isArray(rules.SUPERSEDED_OWNER_SHEETS) && rules.SUPERSEDED_OWNER_SHEETS.includes(W157) && Array.isArray(rules.CODE_GREEN_EXEMPT)
    && rules.CODE_GREEN_EXEMPT.includes(W157) && rules.CODE_GREEN_EXEMPT.includes(rules.OWNER_ACTION_SHEET) && raw(rules.OWNER_ACTION_SHEET).length > 0
    && typeof rules.supersededRowHonest === "function" && rules.supersededRowHonest(lib.parseReleaseStateTable(sheet).get("CODE GREEN"))
  check(`F1 the Wave 157 owner sheet exists and is the release rules' current sheet, or a superseded record whose CODE GREEN row no longer counts (now: ${isCurrent ? "current" : superseded ? `superseded by ${rules.OWNER_ACTION_SHEET}` : "neither"})`, sheet.length > 0 && (isCurrent || superseded))
  const quote = /^Required order[^"]*"([^"]+)"/m.exec(sheet)?.[1] ?? ""
  const phrases = quote.replace(/\.$/, "").split(";").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)
  const steps = (doc: string) => doc.split(/^## /m).filter((s) => /^Step \d+ /.test(s))
  const FIELDS = ["Category", "Live today[^*]*", "Who", "Before", "Do", "After", "Rollback", "Unblocks"]
  const thin = (doc: string) => steps(doc).flatMap((s) => FIELDS.filter((f) => !new RegExp(`^- \\*\\*${f}:\\*\\*`, "m").test(s)).map((f) => `${s.slice(0, 8).trim()} lacks ${f}`))
  check(`F2 every step (${steps(sheet).length}) names category, live today, who, before, do, after, rollback and what it unblocks`, steps(sheet).length >= 11 && thin(sheet).length === 0, thin(sheet))
  const orderOf = (doc: string) => steps(doc).map((s) => phrases.indexOf((/^- \*\*Category:\*\*\s*(.+)$/m.exec(s)?.[1] ?? "").trim()))
  const inOrder = (idx: number[]) => idx.every((n, i) => n >= 0 && (i === 0 || n >= idx[i - 1])) && phrases.every((_, p) => idx.includes(p))
  check(`F3 the steps follow the required order and cover every phrase (${phrases.length} phrases; indices ${orderOf(sheet).join(",")})`, phrases.length >= 10 && inOrder(orderOf(sheet)))
  const parts = sheet.split(/^(?=## Step )/m)
  check("F3 POSITIVE CONTROL — swapping step 1 and step 3 breaks the order; deleting a step's Rollback is caught", !inOrder(orderOf([parts[0], parts[3], parts[2], parts[1], ...parts.slice(4)].join(""))) && thin(sheet.replace(/^- \*\*Rollback:\*\*/m, "- Rollback:")).length > 0)
  const PASTED = /\b(ALTER POLICY|CREATE POLICY|DROP POLICY|CREATE OR REPLACE FUNCTION|DROP INDEX|INSERT INTO|UPDATE public\.|DELETE FROM)\b/
  check("F4 no owner SQL is re-pasted — every statement is cited by OWNER-SQL / packet section", !PASTED.test(sheet) && /OWNER-SQL §F/.test(sheet) && /§R\.6/.test(sheet) && /§M\.1/.test(sheet) && /§I/.test(sheet))
  check("F4 POSITIVE CONTROL — the paste finder sees a pasted ALTER POLICY", PASTED.test("ALTER POLICY trx_agent_insert ON public.transaction_participants"))
  const open = ["O1", "O1-LM", "O2", ...(rules.r6AppliedLive?.(sheet) ? [] : ["R6"]), ...(rules.manualE2ERecorded?.(sheet) ? [] : ["MANUAL-E2E"]), "O3", "O4", "SEK", "LEGAL", "LICENSES", "LIVE-PROBES"]
  const t = lib.parseReleaseStateTable(sheet)
  const vs = lib.releaseStateVerdicts(t, open, typeof rules.codeShaFreshness === "function" ? rules.codeShaFreshness(ROOT) : undefined)
  const refused = vs.filter((v: any) => !v.met && t.get(v.key)?.status === "MET").map((v: any) => `${v.key}: ${v.why}`)
  check(`F5 the release-state table names the five states and says MET only where the rule accepts the row (${vs.filter((v: any) => v.met).length} of 5 met: ${vs.map((v: any) => `${v.key} ${v.met ? "MET" : "NOT MET"}`).join(" · ")})`, FIVE.every((k) => t.has(k)) && refused.length === 0, refused)
  const forged = sheet.replace(/^\| SECURITY READBACK GREEN \|[^\n]*$/m, "| SECURITY READBACK GREEN | MET | 2026-11-30 | live_read | Wave 157 integrator | hrvaqgvukzxfskkcrwbt pg_policies storage_bucket_policy_readiness() per supabase/migrations m855.sql |")
  const fv = lib.releaseStateVerdicts(lib.parseReleaseStateTable(forged), []).find((v: any) => v.key === "SECURITY READBACK GREEN")
  check("F5 NEGATIVE — the sheet's SECURITY READBACK GREEN rewritten MET from a migration file reads NOT MET even with no blocker open", fv && fv.met === false, fv)
  check("F6 the sheet carries the R6 status line and it does not read APPLIED LIVE unless the rule accepts it", /^- R6 status:/m.test(sheet) && (rules.r6AppliedLive?.(sheet) === true || !/^- R6 status:\s*APPLIED LIVE/m.test(sheet)))
  check("F6 the sheet makes no release claim (one rule: releaseClaimAllowed)", lib.releaseClaimAllowed(sheet, false))
  const migs = ["m1115", "m1120", "m1125", "m1185"]
  const step5 = steps(sheet).find((s) => /^Step 5 /.test(s)) ?? ""
  check(`F8 this wave's migrations are named in step 5 with their tables, and each is a file that exists (${migs.join(", ")})`,
    migs.every((m) => step5.includes(m)) && ["sponsor_conversion_offers", "commission_settlement_payments", "agent_voice_consents", "privacy_acceptances", "privacy_notice"].every((t) => step5.includes(t))
    && migs.every((m) => { try { return (readdirSync(join(ROOT, "supabase/migrations")) as string[]).some((f) => f.startsWith(`${m}-`)) } catch { return false } }))
  const OWNER_ITEMS = ["D-ID", "ElevenLabs", "voice-consent-2026-11-30.pending", "gift provider contract", "plan-tier vendor ceiling", "PROVIDER_ACTIVATION", "survivorDoors", "RentCast", "Datafiniti", "Versium", "privacy notice text", "privacy_acceptances", "conversion consent wording and tier prices", "who pays commissions", "1099", "Global Privacy Control", "visitor-identification supplier", "font", "seven full days", "RESPA"]
  const missingItems = OWNER_ITEMS.filter((w) => !sheet.includes(w))
  check(`F9 every owner / counsel / commercial item the lanes named is on the sheet (${OWNER_ITEMS.length} items)`, missingItems.length === 0, missingItems)
  const leadLines = sheet.split("\n").filter((l) => /Leadpipe/i.test(l))
  check(`F10 Leadpipe appears only as REFERENCE ONLY — NEVER INTEGRATED, and never beside a claim of connection (${leadLines.length} lines)`,
    leadLines.length >= 1 && leadLines.every((l) => /REFERENCE ONLY — NEVER INTEGRATED/.test(l) && !/\b(connected|integrated with|licensed|activated|enabled)\b/i.test(l.replace(/NEVER INTEGRATED/g, ""))), leadLines)
  check("F10 POSITIVE CONTROL — a line that names Leadpipe as a connected supplier is caught", !["| Leadpipe | connected visitor feed |"].every((l) => /REFERENCE ONLY — NEVER INTEGRATED/.test(l)))
  check("F7 the live-today facts are dated from the 2026-11-30 read-back (five open buckets, listing-media 0 RESTRICTIVE, §R.6 not applied, 4 seed seats)",
    /2026-11-30 22:00:17 UTC/.test(sheet) && /agent-documents `open`/.test(sheet) && /0 RESTRICTIVE/.test(sheet) && /4 `users` typed `contact`/.test(sheet))
}

async function main() {
  console.log(`wave157-l-guard — ROOT=${ROOT}`)
  lib = await quiet(() => load("lib/platform/go-live-readiness.ts")).catch(() => ({}))
  rules = await quiet(() => load("scripts/release-rules.ts")).catch(() => ({}))
  if (typeof lib.releaseStateVerdict !== "function") { check("the release-state rule loads", false); }
  else for (const [name, fn] of [["§A", sectionA], ["§B", sectionB], ["§C", sectionC], ["§D", sectionD], ["§E", sectionE], ["§E2", sectionE2], ["§G", sectionG], ["§F", sectionF]] as Array<[string, () => Promise<void>]>) {
    try { await fn() } catch (e) { check(`${name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, 4).join(" | ")) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE157_L_FAIL" : "WAVE157_L_PASS")
  console.log("BLIND SPOTS:")
  console.log("  · §B/§C drive the rules over GitHub's REST shape with facts read once on 2026-11-30; nothing here calls GitHub. The integrator re-reads the runs for the pushed head (read-only GETs) before writing CODE GREEN or the MANUAL-E2E line.")
  console.log("  · §B's freshness reader is real git on a throwaway repository; in a SHALLOW clone that does not hold the evidence commit it reads 'unknown' and CODE GREEN refuses (fail closed) — W157-30 is then red on a row that says MET. The jobs that run the chain therefore check out full history (fetch-depth: 0; test:guard-chain-shards holds that). A shallow clone made by hand shows the same red.")
  console.log("  · §D is SIMULATED: in-memory rows, the real gates. Row security on the live tables (OWNER-SQL §L4 for team-lead Contacts) is the database's, not proved here; the document door's tenant shapes are test:wave155-access-canaries'.")
  console.log("  · §E is SIMULATED: a counted connector stub; the real gateway endpoint (/v1/credits, read-only) is the owner's first live board run to confirm.")
  console.log("  · A row's evidence text is judged by shape and words; the rule cannot prove the owner really ran the read it describes — the named reader and the dated ids are what make it re-checkable.")
  if (failed) { console.log(`FAILED:\n  - ${fails.join("\n  - ")}`); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
