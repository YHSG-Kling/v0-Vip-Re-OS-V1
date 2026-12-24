#!/usr/bin/env tsx
/**
 * scripts/embed-join-path-census.ts   (npm run test:embed-join-path-census)
 * ───────────────────────────────────────────────────────────────────────────
 * REPO-WIDE census of PostgREST embeds: every `.from("t")…select("…rel(…)…")` chain in the
 * application source, every embed walked RECURSIVELY (`agents(users(...))` is two hops), each
 * hop classified against the foreign-key graph.
 *
 * THE DEFECT CLASS
 * `app/actions/ai-showing-management.ts` read `.from("showings").select("*, users(first_name)")`.
 * `showings` has NO foreign key to `users`, so PostgREST refused the WHOLE read (PGRST200); the
 * code did not read the error, so every call answered "Showing not found" — a door that never
 * worked. The sibling trap is PGRST201: a bare embed between two tables joined by MORE THAN ONE
 * foreign key. scripts/phantom-embed-simulator.ts has the extractor but probes two files only.
 *
 * CLASSES
 *   OK          exactly one FK path (either direction), or a junction table joins the two
 *               (PostgREST's many-to-many), or the embed names its FK (`!fk_col`, or the
 *               relation IS an FK column of the parent).
 *   NO_PATH     PGRST200 — both tables are live, no FK between them in either direction.
 *   AMBIGUOUS   PGRST201 — more than one FK between the two and no hint.
 *   UNRESOLVED  the parent is a variable / interpolated name / a table the FK map and LIVE_TABLES
 *               do not know (view, RPC), or the relation is neither a live table nor an FK column
 *               of the parent. Published with its count; never guessed.
 *
 * DISCIPLINE (CLAUDE.md §2)
 *   - reads comment-stripped source (scripts/strip-comments.ts); structure is walked on
 *     blankStrings output, the select literal is read from stringLiterals() — so a tombstone or a
 *     fixture inside a comment is never a call site and a `(` inside a string never unbalances.
 *   - positive controls: the pre-fix showings→users shape, a break at the SECOND hop, a template
 *     literal, an ambiguous pair derived from the FK map; negative controls: the fixed
 *     `agents(users(...))`, a hinted ambiguous embed, an embed in a comment. Table pairs are
 *     DERIVED from the FK map, never hardcoded, so the controls cannot rot into waypoints.
 *   - shrink-only baseline scripts/embed-join-path-baseline.json, keyed by a fingerprint of the
 *     select text (not a line number). A finding not in the baseline fails; a baseline entry that
 *     no longer matches fails.
 *
 * BLIND SPOTS (published beside the number every run): a select given as a variable / constant /
 * concatenation is counted as "opaque" and not walked; `.or()` / `.filter()` embedded-table paths
 * and `!inner` filter targets are not checked; hints naming a constraint are accepted without
 * verifying the constraint exists; embeds nested under a failed hop are not separately counted.
 */
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs"
import { join, relative } from "node:path"
import { createHash } from "node:crypto"
import { blankStrings, stringLiterals, type StringLiteral } from "./strip-comments"
import { SCHEMA_FK_MAP, SCHEMA_FK_COLUMN_AMBIGUOUS, SCHEMA_FK_PAIR_CARDINALITY, fkPairCount } from "./schema-fk-map"
import { LIVE_TABLES } from "./live-tables"
import { fkPairExists } from "./phantom-embed-simulator"

export type Klass = "OK" | "NO_PATH" | "AMBIGUOUS" | "UNRESOLVED"

export interface Hop {
  path: string // showings>agents>users
  parent: string
  relation: string
  klass: Klass
  detail: string
}
export interface SelectRecord {
  file: string
  line: number
  table: string | null // null = dynamic
  select: string // normalised literal
  hops: Hop[]
}
export interface FileScan {
  selects: SelectRecord[]
  opaqueSelects: number
  dynamicFrom: number
}

const LIVE = new Set<string>([...LIVE_TABLES, ...Object.keys(SCHEMA_FK_MAP)])
const JOIN_TYPE_HINTS = new Set(["inner", "left", "right", "full"])
const AGGREGATES = new Set(["count", "sum", "avg", "min", "max"])
const HOLE = "\u0001"

function hasJunction(a: string, b: string): boolean {
  for (const t of Object.keys(SCHEMA_FK_MAP)) {
    if (t === a || t === b) continue
    const targets = Object.values(SCHEMA_FK_MAP[t])
    if (targets.includes(a) && targets.includes(b)) return true
  }
  return false
}

/** Classify ONE hop. Returns the class and, for a resolvable hop, the target table to recurse into. */
export function classifyHop(parent: string, relation: string, hints: string[]): { klass: Klass; detail: string; target: string | null } {
  if (parent.includes(HOLE) || relation.includes(HOLE)) return { klass: "UNRESOLVED", detail: "interpolated name", target: null }
  if (!LIVE.has(parent)) return { klass: "UNRESOLVED", detail: `parent "${parent}" is not a live table (view / unknown)`, target: null }
  if (SCHEMA_FK_COLUMN_AMBIGUOUS[parent]?.[relation]) return { klass: "UNRESOLVED", detail: `FK column ${parent}.${relation} has several targets`, target: null }
  const byColumn = SCHEMA_FK_MAP[parent]?.[relation]
  if (byColumn) return { klass: "OK", detail: `FK column ${parent}.${relation} -> ${byColumn}`, target: byColumn }
  if (!LIVE.has(relation)) return { klass: "UNRESOLVED", detail: `relation "${relation}" is neither a live table nor an FK column of ${parent}`, target: null }
  const fkHints = hints.filter((h) => !JOIN_TYPE_HINTS.has(h))
  if (!fkPairExists(parent, relation)) {
    if (hasJunction(parent, relation)) return { klass: "OK", detail: "many-to-many through a junction table", target: relation }
    return { klass: "NO_PATH", detail: `no foreign key between ${parent} and ${relation} in either direction (PGRST200)`, target: null }
  }
  if (fkHints.length) return { klass: "OK", detail: `hinted !${fkHints.join("!")}`, target: relation }
  const n = fkPairCount(parent, relation)
  if (n > 1) return { klass: "AMBIGUOUS", detail: `${n} foreign keys join ${parent} and ${relation}; no hint (PGRST201)`, target: null }
  return { klass: "OK", detail: "one foreign key", target: relation }
}

/** Split `a, b(c, d), e` on TOP-LEVEL commas. */
function splitTop(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ""
  for (const ch of s) {
    if (ch === "(") depth++
    else if (ch === ")") depth--
    if (ch === "," && depth === 0) { out.push(cur); cur = "" } else cur += ch
  }
  if (cur.trim()) out.push(cur)
  return out
}

/** Walk a select literal's embeds recursively. `trail` is the path of tables so far. */
export function walkSelect(parent: string, literal: string, trail: string[] = [parent]): Hop[] {
  const hops: Hop[] = []
  for (const item of splitTop(literal)) {
    const open = item.indexOf("(")
    if (open < 0) continue
    const close = item.lastIndexOf(")")
    if (close < open) continue
    let head = item.slice(0, open).trim().replace(/^\.\.\./, "")
    const inner = item.slice(open + 1, close)
    // aggregates: `count()`, `amount.sum()`
    if (AGGREGATES.has(head) || /\.(count|sum|avg|min|max)$/.test(head)) continue
    head = head.split("::")[0]
    const colon = head.indexOf(":")
    const rest = colon >= 0 ? head.slice(colon + 1) : head
    const [relRaw, ...hints] = rest.split("!").map((x) => x.trim())
    const relation = relRaw
    if (!/^[a-z0-9_\u0001]+$/i.test(relation)) continue
    const c = classifyHop(parent, relation, hints)
    const path = [...trail, relation].join(">")
    hops.push({ path, parent, relation, klass: c.klass, detail: c.detail })
    if (c.target && inner.trim()) hops.push(...walkSelect(c.target, inner, [...trail, relation]))
  }
  return hops
}

function lineOf(src: string, idx: number): number {
  let n = 1
  for (let i = 0; i < idx; i++) if (src.charCodeAt(i) === 10) n++
  return n
}

/** Scan one file's source for every `.from(<lit>)` chain carrying a `.select(<lit>)`. */
export function scanSource(rawSource: string, file: string): FileScan {
  const code = blankStrings(rawSource) // comments + string contents blanked; offsets intact
  const lits = stringLiterals(rawSource)
  const byStart = new Map<number, StringLiteral>()
  for (const l of lits) byStart.set(l.start, l)
  const scan: FileScan = { selects: [], opaqueSelects: 0, dynamicFrom: 0 }
  const ws = (i: number) => { while (i < code.length && /\s/.test(code[i])) i++; return i }
  const closeOf = (open: number): number => {
    let depth = 0
    for (let i = open; i < code.length; i++) {
      if (code[i] === "(") depth++
      else if (code[i] === ")") { depth--; if (depth === 0) return i }
    }
    return -1
  }
  const litText = (l: StringLiteral) => l.text.replace(/\$\{\}/g, HOLE)

  for (const m of code.matchAll(/\.from\s*\(/g)) {
    const open = (m.index ?? 0) + m[0].length - 1
    const close = closeOf(open)
    if (close < 0) continue
    const arg = ws(open + 1)
    const fromLit = byStart.get(arg)
    let table: string | null = null
    if (fromLit && ws(arg + (fromLit.end - fromLit.start)) === close) table = litText(fromLit)
    // walk the chain of method calls that follows
    let pos = close + 1
    const selects: Array<{ lit: StringLiteral | null }> = []
    for (;;) {
      let p = ws(pos)
      if (code[p] === "?" && code[p + 1] === ".") p++
      if (code[p] !== ".") break
      p = ws(p + 1)
      const id = /^[A-Za-z_$][\w$]*/.exec(code.slice(p, p + 64))
      if (!id) break
      p = ws(p + id[0].length)
      if (code[p] !== "(") break
      const c2 = closeOf(p)
      if (c2 < 0) break
      if (id[0] === "select") {
        const a = ws(p + 1)
        if (a === c2) { pos = c2 + 1; continue } // `.select()` — returns the written row; no literal to walk
        const lit = byStart.get(a)
        // the literal must be the WHOLE first argument (up to `,` or `)`) — no concatenation
        const after = lit ? ws(a + (lit.end - lit.start)) : -1
        selects.push({ lit: lit && (code[after] === "," || code[after] === ")") ? lit : null })
      }
      pos = c2 + 1
    }
    if (selects.length === 0) continue
    if (table !== null && /^[a-z][a-z0-9_]*$/.test(table) === false && !table.includes(HOLE)) continue // storage bucket etc.
    for (const s of selects) {
      if (!s.lit) { scan.opaqueSelects++; continue }
      const text = litText(s.lit)
      if (!text.includes("(")) { scan.selects.push({ file, line: lineOf(rawSource, s.lit.start), table, select: norm(text), hops: [] }); continue }
      let hops: Hop[]
      if (table === null) {
        scan.dynamicFrom++
        hops = walkEmbedsUnknownParent(text)
      } else hops = walkSelect(table, text)
      scan.selects.push({ file, line: lineOf(rawSource, s.lit.start), table, select: norm(text), hops })
    }
  }
  return scan
}

function walkEmbedsUnknownParent(text: string): Hop[] {
  const out: Hop[] = []
  for (const h of walkSelect("\u0001dynamic", text)) out.push({ ...h, klass: "UNRESOLVED", detail: "parent table is a variable" })
  return out
}

const norm = (s: string) => s.replace(/\u0001/g, "${}").replace(/\s+/g, " ").trim()
const fp = (file: string, table: string | null, path: string, select: string) =>
  `${file}|${table ?? "?"}|${path}|${createHash("sha1").update(select).digest("hex").slice(0, 10)}`

// ── controls ────────────────────────────────────────────────────────────────

function deriveControls() {
  const live = (t: string) => LIVE.has(t)
  // AMBIGUOUS pair: two distinct live tables joined by >1 FK
  let ambiguous: [string, string] | null = null
  for (const k of Object.keys(SCHEMA_FK_PAIR_CARDINALITY).sort()) {
    const [a, b] = k.split("|")
    if (a !== b && live(a) && live(b) && fkPairExists(a, b) && !SCHEMA_FK_MAP[a]?.[b] && !SCHEMA_FK_MAP[b]?.[a]) { ambiguous = [a, b]; break }
  }
  const tables = Object.keys(SCHEMA_FK_MAP).sort()
  // OK single-FK pair a -> b (column on a, count 1)
  let okPair: [string, string, string] | null = null
  for (const a of tables) for (const [col, b] of Object.entries(SCHEMA_FK_MAP[a])) {
    if (!okPair && a !== b && fkPairCount(a, b) === 1 && live(b) && !SCHEMA_FK_COLUMN_AMBIGUOUS[a]?.[col]) okPair = [a, b, col]
  }
  // no-path: pre-fix shape wants (showings, users); otherwise any pair with no FK and no junction
  const noPath = (a: string, b: string) => live(a) && live(b) && !fkPairExists(a, b) && !hasJunction(a, b)
  let np: [string, string] | null = noPath("showings", "users") ? ["showings", "users"] : null
  if (!np) outer: for (const a of tables) for (const b of tables) if (noPath(a, b)) { np = [a, b]; break outer }
  // second-hop: a -> b ok, b -> d no path
  let second: [string, string, string] | null = null
  if (okPair) for (const d of tables) if (!second && noPath(okPair[1], d)) second = [okPair[0], okPair[1], d]
  return { ambiguous, okPair, np, second }
}

function selfTest(): string[] {
  const problems: string[] = []
  const expect = (name: string, c: boolean) => { if (!c) problems.push(name) }
  const { ambiguous, okPair, np, second } = deriveControls()
  expect("control derivation: an ambiguous pair, an OK pair, a no-path pair and a second-hop shape were all found in the FK map", !!(ambiguous && okPair && np && second))
  if (!(ambiguous && okPair && np && second)) return problems
  const klassOf = (src: string) => scanSource(src, "control.ts").selects.flatMap((s) => s.hops.map((h) => h.klass))
  const has = (src: string, k: Klass) => klassOf(src).includes(k)
  // POSITIVE
  expect("POSITIVE no-path literal (the pre-fix showings→users shape) is NO_PATH", has(`const r = await sb.from("${np[0]}").select("*, ${np[1]}(first_name)").single()`, "NO_PATH"))
  expect("POSITIVE a break at the SECOND hop is NO_PATH and the first hop is OK",
    (() => { const k = klassOf(`sb.from("${second[0]}").select("id, ${second[1]}(${second[2]}(*))")`); return k[0] === "OK" && k[1] === "NO_PATH" })())
  expect("POSITIVE a template-literal select is walked", has("sb.from(`" + np[0] + "`).select(`*, " + np[1] + "(*)`)", "NO_PATH"))
  expect("POSITIVE a multi-line select is walked", has("sb\n  .from(\"" + np[0] + "\")\n  .select(\n    `id,\n     " + np[1] + "(*)`\n  )", "NO_PATH"))
  expect("POSITIVE an ambiguous pair with no hint is AMBIGUOUS", has(`sb.from("${ambiguous[0]}").select("*, ${ambiguous[1]}(*)")`, "AMBIGUOUS"))
  expect("POSITIVE a single-quoted select is walked", has(`sb.from('${np[0]}').select('*, ${np[1]}(*)')`, "NO_PATH"))
  expect("POSITIVE a variable parent is UNRESOLVED, not silently OK", has(`sb.from(tbl).select("*, ${np[1]}(*)")`, "UNRESOLVED"))
  // NEGATIVE
  expect("NEGATIVE one real FK is OK", klassOf(`sb.from("${okPair[0]}").select("*, ${okPair[1]}(*)")`).every((k) => k === "OK"))
  expect("NEGATIVE an embed by FK column is OK", klassOf(`sb.from("${okPair[0]}").select("*, ${okPair[2]}(*)")`).every((k) => k === "OK"))
  expect("NEGATIVE a hinted ambiguous embed is OK", klassOf(`sb.from("${ambiguous[0]}").select("*, ${ambiguous[1]}!fk_any(*)")`).every((k) => k === "OK"))
  expect("NEGATIVE !inner is a join type, not an FK hint — an ambiguous pair stays AMBIGUOUS", has(`sb.from("${ambiguous[0]}").select("*, ${ambiguous[1]}!inner(*)")`, "AMBIGUOUS"))
  expect("NEGATIVE an embed inside a // comment is not code", klassOf(`// sb.from("${np[0]}").select("*, ${np[1]}(*)")\nconst a = 1`).length === 0)
  expect("NEGATIVE an embed inside a block comment is not code", klassOf(`/* sb.from("${np[0]}").select("*, ${np[1]}(*)") */\nconst a = 1`).length === 0)
  expect("NEGATIVE a `//` URL in a string earlier in the file does not hide a later live defect",
    has(`const u = "https://x.test/a"\nsb.from("${np[0]}").select("*, ${np[1]}(*)")`, "NO_PATH"))
  expect("NEGATIVE a select with no embed yields no hop", klassOf(`sb.from("${np[0]}").select("id, name")`).length === 0)
  expect("NEGATIVE an aggregate count() is not an embed", klassOf(`sb.from("${np[0]}").select("id, count()")`).length === 0)
  return problems
}

// ── repo scan ───────────────────────────────────────────────────────────────

const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "scripts", "plugins", ".claude", "public", ".vercel", "coverage"])
function walk(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) out.push(p)
  }
}

interface BaselineEntry { key: string; file: string; klass: Klass; select: string; reason: string }

function main() {
  const root = process.cwd()
  console.log("══════════════════════════════════════════════════")
  console.log(" Embed join-path census — a lookup naming a related table with no foreign-key path")
  console.log("══════════════════════════════════════════════════")
  const problems = selfTest()
  console.log(problems.length ? ` controls: ${problems.length} FAILED` : " controls: all positive and negative controls behave")
  problems.forEach((p) => console.log("   x " + p))

  const files: string[] = []
  walk(root, files)
  let selects = 0, opaque = 0, dynamicFrom = 0
  const counts: Record<Klass, number> = { OK: 0, NO_PATH: 0, AMBIGUOUS: 0, UNRESOLVED: 0 }
  const findings: Array<{ key: string; file: string; line: number; klass: Klass; path: string; detail: string; select: string }> = []
  const unresolvedReasons = new Map<string, number>()
  let embedSelects = 0
  for (const f of files) {
    const rel = relative(root, f).split("\\").join("/")
    const src = readFileSync(f, "utf8")
    if (!/\.from\s*\(/.test(src)) continue
    const r = scanSource(src, rel)
    opaque += r.opaqueSelects
    dynamicFrom += r.dynamicFrom
    for (const s of r.selects) {
      selects++
      if (s.hops.length) embedSelects++
      for (const h of s.hops) {
        counts[h.klass]++
        if (h.klass === "UNRESOLVED") unresolvedReasons.set(h.detail.replace(/"[^"]*"/g, '"…"'), (unresolvedReasons.get(h.detail.replace(/"[^"]*"/g, '"…"')) ?? 0) + 1)
        if (h.klass === "NO_PATH" || h.klass === "AMBIGUOUS") {
          findings.push({ key: fp(rel, s.table, h.path, s.select), file: rel, line: s.line, klass: h.klass, path: h.path, detail: h.detail, select: s.select })
        }
      }
    }
  }
  const embeds = counts.OK + counts.NO_PATH + counts.AMBIGUOUS + counts.UNRESOLVED
  console.log(`\n files scanned: ${files.length} (app roots of tsconfig.app.json: every .ts/.tsx outside scripts/, plugins/, node_modules/, .next/)`)
  console.log(` .from(...).select(<literal>) chains scanned: ${selects} (${embedSelects} carry at least one embed)`)
  console.log(` embeds walked (every hop, nested included): ${embeds}`)
  console.log(`   OK ${counts.OK} · NO_PATH ${counts.NO_PATH} · AMBIGUOUS ${counts.AMBIGUOUS} · UNRESOLVED ${counts.UNRESOLVED}`)
  console.log(` BLIND SPOTS: ${opaque} select call(s) with a non-literal argument not walked; ${dynamicFrom} chain(s) on a variable/interpolated table (all their embeds UNRESOLVED);`)
  console.log("   .or()/.filter() embedded paths, constraint-name hints and embeds under an already-failed hop are not checked.")
  if (unresolvedReasons.size) {
    console.log(" UNRESOLVED by reason:")
    for (const [k, v] of [...unresolvedReasons].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`   ${v}  ${k}`)
  }

  const bpath = join(root, "scripts/embed-join-path-baseline.json")
  const baseline: BaselineEntry[] = existsSync(bpath) ? JSON.parse(readFileSync(bpath, "utf8")).entries : []
  const bkeys = new Set(baseline.map((b) => b.key))
  const fkeys = new Set(findings.map((f) => f.key))
  const fresh = findings.filter((f) => !bkeys.has(f.key))
  const stale = baseline.filter((b) => !fkeys.has(b.key))
  console.log(`\n findings: ${findings.length} · baseline: ${baseline.length} · new: ${fresh.length} · stale baseline: ${stale.length}`)
  for (const f of findings) console.log(`   ${bkeys.has(f.key) ? "[baselined]" : "[NEW]      "} ${f.klass} ${f.file}:${f.line} ${f.path} — ${f.detail}`)
  for (const b of stale) console.log(`   [STALE baseline entry — remove it] ${b.klass} ${b.file} ${b.key}`)
  const noReason = baseline.filter((b) => !b.reason || b.reason.length < 12)
  noReason.forEach((b) => console.log(`   [baseline entry without a reason] ${b.key}`))

  const fail = problems.length + fresh.length + stale.length + noReason.length
  if (fail > 0) { console.log(`\n EMBED_JOIN_PATH_CENSUS_FAIL (${fail})`); process.exit(1) }
  console.log("\n EMBED_JOIN_PATH_CENSUS_PASS")
}

if (process.argv[1] && /embed-join-path-census(\.ts)?$/.test(process.argv[1])) main()
