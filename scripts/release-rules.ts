/**
 * scripts/release-rules.ts — THE ONE DERIVATION of the deployment owner obligations O3 and O4 (wave 149, lane 149I2;
 * the rules are lane 149K's, moved here VERBATIM from scripts/release-blockers-guard.ts §E so that guard and block O of
 * scripts/production-readiness-guard.ts read the SAME rule over the SAME facts — one canonical path, never a copy).
 *
 *   O3 the Vercel deployment build — vercel.json's single pass must run with MORE heap than the CI compile cap the
 *      build bracket recorded aborting (at or below it the deploy is OPEN).
 *   O4 CI ≠ Vercel, the install — Vercel must install the SAME package manager CI certifies, frozen, from a lockfile
 *      that covers every package.json dependency at the same specifier (PRODUCTION-ARCHITECTURE §15.3 F-1).
 *
 * Pure rules + one reader of repository facts (no network, no env). Both are derived every run, never pinned.
 * Blind spot (carried from 149K): root-importer SPECIFIERS only — a transitive npm-vs-pnpm resolution difference under one
 * specifier is not measured; the Vercel project's own settings (machine, Node major) are not repository facts.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { parse as parseYaml } from "yaml"

export type Deps = Record<string, string>
export interface InstallShape { pm: "npm" | "pnpm" | "yarn" | "unknown"; frozen: boolean }
export interface LockDrift { absent: string[]; drifted: string[] }

/** PURE — the O3 rule: Vercel's single pass must run with at least the compile heap CI's full pass needs; the CI default
 *  (the cap the bracket recorded aborting at the ~90% give-up line) is the floor, so at or below it the deploy is OPEN. */
export const deployBuildOpen = (vh: number, cap: number): boolean => !(vh > cap)

/** PURE — which package manager an install command runs, and whether it is frozen. */
export function installOf(cmd: string): InstallShape {
  const pm = /\bpnpm\s+(i|install)\b/.test(cmd) ? "pnpm" : /\bnpm\s+ci\b/.test(cmd) ? "npm" : /\byarn\b/.test(cmd) ? "yarn" : /\bnpm\s+(i|install)\b/.test(cmd) ? "npm" : "unknown"
  const frozen = pm === "npm" ? /\bnpm\s+ci\b/.test(cmd) : pm === "pnpm" ? /--frozen-lockfile\b/.test(cmd) && !/--no-frozen-lockfile/.test(cmd) : /--frozen-lockfile|--immutable/.test(cmd)
  return { pm, frozen }
}

/** PURE — the package.json dependencies a lockfile's root importer does not lock at the same specifier. */
export function lockDrift(pkgDeps: Deps, locked: Deps): LockDrift {
  const absent = Object.keys(pkgDeps).filter((k) => !(k in locked))
  const drifted = Object.keys(pkgDeps).filter((k) => k in locked && locked[k] !== pkgDeps[k])
  return { absent, drifted }
}

/** PURE — the O4 install-parity rule. */
export const installParityOpen = (ci: { pm: string; frozen: boolean }, v: { pm: string; frozen: boolean }, drift: LockDrift): boolean =>
  !(ci.pm === v.pm && v.frozen && drift.absent.length === 0 && drift.drifted.length === 0)

export interface DeploymentFacts {
  vercelHeap: number
  ciCap: number
  singlePass: boolean
  pkgDeps: Deps
  engineNode: string | null
  ciInstall: InstallShape
  vInstall: InstallShape
  vDrift: LockDrift
  ciDrift: LockDrift
  o3Open: boolean
  o4Open: boolean
  /** the Node major every CI workflow runs (.github/actions/node-deps input default) */
  ciNodeMajor: number
  /** package.json engines.node does not pin ciNodeMajor (Vercel deploys the engines major, else the project setting) */
  nodeParityOpen: boolean
}

/** The repository facts O3/O4 are derived from (vercel.json, the build bracket, package.json, both lockfiles, the CI
 *  install action's run: blocks — YAML comments mention other commands in prose, so only run: is read). */
export function readDeploymentFacts(root: string): DeploymentFacts {
  const read = (p: string) => readFileSync(join(root, p), "utf8")
  const vercel = JSON.parse(read("vercel.json")) as { buildCommand?: string; installCommand?: string }
  const vercelHeap = Number((vercel.buildCommand ?? "").match(/max-old-space-size=(\d+)/)?.[1] ?? 0)
  const ciCap = Number(read(".github/workflows/build.yml").match(/BUILD_HEAP_MB \|\| '(\d+)'/)?.[1] ?? 0)
  const singlePass = /next build --webpack/.test(vercel.buildCommand ?? "") && !/experimental-build-mode/.test(vercel.buildCommand ?? "")
  const pkgAll = JSON.parse(read("package.json")) as { dependencies?: Deps; devDependencies?: Deps; engines?: { node?: string } }
  const pkgDeps: Deps = { ...(pkgAll.dependencies ?? {}), ...(pkgAll.devDependencies ?? {}) }
  const lock = JSON.parse(read("package-lock.json")) as { packages?: Record<string, { dependencies?: Deps; devDependencies?: Deps }> }
  const npmRoot = lock.packages?.[""]
  const npmLocked: Deps = { ...(npmRoot?.dependencies ?? {}), ...(npmRoot?.devDependencies ?? {}) }
  const pnpmLocked: Deps = (() => {
    if (!existsSync(join(root, "pnpm-lock.yaml"))) return {}
    const imp = (parseYaml(read("pnpm-lock.yaml")) as { importers?: Record<string, { dependencies?: Record<string, { specifier: string }>; devDependencies?: Record<string, { specifier: string }> }> }).importers?.["."]
    const out: Deps = {}
    for (const [k, v] of Object.entries({ ...(imp?.dependencies ?? {}), ...(imp?.devDependencies ?? {}) })) out[k] = v.specifier
    return out
  })()
  const nodeDeps = parseYaml(read(".github/actions/node-deps/action.yml")) as { runs?: { steps?: Array<{ run?: string }> } }
  const ciInstall = installOf((nodeDeps.runs?.steps ?? []).map((s) => s.run ?? "").join("\n"))
  const vInstall = installOf(`${vercel.installCommand ?? ""} ${vercel.buildCommand ?? ""}`)
  const vLocked = vInstall.pm === "pnpm" ? pnpmLocked : vInstall.pm === "npm" ? npmLocked : {}
  const vDrift = lockDrift(pkgDeps, vLocked)
  const ciDrift = lockDrift(pkgDeps, npmLocked)
  const ciNodeMajor = Number((parseYaml(read(".github/actions/node-deps/action.yml")) as { inputs?: Record<string, { default?: string }> }).inputs?.["node-version"]?.default ?? 0)
  const engineNode = pkgAll.engines?.node ?? null
  return {
    vercelHeap, ciCap, singlePass, pkgDeps, engineNode, ciInstall, vInstall, vDrift, ciDrift,
    o3Open: deployBuildOpen(vercelHeap, ciCap), o4Open: installParityOpen(ciInstall, vInstall, vDrift),
    ciNodeMajor, nodeParityOpen: nodeParityOpen(engineNode, ciNodeMajor),
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// wave 150, lane 150AAF — THE OWNER HALF OF O3 (Node parity, the build machine's RAM, the custom domain) and the C42
// RELEASE GATE ROWS. Every row is DERIVED from the evidence ledger in docs/operations/ACTIVATION-CHECKLIST.md §6.7 and the
// tree it was observed on — never pinned. A row observed on another tree is STALE, and a commit this checkout cannot see
// is UNKNOWN; both read as not observed (fail closed: "nobody checked" never renders as "checked and fine").
// ═════════════════════════════════════════════════════════════════════════════

/** PURE — the major a package.json engines.node range PINS ("22.x", "22", "^22", "~22", "22.x.x"); null when the range
 *  admits more than one major (">=22" lets Vercel pick 24 — that is not a pin). */
export function nodeMajorPinned(range: string | null): number | null {
  const m = /^\s*[~^]?\s*(\d+)(?:\.(?:x|\*|\d+))?(?:\.(?:x|\*|\d+))?\s*$/.exec(range ?? "")
  return m ? Number(m[1]) : null
}
/** PURE — Node parity: package.json engines.node (Vercel deploys THAT major, overriding the project setting) must pin
 *  the major every CI workflow runs (.github/actions/node-deps input default). */
export const nodeParityOpen = (engine: string | null, ciMajor: number): boolean => !(ciMajor > 0 && nodeMajorPinned(engine) === ciMajor)

/** The off-heap RSS the build bracket measured beside the compile heap (".github/workflows/build.yml": "~4-5 GB measured
 *  off-heap"; the CI full-pass preflight refuses heap + this above the runner's RAM). The upper end, so the rule is safe. */
export const BUILD_OFF_HEAP_MB = 5120
/** PURE — the build machine must hold the configured compile heap PLUS the measured off-heap; an unreported RAM is OPEN. */
export const machineFitOpen = (heapMb: number, ramMb: number | null): boolean => !(ramMb !== null && ramMb > 0 && heapMb > 0 && heapMb + BUILD_OFF_HEAP_MB <= ramMb)

export type GateState = "OBSERVED" | "NOT OBSERVED"
export interface EvidenceRow { row: string; status: string; date: string; commit: string; evidence: string }
export type Freshness = "fresh" | "stale" | "unknown"
export interface ReleaseGate {
  row: string
  gate: string
  /** true = only a deployed build can produce this evidence (CI, tsc and the chain never can). */
  deployOnly: boolean
  /** false = a project setting, not a property of one tree (dated, never commit-bound). */
  commitBound: boolean
  /** every pattern must match the evidence cell (read raw: it is ledger prose, not code). */
  shape: RegExp[]
  /** a well-formed evidence cell — the positive control proves the shape still ACCEPTS what it was written for. */
  specimen: string
}
/** The chain's own exit token, spelled in two halves so no proof output of this module ever prints it whole. */
const CHAIN_TOKEN = ["GUARD", "EXIT=0"].join("_")
const DPL = /\bdpl_[A-Za-z0-9]{10,}\b/
/** C42 — the separate mandatory rows (R1–R9), then the owner half of O3 (M1 machine RAM, M2 custom domain). */
export const RELEASE_GATES: readonly ReleaseGate[] = Object.freeze([
  { row: "R1", gate: "full guard chain, its own final exit line", deployOnly: false, commitBound: true,
    shape: [new RegExp(`\\b${CHAIN_TOKEN}\\b`), /\b\d+ proofs\b/], specimen: `chain log final line ${CHAIN_TOKEN}; 886 proofs, 0 red RESULT lines` },
  { row: "R2", gate: "whole-project tsc --noEmit", deployOnly: false, commitBound: true,
    shape: [/\bTSC_(?:ERRORS|EXIT)=0\b/, /\b\d{4,5} MB\b/], specimen: "TSC_ERRORS=0 at 12288 MB (the chain's type-check step)" },
  { row: "R3", gate: "CI build workflow, next-build verdict", deployOnly: false, commitBound: true,
    shape: [/\brun \d{9,}\b/, /\bnext-build\b[^|]*\bsuccess\b/], specimen: "build run 41765432933: next-build success" },
  { row: "R4", gate: "clean build of the deployable tree (single pass, fresh .next)", deployOnly: true, commitBound: true,
    shape: [DPL, /\bREADY\b/, /\bCompiled successfully\b/], specimen: "dpl_AbCdEf123456 READY; build log: Compiled successfully, Generating static pages" },
  { row: "R5", gate: "Vercel preview deploy + production smoke", deployOnly: true, commitBound: true,
    shape: [DPL, /\btest:production-smoke\b/, /\bRESULT: \d+ passed, 0 failed\b/], specimen: "dpl_AbCdEf123456 preview; npm run test:production-smoke → RESULT: 14 passed, 0 failed" },
  { row: "R6", gate: "one real browser sign-in on the deployment", deployOnly: true, commitBound: true,
    shape: [DPL, /\bsigned in\b/i, /\b(dashboard|portal)\b/], specimen: "dpl_AbCdEf123456: signed in as a broker_owner seat, landed on /dashboard" },
  { row: "R7", gate: "an observed Vercel Workflow timer", deployOnly: true, commitBound: true,
    shape: [DPL, /\bwrun_[A-Za-z0-9]{6,}\b/, /\bfired\b/i], specimen: "dpl_AbCdEf123456: completion-watch wrun_01ABCDEF timer fired, row settled" },
  { row: "R8", gate: "an observed cron tick through Deployment Protection", deployOnly: true, commitBound: true,
    shape: [DPL, /\/api\/cron\/dispatch\b/, /"ok":\s*true/, /"dispatched":\s*\d+/], specimen: `dpl_AbCdEf123456: /api/cron/dispatch {"ok":true,"due":12,"dispatched":12}` },
  { row: "R9", gate: "storage-policy evidence (the live readiness function)", deployOnly: false, commitBound: false,
    shape: [/storage_bucket_policy_readiness\(\)/, /agent-documents owner_scoped/, /brokerage-forms owner_scoped/, /client-documents owner_scoped/, /(?:^|[\s·:;,(])documents service_only/, /offer-documents service_only/, /transaction-documents owner_scoped/, /\b0 bucket-wide\b/, /\b11 owner policies\b/],
    specimen: "storage_bucket_policy_readiness(): agent-documents owner_scoped · brokerage-forms owner_scoped · client-documents owner_scoped · documents service_only · offer-documents service_only · transaction-documents owner_scoped; 0 bucket-wide; 11 owner policies" },
  { row: "M1", gate: "O3 owner half — the Vercel build machine and its RAM", deployOnly: false, commitBound: false,
    shape: [/\b(Standard|Enhanced|Turbo)\b/, /\b\d{4,6} MB RAM\b/], specimen: "Build Machine Turbo, 61440 MB RAM (settings page)" },
  { row: "M2", gate: "O3 owner half — custom production domain outside Deployment Protection", deployOnly: false, commitBound: false,
    shape: [/https:\/\/(?![^\s/]*\.vercel\.app)[a-z0-9-]+(?:\.[a-z0-9-]+)+/i, /\bNEXT_PUBLIC_APP_URL\b/, /\/login\b[^|]*\b200\b/], specimen: "https://app.example-brokerage.com attached; NEXT_PUBLIC_APP_URL set to it; curl -I /login → 200 without SSO" },
] as const)
export const CI_SIDE_ROWS = RELEASE_GATES.filter((g) => !g.deployOnly && g.row.startsWith("R")).map((g) => g.row)

/** PURE — the ledger table between the release-evidence markers (one row per gate; first matching row wins). */
export function parseEvidenceLedger(md: string): Map<string, EvidenceRow> {
  const block = /<!-- release-evidence:start -->([\s\S]*?)<!-- release-evidence:end -->/.exec(md)?.[1] ?? ""
  const rows = new Map<string, EvidenceRow>()
  for (const line of block.split("\n")) {
    const c = line.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim())
    if (c.length !== 6 || !/^[RM]\d+$/.test(c[0])) continue
    if (!rows.has(c[0])) rows.set(c[0], { row: c[0], status: c[2], date: c[3], commit: c[4].replace(/`/g, ""), evidence: c[5] })
  }
  return rows
}

/** PURE — a gate row's verdict. OBSERVED needs: the status word, an ISO date, a commit (when commit-bound) that is FRESH
 *  against this tree, and evidence matching EVERY pattern of that gate's shape. */
export function gateVerdict(g: ReleaseGate, r: EvidenceRow | undefined, fresh: (commit: string) => Freshness): { state: GateState; why: string } {
  if (!r) return { state: "NOT OBSERVED", why: "no ledger row" }
  if (r.status !== "OBSERVED") return { state: "NOT OBSERVED", why: `status ${r.status || "blank"}` }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return { state: "NOT OBSERVED", why: "no ISO date" }
  if (g.commitBound) {
    if (!/^[0-9a-f]{7,40}$/.test(r.commit)) return { state: "NOT OBSERVED", why: "no commit" }
    const f = fresh(r.commit)
    if (f !== "fresh") return { state: "NOT OBSERVED", why: f === "stale" ? `observed on ${r.commit.slice(0, 8)} — the tree has changed since` : `commit ${r.commit.slice(0, 8)} not in this checkout (cannot be checked)` }
  }
  const missing = g.shape.filter((re) => !re.test(r.evidence))
  if (missing.length) return { state: "NOT OBSERVED", why: `evidence lacks ${missing.length} of ${g.shape.length} required facts` }
  return { state: "OBSERVED", why: g.commitBound ? `on ${r.commit.slice(0, 8)}, ${r.date}` : r.date }
}

/** PURE — the freshness rule: the evidence commit certifies THIS tree only when nothing but the ledger itself changed
 *  since (tracked diff to the working tree + untracked files). null = git could not answer → unknown. */
export const EVIDENCE_EXEMPT: readonly string[] = Object.freeze(["docs/operations/ACTIVATION-CHECKLIST.md"])
export const freshnessOf = (changed: string[] | null, exempt: readonly string[] = EVIDENCE_EXEMPT): Freshness =>
  changed === null ? "unknown" : changed.filter((f) => f && !exempt.includes(f)).length === 0 ? "fresh" : "stale"

/** Reads git for one commit: does it exist here, and what changed between it and the working tree. */
export function gitFreshness(root: string, commit: string, exempt: readonly string[] = EVIDENCE_EXEMPT): Freshness {
  const git = (...a: string[]) => spawnSync("git", a, { cwd: root, encoding: "utf8" })
  if (git("cat-file", "-e", `${commit}^{commit}`).status !== 0) return "unknown"
  const d = git("diff", "--name-only", commit)
  const u = git("ls-files", "--others", "--exclude-standard")
  if (d.status !== 0 || u.status !== 0) return "unknown"
  return freshnessOf([...d.stdout.split("\n"), ...u.stdout.split("\n")].map((s) => s.trim()).filter(Boolean), exempt)
}

/** PURE — the build machine's RAM in MB from the M1 evidence cell (null when not reported). */
export const machineRamMb = (r: EvidenceRow | undefined): number | null => {
  const m = /\b(\d{4,6}) MB RAM\b/.exec(r?.evidence ?? "")
  return m ? Number(m[1]) : null
}

/** PURE — PRODUCTION-LIVE needs zero open owner obligations AND every R row observed on this tree. CI green alone,
 *  the chain alone, tsc alone — or all three together — is never production-live. */
export const productionLive = (openObligations: number, states: ReadonlyMap<string, GateState>): boolean =>
  openObligations === 0 && RELEASE_GATES.filter((g) => g.row.startsWith("R")).every((g) => states.get(g.row) === "OBSERVED")

/** PURE — the full O3: the heap half (code), Node parity (code: package.json engines), the machine fits heap + off-heap
 *  (owner: M1), and the custom domain outside Deployment Protection (owner: M2). */
export const o3FullOpen = (f: { heapOpen: boolean; nodeOpen: boolean; machineOpen: boolean; domainObserved: boolean }): boolean =>
  f.heapOpen || f.nodeOpen || f.machineOpen || !f.domainObserved

export interface ReleaseEvidence {
  /** the ACTIVATION-CHECKLIST text the ledger was parsed from ("" when the file is absent) */
  text: string
  ledger: Map<string, EvidenceRow>
  /** git freshness of one commit against this working tree (memoised) */
  fresh: (commit: string) => Freshness
  verdict: (row: string) => { state: GateState; why: string }
}
/** The ONE reader of the evidence ledger (release-blockers §F and E4, and block O of production-readiness). */
export function readReleaseEvidence(root: string): ReleaseEvidence {
  const p = join(root, "docs/operations/ACTIVATION-CHECKLIST.md")
  const text = existsSync(p) ? readFileSync(p, "utf8") : ""
  const ledger = parseEvidenceLedger(text)
  const memo = new Map<string, Freshness>()
  const fresh = (c: string): Freshness => { if (!memo.has(c)) memo.set(c, gitFreshness(root, c)); return memo.get(c)! }
  const verdict = (row: string) => { const g = RELEASE_GATES.find((x) => x.row === row); return g ? gateVerdict(g, ledger.get(row), fresh) : { state: "NOT OBSERVED" as GateState, why: "unknown row" } }
  return { text, ledger, fresh, verdict }
}

export interface O3Derivation { open: boolean; heapOpen: boolean; nodeOpen: boolean; machineOpen: boolean; domainObserved: boolean; ramMb: number | null; parts: string[] }
/** The WHOLE O3 over the repository facts and the ledger — the one derivation both guards print. */
export function deriveO3(f: DeploymentFacts, ev: ReleaseEvidence): O3Derivation {
  const m1 = ev.verdict("M1"), m2 = ev.verdict("M2")
  const ramMb = m1.state === "OBSERVED" ? machineRamMb(ev.ledger.get("M1")) : null
  const heapOpen = deployBuildOpen(f.vercelHeap, f.ciCap), machineOpen = machineFitOpen(f.vercelHeap, ramMb), domainObserved = m2.state === "OBSERVED"
  const parts = [
    heapOpen ? `heap ${f.vercelHeap} MB ≤ CI cap ${f.ciCap} MB` : "",
    f.nodeParityOpen ? `engines.node ${f.engineNode ?? "unset"} does not pin CI's Node ${f.ciNodeMajor}` : "",
    machineOpen ? (ramMb === null ? `build machine RAM not reported (ledger M1: ${m1.why})` : `${ramMb} MB RAM < heap ${f.vercelHeap} + off-heap ${BUILD_OFF_HEAP_MB} MB`) : "",
    domainObserved ? "" : `custom domain not observed (ledger M2: ${m2.why})`,
  ].filter(Boolean)
  return { open: o3FullOpen({ heapOpen, nodeOpen: f.nodeParityOpen, machineOpen, domainObserved }), heapOpen, nodeOpen: f.nodeParityOpen, machineOpen, domainObserved, ramMb, parts }
}

/**
 * PURE (wave 152, lane 152L) — O1's LISTING-MEDIA half: the RESTRICTIVE `storage.objects` folder policies of OWNER-SQL §M.1. The
 * directive names O1 as "five document buckets plus listing-media"; the five buckets are derived from the m855 / m875 stamps, but
 * §M.1 is owner SQL run as `supabase_storage_admin` with NO migration file — so, like the seed accounts (§I), its STATUS LINE is the
 * record: open until the owner writes `- Status: RESOLVED <YYYY-MM-DD> — N.1c shows the 3 RESTRICTIVE rows`. A RESOLVED line with no
 * date, or without the read-back, does not lift it. WAVE 159 ROUND QZ: m1572 superseded §M.1 (it removed the bucket-wide PERMISSIVE
 * writes instead of narrowing them), so a dated `RESOLVED … SUPERSEDED by m1572 (ledger <14 digits>) … 0 bucket-wide …` line lifts it
 * too. ONE rule for both readers (scripts/release-blockers-guard.ts B′,
 * scripts/production-readiness-guard.ts O1-LM) — never a copy.
 */
export function listingMediaPoliciesResolved(ownerSqlDoc: string): boolean {
  const sec = ownerSqlDoc.split(/^### /m).find((s) => /^M\.1\.\s/.test(s)) ?? ""
  // Either read-back lifts it, each on a DATED RESOLVED line: §M.1's own (the three RESTRICTIVE rows of N.1c), or the packet that
  // superseded §M.1 (wave 159 round QZ, lane SQ-ST): m1572 dropped every bucket-wide PERMISSIVE write on listing-media and put four
  // path-scoped writes behind one rule, so there is no permissive row left for a RESTRICTIVE one to narrow. That form must name m1572,
  // its 14-digit ledger version and the count of bucket-wide writes left (0) — a bare "superseded" does not lift it.
  return /^- Status:\s*RESOLVED\b[^\n]*\d{4}-\d{2}-\d{2}[^\n]*\b3\b[^\n]*RESTRICTIVE/m.test(sec)
    || /^- Status:\s*RESOLVED\b[^\n]*\d{4}-\d{2}-\d{2}[^\n]*\bSUPERSEDED by m1572\b[^\n]*\bledger \d{14}\b[^\n]*\b0 bucket-wide\b/m.test(sec)
}

/**
 * WAVE 155 (convergence) — THE ARBITRATION CENSUS FEEDS THE LAUNCH VERDICT BY MEASUREMENT, NOT BY A TYPED LIST. Directive §L3 reads
 * ENGINEERING BLOCKED "if P0/P1 executable paths … remain unfinished". Until this rule existed the only carrier of that fact was a
 * hand-written entry in the e2e canary's CODE_GAPS list, with its numbers typed into prose: deleting the entry would have moved the
 * verdict whether or not the census agreed. The census writes its own checked-in summary (`scripts/os-coverage-ledger.ts --write`),
 * `test:os-coverage-ledger` fails when that file is not the rendering of the code, and both verdict readers
 * (scripts/wave155-e2e-canaries.ts section G, scripts/production-readiness-guard.ts L3) now count its P0 + P1 EXECUTABLE_GAP rows.
 * ONE rule for both readers — never a copy.
 */
export const ARBITRATION_SUMMARY = "docs/architecture/os-arbitration-gap-groups.json"
/**
 * PURE — the P0 + P1 EXECUTABLE_GAP rows a census summary reports. `null` when the summary cannot be parsed, carries no risk map, or
 * carries a count that is not a non-negative integer: the caller MUST treat null as blocking (a census nobody could read is not a
 * census that found nothing — CLAUDE.md §2, a broken finder and a clean tree both report zero).
 */
export function censusBlockingGaps(json: string): number | null {
  let risk: unknown
  try { risk = (JSON.parse(json) as { executableGapRisk?: unknown }).executableGapRisk } catch { return null }
  if (!risk || typeof risk !== "object" || Array.isArray(risk)) return null
  let total = 0
  for (const k of ["P0", "P1"]) {
    const v = (risk as Record<string, unknown>)[k]
    if (v === undefined) continue
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) return null
    total += v
  }
  return total
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 156 (lane 156O) — THE FIVE RELEASE STATES AND THE §R.6 OBLIGATION. The states, their evidence rules and the claim
// rule live ONCE, in the product module the platform-staff go-live board reads (lib/platform/go-live-readiness.ts); this
// module re-exports them so test:release-blockers §H and the board can never disagree. The owner's ordered action sheet
// (WAVE156-OWNER-ACTION-SHEET.md) carries the release-state table and the §R.6 status line.
// ═════════════════════════════════════════════════════════════════════════════
export {
  RELEASE_STATES, NOT_LIVE_MARKERS, STATIC_EVIDENCE_MARKERS, RELEASE_CLAIM, releaseStateVerdict, releaseStateVerdicts, parseReleaseStateTable, releaseClaimAllowed, configurationNote, codeGreenSha,
  type ReleaseStateKey, type ReleaseStateRow, type ReleaseStateVerdict, type EvidenceOrigin, type ReleaseStateContext, type ShaFreshness,
} from "../lib/platform/go-live-readiness"
import { NOT_LIVE_MARKERS as NOT_LIVE } from "../lib/platform/go-live-readiness"

/**
 * WAVE 159 (lane 159O) — THE CURRENT OWNER SHEET IS DERIVED, NOT TYPED. Until this wave the pointer was a string
 * ("docs/operations/WAVE158-OWNER-ACTION-SHEET.md") that had to be hand-moved every wave: a WAYPOINT (CLAUDE.md §2). The rule
 * it meant is "the CODE GREEN row that counts is the NEWEST wave's sheet's". So the current sheet is the highest-numbered
 * `docs/operations/WAVE<n>-OWNER-ACTION-SHEET.md` in the tree these rules belong to (this file's own repository: a red-at-base
 * run that loads the base tree's rules judges the base tree's sheets). Numbers compare as numbers (WAVE1000 > WAVE999), and a
 * packet named like a sheet (WAVE155-P0-OWNER-ACTION-PACKET.md) is not a sheet. No sheet at all → "" (every reader then finds
 * no sheet and fails closed). The previous sheets stay as dated records; their CODE GREEN rows are SUPERSEDED.
 */
export const OWNER_SHEET_FILE = /^WAVE(\d+)-OWNER-ACTION-SHEET\.md$/
/** Every owner sheet under `<root>/docs/operations`, NEWEST FIRST (repository-relative paths). [] when the folder cannot be read. */
export function ownerSheetsIn(root: string): string[] {
  let names: string[] = []
  try { names = readdirSync(join(root, "docs/operations")) } catch { return [] }
  return names.map((n) => ({ n, w: OWNER_SHEET_FILE.exec(n)?.[1] })).filter((x): x is { n: string; w: string } => !!x.w)
    .sort((a, b) => Number(b.w) - Number(a.w)).map((x) => `docs/operations/${x.n}`)
}
/** A sheet that carries a release-state table (the older sheets before wave 156 carry none, so they have no row to supersede). */
const RELEASE_TABLE_MARK = "<!-- release-states:start -->"
export function supersededOwnerSheetsIn(root: string): string[] {
  return ownerSheetsIn(root).slice(1).filter((f) => { try { return readFileSync(join(root, f), "utf8").includes(RELEASE_TABLE_MARK) } catch { return false } })
}
/** The repository these rules belong to (scripts/ is one level below it). */
const RULES_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const OWNER_SHEETS: readonly string[] = Object.freeze(ownerSheetsIn(RULES_ROOT))
/** The CURRENT owner sheet: its R6 / MANUAL-E2E status lines and its release-state table are what the release rules read. */
export const OWNER_ACTION_SHEET: string = OWNER_SHEETS[0] ?? ""
export const OWNER_ACTION_SHEET_157 = "docs/operations/WAVE157-OWNER-ACTION-SHEET.md"
export const OWNER_ACTION_SHEET_156 = "docs/operations/WAVE156-OWNER-ACTION-SHEET.md"
/** The dated records older waves left — every sheet below the current one that carries a release-state table. Each stays in
 *  the repository; its CODE GREEN row is SUPERSEDED (see supersededRowHonest). Today: Wave 158, 157 and 156. */
export const SUPERSEDED_OWNER_SHEETS: readonly string[] = Object.freeze(supersededOwnerSheetsIn(RULES_ROOT))
export const P0_PACKET_155 = "docs/operations/WAVE155-P0-OWNER-ACTION-PACKET.md"

/** PURE — a packet / sheet status line `- <ID> status: RESOLVED <YYYY-MM-DD> — <read-back>`; HELD / OPEN / undated / no
 *  read-back stay open. The ONE rule (test:production-readiness L reads it as statusResolved155; test:release-blockers §H). */
export const packetStatusResolved = (doc: string, id: string, evidence: RegExp): boolean => {
  const m = new RegExp(`^- ${id} status:\\s*RESOLVED\\b([^\\n]*)$`, "m").exec(doc)
  return !!m && /\d{4}-\d{2}-\d{2}/.test(m[1]) && evidence.test(m[1])
}

/**
 * PURE — §R.6 (the five deal tables' INSERT-side policies) is applied ONLY when the sheet's status line reads
 * `- R6 status: APPLIED LIVE <YYYY-MM-DD> — hrvaqgvukzxfskkcrwbt … 10 rows … REFUSED …` — the live project named, the AFTER
 * read-back's ten rows and the two-tenant script's refusals. A line that names a local / simulated / PostgreSQL-16
 * measurement is refused even if it says APPLIED: a local measurement is never proof that production is fixed.
 */
export function r6AppliedLive(sheet: string): boolean {
  const m = /^- R6 status:\s*APPLIED LIVE\b([^\n]*)$/m.exec(sheet)
  if (!m) return false
  const line = m[1]
  return /\d{4}-\d{2}-\d{2}/.test(line) && /\bhrvaqgvukzxfskkcrwbt\b/.test(line) && /\b10 rows\b/.test(line) && /\bREFUSED\b/.test(line) && !NOT_LIVE.test(line)
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 157 (lane 157L) — THE EXACT PUSHED SHA (W157-30) AND THE OWNER-APPROVED MANUAL E2E (W157-31). Pure rules over the
// shapes GitHub's REST API returns (`actions/runs`, `actions/runs/{id}/jobs`) plus one tree reader. No network here: the
// integrator fetches the JSON (read-only GETs) and hands it in; the guard drives the rules with that shape.
// ═════════════════════════════════════════════════════════════════════════════

/** The files a CODE GREEN row may change after the commit it certifies: the ledger, the CURRENT owner sheet the row is WRITTEN
 *  in, and the superseded sheets (so their rows can be marked superseded in the same sheet-only commit). Anything else changed
 *  since → the row certifies an OLDER tree. Wave 158 (lane 158N): the current sheet moved to WAVE158-…. Wave 159 (lane 159O):
 *  EVERY `WAVE<n>-OWNER-ACTION-SHEET.md` in the tree is exempt (the derived list above), so the integrator's sheet-only commit
 *  may mark any older sheet's row superseded, and a later wave's new sheet is exempt the moment it exists. Nothing else is. */
export const CODE_GREEN_EXEMPT: readonly string[] = Object.freeze([...EVIDENCE_EXEMPT, ...OWNER_SHEETS])
/**
 * PURE (wave 158, lane 158N) — a SUPERSEDED sheet's CODE GREEN row is honest only when it no longer reads MET and says it is
 * superseded (or pending). A row left reading MET for a commit that is no longer the head would be an old SHA's green
 * standing beside the current row; the freshness rule refuses it already, and this rule refuses the WORDS too.
 */
export function supersededRowHonest(row: { status: string; evidence: string } | undefined): boolean {
  return !!row && row.status !== "MET" && /\b(superseded|pending)\b/i.test(row.evidence)
}
/** The freshness reader CODE GREEN needs (lib/platform/go-live-readiness.ts ReleaseStateContext.codeShaFresh). */
export const codeShaFreshness = (root: string) => {
  const memo = new Map<string, Freshness>()
  return (sha: string): Freshness => { if (!memo.has(sha)) memo.set(sha, gitFreshness(root, sha, CODE_GREEN_EXEMPT)); return memo.get(sha)! }
}

export interface GhJob { name: string; status?: string; conclusion: string | null; started_at: string | null; completed_at: string | null }
export interface GhRun { id: number; name: string; path?: string; event: string; status: string; conclusion: string | null; head_sha: string; head_branch?: string; run_attempt?: number; created_at?: string; jobs?: GhJob[] }

const sameSha = (a: string, b: string): boolean => {
  const x = (a ?? "").toLowerCase(), y = (b ?? "").toLowerCase()
  return /^[0-9a-f]{7,40}$/.test(x) && /^[0-9a-f]{7,40}$/.test(y) && (x.length >= y.length ? x.startsWith(y) : y.startsWith(x))
}
const jobOf = (r: GhRun, n: string) => (r.jobs ?? []).find((j) => j.name === n)
const jobOk = (j: GhJob | undefined) => !!j && j.conclusion === "success"
const jobMinutes = (j: GhJob | undefined): number | null => j?.started_at && j?.completed_at ? Math.round((Date.parse(j.completed_at) - Date.parse(j.started_at)) / 600) / 100 : null

/** The jobs the per-push `guards` and `build` workflows must finish green (names exactly as GitHub prints them). */
const GUARDS_REQUIRED_JOBS: readonly string[] = Object.freeze(["egress-guards-half (first)", "egress-guards-half (second)", "egress-guards"])
const BUILD_VERDICT_JOB = "next-build"

export interface ShaCertification { certified: boolean; sha: string; guardsRun: number | null; buildRun: number | null; why: string[] }
/**
 * PURE (W157-30) — do CI's runs certify EXACTLY this pushed commit? Both workflows must have a COMPLETED run whose head_sha
 * IS the pushed SHA; the newest such run of each (highest id) decides; guards needs both halves AND the verdict green, build
 * needs the `next-build` verdict green. A run on any other SHA is ignored however green it is — an older commit's CI is never
 * the pushed commit's CI. No run at the SHA = not certified (nobody checked is not checked and fine).
 */
export function ciCertifiesSha(pushedSha: string, runs: readonly GhRun[]): ShaCertification {
  const why: string[] = []
  const at = runs.filter((r) => sameSha(r.head_sha, pushedSha))
  const latest = (wf: string) => at.filter((r) => r.name === wf).sort((a, b) => b.id - a.id)[0]
  const g = latest("guards"), b = latest("build")
  if (!g) why.push(`no guards run at ${pushedSha.slice(0, 8)}`)
  else if (g.status !== "completed") why.push(`guards run ${g.id} is ${g.status}`)
  else for (const n of GUARDS_REQUIRED_JOBS) if (!jobOk(jobOf(g, n))) why.push(`guards run ${g.id}: ${n} ${jobOf(g, n)?.conclusion ?? "absent"}`)
  if (!b) why.push(`no build run at ${pushedSha.slice(0, 8)}`)
  else if (b.status !== "completed") why.push(`build run ${b.id} is ${b.status}`)
  else if (!jobOk(jobOf(b, BUILD_VERDICT_JOB))) why.push(`build run ${b.id}: ${BUILD_VERDICT_JOB} ${jobOf(b, BUILD_VERDICT_JOB)?.conclusion ?? "absent"}`)
  return { certified: why.length === 0, sha: pushedSha, guardsRun: g?.id ?? null, buildRun: b?.id ?? null, why }
}

/**
 * PURE (W157-30) — may anyone report "<claimedSha> is the latest green"? Only when the claim names the PUSHED commit, CI
 * certifies that commit, and no e2e run on that commit failed. An older SHA's green, or a failing E2E, is refused by name.
 */
export function latestGreenClaim(input: { claimedSha: string; pushedSha: string; runs: readonly GhRun[] }): { allowed: boolean; why: string[] } {
  const why: string[] = []
  if (!sameSha(input.claimedSha, input.pushedSha)) why.push(`the claim names ${String(input.claimedSha).slice(0, 8)}, but the pushed head is ${input.pushedSha.slice(0, 8)} — an older SHA's CI is not the latest green`)
  const cert = ciCertifiesSha(input.pushedSha, input.runs)
  if (!cert.certified) why.push(...cert.why)
  for (const r of input.runs.filter((x) => x.name === "e2e" && sameSha(x.head_sha, input.pushedSha) && x.status === "completed" && x.conclusion !== "success")) why.push(`e2e run ${r.id} at ${input.pushedSha.slice(0, 8)} concluded ${r.conclusion}`)
  return { allowed: why.length === 0, why }
}

export interface E2ERequiredJobs { flows: string; halves: string[]; verdict: string | null; all: string[] }
/**
 * The jobs the manual E2E must show, DERIVED from .github/workflows/e2e.yml (never typed here): every job except the UI
 * smoke, a matrix job expanded to the names GitHub prints (`name` with `${{ matrix.shard }}` filled in). Today: the flows
 * job, the two credentialed halves and the verdict. A job the workflow adds tomorrow is required tomorrow.
 */
export function e2eRequiredJobs(workflowYaml: string): E2ERequiredJobs {
  const wf = parseYaml(workflowYaml) as { jobs?: Record<string, { name?: string; needs?: string | string[]; strategy?: { matrix?: { shard?: string[] } } }> }
  const all: string[] = [], halves: string[] = []
  let flows = "", verdict: string | null = null
  for (const [id, j] of Object.entries(wf.jobs ?? {})) {
    if (id === "ui-smoke") continue
    const shards = j.strategy?.matrix?.shard
    if (shards?.length) for (const s of shards) { const n = (j.name ?? id).replace(/\$\{\{\s*matrix\.shard\s*\}\}/g, s); halves.push(n); all.push(n) }
    else { const n = j.name ?? id; all.push(n); if (!j.needs) flows = n; else verdict = n }
  }
  return { flows, halves, verdict, all }
}

export type ManualE2EState = "NOT RUN" | "PENDING" | "RAN ON ANOTHER COMMIT" | "RAN AN OLDER WORKFLOW" | "FAILED" | "HALVES OVERLAPPED" | "PASSED"
export interface ManualE2EVerdict { state: ManualE2EState; runId: number | null; event: string | null; headSha: string | null; durations: Record<string, number | null>; why: string }
/**
 * PURE (W157-31) — did the owner-approved MANUAL E2E actually run, and pass? Only a `workflow_dispatch` run of e2e.yml counts
 * (a nightly `schedule` run is not the approved manual run); the newest one decides. PENDING (queued / in progress / waiting)
 * is never "ran". A run missing a required job ran an OLDER workflow. The credentialed halves share ONE live database, so the
 * run passes only when the flows finished before the first half started and each half started after the previous one
 * finished — overlap is its own failure, whatever the conclusions say. `forSha`, when given, must be the run's head.
 */
export function manualE2EVerdict(runs: readonly GhRun[], required: E2ERequiredJobs, forSha?: string): ManualE2EVerdict {
  const r = runs.filter((x) => x.event === "workflow_dispatch" && (x.path ? /(^|\/)e2e\.ya?ml$/.test(x.path) : x.name === "e2e")).sort((a, b) => b.id - a.id)[0]
  const base = { runId: r?.id ?? null, event: r?.event ?? null, headSha: r?.head_sha ?? null, durations: {} as Record<string, number | null> }
  if (!r) return { ...base, state: "NOT RUN", why: `no workflow_dispatch run of e2e.yml among ${runs.length} runs (a schedule run is not the manual run)` }
  for (const n of required.all) base.durations[n] = jobMinutes(jobOf(r, n))
  if (r.status !== "completed") return { ...base, state: "PENDING", why: `run ${r.id} is ${r.status} — a pending run is not a run` }
  if (forSha && !sameSha(r.head_sha, forSha)) return { ...base, state: "RAN ON ANOTHER COMMIT", why: `run ${r.id} ran ${r.head_sha.slice(0, 8)}, not ${forSha.slice(0, 8)}` }
  const missing = required.all.filter((n) => !jobOf(r, n))
  if (missing.length) return { ...base, state: "RAN AN OLDER WORKFLOW", why: `run ${r.id} has no ${missing.join(", ")} — it is not the flows → half → half → verdict workflow` }
  const bad = required.all.filter((n) => !jobOk(jobOf(r, n)))
  if (bad.length || r.conclusion !== "success") return { ...base, state: "FAILED", why: `run ${r.id}: ${bad.map((n) => `${n} ${jobOf(r, n)?.conclusion}`).join(", ") || `concluded ${r.conclusion}`}` }
  const flows = jobOf(r, required.flows)
  const halves = required.halves.map((n) => jobOf(r, n)!).sort((a, b) => Date.parse(a.started_at ?? "") - Date.parse(b.started_at ?? ""))
  const order = [flows, ...halves].filter(Boolean) as GhJob[]
  for (let i = 1; i < order.length; i++) {
    const prevEnd = Date.parse(order[i - 1].completed_at ?? ""), start = Date.parse(order[i].started_at ?? "")
    if (!(Number.isFinite(prevEnd) && Number.isFinite(start) && start >= prevEnd)) return { ...base, state: "HALVES OVERLAPPED", why: `${order[i].name} started ${order[i].started_at} before ${order[i - 1].name} finished ${order[i - 1].completed_at} — two credentialed jobs in one live database` }
  }
  return { ...base, state: "PASSED", why: `run ${r.id} (${r.event}) at ${r.head_sha.slice(0, 8)}: ${required.all.join(", ")} all success, one at a time` }
}

/**
 * PURE (W157-31) — the owner sheet's `- MANUAL-E2E status:` line lifts the MANUAL-E2E blocker only when it reads
 * `PASSED <YYYY-MM-DD> — run <id> workflow_dispatch head <sha> … halves did not overlap`: the dated real run id, the manual
 * event, the commit, and the no-overlap fact. NOT RUN / PENDING / a schedule run / a simulated or local line never lift it.
 */
export function manualE2ERecorded(sheet: string): boolean {
  const m = /^- MANUAL-E2E status:\s*PASSED\b([^\n]*)$/m.exec(sheet)
  if (!m) return false
  const line = m[1]
  return /\d{4}-\d{2}-\d{2}/.test(line) && /\brun \d{9,}\b/.test(line) && /\bworkflow_dispatch\b/.test(line) && !/\bschedule\b/.test(line)
    && /\bhead [0-9a-f]{7,40}\b/.test(line) && /\b(?:did not overlap|no overlap)\b/i.test(line) && !NOT_LIVE.test(line) && !/\b(?:pending|queued|in_progress|not run)\b/i.test(line)
}

// ═════════════════════════════════════════════════════════════════════════════
/**
 * THE UNDATED-LIVE-CLAIM FINDER (published; wave 158, lane 158N — moved here VERBATIM by wave 159, lane 159O, so every owner
 * sheet is judged by ONE finder: scripts/wave158-n-guard.ts C1 and scripts/wave159-o-guard.ts both call it). A sentence claims a live state when it says applied live / is applied / are
 * applied / connected / is live / went live / verified. It is honest when it carries an ISO date or a negation (not, never,
 * no, only, until, unless, without, held, pending, refused, NOT MET, cannot, whether, after, once, when, if, a <date>
 * placeholder); a question (a first table cell ending in '?') is not a claim, and a release-state NAME is not a claim. A sentence that pairs a simulated /
 * in-memory / stubbed / mocked / fixture / canary result with "connected" or "live" is flagged even when dated — a
 * simulation never renders as connected. Wrapped markdown lines are joined before splitting.
 * BLIND SPOTS: a claim spread over two sentences; a negation that does not govern the claim ("not only … but connected").
 */
const LIVE_CLAIM = /\b(applied live|is applied|are applied|was applied|were applied|now applied|connected|is live|are live|went live|verified)\b/i
const CLAIM_NEGATION = /\b(not|never|no|only|until|unless|without|held|pending|refus\w*|REFUSED|cannot|can't|whether|nothing|nobody|none|after|once|when|if)\b|<date>|<YYYY-MM-DD>/i
/** The five release-state NAMES contain "VERIFIED" / "GREEN"; a name is not a claim. */
const CLAIM_STATE_NAMES = /\b(CODE GREEN|SECURITY READBACK GREEN|LEGAL\/LICENSING READY|PREVIEW LIVE VERIFIED|PUBLIC RELEASE AUTHORIZED)\b/g
const CLAIM_SIMULATION = /\b(simulat\w*|in-memory|stub\w*|mock\w*|fixtures?|canar(?:y|ies))\b/i
export function undatedLiveClaims(text: string): string[] {
  const joined = text.replace(/\n {2,}(?=\S)/g, " ")
  const out: string[] = []
  for (const sentence of joined.split(/(?<=[.!?;])\s+|\n/)) {
    const s = sentence.replace(CLAIM_STATE_NAMES, "")
    if (!LIVE_CLAIM.test(s) || /\?\s*(\|.*)?$/.test(s.split("|").slice(0, 2).join("|").trim())) continue
    if (CLAIM_SIMULATION.test(s) && /\b(connected|is live|are live|went live)\b/i.test(s) && !/\bnever\b/i.test(s)) { out.push(`simulation as connected: ${s.trim().slice(0, 140)}`); continue }
    if (!/\b\d{4}-\d{2}-\d{2}\b/.test(s) && !CLAIM_NEGATION.test(s)) out.push(s.trim().slice(0, 140))
  }
  return out
}
