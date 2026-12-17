#!/usr/bin/env tsx
/**
 * scripts/guard-chain-resume.ts   (tsx scripts/guard-chain-resume.ts <run | from <step> | resume | status>)
 * ─────────────────────────────────────────────────────────────────────────────
 * WAVE 158 (lane 158M — W157 §9 #18): THE GUARD CHAIN, RESTARTABLE AT A NAMED STEP, WITH EVERY STEP'S EXIT RECORDED.
 *
 * Before: the chain (`scripts.guard`, ~1,000 `npm run` steps joined by `&&`) ran for 35–60 minutes and a failure at step
 * 900 meant either running all of it again, or hand-copying the tail of the chain into a shell — a COPY of the list that
 * drifts the moment a lane appends a step, and that nobody can later prove covered the chain.
 *
 * Now:
 *   run              every step from the first, one `npm run <key>` at a time (exactly what the `&&` chain does), stopping
 *                    at the first non-zero exit; each step's exit and duration is written to a state file as it finishes.
 *   from <step>      the same, starting at a NAMED step (a name, never a position). A name the chain does not run, or runs
 *                    more than once, is refused.
 *   resume           restarts at the step that failed last time — REFUSED unless HEAD, the chain itself and the working
 *                    tree are byte-for-byte what the recorded run saw (a changed input invalidates every earlier exit).
 *   status           prints the record: how many steps passed, which failed, and whether the record covers the WHOLE chain.
 *
 * The steps come from package.json `scripts.guard` through `chainSteps` (scripts/guard-chain-shards.ts) — never a copy.
 *
 * WHAT THIS IS NOT. Its last line is `GUARD_RESUME_EXIT=<n> … complete=<true|false>`, never `GUARD_EXIT`: CLAUDE.md §7
 * makes `GUARD_EXIT` from ONE uninterrupted `npm run guard` the only trustworthy pre-push signal, and a stitched record
 * is evidence for a developer, not that signal. `complete=true` is printed only when every step of the CURRENT chain has
 * a recorded exit 0 under the SAME head / chain / tree fingerprint — so a resumed run can say "the whole chain is green
 * at this tree" truthfully, and a partial one can never read as a full one.
 *
 * Its own guard: scripts/guard-chain-resume-guard.ts (WAVE158_GUARD_CHAIN_RESUME_PASS), also driven from
 * scripts/wave158-m-guard.ts. It does not change package.json or .github/ (the integrator registers it).
 */
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chainSteps } from "./guard-chain-shards"

export interface StepRecord { step: string; exit: number; ms: number; at: string }
export interface ResumeState {
  version: 1
  head: string
  chainFingerprint: string
  treeFingerprint: string
  /** Every step attempted, in order, across run / from / resume invocations under this fingerprint. */
  steps: StepRecord[]
}
export interface Fingerprints { head: string; chainFingerprint: string; treeFingerprint: string }

export type Plan =
  | { ok: true; start: number; fresh: boolean; why: string }
  | { ok: false; code: 2; reason: string }

const sha = (s: string) => createHash("sha256").update(s).digest("hex")

/** PURE — the chain's own fingerprint: the ordered step list. A step added, removed or moved changes it. */
export function chainFingerprint(steps: readonly string[]): string { return sha(steps.join("\n")) }

/** PURE — where a run starts, or why it is refused. */
export function planRun(steps: readonly string[], mode: "run" | "from" | "resume", fp: Fingerprints, state: ResumeState | null, fromStep?: string): Plan {
  if (steps.length === 0) return { ok: false, code: 2, reason: "the guard chain has no steps" }
  if (mode === "run") return { ok: true, start: 0, fresh: true, why: "from the chain's first step" }
  if (mode === "from") {
    if (!fromStep) return { ok: false, code: 2, reason: "`from` needs a step name" }
    const at = steps.indexOf(fromStep)
    if (at < 0) return { ok: false, code: 2, reason: `'${fromStep}' is not a step of the guard chain — nothing was run` }
    if (steps.lastIndexOf(fromStep) !== at) return { ok: false, code: 2, reason: `'${fromStep}' is run more than once by the guard chain — name is ambiguous, nothing was run` }
    // Keep the record only when it is the same inputs (the earlier steps' exits still hold); otherwise start a fresh one.
    const same = !!state && sameInputs(state, fp)
    return { ok: true, start: at, fresh: !same, why: `from the named step '${fromStep}' (${at + 1} of ${steps.length})${same ? "" : " — a fresh record: the earlier steps are NOT covered by it"}` }
  }
  if (!state) return { ok: false, code: 2, reason: "there is no recorded run to resume — use `run` or `from <step>`" }
  if (state.head !== fp.head) return { ok: false, code: 2, reason: `HEAD moved since the recorded run (${state.head.slice(0, 10)} → ${fp.head.slice(0, 10)}) — every recorded exit is stale; use \`run\` or \`from <step>\`` }
  if (state.chainFingerprint !== fp.chainFingerprint) return { ok: false, code: 2, reason: "the guard chain itself changed since the recorded run — use `run` or `from <step>`" }
  if (state.treeFingerprint !== fp.treeFingerprint) return { ok: false, code: 2, reason: "the working tree changed since the recorded run — every recorded exit is stale; use `run` or `from <step>`" }
  const last = state.steps[state.steps.length - 1]
  if (!last) return { ok: false, code: 2, reason: "the recorded run has no steps — use `run`" }
  if (last.exit === 0) {
    const at = steps.indexOf(last.step)
    if (at === steps.length - 1) return { ok: false, code: 2, reason: "the recorded run already reached the chain's last step — nothing to resume (see `status`)" }
    return { ok: true, start: at + 1, fresh: false, why: `after the last recorded step '${last.step}'` }
  }
  const at = steps.indexOf(last.step)
  if (at < 0) return { ok: false, code: 2, reason: `the failed step '${last.step}' is no longer in the chain — use \`run\`` }
  return { ok: true, start: at, fresh: false, why: `at the step that failed last time: '${last.step}' (exit ${last.exit})` }
}

function sameInputs(s: ResumeState, fp: Fingerprints): boolean {
  return s.head === fp.head && s.chainFingerprint === fp.chainFingerprint && s.treeFingerprint === fp.treeFingerprint
}

/** PURE — what the record proves about the CURRENT chain. Complete only if every step's LATEST exit is 0. */
export function summarize(steps: readonly string[], state: ResumeState | null, fp: Fingerprints): { passed: number; failed: string[]; missing: number; complete: boolean; stale: boolean } {
  if (!state) return { passed: 0, failed: [], missing: steps.length, complete: false, stale: false }
  const stale = !sameInputs(state, fp)
  const latest = new Map<string, number>()
  for (const r of state.steps) latest.set(r.step, r.exit)
  let passed = 0, missing = 0
  const failed: string[] = []
  for (const s of new Set(steps)) {
    const e = latest.get(s)
    if (e === undefined) missing++
    else if (e === 0) passed++
    else failed.push(s)
  }
  return { passed, failed, missing, complete: !stale && missing === 0 && failed.length === 0, stale }
}

/** Runs steps[start..] one at a time with the injected exec; stops at the first non-zero exit. Records each step via onStep. */
export function runSteps(steps: readonly string[], start: number, exec: (step: string) => number, onStep: (r: StepRecord) => void): { exit: number; failedStep: string | null; ran: number } {
  let ran = 0
  for (let i = start; i < steps.length; i++) {
    const t0 = Date.now()
    let exit: number
    try { exit = exec(steps[i]) } catch { exit = 1 } // a step that could not start is a failure, never a pass
    if (!Number.isInteger(exit)) exit = 1
    ran++
    onStep({ step: steps[i], exit, ms: Date.now() - t0, at: new Date().toISOString() })
    if (exit !== 0) return { exit, failedStep: steps[i], ran }
  }
  return { exit: 0, failedStep: null, ran }
}

/** The one-line verdict. Never `GUARD_EXIT`. */
export function verdictLine(exit: number, from: string, failedStep: string | null, complete: boolean): string {
  return `GUARD_RESUME_EXIT=${exit} from=${from}${failedStep ? ` failed_step=${failedStep}` : ""} complete=${complete}`
}

// ── I/O (not pure) ─────────────────────────────────────────────────────────────────────────────────────────────────

function git(root: string, args: string[]): string {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${(r.stderr || "").trim()}`)
  return r.stdout
}

export function currentFingerprints(root: string, steps: readonly string[]): Fingerprints {
  const head = git(root, ["rev-parse", "HEAD"]).trim()
  // The tree: tracked changes against HEAD plus the untracked file list. Any edit invalidates every recorded exit.
  const tree = sha(git(root, ["diff", "HEAD", "--binary"]) + "\n--untracked--\n" + git(root, ["ls-files", "--others", "--exclude-standard"]))
  return { head, chainFingerprint: chainFingerprint(steps), treeFingerprint: tree }
}

export function statePath(root: string): string { return join(tmpdir(), "guard-chain-resume", `${sha(root).slice(0, 16)}.json`) }

function readState(p: string): ResumeState | null {
  if (!existsSync(p)) return null
  try { const s = JSON.parse(readFileSync(p, "utf8")) as ResumeState; return s?.version === 1 && Array.isArray(s.steps) ? s : null } catch { return null }
}
function writeState(p: string, s: ResumeState) { mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, JSON.stringify(s, null, 1)) }

export function loadChain(root: string): string[] {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts?: Record<string, string> }
  return chainSteps(pkg.scripts?.guard ?? "")
}

function main(argv: string[]): number {
  const root = process.cwd()
  const [mode, arg] = argv
  if (!["run", "from", "resume", "status"].includes(mode ?? "")) {
    console.error("usage: tsx scripts/guard-chain-resume.ts <run | from <step> | resume | status>")
    return 2
  }
  const steps = loadChain(root)
  const fp = currentFingerprints(root, steps)
  const p = statePath(root)
  const prior = readState(p)
  if (mode === "status") {
    const s = summarize(steps, prior, fp)
    console.log(`[guard:resume] record ${p}: ${s.passed} of ${steps.length} steps passed, ${s.failed.length} failed${s.failed.length ? ` (${s.failed.slice(0, 5).join(", ")})` : ""}, ${s.missing} not run${s.stale ? " — STALE: head, chain or tree changed since it was recorded" : ""}`)
    console.log(verdictLine(s.complete ? 0 : 1, "status", s.failed[0] ?? null, s.complete))
    return s.complete ? 0 : 1
  }
  const plan = planRun(steps, mode as "run" | "from" | "resume", fp, prior, arg)
  if (!plan.ok) { console.error(`[guard:resume] refused: ${plan.reason}`); console.log(verdictLine(plan.code, mode, null, false)); return plan.code }
  const state: ResumeState = plan.fresh || !prior ? { version: 1, ...fp, steps: [] } : prior
  console.log(`[guard:resume] ${steps.length - plan.start} of ${steps.length} steps, ${plan.why}`)
  const r = runSteps(steps, plan.start, (key) => {
    const x = spawnSync("npm", ["run", key], { stdio: "inherit", shell: process.platform === "win32" })
    if (x.error) console.error(`[guard:resume] could not start \`npm run ${key}\`: ${x.error.message}`)
    return x.error ? 1 : x.status ?? 1 // killed by a signal: no status — a failure
  }, (rec) => { state.steps.push(rec); writeState(p, state) })
  const s = summarize(steps, state, fp)
  console.log(`[guard:resume] ran ${r.ran}; record: ${s.passed} of ${steps.length} passed, ${s.missing} not run`)
  console.log(verdictLine(r.exit, steps[plan.start], r.failedStep, s.complete))
  return r.exit
}

if (/guard-chain-resume\.ts$/.test(process.argv[1] ?? "")) process.exit(main(process.argv.slice(2)))
