#!/usr/bin/env tsx
/**
 * scripts/outcome-learning-simulator.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * OUTCOME LEARNING harness — the human's decisions tune the team.
 *
 * Pure (no DB needed — scoring is the contract):
 *   · only HUMAN decisions count: peer-review vetoes + team-play supersedes are
 *     machine actions and NEVER punish a manager
 *   · trusted until proven otherwise: small samples (< MIN_DECISIONS) gate nothing
 *   · a real sample below the threshold pauses INITIATIVE (idle-hands consults this)
 *
 * Run: npx tsx scripts/outcome-learning-simulator.ts  (npm run test:outcome-learning)
 */
import { scoreOutcomes, isManagerTrusted, summarizeRejectionFeedback, computeManagerOutcomes, computeManagerTrust, MIN_DECISIONS, TRUST_THRESHOLD, type DecidedProposal } from "../lib/kernel/outcome-learning"
import { runIdleHands } from "../lib/kernel/idle-hands"

let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; failures.push(name + (detail ? ` — ${detail}` : "")); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}

const human = (kind: string, ok: boolean): DecidedProposal => ({
  agent_kind: kind, status: ok ? "approved" : "rejected",
  approved_by: ok ? "user-1" : null, send_error: null,
})
const veto = (kind: string): DecidedProposal => ({
  agent_kind: kind, status: "rejected", approved_by: null,
  send_error: "vetoed by peer review (Campaign Orchestrator): relationship is WITHDRAWN",
})
const superseded = (kind: string): DecidedProposal => ({
  agent_kind: kind, status: "rejected", approved_by: null,
  send_error: "superseded by team play abc-123",
})

console.log("══════════════════════════════════════════════════")
console.log(" Outcome learning simulator")
console.log("══════════════════════════════════════════════════\n")

// Machine actions never count.
const machineHeavy = scoreOutcomes([
  ...Array.from({ length: 20 }, () => veto("sphere_of_influence")),
  ...Array.from({ length: 20 }, () => superseded("sphere_of_influence")),
  human("sphere_of_influence", true),
])
check("machine vetoes + supersedes EXCLUDED (1 human decision counted, not 41)",
  machineHeavy["sphere_of_influence"].decisions === 1 && machineHeavy["sphere_of_influence"].approvalRate === 1)
check("machine-heavy manager stays TRUSTED", isManagerTrusted(machineHeavy, "sphere_of_influence"))

// Small samples gate nothing.
const small = scoreOutcomes(Array.from({ length: MIN_DECISIONS - 1 }, () => human("ai_isa", false)))
check(`small sample (< ${MIN_DECISIONS}) gates nothing — trusted until proven otherwise`, isManagerTrusted(small, "ai_isa"))

// A real rejected sample pauses initiative.
const distrusted = scoreOutcomes([
  ...Array.from({ length: 3 }, () => human("campaign_orchestrator", true)),
  ...Array.from({ length: 12 }, () => human("campaign_orchestrator", false)),
])
check(`real sample below ${TRUST_THRESHOLD * 100}% approval → initiative PAUSED`,
  !isManagerTrusted(distrusted, "campaign_orchestrator") && distrusted["campaign_orchestrator"].approvalRate === 0.2)

// A healthy manager stays trusted; per-manager isolation.
const mixed = scoreOutcomes([
  ...Array.from({ length: 15 }, () => human("shopping_agent", true)),
  ...Array.from({ length: 12 }, () => human("campaign_orchestrator", false)),
])
check("healthy manager trusted while the rejected one is paused (per-manager isolation)",
  isManagerTrusted(mixed, "shopping_agent") && !isManagerTrusted(mixed, "campaign_orchestrator"))
check("rates are exact (15/15 approved = 1.0; 0/12 = 0.0)",
  mixed["shopping_agent"].approvalRate === 1 && mixed["campaign_orchestrator"].approvalRate === 0)

// DIRECTION, not just a score: the human's spoken reasons are summarized per manager.
const withReasons = summarizeRejectionFeedback([
  { agent_kind: "campaign_orchestrator", status: "rejected", approved_by: "u1", send_error: "agent feedback: too pushy" },
  { agent_kind: "campaign_orchestrator", status: "rejected", approved_by: "u1", send_error: "agent feedback: wrong tone" },
  veto("campaign_orchestrator"),
  { agent_kind: "sphere_of_influence", status: "rejected", approved_by: "u1", send_error: null },
  ...Array.from({ length: 5 }, (_, i) => ({ agent_kind: "campaign_orchestrator", status: "rejected", approved_by: "u1", send_error: `agent feedback: r${i}` })),
])
check("feedback: 'agent feedback:' reasons extracted per manager, capped at 3",
  withReasons["campaign_orchestrator"].length === 3 && withReasons["campaign_orchestrator"][0] === "too pushy")
check("feedback: machine vetoes + reasonless rejections never appear",
  !withReasons["campaign_orchestrator"].some((f) => f.includes("vetoed")) && !withReasons["sphere_of_influence"])
const fbScore = scoreOutcomes([
  { agent_kind: "ai_isa", status: "rejected", approved_by: "u1", send_error: "agent feedback: too long" },
])
check("a reasoned rejection still COUNTS as a human rejection in the score",
  fbScore["ai_isa"].rejected === 1)

// ── A REFUSED READ IS NOT AN EMPTY RECORD (wave 159 round QZ, integrator). supabase-js RESOLVES a refusal; reading `data ?? []`
//    made "could not read the rejection record" look like "no decisions yet", which isManagerTrusted reads as trusted. A fake
//    client answers every query; the table named in REFUSE answers { data: null, error } and every write is recorded.
function fakeClient(refuse: ReadonlySet<string>, rows: Record<string, unknown[]> = {}) {
  const writes: string[] = []
  const chain = (table: string, op = "select"): any => new Proxy(function () {}, {
    get(_t, k) {
      if (k === "then") {
        const result = refuse.has(table) ? { data: null, error: { message: `permission denied for table ${table}`, code: "42501" } }
          : { data: op === "single" || op === "maybeSingle" ? null : (rows[table] ?? []), error: null }
        return (res: (v: unknown) => unknown) => res(result)
      }
      return (..._a: unknown[]) => {
        if (k === "insert" || k === "update" || k === "upsert" || k === "delete") writes.push(`${String(k)} ${table}`)
        return chain(table, k === "single" || k === "maybeSingle" ? String(k) : op)
      }
    },
  })
  return { client: { from: (t: string) => chain(t) } as any, writes }
}
const ACM = new Set(["agent_client_messages"])

async function failClosedChecks() {
  const refused = fakeClient(ACM)
  const outcomesErr = await computeManagerOutcomes("b-1", refused.client).then(() => null, (e: Error) => e.message)
  check("FAIL CLOSED (red at base) — a refused outcome read throws; it never scores as an empty record",
    !!outcomesErr && /unreadable/.test(outcomesErr), String(outcomesErr))
  const trustErr = await computeManagerTrust("b-1", refused.client).then(() => null, (e: Error) => e.message)
  check("FAIL CLOSED (red at base) — a refused trust read throws, so the Command Center draws no trust card instead of \"no decisions\"",
    !!trustErr && /unreadable/.test(trustErr), String(trustErr))
  // POSITIVE CONTROL: the same fake, answering rows, scores them — the throw above is the refusal, not the fake.
  const rows = [...Array(MIN_DECISIONS)].map(() => human("ai_isa", false))
  const read = fakeClient(new Set(), { agent_client_messages: rows })
  const scored = await computeManagerOutcomes("b-1", read.client)
  check("POSITIVE CONTROL — the fake's rows are read and scored (a real rejection record pauses the manager)",
    scored["ai_isa"]?.decisions === MIN_DECISIONS && !isManagerTrusted(scored, "ai_isa"), JSON.stringify(scored["ai_isa"]))
  const run = await runIdleHands("b-1", {}, refused.client)
  const gated = ["campaign_orchestrator", "sphere_of_influence", "ai_isa"]
  check("FAIL CLOSED (red at base) — idle hands with an unreadable proposal record: no gated manager takes unasked work and nothing is written",
    gated.every((m) => run.skippedBusy.includes(m as any) || run.skippedUntrusted.includes(m as any)) && refused.writes.length === 0
      && run.socialDrafts + run.anniversaryNotes + run.reengagePredrafts + run.seasonalPlays === 0,
    JSON.stringify({ busy: run.skippedBusy, untrusted: run.skippedUntrusted, writes: refused.writes }))
}

async function finish() {
  await failClosedChecks()
  console.log("\n──────────────────────────────────────────────────")
  console.log(` RESULT: ${passed} passed, ${failed} failed`)
  if (failed > 0) { for (const f of failures) console.log(`   - ${f}`); process.exit(1) }
  console.log(" ✅ Outcome learning verified — human feedback, faithfully counted")
}
finish().catch((e) => { console.error(e); process.exit(1) })
