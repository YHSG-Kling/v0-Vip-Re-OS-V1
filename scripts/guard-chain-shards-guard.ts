#!/usr/bin/env tsx
/**
 * scripts/guard-chain-shards-guard.ts   (npm run test:guard-chain-shards)
 * ─────────────────────────────────────────────────────────────────────────────
 * CI RUNS THE GUARD CHAIN AS TWO HALVES — THIS HOLDS THEM TO BEING THE WHOLE CHAIN, ONCE.
 *
 * The split is defined in scripts/guard-chain-shards.ts (read its header for the measurement that forced it). It is
 * only safe while four things stay true, and each is derived here from package.json, that module and the workflow
 * file — nothing is retyped:
 *
 *   1. GRAMMAR    every part of `scripts.guard` is `npm run <key>` and the only joiner is `&&`. That is what makes
 *                 "run the steps one at a time and stop at the first failure" the same thing as running the chain.
 *   2. PARTITION  the halves, laid end to end, ARE the chain: every step in exactly one half, in the chain's order.
 *   3. WORKFLOWS  every file under .github/workflows is read. No job anywhere runs the whole chain in one step. The
 *                 two workflows that run it — `guards` on every push and pull request, `e2e` on main every night —
 *                 each run exactly the halves the module defines, through the one runner. In `guards` the compliance
 *                 guards still run once, after the last half. In `e2e` the halves carry the database credentials, so
 *                 they wait for the live flows and never run side by side: one live database, one job in it at a time.
 *   4. VERDICTS   each of those workflows has one verdict job that is green only when every half succeeded. Its own
 *                 shell script is executed here with each result GitHub can hand it: only `success` exits 0. In
 *                 `guards` it keeps the name the single job had, `egress-guards`.
 *
 * The runner is also DRIVEN: a throwaway package with a four-step chain is run through the real CLI, half by half,
 * and with a failing step.
 *
 * BLIND SPOTS, stated:
 *  · This cannot prove from text that a step in the second half needs nothing a step in the first half left on disk.
 *    That was MEASURED instead (2026-11-26): the second half was run alone in a fresh depth-1 clone that had never run
 *    the first, and exited 0. A step that starts depending on an earlier one will show as a red second half in CI.
 *  · Balance is by measured TIME, which no file records. Step counts are printed below; the durations are printed by
 *    every CI run (`[guard:shard <name>] … steps ran in … min`). The boundary is a step name, so steps appended at
 *    the end grow the second half.
 *  · The nightly halves have not run yet. Their YAML is the shape the per-push halves proved in CI, and this guard
 *    holds the two to the same rules, but the first scheduled or manually dispatched `e2e` run is the first evidence
 *    of how long a half takes WITH its live layers. If one approaches 60 minutes, add a third shard.
 */
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parse as parseYaml } from "yaml"
import { GUARD_SHARDS, chainSteps, shardPlan, type GuardShard } from "./guard-chain-shards"

const ROOT = process.cwd()
let passed = 0
let failed = 0
const check = (label: string, ok: boolean, detail?: unknown): void => {
  if (ok) { passed++; console.log(`  ✓ ${label}`) } else { failed++; console.log(`  ✗ ${label}${detail === undefined ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`) }
}
const throws = (fn: () => unknown): string | null => { try { fn(); return null } catch (e) { return e instanceof Error ? e.message : String(e) } }
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }
const chain = pkg.scripts.guard ?? ""

console.log("\n[1 · the chain's grammar: every part is `npm run <key>`, joined only by &&]")
const grammarError = throws(() => chainSteps(chain))
const steps = grammarError ? [] : chainSteps(chain)
check(`the chain parses: ${steps.length} steps, each \`npm run <key>\``, grammarError === null && steps.length > 500, grammarError ?? steps.length)
check("no step is in the chain twice (a repeated step would make 'exactly once' unprovable)", new Set(steps).size === steps.length, steps.filter((s, i) => steps.indexOf(s) !== i).slice(0, 5))
check("every step is a script package.json defines", steps.every((s) => typeof pkg.scripts[s] === "string"), steps.filter((s) => typeof pkg.scripts[s] !== "string").slice(0, 5))
check("the chain still starts with the type-check", steps[0] === "type-check", steps[0])
check("POSITIVE CONTROL: `&&` written without spaces is still one joiner (the real chain has such joins)", same(chainSteps("npm run a &&npm run b&& npm run c"), ["a", "b", "c"]))
for (const [what, bad] of [
  ["a `;` (runs the next step even when one failed)", "npm run a; npm run b"],
  ["a `||`", "npm run a || npm run b"],
  ["a lone `&` (runs steps side by side)", "npm run a & npm run b"],
  ["a pipe", "npm run a | npm run b"],
  ["a command that is not `npm run <key>`", "npm run a && tsc --noEmit && npm run b"],
  ["an environment prefix", "npm run a && FOO=1 npm run b"],
  ["an empty part", "npm run a && && npm run b"],
] as const) check(`NEGATIVE CONTROL: a chain with ${what} is refused, not run as something else`, throws(() => chainSteps(bad)) !== null)

console.log("\n[2 · the halves are a partition of the chain]")
const planError = throws(() => shardPlan(steps))
const plan = planError ? [] : shardPlan(steps)
check(`the plan resolves: ${plan.map((p) => `${p.name} ${p.steps.length} steps`).join(" + ")} = ${steps.length}`, planError === null && plan.length === GUARD_SHARDS.length, planError ?? plan.length)
check("laid end to end, the halves ARE the chain (every step in exactly one half, in the chain's order)", same(plan.flatMap((p) => p.steps), steps))
check("no half is empty", plan.length > 0 && plan.every((p) => p.steps.length > 0))
check("the first half starts at the type-check, and every later half at the step its definition names",
  plan.length > 0 && plan.every((p, i) => p.steps[0] === (i === 0 ? steps[0] : GUARD_SHARDS[i].startsAt)), plan.map((p) => p.steps[0]))
check("there are at least two halves (one shard is the single job this split replaced)", GUARD_SHARDS.length >= 2)
{
  const lost = plan.map((p, i) => (i === plan.length - 1 ? p.steps.slice(0, -1) : p.steps)).flat()
  const twice = [...plan.flatMap((p) => p.steps), steps[steps.length - 1]]
  check("NEGATIVE CONTROL: a plan that loses one step, or runs one twice, is not the chain", plan.length > 0 && !same(lost, steps) && !same(twice, steps))
  // WAS `steps[Math.floor(steps.length / 3)]`: a position pinned to a waypoint (CLAUDE.md §2). The chain grows below the last
  // boundary, so once it reached 3 × that boundary's index (1,224 steps, boundary `test:lead-magnet-creation` at 408, measured
  // 2026-12-25) the probe boundary landed ON the real one and the three-shard plan was refused as overlapping — red forever after,
  // with nothing wrong. The probe boundary is now derived from the real one: halfway into the half it would split.
  const lastBoundary = GUARD_SHARDS[GUARD_SHARDS.length - 1].startsAt
  const lastAt = lastBoundary === null ? -1 : steps.indexOf(lastBoundary)
  const mid = steps[Math.floor(lastAt / 2)]
  const three: GuardShard[] = [{ name: "a", startsAt: null }, { name: "b", startsAt: mid }, { name: "c", startsAt: lastBoundary }]
  const threeOk = lastAt > 1 && throws(() => shardPlan(steps, three)) === null && same(shardPlan(steps, three).flatMap((p) => p.steps), steps)
  check(`POSITIVE CONTROL: a third shard — the next lever when a half grows — still partitions the chain (probe boundary ${mid} at ${Math.floor(lastAt / 2)}, inside the first half that ends before ${lastBoundary} at ${lastAt})`, steps.length > 0 && threeOk)
  check("NEGATIVE CONTROL: the probe boundary placed ON the real last boundary is refused as an overlapping half (the shape that turned the old control red at 1,224 steps)",
    lastAt > 0 && throws(() => shardPlan(steps, [{ name: "a", startsAt: null }, { name: "b", startsAt: lastBoundary }, { name: "c", startsAt: lastBoundary }])) !== null)
  check("NEGATIVE CONTROL: a boundary that is not a step of the chain is refused (never 'one job runs everything, the other nothing')",
    throws(() => shardPlan(steps, [{ name: "a", startsAt: null }, { name: "b", startsAt: "test:no-such-step" }])) !== null)
  check("NEGATIVE CONTROL: a boundary the chain runs twice is refused", throws(() => shardPlan(["x", "y", "x"], [{ name: "a", startsAt: null }, { name: "b", startsAt: "x" }])) !== null)
  check("NEGATIVE CONTROL: boundaries out of chain order (an empty or overlapping half) are refused",
    throws(() => shardPlan(["x", "y", "z"], [{ name: "a", startsAt: null }, { name: "b", startsAt: "z" }, { name: "c", startsAt: "y" }])) !== null
    && throws(() => shardPlan(["x", "y", "z"], [{ name: "a", startsAt: null }, { name: "b", startsAt: "x" }])) !== null)
  check("NEGATIVE CONTROL: a first half that does not start at the chain's first step is refused", throws(() => shardPlan(["x", "y"], [{ name: "a", startsAt: "y" }])) !== null)
  check("NEGATIVE CONTROL: two halves with one name are refused", throws(() => shardPlan(["x", "y"], [{ name: "a", startsAt: null }, { name: "a", startsAt: "y" }])) !== null)
}

console.log("\n[3 · package.json: the one runner, and this proof is in the chain it proves]")
check("`guard:shard` is the one runner (tsx scripts/guard-chain-shards.ts run)", pkg.scripts["guard:shard"] === "tsx scripts/guard-chain-shards.ts run", pkg.scripts["guard:shard"])
check("`test:guard-chain-shards` runs this file and is a member of the chain (membership, never a position)",
  pkg.scripts["test:guard-chain-shards"] === "tsx scripts/guard-chain-shards-guard.ts" && steps.includes("test:guard-chain-shards"))
check("`guard` is still ONE chain in package.json (no second list of steps: no other script is a copy of a half)",
  Object.entries(pkg.scripts).filter(([k, v]) => k !== "guard" && (v.match(/npm run test:/g) ?? []).length > 100).length === 0,
  Object.entries(pkg.scripts).filter(([k, v]) => k !== "guard" && (v.match(/npm run test:/g) ?? []).length > 100).map(([k]) => k))

console.log("\n[4 · every workflow that runs the chain runs exactly these halves — and none runs it whole]")
interface Step { name?: string; run?: string; if?: string; uses?: string; with?: Record<string, unknown> }
interface Job { needs?: string[] | string; if?: string; name?: string; "timeout-minutes"?: number; env?: Record<string, string>; strategy?: { "fail-fast"?: boolean; "max-parallel"?: number; matrix?: { shard?: string[] } }; steps?: Step[] }
type Jobs = Record<string, Job>
const WORKFLOW_DIR = ".github/workflows"
/** The workflows that must run the chain: every push and pull request (guards), and main every night (e2e). */
const CHAIN_WORKFLOWS = ["e2e.yml", "guards.yml"]
const names = GUARD_SHARDS.map((s) => s.name)
const lastName = names[names.length - 1]
const RUN_HALF = "npm run guard:shard -- ${{ matrix.shard }}"
const OUTCOMES = ["success", "failure", "cancelled", "skipped", ""] as const
const runsOf = (j: Job | undefined): Step[] => (j?.steps ?? []).filter((s) => typeof s.run === "string")
const needsOf = (j: Job | undefined): string[] => (Array.isArray(j?.needs) ? j.needs : j?.needs ? [j.needs] : [])
const isHalfStep = (s: Step): boolean => (s.run ?? "").trim() === RUN_HALF
/** A step that runs the WHOLE chain: `npm run guard` on a line of its own (not guard:shard, not guard:compliance). */
const isWholeChainStep = (s: Step): boolean => /^\s*npm run guard\s*$/m.test(s.run ?? "")
const halvesOf = (jobs: Jobs): Array<[string, Job]> => Object.entries(jobs).filter(([, j]) => runsOf(j).some(isHalfStep))
const resultExpr = (jobId: string): string => `\${{ needs.${jobId}.result }}`
/** Run a verdict script the way the runner would, with GitHub's expression already substituted. */
const verdictExit = (script: string, expr: string, result: string): number | null => spawnSync("bash", ["-e", "-c", script.split(expr).join(result)], { encoding: "utf8" }).status
const failsClosed = (script: string, expr: string): boolean => {
  const exits = OUTCOMES.map((r) => verdictExit(script, expr, r))
  return script.includes(expr) && exits[0] === 0 && exits.slice(1).every((x) => typeof x === "number" && x !== 0)
}

/** What one workflow does with the chain, and every way it breaks the rules (the verdict's script is EXECUTED). */
function auditWorkflow(jobs: Jobs): { halves: string[]; problems: string[] } {
  const problems: string[] = []
  for (const [id, j] of Object.entries(jobs)) for (const st of runsOf(j).filter(isWholeChainStep)) problems.push(`job '${id}' runs the whole chain in one step ('${st.name ?? "npm run guard"}')`)
  const halves = halvesOf(jobs)
  for (const [id, j] of halves) {
    if (runsOf(j).filter(isHalfStep).length !== 1) problems.push(`'${id}' runs the half runner more than once`)
    if (!same(j.strategy?.matrix?.shard ?? [], names)) problems.push(`'${id}' matrix [${(j.strategy?.matrix?.shard ?? []).join(", ")}] is not the definition [${names.join(", ")}]`)
    if (j.strategy?.["fail-fast"] !== false) problems.push(`'${id}' lets one failing half cancel the other (fail-fast is not false)`)
    if (!(typeof j["timeout-minutes"] === "number" && j["timeout-minutes"] <= 60)) problems.push(`'${id}' timeout is ${j["timeout-minutes"] ?? "absent"} (a number no greater than 60: the lever is another shard)`)
    // FULL HISTORY (wave 157). A half runs test:wave157-l, whose W157-30 judges the owner sheet's CODE GREEN row against git: it diffs
    // the certified commit against the tree. The row is written in a later sheet-only commit, so a shallow checkout of that
    // commit does not hold the certified one, the rule refuses, and the half is red on a true row.
    const checkouts = (j.steps ?? []).filter((st) => /^actions\/checkout@/.test(st.uses ?? ""))
    if (checkouts.length !== 1 || checkouts[0].with?.["fetch-depth"] !== 0) problems.push(`'${id}' does not check out full history (${checkouts.length} checkout step(s), fetch-depth ${JSON.stringify(checkouts[0]?.with?.["fetch-depth"] ?? "absent")}): the chain's CODE GREEN rule cannot see the certified commit in a shallow clone`)
    const verdicts = Object.entries(jobs).filter(([vid, v]) => vid !== id && needsOf(v).includes(id) && runsOf(v).some((st) => (st.run ?? "").includes(resultExpr(id))))
    if (verdicts.length !== 1) problems.push(`'${id}' has ${verdicts.length} verdict jobs reading its combined result (exactly one must)`)
    for (const [vid, v] of verdicts) {
      if (!/\balways\(\)/.test(v.if ?? "")) problems.push(`verdict '${vid}' has no if: always() — GitHub would SKIP it when a half fails, and a skipped check is not a red one`)
      if (typeof v["timeout-minutes"] !== "number") problems.push(`verdict '${vid}' has no timeout`)
      const script = runsOf(v).find((st) => (st.run ?? "").includes(resultExpr(id)))?.run ?? ""
      if (!failsClosed(script, resultExpr(id))) problems.push(`verdict '${vid}' does not fail closed: executed, its script exits ${OUTCOMES.map((r) => `${r || "(empty)"}→${verdictExit(script, resultExpr(id), r)}`).join(" ")}`)
    }
  }
  return { halves: halves.map(([id]) => id), problems }
}

const envKey = (e: Record<string, string> | undefined): string => JSON.stringify(Object.entries(e ?? {}).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
/** The nightly's own rules: its halves share ONE live database with the flows job, so they never overlap it or each
 *  other, and they carry exactly the environment (credentials and heap) the chain had as that job's last step. */
function nightlyProblems(jobs: Jobs): string[] {
  const out: string[] = []
  const flows = Object.entries(jobs).filter(([, j]) => runsOf(j).some((st) => /\bnpm run test:e2e-flows\b/.test(st.run ?? "")))
  if (flows.length !== 1) out.push(`${flows.length} jobs run the live flows (exactly one expected)`)
  for (const [id, j] of halvesOf(jobs)) {
    if (j.strategy?.["max-parallel"] !== 1) out.push(`'${id}' halves may run side by side against the one live database (max-parallel is not 1)`)
    if (!flows.every(([fid]) => needsOf(j).includes(fid))) out.push(`'${id}' does not wait for the flows job`)
    if (flows[0] && envKey(j.env) !== envKey(flows[0][1].env)) out.push(`'${id}' environment differs from the flows job's (credentials or heap)`)
  }
  return out
}

const workflowFiles = existsSync(join(ROOT, WORKFLOW_DIR)) ? readdirSync(join(ROOT, WORKFLOW_DIR)).filter((f) => /\.ya?ml$/.test(f)).sort() : []
// The YAML parser reads each file: comments (which quote the old single-job command in prose) are not steps.
const workflows = workflowFiles.map((f) => { const jobs = ((parseYaml(readFileSync(join(ROOT, WORKFLOW_DIR, f), "utf8")) ?? {}) as { jobs?: Jobs }).jobs ?? {}; return { f, jobs, audit: auditWorkflow(jobs) } })
const withChain = workflows.filter((w) => w.audit.halves.length > 0)
check(`every workflow file is read (${workflowFiles.length}: ${workflowFiles.join(", ")})`, workflowFiles.length >= CHAIN_WORKFLOWS.length && workflows.every((w) => Object.keys(w.jobs).length > 0))
check("NO job in ANY workflow runs the whole chain in one step", workflows.every((w) => !w.audit.problems.some((p) => p.includes("whole chain"))), workflows.flatMap((w) => w.audit.problems.filter((p) => p.includes("whole chain")).map((p) => `${w.f}: ${p}`)))
check(`the workflows that run the chain are exactly the per-push one and the nightly one (${CHAIN_WORKFLOWS.join(", ")})`, same(withChain.map((w) => w.f), CHAIN_WORKFLOWS), withChain.map((w) => w.f))
for (const w of withChain) check(`${w.f}: one job runs the halves ('${w.audit.halves.join("', '")}') — matrix = the definition (${names.join(", ")}), fail-fast off, timeout ≤ 60, and exactly one verdict that waits for it, runs always and, EXECUTED with every result GitHub can hand it, exits 0 only for success`,
  w.audit.halves.length === 1 && w.audit.problems.length === 0, w.audit.problems)

const guardsJobs = workflows.find((w) => w.f === "guards.yml")?.jobs ?? {}
const half = halvesOf(guardsJobs)[0]?.[1]
const halfJobId = halvesOf(guardsJobs)[0]?.[0] ?? ""
check("guards.yml: the verdict keeps the name the single job had (`egress-guards`), so a required check by that name still means the whole chain",
  halfJobId !== "" && halfJobId !== "egress-guards" && needsOf(guardsJobs["egress-guards"]).includes(halfJobId))
const compliance = Object.values(guardsJobs).flatMap((j) => runsOf(j)).filter((st) => /\bnpm run guard:compliance\b/.test(st.run ?? ""))
check(`guards.yml: the compliance guards run exactly once, after the LAST half ('${lastName}')`,
  compliance.length === 1 && runsOf(half).includes(compliance[0]) && (compliance[0].if ?? "").replace(/\s+/g, "") === `\${{matrix.shard=='${lastName}'}}`
  && runsOf(half).findIndex((st) => st === compliance[0]) > runsOf(half).findIndex(isHalfStep), compliance.map((st) => st.if))

const nightlyJobs = workflows.find((w) => w.f === "e2e.yml")?.jobs ?? {}
const nightlyHalf = halvesOf(nightlyJobs)[0]?.[1]
const nightly = nightlyProblems(nightlyJobs)
check("e2e.yml (nightly, with the database credentials): the halves wait for the live flows, never run side by side (max-parallel: 1) and carry exactly the flows job's environment — one live database, one job in it at a time, as before the split",
  !!nightlyHalf && nightly.length === 0, nightly)
const heaps = [half?.env?.NODE_OPTIONS, nightlyHalf?.env?.NODE_OPTIONS, Object.values(nightlyJobs).find((j) => runsOf(j).some((st) => /\bnpm run test:e2e-flows\b/.test(st.run ?? "")))?.env?.NODE_OPTIONS]
check(`the heap cap is one value in every job that runs the chain or the type-check (${heaps[0] ?? "absent"})`, heaps.every((h) => typeof h === "string" && h === heaps[0] && /--max-old-space-size=\d+/.test(h)), heaps)

console.log("\n[5 · controls: the same audit, on workflows built to break each rule]")
{
  const VERDICT = (id: string): string => `R="${resultExpr(id)}"\nif [ "$R" = "success" ]; then exit 0; fi\nexit 1`
  const good = (over: Partial<Job> = {}, verdictOver: Partial<Job> = {}, script?: string): Jobs => ({
    halves: { "timeout-minutes": 60, strategy: { "fail-fast": false, matrix: { shard: [...names] } }, steps: [{ uses: "actions/checkout@v4", with: { "fetch-depth": 0 } }, { run: RUN_HALF }], ...over },
    verdict: { needs: ["halves"], if: "${{ always() }}", "timeout-minutes": 5, steps: [{ run: script ?? VERDICT("halves") }], ...verdictOver },
  })
  const bad = (jobs: Jobs, word: string): boolean => auditWorkflow(jobs).problems.some((p) => p.includes(word))
  check("POSITIVE CONTROL: a well-formed halves job with a fail-closed verdict has no problem", auditWorkflow(good()).problems.length === 0 && auditWorkflow(good()).halves.join() === "halves", auditWorkflow(good()).problems)
  check("NEGATIVE CONTROL: a job that still runs `npm run guard` — alone, or as one line of a longer script — is seen; `npm run guard:compliance` and the half runner are not mistaken for it",
    bad({ ...good(), old: { steps: [{ name: "Full guard chain", run: "npm run guard" }] } }, "whole chain") && bad({ ...good(), old: { steps: [{ run: "echo start\nnpm run guard\necho done" }] } }, "whole chain")
    && !bad({ ...good(), other: { steps: [{ run: "npm run guard:compliance" }, { run: "npm run guard:shard -- first" }] } }, "whole chain"))
  check("NEGATIVE CONTROL: a matrix that drops a half, adds one the definition does not have, or reorders them is seen",
    bad(good({ strategy: { "fail-fast": false, matrix: { shard: names.slice(0, -1) } } }), "is not the definition") && bad(good({ strategy: { "fail-fast": false, matrix: { shard: [...names, "third"] } } }), "is not the definition") && bad(good({ strategy: { "fail-fast": false, matrix: { shard: [...names].reverse() } } }), "is not the definition"))
  check("NEGATIVE CONTROL: fail-fast left on, a timeout raised past 60, and a missing timeout are each seen",
    bad(good({ strategy: { matrix: { shard: [...names] } } }), "fail-fast") && bad(good({ "timeout-minutes": 90 }), "timeout is 90") && bad(good({ "timeout-minutes": undefined }), "timeout is absent"))
  check("NEGATIVE CONTROL: a half that checks out SHALLOW (no fetch-depth, fetch-depth 1) or does not check out at all is seen — the chain's CODE GREEN rule could not see the certified commit",
    bad(good({ steps: [{ uses: "actions/checkout@v4" }, { run: RUN_HALF }] }), "full history") && bad(good({ steps: [{ uses: "actions/checkout@v4", with: { "fetch-depth": 1 } }, { run: RUN_HALF }] }), "full history")
    && bad(good({ steps: [{ run: RUN_HALF }] }), "full history") && !bad(good(), "full history"))
  check("NEGATIVE CONTROL: halves with NO verdict, and a verdict that does not wait for them, are seen", bad({ halves: good().halves }, "0 verdict jobs") && bad(good({}, { needs: [] }), "0 verdict jobs"))
  check("NEGATIVE CONTROL: a verdict without if: always() is seen (it would be skipped, not red, when a half fails)", bad(good({}, { if: undefined }), "no if: always()"))
  check("NEGATIVE CONTROL: a verdict that always exits 0, and one that treats `cancelled` as fine, are seen by executing them",
    bad(good({}, {}, `R="${resultExpr("halves")}"\necho "$R"\nexit 0`), "does not fail closed") && bad(good({}, {}, `R="${resultExpr("halves")}"\nif [ "$R" = "failure" ]; then exit 1; fi\nexit 0`), "does not fail closed"))
  const flowsEnv = { NODE_OPTIONS: "--max-old-space-size=14336", SUPABASE_URL: "${{ secrets.SUPABASE_URL }}" }
  const night = (over: Partial<Job> = {}): Jobs => ({ flows: { env: flowsEnv, steps: [{ run: "npm run test:e2e-flows" }] }, ...good({ needs: ["flows"], env: { ...flowsEnv }, strategy: { "fail-fast": false, "max-parallel": 1, matrix: { shard: [...names] } }, ...over }) })
  check("POSITIVE CONTROL (nightly): halves that wait for the flows, run one at a time and carry the flows' environment have no problem", nightlyProblems(night()).length === 0 && auditWorkflow(night()).problems.length === 0, nightlyProblems(night()))
  check("NEGATIVE CONTROL (nightly): halves that may run side by side, that do not wait for the flows, or that lost a credential or changed the heap are each seen",
    nightlyProblems(night({ strategy: { "fail-fast": false, matrix: { shard: [...names] } } })).some((p) => p.includes("side by side")) && nightlyProblems(night({ needs: [] })).some((p) => p.includes("does not wait"))
    && nightlyProblems(night({ env: { NODE_OPTIONS: flowsEnv.NODE_OPTIONS } })).some((p) => p.includes("environment differs")) && nightlyProblems(night({ env: { ...flowsEnv, NODE_OPTIONS: "--max-old-space-size=8192" } })).some((p) => p.includes("environment differs")))
}

console.log("\n[6 · the runner, driven: a throwaway four-step chain through the real CLI]")
{
  const boundary = GUARD_SHARDS[1]?.startsAt ?? ""
  const dir = mkdtempSync(join(tmpdir(), "guard-chain-shards-"))
  const mark = (k: string, code = 0) => `node -e "require('fs').appendFileSync('ran.log','${k}\\n');process.exit(${code})"`
  const writePkg = (codes: Record<string, number>) => writeFileSync(join(dir, "package.json"), JSON.stringify({
    name: "guard-chain-shards-fixture", version: "0.0.0", private: true,
    scripts: { guard: `npm run type-check && npm run test:a &&npm run ${boundary} && npm run test:b`, "type-check": mark("type-check", codes["type-check"] ?? 0), "test:a": mark("test:a", codes["test:a"] ?? 0), [boundary]: mark(boundary, codes[boundary] ?? 0), "test:b": mark("test:b", codes["test:b"] ?? 0) },
  }))
  const ran = (): string[] => (existsSync(join(dir, "ran.log")) ? readFileSync(join(dir, "ran.log"), "utf8").split("\n").filter(Boolean) : [])
  const drive = (shard: string) => { rmSync(join(dir, "ran.log"), { force: true }); const r = spawnSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "scripts/guard-chain-shards.ts"), "run", shard], { cwd: dir, encoding: "utf8" }); return { status: r.status, out: `${r.stdout}${r.stderr}`, ran: ran() } }
  try {
    writePkg({})
    const first = drive(names[0]), second = drive(names[1])
    check("the first half runs its steps and ONLY its steps, in order, and exits 0", first.status === 0 && same(first.ran, ["type-check", "test:a"]) && /^GUARD_SHARD_EXIT=0 shard=first$/m.test(first.out), { status: first.status, ran: first.ran, tail: first.out.slice(-160) })
    check("the second half starts at the boundary step, runs to the end, and exits 0", second.status === 0 && same(second.ran, [boundary, "test:b"]) && /^GUARD_SHARD_EXIT=0 shard=second$/m.test(second.out), { status: second.status, ran: second.ran })
    check("together the two runs ran every step of the chain exactly once", same([...first.ran, ...second.ran], chainSteps(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).scripts.guard)))
    check("each run prints how long its steps took (the numbers the next rebalance needs)", /steps ran in [\d.]+ min\. Slowest: /.test(first.out) && /steps ran in [\d.]+ min\. Slowest: /.test(second.out))
    writePkg({ "test:a": 3 })
    const red = drive(names[0])
    check("a failing step stops the half there with the step's own exit code — the next step does not run, and the last line names the step", red.status === 3 && same(red.ran, ["type-check", "test:a"]) && /^GUARD_SHARD_EXIT=3 shard=first failed_step=test:a$/m.test(red.out), { status: red.status, ran: red.ran })
    writePkg({ [boundary]: 1 })
    const red2 = drive(names[1])
    check("…and the same in the second half (its first step failing runs nothing after it)", red2.status === 1 && same(red2.ran, [boundary]), { status: red2.status, ran: red2.ran })
    writePkg({})
    const unknown = drive("third")
    check("an unknown half is refused with exit 2 and runs nothing (a typo in the matrix is a red job, not an empty green one)", unknown.status === 2 && unknown.ran.length === 0, { status: unknown.status, ran: unknown.ran })
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x", version: "0.0.0", scripts: { guard: `npm run type-check; npm run ${boundary}`, "type-check": mark("type-check"), [boundary]: mark(boundary) } }))
    const badGrammar = drive(names[0])
    check("a chain the grammar refuses runs nothing and exits non-zero", badGrammar.status !== 0 && badGrammar.ran.length === 0, { status: badGrammar.status, ran: badGrammar.ran })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

console.log(`\n  halves today: ${plan.map((p) => `${p.name} = ${p.steps.length} steps (${p.steps[0]} … ${p.steps[p.steps.length - 1]})`).join(" · ")}`)
console.log("  not checked here (blind spots): that the second half needs nothing the first left on disk (measured once, in a fresh clone); the time balance (printed by every CI run); how long a nightly half takes with its live layers (no nightly has run this shape yet).")
console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
if (failed > 0) { console.log("❌ GUARD_CHAIN_SHARDS_FAIL"); process.exit(1) }
console.log("✅ GUARD_CHAIN_SHARDS_PASS — the halves CI runs are the whole guard chain, each step once, and the verdict is green only when every half succeeded")
