/**
 * scripts/packet-register.ts — wave 159, lane 159B. THE ONE READER OF OWNER SQL PACKETS AND THEIR REGISTER.
 *
 * Two guards judge code that names schema a NOT APPLIED owner SQL packet creates:
 *   · scripts/wave159-b-guard.ts §B — every such use must be a REGISTERED PENDING USE;
 *   · scripts/schema-drift-guard.ts Layer 2 — a column absent from scripts/schema-snapshot.ts is drift.
 * They agree through THIS module and nothing else. There is no list of names here and none in either guard: the packet-only
 * schema is derived from the packet files (supabase/migrations/, newer than the readback document's LAST APPLIED LIVE MIGRATION
 * line, without the owner's stamp), and the register is the `Code waiting on this packet:` table in each packet's own
 * `## Packet` section of docs/operations/WAVE159-OWNER-SQL-PACKETS.md.
 *
 * acceptedPendingUses() is what schema-drift asks. A (file, table.column) is accepted ONLY when
 *   (a) a NOT APPLIED packet file creates exactly that table.column (and the snapshot does not hold it),
 *   (b) the use, at that file and exported function, read or write, has exactly one register row in that packet's section,
 *   (c) the row's proof exists — a package.json guard key whose comment-stripped source holds the assertion id that DRIVES the
 *       absent-column answer (42703 / PGRST204) through that function and shows it is relayed, so an absent column cannot
 *       silently break a working path (CLAUDE.md §3) — and its packet file still says NOT APPLIED.
 * Delete, rename or stamp the packet and (a) or (c) fails, so the column is drift again. No allow-list, no baseline.
 *
 * Also here: privilegedListsOf(), the parser for the `privileged constant text[] := ARRAY[...]` lists and the self-service
 * `GRANT UPDATE (...)` lists inside the Wave 159 reach packets — the one place the census rule reads them from.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import ts from "typescript"
import { blankComments, blankStrings, stringLiterals, stripComments } from "./strip-comments"
import { LIVE_TABLES } from "./live-tables"
import { CHECK_VOCABULARIES } from "./check-vocabularies"

export const MIG_DIR = "supabase/migrations"
export const HEADER = "-- OWNER SQL PACKET — NOT APPLIED — Wave 159"
export const APPROVAL = /^-- OWNER APPROVED AND APPLIED \S/
export const READBACK = "docs/operations/WAVE159-LIVE-SECURITY-READBACK.md"
export const PACKETS_DOC = "docs/operations/WAVE159-OWNER-SQL-PACKETS.md"

/** SQL is read without its full-line `--` comments (the same rule scripts/wave157-f-guard.ts applies to m1120). The packets put
 *  no trailing `--` after code, so a line comment can only be a whole line. */
export const executable = (sql: string) => sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n")
export const firstLine = (sql: string) => sql.split("\n", 1)[0] ?? ""

/** THE RULE of §A, as one predicate: staged SQL is admitted only as a packet or under the owner's stamp. */
export const stagedSqlAdmitted = (sql: string) => firstLine(sql) === HEADER || APPROVAL.test(firstLine(sql))

/* ══ THE TWO STATES OF A STAGED PACKET (wave 159 lane QS, phase-2 prep, 2026-12-15) ═══════════════════════════════════════════
 * When the integrator applies a packet it replaces the NOT APPLIED header with the owner's stamp. A guard pinned to "the first line
 * is exactly NOT APPLIED" then goes red BECAUSE the work finished — a waypoint pin (CLAUDE.md §2). Every guard that judges a
 * staged packet's head asks THESE instead. They read the state through stagedSqlAdmitted and nothing else (no second regex), and
 * each state has its own truth: UNAPPLIED — nothing the packet creates is in a generated cache, so code must still degrade
 * visibly without it; STAMPED — everything it creates that a cache records IS in the regenerated cache (scripts/schema-snapshot.ts,
 * scripts/live-tables.ts, scripts/check-vocabularies.ts). A head that is neither is refused in both. */
export type StagedState = "unapplied" | "stamped"
export function stagedState(sql: string): StagedState | null {
  if (!stagedSqlAdmitted(sql)) return null
  return firstLine(sql) === HEADER ? "unapplied" : "stamped"
}
/** The stamp's form, as the integrator writes it (2026-12-15). APPROVAL must admit it; every two-state control re-heads with it. */
export const STAMP_SPECIMEN = "-- OWNER APPROVED AND APPLIED 2026-12-15 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — …"
/** Heads close to one of the two admitted forms and equal to neither. Each must read as state null. */
export const NEAR_MISS_HEADS: readonly string[] = [
  "-- OWNER SQL PACKET — APPLIED — Wave 159",
  `${HEADER} `,
  ` ${HEADER}`,
  "-- OWNER SQL PACKET — NOT APPLIED",
  "-- OWNER APPROVED AND APPLIED",
  "-- OWNER APPROVED AND APPLIED ",
  "-- owner approved and applied 2026-12-15 via Supabase MCP",
  "-- APPLIED LIVE 2026-12-15",
]
/** The same packet under another first line: a control re-heads the REAL packet, never a toy. */
export const withFirstLine = (sql: string, line: string) => { const i = sql.indexOf("\n"); return i < 0 ? line : line + sql.slice(i) }
/** Lines after the first that claim the packet ran. Only the first line may say so, and only as the owner's stamp. */
export const bodyClaimsApplied = (sql: string) => sql.split("\n").slice(1).filter((l) => /APPLIED LIVE|OWNER APPROVED AND APPLIED/i.test(l))

/** The generated caches a packet's objects land in once it is applied and they are regenerated. */
export type SchemaCaches = { snap: Map<string, Set<string>>; live: ReadonlySet<string>; vocab: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> }
export const schemaCaches = (root: string): SchemaCaches => ({ snap: snapshot(root), live: new Set(LIVE_TABLES), vocab: CHECK_VOCABULARIES })

/** Every `ALTER TABLE … ADD CONSTRAINT … CHECK (<column> IN (…) | <column> = ANY (ARRAY[…]))` a packet sets, with its values. A CHECK
 *  that is not one column's value list (a shape check, a range) is not a vocabulary and is not returned. */
export function checkVocabulariesOf(sql: string): Array<{ table: string; column: string; values: string[] }> {
  const code = executable(sql)
  const out: Array<{ table: string; column: string; values: string[] }> = []
  for (const m of code.matchAll(/ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?(\w+)\s+ADD\s+CONSTRAINT\s+\w+\s+CHECK\s*\(/gi)) {
    const open = m.index! + m[0].length - 1
    const body = code.slice(open + 1, balancedEnd(code, open, "(", ")") - 1)
    const col = /^\s*\(?\s*(\w+)\s*(?:::\s*text\s*)?(?:IN\s*\(|=\s*ANY\s*\()/i.exec(body)
    if (!col) continue
    out.push({ table: m[1], column: col[1].toLowerCase(), values: [...new Set([...body.matchAll(/'([^']*)'/g)].map((v) => v[1]))].sort() })
  }
  return out
}

/** THE STATE RULE against the caches. `cacheable` counts what a cache records (added columns, new tables, CHECK vocabularies);
 *  functions, triggers, policies, grants, partial/expression indexes and data rows are recorded by none, so a packet of only those
 *  has cacheable 0 and its state is the admitted head plus the guard's own shape checks. */
export function stagedCacheProblems(sql: string, caches: SchemaCaches): { state: StagedState | null; cacheable: number; problems: string[] } {
  const state = stagedState(sql)
  const c = createdBy(sql)
  const cols = c.columns.filter((x) => !c.tables.includes(x.table))
  const checks = checkVocabulariesOf(sql)
  const problems: string[] = []
  if (state === null) problems.push(`first line is neither the NOT APPLIED header nor the owner's stamp: "${firstLine(sql).slice(0, 80)}"`)
  for (const x of cols) {
    const cached = !!caches.snap.get(x.table)?.has(x.column)
    if (state === "unapplied" && cached) problems.push(`${x.table}.${x.column} is already in scripts/schema-snapshot.ts — the packet ran (stamp it) or the cache was hand-edited`)
    if (state === "stamped" && !cached) problems.push(`${x.table}.${x.column} is not in scripts/schema-snapshot.ts — regenerate it after the apply (CLAUDE.md §3)`)
  }
  for (const t of c.tables) {
    const inSnap = caches.snap.has(t), inLive = caches.live.has(t)
    if (state === "unapplied" && (inSnap || inLive)) problems.push(`${t} is already in ${inSnap ? "scripts/schema-snapshot.ts" : "scripts/live-tables.ts"} — the packet ran (stamp it) or the cache was hand-edited`)
    if (state === "stamped" && !(inSnap && inLive)) problems.push(`${t} is not in ${!inSnap ? "scripts/schema-snapshot.ts" : "scripts/live-tables.ts"} — regenerate it after the apply (CLAUDE.md §3)`)
  }
  for (const k of checks) {
    const cached = new Set(caches.vocab[k.table]?.[k.column] ?? [])
    const missing = k.values.filter((v) => !cached.has(v))
    if (state === "unapplied" && missing.length === 0 && cached.size === k.values.length) problems.push(`${k.table}.${k.column}: scripts/check-vocabularies.ts already holds exactly this packet's CHECK — the packet ran (stamp it) or the cache was hand-edited`)
    if (state === "stamped" && missing.length) problems.push(`${k.table}.${k.column}: ${missing.join(", ")} not in scripts/check-vocabularies.ts — regenerate it after the apply (CLAUDE.md §3)`)
  }
  return { state, cacheable: cols.length + c.tables.length + checks.length, problems }
}

/** A copy of the caches with everything the packet creates PRESENT (as after a regeneration) or ABSENT (as before the apply; a
 *  CHECK vocabulary is then the packet's list less its last value — a cache that was not regenerated). */
export function cachesAround(sql: string, caches: SchemaCaches, present: boolean): SchemaCaches {
  const c = createdBy(sql)
  const snap = new Map([...caches.snap].map(([t, s]) => [t, new Set(s)] as [string, Set<string>]))
  const live = new Set(caches.live)
  const vocab: Record<string, Record<string, readonly string[]>> = Object.fromEntries(Object.entries(caches.vocab).map(([t, v]) => [t, { ...v }]))
  for (const t of c.tables) { if (present) { snap.set(t, snap.get(t) ?? new Set()); live.add(t) } else { snap.delete(t); live.delete(t) } }
  for (const x of c.columns.filter((y) => !c.tables.includes(y.table))) {
    if (present) snap.set(x.table, new Set([...(snap.get(x.table) ?? []), x.column]))
    else snap.get(x.table)?.delete(x.column)
  }
  for (const k of checkVocabulariesOf(sql)) {
    vocab[k.table] = { ...(vocab[k.table] ?? {}), [k.column]: present ? [...new Set([...(vocab[k.table]?.[k.column] ?? []), ...k.values])].sort() : k.values.slice(0, -1) }
  }
  return { snap, live, vocab }
}

/** THE TWO-STATE POSITIVE CONTROL, for any guard. `judge(candidate, caches)` is the guard's own state-aware predicate (its problems;
 *  empty = passes). It must PASS the real packet headed NOT APPLIED against caches without its objects, and headed with the owner's
 *  stamp against regenerated caches; it must FAIL every near-miss head against either, and — when the packet creates something a
 *  cache records — the unapplied head against caches that already hold it and the stamped head against caches that were not
 *  regenerated. Returns what went wrong; empty means the control holds. */
export function twoStateControl(sql: string, caches: SchemaCaches, judge: (candidate: string, caches: SchemaCaches) => string[]): string[] {
  const out: string[] = []
  if (!APPROVAL.test(STAMP_SPECIMEN)) out.push("APPROVAL refuses the owner's stamp")
  const un = withFirstLine(sql, HEADER), st = withFirstLine(sql, STAMP_SPECIMEN)
  if (stagedState(un) !== "unapplied" || stagedState(st) !== "stamped") out.push("the two heads do not read as the two states")
  const before = cachesAround(sql, caches, false), after = cachesAround(sql, caches, true)
  const a = judge(un, before); if (a.length) out.push(`NOT APPLIED head with caches before the apply is refused: ${a[0]}`)
  const b = judge(st, after); if (b.length) out.push(`stamped head with regenerated caches is refused: ${b[0]}`)
  if (stagedCacheProblems(sql, caches).cacheable > 0) {
    if (!judge(un, after).length) out.push("NOT APPLIED head with caches that already hold its objects is admitted")
    if (!judge(st, before).length) out.push("stamped head with caches that were not regenerated is admitted")
  }
  for (const h of NEAR_MISS_HEADS) if (!judge(withFirstLine(sql, h), before).length || !judge(withFirstLine(sql, h), after).length) out.push(`near-miss head admitted: ${JSON.stringify(h)}`)
  return out
}

export function migrations(root: string): Array<{ file: string; n: number; sql: string }> {
  const dir = join(root, MIG_DIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .map((file) => ({ file, m: /^m(\d+)-.*\.sql$/.exec(file) }))
    .filter((x) => x.m)
    .map((x) => ({ file: x.file, n: Number(x.m![1]), sql: readFileSync(join(dir, x.file), "utf8") }))
}

/** The LEGACY-numbered migrations (`028-…sql`, `063-…sql`): older than every m-file, so they are applied history like every
 *  m-file at or below the boundary. A packet that CREATE OR REPLACEs a function one of them defines (m1370 replaces
 *  adjust_lead_score, defined by 063 and read live as LR89) changes live schema; it does not create a new name for code to
 *  wait on. Until 2026-12-07 the applied text held only m-files, so such a function read as packet-only. */
export function legacyMigrations(root: string): Array<{ file: string; sql: string }> {
  const dir = join(root, MIG_DIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((f) => f.endsWith(".sql") && !/^m\d+-/.test(f)).sort()
    .map((file) => ({ file, sql: readFileSync(join(dir, file), "utf8") }))
}

/** THE NAME RULE, once: a function or trigger a packet creates is NEW only when no applied migration text names it. */
export const isNewName = (name: string, appliedText: string) => !new RegExp(`\\b${name}\\b`).test(appliedText)

/** The identifiers a packet CREATES, read from its executable SQL. */
export function createdBy(sql: string) {
  const code = executable(sql)
  const columns: Array<{ table: string; column: string }> = []
  for (const m of code.matchAll(/ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?(\w+)\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi)) columns.push({ table: m[1], column: m[2] })
  const tables = [...code.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(\w+)/gi)].map((m) => m[1])
  const functions = [...code.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?(\w+)/gi)].map((m) => m[1])
  const triggers = [...code.matchAll(/CREATE\s+TRIGGER\s+(\w+)/gi)].map((m) => m[1])
  return { columns, tables, functions, triggers }
}

/** scripts/schema-snapshot.ts → table → columns (the generated cache; never hand-edited). */
export function snapshot(root: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  const p = join(root, "scripts/schema-snapshot.ts")
  for (const m of (existsSync(p) ? readFileSync(p, "utf8") : "").matchAll(/^\s*"?(\w+)"?:\s*\[([^\]]*)\]/gm)) {
    out.set(m[1], new Set([...m[2].matchAll(/"(\w+)"/g)].map((c) => c[1])))
  }
  return out
}

export const CODE_DIRS = ["app", "lib", "components", "hooks", "supabase/functions"]
export const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/
export function walk(root: string, rel: string, out: string[]) {
  const abs = join(root, rel)
  if (!existsSync(abs)) return
  for (const name of readdirSync(abs)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const r = join(rel, name)
    const st = statSync(join(root, r))
    if (st.isDirectory()) walk(root, r, out)
    else if (CODE_EXT.test(name)) out.push(r)
  }
}

/** A table, function or trigger that a packet creates is a schema-global NAME the generated cache does not hold anywhere, so a
 *  bare mention in code (comments stripped, strings kept) is a use. */
export const namesInCode = (src: string, ident: string) => src.includes(ident) && new RegExp(`\\b${ident}\\b`).test(stripComments(src))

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
export type PacketColumn = { table: string; column: string }
export type ColumnUse = { table: string; column: string; line: number; at: number; write: boolean; how: "chain" | "embed" | "sql" }
export const NON_TABLE_RECEIVERS = /(?:^|[^\w$.])(?:Array|Buffer|Object|Set|Map|Promise|Uint8Array|Int\d+Array|Uint\d+Array|Float\d+Array|Date|String)\s*$/

export function balancedEnd(masked: string, open: number, o: string, c: string): number {
  let depth = 0
  for (let i = open; i < masked.length; i++) {
    if (masked[i] === o) depth++
    else if (masked[i] === c) { depth--; if (depth === 0) return i + 1 }
  }
  return masked.length
}

/** Every `.from(...)` chain in a file: where it starts and ends, and its table when the first argument is a string literal. */
export function chainsOf(code: string, masked: string): Chain[] {
  const out: Chain[] = []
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

export const lineAt = (code: string, i: number) => code.slice(0, i).split("\n").length
export const word = (w: string) => new RegExp(`\\b${w}\\b`)
export type Chain = { start: number; end: number; table: string | null }
/** A chain's own text, with every chain nested inside it blanked (offsets kept). */
export function ownText(s: string, ch: Chain, chains: Chain[]): string {
  let text = s.slice(ch.start, ch.end)
  for (const inner of chains) if (inner !== ch && inner.start > ch.start && inner.end <= ch.end) {
    text = text.slice(0, inner.start - ch.start) + " ".repeat(inner.end - inner.start) + text.slice(inner.end - ch.start)
  }
  return text
}
/** A statement is a WRITE when its own chain calls insert / update / upsert / delete (read on string-blanked source, so a quoted
 *  ".update(" is not a verb), or when its SQL string inserts, updates or deletes. Everything else is a READ. */
export const chainWrites = (maskedOwn: string) => /\.\s*(?:insert|update|upsert|delete)\s*[<(]/.test(maskedOwn)
export const sqlWrites = (s: string) => /\b(?:insert\s+into|delete\s+from)\b|\bupdate\s+(?:public\.)?\w+\s+set\b/i.test(s)

/** THE RULE of §B for columns, as one function: every use of a packet-only (table, column) in this source, plus the mentions
 *  whose table could not be resolved. */
export function packetColumnUses(src: string, cols: PacketColumn[]): { uses: ColumnUse[]; unresolved: number } {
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
      const hit = w.exec(ownText(code, ch, chains))
      if (hit) uses.push({ table, column, line: lineAt(code, ch.start + hit.index), at: ch.start + hit.index, write: chainWrites(ownText(masked, ch, chains)), how: "chain" })
    }
    const embedSrc = `\\b${table}(?:!\\w+)?\\s*\\(([^()]*)\\)`
    const embedIn = (s: string) => [...s.matchAll(new RegExp(embedSrc, "g"))].some((e) => w.test(e[1]))
    const sql = new RegExp(`\\b(?:from|join|update|into|table)\\s+(?:public\\.)?${table}\\b`, "i")
    const sqlIn = (s: string) => sql.test(s) && w.test(s)
    for (const l of lits) {
      if (embedIn(l.text)) uses.push({ table, column, line: lineAt(code, l.start), at: l.start, write: false, how: "embed" })
      if (sqlIn(l.text)) uses.push({ table, column, line: lineAt(code, l.start), at: l.start, write: sqlWrites(l.text), how: "sql" })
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
export const cacheAlreadyHolds = (snap: Map<string, Set<string>>, cols: PacketColumn[], tables: string[]) => [
  ...cols.filter((c) => snap.get(c.table)?.has(c.column)).map((c) => `${c.table}.${c.column}`),
  ...tables.filter((t) => snap.has(t)),
]

/** Every mention of a packet table / function / trigger NAME in comment-blanked code, with its offset and its statement's verb. */
export function packetNameUses(src: string, names: Set<string>): Array<{ schema: string; line: number; at: number; write: boolean }> {
  const present = [...names].filter((n) => namesInCode(src, n))
  if (present.length === 0) return []
  const code = blankComments(src)
  const masked = blankStrings(src)
  const chains = chainsOf(code, masked)
  const out: Array<{ schema: string; line: number; at: number; write: boolean }> = []
  for (const n of present) for (const m of code.matchAll(new RegExp(`\\b${n}\\b`, "g"))) {
    const at = m.index!
    const inner = chains.filter((c) => at >= c.start && at < c.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
    out.push({ schema: n, line: lineAt(code, at), at, write: !!inner && chainWrites(ownText(masked, inner, chains)) })
  }
  return out
}

/* ══ THE REGISTER (integrator ruling, 2026-12-07) ══════════════════════════════════════════════════════════════════════════
 * The harm §B exists to stop is a query that names an absent column and has its refusal SWALLOWED (CLAUDE.md §3: a read that
 * fails a whole list, a write PostgREST refuses entirely). An isolated statement whose refusal is read and relayed in words works
 * before AND after the packet, which is what the owner needs. So a use of packet-only schema is allowed ONLY as a REGISTERED
 * PENDING USE: one row of a table under the fixed heading `Code waiting on this packet:` inside the creating packet's own
 * `## Packet` section of docs/operations/WAVE159-OWNER-SQL-PACKETS.md, naming file · exported function · read or write ·
 * packet-only schema · guard key · assertion id. The assertion is the one that DRIVES the absent-column answer (42703 for a read,
 * PGRST204 for a write) through that function and shows the refusal is relayed. The guard holds NO list of names: the register
 * is the document the owner reads. Four rules, each with a positive control:
 *   (1) every use in code matches exactly one row (an unregistered read or write fails);
 *   (2) every row matches a live use, and its schema is still absent from scripts/schema-snapshot.ts (else the row is STALE);
 *   (3) the row's guard key is a package.json script, and its assertion id is in that guard's comment-STRIPPED source;
 *   (4) the packet file the row sits under exists and its first line still says NOT APPLIED. */
export const REGISTER_HEADING = "Code waiting on this packet:"
export const REGISTER_COLUMNS = { file: "file", fn: "exported function", access: "read or write", schema: "packet-only schema", key: "guard key", assertion: "assertion id" } as const
export type RegisterField = keyof typeof REGISTER_COLUMNS
export type PendingUse = { packet: string; file: string; line: number; fn: string; exported: boolean; access: "read" | "write"; schema: string }
export type RegisterRow = { packet: string | null; file: string; fn: string; access: string; schema: string; key: string; assertion: string }

/** The staged file a `## Packet` section is about: its own `File:` line. */
export const packetFileOf = (block: string) => /^\**File:\**[^`\n]*`supabase\/migrations\/(m\d+-[\w.-]+\.sql)`/m.exec(block)?.[1] ?? null

/** The register rows of one `## Packet` section: the markdown table that follows the fixed heading, columns found by name. */
export function registerOf(block: string): { rows: RegisterRow[]; malformed: string[] } {
  const packet = packetFileOf(block)
  const lines = block.split("\n")
  const rows: RegisterRow[] = []
  const malformed: string[] = []
  const cells = (l: string) => l.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.replace(/`/g, "").trim())
  for (let h = 0; h < lines.length; h++) {
    if (lines[h].replace(/[*#_]/g, "").trim() !== REGISTER_HEADING) continue
    let i = h + 1
    while (i < lines.length && lines[i].trim() === "") i++
    const table: string[] = []
    while (i < lines.length && lines[i].trim().startsWith("|")) table.push(lines[i++].trim())
    if (table.length < 3 || !/^\|[\s|:-]+\|$/.test(table[1])) { malformed.push(`${packet ?? "(section with no File line)"}: "${REGISTER_HEADING}" is not followed by a table with at least one row`); continue }
    const head = cells(table[0]).map((c) => c.toLowerCase())
    const idx = Object.fromEntries(Object.entries(REGISTER_COLUMNS).map(([k, name]) => [k, head.indexOf(name)])) as Record<RegisterField, number>
    const absent = (Object.keys(REGISTER_COLUMNS) as RegisterField[]).filter((k) => idx[k] < 0).map((k) => REGISTER_COLUMNS[k])
    if (absent.length) { malformed.push(`${packet}: the register table has no column ${absent.join(", ")}`); continue }
    for (const l of table.slice(2)) {
      const c = cells(l)
      const row: RegisterRow = { packet, file: c[idx.file] ?? "", fn: c[idx.fn] ?? "", access: (c[idx.access] ?? "").toLowerCase(), schema: c[idx.schema] ?? "", key: c[idx.key] ?? "", assertion: c[idx.assertion] ?? "" }
      if (row.access !== "read" && row.access !== "write") malformed.push(`${packet}: "${l.slice(0, 80)}" — read or write must be "read" or "write"`)
      rows.push(row)
    }
  }
  return { rows, malformed }
}

/** The top-level declaration that encloses an offset: its name, and whether it is exported (TypeScript's own parser). */
export function topLevelOf(file: string, src: string): (at: number) => { fn: string; exported: boolean } {
  const kind = /\.(tsx|jsx)$/.test(file) ? ts.ScriptKind.TSX : /\.(js|mjs|cjs)$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, kind)
  return (at) => {
    const st = sf.statements.find((s) => at >= s.getStart(sf) && at < s.end)
    if (!st) return { fn: "(top level)", exported: false }
    const exported = ts.isExportAssignment(st) || (ts.canHaveModifiers(st) && (ts.getModifiers(st) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
    if (ts.isExportAssignment(st)) return { fn: "default", exported }
    if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) return { fn: st.name?.text ?? "default", exported }
    if (ts.isVariableStatement(st)) { const d = st.declarationList.declarations[0]; return { fn: ts.isIdentifier(d.name) ? d.name.text : "(destructured)", exported } }
    return { fn: "(top level)", exported: false }
  }
}

/** THE FINDER of §B, as one function: every use of packet-only schema in one source file, each attributed to its packet, its
 *  enclosing exported function and its verb, plus the count of column mentions whose table could not be resolved. */
export function pendingUsesIn(file: string, src: string, cols: PacketColumn[], names: Set<string>, createdIn: Map<string, string>): { uses: PendingUse[]; unresolved: number } {
  const { uses: colUses, unresolved } = packetColumnUses(src, cols)
  const found = [...colUses.map((u) => ({ schema: `${u.table}.${u.column}`, line: u.line, at: u.at, write: u.write })), ...packetNameUses(src, names)]
  if (found.length === 0) return { uses: [], unresolved }
  const enclosing = topLevelOf(file, src)
  return {
    uses: found.map((u) => ({ packet: createdIn.get(u.schema) ?? "(unknown packet)", file, line: u.line, ...enclosing(u.at), access: u.write ? "write" as const : "read" as const, schema: u.schema })),
    unresolved,
  }
}

export type RegisterIO = { scripts: Record<string, string>; read: (rel: string) => string | null; snap: Map<string, Set<string>> }
export const useKey = (u: { packet: string | null; file: string; fn: string; access: string; schema: string }) => `${u.file} · ${u.fn} · ${u.access} · ${u.schema} (packet ${u.packet ?? "?"})`
export const sameUse = (r: RegisterRow, u: PendingUse) => r.packet === u.packet && r.file === u.file && r.fn === u.fn && r.access === u.access && r.schema === u.schema

/** THE RULES of the register, as one function: rules (1)–(4) over the uses found in code and the rows in the document. */
export function judgeRegister(uses: PendingUse[], rows: RegisterRow[], io: RegisterIO) {
  const unregistered: string[] = []
  const stale: string[] = []
  const badProof: string[] = []
  const badPacket: string[] = []
  const distinct = new Map<string, PendingUse & { lines: number[] }>()
  for (const u of uses) { const k = useKey(u); const d = distinct.get(k); if (d) d.lines.push(u.line); else distinct.set(k, { ...u, lines: [u.line] }) }
  for (const [k, u] of distinct) {
    const where = `${u.file}:${u.lines.join(",")}`
    const n = rows.filter((r) => sameUse(r, u)).length
    if (!u.exported) unregistered.push(`${where} — ${k}: not inside an exported function, so no row can name it`)
    else if (n === 0) unregistered.push(`${where} — ${k}: no register row`)
    else if (n > 1) unregistered.push(`${where} — ${k}: ${n} register rows (must be exactly one)`)
  }
  for (const r of rows) {
    const k = useKey(r)
    const dot = r.schema.indexOf(".")
    const inCache = dot > 0 ? io.snap.get(r.schema.slice(0, dot))?.has(r.schema.slice(dot + 1)) === true : io.snap.has(r.schema)
    if (inCache) stale.push(`${k}: STALE — ${r.schema} is now in scripts/schema-snapshot.ts (packet applied, cache regenerated); remove the row`)
    else if (![...distinct.values()].some((u) => u.exported && sameUse(r, u))) stale.push(`${k}: STALE — no such use in the code any more`)
    const cmd = io.scripts[r.key]
    const guardFile = cmd ? /(?:^|\s)(scripts\/[\w./-]+\.(?:ts|mts|cts|js|mjs|cjs))(?=\s|$)/.exec(cmd)?.[1] : undefined
    const guardSrc = guardFile ? io.read(guardFile) : null
    if (!cmd) badProof.push(`${k}: guard key "${r.key}" is not a script in package.json`)
    else if (!guardFile || guardSrc === null) badProof.push(`${k}: "${r.key}" runs no guard file that exists (${cmd})`)
    else if (!r.assertion || !stripComments(guardSrc).includes(r.assertion)) badProof.push(`${k}: assertion id "${r.assertion}" is not in ${guardFile} once comments are stripped`)
    const sql = r.packet ? io.read(`${MIG_DIR}/${r.packet}`) : null
    if (sql === null) badPacket.push(`${k}: the packet file it sits under (${r.packet ?? "no File line"}) does not exist`)
    else if (firstLine(sql) !== HEADER) badPacket.push(`${k}: ${r.packet}'s first line no longer says NOT APPLIED — "${firstLine(sql).slice(0, 80)}"`)
  }
  return { distinct: [...distinct.values()], unregistered, stale, badProof, badPacket }
}

/* ══ THE DERIVATION, ONCE ═════════════════════════════════════════════════════════════════════════════════════════════════ */

const readAt = (root: string, rel: string): string | null => { const p = join(root, rel); return existsSync(p) ? readFileSync(p, "utf8") : null }

export type PacketSchema = {
  all: Array<{ file: string; n: number; sql: string }>
  boundary: number
  staged: Array<{ file: string; n: number; sql: string }>
  notLive: Array<{ file: string; n: number; sql: string }>
  applied: string
  snap: Map<string, Set<string>>
  createdColumns: PacketColumn[]
  createdTables: string[]
  packetCols: PacketColumn[]
  packetNames: Set<string>
  createdIn: Map<string, string>
}

/** The packet-only schema of a tree: what every staged, unstamped migration creates and the generated cache does not hold. */
export function packetOnlySchema(root: string): PacketSchema {
  const all = migrations(root)
  const boundaryMatch = /^LAST APPLIED LIVE MIGRATION: m(\d+)\b/m.exec(readAt(root, READBACK) ?? "")
  const boundary = boundaryMatch ? Number(boundaryMatch[1]) : NaN
  const staged = Number.isFinite(boundary) ? all.filter((m) => m.n > boundary) : []
  const applied = [...legacyMigrations(root), ...all.filter((m) => Number.isFinite(boundary) && m.n <= boundary)].map((m) => executable(m.sql)).join("\n")
  // Not-yet-live schema is whatever ANY staged file creates without the owner's stamp, header or no header. A packet that lost
  // its header is still not applied, so its schema still must not be named by code.
  const notLive = staged.filter((m) => !APPROVAL.test(firstLine(m.sql)))
  const snap = snapshot(root)
  const createdColumns: PacketColumn[] = []
  const createdTables: string[] = []
  const packetCols: PacketColumn[] = []
  const packetNames = new Set<string>()
  const createdIn = new Map<string, string>()
  for (const p of notLive) {
    const c = createdBy(p.sql)
    createdColumns.push(...c.columns)
    createdTables.push(...c.tables)
    for (const col of c.columns) if (!snap.get(col.table)?.has(col.column) && !c.tables.includes(col.table)) { packetCols.push(col); createdIn.set(`${col.table}.${col.column}`, p.file) }
    for (const t of c.tables) if (!snap.has(t)) { packetNames.add(t); createdIn.set(t, p.file) }
    for (const f of [...c.functions, ...c.triggers]) if (isNewName(f, applied)) { packetNames.add(f); createdIn.set(f, p.file) }
  }
  return { all, boundary, staged, notLive, applied, snap, createdColumns, createdTables, packetCols, packetNames, createdIn }
}

/** A packet section's heading: `## Packet <ordinal> — …`, or, for a lane that appends at the end without an ordinal (lane 159B2,
 *  so two lanes writing the same document never renumber each other), `## Packet — m<NNNN>: …` (integrator, def84159d). */
export const PACKET_SECTION = /^## Packet (?:\d+|— m\d+)/
export const packetSections = (doc: string) => doc.split(/^(?=## )/m).filter((b) => PACKET_SECTION.test(b))

/** The register, read from each `## Packet` section of the packets document (a register anywhere else is not read). */
export function packetRegister(root: string): { blocks: string[]; rows: RegisterRow[]; malformed: string[] } {
  const blocks = packetSections(readAt(root, PACKETS_DOC) ?? "")
  const parsed = blocks.map(registerOf)
  return { blocks, rows: parsed.flatMap((r) => r.rows), malformed: parsed.flatMap((r) => r.malformed) }
}

export function registerIO(root: string, snap: Map<string, Set<string>>): RegisterIO {
  let scripts: Record<string, string> = {}
  try { scripts = (JSON.parse(readAt(root, "package.json") ?? "{}") as { scripts?: Record<string, string> }).scripts ?? {} } catch { scripts = {} }
  return { scripts, read: (rel) => readAt(root, rel), snap }
}

/** What schema-drift asks: of these files, which (file, table.column) uses are REGISTERED PENDING USES that pass every rule. */
export function acceptedPendingUses(root: string, files: string[], schema: PacketSchema = packetOnlySchema(root),
  register: { rows: RegisterRow[] } = packetRegister(root), io: RegisterIO = registerIO(root, schema.snap)) {
  const uses: PendingUse[] = []
  for (const f of files) {
    const src = readAt(root, f)
    if (src === null) continue
    uses.push(...pendingUsesIn(f, src, schema.packetCols, schema.packetNames, schema.createdIn).uses)
  }
  return judgeAccepted(uses, register.rows, io)
}

/** schema-drift's question, as one predicate: is this (file, table.column) a registered pending use that passed every rule? */
export const isAcceptedPendingUse = (accepted: Map<string, string>, v: { file: string; table: string; column: string }) =>
  accepted.has(`${v.file}::${v.table}.${v.column}`)

/** The acceptance rule as one function (so its positive controls exercise exactly what schema-drift runs).
 *  schema-drift knows a use by (file, table.column) only, so a (file, schema) is accepted only when EVERY use of it in that file
 *  passes: a second, unregistered use in another function of the same file keeps the whole (file, schema) drift. */
export function judgeAccepted(uses: PendingUse[], rows: RegisterRow[], io: RegisterIO) {
  const accepted = new Map<string, string>()
  const refusedAt = new Set<string>()
  const refused: string[] = []
  const byKey = new Map<string, PendingUse[]>()
  for (const u of uses) { const k = useKey(u); byKey.set(k, [...(byKey.get(k) ?? []), u]) }
  for (const [k, group] of byKey) {
    const u = group[0]
    const at = `${u.file}::${u.schema}`
    const matching = rows.filter((r) => sameUse(r, u))
    const v = judgeRegister(group, matching, io)
    const problems = [...v.unregistered, ...v.stale, ...v.badProof, ...v.badPacket]
    if (problems.length === 0) accepted.set(at, u.packet)
    else { refused.push(`${k}: ${problems.join(" / ")}`); refusedAt.add(at) }
  }
  for (const at of refusedAt) accepted.delete(at)
  return { uses, accepted, refused }
}

/* ══ THE PRIVILEGED-COLUMN LISTS OF THE REACH PACKETS ════════════════════════════════════════════════════════════════════ */

export type PrivilegedList = { packet: string; fn: string; tables: string[]; onInsert: string[]; privileged: string[]; selfService: Map<string, string[]> }

/** Every `privileged constant text[] := ARRAY[...]` inside a CREATE FUNCTION of a packet, with the tables its function is
 *  attached to by CREATE TRIGGER, and every `GRANT UPDATE (...) ON public.<table> TO authenticated` of the same packet. */
export function privilegedListsOf(file: string, sql: string): PrivilegedList[] {
  const code = executable(sql)
  const out: PrivilegedList[] = []
  const grants = new Map<string, string[]>()
  for (const g of code.matchAll(/GRANT\s+UPDATE\s*\(([^)]*)\)\s*ON\s+(?:public\.)?(\w+)\s+TO\s+authenticated/gi)) {
    grants.set(g[2], g[1].split(",").map((c) => c.trim()).filter(Boolean))
  }
  for (const f of code.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?(\w+)\s*\([\s\S]*?\$\$([\s\S]*?)\$\$/gi)) {
    const arr = /privileged\s+constant\s+text\[\]\s*:=\s*ARRAY\[([^\]]*)\]/i.exec(f[2])
    if (!arr) continue
    const fn = f[1]
    const attached = [...code.matchAll(new RegExp(`CREATE\\s+TRIGGER\\s+\\w+\\s+((?:BEFORE|AFTER)\\s+[\\w\\s]*?)\\s+ON\\s+(?:public\\.)?(\\w+)\\s+FOR\\s+EACH\\s+ROW\\s+EXECUTE\\s+FUNCTION\\s+(?:public\\.)?${fn}\\s*\\(`, "gi"))]
    const tables = attached.map((m) => m[2])
    const onInsert = attached.filter((m) => /\bINSERT\b/i.test(m[1])).map((m) => m[2])
    const privileged = [...arr[1].matchAll(/'(\w+)'/g)].map((m) => m[1])
    out.push({ packet: file, fn, tables, onInsert, privileged, selfService: new Map(tables.filter((t) => grants.has(t)).map((t) => [t, grants.get(t)!])) })
  }
  return out
}

/** The census rule's predicate: an END-USER SESSION CLIENT write chain naming a privileged column of its table. The client is
 *  read from the receiver: `createServiceClient()` / a binding of it is SERVICE; `createClient()` from lib/supabase/server or
 *  lib/supabase/client, `resolveWriteContext()` / `actingWriteContext()` `.db`, or a browser `supabase` import is SESSION.
 *  Anything else (a parameter, a ternary, a helper's return) is UNRESOLVED and counted, never guessed. */
export type ClientClass = "service" | "session" | "unresolved"
export function clientBindings(code: string): Map<string, ClientClass> {
  const out = new Map<string, ClientClass>()
  const imports = new Map<string, string>()
  for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) for (const part of m[1].split(",")) {
    const [orig, alias] = part.trim().split(/\s+as\s+/)
    if (orig) imports.set((alias ?? orig).trim(), `${m[2]}#${orig.trim()}`)
  }
  const factory = (name: string): ClientClass | null => {
    const from = imports.get(name) ?? ""
    if (/supabase\/service#createServiceClient$/.test(from) || name === "createServiceClient") return "service"
    if (/supabase\/(server|client)#createClient$/.test(from)) return "session"
    return null
  }
  for (const m of code.matchAll(/(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*(?:await\s+)?\(?\s*(?:await\s+)?(\w+)\s*\(\s*\)/g)) {
    const c = factory(m[2])
    if (c) out.set(m[1], c)
  }
  for (const m of code.matchAll(/(?:const|let)\s+\{\s*db\s*(?::\s*(\w+))?\s*\}\s*=\s*await\s+(?:resolveWriteContext|actingWriteContext)\s*\(/g)) out.set(m[1] ?? "db", "session")
  for (const [name, from] of imports) if (/supabase\/client#supabase$/.test(from)) out.set(name, "session")
  return out
}

export type PrivilegedWrite = { file: string; line: number; table: string; column: string; client: ClientClass; receiver: string }
/** Every write chain on a table that has a privileged list, naming one of its privileged columns, classed by client. */
export function privilegedWritesIn(file: string, src: string, lists: Map<string, Set<string>>, insertGuarded: Set<string> = new Set()): PrivilegedWrite[] {
  if (![...lists.keys()].some((t) => src.includes(t))) return []
  const code = blankComments(src)
  const masked = blankStrings(src)
  const chains = chainsOf(code, masked)
  const bindings = clientBindings(code)
  const out: PrivilegedWrite[] = []
  for (const ch of chains) {
    if (!ch.table || !lists.has(ch.table)) continue
    const own = ownText(masked, ch, chains)
    // An UPDATE or an UPSERT (its DO UPDATE half) meets an update trigger; a plain INSERT meets only a trigger that fires on INSERT.
    if (!/\.\s*(?:update|upsert)\s*[<(]/.test(own) && !(insertGuarded.has(ch.table) && /\.\s*insert\s*[<(]/.test(own))) continue
    const before = code.slice(Math.max(0, ch.start - 200), ch.start)
    const rec = /([\w$]+(?:\s*\(\s*\))?)\s*(?:\.\s*schema\s*\([^)]*\)\s*)?\s*$/.exec(before.replace(/\s+$/, ""))?.[1]?.replace(/\s+/g, "") ?? "?"
    const recName = rec.replace(/\(\)$/, "")
    const client: ClientClass = rec.endsWith("()") ? (recName === "createServiceClient" ? "service" : (bindings.get(recName) ?? (/^createClient$/.test(recName) ? "session" : "unresolved")))
      : (bindings.get(recName) ?? "unresolved")
    // Only the PAYLOAD of the write call is read (a column named in a .select() or .eq() after the write is not written).
    const ownCode = ownText(code, ch, chains)
    const payloads: Array<[number, number]> = []
    for (const v of own.matchAll(/\.\s*(update|upsert|insert)\s*(?:<[^>]*>)?\s*\(/g)) {
      if (v[1] === "insert" && !insertGuarded.has(ch.table)) continue
      const open = v.index! + v[0].length - 1
      payloads.push([open, balancedEnd(own, open, "(", ")")])
    }
    for (const col of lists.get(ch.table)!) {
      const re = new RegExp(`(?:\\b${col}["']?\\s*:|[{,]\\s*${col}\\s*[,}])`)
      for (const [s, e] of payloads) {
        const hit = re.exec(ownCode.slice(s, e))
        if (hit) { out.push({ file, line: lineAt(code, ch.start + s + hit.index), table: ch.table, column: col, client, receiver: rec }); break }
      }
    }
  }
  return out
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WAVE 159, lane 159W — R2E-04 (m1472, formerly m1388 Part B): THE READ-SIDE CENSUS. m1472 takes SELECT on a table's private columns away from the
// end-user roles, so a session-client read that names one — or asks for `*`, which the database expands to every column — is
// REFUSED WHOLE (42501), not trimmed. This is the read-side sibling of privilegedWritesIn above, and it reuses the same chain
// scanner and the same client classes; it holds NO column list (the list is the packet's own `restricted constant text[]`).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
/** The column list of a packet's `restricted constant text[] := ARRAY[...]` and the table it is taken from (the packet's
 *  `REVOKE SELECT ON public.<table>`). Null when the packet carries no such list. */
export function restrictedListOf(sql: string): { table: string; restricted: string[] } | null {
  const code = executable(sql)
  const list = /\brestricted\s+constant\s+text\[\]\s*:=\s*ARRAY\s*\[([^\]]*)\]/.exec(code)
  const rev = /REVOKE\s+SELECT\s+ON\s+(?:public\.)?(\w+)\s+FROM/i.exec(code)
  if (!list) return null
  return { table: rev ? rev[1] : "listings", restricted: [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) }
}

/** The client a chain runs on, from its receiver — the same reading privilegedWritesIn makes. */
export function clientOfChain(code: string, bindings: Map<string, ClientClass>, start: number): { client: ClientClass; receiver: string } {
  const before = code.slice(Math.max(0, start - 200), start)
  const rec = /([\w$]+(?:\s*\(\s*\))?)\s*(?:\.\s*schema\s*\([^)]*\)\s*)?\s*$/.exec(before.replace(/\s+$/, ""))?.[1]?.replace(/\s+/g, "") ?? "?"
  const recName = rec.replace(/\(\)$/, "")
  const client: ClientClass = rec.endsWith("()") ? (recName === "createServiceClient" ? "service" : (bindings.get(recName) ?? (/^createClient$/.test(recName) ? "session" : "unresolved")))
    : (bindings.get(recName) ?? "unresolved")
  return { client, receiver: rec }
}

/** Drop the parenthesised parts of a select list — an embed `seller:contacts(*)` names ANOTHER table's columns. */
const outerOf = (list: string) => { let d = 0, out = ""; for (const c of list) { if (c === "(") d++; else if (c === ")") d = Math.max(0, d - 1); else if (d === 0) out += c } return out }

export type RestrictedRead = {
  file: string; line: number; client: ClientClass; receiver: string; parent: string | null
  /** direct = a chain on the restricted table; embed = the table embedded in another chain's select. */
  how: "direct" | "embed"
  /** star = `*` or an empty select; named = a restricted column is in the list; returning-star / returning-named = the same on a
   *  write that asks for its row back; filter = a restricted column in a filter or an order; dynamic = a column list the scan
   *  cannot read (a variable) — counted, never guessed. */
  shape: "star" | "named" | "returning-star" | "returning-named" | "filter" | "dynamic"
}

/** Every chain in this source that would be REFUSED once SELECT on `restricted` is taken from the end-user roles of `table`,
 *  classed by client. A SERVICE chain is unaffected (service_role keeps its grant) and is returned too, so a caller can count it. */
export function restrictedReadsIn(file: string, src: string, table: string, restricted: string[]): RestrictedRead[] {
  if (!src.includes(table)) return []
  const code = blankComments(src)
  const masked = blankStrings(src)
  const chains = chainsOf(code, masked)
  const bindings = clientBindings(code)
  const named = (s: string) => restricted.some((c) => word(c).test(s))
  const out: RestrictedRead[] = []
  const callsOf = (own: string, ownCode: string, verb: string): string[] => {
    const args: string[] = []
    for (const v of own.matchAll(new RegExp(`\\.\\s*${verb}\\s*(?:<[^>]*>)?\\s*\\(`, "g"))) {
      const open = v.index! + v[0].length - 1
      args.push(ownCode.slice(open + 1, balancedEnd(own, open, "(", ")") - 1))
    }
    return args
  }
  for (const ch of chains) {
    const own = ownText(masked, ch, chains)
    const ownCode = ownText(code, ch, chains)
    const selects = callsOf(own, ownCode, "select")
    const writes = chainWrites(own)
    const { client, receiver } = clientOfChain(code, bindings, ch.start)
    const line = lineAt(code, ch.start)
    const push = (how: RestrictedRead["how"], shape: RestrictedRead["shape"]) => out.push({ file, line, client, receiver, parent: ch.table, how, shape })
    if (ch.table === table) {
      for (const sel of selects) {
        const top = outerOf(sel)
        // A column list held in a variable (an identifier, not a string) cannot be read here.
        const literal = /["'`]/.test(sel) || sel.trim() === ""
        if (!literal) { push("direct", "dynamic"); continue }
        if (sel.trim() === "" || /(^|[\s,"'`])\*/.test(top)) push("direct", writes ? "returning-star" : "star")
        else if (named(top)) push("direct", writes ? "returning-named" : "named")
      }
      // A restricted column in a filter or an order needs SELECT on it too: read what is left once every select / write payload is cut.
      let rest = ownCode
      for (const v of own.matchAll(/\.\s*(?:select|insert|update|upsert)\s*(?:<[^>]*>)?\s*\(/g)) {
        const open = v.index! + v[0].length - 1
        const end = balancedEnd(own, open, "(", ")")
        rest = rest.slice(0, open) + " ".repeat(end - open) + rest.slice(end)
      }
      if (named(rest)) push("direct", "filter")
    }
    // An embed of the restricted table inside ANY chain's select list: `listings(*)`, `property:listings(a, b)`, `listings!fk(*)`.
    for (const sel of selects) {
      for (const m of sel.matchAll(new RegExp(`(?:^|[\\s,(\`"'])(?:\\w+\\s*:\\s*)?${table}\\s*(?:!\\s*\\w+\\s*)*\\(`, "g"))) {
        const open = m.index! + m[0].length - 1
        const inner = sel.slice(open + 1, balancedEnd(sel, open, "(", ")") - 1)
        const top = outerOf(inner)
        if (inner.trim() === "" || /(^|[\s,"'`])\*/.test(top)) push("embed", "star")
        else if (named(top)) push("embed", "named")
      }
    }
  }
  return out
}
