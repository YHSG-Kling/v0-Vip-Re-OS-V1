#!/usr/bin/env tsx
/**
 * scripts/wave159-b-guard.ts — wave 159, lane 159B. STAGED SQL IS DENIED UNTIL THE OWNER APPROVES IT (acceptance 17), AND AN
 * OPT-OUT KEEPS ITS ORIGIN (acceptance 19).
 *
 *   §A  Every migration NEWER than the last one applied live is either an OWNER SQL PACKET
 *       (first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`) or carries the owner's own approval stamp
 *       (`-- OWNER APPROVED AND APPLIED …`). The boundary is never hardcoded here. It is read from the readback document's
 *       `LAST APPLIED LIVE MIGRATION: m<N>` line (lane 159B, LIVE READ LR09). A packet never says APPLIED LIVE.
 *   §B  No code names schema that exists ONLY in a packet. The guard derives the packet-only schema from the packets'
 *       executable SQL, minus what scripts/schema-snapshot.ts already holds, and scans app/ lib/ components/ hooks/
 *       supabase/functions/. A tombstone is not a call site; a string literal is.
 *       - A column is TABLE-QUALIFIED: (table, column), judged by a use against THAT table — a `.from("<table>")` chain, an
 *         embed, or a SQL string naming the table.
 *       - A table, function or trigger the packet creates is a schema-global name, judged by name.
 *       - Mentions whose table cannot be resolved are counted and printed, never guessed.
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
 *
 * Every absence check has a POSITIVE CONTROL: the same predicate is shown to catch a specimen of the defect.
 * RED AT BASE: W159B_ROOT=<base tree> runs the same checks against the pre-wave tree. No packets, no boundary and no documents
 * exist there, so it goes red.
 * BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { blankComments, blankStrings, stringLiterals, stripComments } from "./strip-comments"

const ROOT = process.env.W159B_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

const MIG_DIR = "supabase/migrations"
const HEADER = "-- OWNER SQL PACKET — NOT APPLIED — Wave 159"
const APPROVAL = /^-- OWNER APPROVED AND APPLIED \S/
const READBACK = "docs/operations/WAVE159-LIVE-SECURITY-READBACK.md"
const PACKETS_DOC = "docs/operations/WAVE159-OWNER-SQL-PACKETS.md"

/** SQL is read without its full-line `--` comments (the same rule scripts/wave157-f-guard.ts applies to m1120). The packets put
 *  no trailing `--` after code, so a line comment can only be a whole line. */
const executable = (sql: string) => sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n")
const firstLine = (sql: string) => sql.split("\n", 1)[0] ?? ""

/** THE RULE of §A, as one predicate: staged SQL is admitted only as a packet or under the owner's stamp. */
const stagedSqlAdmitted = (sql: string) => firstLine(sql) === HEADER || APPROVAL.test(firstLine(sql))

function migrations(): Array<{ file: string; n: number; sql: string }> {
  const dir = join(ROOT, MIG_DIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .map((file) => ({ file, m: /^m(\d+)-.*\.sql$/.exec(file) }))
    .filter((x) => x.m)
    .map((x) => ({ file: x.file, n: Number(x.m![1]), sql: readFileSync(join(dir, x.file), "utf8") }))
}

/** The identifiers a packet CREATES, read from its executable SQL. */
function createdBy(sql: string) {
  const code = executable(sql)
  const columns: Array<{ table: string; column: string }> = []
  for (const m of code.matchAll(/ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?(\w+)\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi)) columns.push({ table: m[1], column: m[2] })
  const tables = [...code.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(\w+)/gi)].map((m) => m[1])
  const functions = [...code.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?(\w+)/gi)].map((m) => m[1])
  const triggers = [...code.matchAll(/CREATE\s+TRIGGER\s+(\w+)/gi)].map((m) => m[1])
  return { columns, tables, functions, triggers }
}

/** scripts/schema-snapshot.ts → table → columns (the generated cache; never hand-edited). */
function snapshot(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const m of raw("scripts/schema-snapshot.ts").matchAll(/^\s*"?(\w+)"?:\s*\[([^\]]*)\]/gm)) {
    out.set(m[1], new Set([...m[2].matchAll(/"(\w+)"/g)].map((c) => c[1])))
  }
  return out
}

const CODE_DIRS = ["app", "lib", "components", "hooks", "supabase/functions"]
const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/
function walk(rel: string, out: string[]) {
  const abs = join(ROOT, rel)
  if (!existsSync(abs)) return
  for (const name of readdirSync(abs)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const r = join(rel, name)
    const st = statSync(join(ROOT, r))
    if (st.isDirectory()) walk(r, out)
    else if (CODE_EXT.test(name)) out.push(r)
  }
}

/** A table, function or trigger that a packet creates is a schema-global NAME the generated cache does not hold anywhere, so a
 *  bare mention in code (comments stripped, strings kept) is a use. */
const namesInCode = (src: string, ident: string) => src.includes(ident) && new RegExp(`\\b${ident}\\b`).test(stripComments(src))

/** A COLUMN is not schema-global. `brokerage_id` is live on hundreds of tables, and a packet adding it to ONE table makes only
 *  (that table, brokerage_id) packet-only. So a column is judged by a use AGAINST ITS TABLE:
 *    · a supabase-js chain that starts at `.from("<table>")` and names the column anywhere in its calls (select / eq / insert /
 *      update / order …), nested chains on other tables excluded;
 *    · an embed `<table>(… column …)` inside a select string of any chain;
 *    · a SQL string that names the table after FROM / JOIN / UPDATE / INTO / TABLE and also names the column.
 *  Where the table cannot be resolved (a `.from(<expression>)`, a payload built outside the chain, a column list held in a
 *  constant), the mention is COUNTED as unresolved and printed under the blind spots. It is not guessed either way.
 *  Source is read through scripts/strip-comments.ts: blankComments keeps offsets (so a line number is the file's own line),
 *  blankStrings hides string contents from the structural scan, so a quoted paren or `.from(` cannot derail it. */
type PacketColumn = { table: string; column: string }
type ColumnUse = { table: string; column: string; line: number; how: "chain" | "embed" | "sql" }
const NON_TABLE_RECEIVERS = /(?:^|[^\w$.])(?:Array|Buffer|Object|Set|Map|Promise|Uint8Array|Int\d+Array|Uint\d+Array|Float\d+Array|Date|String)\s*$/

function balancedEnd(masked: string, open: number, o: string, c: string): number {
  let depth = 0
  for (let i = open; i < masked.length; i++) {
    if (masked[i] === o) depth++
    else if (masked[i] === c) { depth--; if (depth === 0) return i + 1 }
  }
  return masked.length
}

/** Every `.from(...)` chain in a file: where it starts and ends, and its table when the first argument is a string literal. */
function chainsOf(code: string, masked: string): Array<{ start: number; end: number; table: string | null }> {
  const out: Array<{ start: number; end: number; table: string | null }> = []
  for (const m of masked.matchAll(/\.from\s*\(/g)) {
    const start = m.index!
    if (NON_TABLE_RECEIVERS.test(masked.slice(Math.max(0, start - 40), start))) continue
    const open = start + m[0].length - 1
    let end = balancedEnd(masked, open, "(", ")")
    const arg = /^\(\s*(["'`])([\w.]+)\1\s*[,)]/.exec(code.slice(open, end))
    const table = arg ? arg[2].replace(/^public\./, "") : null
    for (;;) {
      const step = /^\s*[!?]?\s*\.\s*[A-Za-z_$][\w$]*/.exec(masked.slice(end))
      if (!step) break
      end += step[0].length
      const gen = /^\s*</.exec(masked.slice(end))
      if (gen) {
        const gEnd = balancedEnd(masked, end + gen[0].length - 1, "<", ">")
        if (/^\s*\(/.test(masked.slice(gEnd))) end = gEnd
      }
      const call = /^\s*\(/.exec(masked.slice(end))
      if (call) end = balancedEnd(masked, end + call[0].length - 1, "(", ")")
    }
    out.push({ start, end, table })
  }
  return out
}

const lineAt = (code: string, i: number) => code.slice(0, i).split("\n").length
const word = (w: string) => new RegExp(`\\b${w}\\b`)

/** THE RULE of §B for columns, as one function: every use of a packet-only (table, column) in this source, plus the mentions
 *  whose table could not be resolved. */
function packetColumnUses(src: string, cols: PacketColumn[]): { uses: ColumnUse[]; unresolved: number } {
  const relevant = cols.filter((c) => src.includes(c.column) && src.includes(c.table))
  if (relevant.length === 0) return { uses: [], unresolved: 0 }
  const code = blankComments(src)
  const masked = blankStrings(src)
  const chains = chainsOf(code, masked)
  const lits = stringLiterals(src)
  const uses: ColumnUse[] = []
  let unresolved = 0
  for (const { table, column } of relevant) {
    const w = word(column)
    const covered: Array<[number, number]> = []
    for (const ch of chains) {
      covered.push([ch.start, ch.end])
      if (ch.table !== table) continue
      let text = code.slice(ch.start, ch.end)
      for (const inner of chains) if (inner !== ch && inner.start > ch.start && inner.end <= ch.end) {
        text = text.slice(0, inner.start - ch.start) + " ".repeat(inner.end - inner.start) + text.slice(inner.end - ch.start)
      }
      const hit = w.exec(text)
      if (hit) uses.push({ table, column, line: lineAt(code, ch.start + hit.index), how: "chain" })
    }
    const embedSrc = `\\b${table}(?:!\\w+)?\\s*\\(([^()]*)\\)`
    const embedIn = (s: string) => [...s.matchAll(new RegExp(embedSrc, "g"))].some((e) => w.test(e[1]))
    const sql = new RegExp(`\\b(?:from|join|update|into|table)\\s+(?:public\\.)?${table}\\b`, "i")
    const sqlIn = (s: string) => sql.test(s) && w.test(s)
    for (const l of lits) {
      if (embedIn(l.text)) uses.push({ table, column, line: lineAt(code, l.start), how: "embed" })
      if (sqlIn(l.text)) uses.push({ table, column, line: lineAt(code, l.start), how: "sql" })
    }
    for (const m of code.matchAll(new RegExp(`\\b${column}\\b`, "g"))) {
      const i = m.index!
      if (covered.some(([s, e]) => i >= s && i < e)) continue
      if (lits.some((l) => i >= l.start && i < l.end && (embedIn(l.text) || sqlIn(l.text)))) continue
      unresolved++
    }
  }
  return { uses, unresolved }
}

/** The generated cache already holds, FOR THAT TABLE, schema a not-applied packet creates: a hand edit, or a packet restating
 *  live schema. Either way code could name it early. A same-named column on ANOTHER table is not that. */
const cacheAlreadyHolds = (snap: Map<string, Set<string>>, cols: PacketColumn[], tables: string[]) => [
  ...cols.filter((c) => snap.get(c.table)?.has(c.column)).map((c) => `${c.table}.${c.column}`),
  ...tables.filter((t) => snap.has(t)),
]

function main() {
  console.log(`wave159-b-guard — root ${ROOT}`)
  const all = migrations()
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
  check("POSITIVE CONTROL: the admission predicate refuses a staged file with no header, and one stamped the integrator's way (APPLIED LIVE)",
    stagedSqlAdmitted(`${HEADER}\nselect 1;`) && !stagedSqlAdmitted("-- m9999 — something\nalter table x add column y int;") &&
    !stagedSqlAdmitted("-- APPLIED LIVE 2026-12-04 via Supabase MCP\nalter table x add column y int;") &&
    stagedSqlAdmitted("-- OWNER APPROVED AND APPLIED 2026-12-05 — owner — saved result in the sheet — Wave 159\nselect 1;"))

  // ══ §B ═══════════════════════════════════════════════════════════════════
  section("§B NO CODE NAMES SCHEMA THAT EXISTS ONLY IN A PACKET")
  const snap = snapshot()
  check("POSITIVE CONTROL: the schema snapshot parses (platform_suppression_list is known with source_brokerage_id)",
    snap.get("platform_suppression_list")?.has("source_brokerage_id") === true, snap.size)
  const applied = all.filter((m) => Number.isFinite(boundary) && m.n <= boundary).map((m) => executable(m.sql)).join("\n")
  // Not-yet-live schema is whatever ANY staged file creates without the owner's stamp, header or no header. A packet that
  // lost its header is still not applied, so its schema still must not be named by code. (Measured: deriving from
  // header-carrying files only made a header-stripped m1347 hide a planted .select("origin_brokerage_id"). That was a blind
  // finder, caught by the mutant run.)
  const notLive = staged.filter((m) => !APPROVAL.test(firstLine(m.sql)))
  // Packet-only schema is TABLE-QUALIFIED. A column is packet-only on ITS table: (video_templates, brokerage_id) is, while
  // brokerage_id on every other table is live. (Measured 2026-12-07 on 1ee9eeb3a: the name-only finder read lane A4's
  // video_templates.brokerage_id as the bare name `brokerage_id` and accused thousands of action files and the generated cache.
  // A count that jumps from 0 to thousands is the finding: the check had gone blind to WHICH TABLE.)
  const createdColumns: PacketColumn[] = []
  const createdTables: string[] = []
  const packetCols: PacketColumn[] = []
  const packetNames = new Set<string>()
  for (const p of notLive) {
    const c = createdBy(p.sql)
    createdColumns.push(...c.columns)
    createdTables.push(...c.tables)
    for (const col of c.columns) if (!snap.get(col.table)?.has(col.column) && !c.tables.includes(col.table)) packetCols.push(col)
    for (const t of c.tables) if (!snap.has(t)) packetNames.add(t)
    for (const f of [...c.functions, ...c.triggers]) if (!new RegExp(`\\b${f}\\b`).test(applied)) packetNames.add(f)
  }
  console.log(`  · packet-only schema: ${packetCols.length} (table, column) pair(s): ${packetCols.map((c) => `${c.table}.${c.column}`).join(", ") || "(none)"}; ` +
    `${packetNames.size} table/function/trigger name(s): ${[...packetNames].join(", ") || "(none)"}`)
  check("the packets create schema the live cache does not hold (the denominator is not zero)", packetCols.length + packetNames.size > 0)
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
  for (const d of CODE_DIRS) walk(d, files)
  const hits: string[] = []
  const unresolvedBy: string[] = []
  for (const f of files) {
    const src = readFileSync(join(ROOT, f), "utf8")
    for (const id of packetNames) if (namesInCode(src, id)) hits.push(`${f}: ${id}`)
    const { uses, unresolved } = packetColumnUses(src, packetCols)
    for (const u of uses) hits.push(`${f}:${u.line}: ${u.table}.${u.column} (${u.how})`)
    if (unresolved > 0) unresolvedBy.push(`${f} (${unresolved})`)
  }
  console.log(`  · scanned ${files.length} source files under ${CODE_DIRS.join(", ")}; ${hits.length} use(s) of packet-only schema; ` +
    `${unresolvedBy.length} file(s) that name a packet table AND mention a packet column where the table could not be resolved (not judged — see BLIND SPOTS)`)
  if (unresolvedBy.length) console.log(`    unresolved: ${unresolvedBy.slice(0, 12).join(", ")}${unresolvedBy.length > 12 ? ", …" : ""}`)
  check("no code in app/ lib/ components/ hooks/ supabase/functions/ uses packet-only schema (a packet column against ITS table, or a packet table / function / trigger name)",
    files.length > 0 && packetCols.length + packetNames.size > 0 && hits.length === 0, hits.slice(0, 20))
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
  const brokerStmts = [...p2x.matchAll(/ALTER\s+POLICY\s+trx_broker_\w+\s+ON\s+public\.\w+[\s\S]*?;/gi)].map((m) => m[0])
  const TENANT_WIDE_TC = /array\[[^\]]*'tc'[^\]]*\]/i
  const TC_ARM = /current_user_type\(\) = 'tc' and transaction_id in \(select t\.id from public\.transactions t where[^;]*?t\.coordinator_id in \(select c\.id from public\.transaction_coordinators c where c\.user_id = auth\.uid\(\)\)[^;]*?public\.transaction_assignments ta join public\.transaction_coordinators c on c\.id = ta\.coordinator_id where c\.user_id = auth\.uid\(\)/g
  const tcArms = (s: string) => (s.match(TC_ARM) ?? []).length
  check("OC-5: Packet 2 gives a tc seat no tenant-wide reach — only its assigned deals, in USING and in WITH CHECK",
    brokerStmts.length === 2 && brokerStmts.every((s) => !TENANT_WIDE_TC.test(s) && tcArms(s) === 2), brokerStmts.map((s) => ({ tenantWideTc: TENANT_WIDE_TC.test(s), arms: tcArms(s) })))
  check("POSITIVE CONTROL: the finder sees 'tc' in the live broker array that the rollback restores, and counts no arm when the assignment half is missing",
    TENANT_WIDE_TC.test("current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])") &&
    !TENANT_WIDE_TC.test("array['broker','broker_owner','broker_admin','admin','compliance_officer']") &&
    tcArms("current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid()))") === 0)

  // ══ §E ═══════════════════════════════════════════════════════════════════
  section("§E THE OWNER'S DOCUMENTS")
  // A packet's section runs from its `## Packet N` heading to the next `## ` heading — so a file named only in the R-list or the
  // summary table is NOT a section. The staged list is read from supabase/migrations/, so a newly merged packet fails here, by
  // name, until its own section exists.
  const blocks = packetsDoc.split(/^(?=## )/m).filter((b) => /^## Packet \d+/.test(b))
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

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_B_PASS" : "WAVE159_B_FAIL")
  console.log(`BLIND SPOTS:
  · STATIC ONLY. Nothing here reads the live database. "Denied until owner approval" is held in the repository: header, stamp, and no
    code naming packet-only schema. The database refuses packet-only schema only because the packets were not run (LR09 read on
    2026-12-04).
  · The applied boundary comes from the readback document's LAST APPLIED LIVE MIGRATION line. The owner or integrator moves that
    line when a migration is applied. A stale line keeps the gate stricter, never looser.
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
  · §C and §D read Packets 1 and 2 in depth. Packets 3–6 (lanes A0, A4, T) are held here only by §A (header, boundary), §B (no
    code uses their schema) and §E (an owner section). Their own lanes' guards hold their content.`)
  if (failed > 0) process.exit(1)
}
main()
