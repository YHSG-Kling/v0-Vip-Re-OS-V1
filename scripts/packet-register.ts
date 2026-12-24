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
import { dirname, join } from "node:path"
import ts from "typescript"
import { blankComments, blankStrings, stringLiterals, stripComments } from "./strip-comments"
import { LIVE_TABLES } from "./live-tables"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { SCHEMA_FK_MAP } from "./schema-fk-map"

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
/** The stamp's form, as the integrator writes it (2026-12-15). APPROVAL must admit it; every two-state control re-heads with it.
 *  It ENDS by naming its wave (round QZ, 2026-12-16): the unapplied header this stamp replaces named "Wave 159", and
 *  scripts/wave158-n-guard.ts lets go of an m13NN file only when its first line names another wave — a stamp that dropped
 *  the wave handed 37 Wave 159 packets to the Wave 158 sheet. */
export const STAMP_SPECIMEN = "-- OWNER APPROVED AND APPLIED 2026-12-15 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — … — Wave 159"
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
/** True when offset `at` of string-blanked `masked` sits inside an object literal that is the value of a property (`key: { … }`,
 *  at any depth): the nearest unclosed `{` before it is preceded by `, name :` / `{ "name" :` in member position. Such keys
 *  belong to a jsonb value. */
export function insidePropertyValueObject(masked: string, at: number): boolean {
  let depth = 0
  for (let i = at - 1; i >= 0; i--) {
    const c = masked[i]
    if (c === "}") depth++
    else if (c === "{") {
      if (depth > 0) { depth--; continue }
      // member position only (after `{` or `,`), so a ternary's `: {` — which yields the ROW itself — is not mistaken for one
      return /[{,]\s*(?:[A-Za-z_$][\w$]*|"[^"\n]*"|'[^'\n]*')\s*:\s*$/.test(masked.slice(Math.max(0, i - 200), i))
    }
  }
  return false
}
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
      const own = ownText(code, ch, chains), ownMasked = ownText(masked, ch, chains)
      // A key inside an object that is the VALUE OF A PROPERTY (`extracted_data: { referral_partner_id: … }`) is a key of that
      // jsonb value, never a column of the table — Postgres columns are the row's top-level keys. Only that shape is skipped: a
      // row literal, an array of rows, a callback that returns a row and a conditional spread all stay counted (wave 159 Dec 23;
      // the m1590 jsonb key in business-card-actions.ts read as a write of the packet's column).
      const hit = [...own.matchAll(new RegExp(w.source, "g"))].find((m) => !insidePropertyValueObject(ownMasked, m.index!))
      if (hit) uses.push({ table, column, line: lineAt(code, ch.start + hit.index!), at: ch.start + hit.index!, write: chainWrites(ownMasked), how: "chain" })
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
  // The dynamic-import spelling of the service factory (wave 159 round QZ, lane QR): `const svc = (await import("@/lib/supabase/service")).createServiceClient()`.
  for (const m of code.matchAll(/(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*\(\s*await\s+import\s*\(\s*["'][^"']*supabase\/service["']\s*\)\s*\)\s*\.\s*createServiceClient\s*\(\s*\)/g)) out.set(m[1], "service")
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
   *  cannot read (an expression, or a constant it cannot resolve) — counted, never guessed. */
  shape: "star" | "named" | "returning-star" | "returning-named" | "filter" | "dynamic"
}

// ── WHAT A SELECT ASKS FOR (wave 159 round QZ, lane QR — R2E-04). The census reads the column list a call actually sends: a string
// literal; a template literal whose every `${NAME}` is a string constant; or a bare NAME that is one. A NAME resolves to a `const`
// of THIS file, or — given the tree root — to an `export const` of the module it is imported from (`@/…` or relative, one
// re-export hop). Anything else (an expression, a parameter, an unresolved name) is `null`: DYNAMIC, counted, never guessed. Before
// this, a template literal was read as its raw text, so `${COLS}` inside `listings(…)` was silently "no restricted column".
const firstArgOf = (args: string): string => {
  let depth = 0, quote: string | null = null
  for (let i = 0; i < args.length; i++) {
    const c = args[i]
    if (quote) { if (c === "\\") { i++; continue } if (c === quote) quote = null; continue }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue }
    if (c === "(" || c === "[" || c === "{") depth++
    else if (c === ")" || c === "]" || c === "}") depth--
    else if (c === "," && depth === 0) return args.slice(0, i)
  }
  return args
}
/** The operands of a top-level `+` (outside quotes, templates and brackets); one element when there is none. */
const splitTopPlus = (expr: string): string[] => {
  const out: string[] = []
  let depth = 0, quote: string | null = null, from = 0
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i]
    if (quote) { if (c === "\\") { i++; continue } if (c === quote) quote = null; continue }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue }
    if (c === "(" || c === "[" || c === "{") depth++
    else if (c === ")" || c === "]" || c === "}") depth--
    else if (c === "+" && depth === 0) { out.push(expr.slice(from, i).trim()); from = i + 1 }
  }
  out.push(expr.slice(from).trim())
  return out
}
const CONST_NAME = /^[A-Za-z_$][\w$]*$/
const moduleCode = new Map<string, string>()
const resolveModule = (root: string, fromFile: string, spec: string): string | null => {
  const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? join(dirname(fromFile), spec) : null
  if (base === null) return null
  for (const c of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`, base]) {
    const p = join(root, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return c
  }
  return null
}
/** The string a `const NAME = "…" | '…' | `…`` holds in this code (comments blanked, strings kept), following an import of NAME to
 *  its module's `export const` when `root` is given. null = not a resolvable string constant. */
export function resolveConstText(name: string, code: string, file: string, root?: string, depth = 0): string | null {
  if (depth > 4 || !CONST_NAME.test(name)) return null
  const decl = new RegExp(`\\bconst\\s+${name.replace(/\$/g, "\\$")}\\s*(?::\\s*string\\s*)?=\\s*(["'\`])`, "g")
  const found = new Set<string>()
  let unresolved = false
  for (const m of code.matchAll(decl)) {
    const q = m[1], open = m.index! + m[0].length - 1
    let end = open + 1
    while (end < code.length && code[end] !== q) end += code[end] === "\\" ? 2 : 1
    const lit = code.slice(open, end + 1)
    const text = resolveSelectText(lit, code, file, root, depth + 1)
    if (text === null) unresolved = true
    else found.add(text)
  }
  if (found.size === 1 && !unresolved) return [...found][0]
  if (found.size > 1 || unresolved) return null
  if (!root) return null
  for (const m of code.matchAll(/(?:import|export)\s*(?:type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
    for (const part of m[1].split(",")) {
      const [orig, alias] = part.trim().split(/\s+as\s+/).map((x) => x.trim())
      if (!orig || (alias ?? orig) !== name) continue
      const target = resolveModule(root, file, m[2])
      if (!target) return null
      const key = join(root, target)
      if (!moduleCode.has(key)) moduleCode.set(key, blankComments(readFileSync(key, "utf8")))
      return resolveConstText(orig, moduleCode.get(key)!, target, root, depth + 1)
    }
  }
  return null
}
/** The column list a select call's argument text sends, or null (dynamic). "" = an empty select (every column). */
export function resolveSelectText(args: string, code: string, file: string, root?: string, depth = 0): string | null {
  const a = firstArgOf(args).trim()
  if (a === "") return ""
  // `"a, b, " + "c"` (and constants in the same chain): every top-level `+` operand resolved, or the whole is dynamic.
  const parts = splitTopPlus(a)
  if (parts.length > 1) {
    const texts = parts.map((p) => resolveSelectText(p, code, file, root, depth + 1))
    return texts.some((t) => t === null) ? null : texts.join("")
  }
  const str = /^(["'])([\s\S]*)\1$/.exec(a)
  if (str && !new RegExp(`(?<!\\\\)${str[1]}`).test(str[2])) return str[2]
  const tpl = /^`([\s\S]*)`$/.exec(a)
  if (tpl && !/`/.test(tpl[1])) {
    let failed = false
    const text = tpl[1].replace(/\$\{\s*([^}]*?)\s*\}/g, (_m, expr: string) => {
      const v = resolveSelectText(expr, code, file, root, depth + 1)
      if (v === null) failed = true
      return v ?? ""
    })
    return failed ? null : text
  }
  if (CONST_NAME.test(a)) return resolveConstText(a, code, file, root, depth)
  // lib/security/credential-projection.ts publicCredentialSelect("<literal>", CREDENTIAL_STORES.x): it sends the literal when the
  // literal IS the store's canonical non-secret projection, else that canonical projection — never a secret column either way.
  // The literal is spelled at the call site precisely so a scanner can read it (its own header says so).
  const projection = /^publicCredentialSelect\s*\(([\s\S]*)\)$/.exec(a)
  if (projection) return resolveSelectText(projection[1], code, file, root, depth + 1)
  // `NAME.join(", ")` over a `const NAME = ["a", "b"] (as const)` of string literals, in this file or imported.
  const joinCall = /^([A-Za-z_$][\w$]*)\s*\.\s*join\s*\(\s*(["'])([^"']*)\2\s*\)$/.exec(a)
  if (joinCall) {
    const items = resolveConstArray(joinCall[1], code, file, root, depth + 1)
    return items === null ? null : items.join(joinCall[3])
  }
  return null
}
/** The strings a `const NAME = ["a", "b"]` (optionally `as const`) holds, following one import as resolveConstText does. */
function resolveConstArray(name: string, code: string, file: string, root?: string, depth = 0): string[] | null {
  if (depth > 4 || !CONST_NAME.test(name)) return null
  const decls = [...code.matchAll(new RegExp(`\\bconst\\s+${name.replace(/\$/g, "\\$")}\\s*(?::[^=]+)?=\\s*\\[([^\\]]*)\\]`, "g"))]
  if (decls.length === 1) {
    const body = decls[0][1]
    const items = [...body.matchAll(/(["'])([^"']*)\1/g)].map((m) => m[2])
    return body.replace(/(["'])[^"']*\1/g, "").replace(/[\s,]/g, "") === "" ? items : null
  }
  if (decls.length > 1 || !root) return null
  for (const m of code.matchAll(/(?:import|export)\s*(?:type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
    for (const part of m[1].split(",")) {
      const [orig, alias] = part.trim().split(/\s+as\s+/).map((x) => x.trim())
      if (!orig || (alias ?? orig) !== name) continue
      const target = resolveModule(root, file, m[2])
      if (!target) return null
      const key = join(root, target)
      if (!moduleCode.has(key)) moduleCode.set(key, blankComments(readFileSync(key, "utf8")))
      return resolveConstArray(orig, moduleCode.get(key)!, target, root, depth + 1)
    }
  }
  return null
}

/** The FK column names, on any table, that point AT `table` (scripts/schema-fk-map.ts) — a file naming none of them and not the
 *  table cannot embed it. */
const fkInto = new Map<string, string[]>()
export const fkColumnsInto = (table: string): string[] => {
  let cols = fkInto.get(table)
  if (!cols) {
    cols = [...new Set(Object.values(SCHEMA_FK_MAP).flatMap((m) => Object.entries(m).filter(([, t]) => t === table).map(([c]) => c)))]
    fkInto.set(table, cols)
  }
  return cols
}

/** Split a select list at its top-level commas. */
const topItems = (list: string): string[] => {
  const out: string[] = []
  let depth = 0, from = 0
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++
    else if (list[i] === ")") depth = Math.max(0, depth - 1)
    else if (list[i] === "," && depth === 0) { out.push(list.slice(from, i)); from = i + 1 }
  }
  out.push(list.slice(from))
  return out
}
/** Every embed in a select list, at any depth, with the TABLE it reaches. PostgREST names an embed by a table (`listings(…)`,
 *  `property:listings!hint(…)`) or by a foreign-key COLUMN of its parent (`listing_id(…)`, `listing:listing_id(…)`), so the
 *  relation is read the way scripts/schema-drift-guard.ts classifyEmbedRelation reads it: the parent's FK column first
 *  (scripts/schema-fk-map.ts), else the name as a table. A parent the scan cannot name (a `.from(<expression>)`) resolves table
 *  names only — a column-named embed under it is a published blind spot. */
export function embedsOf(list: string, parent: string | null, depth = 0): Array<{ table: string; inner: string; parent: string | null; via: "table" | "fk-column" }> {
  const out: Array<{ table: string; inner: string; parent: string | null; via: "table" | "fk-column" }> = []
  if (depth > 8) return out
  for (const item of topItems(list)) {
    const m = /^\s*(?:\.\.\.\s*)?(?:[\w$]+\s*:\s*)?([\w$]+)\s*(?:!\s*[\w$]+\s*)*\(/.exec(item)
    if (!m) continue
    const open = m[0].length - 1
    const inner = item.slice(open + 1, balancedEnd(item, open, "(", ")") - 1)
    const viaFk = parent ? SCHEMA_FK_MAP[parent]?.[m[1]] : undefined
    const table = viaFk ?? m[1]
    out.push({ table, inner, parent, via: viaFk ? "fk-column" : "table" })
    out.push(...embedsOf(inner, table, depth + 1))
  }
  return out
}

/** Every chain in this source that would be REFUSED once SELECT on `restricted` is taken from the end-user roles of `table`,
 *  classed by client. A SERVICE chain is unaffected (service_role keeps its grant) and is returned too, so a caller can count it.
 *  `root` (the tree) lets a column list held in an imported constant be read; without it such a list is DYNAMIC. */
export function restrictedReadsIn(file: string, src: string, table: string, restricted: string[], root?: string): RestrictedRead[] {
  if (!src.includes(table) && !fkColumnsInto(table).some((c) => src.includes(c))) return []
  const code = blankComments(src)
  const masked = blankStrings(src)
  const chains = chainsOf(code, masked)
  const bindings = clientBindings(code)
  const named = (s: string) => restricted.some((c) => word(c).test(s))
  const isStar = (list: string) => list.trim() === "" || /(^|[\s,"'`])\*/.test(outerOf(list))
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
    for (const raw of selects) {
      const list = resolveSelectText(raw, code, file, root)
      if (ch.table === table) {
        if (list === null) { push("direct", "dynamic"); continue }
        if (isStar(list)) push("direct", writes ? "returning-star" : "star")
        else if (named(outerOf(list))) push("direct", writes ? "returning-named" : "named")
      }
      // An embed of the restricted table inside ANY chain's select list, at any depth, by table name or by FK column.
      if (list === null) { if (ch.table !== table && /listing/i.test(raw)) push("embed", "dynamic"); continue }
      for (const e of embedsOf(list, ch.table)) {
        if (e.table !== table) continue
        if (isStar(e.inner)) push("embed", "star")
        else if (named(outerOf(e.inner))) push("embed", "named")
      }
    }
    if (ch.table === table) {
      // A restricted column in a filter or an order needs SELECT on it too: read what is left once every select / write payload is cut.
      let rest = ownCode
      for (const v of own.matchAll(/\.\s*(?:select|insert|update|upsert)\s*(?:<[^>]*>)?\s*\(/g)) {
        const open = v.index! + v[0].length - 1
        const end = balancedEnd(own, open, "(", ")")
        rest = rest.slice(0, open) + " ".repeat(end - open) + rest.slice(end)
      }
      if (named(rest)) push("direct", "filter")
    }
  }
  return out
}

/** A PostgREST upsert of a table whose column SELECT is narrowed (owner packet m1369). An upsert is `INSERT … ON CONFLICT DO UPDATE
 *  SET col = EXCLUDED.col` for every payload key, and reading EXCLUDED of a column needs SELECT on it, so a signed-in upsert whose
 *  payload names a restricted column is refused WHOLE (42501) — the write-side reach of a column REVOKE. A plain INSERT or UPDATE
 *  SET needs no SELECT on the column and is not counted. A payload that is not an object literal is counted with `columns: null`
 *  (DYNAMIC — never guessed). SERVICE chains are returned too, so a caller can count them. */
export type RestrictedUpsert = { file: string; line: number; client: ClientClass; receiver: string; table: string; columns: string[] | null }
export function restrictedUpsertsIn(file: string, src: string, table: string, restricted: string[]): RestrictedUpsert[] {
  if (!src.includes(table)) return []
  const code = blankComments(src), masked = blankStrings(src)
  const chains = chainsOf(code, masked), bindings = clientBindings(code)
  const out: RestrictedUpsert[] = []
  for (const ch of chains) {
    if (ch.table !== table) continue
    const own = ownText(masked, ch, chains), ownCode = ownText(code, ch, chains)
    for (const v of own.matchAll(/\.\s*upsert\s*(?:<[^>]*>)?\s*\(/g)) {
      const open = v.index! + v[0].length - 1
      const payload = firstArgOf(ownCode.slice(open + 1, balancedEnd(own, open, "(", ")") - 1)).trim()
      const { client, receiver } = clientOfChain(code, bindings, ch.start)
      const literal = /^\[?\s*\{/.test(payload)
      const hit = restricted.filter((c) => new RegExp(`(?:\\b${c}["']?\\s*:|[{,]\\s*${c}\\s*[,}])`).test(payload))
      if (!literal || hit.length) out.push({ file, line: lineAt(code, ch.start), client, receiver, table, columns: literal ? hit : null })
    }
  }
  return out
}

/** The secret columns of each table a column-narrowing packet covers: the snapshot's columns minus the packet's
 *  `GRANT SELECT (<cols>) ON TABLE public.<t>` list (owner packet m1369's shape). Read from EXECUTABLE SQL only. */
export function narrowedColumnsOf(sql: string, snap: Map<string, Set<string>>): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const m of executable(sql).matchAll(/GRANT\s+SELECT\s*\(([^)]*)\)\s*ON\s+TABLE\s+public\.(\w+)/g)) {
    const granted = new Set(m[1].split(",").map((x) => x.trim()).filter(Boolean))
    out.set(m[2], [...(snap.get(m[2]) ?? [])].filter((c) => !granted.has(c)).sort())
  }
  return out
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WAVE 159 round QZ, lane QR — THE CLIENT A PARAMETER HOLDS. clientOfChain reads a receiver's binding IN ITS OWN FILE, so a chain on
// a client passed in (`async function f(db: Db) { db.from(…) }`) is `unresolved`, and until now its verdict was written by hand in
// the packet's table and never re-derived. This follows the receiver through the syntax tree to every place a value can come from:
// a factory call (createServiceClient → service; lib/supabase/server|client createClient → session), a local `const`/`let`, `a ?? b`,
// `c ? a : b`, a property of an object literal, a parameter — and through a parameter to EVERY call site of its function, in this
// file and in every file that imports it (statically, by `await import()` destructuring, or by `(await import(…)).name`), including a
// function held in an object map (`const MAP = { k: fn }` … `const f = MAP[k]; f(…)`, or `MAP["k"] = async (…) => …`) and one held
// in a local (`const reader = deps.x ?? fn; reader(…)`). A use it cannot follow (a function passed as an argument, a class method,
// a map handed elsewhere) is ESCAPED and counted as unresolved with its location — never guessed. Parsing only; no type-check.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
export type TraceClass = "service" | "session" | "unresolved" | "absent"
export type ClientTrace = { classes: Set<TraceClass>; evidence: string[] }
type FnNode = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration
type Use = { call: ts.CallExpression } | { escape: string }

/** The session-context factories whose `.db` / `.supabase` is the caller's own (RLS-bound) client. */
const SESSION_CONTEXTS = new Set(["resolveWriteContext", "actingWriteContext", "resolveActingContext"])
const classOfFactory = (spec: string, name: string): TraceClass | null => {
  if (/(^|\/)supabase\/service$/.test(spec) && /^(createServiceClient|createAdminClient)$/.test(name)) return "service"
  if (/(^|\/)supabase\/(server|client)$/.test(spec) && /^(createClient|createServerClient|createBrowserClient)$/.test(name)) return "session"
  if (spec === "@supabase/ssr" && /^create(Server|Browser)Client$/.test(name)) return "session"
  return null
}
const one = (c: TraceClass, why: string): ClientTrace => ({ classes: new Set([c]), evidence: [`${why} → ${c}`] })
const merge = (...ts_: ClientTrace[]): ClientTrace => ({ classes: new Set(ts_.flatMap((t) => [...t.classes])), evidence: [...new Set(ts_.flatMap((t) => t.evidence))] })
const EMPTY = (): ClientTrace => ({ classes: new Set(), evidence: [] })

export function makeClientTracer(root: string, files: string[]) {
  const sfs = new Map<string, ts.SourceFile>()
  const fileOf = new Map<ts.SourceFile, string>()
  const texts = new Map<string, string>()
  const textOf = (f: string) => { let t = texts.get(f); if (t === undefined) { t = existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : ""; texts.set(f, t) } return t }
  const sfOf = (f: string): ts.SourceFile => {
    let sf = sfs.get(f)
    if (!sf) {
      sf = ts.createSourceFile(f, textOf(f), ts.ScriptTarget.Latest, true, /\.[jt]sx$/.test(f) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      sfs.set(f, sf); fileOf.set(sf, f)
    }
    return sf
  }
  const fileOfNode = (n: ts.Node) => fileOf.get(n.getSourceFile()) ?? n.getSourceFile().fileName
  const at = (n: ts.Node) => `${fileOfNode(n)}:${n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1}`
  const short = (n: ts.Node) => n.getText().replace(/\s+/g, " ").slice(0, 80)
  const unwrap = (n: ts.Node): ts.Node => {
    while (ts.isParenthesizedExpression(n) || ts.isAwaitExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isTypeAssertionExpression(n) || ts.isSatisfiesExpression(n)) n = n.expression
    return n
  }
  const resolveSpec = (fromFile: string, spec: string): string | null => resolveModule(root, fromFile, spec)
  const importSpecOf = (n: ts.Node): string | null => {
    const u = unwrap(n)
    return ts.isCallExpression(u) && u.expression.kind === ts.SyntaxKind.ImportKeyword && u.arguments[0] && ts.isStringLiteralLike(u.arguments[0]) ? u.arguments[0].text : null
  }
  const isFnLike = (n: ts.Node): n is FnNode => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n)

  // ── BINDINGS ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  type Binding =
    | { kind: "var"; decl: ts.VariableDeclaration; scope: ts.Node }
    | { kind: "param"; fn: FnNode; index: number; path: string[]; rootInit?: ts.Expression; leafInit?: ts.Expression }
    | { kind: "destructure"; source: ts.Expression; path: string[] }
    | { kind: "import"; spec: string; name: string }
    | { kind: "fn"; fn: FnNode }
  /** The path from a binding pattern's root to `name` (property names, outermost first), or null. */
  const pathIn = (pat: ts.BindingName, name: string): { path: string[]; init?: ts.Expression } | null => {
    if (ts.isIdentifier(pat)) return pat.text === name ? { path: [] } : null
    if (!ts.isObjectBindingPattern(pat)) return null
    for (const el of pat.elements) {
      const key = el.propertyName && (ts.isIdentifier(el.propertyName) || ts.isStringLiteral(el.propertyName)) ? el.propertyName.text : ts.isIdentifier(el.name) ? el.name.text : null
      if (ts.isIdentifier(el.name)) { if (el.name.text === name && key && !el.dotDotDotToken) return { path: [key], init: el.initializer } ; continue }
      const inner = pathIn(el.name, name)
      if (inner && key) return { path: [key, ...inner.path], init: inner.init }
    }
    return null
  }
  const bindingOf = (id: ts.Identifier): Binding | null => {
    const name = id.text
    for (let a: ts.Node | undefined = id.parent; a; a = a.parent) {
      if (isFnLike(a)) {
        for (let i = 0; i < a.parameters.length; i++) {
          const p = a.parameters[i]
          const hit = pathIn(p.name, name)
          if (hit) return { kind: "param", fn: a, index: i, path: hit.path, rootInit: p.initializer, leafInit: hit.path.length ? hit.init : undefined }
        }
      }
      const stmts: readonly ts.Statement[] | undefined = ts.isBlock(a) || ts.isSourceFile(a) || ts.isModuleBlock(a) || ts.isCaseClause(a) || ts.isDefaultClause(a) ? a.statements : undefined
      if (!stmts) continue
      for (const st of stmts) {
        if (ts.isFunctionDeclaration(st) && st.name?.text === name) return { kind: "fn", fn: st }
        if (ts.isVariableStatement(st)) {
          for (const d of st.declarationList.declarations) {
            if (ts.isIdentifier(d.name) && d.name.text === name) return { kind: "var", decl: d, scope: a }
            const hit = !ts.isIdentifier(d.name) ? pathIn(d.name, name) : null
            if (hit && d.initializer) return { kind: "destructure", source: d.initializer, path: hit.path }
          }
        }
        if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && st.importClause?.namedBindings && ts.isNamedImports(st.importClause.namedBindings)) {
          for (const el of st.importClause.namedBindings.elements) if (el.name.text === name) return { kind: "import", spec: st.moduleSpecifier.text, name: (el.propertyName ?? el.name).text }
        }
      }
    }
    return null
  }
  /** Every assignment `name = expr` to a `let` inside its declaring scope. */
  const assignmentsTo = (scope: ts.Node, name: string): ts.Expression[] => {
    const out: ts.Expression[] = []
    const visit = (n: ts.Node) => {
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left) && n.left.text === name) out.push(n.right)
      ts.forEachChild(n, visit)
    }
    visit(scope)
    return out
  }

  // ── WHAT AN EXPRESSION HOLDS ────────────────────────────────────────────────────────────────────────────────────────────────
  const memo = new Map<string, ClientTrace>()
  const inProgress = new Set<string>()
  const factoryCall = (call: ts.CallExpression): ClientTrace | null => {
    const callee = unwrap(call.expression)
    if (ts.isPropertyAccessExpression(callee)) {
      const spec = importSpecOf(callee.expression)
      if (spec) { const c = classOfFactory(spec, callee.name.text); return c ? one(c, `${at(call)} ${short(call)}`) : null }
      return null
    }
    if (!ts.isIdentifier(callee)) return null
    const b = bindingOf(callee)
    if (b?.kind === "import") { const c = classOfFactory(b.spec, b.name); return c ? one(c, `${at(call)} ${callee.text}() from ${b.spec}`) : null }
    if (b?.kind === "destructure" && b.path.length === 1) {
      const spec = importSpecOf(b.source)
      if (spec) { const c = classOfFactory(spec, b.path[0]); return c ? one(c, `${at(call)} ${callee.text}() from await import("${spec}")`) : null }
    }
    if (!b && callee.text === "createServiceClient") return one("service", `${at(call)} createServiceClient()`)
    return null
  }
  /** The function a callee names: a local function / arrow const, or one a static import names in its module. */
  const functionOfCallee = (callee: ts.Node): FnNode | null => {
    const c = unwrap(callee)
    if (!ts.isIdentifier(c)) return null
    const b = bindingOf(c)
    if (b?.kind === "fn") return b.fn
    if (b?.kind === "var" && b.decl.initializer) { const i = unwrap(b.decl.initializer); return ts.isArrowFunction(i) || ts.isFunctionExpression(i) ? i : null }
    if (b?.kind === "import") {
      const target = resolveSpec(fileOfNode(c), b.spec)
      if (!target) return null
      for (const st of sfOf(target).statements) {
        if (ts.isFunctionDeclaration(st) && st.name?.text === b.name) return st
        if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) {
          if (ts.isIdentifier(d.name) && d.name.text === b.name && d.initializer) { const i = unwrap(d.initializer); if (ts.isArrowFunction(i) || ts.isFunctionExpression(i)) return i }
        }
      }
    }
    return null
  }
  /** What a call RETURNS at `path`: every `return` of the callee (not of a function nested in it). A returned object literal that
   *  lacks the member is another branch of a discriminated result the caller narrows on (`if (!g.ok) return`), so it adds no
   *  source; when NO return carries the member the result is unresolved. */
  const followCall = (call: ts.CallExpression, path: string[], depth: number): ClientTrace | null => {
    const fn = functionOfCallee(call.expression)
    if (!fn || !fn.body) return null
    const rets: ts.Expression[] = []
    if (!ts.isBlock(fn.body)) rets.push(fn.body)
    else {
      const visit = (n: ts.Node) => { if (isFnLike(n) || ts.isClassLike(n)) return; if (ts.isReturnStatement(n) && n.expression) rets.push(n.expression); ts.forEachChild(n, visit) }
      ts.forEachChild(fn.body, visit)
    }
    const parts = rets.map((r) => {
      const u = unwrap(r)
      if (path.length && ts.isObjectLiteralExpression(u) && !u.properties.some((p) => ts.isSpreadAssignment(p) || (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === path[0]))) return EMPTY()
      return classifyPath(r, path, depth + 1)
    })
    const out = merge(...parts)
    return out.classes.size ? out : one("unresolved", `${at(call)} ${short(call)} returns no ${path.length ? "." + path.join(".") : "client"} the tracer can see`)
  }
  const classify = (node: ts.Node, depth: number): ClientTrace => {
    if (depth > 80) return one("unresolved", `${at(node)} ${short(node)} (too many hops)`)
    const n = unwrap(node)
    if (ts.isIdentifier(n)) {
      if (n.text === "undefined") return one("absent", `${at(n)} undefined`)
      return classifyPath(n, [], depth + 1)
    }
    if (ts.isCallExpression(n)) return factoryCall(n) ?? followCall(n, [], depth + 1) ?? one("unresolved", `${at(n)} ${short(n)} (a call the tracer does not follow)`)
    if (ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || n.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
      const l = classify(n.left, depth + 1)
      if (!l.classes.has("absent")) return l
      const rest = { classes: new Set([...l.classes].filter((c) => c !== "absent")), evidence: l.evidence }
      return merge(rest, classify(n.right, depth + 1))
    }
    if (ts.isConditionalExpression(n)) return merge(classify(n.whenTrue, depth + 1), classify(n.whenFalse, depth + 1))
    if (ts.isPropertyAccessExpression(n)) return classifyPath(n.expression, [n.name.text], depth + 1)
    if (n.kind === ts.SyntaxKind.NullKeyword) return one("absent", `${at(n)} null`)
    return one("unresolved", `${at(n)} ${short(n)} (an expression the tracer does not follow)`)
  }
  /** What `expr.path[0].path[1]…` holds. */
  const classifyPath = (expr: ts.Node, path: string[], depth: number): ClientTrace => {
    if (depth > 80) return one("unresolved", `${at(expr)} ${short(expr)} (too many hops)`)
    const e = unwrap(expr)
    if (path.length === 0 && !ts.isIdentifier(e)) return classify(e, depth + 1)
    if (ts.isObjectLiteralExpression(e)) {
      const [head, ...rest] = path
      let spread = false
      for (const p of e.properties) {
        if (ts.isSpreadAssignment(p)) { spread = true; continue }
        const key = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null
        if (key !== head) continue
        if (ts.isPropertyAssignment(p)) return classifyPath(p.initializer, rest, depth + 1)
        if (ts.isShorthandPropertyAssignment(p)) return classifyPath(p.name, rest, depth + 1)
        return one("unresolved", `${at(p)} ${short(p)} (a member the tracer does not follow)`)
      }
      return spread ? one("unresolved", `${at(e)} ${short(e)} (a spread may carry .${head})`) : one("absent", `${at(e)} no .${head} in ${short(e)}`)
    }
    if (ts.isCallExpression(e) && path.length > 0) {
      const callee = unwrap(e.expression)
      if (ts.isIdentifier(callee) && SESSION_CONTEXTS.has(callee.text) && (path[0] === "db" || path[0] === "supabase")) return one("session", `${at(e)} ${callee.text}().${path[0]}`)
      const followed = followCall(e, path, depth + 1)
      if (followed) return followed
      return one("unresolved", `${at(e)} ${short(e)}.${path.join(".")} (a call result the tracer does not follow)`)
    }
    if (ts.isPropertyAccessExpression(e)) return classifyPath(e.expression, [e.name.text, ...path], depth + 1)
    // A member of `null`: that branch throws rather than reads (`gate ? { svc } : null` — the caller narrows on it), so it adds no source.
    const nothing = e.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(e) && e.text === "undefined")
    if (nothing) return path.length ? EMPTY() : one("absent", `${at(e)} ${short(e)}`)
    if (ts.isConditionalExpression(e)) return merge(classifyPath(e.whenTrue, path, depth + 1), classifyPath(e.whenFalse, path, depth + 1))
    if (!ts.isIdentifier(e)) return one("unresolved", `${at(e)} ${short(e)}${path.length ? "." + path.join(".") : ""}`)
    const b = bindingOf(e)
    if (!b) return one("unresolved", `${at(e)} ${e.text} (no binding found)`)
    if (b.kind === "import") return one("unresolved", `${at(e)} ${e.text} imported from ${b.spec}`)
    if (b.kind === "fn") return one("unresolved", `${at(e)} ${e.text} is a function, not a client`)
    if (b.kind === "destructure") return classifyPath(b.source, [...b.path, ...path], depth + 1)
    if (b.kind === "var") {
      const inits = [b.decl.initializer, ...((b.decl.parent.flags & ts.NodeFlags.Let) ? assignmentsTo(b.scope, e.text) : [])].filter((x): x is ts.Expression => !!x)
      if (inits.length === 0) return one("unresolved", `${at(b.decl)} ${e.text} is never given a value the tracer can see`)
      return merge(...inits.map((i) => classifyPath(i, path, depth + 1)))
    }
    return traceParam(b.fn, b.index, [...b.path, ...path], { root: b.rootInit, leaf: path.length === 0 ? b.leafInit : undefined }, depth + 1)
  }

  // ── A PARAMETER: EVERY CALL SITE OF ITS FUNCTION ───────────────────────────────────────────────────────────────────────────
  /** `init.root` is the parameter's own default (`deps = {}`), read at `path`; `init.leaf` is a destructured element's default
   *  (`{ svc = createServiceClient() }`), the value AT the path when the argument does not carry it. */
  const traceParam = (fn: FnNode, index: number, path: string[], init: { root?: ts.Expression; leaf?: ts.Expression }, depth: number): ClientTrace => {
    const key = `${fileOfNode(fn)}:${fn.pos}:${index}:${path.join(".")}`
    const hit = memo.get(key)
    if (hit) return hit
    if (inProgress.has(key)) return EMPTY() // a cycle adds no source of its own
    inProgress.add(key)
    const parts: ClientTrace[] = []
    const uses = usesOfFn(fn)
    for (const u of uses) {
      if ("escape" in u) { parts.push(one("unresolved", u.escape)); continue }
      const args = u.call.arguments
      if (args.slice(0, index + 1).some((a) => ts.isSpreadElement(a))) { parts.push(one("unresolved", `${at(u.call)} a spread argument`)); continue }
      const arg = args[index]
      const missing = one("absent", `${at(u.call)} ${short(u.call.expression)}(…) passes no argument ${index + 1}${path.length ? "." + path.join(".") : ""}`)
      let t = arg ? (path.length ? classifyPath(arg, path, depth + 1) : classify(arg, depth + 1)) : init.root ? classifyPath(init.root, path, depth + 1) : missing
      if (t.classes.has("absent") && init.leaf) {
        t = merge({ classes: new Set([...t.classes].filter((c) => c !== "absent")), evidence: t.evidence }, classify(init.leaf, depth + 1))
      }
      parts.push(t)
    }
    if (uses.length === 0) parts.push(one("unresolved", `${at(fn)} no call site of this function was found in the tree`))
    const out = merge(...parts)
    inProgress.delete(key)
    memo.set(key, out)
    return out
  }

  // ── WHERE A FUNCTION VALUE GOES ────────────────────────────────────────────────────────────────────────────────────────────
  const isNamePosition = (id: ts.Identifier) => {
    const p = id.parent
    return (ts.isPropertyAccessExpression(p) && p.name === id) || (ts.isPropertyAssignment(p) && p.name === id) || (ts.isMethodDeclaration(p) && p.name === id)
      || (ts.isPropertySignature(p) && p.name === id) || (ts.isPropertyDeclaration(p) && p.name === id) || ts.isImportSpecifier(p) || ts.isImportClause(p)
      || ts.isExportSpecifier(p) || (ts.isBindingElement(p) && (p.propertyName === id || p.name === id)) || (ts.isVariableDeclaration(p) && p.name === id)
      || (ts.isFunctionDeclaration(p) && p.name === id) || (ts.isParameter(p) && p.name === id) || ts.isTypeReferenceNode(p) || ts.isQualifiedName(p) || ts.isTypeQueryNode(p)
  }
  const identifiersNamed = (scope: ts.Node, name: string): ts.Identifier[] => {
    const out: ts.Identifier[] = []
    // A type holds no runtime reference (`typeof import("…").name`, `ReturnType<typeof name>`): not descended into.
    const visit = (n: ts.Node) => { if (ts.isTypeNode(n)) return; if (ts.isIdentifier(n) && n.text === name && !isNamePosition(n)) out.push(n); ts.forEachChild(n, visit) }
    visit(scope)
    return out
  }
  const exportedNameRefs = new Map<string, ts.Expression[]>()
  /** Every expression in the tree that refers to `name` declared at module level of `file` — same file, static importers,
   *  `await import()` destructuring, `(await import(…)).name`, and one `export { name } from` hop. */
  const refsOfModuleName = (file: string, name: string, seen = new Set<string>()): ts.Expression[] => {
    const key = `${file}#${name}`
    if (exportedNameRefs.has(key)) return exportedNameRefs.get(key)!
    if (seen.has(key)) return []
    seen.add(key)
    const out: ts.Expression[] = [...identifiersNamed(sfOf(file), name)]
    for (const f of files) {
      if (f === file || !textOf(f).includes(name)) continue
      const sf = sfOf(f)
      const visit = (n: ts.Node) => {
        if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && resolveSpec(f, n.moduleSpecifier.text) === file && n.importClause?.namedBindings && ts.isNamedImports(n.importClause.namedBindings)) {
          for (const el of n.importClause.namedBindings.elements) if ((el.propertyName ?? el.name).text === name) out.push(...identifiersNamed(sf, el.name.text))
        }
        if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) && resolveSpec(f, n.moduleSpecifier.text) === file && n.exportClause && ts.isNamedExports(n.exportClause)) {
          for (const el of n.exportClause.elements) if ((el.propertyName ?? el.name).text === name) out.push(...refsOfModuleName(f, el.name.text, seen))
        }
        if (ts.isVariableDeclaration(n) && n.initializer && ts.isObjectBindingPattern(n.name)) {
          const spec = importSpecOf(n.initializer)
          if (spec && resolveSpec(f, spec) === file) {
            const hit = n.name.elements.find((el) => ((el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName : el.name) as ts.Identifier).text === name)
            if (hit && ts.isIdentifier(hit.name)) {
              let scope: ts.Node = n
              while (scope.parent && !isFnLike(scope) && !ts.isSourceFile(scope)) scope = scope.parent
              out.push(...identifiersNamed(scope, hit.name.text))
            }
          }
        }
        if (ts.isPropertyAccessExpression(n) && n.name.text === name) {
          const spec = importSpecOf(n.expression)
          if (spec && resolveSpec(f, spec) === file) out.push(n)
        }
        // A NAMESPACE: `const door = await import("…")` or `import * as door from "…"`, then `door.name`.
        const nsName = ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (() => { const sp = importSpecOf(n.initializer!); return sp && resolveSpec(f, sp) === file })() ? n.name
          : ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && resolveSpec(f, n.moduleSpecifier.text) === file && n.importClause?.namedBindings && ts.isNamespaceImport(n.importClause.namedBindings) ? n.importClause.namedBindings.name : null
        if (nsName) {
          let scope: ts.Node = n
          while (scope.parent && !isFnLike(scope) && !ts.isSourceFile(scope)) scope = scope.parent
          for (const id of identifiersNamed(scope, nsName.text)) if (ts.isPropertyAccessExpression(id.parent) && id.parent.expression === id && id.parent.name.text === name) out.push(id.parent)
        }
        ts.forEachChild(n, visit)
      }
      visit(sf)
    }
    exportedNameRefs.set(key, out)
    return out
  }
  /** References of a binding declared by `decl` (a local or module-level variable / function). */
  const refsOfDeclared = (declName: ts.Identifier): ts.Expression[] => {
    let scope: ts.Node = declName.parent
    while (scope.parent && !ts.isSourceFile(scope) && !isFnLike(scope) && !ts.isBlock(scope)) scope = scope.parent
    if (ts.isVariableDeclaration(declName.parent) || ts.isFunctionDeclaration(declName.parent)) {
      // a declaration directly in a block or function body: its scope is that block; at module level: the module and its importers
      let s: ts.Node = declName.parent
      while (s.parent && !ts.isBlock(s) && !ts.isSourceFile(s)) s = s.parent
      if (ts.isSourceFile(s)) return refsOfModuleName(fileOfNode(s), declName.text)
      return identifiersNamed(s, declName.text)
    }
    return identifiersNamed(scope, declName.text)
  }
  /** A map read with a key held in a parameter of an accessor (`const dep = (deps, k) => deps[k] ?? DEFAULTS[k]`): only the
   *  accessor's calls passing THIS key (or a key the scan cannot read) carry the member. */
  type KeyFilter = { fn: FnNode; index: number; key: string }
  const usesOfValue = (ref: ts.Expression, depth = 0, filter?: KeyFilter): Use[] => {
    if (depth > 16) return [{ escape: `${at(ref)} ${short(ref)} (too many hops)` }]
    let cur: ts.Node = ref
    let p = cur.parent
    while (p && (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isNonNullExpression(p) || ts.isSatisfiesExpression(p))) { cur = p; p = p.parent }
    if (!p) return []
    if (ts.isCallExpression(p) && p.expression === cur) return [{ call: p }]
    // RETURNED from a function: the value goes wherever that function's CALL RESULTS go.
    const returnedFrom = ts.isArrowFunction(p) && p.body === cur ? p : ts.isReturnStatement(p) ? (() => { let a: ts.Node | undefined = p.parent; while (a && !isFnLike(a)) a = a.parent; return a as FnNode | undefined })() : undefined
    if (returnedFrom) {
      return usesOfFn(returnedFrom).flatMap((u) => {
        if ("escape" in u) return [u]
        if (filter && filter.fn === returnedFrom) { const a = u.call.arguments[filter.index]; if (a && ts.isStringLiteralLike(a) && a.text !== filter.key) return [] }
        return usesOfValue(u.call, depth + 1)
      })
    }
    if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && p.right === cur) {
      const slot = mapSlotOf(p.left)
      return slot ? usesOfMapBinding(slot.map, slot.key, depth + 1) : [{ escape: `${at(p)} assigned to ${short(p.left)}` }]
    }
    if (ts.isCallExpression(p)) return [{ escape: `${at(p)} passed as an argument to ${short(p.expression)}` }]
    if (ts.isPrefixUnaryExpression(p) || ts.isTypeOfExpression(p) || ts.isIfStatement(p) || ts.isExportSpecifier(p) || ts.isExportAssignment(p)) return []
    if (ts.isConditionalExpression(p) && p.condition === cur) return []
    if (ts.isBinaryExpression(p)) {
      const op = p.operatorToken.kind
      if ([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(op)) return []
      if (op === ts.SyntaxKind.AmpersandAmpersandToken && p.left === cur) return []
      if (op === ts.SyntaxKind.EqualsToken && p.left === cur) return [] // a write into the slot, not a use of the value
      if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) return usesOfValue(p, depth + 1, filter)
    }
    if (ts.isConditionalExpression(p)) return usesOfValue(p, depth + 1, filter)
    if (ts.isVariableDeclaration(p) && p.initializer === cur && ts.isIdentifier(p.name)) return refsOfDeclared(p.name).flatMap((r) => usesOfValue(r, depth + 1))
    if ((ts.isPropertyAssignment(p) && p.initializer === cur) || ts.isShorthandPropertyAssignment(p)) {
      const key = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null
      return key ? usesOfMember(p.parent as ts.ObjectLiteralExpression, key, depth + 1) : [{ escape: `${at(p)} a computed member` }]
    }
    return [{ escape: `${at(p)} ${short(p)} (a use the tracer does not follow)` }]
  }
  /** `MAP[k]` / `MAP.k` on the left of an assignment: the map's declared name and the key (null when the key is computed). */
  const mapSlotOf = (l: ts.Node): { map: ts.Identifier; key: string | null } | null => {
    if (!ts.isElementAccessExpression(l) && !ts.isPropertyAccessExpression(l)) return null
    const base = unwrap(l.expression)
    const b = ts.isIdentifier(base) ? bindingOf(base) : null
    if (b?.kind !== "var" || !ts.isIdentifier(b.decl.name)) return null
    const key = ts.isElementAccessExpression(l) ? (ts.isStringLiteralLike(l.argumentExpression) ? l.argumentExpression.text : null) : l.name.text
    return { map: b.decl.name, key }
  }
  /** Uses of member `key` (null = any member) of a map: through every reference of the object's binding, `MAP[k]` / `MAP.key`.
   *  `Object.keys(MAP)` reads only the keys and calls nothing. */
  const usesOfMapBinding = (mapName: ts.Identifier, key: string | null, depth: number): Use[] => {
    const out: Use[] = []
    for (const r of refsOfDeclared(mapName)) {
      let cur: ts.Node = r
      while (cur.parent && (ts.isParenthesizedExpression(cur.parent) || ts.isAsExpression(cur.parent) || ts.isNonNullExpression(cur.parent))) cur = cur.parent
      const p = cur.parent
      if (ts.isElementAccessExpression(p) && p.expression === cur) {
        const k = p.argumentExpression
        if (key !== null && ts.isStringLiteralLike(k) && k.text !== key) continue
        if (ts.isBinaryExpression(p.parent) && p.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && p.parent.left === p) continue
        const kb = key !== null && ts.isIdentifier(k) ? bindingOf(k) : null
        out.push(...usesOfValue(p, depth + 1, kb?.kind === "param" && kb.path.length === 0 && key !== null ? { fn: kb.fn, index: kb.index, key } : undefined))
      } else if (ts.isPropertyAccessExpression(p) && p.expression === cur) {
        if (key !== null && p.name.text !== key) continue
        if (ts.isBinaryExpression(p.parent) && p.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && p.parent.left === p) continue
        out.push(...usesOfValue(p, depth + 1))
      } else if (ts.isTypeOfExpression(p) || ts.isTypeQueryNode(p)) continue
      else if (ts.isCallExpression(p) && p.arguments.includes(cur as ts.Expression) && /^Object\.keys$/.test(p.expression.getText())) continue
      else out.push({ escape: `${at(r)} the map ${mapName.text} is used whole (${short(p)})` })
    }
    return out
  }
  const usesOfMember = (obj: ts.ObjectLiteralExpression, key: string, depth: number): Use[] => {
    let cur: ts.Node = obj
    while (cur.parent && (ts.isParenthesizedExpression(cur.parent) || ts.isAsExpression(cur.parent) || ts.isSatisfiesExpression(cur.parent))) cur = cur.parent
    const p = cur.parent
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return usesOfMapBinding(p.name, key, depth)
    return [{ escape: `${at(obj)} a member of an object literal that is not a named map` }]
  }
  const usesOfFnCache = new Map<FnNode, Use[]>()
  const usesOfFn = (fn: FnNode): Use[] => {
    const hit = usesOfFnCache.get(fn)
    if (hit) return hit
    let out: Use[]
    if (ts.isFunctionDeclaration(fn) && fn.name) out = refsOfDeclared(fn.name).flatMap((r) => usesOfValue(r))
    else if (ts.isMethodDeclaration(fn)) {
      const key = ts.isIdentifier(fn.name) || ts.isStringLiteral(fn.name) ? fn.name.text : null
      out = ts.isObjectLiteralExpression(fn.parent) && key ? usesOfMember(fn.parent, key, 0) : [{ escape: `${at(fn)} a class method` }]
    } else {
      let cur: ts.Node = fn
      while (cur.parent && (ts.isParenthesizedExpression(cur.parent) || ts.isAsExpression(cur.parent) || ts.isSatisfiesExpression(cur.parent))) cur = cur.parent
      const p = cur.parent
      if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && p.right === cur) {
        const slot = mapSlotOf(p.left)
        out = slot ? usesOfMapBinding(slot.map, slot.key, 0) : [{ escape: `${at(p)} assigned to ${short(p.left)}` }]
      } else out = usesOfValue(cur as ts.Expression)
    }
    usesOfFnCache.set(fn, out)
    return out
  }

  /** The client the receiver of the `.from("<table>")` chain on `line` of `file` holds. */
  const traceSite = (file: string, line: number, table: string | null): ClientTrace & { receiver: string } => {
    const sf = sfOf(file)
    let found: ts.PropertyAccessExpression | null = null
    const visit = (n: ts.Node) => {
      if (found) return
      if (ts.isPropertyAccessExpression(n) && n.name.text === "from" && ts.isCallExpression(n.parent) && n.parent.expression === n
        && sf.getLineAndCharacterOfPosition(n.name.getStart()).line + 1 === line) {
        const a0 = n.parent.arguments[0]
        if (!table || (a0 && ts.isStringLiteralLike(a0) && a0.text.replace(/^public\./, "") === table)) { found = n; return }
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
    if (!found) return { ...one("unresolved", `${file}:${line} no .from("${table}") on this line`), receiver: "?" }
    const recv = (found as ts.PropertyAccessExpression).expression
    return { ...classify(recv, 0), receiver: short(recv) }
  }
  return { traceSite, classify, sfOf }
}

/**
 * The verdict of a trace: SERVICE only when at least one source is the service client and every other source is ABSENT (a null /
 * undefined receiver — `.from` on it throws, or the path is guarded, so it never issues a signed-in read). Any session source is
 * SESSION; anything the tracer could not follow, or a receiver that is only ever absent, is UNRESOLVED.
 */
export const traceVerdict = (t: ClientTrace): "service" | "session" | "unresolved" =>
  t.classes.has("session") ? "session" : t.classes.has("service") && [...t.classes].every((c) => c === "service" || c === "absent") ? "service" : "unresolved"
