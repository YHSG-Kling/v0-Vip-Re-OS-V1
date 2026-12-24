#!/usr/bin/env tsx
/**
 * scripts/wave159-b-guard.ts — wave 159, lane 159B. STAGED SQL IS DENIED UNTIL THE OWNER APPROVES IT (acceptance 17), AND AN
 * OPT-OUT KEEPS ITS ORIGIN (acceptance 19).
 *
 *   §A  Every migration NEWER than the last one applied live is either an OWNER SQL PACKET
 *       (first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`) or carries the owner's own approval stamp
 *       (`-- OWNER APPROVED AND APPLIED …`). The boundary is never hardcoded here. It is read from the readback document's
 *       `LAST APPLIED LIVE MIGRATION: m<N>` line (lane 159B, LIVE READ LR09). A packet never says APPLIED LIVE.
 *   §B  Code names schema that exists ONLY in a packet only as a REGISTERED PENDING USE. The guard derives the packet-only
 *       schema from the packets' executable SQL, minus what scripts/schema-snapshot.ts already holds, and scans app/ lib/
 *       components/ hooks/ supabase/functions/. A tombstone is not a call site; a string literal is.
 *       - A column is TABLE-QUALIFIED: (table, column), judged by a use against THAT table — a `.from("<table>")` chain, an
 *         embed, or a SQL string naming the table.
 *       - A table, function or trigger the packet creates is a schema-global name, judged by name.
 *       - Mentions whose table cannot be resolved are counted and printed, never guessed.
 *       - Every use found must match exactly one row under `Code waiting on this packet:` in the creating packet's own section
 *         of the packets document (integrator ruling, 2026-12-07). Rows go stale when their code goes or their packet is
 *         applied; each row's proof must exist; its packet must still be NOT APPLIED. The guard holds no list of names.
 *   §C  m1347 (Packet 1) keeps the m1346 foreign key, stamps an immutable origin with no FK, and refuses DELETE, TRUNCATE and
 *       every non-FK UPDATE.
 *   §D  m1348 (Packet 2) is the WAVE156 §R.6 text on three more deal tables, and leaves the already deal-bound
 *       trx_broker_transaction_documents alone.
 *   §E  The two documents carry what the owner needs.
 *       - Per staged file, read from the directory: its own `## Packet` section, with who runs it, a BEFORE readback, the
 *         change, an AFTER readback stating a positive AND a negative result, and a rollback.
 *       - R-3 names every held WAVE156 §R.6 broker policy that still gives `tc` tenant-wide reach (OC-5).
 *       - Per acceptance row, a MET / NOT MET verdict.
 *       - Every LIVE READ is labelled with its UTC timestamp.
 *       - Every reach packet's section carries a `Session-client writers of these columns:` census naming each session-client
 *         writer §F finds.
 *   §F  The reach packets' privileged columns are ONE list: read only from each packet's own `privileged constant text[]` and
 *       self-service `GRANT UPDATE (...)`. Each list is enforced by a trigger the same packet attaches; privileged and
 *       self-service are disjoint and together are the table's columns; a stop/consent list is re-derived from the snapshot.
 *       The census finds every write of a listed column in product code and classes its client (service, session, unresolved);
 *       a session-client write of a privileged column must be named in the packet's census table.
 *   §H  (wave 159, lane 159W, R2E-04 / m1472, formerly m1388 Part B) A packet that REVOKES SELECT on a table's private columns
 *       carries its list once (`restricted constant text[]`), the list names real columns, its read door — the function its step 0
 *       refuses to run without, found in whichever migration creates it (m1388 since the 2026-12-15 split, stamped or not) —
 *       returns exactly that list, and the READ-SIDE
 *       census (scripts/packet-register.ts restrictedReadsIn: every session-client chain asking for `*` or a restricted column,
 *       directly or embedded) equals the table in the packet's own section, file by file and count by count. The guard prints
 *       whether the packet's Part B is READY or BLOCKED, and fails if the section's own number does not sum from its table.
 *   §G  The shared register: scripts/schema-drift-guard.ts asks the same module (acceptedPendingUses) whether a packet-only
 *       column is a registered pending use, and every use §B accepts is also accepted there.
 * The parsers, the register reader and the packet-only schema live in scripts/packet-register.ts — one module, imported by this
 * guard and by scripts/schema-drift-guard.ts, so the two cannot disagree.
 *
 * Every absence check has a POSITIVE CONTROL: the same predicate is shown to catch a specimen of the defect.
 * RED AT BASE: W159B_ROOT=<base tree> runs the same checks against the pre-wave tree. No packets, no boundary and no documents
 * exist there, so it goes red.
 * BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const ROOT = process.env.W159B_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

import {
  APPROVAL, CODE_DIRS, HEADER, MIG_DIR, PACKETS_DOC, READBACK, REGISTER_HEADING, cacheAlreadyHolds, createdBy, executable, firstLine,
  isNewName, legacyMigrations, judgeAccepted, judgeRegister, migrations, packetColumnUses, packetOnlySchema, packetRegister, pendingUsesIn, privilegedListsOf,
  privilegedWritesIn, registerIO, registerOf, restrictedListOf, restrictedReadsIn, sameUse, stagedSqlAdmitted, useKey, walk,
  STAMP_SPECIMEN, withFirstLine,
  type PacketColumn, type PendingUse, type PrivilegedList, type RegisterIO, type RegisterRow,
} from "./packet-register"
import { claimOf } from "./migration-status"

function main() {
  console.log(`wave159-b-guard — root ${ROOT}`)
  const all = migrations(ROOT)
  const readback = raw(READBACK)
  const packetsDoc = raw(PACKETS_DOC)

  // ══ §A ═══════════════════════════════════════════════════════════════════
  section("§A STAGED SQL IS DENIED UNTIL THE OWNER APPROVES IT (acceptance 17)")
  const boundaryMatch = /^LAST APPLIED LIVE MIGRATION: m(\d+)\b/m.exec(readback)
  const boundary = boundaryMatch ? Number(boundaryMatch[1]) : NaN
  check(`the readback document declares the last migration applied live (read from ${READBACK}, not hardcoded here)`, Number.isFinite(boundary), boundaryMatch?.[0] ?? "absent")
  const boundaryFile = all.find((m) => m.n === boundary)
  check("POSITIVE CONTROL: that boundary migration exists and its own first line records it as applied live — the boundary is a real applied file",
    !!boundaryFile && /^-- APPLIED LIVE \d{4}-\d{2}-\d{2}/.test(firstLine(boundaryFile.sql)), boundaryFile?.file ?? "absent")
  const staged = Number.isFinite(boundary) ? all.filter((m) => m.n > boundary) : []
  console.log(`  · ${all.length} migration files; ${staged.length} newer than m${Number.isFinite(boundary) ? boundary : "?"}: ${staged.map((m) => m.file).join(", ") || "(none)"}`)
  check("at least one Wave 159 packet is staged (the denominator is not zero)", staged.some((m) => firstLine(m.sql) === HEADER), staged.length)
  const unadmitted = staged.filter((m) => !stagedSqlAdmitted(m.sql)).map((m) => m.file)
  check("every migration newer than the boundary is an OWNER SQL PACKET or carries the owner's approval stamp", staged.length > 0 && unadmitted.length === 0, unadmitted)
  const packets = all.filter((m) => firstLine(m.sql) === HEADER)
  const claiming = packets.filter((m) => /APPLIED LIVE/.test(m.sql)).map((m) => m.file)
  check("no packet claims APPLIED LIVE anywhere in its text", packets.length > 0 && claiming.length === 0, claiming)
  const misplaced = packets.filter((m) => Number.isFinite(boundary) && m.n <= boundary).map((m) => m.file)
  check("no packet sits at or below the applied boundary (a packet numbered into applied history would read as applied)", packets.length > 0 && misplaced.length === 0, misplaced)
  // STAMP-READINESS (lane QS, 2026-12-15). The integrator stamps a packet by replacing its FIRST LINE only. A header that also says
  // NOT APPLIED further down (within the 3000 bytes scripts/migration-status.ts claimOf reads) then claims BOTH, and
  // test:migration-claim fails "no migration header claims BOTH" because the work finished. Every unapplied packet must read
  // not_applied as it stands and applied once re-headed with the stamp. (m1349, m1350, m1376 and m1377 failed this until lane QS
  // reworded one comment line in each.)
  const unstampable = packets.map((m) => ({ f: m.file, now: claimOf(m.sql), stamped: claimOf(withFirstLine(m.sql, STAMP_SPECIMEN)) }))
    .filter((x) => x.now !== "not_applied" || x.stamped !== "applied").map((x) => `${x.f}: ${x.now} → stamped ${x.stamped}`)
  check(`every unapplied packet reads NOT APPLIED to the migration-claim classifier and APPLIED once its first line is the owner's stamp (${packets.length} packets; none would claim BOTH)`,
    packets.length > 0 && unstampable.length === 0, unstampable)
  check("POSITIVE CONTROL: a packet whose header body also says NOT APPLIED reads BOTH once stamped (the finder sees the blocker)",
    claimOf(withFirstLine(`${HEADER}\n-- OWNER SQL PACKET · NOT APPLIED · owner-held\nselect 1;`, STAMP_SPECIMEN)) === "both" &&
      claimOf(withFirstLine(`${HEADER}\n-- owner-held\nselect 1;`, STAMP_SPECIMEN)) === "applied")
  check("POSITIVE CONTROL: the admission predicate refuses a staged file with no header, and one stamped the integrator's way (APPLIED LIVE)",
    stagedSqlAdmitted(`${HEADER}\nselect 1;`) && !stagedSqlAdmitted("-- m9999 — something\nalter table x add column y int;") &&
    !stagedSqlAdmitted("-- APPLIED LIVE 2026-12-04 via Supabase MCP\nalter table x add column y int;") &&
    stagedSqlAdmitted("-- OWNER APPROVED AND APPLIED 2026-12-05 — owner — saved result in the sheet — Wave 159\nselect 1;"))

  // ══ §B ═══════════════════════════════════════════════════════════════════
  section("§B CODE NAMES SCHEMA THAT EXISTS ONLY IN A PACKET ONLY AS A REGISTERED PENDING USE")
  // ONE derivation (scripts/packet-register.ts packetOnlySchema), shared with scripts/schema-drift-guard.ts.
  const ps = packetOnlySchema(ROOT)
  const { snap, createdColumns, createdTables, packetCols, packetNames, createdIn } = ps
  check("POSITIVE CONTROL: the schema snapshot parses (platform_suppression_list is known with source_brokerage_id)",
    snap.get("platform_suppression_list")?.has("source_brokerage_id") === true, snap.size)
  check("the shared reader and this guard agree on the applied boundary and the staged set (one derivation, not two)",
    ps.boundary === boundary && ps.staged.length === staged.length, { shared: ps.boundary, here: boundary })
  console.log(`  · packet-only schema: ${packetCols.length} (table, column) pair(s): ${packetCols.map((c) => `${c.table}.${c.column}`).join(", ") || "(none)"}; ` +
    `${packetNames.size} table/function/trigger name(s): ${[...packetNames].join(", ") || "(none)"}`)
  check("the packets create schema the live cache does not hold (the denominator is not zero)", packetCols.length + packetNames.size > 0)
  const legacy = legacyMigrations(ROOT)
  check("the applied history the name rule reads includes every legacy-numbered migration (a function a packet REPLACES is not a new name)",
    legacy.length > 0 && legacy.every((l) => ps.applied.includes(executable(l.sql))), { legacy: legacy.length })
  check("POSITIVE CONTROL (name rule): a function a legacy migration defines is not new; a function no applied text names is new",
    !isNewName("w_score", executable("-- 001-legacy.sql\nCREATE OR REPLACE FUNCTION public.w_score(p uuid) RETURNS void AS $$ select 1 $$ LANGUAGE sql;")) &&
      isNewName("w_score_v2", executable("CREATE OR REPLACE FUNCTION public.w_score(p uuid) RETURNS void AS $$ select 1 $$ LANGUAGE sql;\n-- w_score_v2 is only in a comment")))
  const held = cacheAlreadyHolds(snap, createdColumns, createdTables)
  check("the generated schema cache does not already hold, for that table, schema a not-applied packet creates (a hand edit would let code pass early)",
    createdColumns.length + createdTables.length > 0 && held.length === 0, held)
  check("POSITIVE CONTROL: the cache rule flags a packet column the cache already holds on ITS table, and not the same column name held only on OTHER tables",
    (() => {
      const specimenSnap = new Map([["contacts", new Set(["id", "brokerage_id"])], ["video_templates", new Set(["id"])], ["platform_suppression_list", new Set(["id", "origin_brokerage_id"])]])
      return cacheAlreadyHolds(specimenSnap, [{ table: "video_templates", column: "brokerage_id" }], []).length === 0 &&
        JSON.stringify(cacheAlreadyHolds(specimenSnap, [{ table: "platform_suppression_list", column: "origin_brokerage_id" }], [])) === JSON.stringify(["platform_suppression_list.origin_brokerage_id"])
    })())
  const files: string[] = []
  for (const d of CODE_DIRS) walk(ROOT, d, files)
  const pending: PendingUse[] = []
  const unresolvedBy: string[] = []
  for (const f of files) {
    const src = readFileSync(join(ROOT, f), "utf8")
    const { uses, unresolved } = pendingUsesIn(f, src, packetCols, packetNames, createdIn)
    pending.push(...uses)
    if (unresolved > 0) unresolvedBy.push(`${f} (${unresolved})`)
  }
  // The register: read from each `## Packet` section of the packets document (a register anywhere else is not read, so the use
  // it meant to cover stays unregistered and fails rule 1).
  const register = packetRegister(ROOT)
  const packetBlocks = register.blocks
  const registerRows = register.rows
  const malformed = register.malformed
  const io: RegisterIO = registerIO(ROOT, snap)
  const verdict = judgeRegister(pending, registerRows, io)
  console.log(`  · scanned ${files.length} source files under ${CODE_DIRS.join(", ")}; ${pending.length} use(s) of packet-only schema in ${verdict.distinct.length} ` +
    `distinct (file · function · read/write · schema); ${registerRows.length} register row(s) under "${REGISTER_HEADING}" in ${packetBlocks.length} packet section(s); ` +
    `${unresolvedBy.length} file(s) that name a packet table AND mention a packet column where the table could not be resolved (not judged — see BLIND SPOTS)`)
  for (const u of verdict.distinct) console.log(`    use: ${u.file}:${u.lines.join(",")} — ${u.exported ? "exported" : "NOT exported"} ${u.fn} · ${u.access} · ${u.schema} · created by ${u.packet}`)
  for (const r of registerRows) console.log(`    row: ${useKey(r)} · proof ${r.key} / "${r.assertion}"`)
  if (unresolvedBy.length) console.log(`    unresolved: ${unresolvedBy.slice(0, 12).join(", ")}${unresolvedBy.length > 12 ? ", …" : ""}`)
  check(`the register parses: every "${REGISTER_HEADING}" heading in a packet section is followed by a table naming file, exported function, read or write, packet-only schema, guard key and assertion id`,
    malformed.length === 0, malformed)
  check("REGISTER (1): every use of packet-only schema in app/ lib/ components/ hooks/ supabase/functions/ is a REGISTERED PENDING USE — exactly one row, in the creating packet's own section, naming its file, exported function, read or write, and schema",
    files.length > 0 && packetCols.length + packetNames.size > 0 && verdict.unregistered.length === 0, verdict.unregistered.slice(0, 20))
  check("REGISTER (2): every register row matches a live use, and its schema is still absent from scripts/schema-snapshot.ts (a row whose code is gone, or whose packet was applied and the cache regenerated, is STALE)",
    verdict.stale.length === 0, verdict.stale)
  check("REGISTER (3): every row's proof names a guard key that package.json runs, and an assertion id present in that guard's comment-STRIPPED source (a comment is not an assertion)",
    verdict.badProof.length === 0, verdict.badProof)
  check("REGISTER (4): every row sits under a packet file that exists and whose first line still says NOT APPLIED",
    verdict.badPacket.length === 0, verdict.badPacket)
  // Positive controls for the register. The specimen schema is invented (widgets.owner_seat_id, packet m9999): no live name.
  const SPEC_PACKET = "m9999-widgets-have-an-owner-seat.sql"
  const SPEC_COLS: PacketColumn[] = [{ table: "widgets", column: "owner_seat_id" }]
  const specSrc = [
    `export async function listMine(svc: any, u: string) {`,
    `  const r = await svc.from("widgets").select("id").eq("owner_seat_id", u)`,
    `  if (r.error) return { ok: false as const, error: "Not recorded yet — nothing is shown until it is." }`,
    `  return { ok: true as const, ids: r.data }`,
    `}`,
    `async function quietly(svc: any, u: string) { await svc.from("widgets").update({ owner_seat_id: u }).eq("id", u) }`,
    `export const assignMine = async (svc: any, id: string, u: string) => svc.from("widgets").update({ owner_seat_id: u }).eq("id", id)`,
  ].join("\n")
  const specUses = pendingUsesIn("lib/spec.ts", specSrc, SPEC_COLS, new Set(), new Map([["widgets.owner_seat_id", SPEC_PACKET]])).uses
  const listMine = specUses.filter((u) => u.fn === "listMine")
  const attributed = specUses.map((u) => `${u.fn}:${u.exported ? "exported" : "internal"}:${u.access}`).sort().join(" ")
  check("POSITIVE CONTROL (attribution): a use is attributed to its enclosing top-level declaration, marked exported or not, and classed read (select / filter) or write (update / insert / upsert / delete)",
    attributed === "assignMine:exported:write listMine:exported:read quietly:internal:write", attributed)
  const specRow = (o: Partial<RegisterRow> = {}): RegisterRow => ({ packet: SPEC_PACKET, file: "lib/spec.ts", fn: "listMine", access: "read", schema: "widgets.owner_seat_id", key: "test:spec", assertion: "CANARY 8 DENIED", ...o })
  const specIO = (o: Partial<RegisterIO> = {}): RegisterIO => ({
    scripts: { "test:spec": "tsx scripts/spec-guard.ts" },
    read: (rel) => rel === "scripts/spec-guard.ts" ? `// CANARY 7 DENIED — this id is only in a comment\ncheck("CANARY 8 DENIED — the read is refused in words", ok)`
      : rel === `${MIG_DIR}/${SPEC_PACKET}` ? `${HEADER}\nalter table public.widgets add column owner_seat_id uuid;` : null,
    snap: new Map([["widgets", new Set(["id"])]]),
    ...o,
  })
  const clean = judgeRegister(listMine, [specRow()], specIO())
  check("POSITIVE CONTROL (baseline): one exported read, one matching row, a real assertion, a NOT APPLIED packet — all four rules pass",
    listMine.length === 1 && clean.unregistered.length + clean.stale.length + clean.badProof.length + clean.badPacket.length === 0, clean)
  const r1 = judgeRegister(specUses, [specRow()], specIO()).unregistered
  const r1Access = judgeRegister(listMine, [specRow({ access: "write" })], specIO()).unregistered
  const r1Twice = judgeRegister(listMine, [specRow(), specRow()], specIO()).unregistered
  check("POSITIVE CONTROL (1): an unregistered WRITE is flagged, a use outside any exported function is flagged, a row with the wrong verb does not cover a read, and two rows for one use are flagged",
    r1.length === 2 && r1.some((s) => s.includes("assignMine") && s.includes("no register row")) && r1.some((s) => s.includes("quietly") && s.includes("not inside an exported function")) &&
      r1Access.length === 1 && r1Twice.length === 1 && r1Twice[0].includes("exactly one"), { r1, r1Access, r1Twice })
  const r2Gone = judgeRegister([], [specRow()], specIO()).stale
  const r2Applied = judgeRegister(listMine, [specRow()], specIO({ snap: new Map([["widgets", new Set(["id", "owner_seat_id"])]]) })).stale
  check("POSITIVE CONTROL (2): a row whose code is gone is STALE, and a row whose column is now in the schema cache is STALE",
    r2Gone.length === 1 && r2Gone[0].includes("no such use") && r2Applied.length === 1 && r2Applied[0].includes("schema-snapshot"), { r2Gone, r2Applied })
  const r3Comment = judgeRegister(listMine, [specRow({ assertion: "CANARY 7 DENIED" })], specIO()).badProof
  const r3Missing = judgeRegister(listMine, [specRow({ assertion: "CANARY 9 DENIED" })], specIO()).badProof
  const r3Key = judgeRegister(listMine, [specRow({ key: "test:nope" })], specIO()).badProof
  check("POSITIVE CONTROL (3): an assertion id present only in a comment is flagged, a missing id is flagged, and a guard key package.json does not run is flagged",
    r3Comment.length === 1 && r3Missing.length === 1 && r3Key.length === 1, { r3Comment, r3Missing, r3Key })
  const stamped = specIO({ read: (rel) => rel === `${MIG_DIR}/${SPEC_PACKET}` ? "-- OWNER APPROVED AND APPLIED 2026-12-08 — owner — sheet — Wave 159\nselect 1;" : specIO().read(rel) })
  const r4Stamped = judgeRegister(listMine, [specRow()], stamped).badPacket
  const r4Gone = judgeRegister(listMine, [specRow({ packet: "m9998-gone.sql" })], specIO()).badPacket
  check("POSITIVE CONTROL (4): a row under a packet whose first line no longer says NOT APPLIED is flagged, and a row under a packet file that does not exist is flagged",
    r4Stamped.length === 1 && r4Gone.length === 1, { r4Stamped, r4Gone })
  const specBlock = `## Packet 9 — m9999: widgets\n\nFile: \`supabase/migrations/${SPEC_PACKET}\`.\n\n**${REGISTER_HEADING}**\n\n` +
    `| File | Exported function | Read or write | Packet-only schema | Guard key | Assertion id | What it drives |\n|---|---|---|---|---|---|---|\n` +
    `| \`lib/spec.ts\` | \`listMine\` | read | \`widgets.owner_seat_id\` | \`test:spec\` | \`CANARY 8 DENIED\` | 42703, relayed |\n`
  const parsedSpec = registerOf(specBlock)
  check("POSITIVE CONTROL (register parser): a row is read out of a packet section by column name, and a heading with no table under it is malformed",
    parsedSpec.malformed.length === 0 && parsedSpec.rows.length === 1 && sameUse(parsedSpec.rows[0], listMine[0]) && parsedSpec.rows[0].key === "test:spec" && parsedSpec.rows[0].assertion === "CANARY 8 DENIED" &&
      registerOf(`File: \`supabase/migrations/${SPEC_PACKET}\`\n\n**${REGISTER_HEADING}**\n\nnothing yet\n`).malformed.length === 1, parsedSpec)
  const PSL: PacketColumn[] = [{ table: "platform_suppression_list", column: "origin_brokerage_id" }]
  const specimenCall = `const { data, error } = await db.from("platform_suppression_list").select("id, origin_brokerage_id")`
  const specimenTomb = `// m1347 adds platform_suppression_list.origin_brokerage_id — not live yet; read it only after the owner applies the packet\nconst x = await db.from("platform_suppression_list").select("id")`
  check("POSITIVE CONTROL: the finder flags a string-literal read of a packet-only column, and does NOT flag the same name in a comment (a tombstone is not a call site)",
    packetColumnUses(specimenCall, PSL).uses.length === 1 && packetColumnUses(specimenTomb, PSL).uses.length === 0)
  const VT: PacketColumn[] = [{ table: "video_templates", column: "brokerage_id" }]
  const otherTables = [
    `const { data, error } = await db.from("contacts").select("id, brokerage_id").eq("brokerage_id", tenant)`,
    `const { error } = await svc\n  .from("users")\n  .update({ brokerage_id: b })\n  .eq("id", u)\nconst t = await svc.from("video_templates").select("id, name")`,
    `const { data } = await db.from("video_templates").insert({ name, owner: (await db.from("users").select("brokerage_id").eq("id", u).single()).data })`,
  ]
  check("POSITIVE CONTROL (a): a column live on OTHER tables but packet-only on its own is NOT flagged in code that uses it on the other tables — even in a file that also queries the packet's table",
    otherTables.every((s) => packetColumnUses(s, VT).uses.length === 0), otherTables.map((s) => packetColumnUses(s, VT).uses))
  const packetTable = [
    `const { data, error } = await db.from("video_templates").select("id, brokerage_id")`,
    `const { data, error } = await db\n  .from("video_templates")\n  .select("id, name")\n  .eq("brokerage_id", tenant)`,
    `await svc.from("video_templates").insert({ name, brokerage_id: tenant })`,
    `const { data } = await db.from("listings").select("id, video_templates!inner(brokerage_id)")`,
    "await sql`select id from public.video_templates where brokerage_id = ${t}`",
  ]
  check("POSITIVE CONTROL (b): the same column IS flagged in a read or write against the packet's table — select, filter, insert, embed and raw SQL",
    packetTable.every((s) => packetColumnUses(s, VT).uses.length >= 1), packetTable.map((s) => packetColumnUses(s, VT).uses.length))
  // A key inside a jsonb VALUE (`extracted_data: { brokerage_id: … }`) is not a column of the table — Postgres columns are a row's
  // top-level keys (wave 159 Dec 23, m1590's jsonb key in business-card-actions.ts). Only that shape is skipped; every other
  // place a row's keys can sit is still a use.
  check("NEGATIVE CONTROL: a packet column's name as a key INSIDE a jsonb value of the row is not a use of the column",
    packetColumnUses(`await db.from("video_templates").update({ extracted_data: { ...x, brokerage_id: t }, status: "ok" }).eq("id", i)`, VT).uses.length === 0
    && packetColumnUses(`await db.from("video_templates").insert({ meta: { "nested": { brokerage_id: t } } })`, VT).uses.length === 0)
  check("POSITIVE CONTROL: the same name stays a use as a top-level key, in an array of rows, in a row a callback returns, in a ternary's row and in a spread",
    [
      `await db.from("video_templates").update({ extracted_data: {}, brokerage_id: t }).eq("id", i)`,
      `await db.from("video_templates").insert([{ brokerage_id: t }])`,
      `await db.from("video_templates").insert(rows.map((r) => { return { brokerage_id: r } }))`,
      `await db.from("video_templates").update(flag ? base : { brokerage_id: t }).eq("id", i)`,
      `await db.from("video_templates").update({ ...(flag ? { brokerage_id: t } : {}) }).eq("id", i)`,
    ].every((src) => packetColumnUses(src, VT).uses.length === 1))
  check("POSITIVE CONTROL: a mention whose table cannot be resolved is COUNTED as unresolved, not judged either way",
    (() => { const r = packetColumnUses(`const row = { brokerage_id: t }\nawait db.from("video_templates").insert(row)`, VT); return r.uses.length === 0 && r.unresolved === 1 })())
  check("POSITIVE CONTROL: the extractor reads a column, a table, a function and a trigger out of packet SQL",
    (() => { const c = createdBy("ALTER TABLE public.t ADD COLUMN IF NOT EXISTS c1 int;\nCREATE TABLE IF NOT EXISTS public.t2 (id int);\nCREATE OR REPLACE FUNCTION public.f1() RETURNS trigger AS $$ $$;\nCREATE TRIGGER tg1 BEFORE INSERT ON t FOR EACH ROW EXECUTE FUNCTION f1();\n-- ALTER TABLE public.t ADD COLUMN ghost int;")
      return c.columns.length === 1 && c.columns[0].column === "c1" && c.tables[0] === "t2" && c.functions[0] === "f1" && c.triggers[0] === "tg1" })())

  // ══ §C ═══════════════════════════════════════════════════════════════════
  section("§C PACKET 1 (m1347) — THE m1346 FOREIGN KEY STAYS; THE ORIGIN IS IMMUTABLE; NOTHING ERASES AN OPT-OUT (acceptance 19)")
  const p1 = staged.find((m) => /^m\d+-an-opt-out-keeps-its-origin-and-is-never-erased\.sql$/.test(m.file))
  const p1x = executable(p1?.sql ?? "")
  const m1346 = all.find((m) => /^m1346-/.test(m.file))
  const DROP_FK = /DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?platform_suppression_list_source_brokerage_id_fkey/i
  check("the opt-out provenance packet is staged", !!p1, p1?.file ?? "absent")
  check("Packet 1's executable SQL never drops the m1346 foreign key", !!p1 && !DROP_FK.test(p1x))
  check("POSITIVE CONTROL: the same pattern finds the drop in m1346's own rollback line (so the pattern is not blind)", DROP_FK.test(m1346?.sql ?? ""))
  check("m1346 still adds the key ON DELETE SET NULL (the survivor this packet builds on)",
    /ADD\s+CONSTRAINT\s+platform_suppression_list_source_brokerage_id_fkey[\s\S]{0,200}ON\s+DELETE\s+SET\s+NULL/i.test(executable(m1346?.sql ?? "")))
  check("origin_brokerage_id is added WITHOUT a foreign key (a brokerage deletion cannot reach it)",
    /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+origin_brokerage_id\s+uuid\s+NULL;/i.test(p1x) && !/origin_brokerage_id[^;\n]*REFERENCES/i.test(p1x))
  check("a BEFORE INSERT trigger stamps the origin from the row (no caller supplies it)",
    /NEW\.origin_brokerage_id\s*:=\s*NEW\.source_brokerage_id/.test(p1x) && /BEFORE\s+INSERT\s+ON\s+public\.platform_suppression_list/i.test(p1x))
  check("DELETE and TRUNCATE are refused, by a row trigger and a statement trigger",
    /IF\s+TG_OP\s+IN\s+\('DELETE',\s*'TRUNCATE'\)\s+THEN\s+RAISE\s+EXCEPTION/i.test(p1x) &&
    /BEFORE\s+UPDATE\s+OR\s+DELETE\s+ON\s+public\.platform_suppression_list\s+FOR\s+EACH\s+ROW/i.test(p1x) &&
    /BEFORE\s+TRUNCATE\s+ON\s+public\.platform_suppression_list\s+FOR\s+EACH\s+STATEMENT/i.test(p1x))
  check("an UPDATE is admitted only as the foreign key's own SET NULL of source_brokerage_id",
    /NEW\.source_brokerage_id\s+IS\s+DISTINCT\s+FROM\s+OLD\.source_brokerage_id\s+AND\s+NEW\.source_brokerage_id\s+IS\s+NOT\s+NULL/i.test(p1x) &&
    ["email", "phone_digits", "reason", "origin_brokerage_id", "origin_recorded_at", "created_at"].every((c) => new RegExp(`NEW\\.${c}\\s+IS\\s+DISTINCT\\s+FROM\\s+OLD\\.${c}`).test(p1x)))
  check("TRUNCATE is revoked from anon and authenticated, both trigger functions pin search_path, and it is one transaction",
    /REVOKE\s+TRUNCATE\s+ON\s+public\.platform_suppression_list\s+FROM\s+anon,\s*authenticated/i.test(p1x) &&
    (p1x.match(/LANGUAGE\s+plpgsql\s+SET\s+search_path\s*=\s*public/gi) ?? []).length === 2 && /^BEGIN;/m.test(p1x) && /^COMMIT;/m.test(p1x))
  check("Packet 1 changes no row-security policy", !!p1 && !/\b(CREATE|ALTER|DROP)\s+POLICY\b/i.test(p1x))

  // ══ §D ═══════════════════════════════════════════════════════════════════
  section("§D PACKET 2 (m1348) — THE §R.6 TEXT ON THREE MORE DEAL TABLES")
  const p2 = staged.find((m) => /^m\d+-three-more-deal-tables-take-a-row-only-onto-a-deal-the-writer-is-on\.sql$/.test(m.file))
  const p2x = executable(p2?.sql ?? "")
  const altered = [...p2x.matchAll(/ALTER\s+POLICY\s+(\w+)\s+ON\s+public\.(\w+)/gi)].map((m) => `${m[2]}.${m[1]}`).sort()
  check("Packet 2 alters exactly the five tenant-only policies", JSON.stringify(altered) === JSON.stringify([
    "closing_checklist_items.trx_agent_closing_checklist_items", "closing_checklist_items.trx_broker_closing_checklist_items",
    "transaction_documents.trx_agent_transaction_documents",
    "transaction_lenders.trx_agent_transaction_lenders", "transaction_lenders.trx_broker_transaction_lenders"]), altered)
  const DEAL_BOUND = "transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.agent_id in (select a.id from public.agents a where a.user_id = auth.uid())"
  const agentChecks = [...p2x.matchAll(/ALTER\s+POLICY\s+trx_agent_\w+\s+ON\s+public\.\w+\s+WITH\s+CHECK\s+\(([^\n]+)\);/gi)].map((m) => m[1])
  check("every agent WITH CHECK in Packet 2 names the writer's own deal in the writer's own tenant", agentChecks.length === 3 && agentChecks.every((c) => c.includes(DEAL_BOUND)), agentChecks.length)
  const r6 = raw("docs/operations/WAVE156-R6-DEAL-TABLE-POLICY-PACKET.md")
  check("POSITIVE CONTROL / one vocabulary: the same deal-bound text is the WAVE156 §R.6 packet's own", r6.includes(DEAL_BOUND))
  check("trx_broker_transaction_documents (already deal-bound) is left alone", !!p2 && !/trx_broker_transaction_documents/.test(p2x))
  // Wave 159 resume, owner correction OC-5 (2026-12-07): a transaction coordinator reaches only the deals explicitly assigned to
  // it — not tenant-wide, and not refused outright.
  // RULE: no trx_broker_* statement in Packet 2 lists 'tc' in its tenant-wide seat array, and each statement carries the
  // assigned-deal arm (transactions.coordinator_id, or a transaction_assignments row, resolving to
  // transaction_coordinators.user_id = auth.uid()) in USING and again in WITH CHECK. That is the rule
  // lib/auth/deal-work-ownership.ts applies in code.
  // Lane QS (2026-12-15, owner R6 ruling "a TC reaches only ASSIGNED deals"): the arm counts only when it is the LIVE assignment
  // rule of lib/auth/agent-work-oversight.ts readLiveAssignmentRows — the coordinator row ACTIVE (is_active is not false) and of
  // the caller's tenant, and the assignment row of the caller's tenant and not ENDED (ended_at is null, m1415). The first text
  // admitted an inactive coordinator, another tenant's coordinator row and an ended assignment; the finder no longer counts it.
  const brokerStmts = [...p2x.matchAll(/ALTER\s+POLICY\s+trx_broker_\w+\s+ON\s+public\.\w+[\s\S]*?;/gi)].map((m) => m[0])
  const TENANT_WIDE_TC = /array\[[^\]]*'tc'[^\]]*\]/i
  const LIVE_COORDINATOR = "c\\.user_id = auth\\.uid\\(\\) and c\\.brokerage_id = current_user_brokerage_id\\(\\) and c\\.is_active is not false"
  const TC_ARM = new RegExp("current_user_type\\(\\) = 'tc' and transaction_id in \\(select t\\.id from public\\.transactions t where[^;]*?" +
    `t\\.coordinator_id in \\(select c\\.id from public\\.transaction_coordinators c where ${LIVE_COORDINATOR}\\)[^;]*?` +
    `public\\.transaction_assignments ta join public\\.transaction_coordinators c on c\\.id = ta\\.coordinator_id where ${LIVE_COORDINATOR}` +
    " and ta\\.brokerage_id = current_user_brokerage_id\\(\\) and ta\\.ended_at is null\\)", "g")
  const tcArms = (s: string) => (s.match(TC_ARM) ?? []).length
  check("OC-5: Packet 2 gives a tc seat no tenant-wide reach — only its assigned deals, in USING and in WITH CHECK",
    brokerStmts.length === 2 && brokerStmts.every((s) => !TENANT_WIDE_TC.test(s) && tcArms(s) === 2), brokerStmts.map((s) => ({ tenantWideTc: TENANT_WIDE_TC.test(s), arms: tcArms(s) })))
  check("POSITIVE CONTROL: the finder sees 'tc' in the live broker array that the rollback restores, and counts no arm when the assignment half is missing",
    TENANT_WIDE_TC.test("current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])") &&
    !TENANT_WIDE_TC.test("array['broker','broker_owner','broker_admin','admin','compliance_officer']") &&
    tcArms("current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid()))") === 0)
  // Positive controls for the live-assignment rule: the corrected arm counts once; the first (2026-12-07) text, and the corrected
  // text missing only `ta.ended_at is null` or only `c.is_active is not false`, count none.
  const LIVE_ARM = "current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid() and c.brokerage_id = current_user_brokerage_id() and c.is_active is not false and ta.brokerage_id = current_user_brokerage_id() and ta.ended_at is null)))"
  const FIRST_ARM = "current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid()) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid())))"
  check("POSITIVE CONTROL: the arm finder counts the live-assignment arm once, and none for the first text, an arm that keeps an ENDED assignment, or one that keeps an inactive coordinator",
    tcArms(LIVE_ARM) === 1 && tcArms(FIRST_ARM) === 0 && tcArms(LIVE_ARM.replace(" and ta.ended_at is null", "")) === 0 &&
    tcArms(LIVE_ARM.replace(" and c.is_active is not false)", ")")) === 0,
    { live: tcArms(LIVE_ARM), first: tcArms(FIRST_ARM) })
  // The same rule wherever a staged packet reads transaction_assignments as an ACCESS test (the alias `ta`): m1348's and m1383's
  // inline arms, m1388's tc_assigned_to_listing and m1398's tc_assigned_to_transaction. Derived from the staged files, never a
  // list; a packet that only alters the table (m1415) or writes its policies (m1399) names it without the alias and is not read.
  // One finder: from the alias to the end of its statement (`;`) or of its function body (`$$`), whichever comes first.
  const liveOnly = (rest: string) => {
    const end = Math.min(...[rest.indexOf(";"), rest.indexOf("$$")].filter((i) => i >= 0), rest.length)
    return /\bta\.ended_at\s+is\s+null\b/i.test(rest.slice(0, end))
  }
  const assignmentReads = staged.flatMap((m) => { const x = executable(m.sql); return [...x.matchAll(/public\.transaction_assignments\s+ta\b/gi)]
    .map((hit) => ({ file: m.file.slice(0, 5), ended: liveOnly(x.slice(hit.index ?? 0)) })) })
  console.log(`  · staged packets reading transaction_assignments as an access test: ${assignmentReads.length} site(s) in ${[...new Set(assignmentReads.map((r) => r.file))].join(", ") || "(none)"}`)
  check("owner R6 ruling: every staged access test on transaction_assignments ignores an ENDED assignment (ta.ended_at is null)",
    assignmentReads.length > 0 && assignmentReads.every((r) => r.ended), assignmentReads.filter((r) => !r.ended))
  check("POSITIVE CONTROL: the ended-assignment finder rejects m1398's first text and accepts the corrected one",
    !liveOnly("FROM public.transaction_assignments ta WHERE ta.transaction_id = t.id AND ta.coordinator_id = tc.id AND ta.brokerage_id = p_brokerage_id))\n$$;") &&
    liveOnly("FROM public.transaction_assignments ta WHERE ta.transaction_id = t.id AND ta.coordinator_id = tc.id AND ta.brokerage_id = p_brokerage_id\n AND ta.ended_at IS NULL))\n$$;"))

  // ══ §E ═══════════════════════════════════════════════════════════════════
  section("§E THE OWNER'S DOCUMENTS")
  // A packet's section runs from its `## Packet N` heading to the next `## ` heading — so a file named only in the R-list or the
  // summary table is NOT a section. The staged list is read from supabase/migrations/, so a newly merged packet fails here, by
  // name, until its own section exists.
  const blocks = packetBlocks
  for (const p of staged) {
    const listed = blocks.some((b) => b.includes(p.file))
    check(`${p.file} has its own ## Packet section in ${PACKETS_DOC}`, listed)
  }
  const parts = ["Who runs it", "BEFORE readback", "The change", "AFTER readback", "Rollback"]
  check("the packets document has one section per staged file", staged.length > 0 && blocks.length === staged.length, { sections: blocks.length, staged: staged.length })
  const missing = blocks.flatMap((b, i) => parts.filter((p) => !b.includes(p)).map((p) => `Packet ${i + 1}: ${p}`))
  check("each packet section carries who runs it, a BEFORE readback, the change, an AFTER readback and a rollback", blocks.length > 0 && missing.length === 0, missing)
  const afterOf = (b: string) => b.slice(b.indexOf("AFTER readback"), b.lastIndexOf("Rollback") > b.indexOf("AFTER readback") ? b.lastIndexOf("Rollback") : undefined)
  const oneSided = blocks.map((b, i) => ({ i: i + 1, a: afterOf(b) })).filter(({ a }) => !/\bPositive\b/.test(a) || !/\bNegative\b/.test(a)).map(({ i }) => `Packet ${i}`)
  check("each packet's AFTER readback states a POSITIVE and a NEGATIVE result (what must now succeed, and what must now be refused)", blocks.length > 0 && oneSided.length === 0, oneSided)
  check("POSITIVE CONTROL: the AFTER rule rejects an AFTER readback with only a positive result",
    (() => { const a = afterOf("**AFTER readback.** Positive: 1 row.\n**Rollback** drop it."); return /\bPositive\b/.test(a) && !/\bNegative\b/.test(a) })())
  // OC-5 against the HELD WAVE156 §R.6 text: every broker statement there that still gives `tc` tenant-wide reach must be named
  // in R-3 of the packets document, which says how the owner resolves it before running it. Derived from the held packet's §3
  // ("the exact statements"), so the requirement ends by itself when the owner's ruling is written into that text.
  const r6Text = raw("docs/operations/WAVE156-R6-DEAL-TABLE-POLICY-PACKET.md")
  const r6Do = r6Text.slice(r6Text.indexOf("## 3."), r6Text.indexOf("## 4.") > 0 ? r6Text.indexOf("## 4.") : undefined)
  const tenantWideTcPolicies = (s: string) => [...new Set([...s.matchAll(/alter policy (trx_broker_\w+) on public\.\w+\s+using \(([^\n]*)\)\s*\n\s*with check \(([^\n]*)\);/gi)]
    .filter((m) => TENANT_WIDE_TC.test(m[2]) || TENANT_WIDE_TC.test(m[3])).map((m) => m[1]))]
  const r3 = packetsDoc.slice(packetsDoc.indexOf("**R-3"), packetsDoc.indexOf("**R-4") > packetsDoc.indexOf("**R-3") ? packetsDoc.indexOf("**R-4") : undefined)
  const heldTc = tenantWideTcPolicies(r6Do)
  const unnamed = heldTc.filter((n) => !r3.includes(n))
  console.log(`  · the held WAVE156 §R.6 text gives tc tenant-wide reach in ${heldTc.length} broker statement(s): ${heldTc.join(", ") || "(none)"}`)
  check("OC-5: R-3 names every WAVE156 §R.6 broker policy that still gives tc tenant-wide reach, and says how it changes (the assigned-deal arm)",
    r3.length > 0 && unnamed.length === 0 && (heldTc.length === 0 || /assigned-deal arm|transaction_assignments/.test(r3)), { unnamed })
  check("POSITIVE CONTROL: the held-text finder names a tenant-wide tc broker statement and skips one written with the OC-5 arm",
    JSON.stringify(tenantWideTcPolicies("alter policy trx_broker_x on public.x\n  using (current_user_type() = any (array['broker','tc']))\n  with check (current_user_type() = any (array['broker','tc']));\n" +
      "alter policy trx_broker_y on public.y\n  using (current_user_type() = any (array['broker']) or (current_user_type() = 'tc' and transaction_id in (select 1)))\n  with check (current_user_type() = any (array['broker']));")) === JSON.stringify(["trx_broker_x"]))
  const rows = [13, 14, 15, 16, 17, 18, 19].map((n) => ({ n, line: readback.split("\n").find((l) => new RegExp(`^\\| ${n} \\|`).test(l)) ?? "" }))
  const unverdicted = rows.filter((r) => !/\*\*(NOT MET|MET)\b/.test(r.line)).map((r) => r.n)
  check("acceptance rows 13–19 each carry a MET / NOT MET verdict", unverdicted.length === 0, unverdicted)
  const reads = [...readback.matchAll(/^## (LR\d+) — (.*)$/gm)]
  const unlabelled = reads.filter((m) => !/^(LIVE READ|REFUSED BY THE DATABASE) \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/.test(m[2])).map((m) => m[1])
  check("every recorded live read is labelled LIVE READ (or REFUSED) with its UTC timestamp", reads.length > 0 && unlabelled.length === 0, { reads: reads.length, unlabelled })
  check("POSITIVE CONTROL: the label rule rejects an unlabelled heading", !/^(LIVE READ|REFUSED BY THE DATABASE) \d{4}-/.test("read of the buckets"))
  check("no write statement is recorded as a live read (every recorded query is a SELECT or WITH … SELECT)",
    (() => { const q = [...readback.matchAll(/^## LR\d+[^\n]*\n```sql\n([\s\S]*?)\n```/gm)].map((m) => m[1].trim())
      return q.length > 0 && q.every((s) => /^(SELECT|select|WITH|with)\b/.test(s) && !/\b(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|GRANT|REVOKE|TRUNCATE)\s+(INTO|TABLE|POLICY|FROM|ON|public\.)/i.test(s.replace(/'[^']*'/g, "''"))) })())

  // ══ §F ═══════════════════════════════════════════════════════════════════
  section("§F THE REACH PACKETS' PRIVILEGED COLUMNS ARE ONE LIST, AND NO END-USER SESSION CLIENT WRITES ONE UNLISTED")
  // The lists are read ONLY from the packets' own `privileged constant text[] := ARRAY[...]` and `GRANT UPDATE (...) ON public.<t>
  // TO authenticated` (scripts/packet-register.ts privilegedListsOf). No column name is restated here.
  const lists: PrivilegedList[] = packets.flatMap((m) => privilegedListsOf(m.file, m.sql))
  for (const l of lists) console.log(`  · ${l.packet}: ${l.fn} on ${l.tables.join(", ") || "(no trigger)"} — ${l.privileged.length} privileged` +
    `${[...l.selfService].map(([t, s]) => `; ${s.length} self-service on ${t}`).join("")}`)
  const unattached = lists.filter((l) => l.tables.length === 0).map((l) => `${l.packet}: ${l.fn}`)
  check("every privileged list sits in a trigger function the same packet attaches to a table (a list nothing enforces is not a list)", unattached.length === 0, unattached)
  const unknownCols = lists.flatMap((l) => l.tables.flatMap((t) => l.privileged.filter((c) => !snap.get(t)?.has(c)).map((c) => `${l.packet}: ${t}.${c}`)))
  check("every privileged column is a real column of every table its trigger is attached to (scripts/schema-snapshot.ts)", unknownCols.length === 0, unknownCols)
  const partitionOf = (l: PrivilegedList) => [...l.selfService].flatMap(([t, self]) => {
    const cols = snap.get(t) ?? new Set<string>()
    return [...self.filter((c) => l.privileged.includes(c)).map((c) => `${t}.${c} is in BOTH lists`),
      ...self.filter((c) => !cols.has(c)).map((c) => `${t}.${c} is granted but is not a column`),
      ...[...cols].filter((c) => !self.includes(c) && !l.privileged.includes(c)).map((c) => `${t}.${c} is in NEITHER list`)]
  })
  const badPartition = lists.flatMap((l) => partitionOf(l).map((p) => `${l.packet}: ${p}`))
  check("where a packet grants self-service UPDATE back by name, privileged and self-service are disjoint and together are exactly the table's columns",
    badPartition.length === 0, badPartition)
  const CONSENT_COLUMN = /(call_stop|opt_out|opted_out|dnc|tcpa|consent|unsubscri)/
  const consentDrift = (l: PrivilegedList, s: Map<string, Set<string>>) => l.tables.flatMap((t) => {
    const derived = [...(s.get(t) ?? [])].filter((c) => CONSENT_COLUMN.test(c))
    return [...derived.filter((c) => !l.privileged.includes(c)).map((c) => `${t}.${c} is a stop/consent column the list leaves out`),
      ...l.privileged.filter((c) => !derived.includes(c)).map((c) => `${t}.${c} is listed but is not a stop/consent column`)]
  })
  const consentBad = lists.filter((l) => /consent_columns_are_server_only$/.test(l.fn)).flatMap((l) => consentDrift(l, snap).map((d) => `${l.packet}: ${d}`))
  check("a stop/consent list IS its table's stop/consent columns, re-derived from the snapshot (a new consent column fails until listed)", consentBad.length === 0, consentBad)
  {
    const specSql = `${HEADER}\nBEGIN;\nCREATE OR REPLACE FUNCTION public.w_privileged()\nRETURNS trigger\nLANGUAGE plpgsql\nAS $$\nDECLARE\n  privileged constant text[] := ARRAY['id', 'owner_id', 'role'];\nBEGIN\n  RETURN NEW;\nEND;\n$$;\n` +
      `CREATE TRIGGER w_privileged BEFORE UPDATE ON public.widgets\n  FOR EACH ROW EXECUTE FUNCTION public.w_privileged();\nGRANT UPDATE (name, colour) ON public.widgets TO authenticated;\n-- GRANT UPDATE (ghost) ON public.widgets TO authenticated;\nCOMMIT;\n`
    const spec = privilegedListsOf("m9999-spec.sql", specSql)
    const specIns = privilegedListsOf("m9998-spec.sql", specSql.replace("BEFORE UPDATE ON public.widgets", "BEFORE INSERT OR UPDATE ON public.widgets"))
    const insertOnly = `import { createClient } from "@/lib/supabase/server"\nexport async function add() {\n  const supabase = await createClient()\n  await supabase.from("widgets").insert({ owner_id: "x" })\n}`
    const wl = new Map([["widgets", new Set(["owner_id"])]])
    check("POSITIVE CONTROL (insert timing): a plain INSERT is a privileged write only where the trigger fires on INSERT",
      spec[0]?.onInsert.length === 0 && specIns[0]?.onInsert.join() === "widgets" &&
        privilegedWritesIn("i.ts", insertOnly, wl, new Set()).length === 0 && privilegedWritesIn("i.ts", insertOnly, wl, new Set(["widgets"])).length === 1)
    const specSnap = new Map([["widgets", new Set(["id", "owner_id", "role", "name", "colour", "secret"])]])
    const savedSnap = new Map(snap)
    snap.clear(); for (const [k, v] of specSnap) snap.set(k, v)
    const specPartition = spec.length === 1 ? partitionOf(spec[0]) : []
    snap.clear(); for (const [k, v] of savedSnap) snap.set(k, v)
    check("POSITIVE CONTROL (lists): the parser reads the privileged list, its trigger's table and the self-service grant (a commented grant is not read), and the partition rule names a column in neither list",
      spec.length === 1 && spec[0].tables.join() === "widgets" && spec[0].privileged.join() === "id,owner_id,role" && spec[0].selfService.get("widgets")?.join() === "name,colour" &&
        JSON.stringify(specPartition) === JSON.stringify(["widgets.secret is in NEITHER list"]), { spec, specPartition })
    const consentSpec: PrivilegedList = { packet: "m9999", fn: "w_consent_columns_are_server_only", tables: ["w"], onInsert: [], privileged: ["call_stop_flag"], selfService: new Map() }
    check("POSITIVE CONTROL (consent derivation): a stop/consent column the list leaves out is named",
      JSON.stringify(consentDrift(consentSpec, new Map([["w", new Set(["id", "call_stop_flag", "sms_opt_out", "notes"])]]))) === JSON.stringify(["w.sms_opt_out is a stop/consent column the list leaves out"]))
  }
  // THE CENSUS RULE. Every write chain on a table with a privileged list that names one of its privileged columns, classed by the
  // client it runs on. A SESSION-client writer must be named, by file, in the covering packet's own section under the fixed heading
  // below (with what happens to it once the packet is applied); a SERVICE writer is unaffected; an UNRESOLVED client is counted.
  const CENSUS_HEADING = "Session-client writers of these columns:"
  const privByTable = new Map<string, Set<string>>()
  const coveringPacket = new Map<string, Set<string>>()
  const insertGuarded = new Set(lists.flatMap((l) => l.onInsert))
  for (const l of lists) for (const t of l.tables) {
    privByTable.set(t, new Set([...(privByTable.get(t) ?? []), ...l.privileged]))
    coveringPacket.set(t, new Set([...(coveringPacket.get(t) ?? []), l.packet]))
  }
  const censusOf = (block: string) => { const i = block.split("\n").findIndex((l) => l.replace(/[*#_]/g, "").trim() === CENSUS_HEADING); return i < 0 ? null : block.split("\n").slice(i + 1).join("\n") }
  const listedIn = (packet: string, file: string) => {
    const b = packetBlocks.find((x) => x.includes(packet))
    const c = b ? censusOf(b) : null
    return !!c && c.split("\n").some((l) => l.trim().startsWith("|") && l.includes(file))
  }
  const privWrites = files.flatMap((f) => privilegedWritesIn(f, readFileSync(join(ROOT, f), "utf8"), privByTable, insertGuarded))
  const byClient = { service: 0, session: 0, unresolved: 0 }
  for (const w of privWrites) byClient[w.client]++
  console.log(`  · census: ${privWrites.length} write(s) naming a privileged column, over ${files.length} files — service ${byClient.service}, session ${byClient.session}, unresolved ${byClient.unresolved}`)
  for (const w of privWrites.filter((x) => x.client !== "service")) console.log(`    ${w.client}: ${w.file}:${w.line} ${w.table}.${w.column} via ${w.receiver}`)
  const unlisted = privWrites.filter((w) => w.client === "session" && ![...(coveringPacket.get(w.table) ?? [])].some((p) => listedIn(p, w.file)))
    .map((w) => `${w.file}:${w.line} writes ${w.table}.${w.column} on a session client — name it under "${CENSUS_HEADING}" in ${[...(coveringPacket.get(w.table) ?? [])].join(" / ")}'s section, or move it behind its gate onto the service client`)
  check(`CENSUS: every END-USER SESSION CLIENT write of a privileged column is named under "${CENSUS_HEADING}" in the covering packet's own section`, unlisted.length === 0, unlisted)
  {
    const usersList = new Map([["users", new Set(["platform_role", "user_type"])], ["agents", new Set(["commission_split"])]])
    const planted = [
      `import { createClient } from "@/lib/supabase/server"\nexport async function promote(u: string) {\n  const supabase = await createClient()\n  await supabase.from("users").update({ platform_role: "admin" }).eq("id", u)\n}`,
      `"use client"\nimport { createClient } from '@/lib/supabase/client'\nexport function Split() { const supabase = createClient(); return () => supabase.from("agents").update({ commission_split: 100 }).eq("user_id", "me") }`,
    ]
    const service = `import { createServiceClient } from "@/lib/supabase/service"\nexport async function promote(u: string) {\n  const svc = createServiceClient()\n  await svc.from("users").update({ platform_role: "admin" }).eq("id", u)\n}`
    const selfService = `import { createClient } from "@/lib/supabase/server"\nexport async function rename(u: string) {\n  const supabase = await createClient()\n  await supabase.from("users").update({ first_name: "A" }).eq("id", u).select("id, platform_role, user_type")\n}`
    const tomb = `import { createClient } from "@/lib/supabase/server"\n// await supabase.from("users").update({ platform_role: "admin" }) — TOMBSTONE: moved to the service door\nexport const x = 1`
    const hits = planted.map((s, i) => privilegedWritesIn(`spec${i}.ts`, s, usersList))
    check("POSITIVE CONTROL (census): a planted session-client write of users.platform_role and a browser write of agents.commission_split are caught as SESSION; the service variant is SERVICE; a self-service column and a tombstone are not writes of a privileged column",
      hits[0].length === 1 && hits[0][0].client === "session" && hits[0][0].column === "platform_role" && hits[1].length === 1 && hits[1][0].client === "session" && hits[1][0].column === "commission_split" &&
        privilegedWritesIn("svc.ts", service, usersList).every((w) => w.client === "service") && privilegedWritesIn("svc.ts", service, usersList).length === 1 &&
        privilegedWritesIn("self.ts", selfService, usersList).length === 0 && privilegedWritesIn("tomb.ts", tomb, usersList).length === 0, hits)
  }

  // ══ §G ═══════════════════════════════════════════════════════════════════
  section("§G THE SHARED REGISTER scripts/schema-drift-guard.ts ASKS (acceptedPendingUses)")
  const accepted = judgeAccepted(pending, registerRows, io)
  console.log(`  · ${accepted.accepted.size} (file, schema) use(s) accepted as registered pending uses; ${accepted.refused.length} refused`)
  check("every registered pending use this guard finds is also ACCEPTED by the rule schema-drift runs (the two guards agree through one module)",
    verdict.unregistered.length + verdict.stale.length + verdict.badProof.length + verdict.badPacket.length > 0 || accepted.refused.length === 0, accepted.refused)
  {
    const SPEC_PACKET_G = "m9999-widgets-have-an-owner-seat.sql"
    const use: PendingUse = { packet: SPEC_PACKET_G, file: "lib/spec.ts", line: 2, fn: "listMine", exported: true, access: "read", schema: "widgets.owner_seat_id" }
    const row: RegisterRow = { packet: SPEC_PACKET_G, file: "lib/spec.ts", fn: "listMine", access: "read", schema: "widgets.owner_seat_id", key: "test:spec", assertion: "CANARY 8 DENIED" }
    const ioG = (packetText: string | null): RegisterIO => ({ scripts: { "test:spec": "tsx scripts/spec-guard.ts" },
      read: (rel) => rel === "scripts/spec-guard.ts" ? `check("CANARY 8 DENIED", ok)` : rel === `${MIG_DIR}/${SPEC_PACKET_G}` ? packetText : null, snap: new Map([["widgets", new Set(["id"])]]) })
    const ok = judgeAccepted([use], [row], ioG(`${HEADER}\nalter table public.widgets add column owner_seat_id uuid;`))
    const unreg = judgeAccepted([use], [], ioG(`${HEADER}\nselect 1;`))
    const gone = judgeAccepted([use], [row], ioG(null))
    const stamped = judgeAccepted([use], [row], ioG("-- OWNER APPROVED AND APPLIED 2026-12-08 — owner — sheet — Wave 159\nselect 1;"))
    const mixed = judgeAccepted([use, { ...use, line: 9, fn: "listAll" }], [row], ioG(`${HEADER}\nselect 1;`))
    check("POSITIVE CONTROL (shared register): a registered use is accepted; an UNREGISTERED use is refused; a registered use whose packet file is gone or stamped applied is refused; one unregistered use keeps its whole (file, column) unaccepted",
      ok.accepted.size === 1 && unreg.accepted.size === 0 && gone.accepted.size === 0 && stamped.accepted.size === 0 && mixed.accepted.size === 0,
      { ok: ok.refused, unreg: unreg.refused, gone: gone.refused, stamped: stamped.refused, mixed: mixed.refused })
  }

  // ══ §H ═══════════════════════════════════════════════════════════════════
  section("§H A PACKET THAT REVOKES SELECT ON A TABLE'S PRIVATE COLUMNS: ITS LIST IS REAL, ITS DOOR RETURNS THE LIST, AND EVERY SESSION-CLIENT READER IS IN ITS CENSUS (R2E-04, m1472 with m1388's door)")
  // The list is read ONLY from the packet's own `restricted constant text[] := ARRAY[...]` and the `REVOKE SELECT ON public.<t>` beside
  // it (scripts/packet-register.ts restrictedListOf) — no column name is restated here. A table SELECT with `*` is expanded to every
  // column, so one revoked column refuses the whole request: every session-client chain that asks for `*` or a restricted column of
  // the table, directly or embedded, must be named in the packet's own section, with its file, its site count and its verdict.
  // STAGED OR APPLIED (round QZ, 2026-12-16: m1472 was applied live once this census read READY). The census does not retire with
  // the apply — it is what keeps a NEW signed-in reader of `*` or a restricted column from being written against a table the live
  // database now refuses. Selecting only staged packets pinned this section to a waypoint (CLAUDE.md §2): it went red the moment the
  // packet it exists for was applied. For an APPLIED revoker a BREAKS row is no longer a precondition still being met; it is a live
  // refusal in shipped code, so it fails below.
  const REVOKERS = all.map((m) => ({ m, r: restrictedListOf(m.sql), applied: firstLine(m.sql) !== HEADER })).filter((x) => x.r !== null) as Array<{ m: typeof all[number]; r: { table: string; restricted: string[] }; applied: boolean }>
  check("at least one packet (staged or applied) revokes SELECT on private columns (the denominator is not zero)", REVOKERS.length > 0, all.length)
  const CENSUS_H = "Session-client readers of the restricted columns:"
  const rowsOfCensus = (block: string) => {
    const i = block.split("\n").findIndex((l) => l.replace(/[*#_]/g, "").trim() === CENSUS_H)
    if (i < 0) return null
    const out = new Map<string, { sites: number; client: string; verdict: string }>()
    for (const l of block.split("\n").slice(i + 1)) {
      if (/^## /.test(l)) break
      const c = l.split("|").map((x) => x.trim())
      const f = /^`([^`]+)`$/.exec(c[1] ?? "")?.[1]
      if (f && /^\d+$/.test(c[2] ?? "")) out.set(f, { sites: Number(c[2]), client: c[3] ?? "", verdict: c[5] ?? "" })
    }
    return out
  }
  const BREAKS = (verdict: string) => /BREAKS/.test(verdict) && !/keeps working/.test(verdict)
  // THE DOOR is the function the revoker's step 0 refuses to run without (`to_regprocedure('public.<door>(…)')`), read from whichever
  // migration CREATEs it — any of them, stamped or not. Until 2026-12-15 the door and the revoke shared one file (m1388 Parts A and B)
  // and the door was read from the revoker itself; since the split the revoke is m1472 and the door is m1388's, which the integrator
  // may stamp first. A revoker that names no door, or names one no migration creates, has no door (and fails below).
  const doorOf = (revoker: string, pool: Array<{ file: string; sql: string }>) => {
    const name = /to_regprocedure\(\s*'public\.(\w+)\(/i.exec(executable(revoker))?.[1] ?? null
    if (!name) return { name: null, file: null, cols: [] as string[] }
    const create = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "i")
    const home = pool.find((x) => create.test(executable(x.sql)))
    const code = home ? executable(home.sql) : ""
    const at = home ? code.search(create) : -1
    const ret = at >= 0 ? /RETURNS\s+TABLE\s*\(([^)]*)\)/i.exec(code.slice(at)) : null
    return { name, file: home?.file ?? null, cols: ret ? ret[1].split(",").map((x) => x.trim().split(/\s+/)[0]).filter((c) => c !== "listing_id") : [] }
  }
  for (const { m, r, applied } of REVOKERS) {
    const cols = snap.get(r.table) ?? new Set<string>()
    const unknown = r.restricted.filter((c) => !cols.has(c))
    check(`${m.file}: every restricted name is a real column of ${r.table} (scripts/schema-snapshot.ts)`, r.restricted.length > 0 && unknown.length === 0, unknown)
    // The read door returns exactly the restricted columns (and the listing id), so nothing hidden is unreachable and nothing else leaks.
    const door = doorOf(m.sql, all)
    const doorCols = door.cols
    check(`${m.file}: the read door its step 0 refuses without (${door.name ?? "none named"}, created in ${door.file ?? "no migration"}) returns exactly the restricted columns (a hidden column with no door, or a door that returns more, fails)`,
      !!door.file && doorCols.length > 0 && [...doorCols].sort().join() === [...r.restricted].sort().join(), { door: door.name, in: door.file, doorCols, restricted: r.restricted })
    const block = packetBlocks.find((b) => b.includes(m.file))
    const doc = block ? rowsOfCensus(block) : null
    check(`${m.file}: its own section carries the census heading "${CENSUS_H}" with a table`, !!doc && doc.size > 0, doc?.size)
    const found = files.flatMap((f) => restrictedReadsIn(f, readFileSync(join(ROOT, f), "utf8"), r.table, r.restricted, ROOT)).filter((u) => u.client !== "service")
    const derived = new Map<string, { sites: number; clients: Set<string> }>()
    for (const u of found) { const d = derived.get(u.file) ?? { sites: 0, clients: new Set<string>() }; d.sites++; d.clients.add(u.client); derived.set(u.file, d) }
    const nSession = found.filter((u) => u.client === "session").length
    const nUnres = found.filter((u) => u.client === "unresolved").length
    console.log(`  · census of ${r.table}: ${found.length} non-service chain(s) in ${derived.size} file(s) over ${files.length} files — session ${nSession}, unresolved ${nUnres}`)
    const missing = [...derived].filter(([f]) => !doc?.has(f)).map(([f, d]) => `${f} (${d.sites} site(s), ${[...d.clients].join("/")}) is read-refused after the packet and is not in the table`)
    const stale = [...(doc ?? [])].filter(([f]) => !derived.has(f)).map(([f]) => `${f} is in the table and no longer has a chain that asks for a restricted column or '*' (moved: delete the row)`)
    const drift = [...derived].filter(([f, d]) => doc?.has(f) && doc.get(f)!.sites !== d.sites).map(([f, d]) => `${f}: the table says ${doc!.get(f)!.sites}, the code has ${d.sites}`)
    check(`${m.file}: every non-service reader of a restricted column or '*' is named in the census table, with the site count the code has (a count that moves is the finding)`,
      !!doc && missing.length === 0 && stale.length === 0 && drift.length === 0, { missing, stale, drift })
    // The prose's own number is the table's number.
    const breakRows = [...(doc ?? [])].filter(([, v]) => BREAKS(v.verdict))
    const breakSites = breakRows.reduce((n, [, v]) => n + v.sites, 0)
    const stated = new RegExp(`\\*\\*${breakSites} sites in ${breakRows.length} files BREAK`)
    check(`${m.file}: the section states the number of sites and files that BREAK exactly as its own table sums them (${breakSites} in ${breakRows.length})`, !!block && stated.test(block), { breakSites, breakFiles: breakRows.length })
    check(`${m.file}: every census row carries a verdict (BREAKS, keeps working, or UNRESOLVED) — none is left blank`,
      !!doc && [...doc.values()].every((v) => /BREAKS|keeps working|UNRESOLVED/.test(v.verdict)), [...(doc ?? [])].filter(([, v]) => !/BREAKS|keeps working|UNRESOLVED/.test(v.verdict)).map(([f]) => f))
    if (applied) check(`${m.file}: APPLIED — no census row BREAKS (a signed-in reader of '*' or a restricted column is refused by the live database)`, breakRows.length === 0, breakRows.map(([f, v]) => `${f} (${v.sites})`))
    console.log(`  · ${m.file}: ${applied ? "APPLIED — " : ""}PART B is ${breakRows.length === 0 ? "READY — no BREAKS row left" : `BLOCKED — ${breakSites} site(s) in ${breakRows.length} file(s) BREAK`}`)
  }
  check("POSITIVE CONTROL (applied revoker): a census table with a BREAKS row is seen as breaking, a keeps-working row is not, and an APPLIED stamp is told apart from the staged header",
    BREAKS("BREAKS — moves to the door") && !BREAKS("keeps working (service)") && firstLine("-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP — Wave 159\nDO $$ BEGIN END $$;") !== HEADER && firstLine(`${HEADER}\nselect 1;`) === HEADER)
  {
    const T = "listings", R = ["commission_rate", "seller_walkaway_price", "showing_instructions"]
    const run = (src: string) => restrictedReadsIn("spec.ts", src, T, R)
    const sess = `import { createClient } from "@/lib/supabase/server"\nexport async function a() {\n  const supabase = await createClient()\n  return supabase.from("listings").select("*").eq("id", "x")\n}`
    const embed = `import { createClient } from "@/lib/supabase/server"\nexport async function a() {\n  const supabase = await createClient()\n  return supabase.from("transactions").select("*, listings(*)").eq("id", "x")\n}`
    const named = `import { createClient } from "@/lib/supabase/server"\nexport async function a() {\n  const supabase = await createClient()\n  return supabase.from("listings").select("id, list_price, commission_rate")\n}`
    const returning = `import { createClient } from "@/lib/supabase/server"\nexport async function a() {\n  const supabase = await createClient()\n  return supabase.from("listings").update({ status: "x" }).eq("id", "x").select().single()\n}`
    const filter = `import { createClient } from "@/lib/supabase/server"\nexport async function a() {\n  const supabase = await createClient()\n  return supabase.from("listings").select("id").gt("commission_rate", 2)\n}`
    const svc = `import { createServiceClient } from "@/lib/supabase/service"\nexport async function a() {\n  const svc = createServiceClient()\n  return svc.from("listings").select("*")\n}`
    const clean = `import { createClient } from "@/lib/supabase/server"\nexport async function a() {\n  const supabase = await createClient()\n  return supabase.from("listings").select("id, address, list_price, seller:contacts(*)").eq("id", "x")\n}`
    const writeOnly = `import { createClient } from "@/lib/supabase/server"\nexport async function a() {\n  const supabase = await createClient()\n  return supabase.from("listings").update({ commission_rate: 3 }).eq("id", "x")\n}`
    const tomb = `import { createClient } from "@/lib/supabase/server"\n// supabase.from("listings").select("*") — TOMBSTONE: moved behind the door\nexport const x = 1`
    const sp = (s: string) => run(s).filter((u) => u.client === "session").map((u) => `${u.how}/${u.shape}`).join()
    check("POSITIVE CONTROL (census): a session `select(\"*\")` of the table, an embed `listings(*)` in another table's select, a named restricted column, a write that asks for its row back, and a restricted column in a filter are each caught as SESSION",
      sp(sess) === "direct/star" && sp(embed) === "embed/star" && sp(named) === "direct/named" && sp(returning) === "direct/returning-star" && sp(filter) === "direct/filter",
      { sess: sp(sess), embed: sp(embed), named: sp(named), returning: sp(returning), filter: sp(filter) })
    check("POSITIVE CONTROL (census): the same `*` on the service client is SERVICE (unaffected); an explicit public column list, another table's `(*)` embed inside a listings select, a write that does not ask for its row back, and a tombstone are not reads",
      run(svc).length === 1 && run(svc)[0].client === "service" && run(clean).length === 0 && run(writeOnly).length === 0 && run(tomb).length === 0,
      { svc: run(svc), clean: run(clean), writeOnly: run(writeOnly), tomb: run(tomb) })
    const specSql = `${HEADER}\nDO $$\nDECLARE\n  restricted constant text[] := ARRAY['a_secret', 'b_secret'];\nBEGIN\n  REVOKE SELECT ON public.widgets FROM anon, authenticated;\nEND $$;\n-- restricted constant text[] := ARRAY['commented'];`
    const parsed = restrictedListOf(specSql)
    check("POSITIVE CONTROL (list): the packet's restricted list and its table are read from executable SQL (a commented list is not read); a packet with no list yields none",
      parsed?.table === "widgets" && parsed.restricted.join() === "a_secret,b_secret" && restrictedListOf(`${HEADER}\nselect 1;`) === null, parsed)
    {
      const revoker = `${HEADER}\nDO $$ BEGIN IF to_regprocedure('public.widget_secrets(uuid[])') IS NULL THEN RAISE EXCEPTION 'x'; END IF; END $$;`
      const doorFile = { file: "m9998-door.sql", sql: `-- OWNER APPROVED AND APPLIED 2026-12-15 via x\nCREATE OR REPLACE FUNCTION public.widget_secrets(p uuid[])\nRETURNS TABLE (listing_id uuid, a_secret text, b_secret text)\nLANGUAGE sql AS $$ select 1 $$;` }
      const commented = { file: "m9997-tomb.sql", sql: `${HEADER}\n-- CREATE OR REPLACE FUNCTION public.widget_secrets(p uuid[]) RETURNS TABLE (listing_id uuid, z text)` }
      const found = doorOf(revoker, [commented, doorFile]), none = doorOf(revoker, [commented]), unnamed = doorOf(`${HEADER}\nselect 1;`, [doorFile])
      check("POSITIVE CONTROL (door): the door is the function the revoker's step 0 names, read from the migration that creates it even when that one is stamped; a commented CREATE is not a door, and a revoker naming no door has none",
        found.file === "m9998-door.sql" && found.cols.join() === "a_secret,b_secret" && none.file === null && none.cols.length === 0 && unnamed.name === null, { found, none, unnamed })
    }
    const rows = rowsOfCensus(`## Packet — m9999\n**${CENSUS_H}**\n\n| file | sites | client | what | verdict |\n|---|---|---|---|---|\n| \`lib/a.ts\` | 2 | session | star | BREAKS |\n| \`lib/b.ts\` | 1 | unresolved | named | keeps working |\n\n## next\n| \`lib/c.ts\` | 9 | x | y | BREAKS |`)
    check("POSITIVE CONTROL (table): the census table reader takes file, site count and verdict, and stops at the next section",
      rows?.size === 2 && rows.get("lib/a.ts")?.sites === 2 && BREAKS(rows.get("lib/a.ts")!.verdict) && !BREAKS(rows.get("lib/b.ts")!.verdict) && !rows.has("lib/c.ts"), rows ? [...rows] : null)
  }

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_B_PASS" : "WAVE159_B_FAIL")
  console.log(`BLIND SPOTS:
  · STATIC ONLY. Nothing here reads the live database. "Denied until owner approval" is held in the repository: header, stamp, and
    no code naming packet-only schema except a registered pending use. The database refuses packet-only schema only because the
    packets were not run (LR09 read on 2026-12-04).
  · THE REGISTER. Rule (3) proves the proof EXISTS: a package.json key, a guard file, and the assertion id in its comment-stripped
    source. It does not prove what the assertion drives. That it drives the absent-column answer (42703 for a read, PGRST204 for a
    write) through the named function, and that the refusal is relayed, was verified by running that guard and reading the
    assertion. The row's "What the assertion drives" cell records it for the owner.
  · A use is attributed to its enclosing TOP-LEVEL declaration (TypeScript's parser). A query inside a non-exported helper cannot
    be registered and fails rule (1), even when an exported function reaches it. Registering it means moving the query into the
    exported function the proof drives.
  · Read or write is the statement's verb: a chain that calls insert / update / upsert / delete, or a SQL string that inserts,
    updates or deletes, is a write. A packet function reached by .rpc() is classed a read.
  · The applied boundary comes from the readback document's LAST APPLIED LIVE MIGRATION line. The owner or integrator moves that
    line when a migration is applied. A stale line keeps the gate stricter, never looser.
  · §H (the read-side census) reads supabase-js chains whose table is a string literal and an embed written "listings(...)". It does
    not see an embed through a foreign-key column name, a .from(<variable>), a client held in a parameter (counted "unresolved"; the
    verdict is by hand), or a PostgREST call from outside the repository. The hand verdicts are not re-derived.
  · scripts/ is NOT scanned for packet-only names. Guards and fixtures may name them; only the product code is held.
  · A packet COLUMN is judged only where its table can be resolved:
      - a .from("<table>") chain;
      - an embed "<table>(… column …)" in a select string;
      - a SQL string naming the table after FROM / JOIN / UPDATE / INTO / TABLE.
    These are NOT judged, but are counted and printed in §B as "unresolved":
      - a .from(<expression>);
      - a payload built outside the chain (.insert(row));
      - a column list held in a constant;
      - an embed nested more than one level deep.
    Only files that name the packet's table are counted.
  · A packet TABLE, FUNCTION or TRIGGER name is judged by name anywhere in stripped code. Each is schema-global and absent from
    the cache.
  · The SQL comment rule drops whole-line "--" comments only. A packet with code after a trailing "--" on the same line would be
    misread. Not checked per packet.
  · Packet SQL is checked for its shape, not executed. The trigger and policy behaviour is the owner's rehearsal (each packet's
    AFTER readback, positive and negative).
  · §C and §D read Packets 1 and 2 in depth, and §F reads the reach packets' privileged lists. Every other packet is held here only
    by §A (header, boundary), §B (no code uses their schema except a registered pending use) and §E (an owner section). Their own
    lanes' guards hold their content.
  · §F's census sees a write only where the column is a literal key of the payload of a .from("<table>") update / upsert (or insert,
    where the trigger fires on INSERT) chain in product code. A write through an .rpc(), a database function, or a payload built
    outside the chain (.update(row)) is NOT seen; those were censused by hand and by catalog read (the packets' census tables). A
    write whose client cannot be named is classed "unresolved" and printed; it does not fail, and it is not counted as service.`)
  if (failed > 0) process.exit(1)
}
main()
