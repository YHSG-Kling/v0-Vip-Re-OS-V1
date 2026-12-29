#!/usr/bin/env tsx
/**
 * scripts/wave159-y11-guard.ts — WAVE 159, round Y, lane Y11 (gate G159-N27).
 *
 *   N27 — the OS coverage ledger counts a capability WORKING only when every link of it is named, and it does not count one
 *        whose workflow is UNASSIGNED (no registered accountable manager) or whose follow-up is a DEAD END (an audit-only event
 *        that names a left obligation — failed / stalled / refused / exhausted / blocked / expired — and whose emitting function
 *        tells no one, escalates nothing and retries nothing: addendum §5, "an observation-only outcome must not leave an
 *        obligation unattended").
 *
 * It drives the LEDGER'S OWN classifier — scripts/os-coverage-ledger.ts `finish` / `stateOf` / `classify` / `groupOf` /
 * `observationVerdict` / `attendingToken` / `recoverySurvivors` / `recoveryBinding` / `staffDoorSection5Owner` — on IN-MEMORY
 * fixtures (a draft built from emptyFacts(), a source string through views()/topLevelFns()). A source scan only SUPPLEMENTS: it
 * reads STRIPPED source (scripts/strip-comments.ts — a tombstone is not a call site) and carries a positive control.
 *
 *   POSITIVE  a fully wired fixture (trigger, worker, owner, decision, evidence, readback, schema all named) is `working`.
 *   NEGATIVE  an UNASSIGNED workflow (owner null, or a manager key the registry does not hold) is not `working`;
 *             a DEAD-END follow-up (obligation-shaped audit-only event, nobody attended) is an EXECUTABLE_GAP in G15 and not `working`;
 *             the same event attended is closed; a fact is a closed record.
 *   RECOVERY  the cron_manager retry / dead-letter survivor binds only when EVERY link verifies; remove one and nothing is bound.
 *
 * RED AT BASE: W159Y11_ROOT=<base tree> imports THAT tree's ledger — it exports none of the Y11 rules, so every ledger-driven
 * check fails, and its emitters (scraping, voice-clone training) attend nothing. GREEN on the lane's tree.
 * Never writes inside the repo. Ends with `N passed, M failed`, WAVE159_Y11_PASS / WAVE159_Y11_FAIL, then BLIND SPOTS.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { stripComments, blankComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159Y11_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** stripped source: comments blanked first, then string literals — a tombstone or a fixture string is not a call site */
const code = (f: string) => blankStrings(stripComments(raw(f)))
const callsIn = (src: string, name: string) => (src.match(new RegExp(`\\b${name}\\s*\\(`, "g")) ?? []).length

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type L = any

async function main() {
  // ── load the ledger of THE TREE UNDER TEST (the base tree lacks the Y11 exports, which is the red) ──
  let L: L = null, loadErr = ""
  try { L = await import(pathToFileURL(join(ROOT, "scripts/os-coverage-ledger.ts")).href) } catch (e) { loadErr = String((e as Error)?.message ?? e).slice(0, 300) }
  const need = ["finish", "emptyFacts", "stateOf", "classify", "groupOf", "census", "observationVerdict", "attendingToken", "recoverySurvivors", "recoveryBinding", "staffDoorSection5Owner", "views", "topLevelFns"]
  const missingExports = L ? need.filter((k) => typeof L[k] !== "function") : need
  section("0 — the ledger under test exports the N27 rules")
  check(`the ledger of ${ROOT === process.cwd() ? "this tree" : ROOT} loads and exports every rule this guard drives`, !!L && missingExports.length === 0, loadErr || `missing exports: ${missingExports.join(", ")}`)
  const ok = !!L && missingExports.length === 0

  if (ok) {
    // census() initialises the registries finish() reads (MANAGER_KEYS, TABLE_MANAGER); planted-only mode reads no repo file
    await L.census([], [], true)
    const FX = "app/actions/__y11_fixture__.ts"
    const draft = (over: Record<string, unknown>, mut?: (f: ReturnType<typeof L.emptyFacts>) => void) => {
      const f = L.emptyFacts()
      f.writes.set("transactions", `${FX}:5`); f.evidence.push({ token: "withActionLedger", at: `${FX}:5` }); f.gates.push({ token: "authority:requireCallerTenant", at: `${FX}:4` })
      mut?.(f)
      return L.finish({ id: "y11:fixture", kind: "server_action", entry: `${FX}:3`, action: "plantedCapability", source_event: "planted", trigger: "planted caller", worker: "planted worker", owner: "deal_coordinator", facts: f, ...over })
    }

    section("1 — POSITIVE: a fully wired fixture capability is working, every link named")
    const good = draft({})
    check("the fully wired fixture is `working` with nothing missing", good.state === "working" && good.missing.length === 0, [good.state, good.missing])
    check("…and every link is NAMED, not blank: trigger, worker, owner, decision, evidence, readback",
      !!good.trigger && !!good.worker && good.registered_manager === "deal_coordinator" && !String(good.decision_owner).startsWith("unresolved") && !String(good.evidence).startsWith("unresolved") && !String(good.readback).startsWith("unresolved"),
      { trigger: good.trigger, worker: good.worker, owner: good.registered_manager, decision: good.decision_owner, evidence: good.evidence, readback: good.readback })

    section("2 — NEGATIVE: an UNASSIGNED workflow is detected and not counted working (positive control: section 1, the same draft with an owner)")
    const noOwner = draft({ owner: null })
    check("owner null: the row is missing `owner` and is NOT working", noOwner.missing.includes("owner") && noOwner.state !== "working", [noOwner.state, noOwner.missing])
    const ghost = draft({ owner: "__y11_no_such_manager__" })
    check("a manager key the registry does not hold is not an owner either (the census never invents one): missing `owner`, NOT working", ghost.missing.includes("owner") && ghost.state !== "working", [ghost.state, ghost.missing])
    check("only the owner differs between the working fixture and the unassigned one (the control is the same draft)", good.state === "working" && noOwner.missing.length === 1 && noOwner.missing[0] === "owner", [good.missing, noOwner.missing])
    const noTrigger = draft({ trigger: null })
    check("a workflow nothing triggers is `missing`, never working", noTrigger.state === "missing" && noTrigger.missing.includes("trigger"), [noTrigger.state, noTrigger.missing])
    check("§5 staff-door rule never invents an owner: an unmapped platform door stays unassigned (null), a mapped one names its §5 row, and a data-licence door names the owner's own ruling (OI-Y11-1, 2026-12-11)",
      L.staffDoorSection5Owner("app/actions/superadmin/platform-announcements.ts", "postPlatformAnnouncementAction") === null
      && L.staffDoorSection5Owner("app/actions/scrape-social-media.ts", "listRedditPlatformLicenses") === null
      && L.staffDoorSection5Owner("app/actions/scrape-social-media.ts", "recordRedditPlatformLicense")?.owner === "data_steward"
      && /OI-Y11-1/.test(L.staffDoorSection5Owner("app/actions/scrape-social-media.ts", "recordRedditPlatformLicense")?.why ?? "")
      && L.staffDoorSection5Owner("app/actions/superadmin/ai-ops.ts", "replaySignalAction")?.owner === "cron_manager"
      && L.staffDoorSection5Owner("app/actions/admin/create-subscriber.ts", "retrySubscriberInvite")?.owner === "platform_sentinel")

    section("3 — NEGATIVE: a DEAD-END follow-up is detected and not counted working (positive control: the same event attended, and a fact)")
    const FXO = "lib/__y11_obs_fixture__.ts"
    const attend = (src: string, name: string) => {
      const v = L.views(FXO, src); const fn = L.topLevelFns(v).find((f: { name: string }) => f.name === name)
      // the blankStrings view for call tokens, the comment-blanked view for table writes — exactly as census() hands them over
      return L.attendingToken(v.ids.slice(fn.start, fn.end), blankComments(src).slice(fn.start, fn.end), FXO, () => 1)
    }
    const src = [
      `export async function deadEnd(id: string) { await emitKernelEvent({ event: KernelEvent.PLANTED_FAILED, entityId: id, auditOnly: true }) }`,
      `export async function attended(id: string) { await emitKernelEvent({ event: KernelEvent.PLANTED_FAILED, entityId: id, auditOnly: true }); await notifyBrokerageAdmins(svc, b, {}) }`,
      `// TOMBSTONE: this used to notifyBrokerageAdmins( — a comment is not a call`,
      `export async function wordsOnly(id: string) { const s = "notifyBrokerageAdmins( escalate("; await emitKernelEvent({ event: KernelEvent.PLANTED_FAILED, entityId: id, auditOnly: true }) }`,
    ].join("\n")
    const aDead = attend(src, "deadEnd"), aTold = attend(src, "attended"), aWords = attend(src, "wordsOnly")
    check("the emit door is not an attending call: a function that only emits the failure attends nothing (dead end)", aDead === null, aDead)
    check("POSITIVE CONTROL: the same function that also notifies a brokerage admin IS attended — the finder still recognises the attending call", !!aTold && aTold.startsWith("notifyBrokerageAdmins"), aTold)
    check("a tombstone comment and a string literal that name notify / escalate are not a call site (strip before you scan)", aWords === null, aWords)
    const vDead = L.observationVerdict("planted_run_failed", aDead), vTold = L.observationVerdict("planted_run_failed", aTold), vFact = L.observationVerdict("planted_run_completed", null)
    check("verdicts: obligation-shaped + unattended is UNATTENDED — attended is closed — a fact is a closed record", vDead.verdict === "UNATTENDED" && vTold.verdict === "attended" && vFact.verdict === "fact", [vDead.verdict, vTold.verdict, vFact.verdict])
    check("a DECISION (rejected / cancelled / gated) is a fact — the chooser already knows — not an obligation", ["script_rejected", "brokerage_transfer_cancelled", "raw_record_viability_gated"].every((e) => L.observationVerdict(e, null).verdict === "fact"))
    const evDraft = (obs: string) => L.finish({ id: `y11:event:${obs}`, kind: "kernel_event", entry: `${FXO}:1`, action: "planted_run_failed", source_event: "planted_run_failed", trigger: `${FXO}:1`, worker: null, owner: "deal_coordinator", facts: L.emptyFacts(), auditOnlyEmits: true, observation: obs })
    const dead = evDraft("UNATTENDED"), closed = evDraft("attended"), fact = evDraft("fact")
    const ci = (r: { missing: string[]; state: string; observation?: string }) => L.classify({ id: "fx", kind: "kernel_event", state: r.state, missing: r.missing, consequential: false, worker: false, effects: { writes: [], egress: [], spend: null }, auditOnlyEmits: true, observation: r.observation })?.c ?? null
    check("the dead-end follow-up is NOT working (no consumer) and the ledger classifies it an EXECUTABLE_GAP", dead.state !== "working" && ci({ missing: dead.missing, state: dead.state, observation: "UNATTENDED" }) === "EXECUTABLE_GAP", [dead.state, dead.missing])
    check("POSITIVE CONTROL: the attended and the fact version of the same event stay a closed DECLARATIVE_READ_ONLY record, never an executable gap",
      ci({ missing: closed.missing, state: closed.state, observation: "attended" }) === "DECLARATIVE_READ_ONLY" && ci({ missing: fact.missing, state: fact.state, observation: "fact" }) === "DECLARATIVE_READ_ONLY")
    const grp = L.groupOf ? L.groupOf({ ...dead, classification: "EXECUTABLE_GAP", trigger_kind: "kernel_event", observation: "UNATTENDED", missing: ["worker"] }) : null
    check("the dead end lands in its own root-cause group (G15) — it is not swallowed by a wildcard", grp === "G15-observation-unattended", grp)

    section("4 — RECOVERY BY RULE: the cron_manager retry / dead-letter survivor binds only when every link verifies")
    const files: Record<string, string> = {
      "lib/kernel/signal-reaper.ts": "export async function reapStuckManagerSignals() { if (shouldAutoReplaySignal({})) {} }", "lib/kernel/signal-reaper-policy.ts": "export function shouldAutoReplaySignal() {}",
      "lib/intelligence/reaper-net.ts": "run: reapStuckManagerSignals", "app/api/cron/manager-signals/route.ts": "await runReaperNet(b)", "lib/kernel/manager-registry.ts": 'signal_dead_letter_retry: { manager: "cron_manager", proof: "x" }',
    }
    const rd = (m: Record<string, string>) => (f: string) => (Object.prototype.hasOwnProperty.call(m, f) ? m[f] : null)
    const cron = ["/api/cron/manager-signals"]
    const sv = L.recoverySurvivors(rd(files), cron)
    check("POSITIVE CONTROL: with every link (reaper, policy call, reaper-net entry, scheduled cron, registry naming cron_manager) the survivor is returned", sv.length === 1 && sv[0].kind === "manager_signal", sv)
    const broken = Object.keys(files).map((k) => { const m = { ...files }; delete m[k]; return L.recoverySurvivors(rd(m), cron).length })
    check("NEGATIVE: remove ANY ONE link and nothing is bound (a survivor that does not verify binds nothing)", broken.every((n) => n === 0) && L.recoverySurvivors(rd(files), []).length === 0, broken)
    const rr = (k: string, o: Record<string, unknown> = {}) => ({ consequential: true, trigger_kind: k, failure_handling: "unresolved: no retry", ...o })
    check("bound: a consequential manager_signal row with no recovery of its own — NOT bound: a kind with no survivor (kernel_event), a row with its own retry, a read-only row, a server action",
      !!L.recoveryBinding(rr("manager_signal"), sv) && L.recoveryBinding(rr("kernel_event"), sv) === null && L.recoveryBinding(rr("manager_signal", { failure_handling: "retryX @ f:1" }), sv) === null
      && L.recoveryBinding(rr("manager_signal", { consequential: false }), sv) === null && L.recoveryBinding(rr("server_action"), sv) === null)

    section("5 — the round-Y emitters attend what they record (stripped source; a supplement to sections 1-4)")
  } else {
    section("1-4 — the ledger-driven checks (cannot run: this tree's ledger does not export the N27 rules)")
    check("POSITIVE: a fully wired fixture capability is working, every link named", false, "no ledger rule to drive")
    check("NEGATIVE: an UNASSIGNED workflow is detected and not counted working", false, "no ledger rule to drive")
    check("NEGATIVE: a DEAD-END follow-up is detected and not counted working", false, "no ledger rule to drive")
    check("RECOVERY: the cron_manager survivor binds only when every link verifies", false, "no ledger rule to drive")
    section("5 — the round-Y emitters attend what they record (stripped source)")
  }

  // ── 5. source supplement — the finder's own positive control first ──
  const ctl = blankStrings(stripComments(`// notifyBrokerageAdmins( in a comment\nconst s = "notifyBrokerageAdmins("\nawait notifyBrokerageAdmins(svc, b, {})\n`))
  check("POSITIVE CONTROL of the scan: of three mentions (comment, string, call) exactly the call is counted", callsIn(ctl, "notifyBrokerageAdmins") === 1, callsIn(ctl, "notifyBrokerageAdmins"))
  const scraping = code("lib/kernel/scraping.ts"), voice = code("lib/voice/voice-clone-training.ts")
  check("lib/kernel/scraping.ts attends a failed source run and an exhausted budget (two notifyBrokerageAdmins calls beside the two events)", callsIn(scraping, "notifyBrokerageAdmins") >= 2, callsIn(scraping, "notifyBrokerageAdmins"))
  check("lib/voice/voice-clone-training.ts attends a failed training job (notifyBrokerageAdmins beside VOICE_CLONE_TRAINING_FAILED)", callsIn(voice, "notifyBrokerageAdmins") >= 1, callsIn(voice, "notifyBrokerageAdmins"))
  const reddit = code("app/actions/scrape-social-media.ts"), email = code("app/actions/email-campaigns.ts")
  check("the Reddit licence and the standing email policy each have a READER (the receipt is read by someone, not only written)", callsIn(reddit, "loadRedditLicenseState") >= 1 && /export\s+async\s+function\s+listRedditPlatformLicenses\b/.test(reddit) && /export\s+async\s+function\s+listStandingEmailAutomationPolicies\b/.test(email))
  const learn = code("app/actions/learning-modules.ts"), mentor = code("app/actions/onboarding/mentor-session.ts")
  check("the knowledge-draft / share-withdraw doors and the coaching doors leave a ledger receipt (ledgerSessionAction)", callsIn(learn, "ledgerSessionAction") >= 2 && callsIn(mentor, "ledgerSessionAction") >= 2, [callsIn(learn, "ledgerSessionAction"), callsIn(mentor, "ledgerSessionAction")])

  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  console.log("\nBLIND SPOTS: the ledger-driven checks use in-memory drafts and source strings — they prove the RULES (a wired fixture counts, an unassigned or dead-end one does not), not that every real row is wired; the live census (npm run test:os-coverage-ledger) judges the real rows. The scan in section 5 reads six files; a new emitter in another file is judged by the ledger's observation rule, not by this list. No retry path exists for kernel-event fan-out failures (emitKernelEvent logs and returns fanOutOk=false): the ledger COUNTS those rows unbound, it does not hide them.")
  if (failed) { console.log("FAILURES:\n  - " + fails.join("\n  - ")); console.log("WAVE159_Y11_FAIL"); process.exit(1) }
  console.log("WAVE159_Y11_PASS")
}
main().catch((e) => { console.error(e); console.log("WAVE159_Y11_FAIL"); process.exit(1) })
