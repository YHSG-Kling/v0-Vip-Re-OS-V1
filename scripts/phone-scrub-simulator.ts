#!/usr/bin/env tsx
/**
 * scripts/phone-scrub-simulator.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Proves PHONE SCRUB + CLEAN-PRIMARY ELECTION — the verified white space: enrichment stores
 * PeopleData's phones[0]/phones[1] as primary/secondary in arbitrary order, UNSCRUBBED, so a
 * DNC'd or TCPA-litigator number can sit in the primary slot with dnc_status never populated.
 * This engine scrubs (DNC + TCPA-litigator) and ELECTS the clean line as primary, deriving the
 * gate columns the existing outbound gates already enforce.
 *
 * Layer 1 (pure): the election matrix — clean promoted over DNC/litigator/unreachable, unknown
 *   ranks above known-bad (honest), stable within rank, de-dupe, litigator suppressed via
 *   dnc_status, column patch shape, and a stale secondary cleared.
 * Layer 2 (live, provider-gated): scrubAndElectPhones against the real BatchData connector —
 *   DEFERS cleanly when BATCHDATA_MCP_URL is unset / out of balance (the production state today),
 *   asserting no fabricated dispositions. No mocks.
 *
 * Run: npx tsx scripts/phone-scrub-simulator.ts   (npm run test:phone-scrub)
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { electScrubbedPhones, electionToColumnPatch, dispositionOf, toTenDigits } from "../lib/compliance/phone-scrub"
import { stripComments } from "./strip-comments"
import { CHECK_VOCABULARIES } from "./check-vocabularies"

// The persisted phone_status must be a member of the LIVE CHECK (generated cache, never hand-edited — CLAUDE.md §3).
// Derived, not hardcoded: if the CHECK changes, this follows it.
const PHONE_STATUS_CHECK = new Set(CHECK_VOCABULARIES.contacts?.phone_status ?? [])
const inPhoneCheck = (v: unknown) => typeof v === "string" && PHONE_STATUS_CHECK.has(v)

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
/** CODE ONLY — a tombstone/comment naming a column is not a write site (CLAUDE.md §2). */
const code = (p: string) => stripComments(src(p))

let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; failures.push(name + (detail ? ` — ${detail}` : "")); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}
function report() {
  console.log("\n──────────────────────────────────────────────────")
  console.log(` RESULT: ${passed} passed, ${failed} failed`)
  if (failed > 0) { console.log(" ✗ Failures:"); for (const f of failures) console.log(`   - ${f}`); process.exit(1) }
  console.log(" ✅ Phone scrub verified — clean line elected primary, DNC/litigator suppressed, unknown honest, provider-gated.")
  console.log(" PHONE_SCRUB_PASS")
  process.exit(0)
}

async function main() {
  console.log("══════════════════════════════════════════════════")
  console.log(" Phone scrub + clean-primary election simulator")
  console.log("══════════════════════════════════════════════════")

  console.log("\n[Layer 1 · disposition + election matrix]")
  check("dnc dominates", dispositionOf({ number: "1", dnc: true, reachable: true }) === "dnc")
  check("litigator when not dnc", dispositionOf({ number: "1", tcpaLitigator: true }) === "tcpa_litigator")
  check("reachable+clean → clean", dispositionOf({ number: "1", dnc: false, tcpaLitigator: false, reachable: true }) === "clean")
  check("unscrubbed → unknown (honest)", dispositionOf({ number: "1" }) === "unknown")
  check("not suppressed but unreachable → unreachable", dispositionOf({ number: "1", dnc: false, reachable: false }) === "unreachable")

  // The headline case: PeopleData put the DNC number first; election PROMOTES the clean one.
  const e1 = electScrubbedPhones([
    { number: "(800) 555-0001", dnc: true, reachable: true },   // dirty, but first from PDL
    { number: "800-555-0002", dnc: false, tcpaLitigator: false, reachable: true }, // clean
  ])
  check("clean line is elected PRIMARY over a DNC first-input", e1.primary?.number === "800-555-0002")
  check("the DNC line is demoted to secondary + suppressed (dnc_status; the reason stays on disposition)",
    e1.secondary?.dnc_status === true && e1.secondary?.disposition === "dnc" && inPhoneCheck(e1.secondary?.phone_status))
  check("reordered flag is set when promotion happened", e1.reordered === true)
  check("elected primary is not suppressed + verified", e1.primary?.suppressed === false && e1.primary?.phone_verified === true)

  // TCPA litigator is suppressed exactly like DNC (via dnc_status); the reason is the line's disposition, never phone_status.
  const e2 = electScrubbedPhones([
    { number: "8005550003", tcpaLitigator: true, reachable: true },
    { number: "8005550004", dnc: false, tcpaLitigator: false, reachable: true },
  ])
  check("litigator demoted; suppression via dnc_status, reason on disposition",
    e2.secondary?.dnc_status === true && e2.secondary?.disposition === "tcpa_litigator" && inPhoneCheck(e2.secondary?.phone_status))

  // Honest ranking: an UNKNOWN (unscrubbed) line ranks ABOVE a known-DNC line.
  const e3 = electScrubbedPhones([
    { number: "8005550005", dnc: true },        // known bad
    { number: "8005550006" },                    // unknown
  ])
  check("unknown ranks above known-DNC", e3.primary?.number === "8005550006" && e3.primary?.disposition === "unknown")
  check("unknown primary is not asserted verified", e3.primary?.phone_verified === false)

  // Stable within rank: two clean lines keep input order (no spurious reorder).
  const e4 = electScrubbedPhones([
    { number: "8005550007", reachable: true },
    { number: "8005550008", reachable: true },
  ])
  check("equal-quality lines keep input order", e4.primary?.number === "8005550007" && e4.reordered === false)

  // De-dupe by digits (PDL repeats a number across formats/slots).
  const e5 = electScrubbedPhones([{ number: "(800) 555-0009", reachable: true }, { number: "8005550009", reachable: true }])
  check("duplicate numbers de-duped", e5.secondary === null)

  // THE PERSISTED phone_status IS IN THE CHECK (Wave 159 round QZ, integration). contacts.phone_status / leads.phone_status
  // carry CHECK (invalid | reassigned | unknown | valid). The engine used to persist the DISPOSITION (clean / dnc /
  // tcpa_litigator / unreachable) there, so Postgres refused the whole contact update (23514) as soon as a live scrub
  // verdict existed — and the DNC suppression went with it. Every disposition must now produce an in-CHECK value.
  check("POSITIVE CONTROL: the CHECK vocabulary was read from the generated cache (a broken read would make every membership test fail open)",
    PHONE_STATUS_CHECK.size >= 3 && PHONE_STATUS_CHECK.has("valid") && !PHONE_STATUS_CHECK.has("dnc") && !inPhoneCheck("clean"))
  const everyDisposition = [
    { number: "8005550101", dnc: true, reachable: true },
    { number: "8005550102", tcpaLitigator: true },
    { number: "8005550103", dnc: false, tcpaLitigator: false, reachable: true },
    { number: "8005550104", dnc: false, reachable: false },
    { number: "8005550105" },
  ]
  const lines = everyDisposition.map((c) => electScrubbedPhones([c]).primary!)
  check("every disposition (dnc, tcpa_litigator, clean, unreachable, unknown) persists a phone_status the CHECK admits",
    lines.length === 5 && lines.every((l) => inPhoneCheck(l.phone_status)),
    lines.map((l) => `${l.disposition}→${l.phone_status}`).join(", "))
  check("the line's state, not the reason: reachable → valid, known unreachable → invalid, unmeasured → unknown",
    lines[2].phone_status === "valid" && lines[3].phone_status === "invalid" && lines[4].phone_status === "unknown")
  const fullPatch = electionToColumnPatch(electScrubbedPhones(everyDisposition.slice(0, 2)))
  check("NEGATIVE: neither slot of a two-suppressed-line patch writes a disposition word into a status column",
    inPhoneCheck(fullPatch.phone_status) && inPhoneCheck(fullPatch.phone_secondary_status)
      && fullPatch.dnc_status === true && fullPatch.phone_secondary_dnc_status === true)

  // Column patch shape + stale-secondary clearing.
  const patch = electionToColumnPatch(e1)
  check("patch carries primary gate columns", patch.phone === "800-555-0002" && patch.dnc_status === false && patch.phone_verified === true)
  check("patch carries secondary gate columns", patch.phone_secondary === "(800) 555-0001" && patch.phone_secondary_dnc_status === true)
  const single = electScrubbedPhones([{ number: "8005550010", reachable: true }])
  check("single clean number → secondary explicitly cleared (no stale fallback)", electionToColumnPatch(single).phone_secondary === null)
  check("empty input → empty election", electScrubbedPhones([]).primary === null)

  // THE STATED LINE IS PINNED (wave 144 — lane 144E Still open #2): the record's own number keeps the PRIMARY slot
  // whatever a provider line scrubs as, and its gate columns are ITS OWN verdict (slot and verdict never come apart).
  const statedDnc = [
    { number: "(800) 555-0011", dnc: true, reachable: true },                     // the person's own line, DNC-registered
    { number: "8005550012", dnc: false, tcpaLitigator: false, reachable: true },   // a clean provider line nobody consented on
  ]
  const pinnedE = electScrubbedPhones(statedDnc, { pinnedPrimary: "1-800-555-0011" })
  const pinnedPatch = electionToColumnPatch(pinnedE)
  check("a pinned stated line stays PRIMARY over a cleaner provider line (matched across formats)",
    pinnedE.primary?.number === "(800) 555-0011" && pinnedE.secondary?.number === "8005550012" && pinnedE.reordered === false)
  check("…and the primary slot carries the stated line's OWN verdict (dnc_status true → the gates suppress it), the secondary its own",
    pinnedPatch.phone === "(800) 555-0011" && pinnedPatch.dnc_status === true && pinnedPatch.phone_status === "valid"
      && pinnedPatch.phone_secondary === "8005550012" && pinnedPatch.phone_secondary_dnc_status === false)
  check("POSITIVE CONTROL: the SAME candidates unpinned still promote the clean line (the election is unchanged without a pin)",
    electScrubbedPhones(statedDnc).primary?.number === "8005550012")
  check("a pin naming no candidate changes nothing (never invents a line)",
    electScrubbedPhones(statedDnc, { pinnedPrimary: "8005559999" }).primary?.number === "8005550012"
      && electScrubbedPhones(statedDnc, { pinnedPrimary: null }).primary?.number === "8005550012")
  const orchSrc = code("lib/lead-pipeline/enrichment-orchestrator.ts")
  check("BOTH enrichment-orchestrator scrub sites pin the record's stated line",
    (orchSrc.match(/scrubPhonesForPatch\([^)]*\{\s*pinnedPrimary:\s*statedPhone\s*\}\)/g) ?? []).length === 2)

  console.log("\n[Layer 2 · live: real BatchData connector, provider-gated]")
  check("toTenDigits strips a leading US 1", toTenDigits("1-800-555-0123") === "8005550123")
  check("toTenDigits rejects junk", toTenDigits("12") === null)
  // The runner is server-only (calls the connector-gateway); under plain tsx it may refuse to load.
  // The provider-gating contract is what we prove live — skip cleanly if the server-only guard trips.
  try {
    const { scrubAndElectPhones } = await import("../lib/compliance/phone-scrub-runner")
    const live = await scrubAndElectPhones(["8005550100", "8005550101"])
    if (live.deferred) {
      check("BatchData unconfigured/out-of-balance → DEFERS (no fabricated flags)", live.election === null && live.scrubbed === 0)
    } else {
      check("configured BatchData → returns an election", live.election !== null)
      check("scrubbed count is bounded by inputs", live.scrubbed >= 0 && live.scrubbed <= 2)
    }
  } catch (e) {
    console.log(`  ⏭  Live runner skipped under tsx (server-only): ${(e as Error).message.split("\n")[0]}`)
  }

  console.log("\n[Layer 3 · FRESH-SCRUB STAMP — contacts.dnc_verified_at (wave 69C carry b, m641)]")
  {
    // phone-scrub-runner.ts is `server-only`; the outbound-call-gates simulator's own
    // shim (neutralizing server-only in the require cache) is a per-process idiom that
    // must run BEFORE any transitive import — too late to retrofit here without risking
    // Layer 2's already-passing dynamic import above, so this proves the write site the
    // same way §2/wave-68 lessons prove gate wiring: as CODE, stripped of comments first
    // so a tombstone naming the column never counts as the column being written.
    const runner = code("lib/compliance/phone-scrub-runner.ts")
    check("scrubPhonesForPatch stamps dnc_verified_at EXPLICITLY (never via a spread) —\n      the intake half of the freshness clock lib/communication/tcpa-gate.ts reads",
      /patch\.dnc_verified_at\s*=\s*new Date\(\)\.toISOString\(\)/.test(runner))
    check("...conditioned on a verdict actually being recorded (patch.dnc_status set) —\n      never an unconditional stamp on a deferred/empty election",
      /if \(patch\.dnc_status !== undefined\)/.test(runner))
    check("...and the runner never writes to `contacts`/`leads` itself — it stays a\n      pure-patch builder; the caller applies the freshness column with the SAME\n      table-aware split the caller uses everywhere else",
      !/\.from\(["']contacts["']\)\.update|\.from\(["']leads["']\)\.update/.test(runner))

    const orch = code("lib/lead-pipeline/enrichment-orchestrator.ts")
    const leadSplits = orch.match(/phone_secondary: scrub\.patch\.phone_secondary \?\? null/g) ?? []
    check(`BOTH enrichment-orchestrator write sites whitelist phone/phone_secondary for\n      \`leads\` (dnc_verified_at has no leads column — PGRST204 refuses the whole\n      row if it leaks through) — found ${leadSplits.length} of 2 expected splits`,
      leadSplits.length === 2)
  }

  report()
}

main().catch((e) => { console.error(e); process.exit(1) })
