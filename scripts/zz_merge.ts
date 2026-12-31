// one-off codemod: merge single-importer module B into its importer A. Run from the worktree root as scripts/zz_merge.ts
import * as fs from "node:fs"
import * as path from "node:path"
import { execSync } from "node:child_process"
import ts from "typescript"
import { makeWalker, appEntries, tryFile } from "./app-import-graph"

const R = process.cwd()
const rows: any[] = JSON.parse(fs.readFileSync("../../r4/ok.json", "utf8"))
const want = Number(process.argv[2] ?? 100)
const skipFile = "../../r4/skip.json"
const skip: string[] = fs.existsSync(skipFile) ? JSON.parse(fs.readFileSync(skipFile, "utf8")) : []
const scripts = execSync("git ls-files scripts e2e", { encoding: "utf8" }).split("\n").filter((f) => f && fs.existsSync(f))
const scriptText = new Map(scripts.map((f) => [f, fs.readFileSync(f, "utf8")]))

const parse = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
const resolve = (spec: string, from: string) => spec.startsWith(".") ? tryFile(path.resolve(path.dirname(from), spec)) : spec.startsWith("@/components/") ? tryFile(path.join(R, "app/components", spec.slice(13))) ?? tryFile(path.join(R, spec.slice(2))) : spec.startsWith("@/") ? tryFile(path.join(R, spec.slice(2))) : null
const key = (spec: string, from: string) => resolve(spec, from) ?? spec

interface Bind { name: string; imported: string; mod: string; type: boolean; node: ts.ImportDeclaration }
function info(sf: ts.SourceFile, abs: string) {
  const binds: Bind[] = [], decls = new Map<string, ts.Statement>(), imports: ts.ImportDeclaration[] = [], bad: string[] = []
  const declare = (n: ts.BindingName | ts.Identifier, st: ts.Statement) => { if (ts.isIdentifier(n)) decls.set(n.text, st); else for (const e of n.elements) if (ts.isBindingElement(e)) declare(e.name, st) }
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st)) {
      imports.push(st); const mod = key((st.moduleSpecifier as ts.StringLiteral).text, abs); const c = st.importClause
      if (!c) continue
      if (c.name) binds.push({ name: c.name.text, imported: "default", mod, type: c.isTypeOnly, node: st })
      if (c.namedBindings) {
        if (ts.isNamespaceImport(c.namedBindings)) binds.push({ name: c.namedBindings.name.text, imported: "*", mod, type: c.isTypeOnly, node: st })
        else for (const e of c.namedBindings.elements) binds.push({ name: e.name.text, imported: (e.propertyName ?? e.name).text, mod, type: c.isTypeOnly || e.isTypeOnly, node: st })
      }
    } else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) declare(d.name, st)
    else if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) { if (st.name) declare(st.name as ts.Identifier, st); else bad.push("anonymous default") }
    else if (ts.isExportDeclaration(st) || ts.isExportAssignment(st)) bad.push("export list")
    else if (ts.isModuleDeclaration(st)) bad.push("module decl")
  }
  return { binds, decls, imports, bad }
}
const directive = (sf: ts.SourceFile) => { const s = sf.statements[0]; return s && ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression) && s.expression.text.startsWith("use ") ? s : null }
const usedIds = (node: ts.Node) => { const out = new Set<string>(); const walk = (n: ts.Node) => { if (ts.isIdentifier(n)) { const p = n.parent; if (!(ts.isPropertyAccessExpression(p) && p.name === n) && !(ts.isPropertyAssignment(p) && p.name === n) && !(ts.isJsxAttribute(p) && p.name === n) && !(ts.isPropertySignature(p) && p.name === n)) out.add(n.text) } ts.forEachChild(n, walk) }; walk(node); return out }

// scripts whose every npm entry runs with the react-server condition may load server-only modules
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8")).scripts as Record<string, string>
const plainOk = new Set(scripts.filter((f) => { const c = Object.values(pkg).filter((v) => v.includes(f)); return c.length > 0 && c.every((v) => v.includes("react-server")) }))
const soMemo = new Map<string, boolean>()
function reachesServerOnly(entry: string): boolean {
  const hit = soMemo.get(entry); if (hit !== undefined) return hit
  const seen = new Set<string>(), queue = [entry]; let found = false
  while (queue.length && !found) {
    const f = queue.pop()!; if (seen.has(f) || !/\.tsx?$/.test(f) || !fs.existsSync(f)) continue; seen.add(f)
    for (const st of parse(f, fs.readFileSync(f, "utf8")).statements) {
      if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier) continue
      if (ts.isImportDeclaration(st) ? st.importClause?.isTypeOnly : st.isTypeOnly) continue
      const spec = (st.moduleSpecifier as ts.StringLiteral).text
      if (spec === "server-only") { found = true; break }
      const to = resolve(spec, f); if (to) queue.push(to)
    }
  }
  soMemo.set(entry, found); return found
}

const lineMaps: Record<string, { into: string; map: Record<number, number> }> = {}
const done: Array<[string, string]> = []
const merged = new Set<string>(), targets = new Map<string, number>()
const why: Record<string, string> = {}

function tryMerge(r: any): boolean {
  const B = path.join(R, r.rel), A = path.join(R, r.arel)
  const no = (w: string) => { why[r.rel] = w; return false }
  if (!fs.existsSync(B) || !fs.existsSync(A)) return no("gone")
  const bt = fs.readFileSync(B, "utf8"), at = fs.readFileSync(A, "utf8")
  const bsf = parse(B, bt), asf = parse(A, at), bi = info(bsf, B), ai = info(asf, A)
  if (bi.bad.length) return no(bi.bad.join())
  if (bi.binds.some((b) => b.mod === A)) return no("cycle")
  const fromB = ai.binds.filter((b) => b.mod === B)
  if (!fromB.length) return no("no static import")
  for (const b of fromB) {
    if (b.imported === "*") return no("namespace import")
    if (b.imported === "default") { const d = bi.decls.get(b.name); const isDef = d && ts.getCombinedModifierFlags(d as any) & ts.ModifierFlags.Default; if (!isDef) return no("default renamed") }
    else if (b.imported !== b.name) return no("alias")
  }
  // a proof that imports B must still be able to load it: never fold it into a module that reaches server-only
  const stemB = r.rel.replace(/\.tsx?$/, "").replace(/\/index$/, "")
  const imported = scripts.some((f) => !plainOk.has(f) && new RegExp("(from\\s*|import\\s*\\(\\s*|require\\s*\\(\\s*)[\"'](@/|(\\.\\./)+)" + stemB.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[\"']").test(scriptText.get(f)!))
  if (imported && reachesServerOnly(A) && !reachesServerOnly(B)) return no("a proof imports it; survivor reaches server-only")
  if (fromB.every((b) => b.type)) return no("type-only edge")
  const aNames = new Set([...ai.decls.keys(), ...ai.binds.filter((b) => b.mod !== B).map((b) => b.name)])
  for (const n of bi.decls.keys()) if (aNames.has(n)) return no("collision " + n)
  for (const b of bi.binds) {
    if (ai.decls.has(b.name)) return no("collision " + b.name)
    const same = ai.binds.find((x) => x.name === b.name && x.mod !== B)
    if (same && (same.mod !== b.mod || same.imported !== b.imported || (same.type && !b.type))) return no("import collision " + b.name)
  }
  const bOwn = new Set([...bi.decls.keys(), ...bi.binds.map((b) => b.name)])
  for (const n of usedIds(bsf)) if (!bOwn.has(n) && aNames.has(n)) return no("capture " + n)

  const special = /(^|\/)(page|layout|route|template|loading|error|not-found|default)\.tsx?$/.test(r.arel)
  const stem = r.rel.replace(/\.tsx?$/, "").replace(/\/index$/, "")
  const refScripts = scripts.filter((f) => scriptText.get(f)!.includes(stem))
  if (special && refScripts.some((f) => /\b(load|import)\w*\(/.test(scriptText.get(f)!) && scriptText.get(f)!.includes("@/" + stem))) return no("special target, loaded by a proof")
  // exports: keep only what a proof names (or what nobody uses at all); a page/route may export nothing extra
  const aUses = new Set(fromB.map((b) => b.name))
  const drop: ts.Modifier[] = []
  for (const [n, st] of bi.decls) {
    const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) ?? [] : []
    const ex = mods.find((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    if (!ex) continue
    const named = refScripts.some((f) => new RegExp("\\b" + n + "\\b").test(scriptText.get(f)!))
    const unusedByA = !aUses.has(n) && !ts.isInterfaceDeclaration(st) && !ts.isTypeAliasDeclaration(st)
    if (named || unusedByA) { if (special) return no("special target needs export " + n); continue }
    drop.push(...mods.filter((m) => m.kind === ts.SyntaxKind.ExportKeyword || m.kind === ts.SyntaxKind.DefaultKeyword))
  }

  // B's body: everything but imports and the directive
  const cuts: Array<[number, number, string]> = []
  const bdir = directive(bsf); if (bdir) cuts.push([bdir.getStart(), bdir.end, ""])
  for (const i of bi.imports) cuts.push([i.getStart(), i.end, ""])
  for (const m of drop) cuts.push([m.getStart(), m.end + 1, ""])
  let body = bt; for (const [s, e, x] of cuts.sort((p, q) => q[0] - p[0])) body = body.slice(0, s) + x + body.slice(e)
  body = body.replace(/\n{3,}/g, "\n\n").trim()

  // B's imports not already in A
  const newImports: string[] = []
  for (const i of bi.imports) {
    let spec = (i.moduleSpecifier as ts.StringLiteral).text
    const mod = key(spec, B)
    if (spec.startsWith(".") && path.dirname(A) !== path.dirname(B)) spec = "@/" + path.relative(R, path.resolve(path.dirname(B), spec))
    const c = i.importClause
    if (!c) { if (!ai.imports.some((x) => !x.importClause && key((x.moduleSpecifier as ts.StringLiteral).text, A) === mod)) newImports.push(`import "${spec}"`); continue }
    const have = (n: string) => ai.binds.some((x) => x.name === n && x.mod !== B)
    const parts: string[] = []
    if (c.name && !have(c.name.text)) parts.push(c.name.text)
    if (c.namedBindings) {
      if (ts.isNamespaceImport(c.namedBindings)) { if (!have(c.namedBindings.name.text)) parts.push("* as " + c.namedBindings.name.text) }
      else { const els = c.namedBindings.elements.filter((e) => !have(e.name.text)).map((e) => e.getText()); if (els.length) parts.push(`{ ${els.join(", ")} }`) }
    }
    if (parts.length) newImports.push(`import ${c.isTypeOnly ? "type " : ""}${parts.join(", ")} from "${spec}"`)
  }

  // A: drop its imports of B, then add B's imports and body after the last import
  let out = at
  const removed = [...new Set(fromB.map((b) => b.node))]
  const lastImport = ai.imports[ai.imports.length - 1]
  const insertAt = lastImport.end
  const tomb = `// TOMBSTONE: ${r.rel} merged here (its one importer); this file is the survivor.`
  const block = `${newImports.length ? "\n" + newImports.join("\n") : ""}\n\n${tomb}\n${body}\n`
  const edits: Array<[number, number, string]> = removed.map((n) => [n.getStart(), n.end + (at[n.end] === "\n" ? 1 : 0), ""] as [number, number, string])
  edits.push([insertAt, insertAt, block])
  for (const [s, e, x] of edits.sort((p, q) => q[0] - p[0] || (q[1] - q[0]) - (p[1] - p[0]))) out = out.slice(0, s) + x + out.slice(e)
  fs.writeFileSync(A, out)

  // line maps (old line -> new line): by exact text, in order
  const outLines = out.split("\n")
  const mapInto = (old: string) => { const m: Record<number, number> = {}; const idx = new Map<string, number[]>(); outLines.forEach((l, i) => { const k = l.replace(/^export (default )?/, ""); (idx.get(k) ?? idx.set(k, []).get(k)!).push(i + 1) }); old.split("\n").forEach((l, i) => { const c = idx.get(l.replace(/^export (default )?/, "")); if (c?.length) m[i + 1] = c.reduce((a, b) => Math.abs(b - (i + 1)) < Math.abs(a - (i + 1)) ? b : a) }); return m }
  const bStart = outLines.findIndex((l) => l === tomb) + 1
  const bm: Record<number, number> = {}; { const bodyLines = body.split("\n"); bt.split("\n").forEach((l, i) => { const k = l.replace(/^export (default )?/, ""); const j = bodyLines.findIndex((x) => x === l || x === k); if (j >= 0 && l.trim()) bm[i + 1] = bStart + j + 1 }) }
  lineMaps[r.rel] = { into: r.arel, map: bm }
  fs.unlinkSync(B)
  return true
}

const concern = (r: any) => { const b = path.dirname(r.rel), a = path.dirname(r.arel); return b === a || b.startsWith(a + "/") || a.startsWith(b + "/") || (a.split("/").length > 2 && b.startsWith(path.dirname(a) + "/")) }
const rank = (r: any) => (r.code.length > 2 ? 100 : r.code.length * 3) + (r.sameDir ? 0 : 2) + (r.lines > 100 ? 1 : 0)
const isTarget = new Set<string>()
for (const r of rows.filter(concern).sort((a, b) => rank(a) - rank(b) || a.lines - b.lines)) {
  if (done.length >= want) break
  if (skip.includes(r.rel) || r.lines > Number(process.argv[3] ?? 120) || merged.has(r.arel) || isTarget.has(r.rel)) continue
  if ((targets.get(r.arel) ?? 0) >= 8) continue
  if (tryMerge(r)) { done.push([r.rel, r.arel]); merged.add(r.rel); isTarget.add(r.arel); targets.set(r.arel, (targets.get(r.arel) ?? 0) + 1) }
}
fs.writeFileSync("../../r4/done.json", JSON.stringify(done))
fs.writeFileSync("../../r4/linemaps.json", JSON.stringify(lineMaps))
fs.writeFileSync("../../r4/why.json", JSON.stringify(why, null, 1))
const w = makeWalker(R); const union = new Set<string>(); for (const e of appEntries(R)) for (const x of w.reach(e).seen) union.add(x)
console.log("merged", done.length, "union", union.size)
