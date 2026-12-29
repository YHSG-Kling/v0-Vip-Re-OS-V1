/**
 * scripts/preview/postgrest.ts — the query engine of the PREVIEW FIXTURE BACKEND (wave 159, round Z, lane ZP).
 *
 * WHAT IT IS. A PostgREST URL-grammar parser and an in-memory evaluator, so a real `next dev` server can render real
 * pages against invented rows without a database. It answers the requests supabase-js actually sends:
 *   select=a,b,alias:c,embed(x,y),alias:table!hint(z),table!inner(*),...spread(q),col->>key,col::text
 *   col=eq|neq|gt|gte|lt|lte|like|ilike|match|imatch|is|isdistinct|in|cs|cd|ov|fts|plfts|phfts|wfts.<v>, not.<op>.<v>
 *   or=(…) / and=(…) nested to any depth, embed.col=… / embed.or=… / embed.order=… / embed.limit=…
 *   order=a.desc.nullslast,b, limit, offset, Prefer: count=exact (Content-Range), Accept: vnd.pgrst.object (single)
 *
 * WHY NOT scripts/in-memory-supabase.ts (the brief asked to reuse it "if practical"): that engine sits BEHIND the
 * supabase-js builder — it receives typed JS values (`eq("is_active", true)`) and compares with `===`. Over HTTP every
 * value arrives as TEXT (`is_active=eq.true`), so its strict equality would refuse every boolean and number; it has no
 * embeds, no count, no multi-key order, and it THROWS on grammar it does not know, which is right for a proof and wrong
 * for a render server (one unknown filter would 500 a whole page). This engine compares the way Postgres does after a
 * text cast, embeds through the committed FK graph (scripts/schema-fk-map.ts), and LOGS unknown grammar instead.
 *
 * LIVE-FAITHFUL REFUSALS (so a screenshot shows what production would show, not a kinder fake):
 *   - a table absent from the live schema cache  → 404 PGRST205 (the live "Could not find the table")
 *   - a selected/filtered column absent from it  → 400 42703
 *   - an embed between two tables joined by more than one FK, with no hint → 300 PGRST201 (CLAUDE.md §3)
 *   - single() over 0 or >1 rows                 → 406 PGRST116
 *
 * NEVER imported by app/ or lib/ (scripts/preview-harness-guard.ts proves it): this adds zero modules to the app graph.
 */

import { SCHEMA_SNAPSHOT } from "../schema-snapshot"
import { SCHEMA_FK_MAP, fkPairCount } from "../schema-fk-map"
import { LIVE_TABLES } from "../live-tables"
import { CHECK_VOCABULARIES } from "../check-vocabularies"

export type Row = Record<string, any>
export type Db = Record<string, Row[]>

// ─── select grammar ─────────────────────────────────────────────────────────────────────────────────────────────
export interface SelectField { kind: "field"; alias: string | null; path: string; cast: string | null }
export interface SelectEmbed { kind: "embed"; alias: string | null; name: string; hint: string | null; inner: boolean; spread: boolean; fields: SelectNode[] }
export interface SelectStar { kind: "star" }
export interface SelectCount { kind: "count"; alias: string | null }
export type SelectNode = SelectField | SelectEmbed | SelectStar | SelectCount

/** Split at depth-0 commas (parentheses and double quotes nest). */
export function splitTop(s: string, sep = ","): string[] {
  const out: string[] = []
  let depth = 0, cur = "", quoted = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '"' && s[i - 1] !== "\\") quoted = !quoted
    if (!quoted) {
      if (ch === "(") depth++
      else if (ch === ")") depth = Math.max(0, depth - 1)
      if (ch === sep && depth === 0) { out.push(cur); cur = ""; continue }
    }
    cur += ch
  }
  if (cur.length || out.length) out.push(cur)
  return out
}

export function parseSelect(raw: string | null | undefined): SelectNode[] {
  const s = (raw ?? "*").replace(/\s+/g, "")
  if (!s) return [{ kind: "star" }]
  return splitTop(s).filter(Boolean).map(parseSelectItem)
}

function parseSelectItem(item: string): SelectNode {
  if (item === "*") return { kind: "star" }
  const open = item.indexOf("(")
  if (open > 0 && item.endsWith(")")) {
    let head = item.slice(0, open)
    const body = item.slice(open + 1, -1)
    // `count()` aggregate (alias:count())
    if (/(^|:)count$/.test(head) && body === "") return { kind: "count", alias: head.includes(":") ? head.split(":")[0] : null }
    let spread = false
    if (head.startsWith("...")) { spread = true; head = head.slice(3) }
    let alias: string | null = null
    const colon = head.indexOf(":")
    if (colon > 0) { alias = head.slice(0, colon); head = head.slice(colon + 1) }
    const parts = head.split("!")
    const name = parts[0]
    let hint: string | null = null
    let inner = false
    for (const p of parts.slice(1)) {
      if (p === "inner") inner = true
      else if (p === "left") inner = false
      else hint = p
    }
    return { kind: "embed", alias, name, hint, inner, spread, fields: body ? parseSelect(body) : [{ kind: "star" }] }
  }
  if (item === "count") return { kind: "count", alias: null }
  let alias: string | null = null
  let rest = item
  // alias:path — but not the `::` of a cast
  const m = /^([A-Za-z_][\w]*):(?!:)(.+)$/.exec(item)
  if (m) { alias = m[1]; rest = m[2] }
  let cast: string | null = null
  const ci = rest.indexOf("::")
  if (ci > 0) { cast = rest.slice(ci + 2); rest = rest.slice(0, ci) }
  // `col.count()` style aggregates are reduced to the column itself
  rest = rest.replace(/\.(count|sum|avg|min|max)\(\)$/, "")
  return { kind: "field", alias, path: rest, cast }
}

/** The base column of a path (`metadata->a->>b` → `metadata`). */
export function baseColumn(path: string): string {
  const i = path.indexOf("->")
  return i < 0 ? path : path.slice(0, i)
}

/** The output key PostgREST gives a JSON path without alias: the LAST step. */
function pathKey(path: string): string {
  const steps = path.split(/->>?/)
  return steps[steps.length - 1]
}

/** Read a value honouring `->` (json) and `->>` (text) steps. */
export function readPath(row: Row, path: string): any {
  if (!path.includes("->")) return row[path]
  const tokens = path.split(/(->>|->)/)
  let v: any = row[tokens[0]]
  let asText = false
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i]
    let key: string | number = tokens[i + 1]
    if (v === null || v === undefined) return null
    if (typeof v === "string") { try { v = JSON.parse(v) } catch { return null } }
    if (typeof v !== "object") return null
    if (/^\d+$/.test(String(key)) && Array.isArray(v)) key = Number(key)
    v = (v as any)[key as any]
    asText = op === "->>"
  }
  if (v === undefined) return null
  if (asText && v !== null && typeof v === "object") return JSON.stringify(v)
  if (asText && v !== null) return String(v)
  return v
}

// ─── filter grammar ─────────────────────────────────────────────────────────────────────────────────────────────
export interface Leaf { kind: "leaf"; col: string; op: string; negate: boolean; value: string }
export interface Group { kind: "and" | "or"; negate: boolean; kids: FilterNode[] }
export type FilterNode = Leaf | Group

const OPS = new Set(["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike", "match", "imatch", "is", "isdistinct", "in", "cs", "cd", "ov", "sl", "sr", "nxl", "nxr", "adj", "fts", "plfts", "phfts", "wfts", "likeany", "ilikeany", "likeall", "ilikeall"])

/** Parse the right-hand side of `col=<rhs>` (e.g. `not.in.(a,b)`, `eq.5`, `fts(english).word`). */
export function parseRhs(col: string, rhs: string): Leaf {
  let negate = false
  let s = rhs
  if (s.startsWith("not.")) { negate = true; s = s.slice(4) }
  const dot = s.indexOf(".")
  let op = dot < 0 ? s : s.slice(0, dot)
  const value = dot < 0 ? "" : s.slice(dot + 1)
  op = op.replace(/\(.*\)$/, "") // fts(english) → fts
  if (!OPS.has(op)) throw new GrammarError(`unknown operator "${op}" in ${col}=${rhs}`)
  return { kind: "leaf", col, op, negate, value }
}

export class GrammarError extends Error {}

/** Parse a logic tree body, e.g. `(a.eq.1,and(b.gt.2,c.is.null),not.or(d.eq.x,e.eq.y))`. */
export function parseLogic(kind: "and" | "or", body: string, negate = false): Group {
  const inner = body.startsWith("(") && body.endsWith(")") ? body.slice(1, -1) : body
  const kids = splitTop(inner).filter(Boolean).map(parseLogicTerm)
  return { kind, negate, kids }
}

function parseLogicTerm(t: string): FilterNode {
  let s = t.trim()
  let negate = false
  if (s.startsWith("not.") && /^not\.(and|or)\(/.test(s)) { negate = true; s = s.slice(4) }
  const g = /^(and|or)(\(.*\))$/.exec(s)
  if (g) return parseLogic(g[1] as "and" | "or", g[2], negate)
  // col.op.value — col may carry json arrows (`metadata->>k.eq.v`)
  const m = /^([^.]+?(?:->>?[^.]+)*)\.(.*)$/.exec(s)
  if (!m) throw new GrammarError(`unparseable logic term "${t}"`)
  return parseRhs(m[1], m[2])
}

/** Unquote a PostgREST list item / value (`"a,b"` → `a,b`). */
function unquote(v: string): string {
  const t = v.trim()
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1).replace(/\\"/g, '"')
  return t
}

function parseList(v: string): string[] {
  const inner = v.startsWith("(") && v.endsWith(")") ? v.slice(1, -1) : v.startsWith("{") && v.endsWith("}") ? v.slice(1, -1) : v
  if (!inner) return []
  return splitTop(inner).map(unquote)
}

/** A Postgres array/json literal → JS value. `{a,b}` → ["a","b"]; `["a"]`/`{"k":1}` JSON parsed. */
function parseArrayOrJson(v: string): any {
  const t = v.trim()
  try { return JSON.parse(t) } catch { /* not JSON */ }
  if (t.startsWith("{") && t.endsWith("}")) return parseList(t)
  if (t.startsWith("(") && t.endsWith(")")) return parseList(t)
  return t
}

/** Compare two values the way Postgres compares a column with a text literal cast to the column's type. */
export function cmp(a: any, b: string): number | null {
  if (a === null || a === undefined) return null
  if (typeof a === "number") { const n = Number(b); return Number.isNaN(n) ? null : a - n }
  if (typeof a === "boolean") { const bb = b === "true" || b === "t"; return (a ? 1 : 0) - (bb ? 1 : 0) }
  const sa = typeof a === "object" ? JSON.stringify(a) : String(a)
  // numeric strings compare numerically (numeric columns serialised as strings)
  if (/^-?\d+(\.\d+)?$/.test(sa) && /^-?\d+(\.\d+)?$/.test(b)) return Number(sa) - Number(b)
  // timestamps: compare as instants when both parse
  if (/^\d{4}-\d{2}-\d{2}/.test(sa) && /^\d{4}-\d{2}-\d{2}/.test(b)) {
    const ta = Date.parse(sa), tb = Date.parse(b)
    if (!Number.isNaN(ta) && !Number.isNaN(tb)) return ta - tb
  }
  return sa < b ? -1 : sa > b ? 1 : 0
}

function likeRe(pattern: string, flags: string): RegExp {
  const esc = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[*%]/g, ".*").replace(/_/g, ".")
  return new RegExp(`^${esc}$`, flags)
}

function asText(v: any): string | null {
  if (v === null || v === undefined) return null
  return typeof v === "object" ? JSON.stringify(v) : String(v)
}

function jsonContains(container: any, contained: any): boolean {
  if (Array.isArray(contained)) {
    if (!Array.isArray(container)) return false
    return contained.every((c) => container.some((x) => jsonContains(x, c) || String(x) === String(c)))
  }
  if (contained && typeof contained === "object") {
    if (!container || typeof container !== "object") return false
    return Object.entries(contained).every(([k, v]) => jsonContains((container as any)[k], v))
  }
  return container === contained || String(container) === String(contained)
}

export function evalLeaf(row: Row, f: Leaf): boolean {
  let v = readPath(row, f.col)
  if (typeof v === "string" && (v.startsWith("{") || v.startsWith("[")) && ["cs", "cd", "ov"].includes(f.op)) { try { v = JSON.parse(v) } catch { /* text */ } }
  let r: boolean
  switch (f.op) {
    case "eq": { const c = cmp(v, unquote(f.value)); r = c === 0; break }
    case "neq": { const c = cmp(v, unquote(f.value)); r = c !== null && c !== 0; break }
    case "gt": { const c = cmp(v, unquote(f.value)); r = c !== null && c > 0; break }
    case "gte": { const c = cmp(v, unquote(f.value)); r = c !== null && c >= 0; break }
    case "lt": { const c = cmp(v, unquote(f.value)); r = c !== null && c < 0; break }
    case "lte": { const c = cmp(v, unquote(f.value)); r = c !== null && c <= 0; break }
    case "like": { const t = asText(v); r = t !== null && likeRe(unquote(f.value), "").test(t); break }
    case "ilike": { const t = asText(v); r = t !== null && likeRe(unquote(f.value), "i").test(t); break }
    case "likeany": case "ilikeany": { const t = asText(v); r = t !== null && parseList(f.value).some((p) => likeRe(p, f.op === "ilikeany" ? "i" : "").test(t)); break }
    case "likeall": case "ilikeall": { const t = asText(v); r = t !== null && parseList(f.value).every((p) => likeRe(p, f.op === "ilikeall" ? "i" : "").test(t)); break }
    case "match": { const t = asText(v); r = t !== null && new RegExp(unquote(f.value)).test(t); break }
    case "imatch": { const t = asText(v); r = t !== null && new RegExp(unquote(f.value), "i").test(t); break }
    case "is": {
      const w = f.value.toLowerCase()
      r = w === "null" ? v === null || v === undefined : w === "true" ? v === true : w === "false" ? v === false : w === "unknown" ? v === null || v === undefined : false
      break
    }
    case "isdistinct": { const w = unquote(f.value); r = w === "null" ? !(v === null || v === undefined) : v === null || v === undefined || cmp(v, w) !== 0; break }
    case "in": {
      // SQL: NULL IN (…) is not true — and NULL NOT IN (…) is not true either (handled below)
      if (v === null || v === undefined) return false
      const set = parseList(f.value)
      r = set.some((x) => cmp(v, x) === 0)
      break
    }
    case "cs": { const want = parseArrayOrJson(f.value); r = v !== null && v !== undefined && jsonContains(v, want); break }
    case "cd": { const want = parseArrayOrJson(f.value); r = v !== null && v !== undefined && jsonContains(want, v); break }
    case "ov": { const want = parseArrayOrJson(f.value); r = Array.isArray(v) && Array.isArray(want) && v.some((x) => want.some((w: any) => String(w) === String(x))); break }
    case "fts": case "plfts": case "phfts": case "wfts": {
      const t = (asText(v) ?? "").toLowerCase()
      const words = unquote(f.value).toLowerCase().replace(/[&|!'():]/g, " ").split(/\s+/).filter(Boolean)
      r = words.every((w) => t.includes(w))
      break
    }
    default: r = false
  }
  if (f.negate) {
    // SQL three-valued logic: a NULL column satisfies neither `x = v` nor `NOT (x = v)` (except is./isdistinct.)
    if ((v === null || v === undefined) && f.op !== "is" && f.op !== "isdistinct") return false
    return !r
  }
  return r
}

export function evalNode(row: Row, n: FilterNode): boolean {
  if (n.kind === "leaf") return evalLeaf(row, n)
  const r = n.kind === "and" ? n.kids.every((k) => evalNode(row, k)) : n.kids.some((k) => evalNode(row, k))
  return n.negate ? !r : r
}

// ─── the whole query string ─────────────────────────────────────────────────────────────────────────────────────
export interface OrderTerm { col: string; asc: boolean; nullsFirst: boolean }
export interface ParsedQuery {
  select: SelectNode[]
  /** filters keyed by embed path ("" = root, "agents" = the embed named/aliased agents, "a.b" nested). */
  filters: Record<string, FilterNode[]>
  order: Record<string, OrderTerm[]>
  limit: Record<string, number | undefined>
  offset: Record<string, number | undefined>
  onConflict: string[] | null
  columns: string[] | null
  /** grammar the engine could not read — logged, never thrown at the page */
  unknown: string[]
}

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns", "or", "and", "not.or", "not.and"])

export function parseOrder(v: string): OrderTerm[] {
  return splitTop(v).filter(Boolean).map((t) => {
    const parts = t.split(".")
    // the column may contain json arrows with dots? (rare) — take tokens until a modifier
    const mods = new Set(["asc", "desc", "nullsfirst", "nullslast"])
    const colParts: string[] = []
    const modParts: string[] = []
    for (const p of parts) (mods.has(p) && colParts.length ? modParts : colParts).push(p)
    const asc = !modParts.includes("desc")
    const nullsFirst = modParts.includes("nullsfirst") ? true : modParts.includes("nullslast") ? false : !asc
    return { col: colParts.join("."), asc, nullsFirst }
  })
}

export function parseQuery(params: URLSearchParams): ParsedQuery {
  const q: ParsedQuery = { select: parseSelect(params.get("select")), filters: {}, order: {}, limit: {}, offset: {}, onConflict: null, columns: null, unknown: [] }
  const push = (path: string, n: FilterNode) => { (q.filters[path] ??= []).push(n) }
  for (const [key, value] of params.entries()) {
    try {
      if (key === "select") continue
      if (key === "on_conflict") { q.onConflict = value.split(",").map((s) => s.trim()).filter(Boolean); continue }
      if (key === "columns") { q.columns = value.replace(/"/g, "").split(",").map((s) => s.trim()).filter(Boolean); continue }
      // embed-scoped modifiers: `agents.order`, `agents.limit`, `a.b.or`
      const lastDot = key.lastIndexOf(".")
      const tail = lastDot < 0 ? key : key.slice(lastDot + 1)
      const prefix = lastDot < 0 ? "" : key.slice(0, lastDot)
      const isModifier = ["order", "limit", "offset", "or", "and"].includes(tail) && (lastDot < 0 || !prefix.endsWith("not"))
      if (isModifier || (tail === "or" || tail === "and")) {
        const path = prefix.replace(/(^|\.)not$/, "")
        const neg = /(^|\.)not$/.test(prefix)
        if (tail === "order") q.order[path] = parseOrder(value)
        else if (tail === "limit") q.limit[path] = Number(value)
        else if (tail === "offset") q.offset[path] = Number(value)
        else push(path, parseLogic(tail as "and" | "or", value, neg))
        continue
      }
      if (RESERVED.has(key)) continue
      // a filter: `col=…` or `embed.col=…` (a json path col never contains a plain dot before an arrow)
      const arrow = key.indexOf("->")
      const head = arrow < 0 ? key : key.slice(0, arrow)
      const d = head.lastIndexOf(".")
      const path = d < 0 ? "" : head.slice(0, d)
      const col = d < 0 ? key : key.slice(d + 1)
      push(path, parseRhs(col, value))
    } catch (e) {
      q.unknown.push(`${key}=${value} (${(e as Error).message})`)
    }
  }
  return q
}

// ─── schema knowledge ───────────────────────────────────────────────────────────────────────────────────────────
const LIVE = new Set<string>([...LIVE_TABLES, ...Object.keys(SCHEMA_SNAPSHOT)])

export function tableExists(table: string, extra: Set<string> = new Set()): boolean {
  return LIVE.has(table) || extra.has(table)
}

/** Columns the live schema cache knows for a table, or null when the table is not covered (then nothing is refused). */
export function knownColumns(table: string): Set<string> | null {
  const c = SCHEMA_SNAPSHOT[table]
  return c ? new Set(c) : null
}

export interface Relation { target: string; card: "one" | "many"; fromCol: string; toCol: string }

/** Resolve an embed the way PostgREST does: by table name, FK column name, or `!hint` (column or constraint name). */
export function resolveRelation(source: string, e: { name: string; hint: string | null }): Relation | { error: string; code: string } {
  const srcFks = SCHEMA_FK_MAP[source] ?? {}
  // 1) the embed names an FK column of the source → many-to-one
  if (srcFks[e.name]) return { target: srcFks[e.name], card: "one", fromCol: e.name, toCol: "id" }
  const target = e.name
  const tgtFks = SCHEMA_FK_MAP[target] ?? {}
  const m2o = Object.entries(srcFks).filter(([, t]) => t === target).map(([c]) => c)
  const o2m = Object.entries(tgtFks).filter(([, t]) => t === source).map(([c]) => c)
  const hintCol = (h: string, table: string): string | null => {
    if (h.endsWith("_fkey") && h.startsWith(`${table}_`)) return h.slice(table.length + 1, -"_fkey".length)
    return h
  }
  if (e.hint) {
    const hs = hintCol(e.hint, source)
    if (hs && m2o.includes(hs)) return { target, card: "one", fromCol: hs, toCol: "id" }
    const ht = hintCol(e.hint, target)
    if (ht && o2m.includes(ht)) return { target, card: "many", fromCol: "id", toCol: ht }
    // hint names a target-side constraint we cannot map — fall through to the unhinted rule
  }
  if (source === target) {
    // self-reference: PostgREST needs a hint; take the single FK if there is one
    if (m2o.length === 1) return { target, card: "one", fromCol: m2o[0], toCol: "id" }
  }
  if (!e.hint && fkPairCount(source, target) > 1) {
    return { code: "PGRST201", error: `Could not embed because more than one relationship was found for '${source}' and '${target}'` }
  }
  if (m2o.length >= 1) return { target, card: "one", fromCol: m2o[0], toCol: "id" }
  if (o2m.length >= 1) return { target, card: "many", fromCol: "id", toCol: o2m[0] }
  // no FK knowledge: conventional names
  const singular = (t: string) => t.replace(/ies$/, "y").replace(/s$/, "")
  if (knownColumns(source)?.has(`${singular(target)}_id`)) return { target, card: "one", fromCol: `${singular(target)}_id`, toCol: "id" }
  if (knownColumns(target)?.has(`${singular(source)}_id`)) return { target, card: "many", fromCol: "id", toCol: `${singular(source)}_id` }
  return { code: "PGRST200", error: `Could not find a relationship between '${source}' and '${target}' in the schema cache` }
}

// ─── evaluation ─────────────────────────────────────────────────────────────────────────────────────────────────
export class QueryError extends Error {
  constructor(public status: number, public code: string, message: string, public hint: string | null = null) { super(message) }
}

export interface EvalContext {
  db: Db
  /** Row-level visibility (the tenant RLS emulation) — applied to every table read, root and embedded. */
  visible: (table: string, row: Row) => boolean
  /** Tables the fixture serves although the live cache lacks them (never used to hide a live refusal). */
  extraTables?: Set<string>
  log?: (msg: string) => void
}

function sortRows(rows: Row[], terms: OrderTerm[] | undefined): Row[] {
  if (!terms?.length) return rows
  return [...rows].sort((a, b) => {
    for (const t of terms) {
      const va = readPath(a, t.col), vb = readPath(b, t.col)
      const an = va === null || va === undefined, bn = vb === null || vb === undefined
      if (an && bn) continue
      if (an) return t.nullsFirst ? -1 : 1
      if (bn) return t.nullsFirst ? 1 : -1
      const c = cmp(va, asText(vb) ?? "") ?? 0
      if (c !== 0) return t.asc ? Math.sign(c) : -Math.sign(c)
    }
    return 0
  })
}

function checkColumns(table: string, q: { select: SelectNode[]; filters: FilterNode[]; order?: OrderTerm[] }): void {
  const cols = knownColumns(table)
  if (!cols) return
  const named: string[] = []
  for (const n of q.select) if (n.kind === "field") named.push(baseColumn(n.path))
  const walk = (f: FilterNode) => { if (f.kind === "leaf") named.push(baseColumn(f.col)); else f.kids.forEach(walk) }
  q.filters.forEach(walk)
  for (const o of q.order ?? []) named.push(baseColumn(o.col))
  const miss = named.find((c) => c && !cols.has(c))
  if (miss) throw new QueryError(400, "42703", `column ${table}.${miss} does not exist`)
}

/** Read `table` with the parsed query; `path` is the embed path for nested filters. Returns the projected rows. */
export function readTable(ctx: EvalContext, table: string, q: ParsedQuery, path = "", seed?: Row[]): Row[] {
  if (!tableExists(table, ctx.extraTables)) throw new QueryError(404, "PGRST205", `Could not find the table 'public.${table}' in the schema cache`)
  const select = path === "" ? q.select : []
  const filters = q.filters[path] ?? []
  checkColumns(table, { select: path === "" ? select : [], filters, order: q.order[path] })
  let rows = (seed ?? ctx.db[table] ?? []).filter((r) => ctx.visible(table, r))
  rows = rows.filter((r) => filters.every((f) => evalNode(r, f)))
  return rows
}

/** Project rows through select nodes, resolving embeds (recursively). Root filters/order/limit are applied by the caller. */
export function project(ctx: EvalContext, table: string, rows: Row[], nodes: SelectNode[], q: ParsedQuery, path: string): Row[] {
  const out: Row[] = []
  // pre-resolve embeds once
  const embeds = nodes.filter((n): n is SelectEmbed => n.kind === "embed").map((e) => {
    const rel = resolveRelation(table, e)
    if ("error" in rel) throw new QueryError(rel.code === "PGRST201" ? 300 : 400, rel.code, rel.error, rel.code === "PGRST201" ? "Try changing the embed to use a !<constraint> hint" : null)
    const key = e.alias ?? e.name
    const childPath = path ? `${path}.${key}` : key
    if (!tableExists(rel.target, ctx.extraTables)) throw new QueryError(404, "PGRST205", `Could not find the table 'public.${rel.target}' in the schema cache`)
    checkColumns(rel.target, { select: e.fields, filters: q.filters[childPath] ?? [], order: q.order[childPath] })
    return { e, rel, key, childPath }
  })
  const fieldCols = knownColumns(table)
  for (const r of rows) {
    let o: Row = {}
    let dropped = false
    for (const n of nodes) {
      if (n.kind === "star") Object.assign(o, r)
      else if (n.kind === "field") o[n.alias ?? pathKey(n.path)] = castValue(readPath(r, n.path), n.cast)
      else if (n.kind === "count") o[n.alias ?? "count"] = rows.length
    }
    for (const { e, rel, key, childPath } of embeds) {
      const all = (ctx.db[rel.target] ?? []).filter((x) => ctx.visible(rel.target, x))
      const fromV = r[rel.fromCol]
      let kids = all.filter((x) => fromV !== null && fromV !== undefined && String(x[rel.toCol]) === String(fromV))
      const f = q.filters[childPath] ?? []
      const filtered = f.length > 0
      kids = kids.filter((x) => f.every((n) => evalNode(x, n)))
      kids = sortRows(kids, q.order[childPath])
      const off = q.offset[childPath] ?? 0
      const lim = q.limit[childPath]
      kids = kids.slice(off, lim === undefined ? undefined : off + lim)
      const projected = project(ctx, rel.target, kids, e.fields, q, childPath)
      if (rel.card === "one") {
        const one = projected[0] ?? null
        if (e.inner && !one) { dropped = true; break }
        // a filtered to-one embed that misses reads as null (PostgREST semantics without !inner)
        if (e.spread) { if (one) Object.assign(o, one) } else o[key] = one
      } else {
        if (e.inner && projected.length === 0) { dropped = true; break }
        if (e.inner === false && filtered && projected.length === 0) { /* left join: parent kept with [] */ }
        if (e.spread) { for (const p of projected) Object.assign(o, p) } else o[key] = projected
      }
    }
    if (!dropped) out.push(o)
    void fieldCols
  }
  return out
}

function castValue(v: any, cast: string | null): any {
  if (!cast || v === null || v === undefined) return v
  if (cast === "text" || cast === "varchar") return typeof v === "object" ? JSON.stringify(v) : String(v)
  if (["int", "int4", "int8", "integer", "bigint", "numeric", "float", "float8", "real"].includes(cast)) { const n = Number(v); return Number.isNaN(n) ? v : n }
  return v
}

export interface ReadResult { rows: Row[]; total: number }

/** The full GET: filter, inner-embed drop, order, window, project. */
export function runSelect(ctx: EvalContext, table: string, q: ParsedQuery): ReadResult {
  let rows = readTable(ctx, table, q)
  rows = sortRows(rows, q.order[""])
  // project first (inner embeds can drop parents), then window — PostgREST counts after the inner join
  const projected = project(ctx, table, rows, q.select, q, "")
  const total = projected.length
  const off = q.offset[""] ?? 0
  const lim = q.limit[""]
  return { rows: projected.slice(off, lim === undefined ? undefined : off + lim), total }
}

/** Rows matched by the root filters (for PATCH / DELETE). */
export function matchRows(ctx: EvalContext, table: string, q: ParsedQuery): Row[] {
  if (!tableExists(table, ctx.extraTables)) throw new QueryError(404, "PGRST205", `Could not find the table 'public.${table}' in the schema cache`)
  const filters = q.filters[""] ?? []
  checkColumns(table, { select: [], filters })
  return (ctx.db[table] ?? []).filter((r) => ctx.visible(table, r) && filters.every((f) => evalNode(r, f)))
}

/** PGRST204: a write naming a column the table does not have is refused ENTIRELY (CLAUDE.md §3). */
export function checkWriteColumns(table: string, rows: Row[]): void {
  const cols = knownColumns(table)
  if (!cols) return
  for (const r of rows) for (const k of Object.keys(r)) {
    if (!cols.has(k)) throw new QueryError(400, "PGRST204", `Could not find the '${k}' column of '${table}' in the schema cache`)
  }
  checkVocabulary(table, rows)
}

/**
 * A text value a single-column CHECK does not admit is refused the way the live database refuses it — 23514, the whole
 * write — read from the generated cache `scripts/check-vocabularies.ts`. NULL is not a value and passes. The fixture seed
 * is held to the same rule (scripts/preview-harness-guard.ts), so a screenshot never shows a state the database forbids.
 */
export function checkVocabulary(table: string, rows: Row[]): void {
  const vocab = CHECK_VOCABULARIES[table]
  if (!vocab) return
  for (const r of rows) for (const [col, allowed] of Object.entries(vocab)) {
    const v = r[col]
    if (v == null || typeof v !== "string") continue
    if (!allowed.includes(v)) throw new QueryError(400, "23514", `new row for relation "${table}" violates check constraint on "${col}" (value "${v}")`)
  }
}
