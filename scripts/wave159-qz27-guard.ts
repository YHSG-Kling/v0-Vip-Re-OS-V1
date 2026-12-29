#!/usr/bin/env tsx
/**
 * scripts/wave159-qz27-guard.ts — WAVE 159 · ROUND QZ · GATE QZ27: the record of what was applied to the live database
 * agrees with itself, and a packet is never read as applied on its word alone.
 *
 * The owner's §10 authorization (2026-12-15) let the integrator apply reviewed Wave 159 packets to the live pre-production
 * database. Each apply leaves three marks in git: the packet file's FIRST LINE is stamped (`-- OWNER APPROVED AND APPLIED …
 * ledger <version> <name>; … (round QZ evidence <file>) … — Wave 159`), the applied register in
 * docs/operations/WAVE159-OWNER-RULING-MATRIX.md carries a row with the same ledger version and name, and the held list names
 * what was NOT applied. The BEFORE/AFTER readbacks and the rolled-back probes are kept OUTSIDE git by the directive (§10:
 * "Save redacted evidence outside git"), so this guard cannot read the database or that evidence. What it holds is the record:
 *
 *   §A  every stamped file names a 14-digit ledger version, a ledger name that begins with its own packet number, the project,
 *       and the evidence file; no two files share a ledger version.
 *   §B  the applied register and the stamped files are the SAME set, row for row (packet, version, name), both ways.
 *   §C  every finding the acceptance map closes on an applied packet has its packet stamped and registered (the QZ27 POSITIVE
 *       per packet below); a packet that is still staged is never read as applied (QZ27 NEGATIVE, RED AT BASE: before the apply
 *       each of these files carried the staged header).
 *   §D  POSITIVE CONTROLS: the stamp parser refuses a stamp with no ledger, the register comparison catches a disagreeing row
 *       and a missing one, and the staged header is never parsed as applied.
 *
 * Rules, never waypoints (CLAUDE.md §2): the counts are derived from the directory and the register, never hardcoded.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs"
import { join } from "node:path"

const ROOT: string = process.env.W159QZ27_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 900)}`}`) }
}
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

const MIGRATIONS = "supabase/migrations"
const REGISTER = "docs/operations/WAVE159-OWNER-RULING-MATRIX.md"
const PROJECT = "hrvaqgvukzxfskkcrwbt"
const STAGED_HEADER = "-- OWNER SQL PACKET — NOT APPLIED — Wave 159"

export type Stamp = { packet: string; version: string; name: string; evidence: string; project: boolean }

/** The first line of an applied Wave 159 packet, parsed; null when the line is not an applied stamp or misses a part. */
export function parseStamp(packet: string, firstLine: string): Stamp | null {
  if (!/^-- OWNER APPROVED AND APPLIED \d{4}-\d{2}-\d{2} /.test(firstLine) || !/— Wave 159\s*$/.test(firstLine)) return null
  const led = /\bledger (\d{14}) (m\d+_[a-z0-9_]+)/.exec(firstLine)
  const ev = /round QZ evidence ([0-9]{2}-[A-Za-z0-9._-]+\.md)/.exec(firstLine)
  if (!led || !ev) return null
  return { packet, version: led[1], name: led[2], evidence: ev[1], project: firstLine.includes(`(project ${PROJECT})`) }
}
export const isAppliedLine = (firstLine: string): boolean => /^-- OWNER APPROVED AND APPLIED /.test(firstLine)

export type RegRow = { order: number; packet: string; version: string; name: string }
/** The applied register's rows: `| <order> | <packet>[ (part)] | \`<version>\` \`<name>\` | …`. */
export function registerRows(md: string): RegRow[] {
  const out: RegRow[] = []
  for (const l of md.split("\n")) {
    const m = /^\| (\d+) \| (m\d+)[^|]*\| `(\d{14})` `(m\d+_[a-z0-9_]+)` \|/.exec(l)
    if (m) out.push({ order: Number(m[1]), packet: m[2], version: m[3], name: m[4] })
  }
  return out
}
/** Disagreements between stamped files and register rows, both ways. */
export function disagreements(stamps: Stamp[], rows: RegRow[]): string[] {
  const bad: string[] = []
  for (const s of stamps) {
    const r = rows.find((x) => x.packet === s.packet)
    if (!r) bad.push(`${s.packet}: stamped APPLIED (ledger ${s.version}) but has no row in the applied register`)
    else if (r.version !== s.version || r.name !== s.name) bad.push(`${s.packet}: file says ${s.version} ${s.name}, register says ${r.version} ${r.name}`)
  }
  for (const r of rows) if (!stamps.some((s) => s.packet === r.packet)) bad.push(`${r.packet}: in the applied register (row ${r.order}) but its file is not stamped APPLIED`)
  return bad
}

/** The findings the acceptance map closes on an applied packet (scripts/wave159-acceptance-map.ts FINDINGS). */
const CLOSED_ON_PACKET: Array<{ finding: string; packet: string; id: string }> = [
  { finding: "R-01", packet: "m1373", id: "QZ27 POSITIVE — m1373 (R-01, a user cannot rewrite their own role, tenant or office) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "R-02", packet: "m1374", id: "QZ27 POSITIVE — m1374 (R-02, an agent cannot rewrite their own split and fees) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "R-05", packet: "m1375", id: "QZ27 POSITIVE — m1375 (R-05, contacts reach follows assignment) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "R2E-01", packet: "m1376", id: "QZ27 POSITIVE — m1376 (R2E-01, a vendor row is changed only by its tenant) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "R2E-02", packet: "m1377", id: "QZ27 POSITIVE — m1377 (R2E-02, a showing or open-house row never leaves its tenant) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "R2A-02", packet: "m1378", id: "QZ27 POSITIVE — m1378 (R2A-02, an agent's cap counter is kept by finance) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "R2E-04", packet: "m1472", id: "QZ27 POSITIVE — m1472 (R2E-04, the column revoke on a listing's private terms) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "N28-ST", packet: "m1570", id: "QZ27 POSITIVE — m1570 (N28-ST, a signed-in seat reaches brokerage forms only under its own form paths) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "N28-ST", packet: "m1571", id: "QZ27 POSITIVE — m1571 (N28-ST, a private document is reached only through the deal, contact or license it belongs to) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "N28-ST", packet: "m1572", id: "QZ27 POSITIVE — m1572 (N28-ST, a signed-in seat writes public media only into its own tenant, listing or seat folder) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "N28-ST", packet: "m1573", id: "QZ27 POSITIVE — m1573 (N28-ST, a filled offer copy is reached only by a seat that may read its offer) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "N28-PV", packet: "m1580", id: "QZ27 POSITIVE — m1580 (N28-PV, a signed-in seat never reads an on-camera release) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "N28-NULL", packet: "m1581", id: "QZ27 POSITIVE — m1581 (N28-NULL, a newsletter row stays in the tenant of the seat that writes it) is stamped APPLIED and the applied register carries its ledger row" },
  { finding: "N28-ADMIN", packet: "m1582", id: "QZ27 POSITIVE — m1582 (N28-ADMIN, an office admin reaches the contacts and listings of its office, never a listing's private terms) is stamped APPLIED and the applied register carries its ledger row" },
]
const NEG_STAGED = "QZ27 NEGATIVE (RED AT BASE: each of these packets carried the staged header) — a staged packet is never read as applied"
const POS_ALL = "QZ27 POSITIVE — every applied Wave 159 packet's stamp names its ledger version and the applied register carries the same row"
const NEG_ALL = "QZ27 NEGATIVE — a stamp with no ledger version, a register row that disagrees with its file, and a missing row are each refused"

function main(): void {
  console.log("[wave159-qz27 — the live-apply record agrees with itself (gate QZ27)]")
  const files = readdirSync(join(ROOT, MIGRATIONS)).filter((f) => /^m\d+-.*\.sql$/.test(f)).sort()
  const firstLines = files.map((f) => ({ file: f, packet: /^(m\d+)-/.exec(f)![1], line: raw(join(MIGRATIONS, f)).split("\n")[0] ?? "" }))
  const applied = firstLines.filter((x) => isAppliedLine(x.line))
  const stamps = applied.map((x) => parseStamp(x.packet, x.line))
  const reg = registerRows(raw(REGISTER))

  section("§A every applied stamp names its ledger version, its own ledger name, the project and its evidence")
  const unparsed = applied.filter((_, i) => stamps[i] === null).map((x) => x.file)
  check(`every stamped file (${applied.length}) parses: a 14-digit ledger version, a ledger name, the evidence file, '— Wave 159'`, applied.length > 0 && unparsed.length === 0, unparsed)
  const good = stamps.filter((s): s is Stamp => s !== null)
  const wrongName = good.filter((s) => !s.name.startsWith(`${s.packet}_`)).map((s) => `${s.packet} → ${s.name}`)
  check("every ledger name begins with its own packet number (a stamp cannot borrow another packet's ledger row)", wrongName.length === 0, wrongName)
  const noProject = good.filter((s) => !s.project).map((s) => s.packet)
  check(`every stamp names the project (${PROJECT})`, noProject.length === 0, noProject)
  const versions = good.map((s) => s.version)
  const dup = versions.filter((v, i) => versions.indexOf(v) !== i)
  check("no two stamped files share a ledger version", dup.length === 0, dup)
  const evMissing = good.filter((s) => !/^\d{2}-/.test(s.evidence)).map((s) => s.packet)
  check("every stamp names an evidence file of round QZ (kept outside git by the directive)", evMissing.length === 0, evMissing)

  section("§B the applied register and the stamped files are the same set")
  check(`the applied register in ${REGISTER} has rows (${reg.length})`, reg.length > 0)
  const regDup = reg.map((r) => r.packet).filter((p, i, a) => a.indexOf(p) !== i)
  check("the register names each packet once", regDup.length === 0, regDup)
  const orders = reg.map((r) => r.order)
  check("the register's order column runs 1..N with no gap", orders.every((o, i) => o === i + 1), orders)
  const dis = disagreements(good, reg)
  check(POS_ALL, good.length === reg.length && dis.length === 0, dis)
  const held = firstLines.filter((x) => x.line.trim() === STAGED_HEADER).map((x) => x.packet)
  const heldInReg = held.filter((p) => reg.some((r) => r.packet === p))
  check(`no packet that still carries the staged header (${held.join(", ") || "none"}) is in the applied register`, heldInReg.length === 0, heldInReg)

  section("§C the findings closed on an applied packet")
  for (const c of CLOSED_ON_PACKET) {
    const s = good.find((x) => x.packet === c.packet)
    const r = reg.find((x) => x.packet === c.packet)
    check(c.id, !!s && !!r && s.version === r.version && s.name === r.name, { stamp: s ?? null, row: r ?? null })
  }
  const stagedRead = CLOSED_ON_PACKET.map((c) => firstLines.find((x) => x.packet === c.packet)).filter((x) => x && x.line.trim() === STAGED_HEADER && (parseStamp(x.packet, x.line) !== null || isAppliedLine(x.line)))
  check(NEG_STAGED, stagedRead.length === 0 && parseStamp("m1373", STAGED_HEADER) === null && !isAppliedLine(STAGED_HEADER), stagedRead)

  section("§D positive controls")
  const ok = "-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator — ledger 20261216025538 m9001_a_rule; BEFORE/AFTER kept outside git (round QZ evidence 02-applies.md). — Wave 159"
  const noLedger = "-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator (round QZ evidence 02-applies.md). — Wave 159"
  const parsed = parseStamp("m9001", ok)
  check("POSITIVE CONTROL — a well-formed stamp parses to its version, name and evidence", parsed?.version === "20261216025538" && parsed?.name === "m9001_a_rule" && parsed?.evidence === "02-applies.md" && parsed?.project === true, parsed)
  const ctlStamps: Stamp[] = [parsed!, { packet: "m9002", version: "20261216025539", name: "m9002_b", evidence: "02-applies.md", project: true }]
  const ctlRows: RegRow[] = [{ order: 1, packet: "m9001", version: "20261216025599", name: "m9001_a_rule" }, { order: 2, packet: "m9003", version: "20261216025540", name: "m9003_c" }]
  const ctl = disagreements(ctlStamps, ctlRows)
  check(NEG_ALL, parseStamp("m9001", noLedger) === null && ctl.length === 3 && registerRows("| 1 | m9001 | `20261216025538` `m9001_a_rule` | x |\n| x | prose |").length === 1, ctl)

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(failed === 0 ? "WAVE159_QZ27_PASS" : "WAVE159_QZ27_FAIL")
  console.log(`${passed} passed, ${failed} failed`)
  console.log(`  applied ${good.length} (register ${reg.length}) · staged-header packets ${held.length}
BLIND SPOTS:
  · This guard reads git, never the database: that a packet RAN, and what its AFTER read showed, is in the round QZ evidence files
    the directive keeps outside git (BEFORE/AFTER readbacks, rolled-back two-tenant probes, N28). It holds that the three marks an
    apply leaves in git agree with one another, and that a staged file is never counted as applied.
  · A packet applied but never stamped and never registered is invisible here; test:migration-claim's NOT_APPLIED ratchet and the
    schema-drift guard (live columns against the snapshot) are where that shows.`)
  process.exit(failed ? 1 : 0)
}
main()
