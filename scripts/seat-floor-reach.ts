/**
 * scripts/seat-floor-reach.ts — pure, no DB, no network, writes nothing (lane 159F6, wave 159).
 *
 * "CAN AN OUTSIDE SEAT LEGITIMATELY REACH THIS EXPORT?" — the proof that has to stand before a door is put behind the
 * staff-seat floor (lib/auth/require-caller.ts requireStaffCaller* / getStaffAgentContext). A contact, vendor (a lender
 * and a title agent are vendors, CLAUDE.md §4) or anonymous person renders only the OUTSIDE SURFACES; an export none of
 * those surfaces can reach, directly or through any chain of imports, has no outside caller the floor could break.
 *
 * OUTSIDE SURFACES (derived, never hand-listed per page):
 *   · every Next route entry file (page / layout / template / loading / error / not-found / default / route) whose
 *     URL is a PERSONA PORTAL — /portal/**, /lender/**, /title/**, /vendor/**, /vendor-invite/**, and every file of the
 *     app/(external-portal) group (lib/kernel/role-routes.ts lands contact on /portal, vendor on /vendor/dashboard,
 *     lender on /lender/dashboard, title on /title/dashboard);
 *   · every route entry file the request boundary does NOT protect — app/constants/auth.ts classifyProxyPath()
 *     answers 'public' or 'open' (the same function proxy.ts runs), with a placeholder uuid for each dynamic segment;
 *   · the root layout and the root error / not-found boundaries (rendered on every outside page);
 *   · every app/api route handler whose URL path appears as a string literal in a reached file (a portal component's
 *     fetch("/api/…")), to a fixpoint.
 *
 * REACH is the forward import closure of those roots over COMMENT-STRIPPED source (scripts/strip-comments.ts — an import
 * inside a comment is not an import): named imports (by imported name), default imports, namespace imports and
 * side-effect imports, `export … from` re-exports, `const { a } = await import("literal")` (by name) and any other
 * `import("literal")` (namespace). A namespace / bare dynamic import counts as reaching EVERY export of the module.
 * EXPORT-LEVEL PRECISION: when a file is reached only by NAMED exports, only the imports that the named exports'
 * own top-level closure uses are followed (the export's statement plus every same-file top-level declaration it names,
 * to a fixpoint, read on blankStrings output). When the export cannot be located, every import of the file is followed
 * — the conservative direction. Over-approximation can only REFUSE a swap, never admit one.
 *
 * BLIND SPOTS: computed import() specifiers and require() are not followed; a fetch to an /api URL built entirely at
 * runtime (no literal "/api/…" prefix) is not seen; middleware rewrites are not modelled; module side effects of a
 * file reached by name are not followed (top-level statements no export names).
 */
import { normalize, join, dirname } from "node:path"
import { stripComments, blankComments, blankStrings } from "./strip-comments"
import { classifyProxyPath } from "../app/constants/auth"

/** The app's root route. A ROUTE compared as a whole string — not a character of a comment scan (this module reads code through
 *  scripts/strip-comments.ts; comment-strip-discipline RULE 4 judges a char compared against "/" and "*" as a scanner). */
const ROOT_ROUTE = "/"

export interface ReachSource { files: string[]; read(f: string): string }

export interface ReachResult {
  roots: string[]
  /** file → the names reached ("*" = every export) */
  reached: Map<string, Set<string>>
  /** file → the first file whose import reached it (for the ledger's "importing file") */
  via: Map<string, string>
}

const ROUTE_ENTRY = /\/(page|layout|template|loading|error|not-found|default|route|global-error)\.tsx?$/
const PERSONA_PREFIXES = ["/portal", "/lender", "/title", "/vendor", "/vendor-invite"]
const UUID = "00000000-0000-4000-8000-000000000000"
const FETCHES = /\b(?:fetch|useSWR|useSWRMutation|axios|sendBeacon)\s*[(.]|\bnew\s+EventSource\s*\(|\baction\s*=\s*\{/

/** app/(group)/a/[id]/page.tsx → /a/<uuid>; null for a file that is not a route entry. */
export function routePathOf(file: string): string | null {
  const f = normalize(file).replace(/\\/g, "/")
  if (!f.startsWith("app/") || !ROUTE_ENTRY.test(f)) return null
  if (f.startsWith("app/components/") || f.startsWith("app/actions/")) return null
  const segs = f.slice(4).split("/").slice(0, -1).filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith("@") && !s.startsWith("_"))
  return "/" + segs.map((s) => (/^\[.*\]$/.test(s) ? UUID : s)).join("/")
}

/** Why this route entry is an outside surface, or null when only a signed-in staff seat renders it. */
export function outsideReason(file: string): string | null {
  const f = normalize(file).replace(/\\/g, "/")
  const path = routePathOf(f)
  if (path === null) return null
  if (f.startsWith("app/(external-portal)/")) return "persona portal (external-portal group)"
  if (PERSONA_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) return `persona portal ${PERSONA_PREFIXES.find((p) => path === p || path.startsWith(`${p}/`))}`
  if (path === ROOT_ROUTE && /\/(layout|error|not-found|global-error)\.tsx?$/.test(f)) return "root boundary (renders on every page)"
  if (path.startsWith("/api/")) return null // an API handler is a root only when a reached file names its URL (below)
  const c = classifyProxyPath(path)
  return c === "protected" ? null : `public route (${c})`
}

interface Edge { to: string; imported: string; local: string | null; at?: number }
interface Stmt { start: number; end: number; names: string[]; text: string }

const DECL_HEAD = /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function\b|const\b|let\b|var\b|class\b|abstract\s+class\b|enum\b|type\b|interface\b|import\b|export\b)/

/** Top-level statements of a module, read on blankStrings output (offsets intact), with the names each declares. */
function topStatements(ids: string): Stmt[] {
  const out: Stmt[] = []
  let depth = 0, start = 0
  const push = (end: number) => {
    const text = ids.slice(start, end)
    if (text.trim()) out.push({ start, end, names: declaredNames(text), text })
    start = end
  }
  for (let i = 0; i < ids.length; i++) {
    const ch = ids[i]
    if (ch === "(" || ch === "[" || ch === "{") depth++
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1)
    else if (ch === "\n" && depth === 0) {
      const rest = ids.slice(i + 1, i + 80)
      if (DECL_HEAD.test(rest)) push(i + 1)
    }
  }
  push(ids.length)
  return out
}

/**
 * The source text of export `name`'s same-file top-level closure (its statement plus every top-level declaration it
 * names, to a fixpoint), on comment- and string-blanked source — or null when the export is not a located statement.
 * The 159F6 guard asks it whether an outside-reached export reaches the staff floor through an in-file helper.
 */
export function exportClosureText(raw: string, name: string): string | null {
  const stmts = topStatements(blankStrings(blankComments(raw)))
  const byName = new Map<string, Stmt[]>()
  for (const st of stmts) for (const n of st.names) { if (!byName.has(n)) byName.set(n, []); byName.get(n)!.push(st) }
  const roots = byName.get(name)
  if (!roots?.length) return null
  const seen = new Set<Stmt>(), stack = [...roots]
  while (stack.length) {
    const st = stack.pop()!
    if (seen.has(st)) continue
    seen.add(st)
    for (const m of st.text.matchAll(/[A-Za-z_$][\w$]*/g)) for (const o of byName.get(m[0]) ?? []) if (!seen.has(o)) stack.push(o)
  }
  return [...seen].map((s) => s.text).join("\n")
}

function declaredNames(text: string): string[] {
  const t = text.trim()
  const names: string[] = []
  if (/^export\s+default\b/.test(t)) names.push("default")
  const m = /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function\s*\*?\s*|class\s+|abstract\s+class\s+|enum\s+|(?:const|let|var)\s+)([A-Za-z_$][\w$]*)/.exec(t)
  if (m) names.push(m[1])
  const d = /^(?:export\s+)?(?:const|let|var)\s+\{([^}]*)\}\s*=/.exec(t)
  if (d) for (const x of d[1].split(",")) { const n = x.trim().split(/\s*:\s*/).pop()!.split(/\s*=/)[0].trim(); if (n) names.push(n) }
  return names
}

export function buildReach(src: ReachSource): ReachResult {
  const files = src.files.map((f) => normalize(f).replace(/\\/g, "/"))
  const fileSet = new Set(files)
  const cache = new Map<string, { stripped: string; code: string; ids: string }>()
  const view = (f: string) => {
    let v = cache.get(f)
    if (!v) { const raw = src.read(f); v = { stripped: stripComments(raw), code: blankComments(raw), ids: blankStrings(raw) }; cache.set(f, v) }
    return v
  }
  const resolve = (from: string, spec: string): string | null => {
    let base: string
    if (spec.startsWith("@/components/")) base = join("app/components", spec.slice("@/components/".length))
    else if (spec.startsWith("@/")) base = spec.slice(2)
    else if (spec.startsWith(".")) base = join(dirname(from), spec)
    else return null
    base = normalize(base).replace(/\\/g, "/")
    for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) if (fileSet.has(c)) return c
    return null
  }
  /** Import edges: imported name ("*" for namespace / bare dynamic, "" for side-effect) and the LOCAL binding (null =
   *  not name-scoped: side-effect, bare dynamic import, re-export). */
  const edgeCache = new Map<string, Edge[]>()
  const reexportCache = new Map<string, Array<{ to: string; exported: string; imported: string }>>()
  const edgesOf = (f: string): Edge[] => {
    const hit = edgeCache.get(f)
    if (hit) return hit
    const s = view(f).stripped
    const out: Edge[] = []
    const rex: Array<{ to: string; exported: string; imported: string }> = []
    const add = (spec: string, imported: string, local: string | null, at?: number) => { const t = resolve(f, spec); if (t) out.push({ to: t, imported, local, at }) }
    for (const m of s.matchAll(/(?:^|[\n;])\s*import\s+(type\s+)?([^;]*?)\s+from\s*["']([^"']+)["']/g)) {
      if (m[1]) continue
      const clause = m[2].trim()
      const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause)
      if (ns) add(m[3], "*", ns[1])
      const def = /^([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause)
      if (def) add(m[3], "default", def[1])
      const brace = /\{([\s\S]*)\}/.exec(clause)
      if (brace) for (const x of brace[1].split(",").map((y) => y.trim()).filter((y) => y && !y.startsWith("type "))) {
        const [a, b] = x.split(/\s+as\s+/).map((y) => y.trim())
        add(m[3], a, b ?? a)
      }
    }
    for (const m of s.matchAll(/(?:^|[\n;])\s*import\s*["']([^"']+)["']/g)) add(m[1], "", null)
    for (const m of s.matchAll(/export\s+(type\s+)?(\*|\{[^}]*\})(?:\s+as\s+(\w+))?\s+from\s*["']([^"']+)["']/g)) {
      if (m[1]) continue
      const t = resolve(f, m[4])
      if (!t) continue
      if (m[2] === "*") rex.push({ to: t, exported: m[3] ?? "*", imported: "*" })
      else for (const x of m[2].slice(1, -1).split(",").map((y) => y.trim()).filter((y) => y && !y.startsWith("type "))) {
        const [a, b] = x.split(/\s+as\s+/).map((y) => y.trim())
        rex.push({ to: t, exported: b ?? a, imported: a })
      }
    }
    // `const { a, b: c } = await import("x")` — by name; any other import("x") — the whole module
    const code = view(f).code
    const named = new Set<number>()
    for (const m of code.matchAll(/(?:const|let|var)\s+\{([^}]*)\}\s*=\s*(?:await\s+)?import\(\s*["']([^"']+)["']\s*\)/g)) {
      named.add(m.index! + m[0].lastIndexOf("import("))
      for (const x of m[1].split(",").map((y) => y.trim()).filter(Boolean)) { const [a, b] = x.split(/\s*:\s*/); add(m[2], a.trim(), (b ?? a).trim(), m.index!) }
    }
    for (const m of code.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) if (!named.has(m.index!)) add(m[1], "*", null, m.index!)
    edgeCache.set(f, out)
    reexportCache.set(f, rex)
    return out
  }
  const stmtCache = new Map<string, Stmt[]>()
  const stmtsOf = (f: string) => { let s = stmtCache.get(f); if (!s) { s = topStatements(view(f).ids); stmtCache.set(f, s) } return s }
  /** Identifiers used by export `name`'s top-level closure, or null when the export is not a located statement. */
  const closureIds = (f: string, name: string): { ids: Set<string>; stmts: Set<Stmt> } | null => {
    const stmts = stmtsOf(f)
    const byName = new Map<string, Stmt[]>()
    for (const st of stmts) for (const n of st.names) { if (!byName.has(n)) byName.set(n, []); byName.get(n)!.push(st) }
    const roots = byName.get(name)
    if (!roots?.length) return null
    const seen = new Set<Stmt>(), ids = new Set<string>(), stack = [...roots]
    while (stack.length) {
      const st = stack.pop()!
      if (seen.has(st)) continue
      seen.add(st)
      for (const m of st.text.matchAll(/[A-Za-z_$][\w$]*/g)) {
        ids.add(m[0])
        for (const o of byName.get(m[0]) ?? []) if (!seen.has(o)) stack.push(o)
      }
    }
    return { ids, stmts: seen }
  }
  // API route files by URL segments, for the fetch-literal fixpoint
  const apiRoutes = files.filter((f) => /^app\/api\/.+\/route\.tsx?$/.test(f)).map((f) => ({ f, segs: f.slice(4).split("/").slice(0, -1).filter((s) => !/^\(.*\)$/.test(s)) }))
  const routesForUrl = (url: string, truncated: boolean): string[] => {
    const us = url.replace(/^\/+/, "").replace(/\/+$/, "").split("/").filter(Boolean)
    if (us.length < 2) return [] // "/api/" + anything names no route
    return apiRoutes.filter(({ segs }) => {
      for (let i = 0; i < us.length; i++) {
        const s = segs[i]
        if (s === undefined) return false
        if (/^\[\.\.\.|^\[\[\.\.\./.test(s)) return true
        if (/^\[.*\]$/.test(s)) continue
        if (s !== us[i]) return truncated && i === us.length - 1 && s.startsWith(us[i])
      }
      return truncated ? segs.length >= us.length : segs.length === us.length || (segs.length === us.length + 1 && /^\[\[/.test(segs[us.length]))
    }).map((r) => r.f)
  }

  const reached = new Map<string, Set<string>>()
  const via = new Map<string, string>()
  const roots = files.filter((f) => outsideReason(f) !== null).sort()
  const queue: Array<{ f: string; name: string }> = []
  const scannedLiterals = new Set<string>()
  const mark = (f: string, name: string, from: string | null) => {
    let s = reached.get(f)
    if (!s) { s = new Set(); reached.set(f, s); if (from) via.set(f, from) }
    if (s.has(name) || s.has("*")) return
    s.add(name)
    queue.push({ f, name })
  }
  const followAll = (f: string) => { for (const e of edgesOf(f)) mark(e.to, e.imported || "", f); for (const x of reexportCache.get(f) ?? []) mark(x.to, x.imported, f) }
  for (const r of roots) mark(r, "*", null)
  while (queue.length) {
    const { f, name } = queue.shift()!
    const edges = edgesOf(f)
    if (name === "*") followAll(f)
    else if (name !== "") {
      // a re-export of this name, or `export * from` when the file does not declare it itself
      const declared = stmtsOf(f).some((st) => st.names.includes(name))
      for (const x of reexportCache.get(f) ?? []) if (x.exported === name || (x.exported === "*" && !declared)) mark(x.to, x.exported === "*" ? name : x.imported, f)
      const cl = closureIds(f, name)
      if (cl === null) { if (!(reexportCache.get(f) ?? []).some((x) => x.exported === name || x.exported === "*")) followAll(f) }
      else {
        for (const e of edges) {
          const inClosure = e.at !== undefined && [...cl.stmts].some((st) => e.at! >= st.start && e.at! < st.end)
          if (e.local === null ? (e.imported === "" || inClosure) : (cl.ids.has(e.local) || inClosure)) mark(e.to, e.imported, f)
        }
        // a SIBLING export the reached export calls in-file is reached too (an outside page → accessSharedDocument →
        // logDocumentAccess is one call path, though no importer names logDocumentAccess)
        for (const st of cl.stmts) for (const n of st.names) if (n !== name) mark(f, n, null)
      }
    }
    // only a file that actually CALLS a URL (fetch / beacon / EventSource / SWR / axios / a form action — read on
    // blankStrings output) — a registry or contract table that merely NAMES "/api/…" in data or prose is not a caller
    if (!scannedLiterals.has(f) && FETCHES.test(view(f).ids)) {
      scannedLiterals.add(f)
      for (const m of view(f).code.matchAll(/(?:["'`]|\})(\/api\/[A-Za-z0-9_\-/.\[\]]*)(\$\{|["'`?#])/g)) {
        const truncated = m[2] === "${" || m[1].endsWith("/")
        for (const r of routesForUrl(m[1], truncated)) mark(r, "*", f)
      }
    }
  }
  return { roots, reached, via }
}
/** The file that reached `name` of `file` from an outside surface, or null when none did. */
export function reachedExport(r: ReachResult, file: string, name: string): string | null {
  const s = r.reached.get(file)
  if (!s) return null
  if (s.has("*") || s.has(name)) return r.via.get(file) ?? file
  return null
}

/** A route handler is reached when its file is. */
export function reachedFile(r: ReachResult, file: string): string | null {
  return r.reached.has(file) ? (r.via.get(file) ?? file) : null
}
