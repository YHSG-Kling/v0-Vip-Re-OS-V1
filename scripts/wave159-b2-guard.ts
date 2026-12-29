#!/usr/bin/env tsx
/**
 * scripts/wave159-b2-guard.ts — wave 159, lane 159B2. NINE OWNER SQL PACKETS (m1378, m1380–m1387) ARE DRAFTS THE OWNER RUNS,
 * AND EACH ONE NAMES ONLY WHAT EXISTS.
 *
 * Run: `npx tsx scripts/wave159-b2-guard.ts` (key `test:wave159-b2`; the brief forbids editing package.json, so the key is
 * not registered there — the integrator adds it).
 *
 * Per packet file (found by number in supabase/migrations/, never by a hardcoded slug):
 *   §1  The first line is ADMITTED — exactly the NOT APPLIED header, or the owner's stamp once the integrator applied the packet —
 *       read through scripts/packet-register.ts stagedState (no second regex), and no OTHER line claims APPLIED LIVE / OWNER
 *       APPROVED AND APPLIED / MET. (Until 2026-12-15 §1 required the NOT APPLIED header, so the stamp would have turned it red
 *       because the work finished — a waypoint pin, CLAUDE.md §2.)
 *   §2  Every table the EXECUTABLE SQL names (`ON public.X`, `FROM|JOIN public.X`) is in LIVE_TABLES (scripts/live-tables.ts);
 *       every `alias.column` whose alias is bound in the same statement to `public.X alias`, and every NEW./OLD. column of a
 *       trigger function, is a column of that table in SCHEMA_SNAPSHOT (scripts/schema-snapshot.ts).
 *   §3  Every executable DROP POLICY has a CREATE POLICY of the same name on the same table.
 *   §4  A `-- ROLLBACK` block is present, and the executable SQL is one BEGIN; … COMMIT; unit.
 *   §5  By state (packet-register stagedCacheProblems). UNAPPLIED: packet-only schema is not used by code — a function, trigger
 *       or table a packet CREATEs, or a column it ADDs that the snapshot lacks, is named nowhere in app/ lib/ components/ hooks/
 *       supabase/functions/ (comments stripped with scripts/strip-comments.ts — a tombstone is not a call site; a string literal
 *       IS, so strings are kept), and nothing it creates is in a generated cache. STAMPED: everything it creates that a cache
 *       records is in the regenerated caches, and code may name it.
 *   §6  The packets document has the file's `## Packet — m<NNNN>: … (lane 159B2)` section, with a positive AND a negative
 *       AFTER result and a rollback; each row of its session-writer register names a file that exists and exported function
 *       names that occur in that file's comment-stripped source.
 *
 * POSITIVE CONTROLS (§PC): each predicate is shown to catch a planted specimen of its defect — a packet missing the header, a
 * DROP POLICY with no CREATE, a table that does not exist, a column that does not exist, a missing rollback, a code use of a
 * packet-only function, and a register row naming a function the file does not contain.
 *
 * BLIND SPOTS (printed at the end): a BARE column inside a policy expression (no alias) is not resolved here — the lane's
 * live parse proof (LIVE READ 2026-12-07T21:39:31Z) evaluated each expression instead; a trigger body is not executed; a
 * function a policy calls is not checked against pg_proc (the generated caches hold no function list).
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { LIVE_TABLES } from "./live-tables"
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"
import { stripComments } from "./strip-comments"
import { HEADER, bodyClaimsApplied, schemaCaches, stagedCacheProblems, stagedState, twoStateControl } from "./packet-register"

const ROOT = process.cwd()
const PACKETS = [1378, 1380, 1381, 1382, 1383, 1384, 1385, 1386, 1387]
const DOC = "docs/operations/WAVE159-OWNER-SQL-PACKETS.md"
const CODE_DIRS = ["app", "lib", "components", "hooks", "supabase/functions"]

let failed = 0
let passed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    passed++
    console.log(`  ok   ${name}`)
  } else {
    failed++
    console.log(`  FAIL ${name}${detail === undefined ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`)
  }
}

// ── the predicates (each one a pure function of text, so the positive controls exercise exactly the code that judges) ──

/** Whole-line SQL comments removed (the same rule scripts/wave159-b-guard.ts applies to packets). */
const executable = (sql: string) => sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n")

function headerProblems(sql: string): string[] {
  const out: string[] = []
  if (stagedState(sql) === null) out.push(`first line is neither the NOT APPLIED header nor the owner's stamp`)
  if (bodyClaimsApplied(sql).length) out.push(`a line other than the first claims to be applied`)
  if (/\bverdict:\s*MET\b|\bstatus:\s*MET\b/i.test(sql)) out.push(`claims MET`)
  return out
}

const LIVE = new Set(LIVE_TABLES)
const SNAP = new Map(Object.entries(SCHEMA_SNAPSHOT).map(([t, cols]) => [t, new Set(cols)]))
const CACHES = schemaCaches(ROOT)

/**
 * A column the snapshot lacks is admitted in ONE case only (lane QS, 2026-12-15): another staged OWNER SQL PACKET adds it, AND
 * this packet refuses to run without it — an executable `IF NOT EXISTS (SELECT 1 FROM information_schema.columns … table_name =
 * '<table>' … column_name = '<column>') … RAISE EXCEPTION` step. m1383's tc arm reads transaction_assignments.ended_at, which
 * m1415 adds (owner R6 ruling: an ENDED assignment admits nobody). Without the refusal it is still a nonexistent column.
 */
function refusesWithout(sql: string, table: string, column: string): boolean {
  return new RegExp(`IF\\s+NOT\\s+EXISTS\\s*\\(\\s*SELECT\\s+1\\s+FROM\\s+information_schema\\.columns\\s+WHERE[^)]*table_name\\s*=\\s*'${table}'[^)]*` +
    `column_name\\s*=\\s*'${column}'[^)]*\\)\\s*THEN\\s+RAISE\\s+EXCEPTION`, "i").test(executable(sql))
}

function schemaProblems(sql: string, live: Set<string> = LIVE, snap: Map<string, Set<string>> = SNAP,
  stagedAdds: Map<string, Set<string>> = new Map()): string[] {
  const out: string[] = []
  const code = executable(sql)
  for (const m of code.matchAll(/\b(?:ON|FROM|JOIN|REFERENCES)\s+public\.(\w+)/gi)) {
    if (!live.has(m[1])) out.push(`table public.${m[1]} is not a live table`)
  }
  // alias.column, per statement. A plpgsql body is one statement here (its inner `;` split it, which only narrows binding).
  for (const stmt of code.split(";")) {
    const bound = new Map<string, Set<string>>()
    for (const m of stmt.matchAll(/\b(?:FROM|JOIN)\s+public\.(\w+)\s+(?:AS\s+)?([a-z_]\w*)/gi)) {
      const alias = m[2].toLowerCase()
      if (/^(where|on|join|left|inner|using|with|and|or)$/.test(alias)) continue
      if (!bound.has(alias)) bound.set(alias, new Set())
      bound.get(alias)!.add(m[1])
    }
    for (const m of stmt.matchAll(/\b([a-z_]\w*)\.([a-z_]\w*)\b/gi)) {
      const tables = bound.get(m[1].toLowerCase())
      if (!tables) continue
      if ([...tables].some((t) => snap.get(t)?.has(m[2]))) continue
      if ([...tables].some((t) => stagedAdds.get(t)?.has(m[2]) && refusesWithout(sql, t, m[2]))) continue
      out.push(`${m[1]}.${m[2]} is not a column of ${[...tables].join("/")}`)
    }
  }
  // NEW./OLD. columns of a trigger function → the table the trigger is created ON.
  const triggerTables = [...code.matchAll(/CREATE\s+TRIGGER\s+\w+[\s\S]*?\bON\s+public\.(\w+)/gi)].map((m) => m[1])
  const rowRefs = [...code.matchAll(/\b(?:NEW|OLD)\.([a-z_]\w*)/g)].map((m) => m[1])
  if (rowRefs.length && !triggerTables.length) out.push(`NEW./OLD. used with no CREATE TRIGGER`)
  for (const col of new Set(rowRefs)) {
    if (!triggerTables.some((t) => snap.get(t)?.has(col))) out.push(`NEW/OLD.${col} is not a column of ${triggerTables.join("/")}`)
  }
  return [...new Set(out)]
}

function dropCreateProblems(sql: string): string[] {
  const code = executable(sql)
  const created = new Set([...code.matchAll(/CREATE\s+POLICY\s+(\w+)\s+ON\s+public\.(\w+)/gi)].map((m) => `${m[1]}@${m[2]}`))
  return [...code.matchAll(/DROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?(\w+)\s+ON\s+public\.(\w+)/gi)]
    .filter((m) => !created.has(`${m[1]}@${m[2]}`))
    .map((m) => `DROP POLICY ${m[1]} ON ${m[2]} has no CREATE`)
}

function rollbackProblems(sql: string): string[] {
  const out: string[] = []
  if (!/^-- ROLLBACK\b/m.test(sql)) out.push(`no -- ROLLBACK block`)
  const code = executable(sql).trim()
  if (!/^BEGIN;/.test(code)) out.push(`executable SQL does not open with BEGIN;`)
  if (!/COMMIT;$/.test(code)) out.push(`executable SQL does not close with COMMIT;`)
  return out
}

/** Names the packet CREATEs (functions, triggers, tables) and columns it ADDs that the snapshot does not hold. */
function packetOnlyNames(sql: string, snap: Map<string, Set<string>> = SNAP): string[] {
  const code = executable(sql)
  const names = [
    ...[...code.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?(\w+)/gi)].map((m) => m[1]),
    ...[...code.matchAll(/CREATE\s+TRIGGER\s+(\w+)/gi)].map((m) => m[1]),
    ...[...code.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(\w+)/gi)].map((m) => m[1]),
  ]
  for (const m of code.matchAll(/ALTER\s+TABLE\s+(?:ONLY\s+)?public\.(\w+)\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi)) {
    if (!snap.get(m[1])?.has(m[2])) names.push(m[2])
  }
  return [...new Set(names)]
}

function codeUses(name: string, files: Array<{ file: string; code: string }>): string[] {
  const re = new RegExp(`\\b${name}\\b`)
  return files.filter((f) => re.test(f.code)).map((f) => f.file)
}

interface RegisterRow { file: string; fns: string[] }
function registerOf(section: string): RegisterRow[] {
  const at = section.indexOf("**Code waiting on this packet")
  if (at < 0) return []
  const rows: RegisterRow[] = []
  for (const line of section.slice(at).split("\n").slice(1)) {
    if (!line.startsWith("|")) {
      if (rows.length || line.trim() === "") { if (rows.length && line.trim() === "") break; continue }
      break
    }
    const cells = line.split("|").slice(1, -1).map((c) => c.trim())
    if (cells[0] === "File" || /^-+$/.test(cells[0])) continue
    const file = (cells[0].match(/`([^`]+)`/) ?? [])[1] ?? cells[0]
    const fns = [...(cells[1] ?? "").matchAll(/`([A-Za-z_$][\w$]*)`/g)].map((m) => m[1])
    rows.push({ file, fns })
  }
  return rows
}

function registerProblems(rows: RegisterRow[], read: (f: string) => string | null): string[] {
  const out: string[] = []
  for (const r of rows) {
    const src = read(r.file)
    if (src === null) { out.push(`register file ${r.file} does not exist`); continue }
    if (!r.fns.length) out.push(`register row for ${r.file} names no function`)
    const code = stripComments(src)
    for (const fn of r.fns) if (!new RegExp(`\\b${fn.replace(/\$/g, "\\$")}\\b`).test(code)) out.push(`${fn} not in ${r.file}`)
  }
  return out
}

function sectionProblems(section: string | undefined): string[] {
  if (!section) return [`no ## Packet section`]
  const out: string[] = []
  if (!/\bpositive\b/i.test(section)) out.push(`section has no positive AFTER result`)
  if (!/\bnegative\b/i.test(section)) out.push(`section has no negative AFTER result`)
  if (!/\brollback\b/i.test(section)) out.push(`section has no rollback`)
  if (!/\bWho runs it\b/i.test(section)) out.push(`section does not say who runs it`)
  return out
}

// ── the tree ──
function walk(rel: string, out: string[]) {
  const abs = join(ROOT, rel)
  if (!existsSync(abs)) return
  for (const name of readdirSync(abs)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const r = join(rel, name)
    const st = statSync(join(ROOT, r))
    if (st.isDirectory()) walk(r, out)
    else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name)) out.push(r)
  }
}
const readOrNull = (f: string) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : null)

const migDir = join(ROOT, "supabase/migrations")
const migFiles = readdirSync(migDir)
/** Columns a staged OWNER SQL PACKET adds that the snapshot does not hold: table → columns (read from the files, never a list). */
const STAGED_ADDS = new Map<string, Set<string>>()
for (const f of migFiles.filter((x) => x.endsWith(".sql"))) {
  const sql = readFileSync(join(migDir, f), "utf8")
  if (stagedState(sql) !== "unapplied") continue
  for (const m of executable(sql).matchAll(/ALTER\s+TABLE\s+(?:ONLY\s+)?public\.(\w+)\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi)) {
    if (SNAP.get(m[1])?.has(m[2])) continue
    if (!STAGED_ADDS.has(m[1])) STAGED_ADDS.set(m[1], new Set())
    STAGED_ADDS.get(m[1])!.add(m[2])
  }
}
const doc = readOrNull(DOC) ?? ""
const sections = new Map<number, string>()
for (const block of doc.split(/^(?=## )/m)) {
  const m = block.match(/^## Packet — m(\d+):.*\(lane 159B2\)/)
  if (m) sections.set(Number(m[1]), block)
}
const codeFiles: Array<{ file: string; code: string }> = []
{
  const list: string[] = []
  for (const d of CODE_DIRS) walk(d, list)
  for (const f of list) codeFiles.push({ file: f, code: stripComments(readFileSync(join(ROOT, f), "utf8")) })
}

console.log(`wave159-b2-guard — ${PACKETS.length} packets, ${codeFiles.length} code files scanned, ${LIVE.size} live tables`)
let registerRows = 0
let packetOnly = 0
for (const n of PACKETS) {
  const hits = migFiles.filter((f) => f.startsWith(`m${n}-`) && f.endsWith(".sql"))
  console.log(`\nm${n}`)
  check(`m${n}: exactly one file`, hits.length === 1, hits)
  if (hits.length !== 1) continue
  const sql = readFileSync(join(migDir, hits[0]), "utf8")
  const h = headerProblems(sql); check(`m${n} §1 admitted head (${stagedState(sql) ?? "neither"}: NOT APPLIED, or the owner's stamp), no other line claims applied/MET`, !h.length, h)
  const s = schemaProblems(sql, LIVE, SNAP, STAGED_ADDS)
  check(`m${n} §2 names only live tables and snapshot columns (or a staged packet's column it refuses to run without)`, !s.length, s)
  const d = dropCreateProblems(sql); check(`m${n} §3 every DROP POLICY has its CREATE`, !d.length, d)
  const r = rollbackProblems(sql); check(`m${n} §4 rollback present; one BEGIN…COMMIT unit`, !r.length, r)
  const state = stagedCacheProblems(sql, CACHES)
  if (state.state === "stamped") {
    check(`m${n} §5 STAMPED — what it creates that a cache records (${state.cacheable}) is in the regenerated caches; code may name it now`, !state.problems.length, state.problems)
  } else {
    const names = packetOnlyNames(sql)
    packetOnly += names.length
    const uses = names.flatMap((nm) => codeUses(nm, codeFiles).map((f) => `${nm} in ${f}`))
    check(`m${n} §5 UNAPPLIED — packet-only schema (${names.length}: ${names.join(", ") || "none"}) used by no code, and none of it cached`, !uses.length && !state.problems.length, [...uses, ...state.problems])
  }
  const sec = sections.get(n)
  const sp = sectionProblems(sec); check(`m${n} §6 doc section with who-runs, positive, negative, rollback`, !sp.length, sp)
  const rows = sec ? registerOf(sec) : []
  registerRows += rows.length
  const rp = registerProblems(rows, readOrNull)
  check(`m${n} §6 register (${rows.length} rows) names real files and functions`, !rp.length, rp)
}

// ── §PC positive controls ──
console.log(`\n§PC positive controls`)
const good = readFileSync(join(migDir, migFiles.find((f) => f.startsWith("m1387-"))!), "utf8")
check(`PC1 a packet missing the header is caught`, headerProblems(good.split("\n").slice(1).join("\n")).length > 0)
check(`PC2 a packet claiming APPLIED LIVE is caught`, headerProblems(`${HEADER}\n-- APPLIED LIVE 2026-12-08\n`).length > 0)
check(`PC2b a STAMPED packet whose body claims APPLIED LIVE as well is still caught (only the first line may say it ran)`,
  headerProblems(`-- OWNER APPROVED AND APPLIED 2026-12-15 via x\n-- APPLIED LIVE 2026-12-15\n`).length > 0)
{
  // §1 + §5 in BOTH states, on every real packet of this guard and on m1415 (whose staged column §2 admits for m1383): the rule
  // admits the packet headed NOT APPLIED with caches before the apply and stamped with regenerated caches, refuses each head against
  // the other caches where the packet creates anything a cache records, and refuses every near-miss head (packet-register
  // twoStateControl, which also checks that APPROVAL admits the integrator's stamp).
  const judge = (c: string, k: typeof CACHES) => [...headerProblems(c), ...stagedCacheProblems(c, k).problems]
  const bad: string[] = []
  for (const n of [...PACKETS, 1415]) {
    const f = migFiles.find((x) => x.startsWith(`m${n}-`) && x.endsWith(".sql"))
    if (!f) { bad.push(`m${n}: no file`); continue }
    for (const p of twoStateControl(readFileSync(join(migDir, f), "utf8"), CACHES, judge)) bad.push(`m${n}: ${p}`)
  }
  check(`PC2c TWO STATES — §1/§5 admit each packet NOT APPLIED before the apply and STAMPED after the regeneration, and refuse the crossed caches and every near-miss head (${PACKETS.length + 1} packets)`, !bad.length, bad)
}
check(`PC3 a DROP POLICY with no CREATE is caught`,
  dropCreateProblems(`BEGIN;\nDROP POLICY avp_brokerage ON public.agent_voice_profiles;\nCOMMIT;\n`).length === 1)
check(`PC4 a nonexistent table is caught`,
  schemaProblems(`ALTER POLICY p ON public.open_houses_phantom_zz USING (true);`).some((p) => p.includes("open_houses_phantom_zz")))
check(`PC5 a nonexistent alias column is caught`,
  schemaProblems(`ALTER POLICY p ON public.agents USING (id IN (SELECT a.id FROM public.agents a WHERE a.no_such_col_zz = 1));`)
    .some((p) => p.includes("no_such_col_zz")))
{
  const arm = `SELECT 1 FROM public.transaction_assignments ta WHERE ta.coordinator_id = 1 AND ta.ended_at IS NULL;`
  const step0 = `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments' AND column_name = 'ended_at') THEN RAISE EXCEPTION 'x'; END IF; END $$;\n`
  const adds = new Map([["transaction_assignments", new Set(["ended_at"])]])
  const snapNoEnded = new Map(SNAP); snapNoEnded.set("transaction_assignments", new Set([...(SNAP.get("transaction_assignments") ?? [])].filter((c) => c !== "ended_at")))
  check(`PC5b a staged packet's column is caught WITHOUT a step-0 refusal, admitted WITH one, and still caught when no packet adds it`,
    schemaProblems(arm, LIVE, snapNoEnded, adds).some((p) => p.includes("ended_at")) &&
    schemaProblems(step0 + arm, LIVE, snapNoEnded, adds).length === 0 &&
    schemaProblems(step0 + arm, LIVE, snapNoEnded, new Map()).some((p) => p.includes("ended_at")))
}
check(`PC6 a nonexistent NEW. column of a trigger is caught`,
  schemaProblems(`CREATE FUNCTION public.f() RETURNS trigger AS $$ BEGIN IF NEW.no_such_col_zz THEN END IF; END $$;\nCREATE TRIGGER t BEFORE UPDATE ON public.agents FOR EACH ROW EXECUTE FUNCTION public.f();`)
    .some((p) => p.includes("no_such_col_zz")))
check(`PC7 a missing rollback is caught`, rollbackProblems(good.replace(/^-- ROLLBACK/m, "-- ROLLBAK")).length > 0)
check(`PC8 a code use of a packet-only function is caught`,
  codeUses("closing_disclosure_agreement_approval_is_the_approvers",
    [{ file: "planted.ts", code: stripComments(`await db.rpc("closing_disclosure_agreement_approval_is_the_approvers")`) }]).length === 1)
check(`PC9 a tombstone naming it is NOT a use`,
  codeUses("closing_disclosure_agreement_approval_is_the_approvers",
    [{ file: "planted.ts", code: stripComments(`// closing_disclosure_agreement_approval_is_the_approvers lives in m1380\nexport const x = 1`) }]).length === 0)
check(`PC10 a register row naming a function the file lacks is caught`,
  registerProblems([{ file: "scripts/live-tables.ts", fns: ["noSuchExportedFunctionZz"] }], readOrNull).length === 1)
check(`PC11 a register row naming a missing file is caught`,
  registerProblems([{ file: "lib/no/such/file-zz.ts", fns: ["x"] }], readOrNull).length === 1)
check(`PC12 the register parser reads a planted table`,
  registerOf("**Code waiting on this packet (x):**\n\n| File | Exported function | a |\n|---|---|---|\n| `lib/a.ts` | `f`, `g` | w |\n\nnext")
    .flatMap((r) => r.fns).join(",") === "f,g")
check(`PC13 a section with no negative result is caught`, sectionProblems("Who runs it. Positive: x. Rollback: y.").length === 1)

console.log(`\nBLIND SPOTS: bare (unaliased) columns inside policy expressions are not resolved here (live parse proof 21:39:31Z covers`)
console.log(`  them); trigger bodies are not executed; functions a policy calls are not checked against pg_proc. Denominators: ${PACKETS.length}`)
console.log(`  packets, ${packetOnly} packet-only names, ${registerRows} register rows, ${codeFiles.length} code files.`)
console.log(`\nwave159-b2-guard: ${passed} passed, ${failed} failed`)
console.log(`W159B2_EXIT=${failed ? 1 : 0}`)
process.exit(failed ? 1 : 0)
