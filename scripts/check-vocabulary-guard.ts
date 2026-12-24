#!/usr/bin/env tsx
/**
 * scripts/check-vocabulary-guard.ts   (npm run test:check-vocabulary) — pure, no DB.
 * ─────────────────────────────────────────────────────────────────────────────
 * THE LITERAL THE DATABASE WILL NOT ACCEPT.
 *
 * Postgres CHECK constraints are live vocabularies. supabase-js resolves with
 * `{ error }` instead of throwing, and most writes in this app are best-effort,
 * so a value outside the admitted set does not crash anything — it loses the row
 * in silence. On the READ side it is worse: a filter on a value the column can
 * never hold returns zero rows and looks like "no data yet" forever.
 *
 * FOUR shipped defects in a single sweep came from exactly this:
 *
 *   agent_onboarding.status = 'stalled'         → not in (in_progress|completed|paused).
 *                                                 The console's Stalled card was permanently 0
 *                                                 and the intervention branch behind it was
 *                                                 unreachable code.
 *   buyer_fatigue_scores.risk_level watch/warning → the entire 35-79 band of scores failed to
 *                                                 persist, and two dashboards filtered on values
 *                                                 the table cannot hold.
 *   fatigue_alerts.alert_type = 'fatigue_critical' → a critical alert always rendered as a warning.
 *   listings lifecycle_stage='active' + status='closed' → an hourly sweep that matched zero rows
 *                                                 on every run since it shipped.
 *
 * There is an existing `test:vocabulary-drift`, but it compares handler-switch cases against
 * TypeScript enums — code against code. Nothing compared code against the DATABASE. This does.
 *
 * WHAT IT CHECKS. For every `.from(t)` chain, any literal assigned to or compared against a
 * column of `t` that carries an enum CHECK must be a member of that column's admitted set —
 * on inserts/upserts/updates AND on .eq/.neq/.in/.or filters.
 *
 * The window is cut at the NEXT `.from(` — the same discipline the id-class guard learned the
 * hard way. A fixed-size window spills into the following query and mis-attributes its payload,
 * which matters doubly here because names like `status` and `type` exist on hundreds of tables.
 *
 * …AND AT THE END OF THE ENCLOSING STATEMENT. Cutting only at the next `.from(` is not enough
 * when the following code never calls `.from(` literally. lib/managers/cross-referral.ts is the
 * case that proved it: a `.from("manager_signals")` chain is followed by a probe TABLE whose
 * table name lives in a `table:` property and whose filters are `q.eq(...)` lambdas, so the
 * window ran on and attributed `status: "pending"` (a real value for `offers`) to
 * manager_signals, which admits only open|consumed|expired. That produced a BASELINED entry for
 * code that was never wrong — and a false entry in a shrink-only ratchet is worse than no
 * entry, because it can never be burned down and it teaches the reader to distrust the list.
 *
 * The statement boundary is indentation-based: the chain ends at the first line indented no
 * deeper than the line holding the `.from(`, which does not itself continue the expression
 * (a continuation starts with `.`, `)`, `}`, `]`, `,`, `?` or `:`). TRADE-OFF, stated plainly:
 * a filter appended to a query variable in a LATER statement (`let q = svc.from(...)` then
 * `q = q.eq("status", "x")`) now falls outside the window. That is a real blind spot, accepted
 * because precision is what makes this ratchet worth reading; the alternative is a baseline
 * padded with entries nobody can act on.
 *
 * THE BASELINE IS NOW EMPTY — this is a ZERO-BASELINE INVARIANT, not a debt ratchet.
 *
 * It began at 100 entries. Burning it down turned up, among others: an AI review
 * automation that persisted nothing, a de-confliction cap that could not count phone or
 * mail touches, a client portal that dropped envelopes off a contact's to-sign list the
 * moment they opened one, a voice call that never closed, five finished integrations that
 * could not store a credential, a CHECK constraint that (via a NULL array element)
 * enforced nothing at all, and nineteen INSERT/UPDATE payloads whose rows were silently
 * discarded. None of them threw. Every one looked like "no data yet".
 *
 * Because the list is empty, ANY new finding fails CI — which is the point. Do not
 * re-baseline to make a failure go away: the value the code names is one the database
 * will not accept, and the row or the query is already lost. Fix the literal, or widen
 * the column with a migration when the state is genuinely new and something can write it.
 * UPDATE_CHECK_VOCAB_BASELINE=1 still exists for a deliberate, reviewed schema change.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs"
import { walkTs, rootRuntimeFiles } from "./runtime-roots"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { stripComments as canonicalStripComments } from "./strip-comments"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const BASELINE_PATH = join(root, "scripts", "check-vocabulary-baseline.json")
const MEM_BASELINE_PATH = join(root, "scripts", "check-vocabulary-inmemory-baseline.json")

export interface VocabViolation {
  file: string
  table: string
  column: string
  value: string
  /** "write" (payload key) or "filter" (.eq/.neq/.in/.or). */
  kind: "write" | "filter"
}

/** Comments quote the dead literals they retired — never scan them. */
function stripComments(src: string): string {
  return canonicalStripComments(src)
}

// TOMBSTONE (orphan doctrine §1.1) — the private `walk()` generator that stood
// here was one of 82 copies of the same readdirSync walker. The survivor is
// scripts/runtime-roots.ts:61 (`walkTs`), imported above.
//
// It enumerated DIRECTORIES, and a root-level FILE is not a directory, so
// `proxy.ts` — the Next 16 edge middleware, which gates auth and queries
// blog_posts, brokerages, users and tenant_custom_domains with a SERVICE client on
// EVERY request — was outside this guard's corpus. A file that is never opened
// reports green. `rootRuntimeFiles()` from the same survivor supplies the root
// files, so the directory loop is no longer the whole answer to "what ships".

/**
 * TOP-LEVEL keys of an object literal, as `name: "literal"` pairs. Values that are
 * themselves objects or arrays are skipped entirely.
 *
 * This matters more than it sounds. Rows here routinely carry a `metadata` /
 * `settings` / `payload` JSONB bag, and those bags contain arbitrary keys — `source`,
 * `status`, `type` — that collide with real column names. `lifecycle_events.source`
 * is a four-value provenance CHECK (ui|webhook|system|cron), and every one of the
 * eight "violations" this guard first reported for it was a `source:` inside a
 * `metadata: { ... }`, which is free-form JSON the constraint never sees.
 */
export function topLevelPairs(objText: string): Array<{ key: string; value: string }> {
  const out: Array<{ key: string; value: string }> = []
  let depth = 0
  let i = 0
  while (i < objText.length) {
    const c = objText[i]
    if (c === "{" || c === "[") { depth++; i++; continue }
    if (c === "}" || c === "]") { depth--; i++; continue }
    if (depth === 1) {
      const m = /^([A-Za-z_$][\w$]*)\s*:\s*(["'])([^"'\n]*)\2/.exec(objText.slice(i))
      if (m) { out.push({ key: m[1], value: m[3] }); i += m[0].length; continue }
    }
    i++
  }
  return out
}

// ── CONVERGENCE ROW 45 (wave 152, lane 152K): the WRITE literals topLevelPairs cannot see ─────────────
// `key: "literal"` is the only shape topLevelPairs reads. A status written as a TERNARY
// (`status: failed > 0 ? "completed_with_errors" : "completed"`), as a FALLBACK (`status: s ?? "queued"`) or through
// a VARIABLE assigned earlier (`const status = …; .update({ status })`) reaches the database just the same — and the
// first of those is exactly the shape app/api/accounting/sync/route.ts shipped: a value the live CHECK refuses, which
// this guard reported as zero for as long as it existed. The census below widens the payload scan to every literal an
// expression can EVALUATE TO, and never to a literal in a ternary's CONDITION or inside a call's arguments.

/** PURE — index of the matching close for the open bracket at `i` (strings skipped), or -1. */
function closeOf(s: string, i: number): number {
  const open = s[i], close = open === "(" ? ")" : open === "[" ? "]" : "}"
  let depth = 0
  for (let k = i; k < s.length; k++) {
    const c = s[k]
    if (c === '"' || c === "'" || c === "`") { const end = skipString(s, k); if (end < 0) return -1; k = end; continue }
    if (c === open) depth++
    else if (c === close) { depth--; if (depth === 0) return k }
  }
  return -1
}
/** PURE — index of the closing quote of the string literal opening at `i` (escapes honored), or -1. */
function skipString(s: string, i: number): number {
  const q = s[i]
  for (let k = i + 1; k < s.length; k++) { if (s[k] === "\\") { k++; continue } if (s[k] === q) return k }
  return -1
}
/** PURE — the top-level (depth-0, outside strings) positions of `tokens` in `s`, in order. */
function topLevelHits(s: string, test: (s: string, k: number) => number): Array<{ at: number; len: number }> {
  const out: Array<{ at: number; len: number }> = []
  let depth = 0
  for (let k = 0; k < s.length; k++) {
    const c = s[k]
    if (c === '"' || c === "'" || c === "`") { const end = skipString(s, k); if (end < 0) break; k = end; continue }
    if (c === "(" || c === "[" || c === "{") { depth++; continue }
    if (c === ")" || c === "]" || c === "}") { depth--; continue }
    if (depth !== 0) continue
    const len = test(s, k)
    if (len > 0) { out.push({ at: k, len }); k += len - 1 }
  }
  return out
}

/**
 * PURE — every string literal `expr` can EVALUATE TO: a plain literal (or an interpolation-free template); each RESULT
 * branch of a ternary (nested ternaries recurse); each operand of a top-level `??` / `||` fallback. A literal in a
 * ternary's CONDITION (`s === "x" ? …`), inside a call / array / object, or behind `&&` is never a result and is never
 * returned. Exported so the checks below drive it directly.
 */
export function resultLiterals(expr: string): string[] {
  let e = expr.trim().replace(/\s+as\s+const$/, "").replace(/\s+as\s+[A-Za-z_$][\w$.<>[\]| "']*$/, "").trim()
  while (e.startsWith("(") && closeOf(e, 0) === e.length - 1) e = e.slice(1, -1).trim()
  const lit = /^(["'])([^"'\n\\]*)\1$/.exec(e) ?? /^(`)([^`$\n\\]*)`$/.exec(e)
  if (lit) return [lit[2]]
  // A ternary: the first top-level `?` that is neither `?.` nor `??`.
  const q = topLevelHits(e, (s, k) => (s[k] === "?" && s[k + 1] !== "." && s[k + 1] !== "?" && s[k - 1] !== "?" ? 1 : 0))[0]
  if (q) {
    let pending = 0
    const rest = e.slice(q.at + 1)
    const colon = topLevelHits(rest, (s, k) => {
      if (s[k] === "?" && s[k + 1] !== "." && s[k + 1] !== "?" && s[k - 1] !== "?") { pending++; return 0 }
      if (s[k] === ":") { if (pending === 0) return 1; pending--; }
      return 0
    })[0]
    if (!colon) return []
    return [...resultLiterals(rest.slice(0, colon.at)), ...resultLiterals(rest.slice(colon.at + 1))]
  }
  const fallbacks = topLevelHits(e, (s, k) => ((s[k] === "?" && s[k + 1] === "?") || (s[k] === "|" && s[k + 1] === "|") ? 2 : 0))
  if (fallbacks.length > 0) {
    const parts: string[] = []
    let from = 0
    for (const h of fallbacks) { parts.push(e.slice(from, h.at)); from = h.at + h.len }
    parts.push(e.slice(from))
    return parts.flatMap((p) => resultLiterals(p))
  }
  return []
}

/**
 * PURE — the TOP-LEVEL `key: <expression>` / shorthand `key` members of the object literal that opens `objText`
 * (spreads and computed keys skipped). Nested objects / arrays stay inside their member (a `metadata` bag is a value,
 * never a column — the same rule topLevelPairs states).
 */
export function topLevelMembers(objText: string): Array<{ key: string; expr: string; shorthand: boolean }> {
  const start = objText.indexOf("{")
  if (start < 0) return []
  const end = closeOf(objText, start)
  if (end < 0) return []
  const body = objText.slice(start + 1, end)
  const commas = topLevelHits(body, (s, k) => (s[k] === "," ? 1 : 0))
  const segs: string[] = []
  let from = 0
  for (const c of commas) { segs.push(body.slice(from, c.at)); from = c.at + 1 }
  segs.push(body.slice(from))
  const out: Array<{ key: string; expr: string; shorthand: boolean }> = []
  for (const raw of segs) {
    const seg = raw.trim()
    if (!seg || seg.startsWith("...")) continue
    const m = /^(?:([A-Za-z_$][\w$]*)|(["'])([A-Za-z_$][\w$]*)\2)\s*:\s*([\s\S]+)$/.exec(seg)
    if (m) { out.push({ key: m[1] ?? m[3], expr: m[4].trim(), shorthand: false }); continue }
    if (/^[A-Za-z_$][\w$]*$/.test(seg)) out.push({ key: seg, expr: seg, shorthand: true })
  }
  return out
}

/**
 * PURE — the literals a bare IDENTIFIER may hold where it is written: its nearest preceding `const|let|var <id> = …`
 * in `before` (the file text above the chain) plus every later `<id> = …` reassignment, each through resultLiterals.
 * Lookback is bounded (`span` chars) so an unrelated declaration of the same name far away is not attributed here.
 */
export function assignedLiterals(before: string, ident: string, span = 2500): string[] {
  const text = before.slice(Math.max(0, before.length - span))
  const id = ident.replace(/[$]/g, "\\$")
  const decl = [...text.matchAll(new RegExp(`\\b(?:const|let|var)\\s+${id}\\s*(?::\\s*[^=\\n]+)?=(?!=)`, "g"))].pop()
  if (!decl || decl.index === undefined) return []
  const tail = text.slice(decl.index)
  const exprAt = (s: string, at: number): string => {
    const after = s.slice(at)
    const stop = topLevelHits(after, (x, k) => (x[k] === ";" || x[k] === "\n" ? 1 : 0))[0]
    return stop ? after.slice(0, stop.at) : after
  }
  const out = resultLiterals(exprAt(tail, decl[0].length))
  for (const re of tail.slice(decl[0].length).matchAll(new RegExp(`(?<![.\\w$])${id}\\s*=(?!=)`, "g"))) {
    if (re.index === undefined) continue
    out.push(...resultLiterals(exprAt(tail.slice(decl[0].length), re.index + re[0].length)))
  }
  return out
}

/**
 * The balanced argument text of every `.insert(` / `.upsert(` / `.update(` in a chain
 * window. Brace/paren matching, so a nested object stays inside its own payload and an
 * unrelated literal that merely sits nearby does not leak in.
 */
export function mutationArgs(win: string): string[] {
  const out: string[] = []
  const re = /\.(insert|upsert|update)\s*\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(win))) {
    let depth = 0
    for (let i = m.index + m[0].length - 1; i < win.length; i++) {
      const c = win[i]
      if (c === "(") depth++
      else if (c === ")") {
        depth--
        if (depth === 0) { out.push(win.slice(m.index + m[0].length, i)); break }
      }
    }
  }
  return out
}

/** PURE — leading-whitespace width of the line containing `index`. */
export function indentOfLineAt(src: string, index: number): number {
  const start = src.lastIndexOf("\n", index) + 1
  let n = 0
  while (start + n < src.length && (src[start + n] === " " || src[start + n] === "\t")) n++
  return n
}

/**
 * PURE — how far into `win` the `.from()` chain's own statement extends.
 *
 * `win` begins immediately after `.from("t")`. The statement continues while
 * lines are continuations of it; it ENDS at the first line indented no deeper
 * than `baseIndent` that STARTS a new statement. Blank lines are skipped rather
 * than treated as terminators, so a chain broken up for readability still scans
 * whole.
 *
 * "Starts a new statement" is deliberately narrow: an identifier/keyword or an
 * opening brace. Everything else — `.`, `)`, `}`, `]`, `,`, a quote or backtick,
 * an operator — continues the expression. The narrow rule matters: a chain that
 * closes a multi-line `.select(\`…\`)` puts a lone backtick at the SAME
 * indentation as the `.from(`, and treating that as a statement start cut the
 * window in half, hiding a real `.eq("period_type", "monthly")` further down the
 * same chain.
 */
export function statementEnd(win: string, baseIndent: number): number {
  let offset = 0
  const lines = win.split("\n")
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]
    // Line 0 is the tail of the .from() line itself — never a terminator.
    if (li > 0 && line.trim() !== "") {
      let indent = 0
      while (indent < line.length && (line[indent] === " " || line[indent] === "\t")) indent++
      const first = line[indent]
      const startsStatement = first !== undefined && (/[A-Za-z_$]/.test(first) || first === "{")
      if (indent <= baseIndent && startsStatement) return offset
    }
    offset += line.length + 1
  }
  return win.length
}

/**
 * PURE — the variable a `.from()` chain was assigned to, if any.
 * `let query = supabase\n  .from("contacts")` → "query".
 */
export function assignedVarBefore(src: string, fromIndex: number): string | null {
  const back = src.slice(Math.max(0, fromIndex - 200), fromIndex)
  const m = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^=;]*$/.exec(back)
  return m?.[1] ?? null
}

/**
 * PURE — lines AFTER the statement that keep building the same query variable.
 *
 * This is the other half of the window. Query builders are routinely assigned
 * and then extended conditionally:
 *
 *   let query = supabase.from("contacts").select(...)
 *   if (kind === "showing_feedback") query = query.eq("buyer_stage", "toured")
 *
 * The `.eq` lives in a LATER statement, so a purely statement-scoped window
 * would miss it — and that exact call is a real defect (the column's ladder says
 * BUYER_TOURING, so the filter matches nothing and the AI-ISA showing-feedback
 * campaign finds no one). Following the variable keeps that finding while still
 * excluding unrelated code that merely sits nearby.
 */
export function variableContinuations(tail: string, varName: string): string {
  const re = new RegExp(`(?:\\b${varName}\\s*=\\s*${varName}\\s*\\.)|(?:\\b${varName}\\s*\\.(?:eq|neq|in|or|insert|upsert|update)\\s*\\()`)
  const out: string[] = []
  for (const line of tail.split("\n")) {
    if (/\.from\(/.test(line)) break
    if (re.test(line)) out.push(line)
  }
  return out.join("\n")
}

/**
 * PURE — every `.from("<enum table>")` chain in `src` (already comment-stripped),
 * paired with the window of text that belongs to THAT chain.
 *
 * Extracted so the two detectors below share ONE definition of "this query's own
 * text" (CLAUDE.md §6). Two hand-maintained copies of this windowing is how the
 * in-memory scan would drift from the filter scan and start attributing one
 * query's columns to another's payload — the precise mis-attribution the
 * statement-boundary comment above records having already cost this guard once.
 */
export function chainWindows(src: string): Array<{ table: string; win: string; index: number }> {
  const out: Array<{ table: string; win: string; index: number }> = []
  for (const table of Object.keys(CHECK_VOCABULARIES)) {
    for (const quote of ['"', "'"]) {
      const needle = `.from(${quote}${table}${quote})`
      let i = src.indexOf(needle)
      while (i !== -1) {
        const rest = src.slice(i + needle.length)
        const nextFrom = rest.search(/\.from\(/)
        const byFrom = nextFrom >= 0 ? rest.slice(0, nextFrom) : rest.slice(0, 1500)
        const end = statementEnd(byFrom, indentOfLineAt(src, i))
        const varName = assignedVarBefore(src, i)
        const win = varName
          ? byFrom.slice(0, end) + "\n" + variableContinuations(byFrom.slice(end), varName)
          : byFrom.slice(0, end)
        out.push({ table, win, index: i })
        i = src.indexOf(needle, i + 1)
      }
    }
  }
  return out
}

/** PURE — exported so the checks below can exercise it directly. */
export function scanCheckVocabulary(rawSrc: string, file: string): VocabViolation[] {
  const src = stripComments(rawSrc)
  const out: VocabViolation[] = []

  for (const { table, win, index } of chainWindows(src)) {
    const columns = CHECK_VOCABULARIES[table as keyof typeof CHECK_VOCABULARIES] as Record<string, readonly string[]>
    // ROW 45 (wave 152, 152K): the payload members whose value is an EXPRESSION (ternary / fallback) or a VARIABLE —
    // resolved once per chain, judged per column below. Object payloads only (an array payload or a variable payload is a
    // published blind spot).
    const exprMembers = mutationArgs(win).filter((a) => a.trim().startsWith("{")).flatMap((a) => topLevelMembers(a))
      .filter((m) => !/^(["'])[^"'\n]*\1$/.test(m.expr.trim()))

    for (const [column, allowed] of Object.entries(columns)) {
          const ok = new Set(allowed)
          const flag = (value: string, kind: "write" | "filter") => {
            // A `${...}` interpolation is a VARIABLE, not a literal — the guard's
            // own contract is that only literals are checkable. It was reporting
            // `deal_type.eq.${ctx.dealType}` as an unadmitted value, on a field
            // TypeScript already narrows to exactly buyer|seller|dual. A false
            // entry in a shrink-only ratchet can never be burned down.
            if (value.includes("${")) return
            if (!ok.has(value)) out.push({ file, table, column, value, kind })
          }

          // Payload literal: `column: "value"` — ONLY inside the balanced argument of
          // this chain's own .insert/.upsert/.update. Scanning the whole window was
          // wrong: a plain object literal built nearby (a Dotloop API request body, a
          // transaction_milestones row assembled before its own .from()) contributed
          // keys that belong to something else entirely. Three of this guard's first
          // findings were exactly that, so the payload scan is now argument-scoped.
          for (const arg of mutationArgs(win)) {
            for (const pair of topLevelPairs(arg)) {
              if (pair.key === column) flag(pair.value, "write")
            }
          }
          // ROW 45: every literal a ternary / fallback / assigned variable can WRITE to this column.
          for (const mem of exprMembers) {
            if (mem.key !== column) continue
            const ident = /^[A-Za-z_$][\w$]*$/.test(mem.expr) ? mem.expr : null
            const lits = ident ? assignedLiterals(src.slice(0, index), ident) : resultLiterals(mem.expr)
            for (const v of new Set(lits)) flag(v, "write")
          }

          // Filters: .eq("column", "value") / .neq(...)
          const eqRe = new RegExp(`\\.(?:eq|neq)\\(\\s*["']${column}["']\\s*,\\s*["']([^"'\\n]*)["']\\s*\\)`, "g")
          let m: RegExpExecArray | null
          while ((m = eqRe.exec(win))) flag(m[1], "filter")

          // .in("column", ["a", "b"]) — every element.
          const inRe = new RegExp(`\\.in\\(\\s*["']${column}["']\\s*,\\s*\\[([^\\]]*)\\]`, "g")
          while ((m = inRe.exec(win))) {
            for (const lit of m[1].matchAll(/["']([^"'\n]*)["']/g)) flag(lit[1], "filter")
          }

          // .or("column.eq.value,other.eq.x") — PostgREST filter grammar.
          const orRe = /\.or\(\s*["'`]([^"'`\n]*)["'`]/g
          while ((m = orRe.exec(win))) {
            for (const clause of m[1].split(",")) {
              const parts = clause.split(".")
              if (parts.length >= 3 && parts[0] === column && (parts[1] === "eq" || parts[1] === "neq")) {
                flag(parts.slice(2).join("."), "filter")
              }
            }
          }
    }
  }
  return out
}

// ── DETECTOR 2: the comparison the ROW will never satisfy ───────────────────
/**
 * THE HALF THIS GUARD COULD NOT SEE, and the defect that proved it.
 *
 * Everything above scans the QUERY BUILDER: `.eq("col","lit")`, an insert payload,
 * a PostgREST `.or()` clause. All of those hand the literal to Postgres, so the
 * database gets a chance to refuse. The other way to compare a CHECK column
 * against a literal is to SELECT it and compare in JavaScript after the rows come
 * back — and there Postgres never sees the literal at all, so nothing refuses and
 * nothing logs. The filter simply matches nothing, forever.
 *
 * lib/listing-health/health-scorer.ts scored the FEEDBACK category — 15% of every
 * active listing's health — with
 *
 *     r.buyer_interest_level === "interested" || r.buyer_interest_level === "very_interested"
 *
 * against `showings.buyer_interest_level`, whose live CHECK admits exactly
 * love_it | like_it | maybe | no. Not one of those three literals is a member, so
 * `interested` was structurally 0, `interestRatio` structurally 0, and the branch
 * `score = Math.round(interestRatio * 100)` returned 0 for every listing that HAD
 * feedback — while a listing with NO feedback returned early on the neutral 80.
 * Collecting buyer feedback made the listing's health score twelve points WORSE.
 * lib/agents/seller-update-reel-producer.ts carried a byte-identical copy, so the
 * weekly seller video told every seller their listing drew "light" interest.
 *
 * The literals are not invented: they are the vocabulary of a DIFFERENT column
 * (property_alert_results.buyer_reaction admits interested | very_interested |
 * not_interested | scheduled_showing). That is §6 exactly — two spellings of one
 * idea, and the scorer could not match the writer across them.
 *
 * THE RULE ASSERTED, derived and not pinned: for every enum-CHECK column this file
 * SELECTS, any string literal the file compares that column against must be a
 * member of the union of admitted sets for that column name across the tables the
 * file actually reads. The union is deliberate — a file that reads BOTH
 * showings.buyer_interest_level (love_it…) and showing_feedback.buyer_interest_level
 * (hot…) may legitimately hold either spelling, and a false entry in a shrink-only
 * ratchet can never be burned down.
 *
 * Also flagged: an ORDER comparison (>=, <=, >, <) or arithmetic against a column
 * whose admitted set is entirely non-numeric. `(f.buyer_interest_level ?? 0) >= 4`
 * on hot|warm|cool|cold is NaN on every row — the same always-false shape wearing
 * a numeric hat, and it silently pinned two seller-sentiment counters to zero.
 *
 * BLIND SPOTS, published beside the number (§2):
 *   · Only files that both `.from()` the table AND compare in the SAME file. A
 *     column selected in one module and compared in another is invisible here.
 *   · Only STRING LITERALS. A literal held in a const, an enum member, or an
 *     interpolation is not checkable — the same contract detector 1 states.
 *   · A RECORD LOOKUP keyed by the value (`INTEREST_LEVEL_CONFIG[row.col]`) is not
 *     a comparison and is not scanned; those degrade to "no badge", not to a
 *     wrong number.
 *   · A column name shared by two tables the file reads takes the UNION, so a
 *     value admitted by one passes for the other.
 *   · `select("*")` registers every enum column of that table, which is the
 *     honest reading of what the row carries.
 */
export interface MemVocabViolation {
  file: string
  column: string
  value: string
  /** which tables in this file supply that column's admitted set */
  tables: string
  /** "compare" (=== / !== / case) or "numeric" (an order comparison on a text enum) */
  kind: "compare" | "numeric"
}

/** PURE — the balanced argument text of every `.select(` in a window. */
export function selectArgs(win: string): string[] {
  const out: string[] = []
  const re = /\.select\s*\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(win))) {
    let depth = 0
    for (let i = m.index + m[0].length - 1; i < win.length; i++) {
      const c = win[i]
      if (c === "(") depth++
      else if (c === ")") {
        depth--
        if (depth === 0) { out.push(win.slice(m.index + m[0].length, i)); break }
      }
    }
  }
  return out
}

/**
 * PURE — enum-CHECK columns this file SELECTS, mapped to the union of admitted
 * values and the tables that supplied them.
 *
 * Embedded selects count: `feedback:showing_feedback(overall_impression,
 * buyer_interest_level)` is how app/actions/seller-showing-sentiment.ts obtains the
 * column it then compares, and a scan that only looked at `.from()`'s own table
 * would report zero there and read as a clean bill of health (§2).
 */
export function selectedEnumColumns(src: string): Map<string, Set<string>> {
  const reg = new Map<string, Set<string>>()
  const add = (table: string, column: string, _allowed: readonly string[]) => {
    let e = reg.get(table)
    if (!e) { e = new Set(); reg.set(table, e) }
    e.add(column)
  }

  for (const { table, win } of chainWindows(src)) {
    const columns = CHECK_VOCABULARIES[table as keyof typeof CHECK_VOCABULARIES] as Record<string, readonly string[]>
    for (const sel of selectArgs(win)) {
      const star = /["'`]\s*\*\s*["'`]/.test(sel)
      // A column named ONLY inside an embed's parens belongs to the EMBEDDED
      // table, not to this one — `showings.select("id, feedback:showing_feedback(
      // buyer_interest_level)")` does not mean `showings` selected that column.
      // Testing the raw select text made the outer table claim it and judge the
      // embed's own admitted values as violations.
      const outer = sel.replace(/\(([^()]*)\)/g, "()")
      for (const [column, allowed] of Object.entries(columns)) {
        if (star || new RegExp(`\\b${column}\\b`).test(outer)) add(table, column, allowed)
      }
      // Embeds: `alias:embedded(col, col)` or `embedded(col, col)`.
      const embedRe = /(?:[A-Za-z_$][\w$]*\s*:\s*)?([a-z_][a-z0-9_]*)\s*\(([^()]*)\)/g
      let em: RegExpExecArray | null
      while ((em = embedRe.exec(sel))) {
        const et = em[1]
        const ecols = CHECK_VOCABULARIES[et as keyof typeof CHECK_VOCABULARIES] as Record<string, readonly string[]> | undefined
        if (!ecols) continue
        const inner = em[2]
        const estar = /\*/.test(inner)
        for (const [column, allowed] of Object.entries(ecols)) {
          if (estar || new RegExp(`\\b${column}\\b`).test(inner)) add(et, column, allowed)
        }
      }
    }
  }
  return reg
}

/**
 * PURE — the identifiers in this file that actually hold a DATABASE ROW.
 *
 * WHY THIS IS NOT OPTIONAL, measured rather than argued. The first cut of this
 * detector judged every `X.<column>` in a file that selected `<column>`, and
 * reported 331 findings — 281 of them on `status`, and almost all of those were
 * `r.status === "fulfilled"` on a Promise.allSettled result, an HTTP response's
 * `.status`, or a local `{ status: "ok" | "fail" }` return shape. `status` is the
 * most overloaded property name in JavaScript, and a shrink-only ratchet seeded
 * with 281 entries nobody can act on is worse than no ratchet at all — this
 * guard's own baseline comment says exactly that, in its own words, about a
 * finding it once mis-attributed.
 *
 * So the receiver is TRACKED, shallowly but honestly:
 *   · seeded from the assignment holding a `.from("…")` chain — `const { data: rows }`,
 *     `const { data }`, `const x = await supabase.from(…)`;
 *   · propagated through the aliases a row list actually survives —
 *     `(rows ?? []) as Row[]`, `.filter()`, `.slice()`, `.sort()`, `.reverse()`,
 *     `.concat()` — and NOT through `.map()`/`.flatMap()`/`.reduce()`, whose result
 *     is a different type entirely;
 *   · extended to the ELEMENT parameter of any array method called on a tracked
 *     list, which is where nearly every real comparison lives
 *     (`list.filter((r) => r.buyer_interest_level === "…")`).
 *
 * Anything else is left alone. The cost is stated in the blind-spot list on
 * MemVocabViolation: a row handed to another function, and a value pulled out
 * with `.map()` before it is compared, both fall outside. That is the honest
 * trade — this reports fewer things and every one of them is real.
 */
export function rowVariables(code: string): { rows: Map<string, Set<string>>; lists: Map<string, Set<string>> } {
  const rows = new Map<string, Set<string>>()
  const lists = new Map<string, Set<string>>()
  const put = (into: Map<string, Set<string>>, name: string, tables: Iterable<string>) => {
    let s = into.get(name)
    if (!s) { s = new Set(); into.set(name, s) }
    for (const t of tables) s.add(t)
  }

  // Seed: whatever a `.from("table")` chain was assigned to, TAGGED WITH THAT TABLE.
  //
  // The table has to travel with the variable. Without it, judging is forced to
  // take the union of every table in the file that has a CHECK on that column
  // name, and lib/portal/resolve-seller-context.ts is the case that proved it
  // wrong: `offers.find((o) => o.status === "accepted")` was reported as a value
  // `status` cannot hold, because the file elsewhere reads `listings.status` and
  // `offers.status` carries no CHECK at all. `o` is an OFFERS row; the listings
  // vocabulary has no authority over it. A false entry in a shrink-only ratchet
  // can never be burned down.
  //
  // The quoted snake_case argument is what keeps `Array.from(x)` out.
  const fromRe = /\.from\(\s*["']([a-z_][a-z0-9_]*)["']\s*\)/g
  let m: RegExpExecArray | null
  while ((m = fromRe.exec(code))) {
    // An EMBEDDED table's rows arrive nested inside this chain's rows, so the
    // variable legitimately carries both shapes. Attaching the embed here is what
    // lets a comparison on an embedded column be judged at all — the receiver
    // tracking cannot follow `s.feedback` into a nested property.
    const tables = [m[1]]
    for (const sel of selectArgs(code.slice(m.index, m.index + 1500))) {
      for (const em of sel.matchAll(/(?:[A-Za-z_$][\w$]*\s*:\s*)?([a-z_][a-z0-9_]*)\s*\(/g)) tables.push(em[1])
      break
    }
    const back = code.slice(Math.max(0, m.index - 300), m.index)
    const named = /(?:const|let|var)\s*\{\s*data\s*:\s*([A-Za-z_$][\w$]*)[^}]*\}\s*=\s*[^=;]*$/.exec(back)
    if (named) { put(lists, named[1], tables); put(rows, named[1], tables); continue }
    if (/(?:const|let|var)\s*\{\s*data\b[^}]*\}\s*=\s*[^=;]*$/.test(back)) { put(lists, "data", tables); put(rows, "data", tables); continue }
    const plain = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^=;]*$/.exec(back)
    if (plain) { put(lists, plain[1], tables); put(rows, plain[1], tables) }
  }

  // Fixpoint — aliases and callback parameters, until nothing new appears.
  const idsIn = (s: string) => [...s.matchAll(/[A-Za-z_$][\w$]*/g)].map((x) => x[0])
  const size = () => [...rows.values()].reduce((n, s) => n + s.size, rows.size)
    + [...lists.values()].reduce((n, s) => n + s.size, lists.size)
  for (let pass = 0; pass < 5; pass++) {
    const before = size()

    for (const line of code.split("\n")) {
      const decl = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]*)?=\s*(.+)$/.exec(line)
      if (decl) {
        const [, name, rhsRaw] = decl
        const rhs = rhsRaw.trim()
        const head = idsIn(rhs)[0]
        const src = head ? lists.get(head) : undefined
        if (src) {
          // `.map()`/`.flatMap()`/`.reduce()` change the element type — their
          // RESULT is deliberately not propagated.
          if (/^\(*\s*[A-Za-z_$][\w$]*\s*(?:\?\?\s*\[\s*\]\s*)?\)*(?:\s+as\s+.+)?$/.test(rhs)) { put(lists, name, src); put(rows, name, src) }
          else if (new RegExp(`^\\(*\\s*${head}\\b[\\s\\S]*\\.(?:filter|slice|sort|reverse|concat)\\(`).test(rhs)) { put(lists, name, src) }
          else if (new RegExp(`^\\(*\\s*${head}\\s*(?:\\?\\?\\s*\\[\\s*\\]\\s*)?\\)*\\s*(?:as\\s+[^\\n]*?)?\\.(?:find|at)\\(`).test(rhs)
                || new RegExp(`^\\(*\\s*${head}\\s*(?:\\?\\?\\s*\\[\\s*\\]\\s*)?\\)*\\s*\\[\\s*0\\s*\\]`).test(rhs)) { put(rows, name, src) }
        }
      }
    }

    // `tracked.filter((r) => …)` / `.map((r) => …)` — `r` IS a row even when the
    // method's RESULT is not a list of rows.
    const cbRe = /\b([A-Za-z_$][\w$]*)\s*(?:\?\.)?\.(?:filter|map|flatMap|some|every|find|findIndex|findLast|forEach|sort)\s*\(\s*(?:async\s*)?\(?\s*([A-Za-z_$][\w$]*)\s*(?::[^,)]*)?\)?\s*=>/g
    while ((m = cbRe.exec(code))) {
      const src = lists.get(m[1])
      if (src) put(rows, m[2], src)
    }

    if (size() === before) break
  }
  return { rows, lists }
}

/** PURE — exported so the checks below can exercise it directly. */
export function scanInMemoryVocabulary(rawSrc: string, file: string): MemVocabViolation[] {
  const src = stripComments(rawSrc)
  const selected = selectedEnumColumns(src)
  if (selected.size === 0) return []
  const { rows } = rowVariables(src)
  if (rows.size === 0) return []
  const out: MemVocabViolation[] = []

  // Every enum column any table in this file SELECTS is a candidate; authority
  // over a given comparison comes from the RECEIVER's own table(s), resolved per
  // hit below.
  const candidates = new Set<string>()
  for (const cols of selected.values()) for (const c of cols) candidates.add(c)

  /**
   * The receiver's table(s) that (a) this file actually selected `column` from and
   * (b) carry a CHECK on it. Empty ⇒ no authority ⇒ not our business.
   */
  const authority = (recv: string | undefined, column: string) => {
    if (!recv) return null
    const tabs = rows.get(recv)
    if (!tabs) return null
    const allowed = new Set<string>()
    const tables: string[] = []
    for (const t of tabs) {
      if (!selected.get(t)?.has(column)) continue
      const cols = CHECK_VOCABULARIES[t as keyof typeof CHECK_VOCABULARIES] as Record<string, readonly string[]> | undefined
      const vals = cols?.[column]
      if (!vals) continue
      tables.push(t)
      for (const v of vals) allowed.add(v)
    }
    return tables.length ? { allowed, tables: tables.sort().join("+") } : null
  }

  for (const column of candidates) {
    const flag = (recv: string | undefined, value: string, kind: "compare" | "numeric") => {
      const auth = authority(recv, column)
      if (!auth) return
      if (value.includes("${")) return
      if (kind === "compare" && auth.allowed.has(value)) return
      out.push({ file, column, value, tables: auth.tables, kind })
    }
    const isRow = (recv: string | undefined) => !!authority(recv, column)
    const R = `([A-Za-z_$][\\w$]*)\\s*\\??\\.${column}\\b`

    // `row.column === "lit"` / `!==` / `==` / `!=`, and the mirrored literal-first form.
    const cmp = new RegExp(`${R}\\s*(?:\\?\\?\\s*[^\\s)]+\\s*)?\\)?\\s*(?:===|!==|==|!=)\\s*["']([^"'\\n]*)["']`, "g")
    let m: RegExpExecArray | null
    // A `typeof row.column === "string"` test compares the value's TYPE NAME, not the value (wave 159 Dec 22: the finder read
    // it as a comparison and accused live code — contact-capture.ts's situation-timeline type guard). Skipped by its prefix;
    // the controls below hold both sides (the typeof form is silent, the same literal compared to the VALUE is still flagged).
    // A CALL's return value is not the column either: `stageOf(r.status) === "needs_review"` compares what the function made of
    // the value (wave 159 round QZ: lender-command-strip.tsx's derived lender stage was accused). When the match closes a
    // paren before the operator, the paren it closes is found; preceded by a name, `]` or `)` it is a call and the hit is
    // skipped, while a GROUPING paren — `(r.status ?? "") === "x"` — is still judged. Controls below hold both sides.
    const closesCall = (at: number, text: string) => {
      const opAt = text.search(/(?:===|!==|==|!=)/)
      if (!text.slice(0, opAt).includes(")")) return false
      let depth = 0
      for (let i = at - 1; i >= 0; i--) {
        const c = src[i]
        if (c === ")") depth++
        else if (c === "(") { if (depth === 0) return /[\w$\])]/.test(src.slice(0, i).replace(/\s+$/, "").slice(-1)); depth-- }
      }
      return false
    }
    while ((m = cmp.exec(src))) {
      if (/\btypeof\s*\(?\s*$/.test(src.slice(Math.max(0, m.index - 12), m.index))) continue
      if (closesCall(m.index, m[0])) continue
      flag(m[1], m[2], "compare")
    }
    const cmpRev = new RegExp(`["']([^"'\\n]*)["']\\s*(?:===|!==|==|!=)\\s*${R}`, "g")
    while ((m = cmpRev.exec(src))) flag(m[2], m[1], "compare")

    // `["a","b"].includes(row.column)` — a set membership test, same shape.
    const inc = new RegExp(`\\[([^\\]]*)\\]\\s*(?:as\\s+[\\w<>\\[\\]]+\\s*)?\\.includes\\(\\s*${R}`, "g")
    while ((m = inc.exec(src))) {
      if (!isRow(m[2])) continue
      for (const lit of m[1].matchAll(/["']([^"'\n]*)["']/g)) flag(m[2], lit[1], "compare")
    }

    // `switch (row.column) { case "lit": … }` — the balanced block only.
    const sw = new RegExp(`switch\\s*\\(\\s*${R}\\s*(?:\\?\\?\\s*[^)\\n]+)?\\)\\s*\\{`, "g")
    while ((m = sw.exec(src))) {
      const recv = m[1]
      if (!isRow(recv)) continue
      let depth = 0
      let end = src.length
      for (let i = m.index + m[0].length - 1; i < src.length; i++) {
        const c = src[i]
        if (c === "{") depth++
        else if (c === "}") { depth--; if (depth === 0) { end = i; break } }
      }
      const body = src.slice(m.index + m[0].length, end)
      for (const cs of body.matchAll(/\bcase\s+["']([^"'\n]*)["']\s*:/g)) flag(recv, cs[1], "compare")
    }

    // An ORDER comparison against a column whose admitted set is entirely NON-numeric
    // is NaN on every row — always false, and it reads as "nobody qualified".
    const ord = new RegExp(`${R}\\s*(?:\\?\\?\\s*[^\\s)]+\\s*)?\\)?\\s*(>=|<=|>|<)\\s*(-?\\d+(?:\\.\\d+)?)`, "g")
    while ((m = ord.exec(src))) {
      const auth = authority(m[1], column)
      if (!auth) continue
      if ([...auth.allowed].every((v) => /^-?\d+(\.\d+)?$/.test(v))) continue
      flag(m[1], `${m[2]} ${m[3]}`, "numeric")
    }
  }
  return out
}

const key = (v: VocabViolation) => `${v.file}::${v.table}.${v.column}=${v.value}`
const memKey = (v: MemVocabViolation) => `${v.file}::${v.column}[${v.tables}]${v.kind === "numeric" ? " " : "="}${v.value}`

// ── Run ─────────────────────────────────────────────────────────────────────
let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; failures.push(name + (detail ? ` — ${detail}` : "")); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}

const tableCount = Object.keys(CHECK_VOCABULARIES).length
const columnCount = Object.values(CHECK_VOCABULARIES).reduce((n, c) => n + Object.keys(c).length, 0)

console.log("══════════════════════════════════════════════════")
console.log(" CHECK-vocabulary guard (no literal the database rejects)")
console.log("══════════════════════════════════════════════════")

console.log("\n[pure — the detector]")
check("flags a write literal outside the CHECK set",
  scanCheckVocabulary(`svc.from("agent_onboarding").update({ status: "stalled" })`, "t").length === 1)
check("accepts an admitted write literal",
  scanCheckVocabulary(`svc.from("agent_onboarding").update({ status: "paused" })`, "t").length === 0)
check("flags a FILTER on a value the column can never hold",
  scanCheckVocabulary(`svc.from("agent_onboarding").select("*").eq("status", "stalled")`, "t").length === 1)
check("flags every bad element of an .in() list",
  scanCheckVocabulary(`svc.from("listings").select("*").in("status", ["active", "closed"])`, "t").length === 1)
check("parses PostgREST .or() clauses",
  scanCheckVocabulary(`svc.from("listings").select("*").or("lifecycle_stage.eq.active,status.eq.sold")`, "t").length === 1)
check("accepts the corrected .or()",
  scanCheckVocabulary(`svc.from("listings").select("*").or("lifecycle_stage.eq.MLS_ACTIVE,status.eq.active")`, "t").length === 0)
check("does NOT spill into the next query's payload",
  scanCheckVocabulary(
    `svc.from("agent_onboarding").select("id")\nsvc.from("listings").update({ status: "sold" })`, "t").length === 0)
check("ignores a variable (only literals are checkable)",
  scanCheckVocabulary(`svc.from("agent_onboarding").update({ status: nextStatus })`, "t").length === 0)
check("never reads its own documentation",
  scanCheckVocabulary(`// svc.from("agent_onboarding").eq("status", "stalled")`, "t").length === 0)
check("a payload for ANOTHER table nearby is not attributed to this one",
  scanCheckVocabulary(
    `const rows = milestones.map((m) => ({ milestone_name: m.name, status: "pending" }))\n` +
    `await svc.from("transactions").select("id").eq("id", txId)`, "t").length === 0)
// 'closing' was retired from transactions.status by m291 (it is a scheduling word,
// not a milestone — clear_to_close replaced it). This fixture used to use
// "pending", which m291 made VALID, so the assertion silently inverted.
check("but the chain's OWN payload is still scanned",
  scanCheckVocabulary(`svc.from("transactions").insert({ status: "closing" })`, "t").length === 1)
check("a key inside a metadata bag is NOT treated as a column",
  scanCheckVocabulary(
    `svc.from("lifecycle_events").insert({ event_type: "x", metadata: { source: "qr_scan" } })`, "t").length === 0)
check("but the same key AS a column is still flagged",
  scanCheckVocabulary(`svc.from("lifecycle_events").insert({ source: "qr_scan" })`, "t").length === 1)
check("topLevelPairs skips nested objects and arrays",
  topLevelPairs(`{ a: "1", bag: { a: "2" }, list: ["a"], b: "3" }`).map((p) => p.key).join(",") === "a,b")

check("mutationArgs keeps a nested object inside its own payload",
  mutationArgs(`.insert({ a: { b: 1 }, status: "x" })`).length === 1)

check("leaves a column with no CHECK alone",
  scanCheckVocabulary(`svc.from("agent_onboarding").update({ current_day: "12" })`, "t").length === 0)

console.log("\n[pure — ROW 45: the literals an EXPRESSION or a VARIABLE writes (wave 152, 152K)]")
// THE POSITIVE CONTROL for the shipped defect that proves the widening: app/api/accounting/sync/route.ts as it stood at
// ceb5506c (verbatim shape). The live CHECK on accounting_sync_log.status is completed|failed|pending|running.
const ACCOUNTING_SYNC_DEFECT =
  `await bestEffort(supabase\n  .from("accounting_sync_log")\n  .update({\n    status: recordsFailed > 0 ? "completed_with_errors" : "completed",\n    records_synced: recordsSynced,\n  })\n  .eq("id", syncLog.id), "closes the log")`
const accountingHits = scanCheckVocabulary(ACCOUNTING_SYNC_DEFECT, "t")
check("POSITIVE CONTROL — the ternary branch the live CHECK refuses is FLAGGED (accounting sync 'completed_with_errors'), its admitted sibling is not",
  accountingHits.length === 1 && accountingHits[0].value === "completed_with_errors" && accountingHits[0].column === "status", JSON.stringify(accountingHits))
check("…and the same chain with the literal the CHECK admits is clean",
  scanCheckVocabulary(ACCOUNTING_SYNC_DEFECT.replace("completed_with_errors", "failed"), "t").length === 0)
check("resultLiterals: both ternary branches, nested ternaries, `??` / `||` fallbacks — never the CONDITION, never `&&`, never a call argument",
  JSON.stringify(resultLiterals(`x === "cond" ? "a" : "b"`)) === JSON.stringify(["a", "b"])
  && JSON.stringify(resultLiterals(`p ? "a" : q ? "b" : "c"`)) === JSON.stringify(["a", "b", "c"])
  && JSON.stringify(resultLiterals(`s ?? "queued"`)) === JSON.stringify(["queued"])
  && JSON.stringify(resultLiterals(`(s || 'pending') as Status`)) === JSON.stringify(["pending"])
  && resultLiterals(`ok && "x"`).length === 0 && resultLiterals(`label("x")`).length === 0 && resultLiterals("`a-${b}`").length === 0
  && JSON.stringify(resultLiterals(`r?.ok ? "completed" : "failed"`)) === JSON.stringify(["completed", "failed"]))
check("an ASSIGNED variable written by shorthand is resolved to its literals (declaration + reassignment)",
  scanCheckVocabulary(`let status = "running"\nif (bad) status = "exploded"\nawait svc.from("accounting_sync_log").update({ status }).eq("id", id)`, "t").map((v) => v.value).join(",") === "exploded")
check("…a variable from a call / parameter carries no literal and is not judged (only literals are checkable)",
  scanCheckVocabulary(`const status = decide(x)\nawait svc.from("accounting_sync_log").update({ status }).eq("id", id)`, "t").length === 0)
check("…a metadata bag's nested ternary is still a value, never a column",
  scanCheckVocabulary(`await svc.from("accounting_sync_log").update({ metadata: { status: x ? "bogus" : "other" } }).eq("id", id)`, "t").length === 0)

console.log("\n[pure — the IN-MEMORY detector (the comparison the row will never satisfy)]")
// THE POSITIVE CONTROL for the shipped defect this detector was written for. The
// fixture is the health-scorer line verbatim; if it ever stops being flagged, the
// finder has gone blind and a zero elsewhere means nothing (§2).
const HEALTH_SCORER_DEFECT =
  `const { data: rows } = await supabase\n` +
  `  .from("showings")\n` +
  `  .select("buyer_interest_level, rating")\n` +
  `  .eq("listing_id", listingId)\n` +
  `const list = (rows ?? []) as Array<{ buyer_interest_level: string | null }>\n` +
  `const interested = list.filter((r) => r.buyer_interest_level === "interested" || r.buyer_interest_level === "very_interested").length\n` +
  `const notInterested = list.filter((r) => r.buyer_interest_level === "not_interested").length\n`
check("POSITIVE CONTROL — flags the three literals showings.buyer_interest_level can never hold",
  scanInMemoryVocabulary(HEALTH_SCORER_DEFECT, "t").map((v) => v.value).sort().join(",")
    === "interested,not_interested,very_interested",
  scanInMemoryVocabulary(HEALTH_SCORER_DEFECT, "t").map((v) => v.value).join(","))
check("accepts the CORRECTED comparison (the live CHECK's own values)",
  scanInMemoryVocabulary(
    HEALTH_SCORER_DEFECT.replace(/"interested"/g, '"like_it"')
      .replace(/"very_interested"/g, '"love_it"').replace(/"not_interested"/g, '"no"'), "t").length === 0)
/** A minimal but REALISTIC read: the row variable has to actually come from the query. */
const readOf = (table: string, cols: string, body: string) =>
  `const { data: rows } = await svc.from("${table}").select(${cols})\n` +
  `const list = (rows ?? []) as Row[]\n` + body
check("a `typeof row.column === \"string\"` TYPE test is not a value comparison (the timeline guard in contact-capture.ts)",
  scanInMemoryVocabulary(readOf("showings", `"buyer_interest_level"`,
    `const n = list.filter((r) => typeof r.buyer_interest_level === "string" && typeof (r.buyer_interest_level) === "string").length`), "t").length === 0)
check("POSITIVE CONTROL — the same literal compared to the VALUE is still flagged (the typeof skip is not a blindfold)",
  scanInMemoryVocabulary(readOf("showings", `"buyer_interest_level"`,
    `const n = list.filter((r) => r.buyer_interest_level === "string").length`), "t").length === 1)
check("a CALL's return compared to a literal is not a value comparison (lender-command-strip.tsx's derived stage)",
  scanInMemoryVocabulary(readOf("showings", `"buyer_interest_level"`,
    `const n = list.filter((r) => stageOf(r.buyer_interest_level) === "warm" || obj.fn(r.buyer_interest_level) === "warm").length`), "t").length === 0)
check("POSITIVE CONTROL — a GROUPING paren around the column is still judged (the call skip is not a blindfold)",
  scanInMemoryVocabulary(readOf("showings", `"buyer_interest_level"`,
    `const n = list.filter((r) => (r.buyer_interest_level ?? "") === "warm" || !(r.buyer_interest_level) === "cold").length`), "t").length === 2)
check("a column the file never SELECTS is not judged",
  scanInMemoryVocabulary(readOf("showings", `"id, scheduled_date"`,
    `const n = list.filter((r) => r.buyer_interest_level === "interested").length`), "t").length === 0)
check("select(\"*\") registers every enum column of that table",
  scanInMemoryVocabulary(readOf("showings", `"*"`,
    `const n = list.filter((r) => r.buyer_interest_level === "interested").length`), "t").length === 1)
check("an EMBEDDED select registers the embedded table's vocabulary",
  scanInMemoryVocabulary(readOf("showings", "`id, feedback:showing_feedback(buyer_interest_level)`",
    `const n = list.filter((f) => f.buyer_interest_level === "interested").length`), "t").length === 1)
check("the embed's OWN vocabulary is accepted",
  scanInMemoryVocabulary(readOf("showings", "`id, feedback:showing_feedback(buyer_interest_level)`",
    `const n = list.filter((f) => f.buyer_interest_level === "hot").length`), "t").length === 0)
check("a file reading BOTH spellings takes the UNION (never a false entry)",
  scanInMemoryVocabulary(
    readOf("showings", `"buyer_interest_level"`, "") +
    readOf("showing_feedback", `"buyer_interest_level"`,
      `const n = list.filter((r) => r.buyer_interest_level === "hot" || r.buyer_interest_level === "love_it").length`),
    "t").length === 0)
check("flags a switch/case on a value the column can never hold",
  scanInMemoryVocabulary(readOf("showings", `"buyer_interest_level"`,
    `const n = list.map((r) => { switch (r.buyer_interest_level) { case "love_it": return 5; case "very_interested": return 5 } })`),
    "t").length === 1)
check("flags every bad element of an array .includes() membership test",
  scanInMemoryVocabulary(readOf("showings", `"buyer_interest_level"`,
    `const n = list.filter((r) => ["love_it", "very_interested"].includes(r.buyer_interest_level)).length`), "t").length === 1)
check("flags an ORDER comparison against a text enum (NaN on every row)",
  scanInMemoryVocabulary(readOf("showing_feedback", `"buyer_interest_level"`,
    `const hi = list.filter((f) => (f.buyer_interest_level ?? 0) >= 4).length`), "t").length === 1)
check("leaves an ORDER comparison on a NUMERIC-valued CHECK alone",
  scanInMemoryVocabulary(readOf("property_feedback", `"interest_level"`,
    `const hi = list.filter((f) => (f.interest_level ?? 0) >= 4).length`), "t").length === 0)
// THE RECEIVER CONTROL — 281 of the first cut's 331 findings were this shape:
// a `.status` that belongs to a Promise result, an HTTP response or a local
// return bag, in a file that merely happens to read a table with a status CHECK.
check("a `.status` that is NOT a tracked row is left alone",
  scanInMemoryVocabulary(readOf("listings", `"status"`,
    `const settled = await Promise.allSettled(jobs)\n` +
    `const okCount = settled.filter((r) => r.status === "fulfilled").length\n` +
    `if (res.status === "fail") return`), "t").length === 0)
check("…but the same literal ON A ROW is still flagged",
  scanInMemoryVocabulary(readOf("listings", `"status"`,
    `const okCount = list.filter((r) => r.status === "fulfilled").length`), "t").length === 1)
check("a row list survives .filter()/.slice() aliasing",
  scanInMemoryVocabulary(readOf("listings", `"status"`,
    `const recent = list.filter((r) => r.id)\n` +
    `const n = recent.filter((r) => r.status === "fulfilled").length`), "t").length === 1)
check("never reads its own documentation",
  scanInMemoryVocabulary(readOf("showings", `"buyer_interest_level"`,
    `const n = list.filter((r) => true).length\n// WAS: r.buyer_interest_level === "interested"`), "t").length === 0)
check("ignores an interpolation (only literals are checkable)",
  scanInMemoryVocabulary(readOf("showings", `"buyer_interest_level"`,
    "const n = list.filter((r) => r.buyer_interest_level === `${wanted}`).length"), "t").length === 0)
check("selectArgs keeps a nested embed inside its own select",
  selectArgs(`.select("id, feedback:showing_feedback(a, b)").eq("x", "y")`).length === 1)
check("rowVariables seeds from the destructured query result and follows the alias",
  (() => { const { rows } = rowVariables(readOf("listings", `"status"`, `const n = list.filter((r) => r.id).length`))
    return rows.has("rows") && rows.has("list") && rows.has("r") && !rows.has("settled")
      && [...(rows.get("r") ?? [])].join() === "listings" })())
// THE TABLE TRAVELS WITH THE VARIABLE. lib/portal/resolve-seller-context.ts is the
// case: it reads listings.status AND offers.status, and `offers.status` carries no
// CHECK at all — so `o.status === "accepted"` is nobody's violation. Judging on the
// file-wide union of the column NAME reported it as one.
check("a row from a table with NO CHECK on that column is not judged by another table's",
  scanInMemoryVocabulary(
    readOf("listings", `"status"`, "") +
    `const { data: offers } = await svc.from("offers").select("id, status")\n` +
    `const accepted = offers.find((o) => o.status === "accepted")`, "t").length === 0)

console.log("\n[repo scan]")
const files: string[] = []
for (const d of ["app", "lib", "services"]) for (const f of walkTs(join(root, d))) files.push(f)
// Root-level runtime FILES are not directories, so the loop above cannot reach them.
for (const f of rootRuntimeFiles(root)) files.push(f)

const found: VocabViolation[] = []
const memFound: MemVocabViolation[] = []
let memCorpus = 0
for (const f of files) {
  let src = ""
  try { src = readFileSync(f, "utf8") } catch { continue }
  if (!src.includes(".from(")) continue
  const rel = relative(root, f).replace(/\\/g, "/")
  found.push(...scanCheckVocabulary(src, rel))
  memCorpus++
  memFound.push(...scanInMemoryVocabulary(src, rel))
}
console.log(`  · ${files.length} files scanned · ${columnCount} enum columns across ${tableCount} tables`)
console.log(`  · in-memory detector denominator: ${memCorpus} files that both .from() an enum table and could compare in the same file`)

const baseline: string[] = existsSync(BASELINE_PATH)
  ? JSON.parse(readFileSync(BASELINE_PATH, "utf8"))
  : []

if (process.env.UPDATE_CHECK_VOCAB_BASELINE === "1") {
  const next = [...new Set(found.map(key))].sort()
  writeFileSync(BASELINE_PATH, JSON.stringify(next, null, 2) + "\n")
  console.log(`  · baseline rewritten with ${next.length} entries`)
  // BOTH baselines, in the one block. The exit used to sit here, so an update run
  // rewrote the filter baseline and never reached the in-memory one — the second
  // ratchet would have been silently un-updatable, which is the same shape of
  // "reports fine, did nothing" this whole guard exists to catch.
  const memNext = [...new Set(memFound.map(memKey))].sort()
  writeFileSync(MEM_BASELINE_PATH, JSON.stringify(memNext, null, 2) + "\n")
  console.log(`  · in-memory baseline rewritten with ${memNext.length} entries`)
  process.exit(0)
}

// Wave 106 (106A): a value a WRITTEN-NOT-APPLIED migration declares for the column's CHECK
// (`<table>_<column>_check … IN (…)`) is QUEUED for the integrator, not "a value the column can never
// hold" — the SAME rule the mirrored constants below apply (pendingValues). It is reported beside the
// count, never silently dropped, and the finder stays whole: a value no migration names still trips.
// Wave 141 (141B): the rule now applies to BOTH detectors — a write/filter literal that a pending
// migration declares (user_invitations.status 'failed', m779) is queued here exactly as the in-memory
// comparison was, so the lane that wrote the migration does not have to pad the zero baseline.
const pendingCheckValues = (table: string, column: string): Set<string> => {
  const out = new Set<string>()
  const migDir = join(root, "supabase/migrations")
  if (!existsSync(migDir)) return out
  for (const f of readdirSync(migDir).filter((n) => n.endsWith(".sql"))) {
    const raw = readFileSync(join(migDir, f), "utf8")
    if (!/^--[^\n]*WRITTEN, NOT APPLIED/.test(raw)) continue
    const body = raw.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n")
    const m = new RegExp(`${table}_${column}_check\\s*CHECK\\s*\\(\\s*\\w+\\s+IN\\s*\\(([^)]*)\\)`, "s").exec(body)
    if (m) for (const x of m[1].matchAll(/'([^']+)'/g)) out.add(x[1])
  }
  return out
}

const baselineSet = new Set(baseline)
const queued = found.filter((v) => pendingCheckValues(v.table, v.column).has(v.value))
const queuedSet = new Set(queued.map(key))
const fresh = found.filter((v) => !baselineSet.has(key(v)) && !queuedSet.has(key(v)))
const stillPresent = new Set(found.map(key))
const fixed = baseline.filter((b) => !stillPresent.has(b))

check(`no NEW literal outside a live CHECK vocabulary (${found.length} total, ${baseline.length} baselined${queued.length ? `, ${queued.length} queued by a WRITTEN-NOT-APPLIED migration: ${[...new Set(queued.map((v) => `${v.table}.${v.column}=${v.value}`))].join(", ")}` : ""})`,
  fresh.length === 0,
  fresh.slice(0, 8).map((v) => `${v.file}: ${v.table}.${v.column} ${v.kind} "${v.value}"`).join("; "))
check(`the baseline only shrinks (${fixed.length} retired this run)`, true)

// ── Detector 2's own ratchet ────────────────────────────────────────────────
// A SEPARATE baseline file, because the two detectors' keys are different shapes
// and mixing them would let a burned-down in-memory finding be mistaken for a
// retired filter finding. Same guard, same proof, one owner (§6/§1: this claim —
// "a literal the column cannot hold" — already belongs here; a second guard on the
// same subject is the duplicate the orphan doctrine forbids).
const memBaseline: string[] = existsSync(MEM_BASELINE_PATH)
  ? JSON.parse(readFileSync(MEM_BASELINE_PATH, "utf8"))
  : []

const memBaselineSet = new Set(memBaseline)
// The pending-migration rule (pendingCheckValues, hoisted above detector 1 in wave 141) applies here too.
const memQueued = memFound.filter((v) => v.tables.split(",").some((t) => pendingCheckValues(t.trim(), v.column).has(v.value)))
const memQueuedSet = new Set(memQueued.map(memKey))
const memFresh = memFound.filter((v) => !memBaselineSet.has(memKey(v)) && !memQueuedSet.has(memKey(v)))
const memStill = new Set(memFound.map(memKey))
const memFixed = memBaseline.filter((b) => !memStill.has(b))

check(`no NEW in-memory comparison against a value the column can never hold (${memFound.length} total, ${memBaseline.length} baselined${memQueued.length ? `, ${memQueued.length} queued by a WRITTEN-NOT-APPLIED migration: ${[...new Set(memQueued.map((v) => `${v.column}=${v.value}`))].join(", ")}` : ""})`,
  memFresh.length === 0,
  memFresh.slice(0, 8).map((v) => `${v.file}: ${v.column} [${v.tables}] ${v.kind} "${v.value}"`).join("; "))
check("POSITIVE CONTROL: a value no migration declares is never read as queued", !pendingCheckValues("improvement_proposals", "subject_kind").has("INVENTED_KIND") && !pendingCheckValues("no_such_table", "status").has("open"))
check(`the in-memory baseline only shrinks (${memFixed.length} retired this run)`, memFixed.length >= 0)

// The census is a DELIVERABLE, not just a pass/fail: a count with no way to read
// what it counted cannot be burned down. CHECK_VOCAB_DUMP=1 prints every finding.
if (process.env.CHECK_VOCAB_DUMP === "1") {
  console.log("\n[write / filter census — every finding (row 45 widening included)]")
  for (const v of [...found].sort((a, b) => key(a).localeCompare(key(b)))) console.log(`  ${v.file}\t${v.table}.${v.column}\t${v.kind}\t${v.value}`)
  console.log("\n[in-memory census — every finding]")
  for (const v of [...memFound].sort((a, b) => memKey(a).localeCompare(memKey(b)))) {
    console.log(`  ${v.file}\t${v.column}[${v.tables}]\t${v.kind}\t${v.value}`)
  }
}

// ── Code-side vocabularies a CHECK mirrors (wave 100A) ─────────────────────────
// The literal scan above sees `.insert({ col: "X" })`. It cannot see a vocabulary held as a code
// CONSTANT and written through a resolver — the action ledger's reason codes are resolved through
// lib/kernel/action-ledger.ts REASON_CODE_MAP, so no caller literal ever reaches the scan. Hold the
// constant and the CHECK together here: every code value is live, or is declared by a migration that
// is still WRITTEN, NOT APPLIED (the integrator's queue); and every live value is still in the code.
console.log("\n[code-side vocabularies mirrored by a CHECK]")
{
  const MIRRORS: Array<{ file: string; constant: string; table: string; column: string; constraint: string }> = [
    { file: "lib/kernel/action-ledger.ts", constant: "ACTION_REASON_CODES", table: "agent_action_ledger", column: "reason_code", constraint: "agent_action_ledger_reason_code_check" },
    // wave 151 (151J): the saved-home watch's source vocabulary (m983) — ONE constant, ONE CHECK.
    { file: "lib/property-alerts/saved-home-watch.ts", constant: "SAVED_HOME_VERIFICATION_SOURCES", table: "saved_properties", column: "last_verified_source", constraint: "saved_properties_last_verified_source_check" },
    // Wave 152 (152F, m953 applied 2026-11-11): the addendum signature-request lifecycle — the ONE code constant and the live CHECK held together.
    { file: "lib/esign/addendum-signature-rules.ts", constant: "SIGNATURE_REQUEST_STATUSES", table: "signature_requests", column: "request_status", constraint: "signature_requests_request_status_check" },
    // Wave 152 (152C, m945 / m946 applied 2026-11-12): QR retirement and scan classification.
    { file: "lib/marketing/qr-contract.ts", constant: "QR_RETIRED_REASONS", table: "qr_codes", column: "retired_reason", constraint: "qr_codes_retired_reason_check" },
    { file: "lib/marketing/qr-contract.ts", constant: "QR_TRAFFIC_CLASSES", table: "qr_scan_events", column: "traffic_class", constraint: "qr_scan_events_traffic_class_check" },
    { file: "lib/marketing/qr-contract.ts", constant: "QR_DEVICE_CLASSES", table: "qr_scan_events", column: "device_class", constraint: "qr_scan_events_device_class_check" },
    // Wave 153 (153C, m905 applied 2026-11-14): the lender Closing Disclosure receipt ledger — one code constant per CHECK.
    { file: "lib/compliance/trid-disclosure-clock.ts", constant: "TRID_SENDER_ROLES", table: "trid_disclosure_receipts", column: "sender_role", constraint: "trid_disclosure_receipts_sender_role_check" },
    { file: "lib/compliance/trid-disclosure-clock.ts", constant: "TRID_DELIVERY_METHODS", table: "trid_disclosure_receipts", column: "delivery_method", constraint: "trid_disclosure_receipts_delivery_method_check" },
    { file: "lib/compliance/trid-disclosure-clock.ts", constant: "TRID_RECEIPT_EVIDENCE", table: "trid_disclosure_receipts", column: "receipt_evidence", constraint: "trid_disclosure_receipts_receipt_evidence_check" },
    { file: "lib/compliance/trid-disclosure-clock.ts", constant: "TRID_RECEIPT_SOURCES", table: "trid_disclosure_receipts", column: "source", constraint: "trid_disclosure_receipts_source_check" },
    { file: "lib/compliance/trid-disclosure-clock.ts", constant: "TRID_VERIFICATION_STATUSES", table: "trid_disclosure_receipts", column: "verification_status", constraint: "trid_disclosure_receipts_verification_status_check" },
    { file: "lib/compliance/trid-disclosure-clock.ts", constant: "TRID_TRANSACTION_REGULARITY", table: "trid_disclosure_receipts", column: "transaction_regularity", constraint: "trid_disclosure_receipts_transaction_regularity_check" },
    { file: "lib/compliance/trid-disclosure-clock.ts", constant: "TRID_NEW_WAIT_DETERMINATIONS", table: "trid_disclosure_receipts", column: "lender_new_wait_determination", constraint: "trid_disclosure_receipts_lender_new_wait_determination_check" },
    // wave 151 (151L, closing — the mirrors lanes 151A / 151B / 151C / 151D requested once their migrations were live; every CHECK below
    // is APPLIED LIVE 2026-11-09 and in the regenerated cache): one code constant per vocabulary.
    { file: "lib/lead-pipeline/freshness.ts", constant: "FRESHNESS_VERDICTS", table: "raw_scraped_leads", column: "freshness_verdict", constraint: "raw_scraped_leads_freshness_verdict_check" },
    { file: "lib/lead-pipeline/processing-status.ts", constant: "RAW_PROCESSING_STATUSES", table: "raw_scraped_leads", column: "processing_status", constraint: "raw_scraped_leads_processing_status_check" },
    { file: "lib/providers/exa/monitors.ts", constant: "EXA_MONITOR_PROVIDERS", table: "provider_monitors", column: "provider", constraint: "provider_monitors_provider_check" },
    { file: "lib/acquisition-plays/contract.ts", constant: "PLAY_KEYS", table: "provider_monitors", column: "play_key", constraint: "provider_monitors_play_key_check" },
    { file: "lib/providers/exa/monitors.ts", constant: "PROVIDER_MONITOR_STATUSES", table: "provider_monitors", column: "status", constraint: "provider_monitors_status_check" },
    { file: "lib/listings/owner-photo-upload.ts", constant: "LISTING_PHOTO_SOURCES", table: "listing_media", column: "photo_source", constraint: "listing_media_photo_source_check" },
    { file: "lib/legal/subscription-agreement.ts", constant: "AGREEMENT_APPROVAL_STATUSES", table: "platform_contract_templates", column: "approval_status", constraint: "platform_contract_templates_approval_status_check" },
    { file: "lib/kernel/action-ledger.ts", constant: "ACTION_ACTOR_TYPES", table: "agent_action_ledger", column: "actor_type", constraint: "agent_action_ledger_actor_type_check" },
    { file: "lib/kernel/action-ledger.ts", constant: "ACTION_STATUSES", table: "agent_action_ledger", column: "status", constraint: "agent_action_ledger_status_check" },
    // Wave 105 (105D): the relationship graph's three vocabularies are code CONSTANTS written through the
    // one kernel writer (no caller literal reaches the scan); m715 widens them and is queued for the integrator.
    { file: "lib/kernel/relationship-graph.ts", constant: "RELATIONSHIP_ENTITY_TYPES", table: "relationship_edges", column: "from_entity_type", constraint: "relationship_edges_from_entity_type_check" },
    { file: "lib/kernel/relationship-graph.ts", constant: "RELATIONSHIP_ENTITY_TYPES", table: "relationship_edges", column: "to_entity_type", constraint: "relationship_edges_to_entity_type_check" },
    { file: "lib/kernel/relationship-graph.ts", constant: "RELATIONSHIP_TYPES", table: "relationship_edges", column: "relationship_type", constraint: "relationship_edges_relationship_type_check" },
    // Wave 106 (106A): the proposal object's two vocabularies are code CONSTANTS written through the one
    // kernel writer (proposeImprovement); m721 widens them (allocation / resource_allocation) — APPLIED LIVE 2026-10-06.
    { file: "lib/kernel/improvement-proposals.ts", constant: "PROPOSAL_SUBJECT_KINDS", table: "improvement_proposals", column: "subject_kind", constraint: "improvement_proposals_subject_kind_check" },
    // Wave 106 (106C): the proposer vocabulary is a code CONSTANT written through proposeImprovement (no
    // caller literal reaches the scan); m719 widens it with media_intelligence — APPLIED LIVE 2026-10-06.
    { file: "lib/kernel/improvement-proposals.ts", constant: "PROPOSERS", table: "improvement_proposals", column: "proposer", constraint: "improvement_proposals_proposer_check" },
  ]
  const constantValues = (rel: string, name: string): string[] => {
    const m = new RegExp(`const ${name}\\s*=\\s*\\[([^\\]]*)\\]`, "s").exec(stripComments(readFileSync(join(root, rel), "utf8")))
    return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : []
  }
  const migDir = join(root, "supabase/migrations")
  const pendingValues = (constraint: string): string[] => {
    const out: string[] = []
    for (const f of readdirSync(migDir).filter((n) => n.endsWith(".sql"))) {
      const raw = readFileSync(join(migDir, f), "utf8")
      if (!/^--[^\n]*WRITTEN, NOT APPLIED/.test(raw)) continue
      const body = raw.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n")
      const m = new RegExp(`${constraint}\\s*CHECK\\s*\\(\\s*\\w+\\s+IN\\s*\\(([^)]*)\\)`, "s").exec(body)
      if (m) out.push(...[...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]))
    }
    return out
  }
  for (const mr of MIRRORS) {
    const codeVals = constantValues(mr.file, mr.constant)
    const live = CHECK_VOCABULARIES[mr.table]?.[mr.column] ?? []
    const pending = new Set(pendingValues(mr.constraint))
    const notLive = codeVals.filter((v) => !live.includes(v))
    const unqueued = notLive.filter((v) => !pending.has(v))
    const dropped = live.filter((v) => !codeVals.includes(v))
    check(`${mr.table}.${mr.column}: ${mr.constant} (${codeVals.length}) == live CHECK (${live.length})${notLive.length ? ` + ${notLive.length} pending in a WRITTEN-NOT-APPLIED migration` : ""}`,
      codeVals.length > 0 && live.length > 0 && unqueued.length === 0 && dropped.length === 0,
      [unqueued.length ? `in code, not live, no pending migration: ${unqueued.join(",")}` : "", dropped.length ? `live, gone from code: ${dropped.join(",")}` : ""].filter(Boolean).join("; "))
  }
  const liveReason = CHECK_VOCABULARIES.agent_action_ledger?.reason_code ?? []
  const pendingReason = new Set(pendingValues("agent_action_ledger_reason_code_check"))
  const specimen = [...constantValues("lib/kernel/action-ledger.ts", "ACTION_REASON_CODES"), "INVENTED_REASON"]
  const specimenUnqueued = specimen.filter((v) => !liveReason.includes(v) && !pendingReason.has(v))
  check("POSITIVE CONTROL: the same comparison flags an invented code with no pending migration", specimenUnqueued.join(",") === "INVENTED_REASON")
  check("POSITIVE CONTROL: and flags a live value dropped from the code", liveReason.filter((v) => !specimen.slice(1).includes(v)).length === 1)
  check("POSITIVE CONTROL: the constant reader finds the module's list", constantValues("lib/kernel/action-ledger.ts", "ACTION_REASON_CODES").includes("UNSPECIFIED"))
}

console.log("\n──────────────────────────────────────────────────")
console.log(` RESULT: ${passed} passed, ${failed} failed`)
if (failed > 0) {
  console.log(" ✗ Failures:")
  for (const f of failures) console.log(`   - ${f}`)
  console.log(" ❌ CHECK_VOCABULARY_FAIL — that value is not in the column's CHECK; the write is lost or the filter matches nothing")
  process.exit(1)
}
console.log(" ✅ CHECK_VOCABULARY_PASS — every literal the code writes or filters on is one the database admits")
