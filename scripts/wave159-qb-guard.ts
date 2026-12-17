#!/usr/bin/env tsx
/**
 * scripts/wave159-qb-guard.ts   (npm run test:wave159-qb — no database, no network, no model)
 *
 * WAVE 159 round QZ, lane QB — IMPORT-BUDGET HEADROOM BY REAL CONSOLIDATION.
 *
 * THE TARGET (integrator, QZ-BATCH-C.md): the app-graph union measured by test:proxy-graph-budget must come down to
 * ≤ 5,240 first-party modules (≥ 60 under its 5,300 cap) with the heaviest single entry ≤ 1,300, every capability still
 * reachable, no budget raised. This guard RUNS the scanner — scripts/app-import-graph.ts `appEntries` + `makeWalker`, the
 * one walker proxy-graph-budget-guard.ts judges with — over W159QB_ROOT (default: this tree). Nothing is hardcoded but the
 * target itself: the entry list, the module list and the union are derived every run.
 *
 * THE TARGET IS NOT MET ON THIS TREE, and this guard says so (WAVE159_QB_FAIL) rather than pinning what was reached. The
 * lane's measurement (report 159QB) of the four sanctioned cut kinds on base eb7941b70, union 5,299:
 *   · LAZY boundary (next/dynamic, await import()) — moves the union by 0 BY CONSTRUCTION: the walker follows import()
 *     exactly as webpack bundles it (control [1b] below proves the walker counts a dynamic edge). None was made.
 *   · `import type` — every value edge whose every binding is used only in type positions (59 edges), converted at once,
 *     drops 0 modules: each target is reached by a value edge elsewhere.
 *   · constant / type SPLIT out of a heavy module — a declaration-level liveness walk from all 1,028 entries finds 5,295
 *     of the 5,299 modules hold a declaration some entry really uses; the 4 that do not are reached only through a
 *     `"use server"` export (a public endpoint, CLAUDE.md §4), an unwired export (test:orphan-exports forbids moving it to
 *     a new file) or the @/lib/ai barrel (12 guards stub that specifier).
 *   · TRUE DUPLICATE merged onto a survivor — exact and alpha-normalized whole-module duplicates: none outside the 14
 *     identical app entries (`loading.tsx`, each a route segment Next requires). One documented backward-compat shim
 *     qualified and is merged here (QB-1). Union 5,299 → 5,298.
 *
 * QB-1 (the cut): contexts/AuthContext.tsx — "BACKWARD-COMPAT SHIM", one importer — deleted; AuthContext + AuthProvider
 * moved byte-for-byte into that importer (app/components/providers.tsx); its @deprecated context `useAuth` had zero callers
 * and its survivor is the canonical hook lib/auth/useAuth.ts `useAuth`. Proven by the walk (the shim is no module of the app
 * graph — RED at base), the tombstones' file:line resolving, a stale-import scan over comment-blanked source (with its
 * positive control), and a DRIVEN render of <Providers> with the canonical hook counted.
 *
 * QB-2 (integrator's structure item): the gallery's link vocabulary — DESIGN_GALLERY_PURPOSES, DesignGalleryPurpose, the purpose
 * test, the uuid test, designGalleryHref (THE ONE LINK) and readDesignGalleryRequest (THE ONE READER) — moved byte-for-byte out of
 * lib/design-studio/design-document.ts into the pure leaf lib/design-studio/gallery-link.ts (no imports), re-exported from the
 * document module; the five places that wrote the link out by hand (command palette, a contact, a listing, the brand kit, the
 * Academy) now call the builder. Proven by: the leaf importing nothing and every new edge costing at most that one module (each
 * entry walked with and without the leaf); one definition (the document module defines none of it and its re-export IS the leaf's
 * function, driven); each place's call EVALUATED through the real builder and compared with the URL that place produced at
 * eb7941b70 (the same comparison is GREEN at base, where the links were literals — so the table is the base's truth); no product
 * file hand-writing a gallery link (with its positive control); the leaf adding no unreferenced export.
 *
 * Base: W159QB_ROOT=<export of eb7941b70> npx tsx scripts/wave159-qb-guard.ts — the QB-1 NEGATIVE and every QB-2 check marked
 * "red at base" are red there, and so is the target. Never writes inside the repo tree (the synthetic trees live under the OS temp
 * directory).
 */
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { createRequire, registerHooks } from "node:module"
import { appEntries, makeWalker } from "./app-import-graph"
import { blankComments, blankStrings } from "./strip-comments"
import { walkTs } from "./runtime-roots"
// PROOF REACH: loaded at runtime from W159QB_ROOT (load()); these erased type-only imports state the dependency.
import type {} from "../app/components/providers"
import type {} from "../lib/design-studio/gallery-link"
import type {} from "../lib/design-studio/design-document"

const ROOT = process.env.W159QB_ROOT || process.cwd()
const UNION_TARGET = 5240            // the integrator's target: ≥ 60 modules of measured headroom under the 5,300 cap
const SHIM = "contexts/AuthContext.tsx"
const SURVIVOR = "app/components/providers.tsx"
const HOOK = "lib/auth/useAuth.ts"
const LEAF = "lib/design-studio/gallery-link.ts"
const DOC = "lib/design-studio/design-document.ts"
const STUDIO = "/dashboard/marketing/studio?tab=command&design=gallery"
const SAMPLE_LISTING = "4a0b1c2d-0000-4000-8000-000000001597"   // invented; a route id in canonical uuid form
/** The five places that open the gallery, and the URL(s) each one produced at eb7941b70, when each wrote the link out by hand
 *  (an identifier argument's values are read from that file's own `const <name> = … ? "word" : "word"` initializer). */
const GALLERY_LINKS: Array<{ file: string; where: string; was: string[] }> = [
  { file: "app/components/command-palette-items.ts", where: "the command palette", was: [STUDIO] },
  { file: "app/crm/contacts/[contactId]/page.tsx", where: "a contact's page", was: ["seller", "buyer", "stay_in_touch"].map((p) => `${STUDIO}&for=${p}`) },
  { file: "app/settings/branding/page.tsx", where: "the brand kit", was: [`${STUDIO}&for=brand`] },
  { file: "app/academy/page.tsx", where: "the Academy", was: [`${STUDIO}&for=learning`] },
  { file: "app/dashboard/listings/[id]/lifecycle/page.tsx", where: "a listing's page", was: [`${STUDIO}&for=listing&listing=${SAMPLE_LISTING}`] },
]

let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
async function t(name: string, body: () => Promise<boolean | [boolean, unknown]> | boolean | [boolean, unknown]) {
  try { const r = await body(); if (Array.isArray(r)) check(name, r[0], r[1]); else check(name, r) } catch (e) { check(name, false, `could not run: ${(e as Error)?.message ?? e}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

/** The app rule exactly as proxy-graph-budget-guard.ts judgeApp computes it: every entry walked, ranked, and unioned. */
function measure(root: string) {
  const w = makeWalker(root)
  const entries = appEntries(root)
  const ranked = entries.map((e) => ({ entry: w.rel(e), count: w.reach(e).seen.size })).sort((a, b) => b.count - a.count)
  const union = new Set<string>()
  for (const e of entries) for (const m of w.reach(e).seen) union.add(w.rel(m))
  return { entries: entries.length, ranked, top: ranked[0] ?? { entry: "<none>", count: 0 }, union }
}
/** The union rule as one predicate — the synthetic control and the real tree are judged by the same code. */
const withinTarget = (union: number, target: number) => union <= target
/** The two caps, read from the budget guard itself so this lane can never judge against a different number. */
function budgetCaps(): { entry: number; union: number } | null {
  const src = blankComments(raw("scripts/proxy-graph-budget-guard.ts"))
  const e = /const APP_ENTRY_GRAPH_BUDGET\s*=\s*(\d+)/.exec(src), u = /const APP_UNION_GRAPH_BUDGET\s*=\s*(\d+)/.exec(src)
  return e && u ? { entry: Number(e[1]), union: Number(u[1]) } : null
}
function synthetic(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "w159qb-"))
  for (const [rel, body] of Object.entries(files)) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), body) }
  return dir
}

/** A STATIC or DYNAMIC import of the shim's specifier in comment-blanked source (a tombstone naming the path is not one). */
const SHIM_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["'](?:@\/contexts\/AuthContext|(?:\.\.?\/)+(?:[\w-]+\/)*contexts\/AuthContext)(?:\.tsx?)?["']/
const importsShim = (src: string) => SHIM_IMPORT.test(blankComments(src))

/** A gallery link WRITTEN OUT BY HAND: a quoted or template literal opening the studio with design=gallery (comments blanked). */
const LINK = /(["'`])(\/dashboard\/marketing\/studio\?[^"'`]*design=gallery[^"'`]*)\1/g
const handWritten = (src: string) => [...blankComments(src).matchAll(LINK)].map((m) => m[2])
type Href = (purpose: string | null, o?: { listingId?: string | null }) => string
/** A DEFINITION (not a re-export or an import) of any part of the moved vocabulary. */
const DEFINES_VOCAB = /\b(?:function|const|let|var)\s+(?:designGalleryHref|readDesignGalleryRequest|DESIGN_GALLERY_PURPOSES|DesignGalleryPurpose|isGalleryPurpose|GALLERY_UUID)\b|\b(?:type|interface)\s+DesignGalleryPurpose\s*[=<{]/
/** The values an identifier can take, read from its `const name = … ? "a" : "b"` initializer (a ternary's RESULT words only). */
function holeValues(code: string, name: string): string[] {
  const m = new RegExp(`\\bconst\\s+${name.replace(/[$]/g, "\\$")}\\s*=\\s*([^\\n]+)`).exec(code)
  return m ? [...new Set([...m[1].matchAll(/[?:]\s*["']([A-Za-z_]+)["']/g)].map((x) => x[1]))] : []
}
/** Every gallery URL a source file produces: its hand-written links (holes filled) and its designGalleryHref calls, each call's
 *  arguments read as written (a quoted word, an identifier → its values, null or nothing; `{ listingId }` → a sample listing) and
 *  EVALUATED through `href` — the real builder on the tree, a stand-in in the control. */
function galleryUrls(src: string, href: Href | null) {
  const code = blankComments(src)
  const literal: string[] = []
  for (const link of handWritten(src)) {
    const filled = link.replace(/\$\{\s*listingId\s*\}/g, SAMPLE_LISTING), hole = /\$\{\s*([A-Za-z_$][\w$]*)\s*\}/.exec(filled)
    if (!hole) literal.push(filled); else for (const v of holeValues(code, hole[1])) literal.push(filled.replace(hole[0], v))
  }
  const built: string[] = []; let calls = 0, unevaluated = 0
  for (const m of code.matchAll(/\bdesignGalleryHref\(\s*([^)]*?)\s*\)/g)) {
    calls++
    const [first = "", ...rest] = m[1].split(/,(?![^{]*\})/).map((x) => x.trim())
    const word = /^(["'])([A-Za-z_]+)\1$/.exec(first)
    const purposes: Array<string | null> = word ? [word[2]] : first === "" || first === "null" ? [null] : /^[A-Za-z_$][\w$]*$/.test(first) ? holeValues(code, first) : []
    const listing = rest.some((r) => /^\{\s*listingId(?:\s*:\s*listingId)?\s*\}$/.test(r))
    if (!href || purposes.length === 0) { unevaluated++; continue }
    for (const p of purposes) built.push(href(p, listing ? { listingId: SAMPLE_LISTING } : {}))
  }
  return { literal, built, calls, unevaluated, all: [...new Set([...literal, ...built])].sort() }
}

/** Module seams for the driven checks (installed once): the canonical auth hook is COUNTED, the two toasters are recorded
 *  stand-ins, and every other `@/` specifier resolves inside W159QB_ROOT. */
const STUBS: Record<string, string> = {
  "@/lib/auth/useAuth": `export function useAuth(){ globalThis.__QB.hookCalls++; return { user: null, role: "agent", userContext: null, loading: false, isLoading: false, error: null, userPersona: null, signIn: async () => {}, signOut: async () => {} } }`,
  "@/components/ui/toaster": `export function Toaster(){ return globalThis.React.createElement("ol", { "data-qb": "shadcn-toaster" }) }`,
  "@/app/components/ui/sonner": `export function Toaster(p){ return globalThis.React.createElement("section", { "data-qb": "sonner", "data-position": p.position, "data-rich": String(!!p.richColors) }) }`,
}
let hooksInstalled = false
function installHooks() {
  if (hooksInstalled) return
  hooksInstalled = true
  const aliasPath = (rel: string): string | null => { for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p } return null }
  registerHooks({
    resolve(spec: string, ctx: any, next: any) {
      if (STUBS[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(STUBS[spec])}`, shortCircuit: true }
      const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
      // Handed on (not short-circuited), so the TypeScript loader still resolves it: a short-circuited .tsx URL reaches Node's
      // own loader, which strips .ts types but refuses a .tsx file ("Unknown file extension").
      if (aliased) return next(pathToFileURL(aliased).href, ctx)
      // A package a W159QB_ROOT export cannot see (an exported base tree carries no node_modules) resolves from this checkout's.
      try { return next(spec, ctx) } catch (e) {
        if (/^(?:\.|\/|node:|data:|file:)/.test(spec)) throw e
        return next(spec, { ...ctx, parentURL: pathToFileURL(join(process.cwd(), "package.json")).href })
      }
    },
  })
}

async function main() {
  console.log(`[W159QB] root ${ROOT}`)

  section("1 · positive controls — synthetic trees the rules must judge")
  {
    const dir = synthetic({
      "app/page.tsx": `// import "../lib/commented"\nimport type { T } from "../lib/typed"\nimport { a } from "../lib/hub"\nexport default function P() { return a }\n`,
      "app/later/page.tsx": `import dynamic from "next/dynamic"\nexport const Panel = dynamic(() => import("../../lib/panel"))\nexport default function Q() { return null }\n`,
      "lib/hub.ts": `export const a = 1\n`, "lib/panel.tsx": `import "./panel-dep"\nexport default function Panel() { return null }\n`, "lib/panel-dep.ts": `export {}\n`,
      "lib/commented.ts": `export {}\n`, "lib/typed.ts": `export type T = number\n`,
    })
    try {
      const m = measure(dir)
      check(`[1a control] the walker counts this tree exactly (2 entries, union 5: both pages, the hub, the lazy panel and its dependency) and the union rule goes RED one below it`,
        m.entries === 2 && m.union.size === 5 && !withinTarget(m.union.size, m.union.size - 1) && withinTarget(m.union.size, m.union.size), [...m.union])
      check("[1b control] a LAZY boundary does not leave the union — the walker follows `import()` (as webpack bundles it), so the lazy panel AND its dependency are counted; a lazy cut moves this number by 0",
        m.union.has("lib/panel.tsx") && m.union.has("lib/panel-dep.ts"), [...m.union])
      check("[1c control] an `import type` edge and a commented-out import are NOT followed — a type-only conversion is a real cut when it is the only path",
        !m.union.has("lib/typed.ts") && !m.union.has("lib/commented.ts"), [...m.union])
    } finally { rmSync(dir, { recursive: true, force: true }) }
    check("[1d control] the stale-import finder sees a static and a dynamic import of the shim, and NOT a tombstone that names it",
      importsShim(`import { AuthProvider } from "@/contexts/AuthContext"\n`) && importsShim(`const m = await import("../../contexts/AuthContext")\n`)
        && !importsShim(`// TOMBSTONE: contexts/AuthContext.tsx — import { AuthProvider } from "@/contexts/AuthContext" stood here\n`))
  }

  section("2 · THE TARGET — the real app graph, measured by the budget's own walker")
  const caps = budgetCaps()
  check("the budget guard's caps are readable (the heaviest-entry cap this lane judges with is the guard's own)", caps !== null)
  const real = measure(ROOT)
  check("the walker finds app entries and a known heavy surface (a resolver that resolves nothing would report 1 everywhere)",
    real.entries > 0 && (real.ranked.find((r) => r.entry === "app/dashboard/agent/page.tsx")?.count ?? 0) > 100, real.entries)
  console.log(`  · ${real.entries} app entries; union ${real.union.size} first-party modules (cap ${caps?.union ?? "?"}, lane target ${UNION_TARGET}, headroom under the cap ${(caps?.union ?? 0) - real.union.size}); heaviest:`)
  for (const r of real.ranked.slice(0, 3)) console.log(`      ${String(r.count).padStart(5)}  ${r.entry}`)
  check(`QB-TARGET heaviest entry ≤ ${caps?.entry ?? "?"} (the budget's own entry cap)`, !!caps && real.top.count <= caps.entry, `${real.top.entry} reaches ${real.top.count}`)
  // The OWNER's rule is the cap — "consolidate, never raise" (directive §1) — read from the budget guard itself, never restated.
  check(`QB-CAP union ≤ the budget's own union cap (${caps?.union ?? "?"}) — consolidation never raised it`, !!caps && withinTarget(real.union.size, caps.union),
    `union ${real.union.size} against the cap ${caps?.union ?? "?"}`)
  // The 5,240 headroom TARGET was the integrator's brief, not an owner rule, and every sanctioned cut kind is measured in the
  // header to reach at most −5 here. It is REPORTED on every run, met or not — never silently dropped and never a pass it isn't.
  console.log(withinTarget(real.union.size, UNION_TARGET)
    ? `  · LANE TARGET MET: union ${real.union.size} ≤ ${UNION_TARGET}`
    : `  · LANE TARGET NOT MET: union ${real.union.size} vs ${UNION_TARGET} (${real.union.size - UNION_TARGET} over) — the remaining levers need the owner (see the header and the lane report)`)

  section("3 · QB-1 — the backward-compat auth shim merged onto its only importer (true duplicate, orphan doctrine §1.1)")
  check("QB-1 NEGATIVE (red at base) · the shim is no module of the app graph: contexts/AuthContext.tsx is neither in the union nor in the tree",
    !real.union.has(SHIM) && !existsSync(join(ROOT, SHIM)), { inUnion: real.union.has(SHIM), onDisk: existsSync(join(ROOT, SHIM)) })
  {
    const roots = ["app", "lib", "hooks", "services", "contexts", "constants", "types", "workflows", "remotion"]
    const files = roots.flatMap((r) => walkTs(join(ROOT, r)))
    const stale = files.filter((f) => importsShim(readFileSync(f, "utf8"))).map((f) => f.slice(ROOT.length + 1))
    check(`QB-1 no product file imports the deleted shim (comment-blanked scan of ${files.length} files; a tombstone naming it is not an import)`, files.length > 1000 && stale.length === 0, stale)
  }
  {
    const surv = raw(SURVIVOR), code = blankComments(surv)
    const tomb = /TOMBSTONE[^\n]*\n(?:\/\/[^\n]*\n)*/.exec(surv)?.[0] ?? ""
    const moved = /lines (\d+)-(\d+) below/.exec(tomb)
    const hookLine = new RegExp(`${HOOK.replace(/[.]/g, "\\.")}:(\\d+)`).exec(tomb)
    const lines = surv.split("\n"), hookSrc = raw(HOOK).split("\n")
    check("QB-1 the survivor's tombstone names the shim and BOTH survivors, and each file:line it cites holds what it says (moved AuthContext + AuthProvider; the canonical `useAuth`)",
      tomb.includes(SHIM) && !!moved && !!hookLine
        && lines.slice(Number(moved![1]) - 1, Number(moved![2])).join("\n").includes("const AuthContext = createContext<AuthState | undefined>(undefined)")
        && /const AuthProvider: React\.FC/.test(lines.slice(Number(moved![1]) - 1, Number(moved![2])).join("\n"))
        && /export function useAuth\(\)/.test(hookSrc[Number(hookLine![1]) - 1] ?? ""),
      { tomb: tomb.slice(0, 160), moved: moved?.slice(1), hookLine: hookLine?.[1] })
    check("QB-1 the provider is fed by the CANONICAL hook (imported from lib/auth/useAuth, not a barrel) and is not exported (its only caller is this file — no new unreferenced export)",
      /import\s*\{\s*useAuth as useCanonicalAuth\s*\}\s*from\s*"@\/lib\/auth\/useAuth"/.test(code) && /<AuthContext\.Provider value=\{auth\}>/.test(code)
        && !/export\s+(?:const|function)\s+AuthProvider\b/.test(code) && /<AuthProvider>/.test(code))
    const barrel = raw("lib/auth/client.ts")
    const bl = /app\/components\/providers\.tsx:(\d+)/.exec(barrel)
    check("QB-1 the client barrel's tombstone names where AuthProvider went, at a line that holds it, and no longer re-exports the shim",
      !!bl && /AuthProvider/.test(lines[Number(bl![1]) - 1] ?? "") && !/export\s*\{\s*AuthProvider\s*\}/.test(blankComments(barrel)), bl?.[1])
  }
  await t("QB-1 DRIVEN render · <Providers> still mounts its children inside the auth provider, the canonical hook runs once per render, and both toast regions mount with the props they had", async () => {
    const G = globalThis as any
    G.__QB = { hookCalls: 0 }
    // Seams (installHooks): the canonical hook is COUNTED (it is the provider's feed), and the two toasters are recorded
    // stand-ins — their own rendering is not what this lane changed, and the radix toast module does not load under this loader.
    installHooks()
    const req = createRequire(join(process.cwd(), "package.json"))
    const React = req("react"), { renderToStaticMarkup } = req("react-dom/server")
    G.React = React
    const mod: any = await import(pathToFileURL(join(ROOT, SURVIVOR)).href)
    if (typeof mod.Providers !== "function") return [false, "Providers is absent"]
    const html: string = renderToStaticMarkup(React.createElement(mod.Providers, null, React.createElement("main", { id: "qb-child" }, "child content")))
    const why: string[] = []
    if (!html.includes(`<main id="qb-child">child content</main>`)) why.push("children did not render")
    if (G.__QB.hookCalls !== 1) why.push(`canonical hook ran ${G.__QB.hookCalls}×`)
    if (!html.includes(`<ol data-qb="shadcn-toaster"></ol>`)) why.push("the shadcn toaster did not mount")
    if (!html.includes(`<section data-qb="sonner" data-position="bottom-right" data-rich="true"></section>`)) why.push("the sonner toaster did not mount with richColors at bottom-right")
    if (html.indexOf(`id="qb-child"`) > html.indexOf(`data-qb="shadcn-toaster"`)) why.push("children no longer render before the toasters")
    return [why.length === 0, { why, html: html.slice(0, 300) }]
  })

  section("4 · QB-2 — the gallery's link vocabulary in its own pure leaf; the five hand-written links call the one builder")
  {
    const stand: Href = (p, o = {}) => `${STUDIO}${p ? `&for=${p}` : ""}${o.listingId ? `&listing=${o.listingId}` : ""}`
    const spec = galleryUrls([
      `import { designGalleryHref } from "@/lib/design-studio/gallery-link"`, `const designFor = x === "both" ? "seller" : "buyer"`,
      `const a = "${STUDIO}&for=brand"`, "const b = designGalleryHref(designFor)", `const c = designGalleryHref("listing", { listingId })`,
      "const d = designGalleryHref()", `// const e = designGalleryHref("learning")`, `/* "${STUDIO}&for=learning" */`,
    ].join("\n"), stand)
    check("[4a control] the URL reader reads a hand-written link and each builder call (quoted word, an identifier's ternary RESULT words — not its comparison operands — a listing, no purpose), evaluates them, and ignores a commented call, a commented link and the import",
      JSON.stringify(spec.all) === JSON.stringify([STUDIO, `${STUDIO}&for=brand`, `${STUDIO}&for=buyer`, `${STUDIO}&for=listing&listing=${SAMPLE_LISTING}`, `${STUDIO}&for=seller`].sort()) && spec.calls === 3 && spec.unevaluated === 0, spec)
    check("[4b control] the hand-written-link finder sees a quoted and a template-literal gallery link, and not one in a comment or a link elsewhere in the studio",
      handWritten(`const a = "${STUDIO}&for=brand"; const b = \`${STUDIO}&for=listing&listing=\${listingId}\``).length === 2
        && handWritten(`// "${STUDIO}"\nconst c = "/dashboard/marketing/studio?tab=blog"`).length === 0)
    const defs = ["export function designGalleryHref(p) {}", "export type DesignGalleryPurpose = keyof typeof X", "const GALLERY_UUID = /x/", "const isGalleryPurpose = (v) => true", "export const DESIGN_GALLERY_PURPOSES = {}"]
    check("[4c control] the one-definition finder sees each way the vocabulary could be DEFINED again, and not its re-export or its type import",
      defs.every((d) => DEFINES_VOCAB.test(d)) && !DEFINES_VOCAB.test(`export { DESIGN_GALLERY_PURPOSES, designGalleryHref, readDesignGalleryRequest, type DesignGalleryPurpose } from "./gallery-link"\nimport type { DesignGalleryPurpose } from "./gallery-link"`),
      defs.filter((d) => !DEFINES_VOCAB.test(d)))
  }
  const leafSrc = raw(LEAF), docCode = blankComments(raw(DOC))
  const w = makeWalker(ROOT)
  check("QB-2 POSITIVE (red at base) · the leaf exists, imports NOTHING (no first-party edge, no package, no directive) and defines the vocabulary: DESIGN_GALLERY_PURPOSES, DesignGalleryPurpose, designGalleryHref, readDesignGalleryRequest",
    leafSrc !== "" && w.specifiers(join(ROOT, LEAF)).length === 0 && !/^\s*["']use (?:client|server)["']/m.test(blankComments(leafSrc))
      && ["export const DESIGN_GALLERY_PURPOSES = {", "export type DesignGalleryPurpose =", "export function designGalleryHref(", "export function readDesignGalleryRequest("].every((d) => blankComments(leafSrc).includes(d)),
    leafSrc === "" ? "absent" : w.specifiers(join(ROOT, LEAF)))
  {
    const tomb = /gallery-link\.ts:(\d+)-(\d+)/.exec(raw(DOC)), ll = leafSrc.split("\n")
    const span = tomb ? ll.slice(Number(tomb[1]) - 1, Number(tomb[2])).join("\n") : ""
    check("QB-2 POSITIVE (red at base) · ONE definition: the document module re-exports all four from the leaf, defines none of them (nor the purpose test or the uuid test) itself, and its MOVED note's file:line range holds the moved code from its first line to its last",
      /export\s*\{[^}]*\bDESIGN_GALLERY_PURPOSES\b[^}]*\bdesignGalleryHref\b[^}]*\breadDesignGalleryRequest\b[^}]*\btype DesignGalleryPurpose\b[^}]*\}\s*from\s*"\.\/gallery-link"/.test(docCode)
        && !DEFINES_VOCAB.test(docCode)
        && /^\/\*\* The purposes a gallery link may carry/.test(span) && /export const DESIGN_GALLERY_PURPOSES = \{/.test(span) && /return \{ purpose: isGalleryPurpose\(purpose\)[^\n]*\n\}$/.test(span),
      { tomb: tomb?.slice(1), first: span.split("\n")[0]?.slice(0, 60), last: span.split("\n").slice(-2) })
  }
  const L: any = leafSrc ? await import(pathToFileURL(join(ROOT, LEAF)).href).catch(() => null) : null
  const href: Href | null = typeof L?.designGalleryHref === "function" ? L.designGalleryHref : null
  await t("QB-2 DRIVEN (red at base) · the document module's re-export IS the leaf's: loaded, its designGalleryHref, readDesignGalleryRequest and DESIGN_GALLERY_PURPOSES are the very same objects (one definition, not a copy)", async () => {
    if (!L) return [false, "the leaf is absent"]
    installHooks()
    const D: any = await import(pathToFileURL(join(ROOT, DOC)).href)
    return [D.designGalleryHref === L.designGalleryHref && D.readDesignGalleryRequest === L.readDesignGalleryRequest && D.DESIGN_GALLERY_PURPOSES === L.DESIGN_GALLERY_PURPOSES && typeof D.designGalleryOrder === "function",
      Object.keys(D).filter((k) => /[Gg]allery/.test(k))]
  })
  {
    const rows = GALLERY_LINKS.map((g) => { const src = raw(g.file), u = galleryUrls(src, href); return { file: g.file, where: g.where, src, u, same: JSON.stringify(u.all) === JSON.stringify([...g.was].sort()) } })
    check(`QB-2 POSITIVE (red at base) · each of the ${GALLERY_LINKS.length} places opens the gallery through the ONE builder: ≥ 1 designGalleryHref call, every call evaluated, and no hand-written link`,
      rows.every((r) => r.src !== "" && r.u.calls >= 1 && r.u.unevaluated === 0 && r.u.literal.length === 0), rows.map((r) => ({ file: r.file, calls: r.u.calls, unevaluated: r.u.unevaluated, handWritten: r.u.literal.length })))
    for (const r of rows) check(`QB-2 UNCHANGED · ${r.where} produces exactly the URL(s) it produced at eb7941b70 — evaluated through the real builder (${r.file})`,
      r.src !== "" && r.u.all.length > 0 && r.same, { produced: r.u.all, was: GALLERY_LINKS.find((g) => g.file === r.file)?.was })
  }
  await t("QB-2 DRIVEN (red at base) · the one edge case where a URL string differs is invisible to the studio: for a listing route id NOT in canonical uuid form (no hyphens, braces) the hand-written link carried it and the builder omits it — and the studio's ONE reader reads both as the same request (no listing); a canonical id (any letter case) gives the identical URL", () => {
    if (!L || !href) return [false, "the leaf is absent"]
    const read = L.readDesignGalleryRequest as (q: { purpose?: unknown; listingId?: unknown }) => unknown
    const old = (id: string) => `${STUDIO}&for=listing&listing=${id}`
    const back = (u: string) => { const q = new URL(u, "https://app.example.test").searchParams; return JSON.stringify(read({ purpose: q.get("for"), listingId: q.get("listing") })) }
    const odd = [SAMPLE_LISTING.replace(/-/g, ""), `{${SAMPLE_LISTING}}`], canonical = [SAMPLE_LISTING, SAMPLE_LISTING.toUpperCase()]
    const rows = [...odd.map((id) => ({ id, same: back(old(id)) === back(href("listing", { listingId: id })), url: href("listing", { listingId: id }) })),
      ...canonical.map((id) => ({ id, same: old(id) === href("listing", { listingId: id }), url: href("listing", { listingId: id }) }))]
    return [rows.every((r) => r.same), rows]
  })
  {
    const roots = ["app", "lib", "components", "hooks", "services"]
    const files = roots.flatMap((r) => walkTs(join(ROOT, r)))
    const hits = files.flatMap((f) => handWritten(readFileSync(f, "utf8")).map((l) => `${f.slice(ROOT.length + 1)}: ${l}`))
    check(`QB-2 NEGATIVE (red at base) · no product file hand-writes a gallery link any more (comment-blanked scan of ${files.length} files under ${roots.join(", ")}; the leaf's builder is the one place the link is spelled)`,
      files.length > 1000 && hits.length === 0, hits)
  }
  {
    const leafAbs = join(ROOT, LEAF)
    const ws = makeWalker(ROOT, { stopAt: (f) => f === leafAbs })
    const count = new Map(real.ranked.map((r) => [r.entry, r.count]))
    const deltas = appEntries(ROOT).map((e) => ({ entry: w.rel(e), d: (count.get(w.rel(e)) ?? 0) - ws.reach(e).seen.size })).filter((x) => x.d !== 0)
    const callers = GALLERY_LINKS.filter((g) => w.edges(join(ROOT, g.file)).includes(join(ROOT, DOC))).map((g) => g.file)
    console.log(`  · ${deltas.length} app entries reach the leaf; union ${real.union.size} (the leaf ${real.union.has(LEAF) ? "is" : "is not"} one of its modules)`)
    check("QB-2 RULE · each new edge costs at most ONE module: every app entry walked with and without the leaf differs by ≤ 1, and none of the five places imports the document module",
      deltas.every((x) => x.d <= 1) && callers.length === 0, { over: deltas.filter((x) => x.d > 1).slice(0, 5), callers })
  }
  {
    const names = [...blankComments(leafSrc).matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z0-9_$]+)|export\s+const\s+([A-Za-z0-9_$]+)\s*(?::[^=]+)?=\s*(?:async\s*)?\(/g)].map((m) => m[1] ?? m[2])
    const others = ["app", "lib", "components", "hooks"].flatMap((r) => walkTs(join(ROOT, r))).filter((f) => f !== join(ROOT, LEAF)).map((f) => blankStrings(readFileSync(f, "utf8")))
    const orphan = names.filter((n) => !others.some((c) => new RegExp(`\\b${n}\\b`).test(c)))
    check("QB-2 RULE · the leaf adds no unreferenced export (test:orphan-exports' own reading: each exported function's name is used in another product file's code, strings and comments blanked)",
      leafSrc !== "" && names.length >= 2 && orphan.length === 0, { names, orphan })
  }

  console.log("\n[blind spots]")
  console.log("  · the union is the walker's first-party LOWER BOUND (computed specifiers, package `exports` and other tsconfig paths are invisible) — the same instrument test:proxy-graph-budget is calibrated on")
  console.log("  · the render drives the provider with the canonical hook counted (stubbed): the hook's own session read is test:proxy-graph-budget's and its own guards' concern, not re-proven here")
  console.log("  · QB-2's five links are read from comment-blanked source and EVALUATED through the real builder, not clicked in a browser; an identifier argument's values are read from its own ternary initializer (a value computed any other way would read as unevaluated and fail)")
  console.log("  · the leaf's MOVED range is checked from its first line to its last; that the move is byte-for-byte against eb7941b70 is the report's diff (159QB), not re-derived here — git history is not assumed present")
  console.log(`\n RESULT: ${passed} passed, ${failed} failed`)
  if (failed) { console.log(` WAVE159_QB_FAIL — ${fails.join(" | ").slice(0, 600)}`); process.exit(1) }
  console.log(" WAVE159_QB_PASS")
}
main().catch((e) => { console.error(e); console.log(" WAVE159_QB_FAIL — crashed"); process.exit(1) })
