#!/usr/bin/env tsx
/**
 * scripts/wave156-l-guard.ts — wave 156, lane 156L (canary C24): LARGER CAPABILITY WITHOUT A LARGER MONOLITH.
 *
 * The app import graph was over both ceilings of test:proxy-graph-budget (heaviest entry app/crm/page.tsx 1,307 of 1,300;
 * union of every app entry 5,306 of 5,300). The ceilings are not raised and no capability is removed: the lane cut SEAMS —
 * importers that named a re-export BARREL now name the module that DEFINES the binding, and the reaper_runs LEDGER left the
 * reaper REGISTRY — and closed one client → server-secret path the census found on the way. This guard proves, on ROOT:
 *
 * §A THE BUDGET'S OWN COUNTER. The two budgets are READ from scripts/proxy-graph-budget-guard.ts (comment-stripped), never
 *    retyped; the counts come from THE ONE walker (scripts/app-import-graph.ts). Heaviest entry ≤ entry budget, union ≤ union
 *    budget. With WAVE156L_BASE=<the tree before this lane> the five heaviest entries THERE are each LOWER here (derived, not
 *    pinned). Positive control: a synthetic tree in which a page that names one constant through a barrel reaches every
 *    sibling the barrel re-exports, and the same page naming the defining module reaches one module.
 * §B EVERY IMPORTED NAME STILL HAS AN EXPORTER. For every static `import { … } from "<first-party>"` in every module the app
 *    reaches, each VALUE name is exported by the target — locally or through its re-export chain (`export { a } from`,
 *    `export *`). A rewritten import that pointed at the wrong module would be found here. Positive control: a planted
 *    dangling import in a synthetic tree is found; a name exported only through an `export *` chain is resolved.
 *    The MOVED symbols (the names lib/intelligence/reaper-net.ts re-exports from ./reaper-runs-ledger — derived from its
 *    stripped source): each is DEFINED once, in the ledger, not in the registry; and no module imports only ledger names
 *    from the registry (a ledger-only caller importing the registry is the edge this lane cut).
 * §C THE MOVED LEDGER, DRIVEN. The real reaper-net and reaper-runs-ledger modules of ROOT are loaded (service client stubbed,
 *    counted). The registry's re-export IS the ledger's function (one binding); recordReaperRun writes exactly the reaper_runs
 *    row it always wrote, through the in-memory client (scripts/in-memory-supabase.ts); loadRecentReaperActivity aggregates
 *    per manager over the window and ignores another tenant's rows and rows outside the window.
 * §D NO CLIENT COMPONENT REACHES A SERVER-SECRET READER. From every "use client" module in the union, walked with the same
 *    walker and stopped at "use server" modules (Next replaces a server-action import with an RPC stub), no module that READS
 *    a secret environment variable (process.env.<NAME>, NAME not NEXT_PUBLIC_*, NAME containing SERVICE_ROLE / SECRET /
 *    PRIVATE / API_KEY / TOKEN / PASSWORD; source comment-stripped AND string-blanked, so prose naming a variable is not a
 *    read) may be reachable. Positive controls: a synthetic client → lib → secret reader is found; the same chain through a
 *    "use server" module is not.
 *
 * §E NO CLIENT COMPONENT REACHES A MODULE THE BROWSER BUNDLE CANNOT COMPILE (round 3: CI's next build failed with
 *    UnhandledSchemeError "node:crypto" ← lib/forms/tenant-form-packets.ts ← FormWizard, and webpack prints ONE trace per
 *    offending module, so this lists them all). From every "use client" module, the SAME walk as §D (static + dynamic edges,
 *    stopping at "use server"), every reachable first-party module's VALUE specifiers — read by the walker's own regexes
 *    (scripts/app-import-graph.ts `specifiers`, comment-blanked) — are judged: a `node:` specifier, "server-only", or a Node
 *    builtin (node:module builtinModules, never retyped) fails. A bare builtin that the INSTALLED next maps to a browser
 *    polyfill (the keys read from next/dist/build/webpack-config.js) is reported as its own check (it compiles, but it is not
 *    the Node module the code was written for). TYPE-ONLY imports: `import type …` and an all-`type` brace list are erased by
 *    the compiler (SWC/tsc), so they are not followed — the walker's existing rule, controlled here. A value-syntax import of
 *    a name that is only a type IS followed (SWC may erase it; over-reports, never under-reports).
 *
 * §F (wave 157, lane 157P) A TENANT ACT'S APPROVAL RUN REACHES NO PLATFORM STAFF MODULE. lib/kernel/approval-tiers.ts (the D22
 *    table, the pure decision, the TENANT run) and lib/platform/approval-tiers-platform.ts (the platform half and the one door
 *    helper) are separate modules. The platform staff modules are DERIVED (every lib/platform/ module the platform half reaches,
 *    the shared roster of capability NAMES excepted); the tenant half reaches none of them, app/crm/page.tsx still reaches the
 *    tenant run and none of them, and the two tenant doors call runTenantUnderApprovalTier. Driven: the tenant run handed a
 *    platform path refuses and never runs the act. Positive controls: a synthetic mixed tiers module's dynamic edge to a staff
 *    gate is followed; on the real tree the platform half and the provider-test route do reach the staff evidence door.
 *    ABSENT AT BASE (the D22 module is wave 157's).
 *
 * RED AT BASE (WAVE156L_ROOT=<the tree before this lane>): §A both budget rules, §B the moved-symbol checks (no ledger
 * module), §C (no ledger module to load), §D (the tech-stack client reached lib/supabase/service.ts).
 *
 * BLIND SPOTS (published): the walker's own (computed specifiers, package `exports`, tsconfig paths beyond @/* and
 * @/components/*; a first-party LOWER bound, not webpack's count). §B reads `export` statements by pattern: `export =`,
 * namespace merging and declaration-merged names are not modelled (a name it cannot resolve is reported, never assumed).
 * §D's secret test is a NAME test on process.env reads: a secret read through a computed key, a config object or a
 * package is invisible; NEXT_PUBLIC_* names are public by definition. §E: a computed specifier (`import(x)`) is invisible;
 * `next/dynamic(() => import(…), { ssr: false })` is followed like any dynamic import (webpack bundles it for the client
 * either way); packages in node_modules that themselves need Node are not walked (first-party modules only) — CI's next
 * build remains the final word for those. Without WAVE156L_BASE the before/after comparison is
 * printed as not run — the absolute budget rules still run.
 *
 * Run: npx tsx scripts/wave156-l-guard.ts   (WAVE156L_ROOT=<tree> to judge another checkout; WAVE156L_BASE=<tree> to compare)
 */
import { registerHooks, builtinModules } from "node:module"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { pathToFileURL } from "node:url"
import { makeWalker, appEntries, tryFile } from "./app-import-graph"
import { stripComments, blankComments, blankStrings } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const WT = process.cwd()
const ROOT = process.env.WAVE156L_ROOT || WT
const BASE = process.env.WAVE156L_BASE || ""
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const read = (root: string, f: string) => { const p = path.join(root, f); return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "" }
const code = (root: string, f: string) => stripComments(read(root, f))
const rel = (root: string, p: string) => path.relative(root, p)

/** The app side of test:proxy-graph-budget, measured with the one walker. */
function measure(root: string) {
  const w = makeWalker(root)
  const entries = appEntries(root)
  const union = new Set<string>()
  const ranked = entries.map((e) => { const s = w.reach(e).seen; for (const m of s) union.add(m); return { entry: rel(root, e), count: s.size } })
    .sort((a, b) => b.count - a.count)
  return { w, entries, ranked, union }
}
function budgets(root: string): { entry: number | null; union: number | null } {
  const src = code(root, "scripts/proxy-graph-budget-guard.ts")
  const e = /const\s+APP_ENTRY_GRAPH_BUDGET\s*=\s*(\d+)/.exec(src), u = /const\s+APP_UNION_GRAPH_BUDGET\s*=\s*(\d+)/.exec(src)
  return { entry: e ? Number(e[1]) : null, union: u ? Number(u[1]) : null }
}
function fixture(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "w156l-"))
  for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), body) }
  return dir
}

// ── §B machinery: who exports what ───────────────────────────────────────────
type ExportInfo = { local: Set<string>; named: Map<string, { from: string; orig: string }>; stars: string[] }
function exportsOf(root: string, file: string, cache: Map<string, ExportInfo>): ExportInfo {
  const hit = cache.get(file); if (hit) return hit
  const info: ExportInfo = { local: new Set(), named: new Map(), stars: [] }
  cache.set(file, info)
  if (file.endsWith(".json")) { info.local.add("default"); return info }
  const src = blankComments(fs.readFileSync(file, "utf8"))
  const res = (spec: string) => resolveSpec(root, spec, file)
  // Each pattern starts a line by LOOKING BEHIND at its newline, never by consuming it. A local `export { a }` takes the
  // whitespace after it (blanked comments included) as it looks for an optional `from`, and that ran through the next line's
  // newline. The next `export { … } from` then had no line start left to match, and every name it re-exports read as dangling.
  // lib/assets/screenshot-capture.ts is the case that showed it (round Y, 2026-12-11). Control in §B.
  for (const m of src.matchAll(/(?:^|(?<=\n))[ \t]*export\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(function\*?|const|let|var|class|enum|interface|type|namespace)\s+([A-Za-z_$][\w$]*)/g)) info.local.add(m[2])
  for (const m of src.matchAll(/(?:^|(?<=\n))[ \t]*export\s+(?:const|let|var)\s+\{([^}]*)\}\s*=/g)) for (const p of m[1].split(",")) { const n = p.split(":").pop()!.trim(); if (n) info.local.add(n) }
  if (/(?:^|(?<=\n))[ \t]*export\s+default\b/.test(src)) info.local.add("default")
  for (const m of src.matchAll(/(?:^|(?<=\n))[ \t]*export\s+(?:type\s+)?\{([^}]*)\}\s*(from\s*["']([^"']+)["'])?/g)) {
    for (const p of m[1].split(",")) {
      const t = p.trim().replace(/^type\s+/, ""); if (!t) continue
      const [orig, alias] = t.split(/\s+as\s+/).map((s) => s.trim())
      if (m[3]) { const r = res(m[3]); if (r) info.named.set(alias ?? orig, { from: r, orig }) }
      else info.local.add(alias ?? orig)
    }
  }
  for (const m of src.matchAll(/(?:^|(?<=\n))[ \t]*export\s+\*\s+from\s*["']([^"']+)["']/g)) { const r = res(m[1]); if (r) info.stars.push(r) }
  for (const m of src.matchAll(/(?:^|(?<=\n))[ \t]*export\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from/g)) info.local.add(m[1])
  return info
}
function resolveSpec(root: string, spec: string, from: string): string | null {
  if (spec.startsWith("./") || spec.startsWith("../")) return tryFile(path.resolve(path.dirname(from), spec))
  if (spec.startsWith("@/components/")) return tryFile(path.join(root, "app/components", spec.slice(13))) ?? tryFile(path.join(root, spec.slice(2)))
  if (spec.startsWith("@/")) return tryFile(path.join(root, spec.slice(2)))
  return null
}
function exportsName(root: string, file: string, name: string, cache: Map<string, ExportInfo>, depth = 0): boolean {
  if (depth > 12) return false
  const e = exportsOf(root, file, cache)
  if (e.local.has(name)) return true
  const n = e.named.get(name)
  if (n) return exportsName(root, n.from, n.orig, cache, depth + 1)
  return e.stars.some((s) => exportsName(root, s, name, cache, depth + 1))
}
/** Every VALUE name of every static first-party brace import in `files` that its target does not export. */
function danglingImports(root: string, files: Iterable<string>): string[] {
  const cache = new Map<string, ExportInfo>(); const out: string[] = []
  for (const f of files) {
    if (f.endsWith(".json")) continue
    const src = blankComments(fs.readFileSync(f, "utf8"))
    for (const m of src.matchAll(/(?:^|[;\n}])[ \t]*import\s+(type\s+)?(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
      if (m[1]) continue
      const target = resolveSpec(root, m[3], f); if (!target) continue
      for (const p of m[2].split(",")) {
        const t = p.trim(); if (!t || t.startsWith("type ")) continue
        const name = t.split(/\s+as\s+/)[0].trim()
        if (!exportsName(root, target, name, cache)) out.push(`${rel(root, f)} imports ${name} from ${rel(root, target)}`)
      }
    }
  }
  return out
}

// ── §D machinery: client graphs and secret readers ───────────────────────────
const SECRET_READ = /process\.env(?:\.|\[\s*["'`])([A-Z0-9_]+)/g
const isSecretName = (n: string) => !n.startsWith("NEXT_PUBLIC_") && /SERVICE_ROLE|SECRET|PRIVATE|API_KEY|TOKEN|PASSWORD/.test(n)
function secretReads(file: string): string[] {
  if (!/\.(tsx?|jsx?|mjs|cjs)$/.test(file)) return []
  const src = blankStrings(stripComments(fs.readFileSync(file, "utf8")))
  return [...new Set([...src.matchAll(SECRET_READ)].map((m) => m[1]).filter(isSecretName))]
}
const directive = (file: string, d: string) => /\.(tsx?|jsx?)$/.test(file) && new RegExp(`^\\s*["']${d}["']`).test(stripComments(fs.readFileSync(file, "utf8")).trimStart().slice(0, 40))
function clientSecretPaths(root: string, clients: string[]): string[] {
  const w = makeWalker(root, { stopAt: (f) => directive(f, "use server") })
  const readerCache = new Map<string, string[]>()
  const out: string[] = []
  for (const c of clients) {
    const { seen, parent } = w.reach(c)
    for (const m of seen) {
      let r = readerCache.get(m); if (!r) { r = secretReads(m); readerCache.set(m, r) }
      if (!r.length) continue
      const chain: string[] = []; let cur: string | undefined = m
      while (cur) { chain.push(rel(root, cur)); cur = parent.get(cur) }
      out.push(`${chain.reverse().join(" → ")} [reads ${r.join(", ")}]`)
    }
  }
  return out
}

// ── §E machinery: modules the browser bundle cannot compile ─────────────────
// Node's own builtin list (never retyped) and Next's client fallback list, READ from the installed next's webpack config
// (the keys of the `fallbackNodePolyfills === false ? { … }` object): a bare builtin on that list compiles in the browser to
// a polyfill (it does not break the build, but it is not the Node module the code was written for); any other bare builtin
// has no client resolution, and a `node:` specifier is an UnhandledSchemeError in every case.
const BUILTINS = new Set(builtinModules.filter((n) => !n.startsWith("_")))
function nextClientPolyfills(root: string): Set<string> {
  const p = path.join(root, "node_modules/next/dist/build/webpack-config.js")
  const src = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : ""
  const m = /fallbackNodePolyfills\s*===\s*false\s*\?\s*\{([^}]*)\}/.exec(src)
  return new Set(m ? [...m[1].matchAll(/([A-Za-z_]+)\s*:/g)].map((x) => x[1]) : [])
}
type Bad = { spec: string; kind: "node-scheme" | "server-only" | "builtin-unresolvable" | "builtin-polyfilled" }
function browserBlockers(spec: string, polyfilled: Set<string>): Bad | null {
  if (spec.startsWith("node:")) return { spec, kind: "node-scheme" }
  if (spec === "server-only") return { spec, kind: "server-only" }
  const base = spec.split("/")[0]
  if (BUILTINS.has(spec) || BUILTINS.has(base)) return { spec, kind: polyfilled.has(base) && spec === base ? "builtin-polyfilled" : "builtin-unresolvable" }
  return null
}
function clientBrowserBlockers(root: string, clients: string[], polyfilled: Set<string>): Map<string, { bads: Bad[]; chains: string[] }> {
  const w = makeWalker(root, { stopAt: (f) => directive(f, "use server") })
  const badCache = new Map<string, Bad[]>()
  const out = new Map<string, { bads: Bad[]; chains: string[] }>()
  for (const c of clients) {
    const { seen, parent } = w.reach(c)
    for (const m of seen) {
      let b = badCache.get(m)
      if (!b) { b = w.specifiers(m).map((s) => browserBlockers(s, polyfilled)).filter((x): x is Bad => !!x); badCache.set(m, b) }
      if (!b.length) continue
      const chain: string[] = []; let cur: string | undefined = m
      while (cur) { chain.push(rel(root, cur)); cur = parent.get(cur) }
      const key = rel(root, m)
      const e = out.get(key) ?? { bads: b, chains: [] }
      e.chains.push(chain.reverse().join(" → "))
      out.set(key, e)
    }
  }
  return out
}

async function main() {
  console.log(`wave156-l-guard: ROOT=${ROOT}${BASE ? ` BASE=${BASE}` : ""}`)

  section("§A · the budget's own counter")
  {
    const dir = fixture({
      "app/page.tsx": `import { ONE } from "../lib/barrel"\nexport default function P() { return ONE }\n`,
      "app/direct/page.tsx": `import { ONE } from "../../lib/one"\nexport default function P() { return ONE }\n`,
      "lib/barrel.ts": `export { ONE } from "./one"\nexport { TWO } from "./two"\nexport * from "./three"\n`,
      "lib/one.ts": `export const ONE = 1\n`, "lib/two.ts": `export const TWO = 2\n`, "lib/three.ts": `export const THREE = 3\n`,
    })
    try {
      const m = measure(dir)
      const viaBarrel = m.ranked.find((r) => r.entry === "app/page.tsx")?.count, direct = m.ranked.find((r) => r.entry === "app/direct/page.tsx")?.count
      check(`POSITIVE CONTROL: one constant named through a barrel reaches every sibling (${viaBarrel} modules); named from its defining module it reaches ${direct}`,
        viaBarrel === 5 && direct === 2, { viaBarrel, direct })
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
  const b = budgets(ROOT)
  check("the budgets are read from scripts/proxy-graph-budget-guard.ts (never retyped here)", b.entry !== null && b.union !== null, b)
  const now = measure(ROOT)
  check("the walker finds app entries and a real graph (heaviest > 100 modules)", now.entries.length > 0 && (now.ranked[0]?.count ?? 0) > 100, { entries: now.entries.length })
  console.log(`  · ${now.entries.length} entries; union ${now.union.size}; heaviest: ${now.ranked.slice(0, 5).map((r) => `${r.entry}=${r.count}`).join(", ")}`)
  check(`RULE: the heaviest app entry ≤ ${b.entry}`, b.entry !== null && now.ranked[0].count <= b.entry, now.ranked[0])
  check(`RULE: the union of all app entries ≤ ${b.union}`, b.union !== null && now.union.size <= b.union, now.union.size)
  if (BASE && fs.existsSync(path.join(BASE, "app"))) {
    const before = measure(BASE)
    console.log(`  · BASE: union ${before.union.size}; heaviest: ${before.ranked.slice(0, 5).map((r) => `${r.entry}=${r.count}`).join(", ")}`)
    for (const r of before.ranked.slice(0, 5)) {
      const after = now.ranked.find((x) => x.entry === r.entry)?.count ?? 0
      check(`BEFORE/AFTER: ${r.entry} ${r.count} → ${after} (lower)`, after > 0 && after < r.count, { before: r.count, after })
    }
    check(`BEFORE/AFTER: union ${before.union.size} → ${now.union.size} (lower)`, now.union.size < before.union.size)
  } else console.log("  · before/after comparison NOT RUN (set WAVE156L_BASE=<the tree before this lane>) — the absolute rules above still ran")

  section("§B · every imported name still has an exporter; the moved symbols")
  {
    const dir = fixture({
      "app/page.tsx": `import { ONE, GONE } from "../lib/barrel"\nimport { DEEP, NEXT, LOCAL } from "../lib/barrel"\nexport default function P() { return ONE }\n`,
      "lib/barrel.ts": `export { ONE } from "./one"\nexport * from "./deep"\nexport { LOCAL } // a local re-export, then a comment line\n\n// ── the next block ──\nexport {\n  NEXT,\n} from "./one"\nconst LOCAL = 1\n`,
      "lib/one.ts": `export const ONE = 1\nexport const NEXT = 2\n`, "lib/deep.ts": `export * from "./deeper"\n`, "lib/deeper.ts": `export function DEEP() { return 1 }\n`,
    })
    try {
      const d = danglingImports(dir, [path.join(dir, "app/page.tsx")])
      check("POSITIVE CONTROL: a planted dangling import (GONE) is found", d.some((x) => /imports GONE from lib\/barrel\.ts/.test(x)), d)
      check("CONTROL: a name exported only through an `export *` chain (DEEP) and a named re-export (ONE) resolve", !d.some((x) => /imports (DEEP|ONE) /.test(x)), d)
      check("CONTROL: a named re-export block that follows a local `export { … }` and a comment line (NEXT) resolves, and so does the local one (LOCAL)", !d.some((x) => /imports (NEXT|LOCAL) /.test(x)), d)
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
  const dangling = danglingImports(ROOT, now.union)
  check(`every static first-party value import in the ${now.union.size} modules the app reaches names an exported binding`, dangling.length === 0, dangling.slice(0, 8))

  const NET = "lib/intelligence/reaper-net.ts", LEDGER = "lib/intelligence/reaper-runs-ledger.ts"
  const netSrc = code(ROOT, NET), ledgerSrc = code(ROOT, LEDGER)
  const moved = new Set<string>()
  for (const m of netSrc.matchAll(/(?:import|export)\s*\{([^}]*)\}\s*from\s*["']\.\/reaper-runs-ledger["']/g)) for (const n of m[1].split(",")) { const t = n.trim(); if (t && !t.startsWith("type ")) moved.add(t) }
  check("the registry names the symbols it moved: it re-exports each from ./reaper-runs-ledger", moved.size >= 2 && [...moved].every((n) => new RegExp(`export\\s*\\{[^}]*\\b${n}\\b`).test(netSrc)), [...moved])
  for (const n of moved) {
    check(`${n}: DEFINED in ${LEDGER} and NOT in ${NET} (one definition)`, new RegExp(`export\\s+async\\s+function\\s+${n}\\b`).test(ledgerSrc) && !new RegExp(`function\\s+${n}\\b`).test(netSrc))
  }
  const ledgerOnly: string[] = []
  for (const f of now.union) {
    if (rel(ROOT, f) === NET || !/\.(tsx?)$/.test(f)) continue
    const s = blankComments(fs.readFileSync(f, "utf8"))
    for (const m of s.matchAll(/\{([^}]*)\}\s*(?:from\s*|=\s*await\s+import\(\s*)["']@\/lib\/intelligence\/reaper-net["']/g)) {
      const names = m[1].split(",").map((x) => x.trim().replace(/^type\s+/, "").split(/\s+as\s+|:/)[0].trim()).filter(Boolean)
      if (names.length && moved.size && names.every((x) => moved.has(x) || x === "ManagerReaperActivity")) ledgerOnly.push(rel(ROOT, f))
    }
  }
  check("no module imports ONLY ledger names from the reaper REGISTRY (the cut edge stays cut)", moved.size > 0 && ledgerOnly.length === 0, ledgerOnly)

  section("§C · the moved ledger, driven")
  {
    const G = globalThis as any
    G.__W156L = { svcCalls: 0 }
    const realUrl = (p: string) => pathToFileURL(path.join(ROOT, p)).href
    const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
    const REPLACE: Record<string, string> = {
      "lib/supabase/service.ts": "export function createServiceClient(){ globalThis.__W156L.svcCalls++; return globalThis.__W156L.mem }",
    }
    const aliasPath = (r: string) => { for (const c of [r, `${r}.ts`, `${r}.tsx`, `${r}/index.ts`, `${r}/index.tsx`]) { const p = path.join(ROOT, c); if (fs.existsSync(p) && !fs.statSync(p).isDirectory()) return p } return null }
    registerHooks({
      resolve(spec: string, ctx: any, next: any) {
        if (spec === "server-only") return { url: dataUrl("export {}"), shortCircuit: true }
        const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
        const r = a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
        const p = String(r.url ?? "").split("?")[0]
        const rep = Object.keys(REPLACE).find((k) => p === realUrl(k))
        return rep ? { url: dataUrl(REPLACE[rep]), shortCircuit: true } : r
      },
    })
    let net: any = null, ledger: any = null, loadErr = ""
    try { ledger = await import(realUrl(LEDGER)); net = await import(realUrl(NET)) } catch (e) { loadErr = e instanceof Error ? e.message.slice(0, 200) : String(e) }
    check("the real ledger and registry modules of ROOT load", !!ledger && !!net, loadErr)
    if (ledger && net) {
      check("ONE binding: the registry's recordReaperRun / loadRecentReaperActivity ARE the ledger's functions",
        net.recordReaperRun === ledger.recordReaperRun && net.loadRecentReaperActivity === ledger.loadRecentReaperActivity && typeof ledger.recordReaperRun === "function")
      const old = new Date(Date.now() - 48 * 3600_000).toISOString()
      const mem = memSupabase({ reaper_runs: [
        { brokerage_id: "b-1", domain: "stale_domain", manager: "deal_coordinator", scanned: 99, escalated: 9, reaped: 9, ran_at: old },
        { brokerage_id: "b-2", domain: "closing_overdue", manager: "deal_coordinator", scanned: 7, escalated: 7, reaped: 7, ran_at: new Date().toISOString() },
      ] as Row[] })
      G.__W156L.mem = mem
      await net.recordReaperRun({ brokerageId: "b-1", domain: "closing_overdue", manager: "deal_coordinator", scanned: 5, escalated: 2, reaped: 0, detail: "C24" })
      await ledger.recordReaperRun({ brokerageId: "b-1", domain: "stranded_offers", manager: "deal_coordinator", scanned: 3, escalated: 1, reaped: 0 }, mem)
      const ins = mem.writes.filter((w) => w.table === "reaper_runs" && w.op === "insert")
      check("recordReaperRun writes exactly the row it always wrote (tenant, domain, manager, counts, detail) — once per call",
        ins.length === 2 && ins[0].payload.brokerage_id === "b-1" && ins[0].payload.domain === "closing_overdue" && ins[0].payload.manager === "deal_coordinator"
          && ins[0].payload.scanned === 5 && ins[0].payload.escalated === 2 && ins[0].payload.reaped === 0 && ins[0].payload.detail === "C24" && ins[1].payload.detail === null,
        ins.map((w) => w.payload))
      check("without an injected client it asks the service client once (the default path is unchanged)", G.__W156L.svcCalls === 1, G.__W156L.svcCalls)
      for (const r of mem.tables.reaper_runs) r.ran_at ??= new Date().toISOString()
      const act = await ledger.loadRecentReaperActivity("b-1", 24, mem)
      const dc = act.deal_coordinator
      check("loadRecentReaperActivity aggregates the tenant's window per manager — not another tenant's rows, not rows outside the window",
        !!dc && dc.scanned === 8 && dc.escalated === 3 && dc.reaped === 0 && dc.domains.length === 2 && !dc.domains.includes("stale_domain") && Object.keys(act).length === 1, act)
    }
  }

  section("§D · no client component reaches a server-secret reader")
  {
    const dir = fixture({
      "app/c/page.tsx": `"use client"\nimport { x } from "../../lib/plain"\nexport default function P() { return x }\n`,
      "app/s/page.tsx": `"use client"\nimport { act } from "../../lib/act"\nexport default function P() { return act }\n`,
      "lib/plain.ts": `import { k } from "./reader"\nexport const x = k\n`,
      "lib/act.ts": `"use server"\nimport { k } from "./reader2"\nexport async function act() { return k }\n`,
      "lib/reader.ts": `// process.env.COMMENT_SECRET is prose\nexport const k = process.env.FIXTURE_SECRET_KEY ?? "" + "process.env.STRING_SECRET"\n`,
      "lib/reader2.ts": `export const k = process.env.FIXTURE_SERVICE_ROLE_KEY\n`,
    })
    try {
      const found = clientSecretPaths(dir, [path.join(dir, "app/c/page.tsx"), path.join(dir, "app/s/page.tsx")])
      check("POSITIVE CONTROL: client → lib → a module reading process.env.FIXTURE_SECRET_KEY is found (and only the real read, not prose or a string)",
        found.length === 1 && /app\/c\/page\.tsx → lib\/plain\.ts → lib\/reader\.ts \[reads FIXTURE_SECRET_KEY\]/.test(found[0]), found)
      check("CONTROL: the same read behind a \"use server\" module is not a client edge", !found.some((x) => x.includes("reader2")), found)
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
  const clients = [...now.union].filter((f) => directive(f, "use client"))
  check("the census finds the app's client components", clients.length > 100, clients.length)
  const leaks = clientSecretPaths(ROOT, clients)
  console.log(`  · ${clients.length} "use client" modules walked (stopping at "use server"); ${leaks.length} path(s) to a secret reader`)
  check("no client component's graph reaches a module that reads a server secret", leaks.length === 0, leaks.slice(0, 5))

  section("§E · no client component reaches a module the browser bundle cannot compile")
  const polyfilled = nextClientPolyfills(ROOT)
  check("Next's client polyfill list is read from the installed next (webpack-config.js), never retyped", polyfilled.has("zlib") && polyfilled.size > 5, [...polyfilled])
  check("Node's builtin list comes from node:module builtinModules (fs, crypto, child_process are on it)", BUILTINS.has("fs") && BUILTINS.has("crypto") && BUILTINS.has("child_process"))
  {
    const dir = fixture({
      "app/c/page.tsx": `"use client"\nimport { x } from "../../lib/plain"\nimport type { T } from "../../lib/typed-fs"\nimport { type U } from "../../lib/typed-fs2"\nexport default function P() { return x }\n`,
      "app/s/page.tsx": `"use client"\nimport { act } from "../../lib/act"\nexport default function P() { return act }\n`,
      "lib/plain.ts": `// await import("node:fs") in a comment is prose\nexport const x = "await import(\\"node:os\\")"\nexport async function sum() { const { createHash } = await import("node:crypto"); return createHash("sha256") }\n`,
      "lib/act.ts": `"use server"\nimport { readFileSync } from "node:fs"\nexport async function act() { return String(readFileSync) }\n`,
      "lib/typed-fs.ts": `import { readFileSync } from "node:fs"\nexport type T = typeof readFileSync\n`,
      "lib/typed-fs2.ts": `import * as fs from "fs"\nexport type U = typeof fs\n`,
    })
    try {
      const found = clientBrowserBlockers(dir, [path.join(dir, "app/c/page.tsx"), path.join(dir, "app/s/page.tsx")], polyfilled)
      const hit = found.get("lib/plain.ts")
      check("POSITIVE CONTROL: client → lib → `await import(\"node:crypto\")` is found (and a `node:` inside a comment or a string is not)",
        !!hit && hit.bads.length === 1 && hit.bads[0].spec === "node:crypto" && hit.chains[0] === "app/c/page.tsx → lib/plain.ts", [...found.entries()])
      check("CONTROL: the same import behind a \"use server\" module is not a client edge", !found.has("lib/act.ts"), [...found.keys()])
      check("CONTROL: a TYPE-ONLY import (`import type` / an all-`type` brace list — erased by the compiler) of a module that uses node:fs / fs is not followed",
        !found.has("lib/typed-fs.ts") && !found.has("lib/typed-fs2.ts"), [...found.keys()])
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
  const blockers = clientBrowserBlockers(ROOT, clients, polyfilled)
  const breaking = [...blockers.entries()].filter(([, v]) => v.bads.some((b) => b.kind !== "builtin-polyfilled"))
  const polyHits = [...blockers.entries()].filter(([, v]) => v.bads.every((b) => b.kind === "builtin-polyfilled"))
  console.log(`  · ${clients.length} "use client" modules walked (static + dynamic, stopping at "use server"); ${blockers.size} offending module(s) reachable`)
  for (const [mod, v] of blockers) {
    console.log(`    ${mod} :: ${v.bads.map((b) => `${b.spec} [${b.kind}]`).join(", ")} — reached from ${v.chains.length} client module(s):`)
    for (const c of v.chains) console.log(`        ${c}`)
  }
  check("no client graph reaches a `node:` import, \"server-only\", or a builtin with no client resolution (each is a next build failure)", breaking.length === 0, breaking.map(([m, v]) => `${m} :: ${v.bads.map((b) => b.spec).join(",")}`))
  check("no client graph reaches a bare builtin that Next silently replaces with a browser polyfill", polyHits.length === 0, polyHits.map(([m, v]) => `${m} :: ${v.bads.map((b) => b.spec).join(",")}`))

  section("§F (wave 157, lane 157P) · a tenant act's approval run reaches no platform staff module")
  {
    // POSITIVE CONTROL: a tenant module importing a MIXED tiers module that dynamically imports a staff gate reaches the gate (the
    // walker follows dynamic edges); the same tenant module importing the TENANT-only half does not.
    const dir = fixture({
      "app/mixed/page.tsx": `import { run } from "../../lib/tiers-mixed"\nexport default function P() { return run }\n`,
      "app/split/page.tsx": `import { runTenant } from "../../lib/tiers"\nexport default function P() { return runTenant }\n`,
      "lib/tiers-mixed.ts": `export async function run() { return (await import("./platform/staff-gate")).record() }\n`,
      "lib/tiers.ts": `export async function runTenant() { return 1 }\n`,
      "lib/platform/staff-gate.ts": `export function record() { return 1 }\n`,
    })
    try {
      const w = makeWalker(dir)
      const mixed = [...w.reach(path.join(dir, "app/mixed/page.tsx")).seen].map((p) => rel(dir, p))
      const split = [...w.reach(path.join(dir, "app/split/page.tsx")).seen].map((p) => rel(dir, p))
      check("POSITIVE CONTROL: a tenant page through a mixed tiers module reaches the staff gate (dynamic edge); through the tenant-only half it does not",
        mixed.includes("lib/platform/staff-gate.ts") && !split.includes("lib/platform/staff-gate.ts"), { mixed, split })
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
  {
    const w = makeWalker(ROOT)
    const TIERS = "lib/kernel/approval-tiers.ts", PLATFORM = "lib/platform/approval-tiers-platform.ts"
    const tiers = tryFile(path.join(ROOT, TIERS)), plat = tryFile(path.join(ROOT, PLATFORM))
    check(`the tenant half (${TIERS}) and the platform half (${PLATFORM}) both exist`, !!tiers && !!plat, { tiers: !!tiers, plat: !!plat })
    if (tiers && plat) {
      // THE PLATFORM STAFF MODULES, derived (never retyped): the platform half itself, the lib/platform/ modules it imports, and the
      // lib/platform/ modules THOSE import (two hops — the staff evidence door, the capability gate and its override layer). The
      // roster of capability NAMES is excepted (a vocabulary the tenant table names its authorities with). Not the transitive
      // closure: through the action ledger the platform half also reaches the shared kernel core, which every page reaches anyway.
      // The capability gate lives in lib/auth/platform-guard.ts (wave 159 QZ, lane QP: lib/platform/require-capability.ts merged
      // onto it and was deleted), so a hop follows it too. lib/platform/impersonation.ts is excepted like the roster: it is the
      // act-as session reader that tenant requests consult (809 app entries reached it at base), not a staff-only module.
      const hop = (f: string) => w.edges(f).filter((t) => (rel(ROOT, t).startsWith("lib/platform/") || rel(ROOT, t) === "lib/auth/platform-guard.ts")
        && !t.endsWith("platform-staff-roster.ts") && !t.endsWith("lib/platform/impersonation.ts"))
      const staff = new Set([plat, ...hop(plat), ...hop(plat).flatMap(hop)].map((p) => rel(ROOT, p)))
      check("POSITIVE CONTROL (real tree): the platform half reaches the platform evidence door and the capability gate (the derived set is not empty)",
        staff.has("lib/platform/platform-evidence.ts") && staff.has("lib/auth/platform-guard.ts") && staff.has("lib/platform/capability-overrides.ts"), [...staff])
      const fromTiers = [...w.reach(tiers).seen].map((p) => rel(ROOT, p)).filter((m) => staff.has(m))
      check(`the tenant half reaches none of the ${staff.size} platform staff modules`, fromTiers.length === 0, fromTiers)
      const crm = tryFile(path.join(ROOT, "app/crm/page.tsx"))
      const crmSeen = crm ? new Set([...w.reach(crm).seen].map((p) => rel(ROOT, p))) : new Set<string>()
      check("app/crm/page.tsx still reaches the tenant approval run (the door is there) and reaches no platform staff module through it",
        crmSeen.has(TIERS) && [...staff].every((m) => !crmSeen.has(m)), [...staff].filter((m) => crmSeen.has(m)))
      const probe = tryFile(path.join(ROOT, "app/api/admin/system/providers/test/route.ts"))
      check("POSITIVE CONTROL: a platform door (the provider-test route) does reach the platform evidence door through the platform half",
        !!probe && [...w.reach(probe).seen].some((p) => rel(ROOT, p) === "lib/platform/platform-evidence.ts"))
      const tenantCallers = ["app/actions/communications.ts", "app/actions/admin/manager-evals.ts"]
      const wrong = tenantCallers.filter((f) => !/runTenantUnderApprovalTier\(/.test(code(ROOT, f)) || !/import\(\s*["']@\/lib\/kernel\/approval-tiers["']\s*\)/.test(code(ROOT, f)))
      check("the two tenant doors run their act through runTenantUnderApprovalTier from lib/kernel/approval-tiers.ts (stripped source)", wrong.length === 0, wrong)
      const T = await import(pathToFileURL(tiers).href)
      const platformPath = Object.keys(T.D22_APPROVAL_PATHS ?? {}).find((k) => T.D22_APPROVAL_PATHS[k].scope === "platform")
      let ran = 0
      const r = platformPath ? await T.runTenantUnderApprovalTier({ path: platformPath, initiator: { kind: "session_user", userId: "u", verifiedBy: "g", capability: null, access: null }, scope: { brokerageId: null }, subject: { type: "x", id: null }, now: new Date() }, async () => { ran++; return 1 }) : null
      check("DRIVEN, FAIL CLOSED: the tenant run handed a platform path refuses (not_a_tenant_path) and never runs the act",
        !!platformPath && r?.ok === false && r?.decision?.reason === "not_a_tenant_path" && ran === 0, { platformPath, ok: r?.ok, reason: r?.decision?.reason, ran })
    }
  }

  console.log(`\n RESULT: ${passed} passed, ${failed} failed`)
  if (failed) { for (const f of fails) console.log(`   ✗ ${f}`); process.exit(1) }
}

main().catch((e) => { console.error(e); process.exit(1) })
