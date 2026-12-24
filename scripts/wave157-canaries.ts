#!/usr/bin/env tsx
/**
 * scripts/wave157-canaries.ts   (npm run test:wave157-canaries — a step of the guard chain AFTER every wave-157 lane guard)
 * ─────────────────────────────────────────────────────────────────────────────
 * THE WAVE-157 ACCEPTANCE LEDGER (wave 157, integrator). The owner asked for 69 named outcomes: the original thirty-five
 * (W157-01 … W157-35), the twenty added with the ratified decisions (W157-36 … W157-55) and the fourteen pre-listing funnel
 * demonstrations (F1 … F14). Each one is DRIVEN — real exported product code, an in-memory database, counted stubs for every
 * provider, model, payment, e-sign and send — by the guard of the lane that built it, and each of those guards is its own
 * step of the chain. A failing check there stops the chain.
 *
 * What nothing held until this file: that EVERY one of the 69 has a guard that names it, and that every wave-157 guard is
 * really in the chain. A lane can drop a check, rename an id, or ship a guard file nobody registered, and every other step
 * stays green. This file is that link:
 *
 *   §A  each acceptance id is named in at least one `check(...)` LABEL of every guard listed for it below — read from
 *       comment-blanked source (a tombstone or a comment naming W157-07 is not a check; CLAUDE.md §2);
 *   §B  each of those guards is a package.json script whose command runs that file, and a step of `scripts.guard`;
 *   §C  W157-55 — every `scripts/wave157-*-guard.ts` on disk is registered: a script key, a chain step, and a
 *       MAINTENANCE_DOMAINS row whose proof is that key and whose steward is a real manager. Negative: a guard that exists
 *       only as a file is reported;
 *   §D  this ledger is a LATER step than every wave-157 lane guard, so it is judged after each of them ran.
 *
 * WHAT THIS IS NOT. It runs no product code and proves no behaviour: "W157-07 passed" is proven by test:wave157-d exiting
 * 0, not here. A check label that names an id but tests something else is not seen (BLIND SPOTS). It is the ledger that
 * makes the 69 rows of the final report traceable to a step that ran.
 *
 * RED AT BASE: `WAVE157_ROOT=<the pre-wave tree> npx tsx scripts/wave157-canaries.ts` reads that tree instead. No wave-157
 * guard exists there, so every row is ABSENT AT BASE (reported as such, and the run fails).
 *
 * No date, no clock, no random value, no file written.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { blankComments } from "./strip-comments"
import { chainSteps } from "./guard-chain-shards"

const ROOT = process.env.WAVE157_ROOT || process.cwd()
const AT_BASE = !!process.env.WAVE157_ROOT

let pass = 0, fail = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) { pass++; console.log(`  ✓ ${label}`) } else { fail++; failures.push(label); console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

/** One acceptance row: the owner's own words, and the chain steps that must name it. */
interface Row { id: string; positive: string; negative: string; guards: string[] }
const g = (...lanes: string[]) => lanes.map((l) => `test:wave157-${l}`)

// The owner's table, verbatim in meaning (directive: W157-01..35 original, W157-36..55 added with the ratified decisions,
// F1..F14 the required pre-listing funnel demonstration). `guards` = the lane(s) that own the row.
const ACCEPTANCE: Row[] = [
  { id: "W157-01", positive: "Solo agent authorizes office helper to prepare a branded flyer", negative: "Helper edits a different agent's campaign or invents a new user type", guards: g("b") },
  { id: "W157-02", positive: "Brokerage marketing staff prepares for a selected agent", negative: "Staff sees unrelated office or team contacts, secrets or private commission", guards: g("b") },
  { id: "W157-03", positive: "Signed-off agent approver sees prepared piece with true identity", negative: "Old approval used after content changes; unauthorized TC approves spend", guards: g("b") },
  { id: "W157-04", positive: "Tenant enables Post to All, chooses specific authorized Pages", negative: "OFF setting or unsigned Page grants send anything to other seats", guards: g("c") },
  { id: "W157-05", positive: "Each opted-in publisher has correct voice and receipts", negative: "Unsupported personal Facebook profile auto-post or cross-tenant fanout", guards: g("c") },
  { id: "W157-06", positive: "Timed-out publish is reconciled once", negative: "Blind retry duplicates an already-live post", guards: g("c") },
  { id: "W157-07", positive: "A branded multipage book PDF opens and prints correctly", negative: "Only outline/script exists, yet UI says delivered", guards: g("d") },
  { id: "W157-08", positive: "Listing/educational deck PDF exists with true numbers and pages", negative: "Generic brochure renamed 'presentation'; invented CMA", guards: g("d") },
  { id: "W157-09", positive: "Public book includes tenant-unique QR with valid destination", negative: "Private deal info placed in public media, QR id reused across tenants", guards: g("d") },
  { id: "W157-10", positive: "Canceling brokerage sponsor offers eligible dependents conversion", negative: "New charge without opt-in; independent tenants' subscription cancelled", guards: g("e") },
  { id: "W157-11", positive: "A sponsored team converts under a permitted existing tier", negative: "Team inherits former brokerage-wide client lists or credentials", guards: g("e") },
  { id: "W157-12", positive: "Agent converts while closing and commission remain under correct controller", negative: "Deal disappears, both tenants edit same contract, or payments erase", guards: g("e") },
  { id: "W157-13", positive: "Team payer cancellation affects only its sponsored submembers", negative: "Other teams' seats are disabled or duplicate fees charged", guards: g("e") },
  { id: "W157-14", positive: "Direct brokerage commission payouts reconcile by payee", negative: "Team-paid intermediary agent accidentally marked paid twice", guards: g("f") },
  { id: "W157-15", positive: "Brokerage → team → agent payment graph traces two obligations", negative: "Team receipt misrepresents agent's personal payout", guards: g("f") },
  { id: "W157-16", positive: "Reversals and external check attestations preserve money truth", negative: "One unknown transfer is repeated as another payment", guards: g("f") },
  { id: "W157-17", positive: "D-ID integrated premium voice = one evidenced provider charge", negative: "Hypothetical standalone ElevenLabs charge entered too", guards: g("g") },
  { id: "W157-18", positive: "D-ID using independent external ElevenLabs key books actual calls", negative: "Voice clone used without permission, missing key silently ignored", guards: g("g") },
  { id: "W157-19", positive: "One verified external Contact activity triggers next useful action", negative: "Anonymous site visit or neighborhood permit becomes named buyer intent", guards: g("h") },
  { id: "W157-20", positive: "Grounded first-person public post enters raw data through one producer", negative: "Competitor post becomes a Raw Lead or direct unsolicited outreach", guards: g("h") },
  { id: "W157-21", positive: "Return visit from verified first-party identity links same one Contact", negative: "Household IP/email randomly picks the first person", guards: g("i") },
  { id: "W157-22", positive: "Opt-out and deletion close every person-derived activity edge", negative: "Visitor history or CRM outreach remains after required erasure", guards: g("i") },
  { id: "W157-23", positive: "Missing vendor license results in zero external person-match calls", negative: "A named outside vendor's code/token or uncontracted pixel enabled", guards: g("i") },
  { id: "W157-24", positive: "Arbiter resolves one realistic sponsor-cancellation conflict across managers", negative: "Stale grant lets marketing send, old tenant reads customer documents", guards: g("j") },
  { id: "W157-25", positive: "Video render failure triggers governed alternate if useful", negative: "Script marked sent or avatar clip used as a delivery channel", guards: g("j") },
  { id: "W157-26", positive: "Topic pool winner generates helpful fresh original content", negative: "Copying competitor caption, stale event or false engagement proof", guards: g("k") },
  { id: "W157-27", positive: "Provider economics checks cache, budget, right, freshness and tenant", negative: "Duplicate paid provider call or dormant provider in fallback", guards: g("k") },
  { id: "W157-28", positive: "Authenticated end-to-end tenant shape and role access pass", negative: "Agent sees Leads or team lead reads another team's Contacts", guards: g("l") },
  { id: "W157-29", positive: "Live owner policy readbacks are independently recorded after authorized action", negative: "Static SQL file or test claims SECURITY READBACK GREEN", guards: g("l") },
  { id: "W157-30", positive: "Full build, guard chain and CI certify exact pushed SHA", negative: "Old SHA CI or failing E2E reported as latest green", guards: g("l") },
  { id: "W157-31", positive: "Manual approved E2E is attributed to actual run/workflow and side effects", negative: "Pending run called complete; two credentialed halves overlap", guards: g("l") },
  { id: "W157-32", positive: "Held outbound message remains actionable and visible to approver", negative: "Unreviewed item ages out of view silently and never resolves", guards: g("r2") },
  { id: "W157-33", positive: "Parent payer reinstates after notice, memberships reconcile once", negative: "Duplicate seats, subscriptions, campaign sends or provider charges", guards: g("e") },
  { id: "W157-34", positive: "Earned pre-cancellation commission remains payable to rightful party", negative: "Payment custody rewritten by a subscription tier change", guards: g("e", "e-commission", "f") },
  { id: "W157-35", positive: "Client-facing PDF, newsletter or avatar decision is traceable in ROI", negative: "Draft counts as delivered lead or extrapolated conversation success", guards: g("d", "j") },
  { id: "W157-36", positive: "Assigned TC sends exactly agent-approved addendum revision to e-sign", negative: "TC sends before approval or after revision changes", guards: g("o1") },
  { id: "W157-37", positive: "Agent approves one precise packet and signers; provider receipt linked to deal", negative: "Another agent / tenant / revoked TC or altered signer set", guards: g("o1") },
  { id: "W157-38", positive: "Low-risk platform act receives deterministic approval and records actual result", negative: "Model grants itself staff privilege to rotate key", guards: g("o2") },
  { id: "W157-39", positive: "Redundant contact-note path retired only after CRM integration preserved", negative: "Old path's unique CRM sync disappears", guards: g("o3") },
  { id: "W157-40", positive: "Redundant listing scheduler merges appointment stage/date writers", negative: "Appointment created but listing stage/readers left stale", guards: g("o3") },
  { id: "W157-41", positive: "Provider gift mode set during onboarding and enforces spend", negative: "No vendor/cap → paid request refused", guards: g("n") },
  { id: "W157-42", positive: "Manual gift task appears when final walkthrough is scheduled", negative: "No duplicate task on repeated/rescheduled event", guards: g("n") },
  { id: "W157-43", positive: "Gift tasks align with Closing Steps and actual walk-through milestone", negative: "Cancelled deal still orders/marks gift sent", guards: g("n") },
  { id: "W157-44", positive: "Seller booking 8 days ahead launches one canonical pre-listing chain", negative: "Prospect without a listing row is silently omitted", guards: g("m1") },
  { id: "W157-45", positive: "Seller booking 3 days ahead uses authorized exception and condensed path", negative: "Seven content sends are all due now", guards: g("m1") },
  { id: "W157-46", positive: "One chapter reel in each eligible spaced seller email where playable", negative: "Script/render pending called delivered or wrong agent video", guards: g("m3") },
  { id: "W157-47", positive: "Full CMA for agent plus seller-safe CMA education in pre-appointment drip", negative: "Agent CMA overwritten with price-withheld version or seller price leakage", guards: g("m3") },
  { id: "W157-48", positive: "Print-ready presentation PDF plus separate original leave-behind booklet", negative: "Only slide JSON/outline or unlicensed photo", guards: g("m2") },
  { id: "W157-49", positive: "Separate agent-ready marketing plan/net sheet/form packet produced", negative: "Printed wrong-tenant private comps or invented rate", guards: g("m2") },
  { id: "W157-50", positive: "Cancel/reschedule updates only outstanding parts of funnel", negative: "Duplicate CMA, mail kit or send after opt-out", guards: g("m1") },
  { id: "W157-51", positive: "Authorized office staff prepares solo agent prelisting print kit", negative: "Unscoped staff can read another agent's CMA", guards: g("m2") },
  { id: "W157-52", positive: "Correct timed urgent human review when clone video requires approval", negative: "Pending render blocks all safe authorized educational content", guards: g("m3") },
  { id: "W157-53", positive: "Vendor unavailable degrades truthfully to permitted text/card", negative: "Missing provider creates fake playable video/sent status", guards: g("m3") },
  { id: "W157-54", positive: "Closing steps gift mode and final walkthrough work for attorney/title deals", negative: "Hard-coded title company required or gifts sent to wrong party", guards: g("n") },
  // W157-55 is §C below: it is about registration itself, so no lane guard can own it.
  { id: "F1", positive: "Eight days out via the agent calendar: one event, one run, one CMA, one presentation, seven sections, four chapter videos", negative: "Duplicate spend", guards: g("m1") },
  { id: "F2", positive: "Eight days out via AI ISA and via the seller portal: same chain, correct attribution", negative: "An existing Contact converted or welcomed twice", guards: g("m1") },
  { id: "F3", positive: "Due emails are spaced, one playable reel rides each appropriate email, the seller-facing CMA omits the price", negative: "An email before consent or release; a private price in the seller's copy", guards: g("m3") },
  { id: "F4", positive: "A meeting in three days: an explicit short-notice exception and a useful permitted subset", negative: "Same-minute blasting; a full-programme metric that did not run", guards: g("m1") },
  { id: "F5", positive: "Rescheduled later: sent receipts kept, only outstanding touches re-planned", negative: "A second CMA, duplicate emails or physical kits", guards: g("m1") },
  { id: "F6", positive: "Cancelled or opted out: zero new marketing sends or postal orders", negative: "A send or a mailed kit after the event", guards: g("m1", "m3") },
  { id: "F7", positive: "A stuck or failed render: a permitted alternate, the owner told, the rest of the funnel kept", negative: "A fake video claim", guards: g("m3") },
  { id: "F8", positive: "A required human release not granted: a visible escalating approval and an honest held state", negative: "An unapproved likeness delivered; safe content blocked with it", guards: g("m3") },
  { id: "F9", positive: "One print view: the slide PDF, the full CMA, the net sheet, the marketing plan and a real leave-behind booklet", negative: "Bytes that are not a PDF; private data in the public piece", guards: g("m2") },
  { id: "F10", positive: "A prospect with no listing row still gets the correct appointment pack", negative: "A fake listing or a zero-value presentation", guards: g("m1") },
  { id: "F11", positive: "An office assistant prepares the agent's packet in a solo-agent tenant", negative: "Reading another principal's CMA; posting publicly without a grant", guards: g("m2") },
  { id: "F12", positive: "A sponsor cancels mid-funnel: lawful records kept, an eligible conversion offered", negative: "A stale branded piece sent under a dead mandate; a duplicated journey", guards: g("j") },
  { id: "F13", positive: "No provider key: licensed cached or verified local facts, missing fields shown honestly", negative: "A claimed verified valuation; spending twice on a fallback", guards: g("m1", "m2") },
  { id: "F14", positive: "The printed leave-behind and the emailed sections share one brand voice and the same verified facts", negative: "Two sources that can disagree", guards: g("m2") },
]

// ── readers ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const read = (rel: string): string | null => { const p = join(ROOT, rel); return existsSync(p) ? readFileSync(p, "utf8") : null }

/** The labels of every `check(...)` call in a guard's COMMENT-BLANKED source (the first string or template argument). */
export function checkLabels(source: string): string[] {
  const code = blankComments(source)
  const out: string[] = []
  const re = /\bcheck\s*\(\s*(["'`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g
  for (let m = re.exec(code); m; m = re.exec(code)) out.push(m[2])
  return out
}

/** Does a label name this id as a whole token? `F1` must not match inside `F12`, `§F1` or `W157-01`'s digits. */
export function labelNames(label: string, id: string): boolean {
  const esc = id.replace(/[-]/g, "\\-")
  return new RegExp(`(?<![A-Za-z0-9§.\\-])${esc}(?![0-9A-Za-z])`).test(label)
}

interface Registration { scripts: Record<string, string>; chain: string[]; registry: string }
function registration(): Registration | null {
  const pkgRaw = read("package.json"), registry = read("lib/kernel/manager-registry.ts")
  if (!pkgRaw || !registry) return null
  const scripts = (JSON.parse(pkgRaw).scripts ?? {}) as Record<string, string>
  let chain: string[] = []
  try { chain = chainSteps(scripts.guard ?? "") } catch { chain = [] }
  return { scripts, chain, registry }
}

/** The file a script key runs, when its command is `tsx [flags] scripts/<file>.ts` (the last one, for `a && b` commands). */
const fileOfKey = (cmd: string | undefined): string | null => {
  if (!cmd) return null
  const all = [...cmd.matchAll(/\bscripts\/[A-Za-z0-9._-]+\.ts\b/g)].map((m) => m[0])
  return all.length ? all[all.length - 1] : null
}

/** PURE — which wave-157 guard files are NOT fully registered, and why. Judged the same way for the tree and the fixture. */
export function unregisteredGuards(files: string[], reg: Registration, managers: string[]): Array<{ file: string; why: string }> {
  const out: Array<{ file: string; why: string }> = []
  const keysByFile = new Map<string, string[]>()
  for (const [k, cmd] of Object.entries(reg.scripts)) { const f = fileOfKey(cmd); if (f && k.startsWith("test:")) keysByFile.set(f, [...(keysByFile.get(f) ?? []), k]) }
  const registryCode = blankComments(reg.registry)
  for (const file of files) {
    const keys = keysByFile.get(file) ?? []
    if (!keys.length) { out.push({ file, why: "no package.json script runs it" }); continue }
    const inChain = keys.filter((k) => reg.chain.includes(k))
    if (!inChain.length) { out.push({ file, why: `script ${keys.join(", ")} is not a step of scripts.guard` }); continue }
    const stewarded = inChain.some((k) => {
      const row = new RegExp(`\\{\\s*manager:\\s*"([a-z_]+)"\\s*,\\s*proof:\\s*"${k.replace(/[-:]/g, (c) => `\\${c}`)}"`).exec(registryCode)
      return !!row && managers.includes(row[1])
    })
    if (!stewarded) out.push({ file, why: `no MAINTENANCE_DOMAINS row has proof ${inChain.join(" / ")} with a real manager` })
  }
  return out
}

function main(): void {
  console.log(`WAVE 157 ACCEPTANCE LEDGER — root: ${AT_BASE ? `${ROOT} (WAVE157_ROOT)` : "this tree"}`)
  const reg = registration()

  // ── controls first: a broken finder and a clean tree both report nothing (CLAUDE.md §2) ───────────────────────────────
  section("0 · the finders see what they are for")
  const fixture = [
    `// check("W157-07 only a comment")`,
    `/* check("W157-08 in a block comment") */`,
    `check("W157-09 POS · the QR is unique", ok)`,
    "check(`F12 · sponsor cancels mid-funnel`, ok)",
    `check("§F1 a section letter, not the funnel demo", ok)`,
    `check("F1 · eight days out", ok)`,
  ].join("\n")
  const fl = checkLabels(fixture)
  check("POSITIVE CONTROL · a label in a check(...) call is found, in a string and in a template", fl.some((l) => labelNames(l, "W157-09")) && fl.some((l) => labelNames(l, "F12")))
  check("NEGATIVE CONTROL · an id that appears only in a comment is NOT a check", !fl.some((l) => labelNames(l, "W157-07")) && !fl.some((l) => labelNames(l, "W157-08")))
  check("NEGATIVE CONTROL · F1 is a whole token: it is not found in F12 or in §F1, and is found in its own label", !labelNames("F12 · x", "F1") && !labelNames("§F1 a section", "F1") && labelNames("F1 · eight days out", "F1"))
  const fakeReg: Registration = {
    scripts: { "test:wave157-zz": "tsx scripts/wave157-zz-guard.ts", "test:wave157-yy": "tsx scripts/wave157-yy-guard.ts", "test:wave157-xx": "tsx scripts/wave157-xx-guard.ts" },
    chain: ["test:wave157-zz", "test:wave157-yy"],
    registry: `x: { manager: "data_steward", proof: "test:wave157-zz", coOwners: [], what: "" },\ny: { manager: "not_a_manager", proof: "test:wave157-yy", coOwners: [], what: "" },`,
  }
  const fakeMiss = unregisteredGuards(["scripts/wave157-zz-guard.ts", "scripts/wave157-yy-guard.ts", "scripts/wave157-xx-guard.ts", "scripts/wave157-ww-guard.ts"], fakeReg, ["data_steward"])
  check("W157-55 NEGATIVE CONTROL · a guard that exists only as a file, one outside the chain, and one stewarded by an invented manager are each reported; the registered one is not",
    fakeMiss.length === 3 && !fakeMiss.some((m) => m.file.includes("-zz-")) && /no package\.json script/.test(fakeMiss.find((m) => m.file.includes("-ww-"))?.why ?? "") && /not a step/.test(fakeMiss.find((m) => m.file.includes("-xx-"))?.why ?? "") && /real manager/.test(fakeMiss.find((m) => m.file.includes("-yy-"))?.why ?? ""), JSON.stringify(fakeMiss))

  if (!reg) { check("package.json and lib/kernel/manager-registry.ts are readable at the root", false, ROOT); return finish() }

  // ── §A + §B — every acceptance id is named by its guard(s), and each guard is a chain step ────────────────────────────
  section("A · B · each of the 68 lane-owned acceptance rows is named in a check label of a guard that is a chain step")
  const labelsByKey = new Map<string, string[] | null>()
  const labelsOf = (key: string): string[] | null => {
    if (!labelsByKey.has(key)) { const f = fileOfKey(reg.scripts[key]); const src = f ? read(f) : null; labelsByKey.set(key, src === null ? null : checkLabels(src)) }
    return labelsByKey.get(key)!
  }
  let named = 0, absent = 0
  for (const row of ACCEPTANCE) {
    const problems: string[] = []
    const counts: string[] = []
    for (const key of row.guards) {
      if (!reg.scripts[key]) { problems.push(`${key}: no such script`); continue }
      if (!reg.chain.includes(key)) problems.push(`${key}: not a chain step`)
      const labels = labelsOf(key)
      if (labels === null) { problems.push(`${key}: its file is absent`); continue }
      const n = labels.filter((l) => labelNames(l, row.id)).length
      if (n === 0) problems.push(`${key}: no check label names ${row.id}`)
      counts.push(`${key.replace("test:wave157-", "")}×${n}`)
    }
    if (problems.length) absent++; else named++
    check(`${row.id} · ${row.positive}  ‖  NOT: ${row.negative}  [${counts.join(", ") || "—"}]`, problems.length === 0, problems.join("; ") + (AT_BASE ? "  (ABSENT AT BASE — no wave-157 guard exists in the pre-wave tree)" : ""))
  }
  check(`the ledger holds 68 lane-owned rows: W157-01 … W157-54 and F1 … F14, each id once (${ACCEPTANCE.length})`,
    ACCEPTANCE.length === 68 && new Set(ACCEPTANCE.map((r) => r.id)).size === 68
      && Array.from({ length: 54 }, (_, i) => `W157-${String(i + 1).padStart(2, "0")}`).every((id) => ACCEPTANCE.some((r) => r.id === id))
      && Array.from({ length: 14 }, (_, i) => `F${i + 1}`).every((id) => ACCEPTANCE.some((r) => r.id === id)))

  // ── §C — W157-55: every wave-157 guard on disk is registered ─────────────────────────────────────────────────────────
  section("C · W157-55 — all additional lanes are included in the guard chain and the census; a lane that exists only as a file is caught")
  const scriptsDir = join(ROOT, "scripts")
  const onDisk = existsSync(scriptsDir) ? readdirSync(scriptsDir).filter((f) => /^wave157-[a-z0-9-]+-guard\.ts$/.test(f)).map((f) => `scripts/${f}`).sort() : []
  const union = /export type ManagerKey =([\s\S]*?)\n\n/.exec(blankComments(reg.registry))?.[1] ?? ""
  const managers = [...union.matchAll(/\|\s*"([a-z_]+)"/g)].map((m) => m[1])
  check(`the registry's ManagerKey union names exactly 13 managers (found ${managers.length}) — the steward of a lane guard must be one of them`, managers.length === 13 && new Set(managers).size === 13, managers.join(", "))
  const missing = unregisteredGuards(onDisk, reg, managers)
  check(`W157-55 · every wave-157 guard file on disk is a script key, a chain step and a stewarded maintenance domain (${onDisk.length} file(s))`,
    onDisk.length >= 20 && missing.length === 0, onDisk.length < 20 ? `only ${onDisk.length} wave-157 guard file(s) found${AT_BASE ? " (ABSENT AT BASE)" : ""}` : missing.map((m) => `${m.file}: ${m.why}`).join("; "))
  const owned = new Set(ACCEPTANCE.flatMap((r) => r.guards))
  const chainW157 = reg.chain.filter((s) => /^test:wave157-/.test(s))
  const unlisted = chainW157.filter((k) => !owned.has(k) && k !== "test:wave157-canaries")
  console.log(`  · wave-157 chain steps: ${chainW157.length}; steps that own no acceptance row (ruling closures, verified here only as registered): ${unlisted.join(", ") || "none"}`)

  // ── §D — this ledger runs last ───────────────────────────────────────────────────────────────────────────────────────
  section("D · the ledger is judged after every lane guard")
  // RESTATED TO THE RULE (wave 158, integrator; CLAUDE.md §2 "do not pin an assertion to a WAYPOINT"). This section also asserted
  // that the ledger is the LAST step of `scripts.guard`. That was true only until another wave registered a guard: the first
  // wave-158 step appended to the chain made it false while every wave-157 guard still ran before this ledger. The rule was
  // never "nothing comes after me"; it is the check below — every wave-157 lane guard is an EARLIER step — which is kept.
  // One check fewer (77 → 76): the removed one accused a correct chain.
  const selfIdx = reg.chain.indexOf("test:wave157-canaries")
  check("every wave-157 lane guard is an EARLIER step than this ledger", selfIdx >= 0 && chainW157.filter((k) => k !== "test:wave157-canaries").every((k) => reg.chain.indexOf(k) < selfIdx))

  console.log(`\n  ${named} row(s) named by every listed guard · ${absent} not`)
  finish()
}

function finish(): void {
  console.log(`\n${pass} passed, ${fail} failed`)
  console.log(fail === 0 ? "WAVE157_CANARIES_PASS" : "WAVE157_CANARIES_FAIL")
  console.log("BLIND SPOTS: this ledger proves that each acceptance id is NAMED by a registered chain step, not that the named check tests what its label says — the behaviour is proven by that step exiting 0, driven in memory with counted stubs (SIMULATED: no row here is evidence of a live deployment, a live policy, a provider or a real send); a check inside a branch that never runs is still counted as named; an id written into a label by string concatenation is not found; W157-29, W157-30 and W157-31 are RULES about live evidence — the live read-back, the CI run on the pushed commit and the manual E2E are recorded in the owner action sheet, not here.")
  if (fail) { console.log(" ✗ " + failures.slice(0, 12).join("\n ✗ ")); process.exit(1) }
}

if (/wave157-canaries\.ts$/.test(process.argv[1] ?? "")) main()
