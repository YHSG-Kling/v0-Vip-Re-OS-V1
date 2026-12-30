import path from "node:path"
import fs from "node:fs"
;(async () => {
  const root = process.cwd()
  const { makeWalker, appEntries } = await import(path.join(root, "scripts/app-import-graph.ts"))
  const { blankComments } = await import(path.join(root, "scripts/strip-comments.ts"))
  const w = makeWalker(root), entries = appEntries(root)
  const union = new Set<string>()
  for (const e of entries) for (const m of w.reach(e).seen) union.add(m as string)
  const R = (p: string) => path.relative(root, p)
  const pure = (f: string) => {
    if (!/\.tsx?$/.test(f)) return false
    let s = blankComments(fs.readFileSync(f, "utf8"))
    if (!/export[^=\n]*from|export \*|export \{/.test(s)) return false
    s = s.replace(/(^|\n)\s*(import|export)\s+(type\s+)?(\*(\s+as\s+\w+)?|\{[^}]*\}|\w+\s*,\s*\{[^}]*\}|\w+)\s*(from\s*["'][^"']+["'])?;?/g, "")
    s = s.replace(/(^|\n)\s*(export\s+)?(type|interface)\s[\s\S]*?(\n\}|\n(?=\S)|$)/g, "\n").replace(/["']use (client|server)["'];?/g, "").replace(/import\s*["']server-only["'];?/g, "")
    return s.trim() === ""
  }
  const rows: any[] = []
  for (const f of union) if (pure(f)) {
    const importers = [...union].filter((u) => w.edges(u).includes(f))
    const only = w.edges(f).filter((t: string) => ![...union].some((u) => u !== f && w.edges(u).includes(t)))
    rows.push({ f: R(f), importers: importers.length, targets: w.edges(f).length, exclusive: only.map(R) })
  }
  rows.sort((a, b) => a.importers - b.importers)
  console.log("pure barrels in union:", rows.length)
  for (const r of rows) console.log(r.importers, r.targets, r.exclusive.length, r.f, r.exclusive.slice(0, 3).join(" "))
})()
