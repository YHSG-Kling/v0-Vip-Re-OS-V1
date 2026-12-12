/**
 * scripts/strip-sql-comments.ts — the ONE correct way to remove comments from SQL here.
 * ─────────────────────────────────────────────────────────────────────────────
 * The SQL sibling of scripts/strip-comments.ts, and it exists for the same reason:
 * a comment scanner that loses sync does not go quiet, it goes CONFIDENTLY WRONG.
 *
 * WAS `.replace(/^[ \t]*--.*$/gm, "")` — anchored to the START of a line, so a
 * TRAILING comment survived:
 *
 *     'solo_agent'::text,   -- solo tier: the tenant's one agent
 *
 * The apostrophe in "tenant's" then acted as a string delimiter for the ARRAY
 * parser, which extracted `::text -- team cascade, s one agent` as a VALUE and
 * reported a migration/snapshot disagreement that did not exist. The guard's own
 * self-test used a trailing comment with NO apostrophe, so it passed and gave
 * false confidence.
 *
 * Whether `--` opens a comment depends on whether you are inside a string, and
 * whether a quote opens a string depends on whether you are inside a comment. No
 * pair of regexes can decide that, so this is one left-to-right scan that tracks
 * the state, including the `$$` dollar quoting every `do $$ … $$` migration block
 * in this repo uses.
 *
 * IT LIVES IN ITS OWN FILE so callers can have the scanner WITHOUT the guard.
 * It used to be exported from scripts/vocabulary-snapshot-guard.ts, which is a
 * SCRIPT: importing it ran that guard's whole main() and printed its output into
 * the importer's report. Two RLS guards that wanted the scanner got the other
 * guard's 24 lines of results stapled to the top of their own.
 */

export function stripSqlComments(sql: string): string {
  let out = ""
  let i = 0
  const n = sql.length
  while (i < n) {
    // Dollar-quoted body: $tag$ … $tag$ — copied verbatim, comments inside are data.
    const dollar = /^\$([A-Za-z_]\w*)?\$/.exec(sql.slice(i))
    if (dollar) {
      const tag = dollar[0]
      const end = sql.indexOf(tag, i + tag.length)
      const stop = end === -1 ? n : end + tag.length
      out += sql.slice(i, stop)
      i = stop
      continue
    }
    if (sql[i] === "\'") {
      out += "\'"
      i++
      while (i < n) {
        if (sql[i] === "\'" && sql[i + 1] === "\'") { out += "\'\'"; i += 2; continue } // escaped quote
        if (sql[i] === "\'") { out += "\'"; i++; break }
        out += sql[i]
        i++
      }
      continue
    }
    if (sql[i] === "-" && sql[i + 1] === "-") {
      while (i < n && sql[i] !== "\n") i++          // to end of line, wherever it started
      continue
    }
    if (sql[i] === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2)
      const stop = end === -1 ? n : end + 2
      for (let k = i; k < stop; k++) if (sql[k] === "\n") out += "\n"  // keep line numbers
      i = stop
      continue
    }
    out += sql[i]
    i++
  }
  return out
}

/* ══ THE SAME SCAN, KEEPING ITS SEGMENTS (wave 159, round Y, lane Y12 — gate G159-N28) ══════════════════════════════════
 * scripts/wave159-y12-guard.ts judges an EMITTED owner-run SQL file: every statement inside one BEGIN … ROLLBACK, no COMMIT,
 * no literal that could be a secret. Each of those questions needs the same left-to-right state as stripSqlComments (is this
 * `;` / `'` / `--` inside a string, a dollar body or a comment?), so the segments come from this file rather than from a second
 * scanner written beside the guard (CLAUDE.md §2: never hand-roll one). stripSqlComments above is unchanged. */

export type SqlSegment = { kind: "code" | "string" | "dollar" | "comment" | "ident"; text: string; at: number }

/** Split SQL into code, '…' strings, $tag$ … $tag$ bodies, "…" identifiers and comments — the stripSqlComments rules. */
export function sqlSegments(sql: string): SqlSegment[] {
  const out: SqlSegment[] = []
  const n = sql.length
  let i = 0
  let code = ""
  let codeAt = 0
  const flush = () => { if (code) out.push({ kind: "code", text: code, at: codeAt }); code = "" }
  const push = (kind: SqlSegment["kind"], from: number, to: number) => { flush(); out.push({ kind, text: sql.slice(from, to), at: from }); codeAt = to }
  while (i < n) {
    const dollar = sql[i] === "$" ? /^\$([A-Za-z_]\w*)?\$/.exec(sql.slice(i, i + 80)) : null
    if (dollar) {
      const end = sql.indexOf(dollar[0], i + dollar[0].length)
      const stop = end === -1 ? n : end + dollar[0].length
      push("dollar", i, stop); i = stop; continue
    }
    if (sql[i] === "'") {
      let k = i + 1
      while (k < n) { if (sql[k] === "'" && sql[k + 1] === "'") { k += 2; continue } if (sql[k] === "'") { k++; break } k++ }
      push("string", i, k); i = k; continue
    }
    if (sql[i] === '"') {
      let k = i + 1
      while (k < n) { if (sql[k] === '"' && sql[k + 1] === '"') { k += 2; continue } if (sql[k] === '"') { k++; break } k++ }
      push("ident", i, k); i = k; continue
    }
    if (sql[i] === "-" && sql[i + 1] === "-") {
      let k = i; while (k < n && sql[k] !== "\n") k++
      push("comment", i, k); i = k; continue
    }
    if (sql[i] === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2)
      const stop = end === -1 ? n : end + 2
      push("comment", i, stop); i = stop; continue
    }
    if (!code) codeAt = i
    code += sql[i]
    i++
  }
  flush()
  return out
}

/** The inside of a dollar-quoted body (its tags removed), for a caller that must look into a DO block or a function body. */
export const dollarBody = (seg: string) => { const tag = /^\$([A-Za-z_]\w*)?\$/.exec(seg)?.[0] ?? ""; return tag && seg.endsWith(tag) && seg.length >= 2 * tag.length ? seg.slice(tag.length, seg.length - tag.length) : seg }

/** Top-level statements, comments removed, split on a `;` that is CODE (never one inside a string, a body or a comment). */
export function sqlStatements(sql: string): string[] {
  const out: string[] = []
  let buf = ""
  for (const s of sqlSegments(sql)) {
    if (s.kind === "comment") continue
    if (s.kind !== "code") { buf += s.text; continue }
    const parts = s.text.split(";")
    for (let p = 0; p < parts.length; p++) {
      buf += parts[p]
      if (p < parts.length - 1) { if (buf.trim()) out.push(buf.trim()); buf = "" }
    }
  }
  if (buf.trim()) out.push(buf.trim())
  return out
}

/** stripSqlComments, but a dollar body is stripped TOO (recursively — a `$q$` inside a `$fn$` body is a body of its own): a
 *  comment inside a plpgsql function is prose, not code, and an apostrophe or a keyword in it must not reach a code scan.
 *  Tags, strings and identifiers are kept verbatim; a comment keeps its line breaks so line numbers survive. */
export function stripSqlCommentsDeep(sql: string): string {
  let out = ""
  for (const s of sqlSegments(sql)) {
    if (s.kind === "comment") { out += s.text.replace(/[^\n]/g, ""); continue }
    if (s.kind !== "dollar") { out += s.text; continue }
    const tag = /^\$([A-Za-z_]\w*)?\$/.exec(s.text)?.[0] ?? ""
    const closed = tag !== "" && s.text.length >= 2 * tag.length && s.text.endsWith(tag)
    out += closed ? tag + stripSqlCommentsDeep(dollarBody(s.text)) + tag : s.text
  }
  return out
}

/** Every '…' literal's CONTENT, at any depth: a literal inside a DO block or a function body is found too. */
export function sqlStringLiterals(sql: string): string[] {
  const out: string[] = []
  for (const s of sqlSegments(sql)) {
    if (s.kind === "string") out.push(s.text.slice(1, -1).replace(/''/g, "'"))
    else if (s.kind === "dollar") out.push(...sqlStringLiterals(dollarBody(s.text)))
  }
  return out
}
