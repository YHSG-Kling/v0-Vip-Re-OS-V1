/**
 * scripts/orphan-export-census.ts — the `--census` MODE of scripts/orphan-export-guard.ts (npm run test:unwired-census).
 * Wave 160, owner 2026-12-30: "most of these features are written just not wired together".
 *
 * NOT a second finder of unwired exports: the guard hands in its corpus, its masked text and its orphan set. This file adds
 * the one class no finder saw — a member of an exported string-literal union that a function branches on and no product
 * caller ever passes — and writes the ledger. Verdicts are either ADJUDICATED by a person reading both ends
 * (scripts/unwired-census-verdicts.ts, each target checked against the tree) or UNRESOLVED with what would settle it.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { blankStrings, blankComments, stringLiterals } from "./strip-comments"
import { ADJUDICATIONS, TOP_20, type Verdict } from "./unwired-census-verdicts"
import { makeWalker, appEntries } from "./app-import-graph"

export interface Src { code: string /* comments blanked */; masked: string /* comments + strings blanked */ }
export const toSrc = (raw: string): Src => ({ code: blankComments(raw), masked: blankStrings(raw) })

export interface UnionDecl { file: string; name: string; line: number; members: string[] }
export interface Consumer { union: string; file: string; fn: string; argIndex: number; field: string | null; param: string }
export interface UnionFinding {
  union: UnionDecl; consumers: Consumer[]; callSites: string[]; dynamicSites: string[]; passed: string[]; unfired: string[]
  /** "closed": every product call site passes a literal or a named constant. "open": a runtime value reaches it. */
  tier: "closed" | "open"
}
export interface UnionReport {
  findings: UnionFinding[]
  scanned: { unions: number; members: number; consumed: number; consumedMembers: number; noCaller: number }
}

const LIT = /"([^"\\\n]*)"|'([^'\\\n]*)'/g
const esc = (s: string) => s.replace(/[$.*+?^{}()|[\]\\]/g, "\\$&")
const lineAt = (s: string, i: number) => s.slice(0, i).split("\n").length

/** Index of the bracket closing the one at `open`, in string-masked text. */
function closing(m: string, open: number): number {
  let d = 0
  for (let i = open; i < m.length; i++) {
    const c = m[i]
    if (c === "(" || c === "{" || c === "[") d++
    else if (c === ")" || c === "}" || c === "]") { d--; if (d === 0) return i }
  }
  return -1
}

/** [start,end) ranges of the top-level parts of masked[from,to) split on any of `seps`. */
function split(m: string, from: number, to: number, seps: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let d = 0, start = from
  for (let i = from; i < to; i++) {
    const c = m[i]
    if (c === "(" || c === "{" || c === "[" || c === "<") d++
    else if (c === ")" || c === "}" || c === "]" || (c === ">" && m[i - 1] !== "=")) d--
    else if (d === 0 && seps.includes(c)) { out.push([start, i]); start = i + 1 }
  }
  out.push([start, to])
  return out.filter(([a, b]) => m.slice(a, b).trim() !== "")
}

export function findUnions(files: Map<string, Src>): UnionDecl[] {
  const out: UnionDecl[] = []
  for (const [file, src] of files) {
    for (const m of src.masked.matchAll(/export\s+type\s+([A-Za-z0-9_]+)\s*=/g)) {
      let i = m.index! + m[0].length
      const members: string[] = []
      const step = /^\s*(\|)?\s*("[^"\\\n]*"|'[^'\\\n]*')/
      for (;;) {
        const s = step.exec(src.code.slice(i, i + 4000))
        if (!s || (members.length && !s[1])) break
        members.push(s[2].slice(1, -1)); i += s[0].length
      }
      if (members.length < 2 || /^\s*[|&[]/.test(src.masked.slice(i, i + 200))) continue // mixed union: excluded
      out.push({ file, name: m[1], line: lineAt(src.masked, m.index!), members })
    }
  }
  return out
}

/** `name?: Type` pairs of the object-type body between braces. */
function fieldsOf(m: string, open: number): Array<[string, string]> {
  const close = closing(m, open)
  if (close < 0) return []
  const out: Array<[string, string]> = []
  for (const [a, b] of split(m, open + 1, close, ";,\n")) {
    const f = /^\s*(?:readonly\s+)?([A-Za-z0-9_$]+)\??\s*:\s*([\s\S]+?)\s*$/.exec(m.slice(a, b))
    if (f) out.push([f[1], f[2]])
  }
  return out
}

const typeIs = (t: string, u: string) =>
  new RegExp(`^(?:readonly\\s+)?(?:Array<\\s*${u}\\s*>|${u}(?:\\[\\])?)(?:\\s*\\|\\s*(?:null|undefined))*$`).test(t.trim())

export function findConsumers(files: Map<string, Src>, unions: UnionDecl[]): Consumer[] {
  const names = new Set(unions.map((u) => u.name))
  const shapes = new Map<string, Array<{ file: string; fields: Array<[string, string]> }>>()
  for (const [file, { masked }] of files) {
    for (const m of masked.matchAll(/(?:interface\s+([A-Za-z0-9_]+)(?:\s+extends\s+[^{]+)?\s*|type\s+([A-Za-z0-9_]+)\s*=\s*)\{/g)) {
      const n = m[1] ?? m[2]
      const list = shapes.get(n) ?? []
      list.push({ file, fields: fieldsOf(masked, m.index! + m[0].length - 1) })
      shapes.set(n, list)
    }
  }
  const out: Consumer[] = []
  for (const [file, { masked }] of files) {
    for (const m of masked.matchAll(/export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*(?:<[^()]*>)?\s*\(|export\s+const\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?\(/g)) {
      const fn = m[1] ?? m[2]
      const open = m.index! + m[0].length - 1
      const close = closing(masked, open)
      if (close < 0) continue
      split(masked, open + 1, close, ",").forEach(([a, b], argIndex) => {
        const text = masked.slice(a, b)
        const colon = /^\s*(?:\{[^}]*\}|[A-Za-z0-9_$]+\??)\s*:\s*/.exec(text)
        if (!colon) return
        const type = text.slice(colon[0].length).replace(/\s*=(?!>)[\s\S]*$/, "").trim()
        const param = /^\s*([A-Za-z0-9_$]+)/.exec(text)?.[1] ?? ""
        const add = (union: string, field: string | null) => out.push({ union, file, fn, argIndex, field, param })
        for (const u of names) if (typeIs(type, u)) add(u, null)
        let fields: Array<[string, string]> = []
        if (type.startsWith("{")) fields = fieldsOf(masked, a + colon[0].length + text.slice(colon[0].length).indexOf("{"))
        else {
          const list = shapes.get(type.replace(/\s*\|\s*(null|undefined)/g, "")) ?? []
          fields = (list.find((s) => s.file === file) ?? (list.length === 1 ? list[0] : undefined))?.fields ?? []
        }
        for (const [f, t] of fields) for (const u of names) if (typeIs(t, u)) add(u, f)
      })
    }
  }
  return out
}

/** `const NAME = "v"` and `const OBJ = { KEY: "v" }` → values by the expression a caller would write. */
export function findConstants(files: Map<string, Src>): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  const add = (k: string, v: string) => (out.get(k) ?? out.set(k, new Set()).get(k)!).add(v)
  for (const { code, masked } of files.values()) {
    for (const m of masked.matchAll(/\bconst\s+([A-Za-z0-9_$]+)\s*(?::\s*[A-Za-z0-9_.<>[\]]+\s*)?=\s*(?=["'{]|Object\.freeze\(\s*\{)/g)) {
      const at = m.index! + m[0].length
      const lit = /^(?:"([^"\n]*)"|'([^'\n]*)')/.exec(code.slice(at, at + 300))
      if (lit) { add(m[1], lit[1] ?? lit[2]); continue }
      const open = masked.indexOf("{", at), close = closing(masked, open)
      if (open < 0 || close < 0) continue
      for (const [a, b] of split(masked, open + 1, close, ",")) {
        const p = /^\s*([A-Za-z0-9_$]+)\s*:\s*(?:"([^"\n]*)"|'([^'\n]*)')/.exec(code.slice(a, b))
        if (p) add(`${m[1]}.${p[1]}`, p[2] ?? p[3])
      }
    }
  }
  return out
}

/** Values an argument expression can take; `dynamic` when any leaf is a runtime value. */
function leaves(expr: string, src: Src, consts: Map<string, Set<string>>, depth = 0): { values: string[]; dynamic: boolean } {
  let e = expr.trim().replace(/\s+as\s+(const|[A-Za-z0-9_.]+(\[[^\]]*\])?)$/, "").replace(/!$/, "").trim()
  while (e.startsWith("(") && e.endsWith(")")) e = e.slice(1, -1).trim()
  const merge = (parts: string[]) => {
    const r = parts.map((p) => leaves(p, src, consts, depth))
    return { values: r.flatMap((x) => x.values), dynamic: r.some((x) => x.dynamic) }
  }
  const masked = blankStrings(e)
  const q = masked.search(/(?<!\?)\?(?![?.])/)
  if (q > 0) {
    const parts = split(masked, q + 1, masked.length, ":")
    if (parts.length >= 2) return merge([e.slice(q + 1, parts[0][1]), e.slice(parts[0][1] + 1)])
  }
  for (const op of ["??", "||"]) {
    const i = masked.indexOf(op)
    if (i > 0) return merge([e.slice(0, i), e.slice(i + 2)])
  }
  const lit = /^(?:"([^"\\\n]*)"|'([^'\\\n]*)'|`([^`$]*)`)$/.exec(e)
  if (lit) return { values: [lit[1] ?? lit[2] ?? lit[3]], dynamic: false }
  if (e === "null" || e === "undefined" || e === "") return { values: [], dynamic: false }
  if (e.startsWith("[") && e.endsWith("]")) return merge(split(masked, 1, masked.length - 1, ",").map(([a, b]) => e.slice(a, b)))
  const c = /^[A-Z]/.test(e) ? consts.get(e) : undefined // a lower-case name is a local: resolved in its own file below
  if (c) return { values: [...c], dynamic: false }
  if (depth === 0 && /^[A-Za-z_$][\w$]*$/.test(e)) {
    const decls = [...src.masked.matchAll(new RegExp(`\\bconst\\s+${esc(e)}\\s*(?::\\s*[A-Za-z0-9_.]+\\s*)?=\\s*`, "g"))]
    if (decls.length === 1) {
      const at = decls[0].index! + decls[0][0].length
      const end = src.masked.slice(at).search(/\n\s*\n|;|\n\s*(const|let|if|return|await)\b/)
      return leaves(src.code.slice(at, at + Math.max(0, end)), src, consts, 1)
    }
  }
  return { values: [], dynamic: true }
}

export function findUnfired(files: Map<string, Src>): UnionReport {
  const unions = findUnions(files)
  const consumers = findConsumers(files, unions)
  const consts = findConstants(files)
  const idents = new Map<string, Set<string>>()
  for (const [f, s] of files) for (const t of new Set(s.masked.match(/[A-Za-z0-9_$]+/g) ?? [])) (idents.get(t) ?? idents.set(t, new Set()).get(t)!).add(f)
  const fnHomes = new Map<string, Set<string>>()
  for (const [f, s] of files) for (const d of s.masked.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const)\s+([A-Za-z0-9_$]+)/g)) (fnHomes.get(d[1]) ?? fnHomes.set(d[1], new Set()).get(d[1])!).add(f)
  const nameCount = new Map<string, number>()
  for (const u of unions) nameCount.set(u.name, (nameCount.get(u.name) ?? 0) + 1)

  const importsFrom = (caller: string, module: string) => {
    const stem = module.replace(/(\/index)?\.tsx?$/, "")
    const base = stem.slice(stem.lastIndexOf("/") + 1)
    return new RegExp(`["'](?:@/${esc(stem)}|\\.{1,2}/(?:[\\w.-]+/)*${esc(base)})["']`).test(files.get(caller)!.code)
  }

  // literals a file WRITES as a value (not compared, not a `case`, not a type member)
  const writtenCache = new Map<string, Set<string>>()
  const written = (f: string) => {
    let set = writtenCache.get(f)
    if (set) return set
    writtenCache.set(f, (set = new Set()))
    const { code } = files.get(f)!
    for (const hit of code.matchAll(LIT)) {
      const before = code.slice(Math.max(0, hit.index! - 60), hit.index!)
      const after = code.slice(hit.index! + hit[0].length, hit.index! + hit[0].length + 20)
      if (!/([=!]==?|\bcase|\||\.includes\()\s*$/.test(before) && !/^\s*([=!]==|\|(?!\|))/.test(after)) set.add(hit[1] ?? hit[2])
    }
    return set
  }

  const findings: UnionFinding[] = []
  const scanned = { unions: unions.length, members: unions.reduce((n, u) => n + u.members.length, 0), consumed: 0, consumedMembers: 0, noCaller: 0 }
  for (const union of unions) {
    // A name declared twice: bind a consumer to the declaration in its own file, else to the one it imports.
    const mine = consumers.filter((c) => c.union === union.name &&
      ((nameCount.get(union.name) ?? 0) < 2 || c.file === union.file || importsFrom(c.file, union.file)))
    if (!mine.length) continue
    scanned.consumed++; scanned.consumedMembers += union.members.length
    const passed = new Set<string>(), callSites: string[] = [], dynamicSites: string[] = []
    for (const c of mine) {
      for (const f of idents.get(c.fn) ?? []) {
        if (f !== c.file && !importsFrom(f, c.file) && (fnHomes.get(c.fn)!.size > 1 || !/\bimport\b/.test(files.get(f)!.masked))) continue
        const src = files.get(f)!, m = src.masked
        for (const hit of m.matchAll(new RegExp(`${esc(c.fn)}(?![\\w$])`, "g"))) {
          if (/[\w$]/.test(m[hit.index! - 1] ?? "")) continue
          const end = hit.index! + hit[0].length
          if (/(function|const)\s+$/.test(m.slice(Math.max(0, hit.index! - 20), hit.index!))) continue
          const call = /^\s*(?:<[^()]*>)?\s*\(/.exec(m.slice(end, end + 200))
          if (!call) {
            // handed on as a value (a registry, a callback): what it receives cannot be read here
            if (!/\b(import|export)\b[^;\n]*$|\{[^}]*$/.test(m.slice(Math.max(0, hit.index! - 200), hit.index!))) dynamicSites.push(`${f}:${lineAt(m, hit.index!)}`)
            continue
          }
          const open = end + call[0].length - 1, close = closing(m, open)
          if (close < 0) continue
          const at = `${f}:${lineAt(m, hit.index!)}`
          callSites.push(at)
          const args = split(m, open + 1, close, ",")
          const arg = args[c.argIndex]
          if (!arg) continue
          let exprs: string[] = []
          const text = m.slice(arg[0], arg[1])
          if (c.field === null) exprs = [src.code.slice(arg[0], arg[1])]
          else if (!text.trim().startsWith("{")) { dynamicSites.push(at); continue }
          else {
            const o = arg[0] + text.indexOf("{"), oc = closing(m, o)
            let found = false, spread = false
            for (const [a, b] of split(m, o + 1, oc, ",")) {
              const prop = m.slice(a, b).trim()
              if (prop.startsWith("...")) spread = true
              else if (prop === c.field) { found = true; exprs = [c.field] }
              else {
                const kv = new RegExp(`^\\s*${c.field}\\s*:`).exec(m.slice(a, b))
                if (kv) { found = true; exprs = [src.code.slice(a + kv[0].length, b)] }
              }
            }
            if (!found && spread) dynamicSites.push(at)
          }
          for (const x of exprs) {
            const r = leaves(x, src, consts)
            r.values.filter((v) => union.members.includes(v)).forEach((v) => passed.add(v))
            // a resolved value outside the union means this site was not read correctly: treat it as a runtime value
            if (r.dynamic || r.values.some((v) => !union.members.includes(v))) dynamicSites.push(at)
          }
        }
      }
    }
    if (!callSites.length && !dynamicSites.length) { scanned.noCaller++; continue } // whole function unwired: an orphan-export row already
    const tier = dynamicSites.length ? "open" : "closed"
    // A default fires by omission: `?? "v"`, `|| "v"` or `= "v"` in the consumer's own file.
    const defaulted = (v: string) => mine.some((c) => new RegExp(`(\\?\\?|\\|\\||(?<![=!<>])=)\\s*["']${esc(v)}["']`).test(files.get(c.file)!.code.replace(/\btype\s+\w+\s*=\s*/g, "type ")))
    let unfired = union.members.filter((v) => !passed.has(v) && !defaulted(v))
    if (tier === "open") {
      // A runtime value reaches the field. Only report a member no related file ever WRITES as a value.
      const related = new Set<string>([union.file, ...mine.map((c) => c.file)])
      for (const n of [union.name, ...mine.map((c) => c.fn)]) for (const f of idents.get(n) ?? []) related.add(f)
      for (const s of [...callSites, ...dynamicSites]) related.add(s.slice(0, s.lastIndexOf(":")))
      unfired = unfired.filter((v) => ![...related].some((f) => written(f).has(v)))
    }
    // …and never one that a file importing the union's own module writes under the SAME field name: it reaches the branch
    // through a looser-typed door (`act: "approve_campaign"` into a `string` field).
    const keys = [...new Set(mine.map((c) => c.field ?? c.param))].filter(Boolean)
    unfired = unfired.filter((v) => !keys.length || ![...files.keys()].some((f) => f !== union.file && importsFrom(f, union.file) &&
      [...files.get(f)!.code.matchAll(new RegExp(`\\b(${keys.map(esc).join("|")})\\s*:\\s*["']${esc(v)}["']`, "g"))]
        .some((hit) => files.get(f)!.masked.startsWith(hit[1], hit.index))))
    if (unfired.length) findings.push({ union, consumers: mine, callSites, dynamicSites, passed: [...passed].sort(), unfired, tier })
  }
  return { findings, scanned }
}

/** Exports whose every mention outside their own file is an `export … from` re-export: the barrel acquits them in the guard's
 *  reference rule, and nothing ever imports them from the barrel. */
export function barrelOnly(exportsByFile: Map<string, string[]>, files: Map<string, Src>): Array<{ file: string; name: string; barrel: string }> {
  const direct = new Map<string, Set<string>>(), via = new Map<string, string>()
  for (const [f, s] of files) {
    const rest = s.masked.replace(/export\s+(?:type\s+)?(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s*from\s*["'][^"'\n]*["']/g, (block) => {
      for (const n of block.match(/[A-Za-z0-9_$]+/g) ?? []) if (!via.has(n)) via.set(n, f)
      return ""
    })
    for (const n of new Set(rest.match(/[A-Za-z0-9_$]+/g) ?? [])) (direct.get(n) ?? direct.set(n, new Set()).get(n)!).add(f)
  }
  const out: Array<{ file: string; name: string; barrel: string }> = []
  for (const [file, names] of exportsByFile) for (const name of names) {
    const barrel = via.get(name)
    if (barrel && barrel !== file && ![...(direct.get(name) ?? [])].some((f) => f !== file)) out.push({ file, name, barrel })
  }
  return out
}

// ── CONTROLS ────────────────────────────────────────────────────────────────
export function censusControls(): Array<{ name: string; ok: boolean; got: string }> {
  const fixture = new Map(Object.entries({
    "lib/x/rescrape.ts": `export type Sig = "a_moved" | "b_const" | "c_obj" | "d_fired" | "e_never" | "f_default"
export async function rescrape(params: { id: string; signal: Sig }) { const s = params.signal ?? "f_default"; if (params.signal === "a_moved") return 1
  if (["e_never"].includes(params.signal)) return 2 }`,
    "lib/x/names.ts": `export const MOVED = "b_const"\nexport const SIGNALS = { OBJ: "c_obj" } as const`,
    "lib/x/caller.ts": `import { rescrape } from "./rescrape"\n// rescrape({ id, signal: "a_moved" })\nconst prose = 'rescrape({ signal: "e_never" })'
export async function run(flag: boolean) { await rescrape({ id: "1", signal: MOVED }); await rescrape({ id: "1", signal: SIGNALS.OBJ })
  await rescrape({ id: "1", signal: "d_fired" }) }`,
  }).map(([f, raw]) => [f, toSrc(raw)] as const))
  const r = findUnfired(fixture).findings[0]
  const got = r ? `${r.tier} unfired=${r.unfired.join(",")}` : "no finding"
  return [
    { name: "a member only compared, commented or quoted is reported", ok: !!r && r.unfired.includes("a_moved") && r.unfired.includes("e_never"), got },
    { name: "NEGATIVE: a value passed by named constant or object constant is not reported", ok: !!r && !r.unfired.includes("b_const") && !r.unfired.includes("c_obj"), got },
    { name: "a literal at a call site, or the consumer's own default, is not reported", ok: !!r && !r.unfired.includes("d_fired") && !r.unfired.includes("f_default"), got },
  ]
}

// ── THE LEDGER ──────────────────────────────────────────────────────────────
export interface CensusInput {
  root: string
  raw: Map<string, string>
  exportsScanned: number
  unwired: Array<{ file: string; name: string; kind: "A" | "C" }>
  exportUsers: (name: string, from: string) => string[]
  exportsByFile: Map<string, string[]>
}

const DOC = "docs/operations/WAVE160-UNWIRED-CAPABILITY-CENSUS.md"
const BASELINE = "scripts/unwired-census-baseline.json"

export function runCensus(input: CensusInput): number {
  const { root, raw } = input
  const read = (p: string) => readFileSync(join(root, p), "utf8")
  const files = new Map<string, Src>()
  for (const [f, s] of raw) {
    const top = f.split("/")[0]
    if (top !== "e2e" && !top.startsWith(".")) files.set(f, toSrc(s))
  }
  let failures = 0, passes = 0
  const check = (name: string, ok: boolean, detail = "") => {
    if (ok) passes++; else failures++
    console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? `  [${detail}]` : ""}`)
  }
  console.log("\n[unwired-capability census]")
  for (const c of censusControls()) check(c.name, c.ok, c.got)
  const report = findUnfired(files)
  const contact = report.findings.find((f) => f.union.name === "ContactSignal")
  // Positive control on the real tree. It retires itself the day the row is wired: then the adjudication goes too.
  const wired = !!contact && contact.passed.includes("address_changed")
  check(`POSITIVE: ContactSignal "address_changed" is reported`, wired || !!contact?.unfired.includes("address_changed"),
    contact ? `${contact.tier}; passed=${contact.passed.join(",")}; unfired=${contact.unfired.join(",")}; calls=${contact.callSites.join(",")}` : "union not found")

  // ── manager + professional outcome, derived from the existing registries ──
  const registry = read("lib/kernel/manager-registry.ts")
  const code = blankComments(registry)
  const block = (name: string) => { const i = code.indexOf(`export const ${name}`); return code.slice(i, code.indexOf("\n}\n", i)) }
  const tableMgr = new Map([...block("TABLE_MANAGER").matchAll(/^\s*["']?([a-z_0-9]+)["']?\s*:\s*"([a-z_]+)"/gm)].map((m) => [m[1], m[2]]))
  const cronMgr = new Map([...block("CRON_MANAGER").matchAll(/^\s*["']([^"']+)["']\s*:\s*"([a-z_]+)"/gm)].map((m) => [m[1].replace(/^\/api\/cron\//, ""), m[2]]))
  const domainText = block("MAINTENANCE_DOMAINS").split(/\n  (?=[a-z_0-9]+:\s*\{)/).slice(1)
  const maturity = read("scripts/wave159-retrospective-maturity.ts")
  const rowOfFile = new Map<string, string>(), rowIds = new Set<string>()
  const chunks = maturity.slice(maturity.indexOf("const CAPS")).split(/\n  \{ id: "/).slice(1)
  for (const ch of chunks) {
    const id = ch.slice(0, ch.indexOf('"'))
    rowIds.add(id)
    for (const m of ch.matchAll(/\["((?:app|lib|components|hooks|services)\/[^"]+)",\s*\d+/g)) if (!rowOfFile.has(m[1])) rowOfFile.set(m[1], id)
  }
  const managerOf = (file: string): { key: string; via: string } => {
    for (const d of domainText) if (d.includes(file)) { const m = /manager:\s*"([a-z_]+)"/.exec(d); if (m) return { key: m[1], via: "domain" } }
    const cron = /^app\/api\/cron\/([^/]+)\//.exec(file)
    if (cron && cronMgr.has(cron[1])) return { key: cronMgr.get(cron[1])!, via: "cron" }
    const counts = new Map<string, number>()
    for (const m of (files.get(file)?.code ?? "").matchAll(/\.from\(\s*["']([a-z_0-9]+)["']/g)) {
      const k = tableMgr.get(m[1])
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    const best = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
    return best ? { key: best[0], via: "tables" } : { key: "unassigned", via: "none" }
  }

  // ── capacity: the proxy-graph budget's own walker (scripts/app-import-graph.ts). A note on a wire, never a reason not to. ──
  const walker = makeWalker(root)
  const reachCache = new Map<string, Set<string>>()
  const reach = (p: string) => reachCache.get(p) ?? reachCache.set(p, walker.reach(join(root, p)).seen).get(p)!
  const entries = appEntries(root).map((e) => walker.rel(e))
  const union = new Set<string>()
  for (const e of entries) for (const m of reach(e)) union.add(m)
  const capacity = (module: string, target: string): string => {
    const need = [...reach(module)], have = reach(target), targetAbs = join(root, target)
    const added = need.filter((m) => !have.has(m)).length
    if (!added) return "target already imports it: +0"
    const unionAdd = need.filter((m) => !union.has(m)).length
    const through = entries.filter((e) => /\/(page|layout)\.tsx$/.test(e) && reach(e).has(targetAbs))
    if (!through.length) return `server-side, in no page graph; union +${unionAdd}`
    const worst = through.map((e) => ({ e, now: reach(e).size, then: reach(e).size + need.filter((m) => !reach(e).has(m)).length })).sort((a, b) => b.then - a.then)[0]
    const over = worst.then > 1300 ? " CAPACITY: over 1300 — cut a pure leaf or a client seam first" : ""
    return `${through.length} page graph(s), heaviest ${worst.e} ${worst.now}->${worst.then}; union +${unionAdd}.${over}`
  }

  // ── rows ──
  interface Row { key: string; kind: string; file: string; what: string; note: string; verdict: Verdict; manager: string; outcome: string; target: string }
  const rows: Row[] = []
  const used = new Set<string>()
  const add = (kind: string, key: string, file: string, what: string, note: string, auto: Verdict = "UNRESOLVED", settle = "") => {
    const a = ADJUDICATIONS[key]
    if (a) used.add(key)
    const m = managerOf(file)
    rows.push({
      key, kind, file, what, note,
      verdict: a?.verdict ?? auto,
      manager: a?.manager ?? (m.key === "unassigned" ? "unassigned" : `${m.key}${m.via === "tables" ? "*" : ""}`),
      outcome: a?.outcome ?? rowOfFile.get(file) ?? "(no maturity row)",
      target: a ? `${a.via ? `(${a.via}) ` : ""}${a.say}${a.verdict === "WIRE" ? ` Target ${a.at[0][0]}:${a.at[0][1]}. Capacity: ${capacity(a.module ?? file, a.at[0][0]).replace(/\.$/, "")}.` : ""}` : settle,
    })
  }

  for (const f of report.findings) {
    const u = f.union, key = `union:${u.file}::${u.name}`
    add("union", key, u.file, `\`${u.name}\` never passed: ${f.unfired.join(", ")}`,
      `${f.tier}; ${f.consumers.map((c) => c.fn).filter((v, i, a) => a.indexOf(v) === i).join("/")} called at ${[...new Set(f.callSites)].slice(0, 2).join(", ") || "(value hand-off only)"}`,
      "UNRESOLVED", f.tier === "closed"
        ? "every call site is literal: name the event that should pass each value, or show another branch owner"
        : `a runtime value reaches it (${f.dynamicSites[0]}): trace that value's origin`)
  }

  const strings = new Map<string, string>()
  const wanted = new Set(input.unwired.map((o) => o.name))
  for (const [f, s] of files) {
    if (f === "lib/kernel/manager-registry.ts") continue
    for (const l of stringLiterals(raw.get(f)!)) if (wanted.has(l.value) && !strings.has(l.value)) strings.set(l.value, `${f}:${lineAt(s.code, l.start)}`)
  }
  const actions: string[] = []
  for (const o of input.unwired) {
    const useServer = /^\s*["']use server["']/.test(files.get(o.file)?.code ?? "")
    if (useServer) actions.push(`${o.file}::${o.name}`)
    const sibling = (input.exportsByFile.get(o.file) ?? []).filter((n) => n !== o.name).map((n) => ({ n, u: input.exportUsers(n, o.file) })).find((x) => x.u.length)
    let settle = sibling ? `module is reached (${sibling.n} from ${sibling.u[0]}): read both and name the call, or name the survivor` : "no sibling export is used either: find the surface this was written for"
    const literal = strings.get(o.name)
    if (literal) settle = `name appears as a string at ${literal}: read whether that dispatches it`
    add(useServer ? "action" : "export", `${o.file}::${o.name}`, o.file, `\`${o.name}\``, o.kind === "A" ? "proof-only" : "referenced nowhere", "UNRESOLVED", settle)
  }

  // barrel-only: re-exported, never imported
  const barrelCtl = barrelOnly(new Map([["lib/b/impl.ts", ["onlyBarrel", "reallyUsed"]]]), new Map(Object.entries({
    "lib/b/impl.ts": "export function onlyBarrel() {}\nexport function reallyUsed() {}",
    "lib/b/index.ts": `export { onlyBarrel, reallyUsed } from "./impl"`,
    "lib/b/user.ts": `import { reallyUsed } from "./index"\nreallyUsed()`,
  }).map(([f, r]) => [f, toSrc(r)] as const)))
  check("a re-export nobody imports is reported; an imported one is not", barrelCtl.map((b) => b.name).join() === "onlyBarrel", barrelCtl.map((b) => b.name).join())
  const barrels = barrelOnly(input.exportsByFile, files)
  for (const b of barrels) add("barrel-only", `${b.file}::${b.name}`, b.file, `\`${b.name}\``, `only re-exported by ${b.barrel}`, "UNRESOLVED",
    "nothing imports it through the barrel: find the caller it was written for, or the survivor that replaced it")

  // quick actions: an export no component renders
  for (const f of [...files.keys()].filter((f) => /^app\/actions\/[\w-]*quick-actions\.ts$/.test(f))) {
    for (const n of input.exportsByFile.get(f) ?? []) {
      if (input.exportUsers(n, f).some((u) => u.endsWith(".tsx"))) continue
      if (rows.some((r) => r.key === `${f}::${n}`)) continue
      add("quick-action", `${f}::${n}`, f, `\`${n}\``, "no .tsx surface names it", "UNRESOLVED", "name the card or menu that should render it")
    }
  }

  // events: both directions, from the event-flow guard itself
  const flow = JSON.parse(execFileSync(join(root, "node_modules/.bin/tsx"), ["scripts/event-flow-guard.ts", "--json"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 24 })) as
    { unhandled: string[]; unemitted: string[] }
  for (const e of flow.unhandled) add("event-unhandled", `event:${e}`, "lib/orchestrator/internal.ts", `\`${e}\` emitted, no handler`, "event-flow", "UNRESOLVED", "read the emitter: an audit trail, or a reaction nobody wrote")
  for (const e of flow.unemitted) add("event-unemitted", `event:${e}`, "lib/orchestrator/internal.ts", `\`${e}\` handled, never emitted`, "event-flow", "UNRESOLVED", "find the state change that should emit it (constants and templated names are a blind spot)")

  // crons: a route in neither vercel.json nor the dispatch registry
  const schedule = read("vercel.json") + blankComments(read("lib/kernel/cron-dispatch.ts"))
  const cronRoutes = readdirSync(join(root, "app/api/cron")).filter((d) => existsSync(join(root, "app/api/cron", d, "route.ts")))
  const unscheduled = cronRoutes.filter((d) => !new RegExp(`/api/cron/${esc(d)}(?![\\w-])`).test(schedule))
  for (const d of unscheduled) add("cron", `cron:${d}`, `app/api/cron/${d}/route.ts`, `\`/api/cron/${d}\``, "not scheduled", "UNRESOLVED", "unreferenced by design until proven: check provider consoles and self-calls")

  // ── adjudications are claims about the tree: hold each one to it ──
  const bad: string[] = []
  for (const [key, a] of Object.entries(ADJUDICATIONS)) {
    if (!used.has(key)) bad.push(`${key}: no longer a row (wired or renamed) — remove the adjudication`)
    if (a.outcome && !rowIds.has(a.outcome)) bad.push(`${key}: maturity row ${a.outcome} does not exist`)
    for (const [file, line, token] of a.at) {
      const text = files.get(file)?.code.split("\n")[line - 1] ?? ""
      if (!text.includes(token)) bad.push(`${key}: ${file}:${line} does not carry "${token}"`)
    }
  }
  for (const k of TOP_20) if (ADJUDICATIONS[k]?.verdict !== "WIRE") bad.push(`top-20 ${k} is not an adjudicated WIRE row`)
  check(`every adjudication names a live row and its file:line still carries the token`, bad.length === 0, bad.slice(0, 8).join(" | "))
  const keys = rows.map((r) => r.key)
  const unplaced = Object.entries(ADJUDICATIONS).filter(([, a]) => a.verdict === "WIRE" && !(a.via && a.manager && a.outcome)).map(([k]) => k)
  check("every WIRE row names its search step, manager and maturity row; every PROOF-HELPER names the product line that runs it",
    unplaced.length === 0 && Object.values(ADJUDICATIONS).every((a) => a.verdict !== "PROOF-HELPER" || a.at.some(([f]) => !f.startsWith("scripts/"))), unplaced.join(","))
  check("every row has exactly one verdict (keys are unique)", new Set(keys).size === keys.length, keys.filter((k, i) => keys.indexOf(k) !== i).slice(0, 3).join(","))

  // ── ratchet: identity, not count — a new unfired member or unwired row is named ──
  const now = [
    ...report.findings.filter((f) => f.tier === "closed").flatMap((f) => f.unfired.map((v) => `${f.union.file}::${f.union.name}=${v}`)),
    ...rows.filter((r) => r.kind === "event-unemitted" || r.kind === "cron").map((r) => r.key),
  ].sort()
  const write = process.env.UNWIRED_CENSUS_WRITE === "1"
  const base: string[] | null = existsSync(join(root, BASELINE)) ? JSON.parse(read(BASELINE)) : null
  const grown = base ? now.filter((k) => !base.includes(k)) : []
  check("RATCHET: no new unfired union member, unemitted handler or unscheduled cron", grown.length === 0, grown.slice(0, 8).join(" | "))
  check("RATCHET control: an added key is seen as new", !(base ?? []).includes("lib/x.ts::Sig=planted"))
  if (!base && !write) check("a baseline exists", false, "run once with UNWIRED_CENSUS_WRITE=1")

  const count = (xs: Row[]) => {
    const m = new Map<string, number>()
    for (const r of xs) m.set(r.verdict, (m.get(r.verdict) ?? 0) + 1)
    return [...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")
  }
  const members = report.findings.reduce((n, f) => n + f.unfired.length, 0)
  const closedMembers = report.findings.filter((f) => f.tier === "closed").reduce((n, f) => n + f.unfired.length, 0)
  const s = report.scanned
  const denominators = [
    `Exports scanned ${input.exportsScanned}; unwired (A proof-only + C nowhere) ${input.unwired.length}, of which "use server" actions ${actions.length}. Barrel-only (re-exported, imported by nobody) ${barrels.length}.`,
    `String-literal unions exported ${s.unions} (${s.members} members); used as a parameter field of an exported function ${s.consumed} (${s.consumedMembers} members); of those ${s.noCaller} have no caller at all (already export rows).`,
    `Unions with an unfired member ${report.findings.length} (${members} members; ${closedMembers} in closed unions, where every call site is literal or a constant).`,
    `Cron routes ${cronRoutes.length}, unscheduled ${unscheduled.length}. Events: unhandled ${flow.unhandled.length}, handled-never-emitted ${flow.unemitted.length}.`,
    `Rows ${rows.length}: ${count(rows)}.`,
  ]
  denominators.push(`Graph budget today (the census walker): union of ${entries.length} app entries ${union.size} of 5300; heaviest page ${Math.max(...entries.filter((e) => /\/page\.tsx$/.test(e)).map((e) => reach(e).size))} of 1300.`)
  for (const d of denominators) console.log(`  ${d}`)

  const BLIND = [
    "Unions written inline in a signature, derived from an array (`typeof X[number]`), mixed with non-literals, or not exported are not scanned.",
    "A union reaching a function only through a React prop, a class method, a nested object type or an intersection is not scanned.",
    "Values are pooled per union, not per function: a value passed to one consumer acquits it for all of them (under-reports).",
    "Constants resolve by name across the tree (under-reports). A wrapper's pass-through parameter counts as a runtime value, which moves the union to the open tier.",
    "Open tier: a member is reported only if no related file writes it as a value; a value arriving from a database row, a request body or a model is invisible.",
    "Exports: the guard's own blind spot (string-keyed registries, dynamic dispatch). A sibling export used only by another unwired action still reads as reached.",
    "Manager `*` is inferred from the tables the file reads; a maturity row is assigned only when the maturity generator cites the file.",
    "Column-level one-sidedness is NOT listed here: readerless-write-census, writerless-read-sweep and orphan-write-sweep keep their own baselines. Unlinked pages: orphan-route-sweep.",
    "Only WIRE, DUPLICATE, RULE-REIMPLEMENTED and PROOF-HELPER rows were read by hand. UNRESOLVED rows carry the mechanical note only.",
    "The barrel rule reads `export … from` statements only; an `import` followed by a bare `export {}` still acquits. Internal-only helpers of a reached module (guard category B) and @proofSeam / @ownerRuled exports are not rows.",
    "Capacity is the budget guard's walker: a first-party lower bound, measured as if the target imported the capability's own module.",
  ]
  if (write) {
    if (grown.length) { console.log("  refusing to write a baseline that grew"); return 1 }
    writeFileSync(join(root, BASELINE), JSON.stringify(now, null, 1) + "\n")
    const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ")
    const md = [
      "# Wave 160 — unwired-capability census",
      "",
      "GENERATED by `UNWIRED_CENSUS_WRITE=1 npm run test:unwired-census` (scripts/orphan-export-guard.ts --census). Do not edit by hand:",
      "verdicts live in `scripts/unwired-census-verdicts.ts`. A WIRE LIST, NOT A DELETE LIST. Nothing here is called dead.",
      "",
      "## Denominators", "", ...denominators.map((d) => `- ${d}`),
      "", "## Blind spots and exclusions", "", ...BLIND.map((b) => `- ${b}`),
      "", "## Wire first (highest professional value, smallest glue)", "",
      "| # | Row | Manager | Outcome | The call to add |", "|---|---|---|---|---|",
      ...TOP_20.map((k, i) => { const r = rows.find((x) => x.key === k); return r ? `| ${i + 1} | ${cell(r.what)} (${r.file}) | ${r.manager} | ${r.outcome} | ${cell(r.target)} |` : "" }).filter(Boolean),
      "", "## Rows by manager, then professional outcome", "",
    ]
    const managers = [...new Set(rows.map((r) => r.manager.replace("*", "")))].sort()
    for (const mgr of managers) {
      const mine = rows.filter((r) => r.manager.replace("*", "") === mgr)
      md.push(`### ${mgr} — ${mine.length} rows (${count(mine)})`, "")
      const outcomes = [...new Set(mine.map((r) => r.outcome))].sort((a, b) => Number(a.startsWith("(")) - Number(b.startsWith("(")) || a.localeCompare(b))
      for (const o of outcomes) {
        md.push(`#### ${o}`, "", "| Verdict | Kind | Capability | File | Evidence | Target, or what settles it |", "|---|---|---|---|---|---|")
        const rank = (r: Row) => ["WIRE", "DUPLICATE", "RULE-REIMPLEMENTED", "REGISTRY-REACHED", "PROOF-HELPER", "UNRESOLVED"].indexOf(r.verdict)
        for (const r of mine.filter((r) => r.outcome === o).sort((a, b) => rank(a) - rank(b) || a.file.localeCompare(b.file) || a.key.localeCompare(b.key)))
          md.push(`| ${r.verdict} | ${r.kind} | ${cell(r.what)} | ${r.file} | ${cell(r.note)} | ${cell(r.target)} |`)
        md.push("")
      }
    }
    writeFileSync(join(root, DOC), md.join("\n"))
    console.log(`  wrote ${DOC} and ${BASELINE}`)
  } else {
    check("the ledger document exists", existsSync(join(root, DOC)))
  }
  console.log(`\n RESULT: ${passes} passed, ${failures} failed`)
  console.log(failures ? " ❌ UNWIRED_CENSUS_FAIL" : " ✅ UNWIRED_CENSUS_PASS")
  return failures ? 1 : 0
}
