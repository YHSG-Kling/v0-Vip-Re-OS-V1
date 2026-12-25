#!/usr/bin/env tsx
/**
 * scripts/wave159-wd-guard.ts (npm run test:wave159-wd) — WAVE 159 · ROUND QZ · FIX LANE WD · the Design Studio's save-conflict
 * dialog (studio-editor-conflict).
 *
 * WHAT IT PROVES: the editor's own pure rules and controls, driven through designStudioEditorProofSeam (who the other side is
 * called, the two colors a compare line names and their swatches, the 44px toggle), and the dialog's wiring by stripped-source
 * scans (the design is named, no button says "theirs", every control asks for 44px, the previews enlarge, the kept-as-a-version
 * note is a paragraph below the buttons, no text in the dialog is fainter than 80%). Each scan has a positive control.
 *
 * BLIND SPOTS: the dialog is a stateful client component and is not rendered here — sizes are judged on class tokens, not measured;
 * legibility on the text opacity tokens, not on a contrast reading; the restore dialog's pictures are not judged.
 *
 * Red at base:  W159WD_ROOT=<f555f443b tree> npx tsx scripts/wave159-wd-guard.ts
 * Last line:    WAVE159_WD_PASS | WAVE159_WD_FAIL
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159WD_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, body: () => boolean) {
  let ok = false, why = ""
  try { ok = body() } catch (e) { why = ` — could not run: ${String((e as Error)?.message ?? e).slice(0, 200)}` }
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${why}`) }
}
const read = (f: string) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "")
const EDITOR = "app/dashboard/marketing/studio/components/design-studio-editor.tsx"

// ── seams: the editor's server actions and Next-only specifiers are inert stubs; its pure rules and controls are the real ones ──
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string) => (spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2)))
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (spec === "server-only") return { url: dataUrl("export {}"), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? alias(spec) : null
    if (aliased && spec.startsWith("@/app/actions/")) {
      const names = [...readFileSync(aliased, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)].map((m) => m[1])
      return { url: dataUrl(names.map((n) => `export const ${n} = async () => ({ ok: false, error: "proof stub" })`).join("\n") || "export {}"), shortCircuit: true }
    }
    return next(aliased ? pathToFileURL(aliased).href : spec, ctx)
  },
})

/** The opening tags of every <button in a source slice, each up to its own closing ">" (arrows inside braces do not close it). */
function buttonTags(src: string): string[] {
  const out: string[] = []
  for (let i = src.indexOf("<button"); i >= 0; i = src.indexOf("<button", i + 1)) {
    let depth = 0, j = i
    for (; j < src.length; j++) { const c = src[j]; if (c === "{") depth++; else if (c === "}") depth--; else if (c === ">" && depth === 0) break }
    out.push(src.slice(i, j + 1))
  }
  return out
}
const short = (src: string) => buttonTags(src).filter((t) => !/min-h-11/.test(t))
const faint = (src: string) => [...src.matchAll(/text-white\/(\d+)/g)].map((m) => Number(m[1])).filter((n) => n < 80)
const theirsWords = (src: string) => src.match(/Reload theirs|theirs kept|>Yours:|Theirs:|["`]Theirs\b|["`]Yours\b|both of you changed/g) ?? []

async function main() {
  console.log(`WAVE 159 WD — the save-conflict dialog (root: ${ROOT === process.cwd() ? "worktree" : ROOT})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const seam: any = (await import(pathToFileURL(join(ROOT, EDITOR)).href)).designStudioEditorProofSeam

  const ed = stripComments(read(EDITOR))
  const from = ed.indexOf("const conflictDialog = conflict ?"), to = ed.indexOf("if (!wide)", from)
  const dialog = from >= 0 && to > from ? ed.slice(from, to) : ""

  check("W1 · the other side is named from what the store knows: this user's own save is the other TAB's, anyone else's a colleague's (no name invented)", () => {
    const own = seam.conflictSides(true), other = seam.conflictSides(false)
    return /other tab/i.test(own.theirs) && /this tab/i.test(own.mine) && /colleague/i.test(other.theirs) && !/tab/i.test(other.theirs)
      && /other tab/i.test(seam.conflictChoiceLabel("reload", true)) && /colleague/i.test(seam.conflictChoiceLabel("reload", false))
      && !/tab|colleague/i.test(seam.conflictChoiceLabel("reload", undefined)) && /this tab/i.test(seam.conflictChoiceLabel("keep_mine", true))
  })
  check("W2 · the dialog says neither 'theirs' nor 'yours' (positive control: the old words are found)", () =>
    dialog.length > 1000 && theirsWords(dialog).length === 0 && theirsWords('<span>Yours: {a} · Theirs: {b}</span> "Reload theirs"').length >= 2)
  check("W3 · the dialog names the design", () => /data-conflict-design>[^<]*\{doc\.title\}/.test(dialog))
  check("W4 · a color compare line yields both colors, each with the value that paints its swatch; another line (a layer called 'Ink') yields none", () => {
    const l = seam.conflictColorLine("Outside (page 1): the background color changed from Brand primary to #F4EFE6.")
    return l?.from.color === "brand:primary" && l.to.color === "#F4EFE6" && seam.conflictColorLine("Page 1: “Ink” was moved to the top.") === null
  })
  check("W5 · a color renders a swatch beside its value, a code alone is called a custom color; a value that is no color has no swatch", () => {
    const brand = { primary: "#123d5a", secondary: "#d8c08a", accent: "#2e8a7a" }
    const html = (color: string | null, words: string) => renderToStaticMarkup(h(seam.ColorValue, { color, words, brand }))
    return /data-conflict-swatch/.test(html("brand:primary", "Brand primary")) && /#123d5a/.test(html("brand:primary", "Brand primary"))
      && /custom color #F4EFE6/.test(html("#F4EFE6", "#F4EFE6")) && !/data-conflict-swatch/.test(html(null, "12"))
      && /<ColorValue \{\.\.\.c\.from\}/.test(dialog) && /<ColorValue \{\.\.\.c\.to\}/.test(dialog)
  })
  check("W6 · the side toggle is 44px in the dialog (positive control: the shared Seg without it is not)", () => {
    const seg = (tall: boolean) => renderToStaticMarkup(h(seam.Seg, { label: "Keep", value: "mine", options: [["mine", "A"], ["theirs", "B"]], tall, onChange: () => {} }))
    return /min-h-11/.test(seg(true)) && !/min-h-11/.test(seg(false)) && /<Seg tall /.test(dialog)
  })
  check("W7 · every button the dialog writes asks for 44px (positive control: a button without it is found)", () =>
    buttonTags(dialog).length >= 3 && short(dialog).length === 0 && short('<button onClick={() => x()} className={btnGhost}>a</button>').length === 1)
  check("W8 · each of the previews can be enlarged and shrunk", () => /data-conflict-preview aria-expanded=\{enlarged === i\}/.test(dialog) && /setEnlarged\(enlarged === i \? null : i\)/.test(dialog))
  check("W9 · 'kept as a version' is a paragraph below the buttons that the keep button is described by — not words inside a button", () => {
    const note = dialog.indexOf("data-conflict-kept"), last = dialog.lastIndexOf("</button>")
    return note > last && last > 0 && /aria-describedby=\{choice === "keep_mine" \? "ds-conflict-kept"/.test(dialog) && !buttonTags(dialog).some((t) => /as a version/.test(t)) && !/kept as a version\)/.test(dialog)
  })
  check("W10 · no text in the dialog is fainter than 80% (positive control: a 50% note is found)", () => dialog.length > 1000 && faint(dialog).length === 0 && faint('<span className="text-white/50">x</span>').length === 1)
  check("W11 · the guard chain runs this guard exactly once", () => {
    const pkg = JSON.parse(read("package.json"))
    const once = (c: string) => c.split("&&").map((s) => s.trim().replace(/^npm run (-s )?/, "")).filter((s) => s === "test:wave159-wd").length === 1
    return /scripts\/wave159-wd-guard\.ts/.test(pkg.scripts["test:wave159-wd"] ?? "") && once(pkg.scripts.guard) && !once("npm run test:a") && !once("npm run test:wave159-wd && npm run test:wave159-wd")
  })

  console.log("\nBLIND SPOTS: the dialog is not rendered (class tokens and stripped source); no measured size or contrast.")
  console.log(`\n${failed === 0 ? "WAVE159_WD_PASS" : "WAVE159_WD_FAIL"} — ${passed} passed, ${failed} failed`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_WD_FAIL — the guard itself threw"); process.exit(1) })
