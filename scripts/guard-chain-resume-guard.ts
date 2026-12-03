#!/usr/bin/env tsx
/**
 * scripts/guard-chain-resume-guard.ts — holds scripts/guard-chain-resume.ts (W157 §9 #18, lane 158M) to its contract.
 * Prints WAVE158_GUARD_CHAIN_RESUME_PASS. Runs no guard step: every exec is injected. Reads `GCR_ROOT || cwd`.
 *
 *   · the steps come from package.json `scripts.guard` through chainSteps — the runner imports it and holds no step list;
 *   · run / from <step> / resume start where they say; an unknown or repeated step name is refused;
 *   · resume is refused when HEAD, the chain or the tree changed (positive control: same inputs → allowed);
 *   · a run stops at the first non-zero exit, records every attempted step, and a throwing exec is a failure;
 *   · complete=true only when every step of the CURRENT chain has a latest exit 0 under the same fingerprint;
 *   · the verdict line is GUARD_RESUME_EXIT, never GUARD_EXIT; the runner writes neither package.json nor .github/.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { blankStrings, stripComments } from "./strip-comments"

export async function runGuardChainResumeChecks(root: string): Promise<{ pass: number; fail: number; lines: string[] }> {
  const lines: string[] = []
  let pass = 0, fail = 0
  const check = (label: string, ok: boolean, detail = "") => { if (ok) pass++; else fail++; lines.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`) }
  const file = join(root, "scripts/guard-chain-resume.ts")
  if (!existsSync(file)) { check("#18 scripts/guard-chain-resume.ts exists", false, "absent"); return { pass, fail, lines } }
  check("#18 scripts/guard-chain-resume.ts exists", true)
  const src = readFileSync(file, "utf8")
  const code = blankStrings(stripComments(src))
  check("#18 the runner imports chainSteps from guard-chain-shards (never a copy)", /import\s*\{[^}]*\bchainSteps\b[^}]*\}\s*from\s*"\.\/guard-chain-shards"/.test(src) && /chainSteps\(/.test(code))
  check("#18 the runner reads scripts.guard from package.json", /scripts\?\.guard/.test(code))
  check("#18 the runner holds no literal step list (no `test:` string literal)", !/"test:[\w:.-]+"/.test(stripComments(src)))
  check("#18 the runner never prints GUARD_EXIT= (only GUARD_RESUME_EXIT=)", !/(^|[^_])GUARD_EXIT=/.test(stripComments(src)) && /GUARD_RESUME_EXIT=/.test(src))
  check("#18 the runner writes neither package.json nor .github/", !/writeFileSync\([^)]*package\.json/.test(code) && !/\.github/.test(stripComments(src)))

  const m = await import(file) as typeof import("./guard-chain-resume")
  const steps = ["type-check", "test:a", "test:b", "test:c"]
  const fp = { head: "h1", chainFingerprint: m.chainFingerprint(steps), treeFingerprint: "t1" }
  const run = m.planRun(steps, "run", fp, null)
  check("#18 run starts at the first step", run.ok && run.start === 0 && run.fresh)
  const from = m.planRun(steps, "from", fp, null, "test:b")
  check("#18 from <step> starts at the NAMED step", from.ok && from.start === 2)
  check("#18 NEGATIVE: from an unknown step is refused", !m.planRun(steps, "from", fp, null, "test:nope").ok)
  check("#18 NEGATIVE: from a step the chain runs twice is refused", !m.planRun([...steps, "test:a"], "from", fp, null, "test:a").ok)
  const rec = (s: string, exit: number) => ({ step: s, exit, ms: 1, at: "x" })
  const state = { version: 1 as const, ...fp, steps: [rec("type-check", 0), rec("test:a", 0), rec("test:b", 3)] }
  const res = m.planRun(steps, "resume", fp, state)
  check("#18 resume restarts AT the failed step (positive control: same head/chain/tree)", res.ok && res.start === 2 && !res.fresh)
  check("#18 NEGATIVE: resume refused when HEAD moved", !m.planRun(steps, "resume", { ...fp, head: "h2" }, state).ok)
  check("#18 NEGATIVE: resume refused when the chain changed", !m.planRun([...steps, "test:d"], "resume", { ...fp, chainFingerprint: m.chainFingerprint([...steps, "test:d"]) }, state).ok)
  check("#18 NEGATIVE: resume refused when the tree changed", !m.planRun(steps, "resume", { ...fp, treeFingerprint: "t2" }, state).ok)
  check("#18 NEGATIVE: resume with no record is refused", !m.planRun(steps, "resume", fp, null).ok)

  const seen: string[] = []
  const recorded: Array<{ step: string; exit: number }> = []
  const r1 = m.runSteps(steps, 0, (s) => { seen.push(s); return s === "test:b" ? 7 : 0 }, (r) => recorded.push(r))
  check("#18 a run stops at the first non-zero exit and records every attempted step", r1.exit === 7 && r1.failedStep === "test:b" && seen.join() === "type-check,test:a,test:b" && recorded.map((x) => `${x.step}:${x.exit}`).join() === "type-check:0,test:a:0,test:b:7")
  const r2 = m.runSteps(steps, 3, () => { throw new Error("spawn failed") }, () => {})
  check("#18 NEGATIVE: an exec that throws is a failure, never a pass", r2.exit !== 0 && r2.failedStep === "test:c")

  const partial = m.summarize(steps, state, fp)
  check("#18 a partial record is NOT complete", !partial.complete && partial.passed === 2 && partial.failed[0] === "test:b" && partial.missing === 1)
  const whole = { ...state, steps: [...state.steps, rec("test:b", 0), rec("test:c", 0)] }
  check("#18 complete=true when every step's LATEST exit is 0 under the same fingerprint", m.summarize(steps, whole, fp).complete)
  check("#18 NEGATIVE: the same record under a changed tree is stale, not complete", !m.summarize(steps, whole, { ...fp, treeFingerprint: "t9" }).complete)
  check("#18 NEGATIVE: a step added to the chain makes the record incomplete", !m.summarize([...steps, "test:d"], whole, { ...fp, chainFingerprint: m.chainFingerprint([...steps, "test:d"]) }).complete)
  check("#18 the verdict line is GUARD_RESUME_EXIT", m.verdictLine(0, "type-check", null, true) === "GUARD_RESUME_EXIT=0 from=type-check complete=true")

  // The REAL chain parses through the runner's own loader (it is the chain, not a fixture).
  let real: string[] = []
  try { real = m.loadChain(root) } catch (e) { lines.push(`  loadChain: ${(e as Error).message}`) }
  check("#18 the runner loads the REAL scripts.guard chain (> 500 steps, starts at type-check)", real.length > 500 && real[0] === "type-check", `${real.length} steps`)
  return { pass, fail, lines }
}

if (/guard-chain-resume-guard\.ts$/.test(process.argv[1] ?? "")) {
  runGuardChainResumeChecks(process.env.GCR_ROOT || process.cwd()).then(({ pass, fail, lines }) => {
    for (const l of lines) console.log(l)
    console.log(`\n${pass} passed, ${fail} failed`)
    if (fail === 0) console.log("WAVE158_GUARD_CHAIN_RESUME_PASS")
    process.exit(fail === 0 ? 0 : 1)
  }).catch((e) => { console.error(e); process.exit(1) })
}
