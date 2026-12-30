import { readFileSync } from "node:fs"
import { walkTs, rootRuntimeFiles } from "/tmp/claude-0/s/693151051605/scratchpad/lanes/census/scripts/runtime-roots"
import { findUnfired, toSrc } from "/tmp/claude-0/s/693151051605/scratchpad/lanes/census/scripts/orphan-export-census"
import { relative } from "node:path"
const root=process.cwd(); const m=new Map()
for (const d of ["app","lib","components","hooks","services","constants","types","remotion","workflows"]) for (const p of walkTs(d,[])) if(!p.endsWith(".d.ts")) m.set(p, toSrc(readFileSync(p,"utf8")))
const r=findUnfired(m)
for (const tier of ["closed","open"]) for (const f of r.findings.filter(f=>f.tier===tier).sort((a,b)=>a.union.file.localeCompare(b.union.file)))
 console.log(`${tier} ${f.union.file}:${f.union.line}::${f.union.name} [${f.unfired}] passed=[${f.passed.slice(0,6)}] fn=${[...new Set(f.consumers.map(c=>c.fn+"."+c.field))].slice(0,3)} calls=${[...new Set(f.callSites)].slice(0,3)} dyn=${f.dynamicSites[0]??""}`)
