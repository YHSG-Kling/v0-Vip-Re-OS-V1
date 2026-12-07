#!/usr/bin/env tsx
/**
 * scripts/wave159-b-guard.ts — wave 159, lane 159B. STAGED SQL IS DENIED UNTIL THE OWNER APPROVES IT (acceptance 17), AND AN
 * OPT-OUT KEEPS ITS ORIGIN (acceptance 19).
 *
 *   §A  Every migration NEWER than the last one applied live is either an OWNER SQL PACKET
 *       (first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`) or carries the owner's own approval stamp
 *       (`-- OWNER APPROVED AND APPLIED …`). The boundary is never hardcoded here. It is read from the readback document's
 *       `LAST APPLIED LIVE MIGRATION: m<N>` line (lane 159B, LIVE READ LR09). A packet never says APPLIED LIVE.
 *   §B  No code names schema that exists ONLY in a packet. The guard derives the packet-only identifiers from the packets'
 *       executable SQL (columns added, tables, functions, triggers created), minus what scripts/schema-snapshot.ts already
 *       knows, and scans the stripped source of app/ lib/ components/ hooks/ supabase/functions/. A tombstone is not a call
 *       site; a string literal is.
 *   §C  m1347 (Packet 1) keeps the m1346 foreign key, stamps an immutable origin with no FK, and refuses DELETE, TRUNCATE and
 *       every non-FK UPDATE.
 *   §D  m1348 (Packet 2) is the WAVE156 §R.6 text on three more deal tables, and leaves the already deal-bound
 *       trx_broker_transaction_documents alone.
 *   §E  The two documents carry what the owner needs: per packet, a BEFORE readback, the change, an AFTER readback, a rollback
 *       and who runs it. Per acceptance row, a MET / NOT MET verdict. Every LIVE READ is labelled with its UTC timestamp.
 *
 * Every absence check has a POSITIVE CONTROL: the same predicate is shown to catch a specimen of the defect.
 * RED AT BASE: W159B_ROOT=<base tree> runs the same checks against the pre-wave tree. No packets, no boundary and no documents
 * exist there, so it goes red.
 * BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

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

/** THE RULE of §B, as one predicate: does this source name the identifier in CODE (comments stripped, strings kept)? */
const namesInCode = (src: string, ident: string) => src.includes(ident) && new RegExp(`\\b${ident}\\b`).test(stripComments(src))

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
  const packetOnly = new Set<string>()
  for (const p of notLive) {
    const c = createdBy(p.sql)
    for (const { table, column } of c.columns) if (!snap.get(table)?.has(column)) packetOnly.add(column)
    for (const t of c.tables) if (!snap.has(t)) packetOnly.add(t)
    for (const f of [...c.functions, ...c.triggers]) if (!new RegExp(`\\b${f}\\b`).test(applied)) packetOnly.add(f)
  }
  console.log(`  · packet-only identifiers (${packetOnly.size}): ${[...packetOnly].join(", ") || "(none)"}`)
  check("the packets create schema the live cache does not hold (the denominator is not zero)", packetOnly.size > 0)
  const snapText = raw("scripts/schema-snapshot.ts")
  const inCache = [...packetOnly].filter((id) => new RegExp(`"${id}"`).test(snapText))
  check("the generated schema cache does not already list a packet-only identifier (a hand edit would let code pass early)", packetOnly.size > 0 && inCache.length === 0, inCache)
  const files: string[] = []
  for (const d of CODE_DIRS) walk(d, files)
  const hits: string[] = []
  for (const f of files) {
    const src = readFileSync(join(ROOT, f), "utf8")
    for (const id of packetOnly) if (namesInCode(src, id)) hits.push(`${f}: ${id}`)
  }
  console.log(`  · scanned ${files.length} source files under ${CODE_DIRS.join(", ")}`)
  check("no code in app/ lib/ components/ hooks/ supabase/functions/ names a packet-only identifier", files.length > 0 && packetOnly.size > 0 && hits.length === 0, hits.slice(0, 20))
  const specimenCall = `const { data, error } = await db.from("platform_suppression_list").select("id, origin_brokerage_id")`
  const specimenTomb = `// m1347 adds origin_brokerage_id — not live yet; read it only after the owner applies the packet\nconst x = 1`
  check("POSITIVE CONTROL: the finder flags a string-literal read of a packet-only column, and does NOT flag the same name in a comment (a tombstone is not a call site)",
    namesInCode(specimenCall, "origin_brokerage_id") && !namesInCode(specimenTomb, "origin_brokerage_id"))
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
  for (const p of staged) {
    const listed = packetsDoc.includes(p.file)
    check(`${p.file} is listed in ${PACKETS_DOC}`, listed)
  }
  const blocks = packetsDoc.split(/^## Packet \d+/m).slice(1)
  const parts = ["Who runs it", "BEFORE readback", "The change", "AFTER readback", "Rollback"]
  check("the packets document has one section per staged file", staged.length > 0 && blocks.length === staged.length, { sections: blocks.length, staged: staged.length })
  const missing = blocks.flatMap((b, i) => parts.filter((p) => !b.includes(p)).map((p) => `Packet ${i + 1}: ${p}`))
  check("each packet section carries who runs it, a BEFORE readback, the change, an AFTER readback and a rollback", blocks.length > 0 && missing.length === 0, missing)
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
  · The SQL comment rule drops whole-line "--" comments only. A packet with code after a trailing "--" on the same line would be
    misread. The two packets contain none.
  · Packet SQL is checked for its shape, not executed. The trigger and policy behaviour is the owner's rehearsal (Packet 1
    two-tenant rehearsal; Packet 2 seat test).`)
  if (failed > 0) process.exit(1)
}
main()
